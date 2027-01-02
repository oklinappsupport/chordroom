// Cloudflare Worker: serves the built frontend (static assets) and the /api routes.
// One Durable Object instance per room holds that room's state and WebSockets.
import { DurableObject } from 'cloudflare:workers';
import {
  applyOp, canEdit, checkPasscode, cleanDate, cleanFocus, cleanName, cleanOwnerName, newRoomState, normPasscode, parseGoogleDocId, randomId,
  type ClientMsg, type EditFocus, type Member, type Role, type RoomState, type ServerMsg,
} from '../shared/room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  REGISTRY: DurableObjectNamespace<Registry>;
  /** Optional secret that switches on GET /api/admin/rooms (see DEPLOY.md). */
  ADMIN_TOKEN?: string;
  ASSETS: Fetcher;
  /** Inactivity before a room is deleted. Default 168h = 7 days. */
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
    if (h.host === url.host) return true;
    const localReq = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    const localOrigin = h.hostname === 'localhost' || h.hostname === '127.0.0.1';
    return localReq && localOrigin;
  } catch { return false; }
}

function roomTtlHours(env: Env): number {
  const h = Number(env.ROOM_TTL_HOURS ?? 168);
  return Number.isFinite(h) && h >= 1 ? h : 168;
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

const MAX_GDOC_BYTES = 250_000;
const isGoogleHost = (host: string) => {
  const h = host.toLowerCase();
  return h === 'docs.google.com' || h.endsWith('.googleusercontent.com');
};

/** Fetch a publicly shared ("Anyone with the link") Google Doc as plain text, with strict host checks against SSRF. */
async function fetchGoogleDocText(id: string): Promise<{ text?: string; error?: string; status?: number }> {
  let target = `https://docs.google.com/document/d/${id}/export?format=txt`;
  for (let hop = 0; hop < 4; hop++) {
    let res: Response;
    try {
      res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { accept: 'text/plain,*/*;q=0.5' } });
    } catch {
      return { error: 'Could not reach Google Docs. Try again in a moment.', status: 502 };
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return { error: 'Google Docs returned an unexpected redirect.', status: 502 };
      let next: URL;
      try { next = new URL(loc, target); } catch { return { error: 'Google Docs returned an unexpected redirect.', status: 502 }; }
      if (next.protocol !== 'https:' || !isGoogleHost(next.hostname)) {
        return { error: 'That Google Doc isn’t shared publicly. Set sharing to “Anyone with the link” (Viewer) and try again.', status: 403 };
      }
      target = next.toString();
      continue;
    }
    if (res.status === 404) return { error: 'Google Doc not found. Check the link.', status: 404 };
    if (res.status === 401 || res.status === 403) {
      return { error: 'That Google Doc isn’t shared publicly. Set sharing to “Anyone with the link” (Viewer) and try again.', status: 403 };
    }
    if (!res.ok) return { error: `Google Docs returned HTTP ${res.status}.`, status: 502 };
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (ct.includes('text/html')) {
      return { error: 'That Google Doc isn’t shared publicly. Set sharing to “Anyone with the link” (Viewer) and try again.', status: 403 };
    }
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_GDOC_BYTES) return { error: 'That document is too large (max 250 KB of text).', status: 413 };
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > MAX_GDOC_BYTES) return { error: 'That document is too large (max 250 KB of text).', status: 413 };
    const text = new TextDecoder('utf-8').decode(bytes).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    return { text };
  }
  return { error: 'Too many redirects from Google Docs.', status: 502 };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === '/api/import/gdoc' && req.method === 'POST') {
      if (!originOk(req, url)) return json({ error: 'Not allowed' }, 403);
      if (!(req.headers.get('content-type') ?? '').includes('application/json')) return json({ error: 'Expected JSON' }, 415);
      const raw = await req.text();
      if (raw.length > 2048) return json({ error: 'Request too large' }, 413);
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return json({ error: 'Bad request' }, 400); }
      const docUrl = body && typeof body === 'object' ? (body as { url?: unknown }).url : undefined;
      if (typeof docUrl !== 'string') return json({ error: 'Paste a Google Docs link' }, 400);
      const id = parseGoogleDocId(docUrl);
      if (!id) return json({ error: 'That doesn’t look like a Google Docs link (docs.google.com/document/d/…)' }, 400);
      const out = await fetchGoogleDocText(id);
      if (out.error) return json({ error: out.error }, out.status ?? 400);
      return json({ text: out.text ?? '', id });
    }

    if (url.pathname === '/api/rooms/search' && req.method === 'GET') {
      if (!originOk(req, url)) return json({ error: 'Not allowed' }, 403);
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 60);
      if (q.length < 2) return json({ error: 'Enter at least 2 characters to search' }, 400);
      const res = await env.REGISTRY.get(env.REGISTRY.idFromName('all')).fetch('https://registry/search', {
        method: 'POST',
        body: JSON.stringify({ q }),
      });
      if (!res.ok) return json({ error: 'Could not search sessions' }, 502);
      return json(await res.json());
    }

    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (!originOk(req, url)) return json({ error: 'Not allowed' }, 403);
      if (!(req.headers.get('content-type') ?? '').includes('application/json')) return json({ error: 'Expected JSON' }, 415);
      const text = await req.text();
      if (text.length > 2048) return json({ error: 'Request too large' }, 413);
      let body: unknown;
      try { body = JSON.parse(text); } catch { return json({ error: 'Bad request' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Bad request' }, 400);
      const { name, date, passcode, ownerName, listed } = body as { name?: unknown; date?: unknown; passcode?: unknown; ownerName?: unknown; listed?: unknown };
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
        body: JSON.stringify({
          id, name: cleanName(name), date: cleanDate(date), ownerName: cleanOwnerName(ownerName), listed: listed === true,
          leaderHash: await sha256(leaderKey), ...(pass ? { passSalt, passHash: await sha256(passSalt + pass) } : {}),
        }),
      });
      if (!res.ok) return json({ error: 'Could not create room' }, 500);
      return json({ id, leaderKey });
    }

    if (url.pathname === '/api/admin/rooms' && req.method === 'GET') {
      const denied = await adminDenied(req, env);
      if (denied) return denied;
      const res = await env.REGISTRY.get(env.REGISTRY.idFromName('all')).fetch('https://registry/list');
      const rooms = ((await res.json()) as { rooms: unknown[] }).rooms;
      return json({ now: Date.now(), ttlHours: roomTtlHours(env), rooms });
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
      if (found.status === 409) return json({ error: 'Multiple sessions share that short id; cannot delete unambiguously' }, 409);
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
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    }
    return res;
  },
} satisfies ExportedHandler<Env>;

