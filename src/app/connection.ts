// Room connections. `LiveConnection` talks to the Cloudflare Durable Object over a
// WebSocket. `DemoConnection` runs entirely in the browser (used for the hosted
// preview): it applies the same ops locally and syncs tabs via BroadcastChannel.
import { applyOp, newRoomState, randomId, type EditFocus, type Member, type Op, type Role, type RoomState, type ServerMsg } from '../shared/room';
import { store } from './storage';

export type Status = 'connecting' | 'locked' | 'live' | 'reconnecting' | 'offline' | 'closed' | 'error';

/** The one session kept on this device for use with no signal: the last one opened. Replaced when another is opened. */
interface Saved { roomId: string; state: RoomState; at: number; expires?: number; ttlHours?: number }
const SAVED = 'wr:offline';
const readSaved = (roomId: string): Saved | null => {
  const s = store.get<Saved>(SAVED);
  return s && s.roomId === roomId && s.state && !(s.expires && s.expires < Date.now()) ? s : null;
};

export interface Snapshot {
  status: Status;
  state: RoomState | null;
  me: Member | null;
  members: Member[];
  error?: string;
  /** Set when the passcode or owner link we sent was refused (we are then viewing only). */
  denied?: string;
  /** True when the refusal was the server's guess limiter (the secret was not checked), so it should be kept. */
  deniedRetry?: boolean;
  closedReason?: string;
  /** Deleted this long after the last activity. Absent in demo mode, where nothing is deleted. */
  ttlHours?: number;
  /** Set when the session requires a passcode before viewing or editing. */
  lockedName?: string;
  /** When the copy shown offline was saved (status 'offline'). */
  savedAt?: number;
}

/** A random id for this browser, so several tabs of one person count once in the member list. */
function deviceId(): string {
  let d = store.get<string>('wr:did');
  if (!d || !/^[a-z0-9]{6,24}$/.test(d)) { d = randomId(12); store.set('wr:did', d); }
  return d;
}

export interface RoomConnection {
  subscribe(fn: (s: Snapshot) => void): () => void;
  /** Fire and forget: a failure shows up as a toast. */
  send(op: Op): void;
  /** Resolves when the server accepted the change; rejects with the reason if not. */
  request(op: Op): Promise<void>;
  close(): void;
  closeRoom(): Promise<void>;
  /** Editor or owner: set (or, with '', remove) the editor passcode. */
  setPasscode(passcode: string): Promise<void>;
  /** Broadcast ephemeral editing focus (which song/line this editor is working on). */
  setFocus(focus: EditFocus | null): void;
}

abstract class Base implements RoomConnection {
  protected snap: Snapshot = { status: 'connecting', state: null, me: null, members: [] };
  private subs = new Set<(s: Snapshot) => void>();
  subscribe(fn: (s: Snapshot) => void) { this.subs.add(fn); fn(this.snap); return () => { this.subs.delete(fn); }; }
  protected emit(patch: Partial<Snapshot>) { this.snap = { ...this.snap, ...patch }; this.subs.forEach(f => f(this.snap)); }
  send(op: Op) { this.request(op).catch(e => this.emit({ error: (e as Error).message })); }
  abstract request(op: Op): Promise<void>;
  abstract close(): void;
  abstract closeRoom(): Promise<void>;
  abstract setPasscode(passcode: string): Promise<void>;
  setFocus(_focus: EditFocus | null): void {}
}

export class LiveConnection extends Base {
  private ws: WebSocket | null = null;
  private retry = 0;
  private stopped = false;
  private pingTimer: number | undefined;
  private pending = new Map<string, { ok: () => void; no: (e: Error) => void; timer: number }>();
  private saved: Saved | null;
  private fromSaved = false;

  constructor(private roomId: string, private name: string, private key: string | null, private passcode: string | null = null) {
    super();
    this.saved = readSaved(roomId);
    this.connect();
    // No answer yet: show the copy kept from the last time (read-only) while we keep trying.
    window.setTimeout(() => this.showSaved(), 3000);
  }

