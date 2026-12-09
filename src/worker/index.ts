// Cloudflare Worker: serves the built frontend (static assets) and the /api routes.
// One Durable Object instance per room holds that room's state and WebSockets.
import { DurableObject } from 'cloudflare:workers';
import {
  applyOp, canEdit, checkPasscode, cleanDate, cleanName, newRoomState, normPasscode, randomId,
  type ClientMsg, type Member, type Role, type RoomState, type ServerMsg,
} from '../shared/room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  REGISTRY: DurableObjectNamespace<Registry>;
  /** Optional secret that switches on GET /api/admin/rooms (see DEPLOY.md). */
  ADMIN_TOKEN?: string;
  ASSETS: Fetcher;
  /** Inactivity before a room is deleted. Default 336h = 14 days. */
  ROOM_TTL_HOURS?: string;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });

/** Leader keys are typed/pasted by people: ignore case, spaces and dashes ("k7m2-x9qa-4fpe"). */
const normKey = (k: unknown) => (typeof k === 'string' ? k.toLowerCase().replace(/[\s-]/g, '').slice(0, 64) : '');

/** Compare two equal-length strings without stopping at the first difference. */
function safeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Browsers always send Origin on cross-site requests. Refuse other sites; allow no Origin (curl, tests) and local dev. */
function originOk(req: Request, url: URL): boolean {
  const o = req.headers.get('origin');
  if (!o) return true;
  try {
    const h = new URL(o);
    return h.host === url.host || h.hostname === 'localhost' || h.hostname === '127.0.0.1';
  } catch { return false; }
}

const LEADER_KEY_LEN = 12; // 12 chars × 5 bits = 60 bits; see README "How access works"
const MAX_SOCKETS = 200;
const MAX_MSG_CHARS = 128_000;
const JOIN_WRITE_EVERY_MS = 6 * 3600_000;

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

/** The admin endpoints are off unless the ADMIN_TOKEN secret exists, so a default deployment has no admin surface at all. */
async function adminDenied(req: Request, env: Env): Promise<Response | null> {
  if (!env.ADMIN_TOKEN) return json({ error: 'Not found' }, 404);
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const [a, b] = await Promise.all([sha256(given), sha256(env.ADMIN_TOKEN)]);
  return safeEq(a, b) ? null : json({ error: 'Unauthorized' }, 401);
}

