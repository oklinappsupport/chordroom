// Cloudflare Worker: serves the built frontend (static assets) and the /api routes.
// One Durable Object instance per room holds that room's state and WebSockets.
import { DurableObject } from 'cloudflare:workers';
import {
  applyOp, cleanDate, cleanName, newRoomState, randomId,
  type ClientMsg, type Member, type RoomState, type ServerMsg,
} from '../shared/room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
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
      const { name, date } = body as { name?: unknown; date?: unknown };
      const id = randomId(16);
      const leaderKey = randomId(LEADER_KEY_LEN);
      const stub = env.ROOM.get(env.ROOM.idFromName(id));
      const res = await stub.fetch('https://room/init', {
        method: 'POST',
        body: JSON.stringify({ id, name: cleanName(name), date: cleanDate(date), leaderHash: await sha256(leaderKey) }),
      });
      if (!res.ok) return json({ error: 'Could not create room' }, 500);
      return json({ id, leaderKey });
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
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

interface Attachment extends Member {}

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

  /** Write first, then remember: if the write fails the in-memory copy must not run ahead of storage. */
  private async save(s: RoomState) {
    await this.ctx.storage.put('state', s);
    await this.ctx.storage.setAlarm(s.lastActivity + this.ttlMs);
    this.state = s;
  }

  // Wrong-key guesses: after too many in an hour, check the key at most once per 10 s.
  // (A hard lockout would let an attacker lock the real leader out.)
  private fails = 0;
  private failsSince = 0;
  private lastCheck = 0;

  private async isLeader(key: unknown): Promise<boolean> {
    const k = normKey(key);
    if (!k) return false;
    const now = Date.now();
    if (now - this.failsSince > 3600_000) { this.fails = 0; this.failsSince = now; }
    if (this.fails >= 30 && now - this.lastCheck < 10_000) return false;
    this.lastCheck = now;
    const h = await this.ctx.storage.get<string>('leaderHash');
    const ok = !!h && safeEq(h, await sha256(k));
    if (!ok) this.fails++;
    return ok;
  }

  private members(): Member[] {
    return this.ctx.getWebSockets().map(ws => ws.deserializeAttachment() as Attachment).filter(Boolean);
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
      const { id, name, date, leaderHash } = (await req.json()) as { id: string; name: string; date?: string; leaderHash: string };
      await this.ctx.storage.put('leaderHash', leaderHash);
      await this.save(newRoomState(id, name, date));
      return json({ ok: true });
    }

    const s = await this.load();
    if (!s) return json({ error: 'Room not found or expired' }, 404);

    if (route === '/state') return json(s);

    if (route === '/close' && req.method === 'POST') {
      const raw = await req.text();
      const { key } = (raw.length < 512 ? (() => { try { return JSON.parse(raw); } catch { return {}; } })() : {}) as { key?: unknown };
      if (!(await this.isLeader(key))) return json({ error: 'Only the leader can close the room' }, 403);
      await this.destroy('The leader closed this session');
      return json({ ok: true });
    }

    if (route === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected WebSocket' }, 426);
      if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return json({ error: 'This session is full right now' }, 429);
      // Everyone joins as a musician. A leader proves the key with an {type:'auth'} message, so the key never appears in a URL (or in logs).
      const name = (url.searchParams.get('name') || 'Musician').slice(0, 40);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const me: Attachment = { cid: randomId(8), name, role: 'musician' };
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(me);
      server.send(JSON.stringify({ type: 'hello', you: me, state: s } satisfies ServerMsg));
      this.broadcast({ type: 'presence', members: this.members() });
      // Joining only counts as activity now and then: it must not be a free write for anyone holding the link.
      if (Date.now() - s.lastActivity > JOIN_WRITE_EVERY_MS) await this.save({ ...s, lastActivity: Date.now() });
      return new Response(null, { status: 101, webSocket: client });
    }

    return json({ error: 'Not found' }, 404);
  }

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
      const ok = me.role === 'leader' || (await this.isLeader(msg.key));
      if (ok && me.role !== 'leader') {
        me.role = 'leader';
        ws.serializeAttachment(me);
        this.broadcast({ type: 'presence', members: this.members() });
      }
      ws.send(JSON.stringify({ type: 'hello', you: me, state: s } satisfies ServerMsg));
      return;
    }
    if (msg.type !== 'op') return;
    const rid = typeof msg.rid === 'string' ? msg.rid.slice(0, 32) : undefined;
    const fail = (message: string) => ws.send(JSON.stringify({ type: 'error', message, ...(rid ? { rid } : {}) } satisfies ServerMsg));
    if (me.role !== 'leader') return fail('Only the leader can change the session');
    let next: RoomState;
    try { next = { ...applyOp(s, msg.op), lastActivity: Date.now() }; } catch (e) { return fail((e as Error).message); }
    try { await this.save(next); } catch { return fail('Could not save that change'); }
    this.broadcast({ type: 'state', state: next });
    if (rid) ws.send(JSON.stringify({ type: 'ack', rid } satisfies ServerMsg));
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* already closed */ }
    this.broadcast({ type: 'presence', members: this.members().filter(m => m.cid !== (ws.deserializeAttachment() as Attachment)?.cid) });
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
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.state = null;
  }
}