  private showSaved() {
    const s = this.saved;
    if (!s || this.stopped || this.snap.status === 'live' || this.snap.status === 'locked' || this.snap.state) return;
    this.fromSaved = true;
    this.emit({ status: 'offline', state: s.state, ttlHours: s.ttlHours, savedAt: s.at, me: { cid: 'offline', name: this.name, role: 'viewer' }, members: [] });
  }
  private keep(state: RoomState, ttlHours?: number) {
    const hours = ttlHours ?? this.snap.ttlHours;
    store.set(SAVED, { roomId: this.roomId, state, at: Date.now(), ttlHours: hours, expires: hours ? state.lastActivity + hours * 3600_000 : undefined } satisfies Saved);
  }
  private forget() { if (store.get<Saved>(SAVED)?.roomId === this.roomId) store.remove(SAVED); }

  private connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const qs = new URLSearchParams({ name: this.name, d: deviceId() }); // the owner key / passcode are NOT put in the URL: they are sent as a message once connected
    const ws = new WebSocket(`${proto}://${location.host}/api/rooms/${this.roomId}/ws?${qs}`);
    this.ws = ws;
    // With a key or passcode, the first hello (as a viewer) is skipped; the reply to our auth message is the real one.
    let skipHello = !!(this.key || this.passcode);
    ws.onopen = () => {
      this.retry = 0;
      if (this.key || this.passcode) ws.send(JSON.stringify({ type: 'auth', ...(this.key ? { key: this.key } : { passcode: this.passcode }) }));
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => ws.readyState === 1 && ws.send('{"type":"ping"}'), 25_000);
    };
    ws.onmessage = ev => {
      let msg: ServerMsg | { type: 'pong' };
      try { msg = JSON.parse(ev.data); } catch { return; }
      switch (msg.type) {
        case 'hello': if (skipHello) { skipHello = false; break; } this.fromSaved = false; this.emit({ status: 'live', me: msg.you, state: msg.state, ttlHours: msg.ttlHours, savedAt: undefined, error: undefined, denied: undefined, deniedRetry: undefined, lockedName: undefined }); this.keep(msg.state, msg.ttlHours); break;
        case 'locked': if (skipHello) { skipHello = false; break; } this.fromSaved = false; this.forget(); this.emit({ status: 'locked', state: null, me: null, members: [], lockedName: msg.name, error: undefined }); break;
        case 'state': this.emit({ state: msg.state }); this.keep(msg.state); break;
        case 'denied': this.emit({ ...(this.snap.state ? {} : { status: 'locked' }), denied: msg.message, deniedRetry: !!msg.retry }); break;
        case 'presence': this.emit({ members: msg.members }); break;
        case 'closed': this.stopped = true; this.forget(); this.emit({ status: 'closed', closedReason: msg.reason }); break;
        case 'ack': this.settle(msg.rid); break;
        case 'error': if (msg.rid && this.pending.has(msg.rid)) this.settle(msg.rid, msg.message); else this.emit({ error: msg.message }); break;
      }
    };
    ws.onclose = async () => {
      clearInterval(this.pingTimer);
      for (const rid of [...this.pending.keys()]) this.settle(rid, 'Connection lost — change may not have saved. Reconnecting…');
      if (this.stopped) return;
      // Distinguish "room gone" from a network blip.
      const res = await fetch(`/api/rooms/${this.roomId}/state`).catch(() => null);
      if (res && res.status === 404) { this.stopped = true; this.forget(); this.emit({ status: 'closed', closedReason: 'This session no longer exists (closed or expired).' }); return; }
      if (this.fromSaved) this.emit({ status: 'offline' });
      else if (!this.snap.state && this.saved) this.showSaved();
      else this.emit({ status: 'reconnecting' });
      const delay = Math.min(10_000, 500 * 2 ** this.retry++) * (0.7 + Math.random() * 0.6);
      setTimeout(() => !this.stopped && this.connect(), delay);
    };
  }

  private settle(rid: string, error?: string) {
    const p = this.pending.get(rid);
    if (!p) return;
    this.pending.delete(rid);
    clearTimeout(p.timer);
    if (error) p.no(new Error(error)); else p.ok();
  }

  private rpc(build: (rid: string) => object): Promise<void> {
    const ws = this.ws;
    if (ws?.readyState !== 1) return Promise.reject(new Error('Not connected — change not sent. Reconnecting…'));
    return new Promise((ok, no) => {
      const rid = Math.random().toString(36).slice(2, 12);
      const timer = window.setTimeout(() => this.settle(rid, 'The server did not answer. Check your connection and try again.'), 10_000);
      this.pending.set(rid, { ok, no, timer });
      ws.send(JSON.stringify(build(rid)));
    });
  }
  request(op: Op): Promise<void> { return this.rpc(rid => ({ type: 'op', op, rid })); }
  async setPasscode(passcode: string): Promise<void> {
    await this.rpc(rid => ({ type: 'setPasscode', passcode, rid }));
    if (!this.key) this.passcode = passcode.trim() || null;
  }
  setFocus(focus: EditFocus | null): void {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type: 'focus', focus }));
  }

  close() {
    this.stopped = true; clearInterval(this.pingTimer); this.ws?.close();
    for (const rid of [...this.pending.keys()]) this.settle(rid, 'Disconnected');
  }

  async closeRoom() {
    const res = await fetch(`/api/rooms/${this.roomId}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: this.key, passcode: this.passcode }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not close');
  }
}

/** Browser-only room for the preview build. Tabs on the same device stay in sync. */
export class DemoConnection extends Base {
  private ch: BroadcastChannel | null = null;
  private storageKey: string;

  constructor(private roomId: string, name: string, role: Role) {
    super();
    this.storageKey = `wr:demo:${roomId}`;
    const state = store.get<RoomState>(this.storageKey) ?? DemoConnection.memory.get(roomId) ?? null;
    const me: Member = { cid: 'me', name, role };
    try {
      this.ch = new BroadcastChannel(`wr-${roomId}`);
      this.ch.onmessage = e => this.emit({ state: e.data as RoomState });
    } catch { /* not supported */ }
    if (!state) this.emit({ status: 'closed', closedReason: 'This demo session does not exist on this device.' });
    else this.emit({ status: 'live', state, me, members: [me] });
  }

  static memory = new Map<string, RoomState>();

  static create(name: string, date?: string, seed: Op[] = [], opts: { ownerName?: string; listed?: boolean } = {}): string {
    const id = Math.random().toString(36).slice(2, 10).padEnd(8, 'x');
    let s: RoomState = { ...newRoomState(id, name, date), ownerName: opts.ownerName, listed: !!opts.listed };
    for (const op of seed) s = applyOp(s, op);
    DemoConnection.memory.set(id, s);
    store.set(`wr:demo:${id}`, s);
    return id;
  }

  static search(query: string) {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const seen = new Map<string, RoomState>();
    for (const [id, s] of DemoConnection.memory) seen.set(id, s);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k?.startsWith('wr:demo:')) continue;
        const s = store.get<RoomState>(k);
        if (s?.id && !seen.has(s.id)) seen.set(s.id, s);
      }
    } catch { /* ignore */ }
    return [...seen.values()]
      .filter(s => s.listed === true && (s.name.toLowerCase().includes(q) || (s.ownerName ?? '').toLowerCase().includes(q)))
      .sort((a, b) => b.lastActivity - a.lastActivity)
      .slice(0, 15)
      .map(s => ({ id: s.id, name: s.name, ownerName: s.ownerName, date: s.date, songs: s.setlist.length, lastActivity: s.lastActivity }));
  }

  async setPasscode(passcode: string): Promise<void> {
    if (!this.snap.state) throw new Error('No session');
    const next = { ...this.snap.state, hasPasscode: !!passcode.trim() };
    DemoConnection.memory.set(this.roomId, next);
    store.set(this.storageKey, next);
    this.emit({ state: next });
  }

  setRole(role: Role) {
    const me = { ...this.snap.me!, role, ...(role === 'viewer' ? { editing: undefined } : {}) };
    if (role === 'viewer') delete me.editing;
    this.emit({ me, members: [me] });
  }
  setFocus(focus: EditFocus | null) {
    if (!this.snap.me) return;
    const me: Member = { ...this.snap.me, ...(focus ? { editing: focus } : { editing: undefined }) };
    if (!focus) delete me.editing;
    this.emit({ me, members: [me] });
  }

  async request(op: Op): Promise<void> {
    if (!this.snap.state) throw new Error('No session');
    const next = { ...applyOp(this.snap.state, op), lastActivity: Date.now() }; // throws with the reason if the op is refused
    DemoConnection.memory.set(this.roomId, next);
    store.set(this.storageKey, next);
    try { this.ch?.postMessage(next); } catch { /* channel closed (e.g. React dev double-mount): other tabs just miss this update */ }
    this.emit({ state: next, error: undefined });
  }

  close() { this.ch?.close(); }
  async closeRoom() {
    DemoConnection.memory.delete(this.roomId);
    store.remove(this.storageKey);
    this.emit({ status: 'closed', closedReason: 'You closed this session.' });
  }
}