const ROOM_ID_RE = /^[a-z0-9]{16}$/;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (!originOk(req, url)) return json({ error: 'Not allowed' }, 403);
      if (!(req.headers.get('content-type') ?? '').includes('application/json')) return json({ error: 'Expected JSON' }, 415);
      const text = await req.text();
      if (text.length > 2048) return json({ error: 'Request too large' }, 413);
      let body: unknown;
      try { body = JSON.parse(text); } catch { return json({ error: 'Bad request' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Bad request' }, 400);
      const { name, date, passcode } = body as { name?: unknown; date?: unknown; passcode?: unknown };
      let pass = '';
      if (typeof passcode === 'string' && passcode.trim()) {
        try { pass = checkPasscode(passcode); } catch (e) { return json({ error: (e as Error).message }, 400); }
      }
      const id = randomId(16);
      const leaderKey = randomId(LEADER_KEY_LEN);
      const passSalt = randomId(16);
      const stub = env.ROOM.get(env.ROOM.idFromName(id));
      const res = await stub.fetch('https://room/init', {
        method: 'POST',
        body: JSON.stringify({ id, name: cleanName(name), date: cleanDate(date), leaderHash: await sha256(leaderKey), ...(pass ? { passSalt, passHash: await sha256(passSalt + pass) } : {}) }),
      });
      if (!res.ok) return json({ error: 'Could not create room' }, 500);
      return json({ id, leaderKey });
    }

    if (url.pathname === '/api/admin/rooms' && req.method === 'GET') {
      const denied = await adminDenied(req, env);
      if (denied) return denied;
      const res = await env.REGISTRY.get(env.REGISTRY.idFromName('all')).fetch('https://registry/list');
      const rooms = ((await res.json()) as { rooms: unknown[] }).rooms;
      return json({ now: Date.now(), ttlHours: Number(env.ROOM_TTL_HOURS ?? 336), rooms });
    }

    if (url.pathname === '/api/admin/rooms/delete' && req.method === 'POST') {
      const denied = await adminDenied(req, env);
      if (denied) return denied;
      if (!originOk(req, url)) return json({ error: 'Not allowed' }, 403);
      let short = '';
      try { short = String(((await req.json()) as { id?: unknown }).id ?? ''); } catch { /* bad body */ }
      if (!/^[a-z0-9]{6}$/.test(short)) return json({ error: 'Bad request' }, 400);
      const reg = env.REGISTRY.get(env.REGISTRY.idFromName('all'));
      const found = await reg.fetch('https://registry/lookup', { method: 'POST', body: JSON.stringify({ id: short }) });
      if (!found.ok) return json({ error: 'No such session (it may have expired already)' }, 404);
      const { key } = (await found.json()) as { key: string };
      await env.ROOM.get(env.ROOM.idFromName(key)).fetch('https://room/admin-close', { method: 'POST' });
      await reg.fetch('https://registry/del', { method: 'POST', body: JSON.stringify({ key }) });
      return json({ ok: true });
    }

    const m = /^\/api\/rooms\/([^/]+)\/(state|ws|close)$/.exec(url.pathname);
    if (m) {
      if (!ROOM_ID_RE.test(m[1])) return json({ error: 'Room not found' }, 404);
      if (m[2] !== 'state' && !originOk(req, url)) return json({ error: 'Not allowed' }, 403);
      const stub = env.ROOM.get(env.ROOM.idFromName(m[1]));
      const inner = new URL(req.url);
      inner.pathname = '/' + m[2];
      return stub.fetch(new Request(inner.toString(), req));
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    const res = await env.ASSETS.fetch(req);
    // A missing build file must be a real "not found". The single-page fallback would answer with the home page,
    // which browsers would then keep for a year under the script's address.
    if (url.pathname.startsWith('/assets/') && res.status === 200 && (res.headers.get('content-type') ?? '').includes('text/html')) {
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
    }
    return res;
  },
} satisfies ExportedHandler<Env>;

/** `did` is a per-device id sent by the browser, so several tabs of one person count once in the list. */
interface Attachment extends Member { did: string }
const RANK: Record<string, number> = { viewer: 0, editor: 1, owner: 2 };
const BUSY_MSG = 'Too many wrong tries on this session. Wait a few seconds and try again.';

export class Room extends DurableObject<Env> {
  private state: RoomState | null | undefined; // undefined = not loaded yet

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keep-alive pings without waking the object from hibernation.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
  }

  private get ttlMs() {
    return Number(this.env.ROOM_TTL_HOURS ?? 336) * 3600_000;
  }

  private async load(): Promise<RoomState | null> {
    if (this.state === undefined) this.state = (await this.ctx.storage.get<RoomState>('state')) ?? null;
    return this.state;
  }

  private lastRegistered = 0;

  /** Tell the admin overview about this room (at most every 10 minutes; never allowed to break the room). */
  private register(s: RoomState, force = false) {
    const now = Date.now();
    if (!force && now - this.lastRegistered < 600_000) return;
    this.lastRegistered = now;
    const entry = { id: s.id.slice(0, 6), key: s.id, name: s.name, createdAt: s.createdAt, lastActivity: s.lastActivity, expiresAt: s.lastActivity + this.ttlMs, songs: s.setlist.length, hasPasscode: !!s.hasPasscode };
    this.toRegistry('put', entry);
  }

  private unregister(id: string) {
    this.toRegistry('del', { key: id });
  }

  /** Fire and forget. Also guards against synchronous throws (e.g. a deployment without the REGISTRY binding): the room's own write already succeeded. */
  private toRegistry(route: 'put' | 'del', body: object) {
    try {
      this.ctx.waitUntil(
        this.env.REGISTRY.get(this.env.REGISTRY.idFromName('all')).fetch(`https://registry/${route}`, { method: 'POST', body: JSON.stringify(body) }).catch(() => {}),
      );
    } catch { /* admin overview only */ }
  }

  /** Write first, then remember: if the write fails the in-memory copy must not run ahead of storage. */
  private async save(s: RoomState) {
    await this.ctx.storage.put('state', s);
    await this.ctx.storage.setAlarm(s.lastActivity + this.ttlMs);
    this.state = s;
    this.register(s);
  }

  // Wrong-key and wrong-passcode guesses share one limiter: after too many in an hour, check at most once per 10 s.
  // (A hard lockout would let an attacker lock the real owner out.) Once the limit is reached it is also kept in
  // storage, so letting the object go idle (hibernate / be evicted) does not hand out a fresh allowance.
  private lim: { fails: number; since: number; last: number } | null = null;
  /** Bumped whenever the passcode changes, so a check that started against the old passcode cannot finish as a success. */
  private passEpoch = 0;

  /** Runs one secret check under the limiter. `test` compares the secret with what is stored. 'busy' = not checked (too many wrong tries). */
  private async guarded(test: () => Promise<boolean>): Promise<boolean | 'busy'> {
    if (!this.lim) this.lim = (await this.ctx.storage.get<{ fails: number; since: number; last: number }>('limiter')) ?? { fails: 0, since: Date.now(), last: 0 };
    const L = this.lim;
    const now = Date.now();
    if (now - L.since > 3600_000) { L.fails = 0; L.since = now; }
    if (L.fails >= 30 && now - L.last < 10_000) return 'busy';
    L.last = now;
    const ok = await test();
    if (!ok) {
      L.fails++;
      if (L.fails >= 30) { try { await this.ctx.storage.put('limiter', { ...L }); } catch { /* best effort */ } }
    }
    return ok;
  }

  private async isOwnerKey(key: unknown): Promise<boolean | 'busy'> {
    const k = normKey(key);
    if (!k) return false;
    return this.guarded(async () => {
      const h = await this.ctx.storage.get<string>('leaderHash');
      return !!h && safeEq(h, await sha256(k));
    });
  }

  private async isPasscode(pass: unknown): Promise<boolean | 'busy'> {
    const p = normPasscode(pass);
    if (!p) return false;
    const st = await this.ctx.storage.get<string>(['passHash', 'passSalt']);
    const h = st.get('passHash'), salt = st.get('passSalt');
    // No passcode set (whether that is so is public: state.hasPasscode): nothing to guess, so it does not count as a failure.
    if (!h || !salt) return false;
    return this.guarded(async () => safeEq(h, await sha256(salt + p)));
  }

  /** Who is here: one entry per device (several tabs count once, with the highest role), and two devices with the same name get (2), (3)… */
  private members(except?: string): Member[] {
    const byDevice = new Map<string, Attachment>();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a || a.cid === except) continue;
      const dev = a.did ?? a.cid; // sockets attached by an older version have no device id
      const prev = byDevice.get(dev);
      if (!prev || (RANK[a.role] ?? 0) > (RANK[prev.role] ?? 0)) byDevice.set(dev, a);
    }
    const seen = new Map<string, number>();
    return [...byDevice.values()].map(a => {
      const n = (seen.get(a.name.toLowerCase()) ?? 0) + 1;
      seen.set(a.name.toLowerCase(), n);
      return { cid: a.cid, name: n > 1 ? `${a.name} (${n})` : a.name, role: a.role };
    });
  }

  private broadcast(msg: ServerMsg) {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(data); } catch { /* socket already gone */ }
    }
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const route = url.pathname;

    if (route === '/init' && req.method === 'POST') {
      if (await this.load()) return json({ error: 'exists' }, 409);
      const { id, name, date, leaderHash, passHash, passSalt } = (await req.json()) as { id: string; name: string; date?: string; leaderHash: string; passHash?: string; passSalt?: string };
      await this.ctx.storage.put('leaderHash', leaderHash);
      if (passHash && passSalt) { await this.ctx.storage.put('passHash', passHash); await this.ctx.storage.put('passSalt', passSalt); }
      await this.save({ ...newRoomState(id, name, date), hasPasscode: !!passHash });
      return json({ ok: true });
    }

    const s = await this.load();
    if (!s) return json({ error: 'Room not found or expired' }, 404);

    if (route === '/state') return json(s);

    // Only reachable from the Worker itself (the public routes never forward this path): the site admin closes a room.
    if (route === '/admin-close' && req.method === 'POST') {
      await this.destroy('This session was closed by the site administrator');
      return json({ ok: true });
    }

    if (route === '/close' && req.method === 'POST') {
      const raw = await req.text();
      const body = raw.length < 512 ? (() => { try { return JSON.parse(raw) as unknown; } catch { return null; } })() : null;
      const { key, passcode } = (body && typeof body === 'object' ? body : {}) as { key?: unknown; passcode?: unknown };
      const byKey = await this.isOwnerKey(key);
      const byPass = byKey === true ? true : await this.isPasscode(passcode);
      if (byKey !== true && byPass !== true) {
        return byKey === 'busy' || byPass === 'busy' ? json({ error: BUSY_MSG }, 429) : json({ error: 'Only an editor can close the session' }, 403);
      }
      await this.destroy('An editor closed this session');
      return json({ ok: true });
    }

    if (route === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected WebSocket' }, 426);
      if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return json({ error: 'This session is full right now' }, 429);
      // Everyone joins as a viewer. The owner key or the editor passcode is proved with an {type:'auth'} message, so it never appears in a URL (or in logs).
      const name = (url.searchParams.get('name') ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) || 'Guest';
      const did = /^[a-z0-9]{6,24}$/.test(url.searchParams.get('d') ?? '') ? (url.searchParams.get('d') as string) : randomId(8);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const me: Attachment = { cid: randomId(8), name, role: 'viewer', did };
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(me);
      // Joining only counts as activity now and then: it must not be a free write for anyone holding the link.
      // Saved before the hello, so the countdown on this screen starts from the new deadline.
      let joined = s;
      if (Date.now() - s.lastActivity > JOIN_WRITE_EVERY_MS) await this.save((joined = { ...s, lastActivity: Date.now() }));
      server.send(JSON.stringify(this.hello(me, joined)));
      this.broadcast({ type: 'presence', members: this.members() });
      return new Response(null, { status: 101, webSocket: client });
    }

    return json({ error: 'Not found' }, 404);
  }

  private publicMe(a: Attachment): Member { return { cid: a.cid, name: a.name, role: a.role }; }
  private hello(a: Attachment, state: RoomState): ServerMsg { return { type: 'hello', you: this.publicMe(a), state, ttlHours: this.ttlMs / 3600_000 }; }

  private bucket = new WeakMap<WebSocket, { at: number; n: number }>();

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    if (text.length > MAX_MSG_CHARS) { try { ws.close(1009, 'too big'); } catch { /* gone */ } return; }
    // At most 40 messages per 10 s per socket.
    const now = Date.now();
    const b = this.bucket.get(ws);
    if (!b || now - b.at > 10_000) this.bucket.set(ws, { at: now, n: 1 });
    else if (++b.n > 40) { try { ws.close(1008, 'slow down'); } catch { /* gone */ } return; }

    const me = ws.deserializeAttachment() as Attachment;
    let msg: ClientMsg;
    try { msg = JSON.parse(text); } catch { return; }
    const s = await this.load();
    if (!s || !msg || typeof msg !== 'object') return;

    if (msg.type === 'auth') {
      let want: Role | null = null;
      let ok: boolean | 'busy' = false;
      if (typeof msg.key === 'string' && msg.key) {
        want = 'owner';
        ok = me.role === 'owner' || (await this.isOwnerKey(msg.key));
      } else if (typeof msg.passcode === 'string' && msg.passcode && me.role === 'viewer') {
        want = 'editor';
        const epoch = this.passEpoch;
        ok = await this.isPasscode(msg.passcode);
        if (ok === true && epoch !== this.passEpoch) ok = false; // the passcode changed while we were checking the old one
      }
      // Re-read after the awaits: another handler (e.g. setPasscode) may have changed this socket or the room meanwhile.
      const cur = ws.deserializeAttachment() as Attachment;
      const fresh = await this.load();
      if (!fresh) return;
      if (want && ok === true) {
        if (RANK[want] > (RANK[cur.role] ?? 0)) {
          cur.role = want;
          ws.serializeAttachment(cur);
          this.broadcast({ type: 'presence', members: this.members() });
        }
      } else if (want) {
        const message = ok === 'busy' ? BUSY_MSG : want === 'owner' ? 'That owner link is not valid' : 'That passcode is not right';
        ws.send(JSON.stringify({ type: 'denied', message, ...(ok === 'busy' ? { retry: true } : {}) } satisfies ServerMsg));
      }
      ws.send(JSON.stringify(this.hello(cur, fresh)));
      return;
    }
    const rid = typeof (msg as { rid?: unknown }).rid === 'string' ? ((msg as { rid: string }).rid).slice(0, 32) : undefined;
    const fail = (message: string) => ws.send(JSON.stringify({ type: 'error', message, ...(rid ? { rid } : {}) } satisfies ServerMsg));

    if (msg.type === 'setPasscode') {
      if (!canEdit(me.role)) return fail('Only editors can change the passcode');
      const raw = typeof msg.passcode === 'string' ? msg.passcode.trim() : '';
      let pass = '';
      if (raw) { try { pass = checkPasscode(raw); } catch (e) { return fail((e as Error).message); } }
      let ns: RoomState = s;
      try {
        const salt = randomId(16);
        const passHash = pass ? await sha256(salt + pass) : '';
        const live = this.state; // the room may have been closed while hashing: do not write into a deleted room
        if (!live) return;
        if (pass) await this.ctx.storage.put({ passHash, passSalt: salt });
        else await this.ctx.storage.delete(['passHash', 'passSalt']);
        this.passEpoch++; // right after the write: any passcode check still in flight against the old hash now fails
        ns = { ...live, hasPasscode: !!pass };
        await this.save(ns);
        this.register(ns, true);
      } catch { return fail('Could not save that change'); }
      // Other editors, who used the old passcode, go back to viewing until they enter the new one. The person changing it keeps editing.
      for (const other of this.ctx.getWebSockets()) {
        const a = other.deserializeAttachment() as Attachment | null;
        if (other !== ws && a?.role === 'editor') { a.role = 'viewer'; other.serializeAttachment(a); other.send(JSON.stringify(this.hello(a, ns))); }
      }
      this.broadcast({ type: 'state', state: ns });
      this.broadcast({ type: 'presence', members: this.members() });
      if (rid) ws.send(JSON.stringify({ type: 'ack', rid } satisfies ServerMsg));
      return;
    }
    if (msg.type !== 'op') return;
    if (!canEdit(me.role)) return fail('You are viewing only. Enter the editor passcode to change the session.');
    let next: RoomState;
    try { next = { ...applyOp(s, msg.op), lastActivity: Date.now() }; } catch (e) { return fail((e as Error).message); }
    try { await this.save(next); } catch { return fail('Could not save that change'); }
    this.broadcast({ type: 'state', state: next });
    if (rid) ws.send(JSON.stringify({ type: 'ack', rid } satisfies ServerMsg));
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* already closed */ }
    this.broadcast({ type: 'presence', members: this.members((ws.deserializeAttachment() as Attachment | null)?.cid) });
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws, 1011);
  }

  /** Runs when the inactivity deadline passes. */
  async alarm() {
    const s = await this.load();
    if (!s) return;
    const deadline = s.lastActivity + this.ttlMs;
    if (Date.now() >= deadline) await this.destroy('This session expired after inactivity');
    else await this.ctx.storage.setAlarm(deadline);
  }

  private async destroy(reason: string) {
    this.broadcast({ type: 'closed', reason });
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(4000, 'closed'); } catch { /* ignore */ } }
    const id = this.state?.id;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.state = null;
    if (id) this.unregister(id);
  }
}