/** `did` is a per-device id sent by the browser, so several tabs of one person count once in the list. */
interface Attachment extends Member { did: string; /** False while waiting for the session passcode on a locked room. */ authed?: boolean }
const RANK: Record<string, number> = { viewer: 0, editor: 1, owner: 2 };
const BUSY_MSG = 'Too many wrong tries on this session. Wait a few seconds and try again.';

export class Room extends DurableObject<Env> {
  private state: RoomState | null | undefined; // undefined = not loaded yet
  private lock: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keep-alive pings without waking the object from hibernation.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
  }

  private runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.then(() => undefined, () => undefined);
    return run;
  }

  private get ttlMs() {
    return roomTtlHours(this.env) * 3600_000;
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
    const entry = {
      id: s.id.slice(0, 6), key: s.id, name: s.name, ownerName: s.ownerName, date: s.date, listed: !!s.listed,
      createdAt: s.createdAt, lastActivity: s.lastActivity, expiresAt: s.lastActivity + this.ttlMs, songs: s.setlist.length, hasPasscode: !!s.hasPasscode,
    };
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
  // (A hard lockout would let an attacker lock the real owner out.) Once failures reach 5 it is also kept in
  // storage, so letting the object go idle (hibernate / be evicted) does not hand out a fresh allowance.
  private lim: { fails: number; since: number; last: number } | null = null;
  private limLoad: Promise<{ fails: number; since: number; last: number }> | null = null;
  /** Bumped whenever the passcode changes, so a check that started against the old passcode cannot finish as a success. */
  private passEpoch = 0;

  private async loadLimiter() {
    if (this.lim) return this.lim;
    if (!this.limLoad) {
      this.limLoad = this.ctx.storage.get<{ fails: number; since: number; last: number }>('limiter')
        .then(stored => (this.lim = stored ?? { fails: 0, since: Date.now(), last: 0 }))
        .catch(err => { this.limLoad = null; throw err; });
    }
    return this.limLoad;
  }

  /** Runs one secret check under the limiter. `test` compares the secret with what is stored. 'busy' = not checked (too many wrong tries). */
  private async guarded(test: () => Promise<boolean>): Promise<boolean | 'busy'> {
    const L = await this.loadLimiter();
    const now = Date.now();
    if (now - L.since > 3600_000) { L.fails = 0; L.since = now; }
    if (L.fails >= 30 && now - L.last < 10_000) return 'busy';
    L.last = now;
    // Count before awaiting so concurrent guesses cannot all slip through under the limit.
    L.fails++;
    let ok = false;
    try {
      ok = await test();
    } catch (e) {
      L.fails = Math.max(0, L.fails - 1);
      throw e;
    }
    if (ok) {
      L.fails = Math.max(0, L.fails - 1);
    } else if (L.fails >= 5) {
      try { await this.ctx.storage.put('limiter', { ...L }); } catch { /* best effort */ }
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
      if (!a || a.authed === false || a.cid === except) continue;
      const dev = a.did ?? a.cid; // sockets attached by an older version have no device id
      const prev = byDevice.get(dev);
      const better = !prev
        || (RANK[a.role] ?? 0) > (RANK[prev.role] ?? 0)
        || ((RANK[a.role] ?? 0) === (RANK[prev.role] ?? 0) && !!a.editing && !prev.editing);
      if (better) byDevice.set(dev, a);
    }
    const seen = new Map<string, number>();
    return [...byDevice.values()].map(a => {
      const n = (seen.get(a.name.toLowerCase()) ?? 0) + 1;
      seen.set(a.name.toLowerCase(), n);
      return { cid: a.cid, name: n > 1 ? `${a.name} (${n})` : a.name, role: a.role, ...(a.editing ? { editing: a.editing } : {}) };
    });
  }

  private safeSend(ws: WebSocket, data: string) {
    try { ws.send(data); } catch { /* socket already gone */ }
  }

  private broadcast(msg: ServerMsg) {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (msg.type !== 'closed') {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (a?.authed === false) continue;
      }
      this.safeSend(ws, data);
    }
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const route = url.pathname;

    if (route === '/init' && req.method === 'POST') {
      const body = (await req.json()) as { id: string; name: string; date?: string; ownerName?: string; listed?: boolean; leaderHash: string; passHash?: string; passSalt?: string };
      return this.runExclusive(async () => {
        if (await this.load()) return json({ error: 'exists' }, 409);
        const { id, name, date, ownerName, listed, leaderHash, passHash, passSalt } = body;
        await this.ctx.storage.put('leaderHash', leaderHash);
        if (passHash && passSalt) { await this.ctx.storage.put('passHash', passHash); await this.ctx.storage.put('passSalt', passSalt); }
        await this.save({ ...newRoomState(id, name, date), hasPasscode: !!passHash, ownerName: cleanOwnerName(ownerName), listed: !!listed });
        return json({ ok: true });
      });
    }

    const s = await this.load();
    if (!s) return json({ error: 'Room not found or expired' }, 404);

    if (route === '/state') {
      if (s.hasPasscode) return json({ id: s.id, name: s.name, date: s.date, hasPasscode: true });
      return json(s);
    }

    // Only reachable from the Worker itself (the public routes never forward this path): the site admin closes a room.
    if (route === '/admin-close' && req.method === 'POST') {
      await this.runExclusive(() => this.destroy('This session was closed by the site administrator'));
      return json({ ok: true });
    }

    // Any editor (owner or passcode holder) is intentionally permitted to close the session.
    if (route === '/close' && req.method === 'POST') {
      const raw = await req.text();
      const body = raw.length < 512 ? (() => { try { return JSON.parse(raw) as unknown; } catch { return null; } })() : null;
      const { key, passcode } = (body && typeof body === 'object' ? body : {}) as { key?: unknown; passcode?: unknown };
      const byKey = await this.isOwnerKey(key);
      const epoch = this.passEpoch;
      const byPass = byKey === true ? true : await this.isPasscode(passcode);
      if (byKey !== true && byPass !== true) {
        return byKey === 'busy' || byPass === 'busy' ? json({ error: BUSY_MSG }, 429) : json({ error: 'Only an editor can close the session' }, 403);
      }
      return this.runExclusive(async () => {
        if (!(await this.load())) return json({ error: 'Room not found or expired' }, 404);
        if (byKey !== true && epoch !== this.passEpoch) return json({ error: 'Only an editor can close the session' }, 403);
        await this.destroy('An editor closed this session');
        return json({ ok: true });
      });
    }

    if (route === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected WebSocket' }, 426);
      if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return json({ error: 'This session is full right now' }, 429);
      // Everyone joins as a viewer. The owner key or the editor passcode is proved with an {type:'auth'} message, so it never appears in a URL (or in logs).
      const name = (url.searchParams.get('name') ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) || 'Guest';
      const did = /^[a-z0-9]{6,24}$/.test(url.searchParams.get('d') ?? '') ? (url.searchParams.get('d') as string) : randomId(8);
      // Joining only counts as activity now and then: it must not be a free write for anyone holding the link.
      // Saved before the hello, so the countdown on this screen starts from the new deadline.
      const joined = await this.runExclusive(async () => {
        const live = await this.load();
        if (!live) return null;
        if (Date.now() - live.lastActivity > JOIN_WRITE_EVERY_MS) {
          const updated = { ...live, lastActivity: Date.now() };
          await this.save(updated);
          return updated;
        }
        return live;
      });
      if (!joined) return json({ error: 'Room not found or expired' }, 404);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const me: Attachment = { cid: randomId(8), name, role: 'viewer', did, authed: !joined.hasPasscode };
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(me);
      if (joined.hasPasscode) {
        this.safeSend(server, JSON.stringify({ type: 'locked', name: joined.name, date: joined.date } satisfies ServerMsg));
      } else {
        this.safeSend(server, JSON.stringify(this.hello(me, joined)));
        this.broadcast({ type: 'presence', members: this.members() });
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    return json({ error: 'Not found' }, 404);
  }

  private publicMe(a: Attachment): Member { return { cid: a.cid, name: a.name, role: a.role, ...(a.editing ? { editing: a.editing } : {}) }; }
  private hello(a: Attachment, state: RoomState): ServerMsg { return { type: 'hello', you: this.publicMe(a), state, ttlHours: this.ttlMs / 3600_000 }; }

  private bucket = new WeakMap<WebSocket, { at: number; n: number }>();

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' && raw.byteLength > MAX_MSG_CHARS * 4) { try { ws.close(1009, 'too big'); } catch { /* gone */ } return; }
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
        const changed = RANK[want] > (RANK[cur.role] ?? 0) || cur.authed === false;
        cur.authed = true;
        if (RANK[want] > (RANK[cur.role] ?? 0)) cur.role = want;
        if (changed) {
          ws.serializeAttachment(cur);
          this.broadcast({ type: 'presence', members: this.members() });
        }
        this.safeSend(ws, JSON.stringify(this.hello(cur, fresh)));
      } else if (want) {
        const message = ok === 'busy' ? BUSY_MSG : want === 'owner' ? 'That owner link is not valid' : 'That passcode is not right';
        this.safeSend(ws, JSON.stringify({ type: 'denied', message, ...(ok === 'busy' ? { retry: true } : {}) } satisfies ServerMsg));
        if (cur.authed !== false) this.safeSend(ws, JSON.stringify(this.hello(cur, fresh)));
      } else if (cur.authed !== false) {
        this.safeSend(ws, JSON.stringify(this.hello(cur, fresh)));
      } else {
        this.safeSend(ws, JSON.stringify({ type: 'locked', name: fresh.name, date: fresh.date } satisfies ServerMsg));
      }
      return;
    }
    if (me.authed === false) return;
    if (msg.type === 'focus') {
      if (!canEdit(me.role)) return;
      const next: EditFocus | null = cleanFocus(msg.focus);
      const prev = me.editing ?? null;
      if (prev?.songId === next?.songId && prev?.line === next?.line && prev?.kind === next?.kind) return;
      if (next) me.editing = next; else delete me.editing;
      ws.serializeAttachment(me);
      this.broadcast({ type: 'presence', members: this.members() });
      return;
    }
    const rid = typeof (msg as { rid?: unknown }).rid === 'string' ? ((msg as { rid: string }).rid).slice(0, 32) : undefined;
    const fail = (message: string) => this.safeSend(ws, JSON.stringify({ type: 'error', message, ...(rid ? { rid } : {}) } satisfies ServerMsg));

    // Any editor (owner or passcode holder) is intentionally permitted to set or rotate the passcode.
    if (msg.type === 'setPasscode') {
      if (!canEdit(me.role)) return fail('Only editors can change the passcode');
      const rawPass = typeof msg.passcode === 'string' ? msg.passcode.trim() : '';
      let pass = '';
      if (rawPass) { try { pass = checkPasscode(rawPass); } catch (e) { return fail((e as Error).message); } }
      await this.runExclusive(async () => {
        const cur = ws.deserializeAttachment() as Attachment | null;
        if (!canEdit(cur?.role)) { fail('Only editors can change the passcode'); return; }
        const live = await this.load();
        if (!live) return;
        let ns: RoomState;
        try {
          const salt = randomId(16);
          const passHash = pass ? await sha256(salt + pass) : '';
          if (pass) await this.ctx.storage.put({ passHash, passSalt: salt });
          else await this.ctx.storage.delete(['passHash', 'passSalt']);
          this.passEpoch++; // right after the write: any passcode check still in flight against the old hash now fails
          ns = { ...live, hasPasscode: !!pass };
          await this.save(ns);
          this.register(ns, true);
        } catch { fail('Could not save that change'); return; }
        // When a passcode is set or rotated, other non-owner sockets must re-enter the new passcode before viewing or editing.
        // When the passcode is cleared, unlock any waiting sockets and return other editors to viewer.
        for (const other of this.ctx.getWebSockets()) {
          const a = other.deserializeAttachment() as Attachment | null;
          if (!a) continue;
          if (pass) {
            if (other !== ws && a.role !== 'owner') {
              a.role = 'viewer';
              a.authed = false;
              delete a.editing;
              try { other.serializeAttachment(a); } catch { /* gone */ }
              this.safeSend(other, JSON.stringify({ type: 'locked', name: ns.name, date: ns.date } satisfies ServerMsg));
            }
          } else if (a.authed === false || (other !== ws && a.role === 'editor')) {
            a.authed = true;
            if (other !== ws && a.role === 'editor') { a.role = 'viewer'; delete a.editing; }
            try { other.serializeAttachment(a); } catch { /* gone */ }
            this.safeSend(other, JSON.stringify(this.hello(a, ns)));
          }
        }
        this.broadcast({ type: 'state', state: ns });
        this.broadcast({ type: 'presence', members: this.members() });
        if (rid) this.safeSend(ws, JSON.stringify({ type: 'ack', rid } satisfies ServerMsg));
      });
      return;
    }
    if (msg.type !== 'op') return;
    if (!canEdit(me.role)) return fail('You are viewing only. Enter the editor passcode to change the session.');
    await this.runExclusive(async () => {
      const cur = ws.deserializeAttachment() as Attachment | null;
      if (!canEdit(cur?.role)) { fail('You are viewing only. Enter the editor passcode to change the session.'); return; }
      const live = await this.load();
      if (!live) return;
      let next: RoomState;
      try { next = { ...applyOp(live, msg.op), lastActivity: Date.now() }; } catch (e) { fail((e as Error).message); return; }
      try { await this.save(next); } catch { fail('Could not save that change'); return; }
      if (msg.op.t === 'setListed' || msg.op.t === 'setOwner' || msg.op.t === 'rename' || (next.listed && (msg.op.t === 'addSong' || msg.op.t === 'removeSong'))) this.register(next, true);
      this.broadcast({ type: 'state', state: next });
      if (rid) this.safeSend(ws, JSON.stringify({ type: 'ack', rid } satisfies ServerMsg));
    });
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
    await this.runExclusive(async () => {
      const s = await this.load();
      if (!s) return;
      const deadline = s.lastActivity + this.ttlMs;
      if (Date.now() >= deadline) await this.destroy('This session expired after inactivity');
      else await this.ctx.storage.setAlarm(deadline);
    });
  }

  private async destroy(reason: string) {
    this.broadcast({ type: 'closed', reason });
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(4000, 'closed'); } catch { /* ignore */ } }
    const id = this.state?.id;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.state = null;
    this.lim = null;
    this.limLoad = null;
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
    if (route === '/search' && req.method === 'POST') {
      let q = '';
      try { q = String(((await req.json()) as { q?: unknown }).q ?? '').trim().toLowerCase().slice(0, 60); } catch { /* bad body */ }
      if (q.length < 2) return json({ rooms: [] });
      const all = await this.ctx.storage.list<{
        key: string; name: string; ownerName?: string; date?: string; listed?: boolean; expiresAt: number; lastActivity: number; songs: number;
      }>({ prefix: 'r:' });
      const now = Date.now();
      const hits = [...all.values()]
        .filter(v => v.listed === true && v.expiresAt > now && (
          v.name.toLowerCase().includes(q) || (v.ownerName ?? '').toLowerCase().includes(q)
        ))
        .sort((a, b) => b.lastActivity - a.lastActivity)
        .slice(0, 15)
        // Only opt-in listed rooms ever return their full room id (`key`) outside this object.
        .map(v => ({ id: v.key, name: v.name, ownerName: v.ownerName, date: v.date, songs: v.songs, lastActivity: v.lastActivity }));
      return json({ rooms: hits });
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
      const expiredRooms: string[] = [];
      for (const [k, v] of all) {
        if (v.expiresAt < now - 86_400_000) { expiredRooms.push(k); continue; } // long gone: tidy up
        // Whitelist: the full room id (`key`) opens the room and must never leave this object.
        const { id, name, createdAt, lastActivity, expiresAt, songs, hasPasscode } = v;
        rooms.push({ id, name, createdAt, lastActivity, expiresAt, songs, hasPasscode });
      }
      const tombs = await this.ctx.storage.list<number>({ prefix: 'd:' });
      const expiredTombs: string[] = [];
      for (const [k, at] of tombs) if (at < now - 86_400_000) expiredTombs.push(k);
      const stale = [...expiredRooms, ...expiredTombs];
      for (let i = 0; i < stale.length; i += 128) await this.ctx.storage.delete(stale.slice(i, i + 128));
      rooms.sort((a, b) => (b as { lastActivity: number }).lastActivity - (a as { lastActivity: number }).lastActivity);
      return json({ rooms });
    }
    return json({ error: 'Not found' }, 404);
  }
}