/**
 * One small Durable Object that remembers which rooms exist, for the admin overview only.
 * It stores a short id, the name and counts; the full room id (needed to open a room) is kept as the
 * storage key but never returned by the API.
 */
export class Registry extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const route = new URL(req.url).pathname;
    if (route === '/put' && req.method === 'POST') {
      const e = (await req.json()) as { key: string };
      // A put that was sent before the room closed can arrive after its delete: do not bring a closed room back.
      if (typeof e.key !== 'string' || (await this.ctx.storage.get('d:' + e.key))) return json({ ok: true });
      await this.ctx.storage.put('r:' + e.key, e);
      return json({ ok: true });
    }
    if (route === '/del' && req.method === 'POST') {
      const { key } = (await req.json()) as { key: string };
      await this.ctx.storage.put('d:' + key, Date.now()); // tombstone, tidied up by /list after a day
      await this.ctx.storage.delete('r:' + key);
      return json({ ok: true });
    }
    if (route === '/lookup' && req.method === 'POST') {
      const { id } = (await req.json()) as { id: string };
      const hits = [...(await this.ctx.storage.list<{ key: string; id: string }>({ prefix: 'r:' })).values()].filter(v => v.id === id);
      return hits.length === 1 ? json({ key: hits[0].key }) : json({ error: hits.length ? 'ambiguous' : 'not found' }, hits.length ? 409 : 404);
    }
    if (route === '/list') {
      const all = await this.ctx.storage.list<{ key: string; expiresAt: number } & Record<string, unknown>>({ prefix: 'r:' });
      const now = Date.now();
      const rooms: unknown[] = [];
      for (const [k, v] of all) {
        if (v.expiresAt < now - 86_400_000) { await this.ctx.storage.delete(k); continue; } // long gone: tidy up
        // Whitelist: the full room id (`key`) opens the room and must never leave this object.
        const { id, name, createdAt, lastActivity, expiresAt, songs, hasPasscode } = v;
        rooms.push({ id, name, createdAt, lastActivity, expiresAt, songs, hasPasscode });
      }
      const tombs = await this.ctx.storage.list<number>({ prefix: 'd:' });
      for (const [k, at] of tombs) if (at < now - 86_400_000) await this.ctx.storage.delete(k);
      rooms.sort((a, b) => (b as { lastActivity: number }).lastActivity - (a as { lastActivity: number }).lastActivity);
      return json({ rooms });
    }
    return json({ error: 'Not found' }, 404);
  }
}
