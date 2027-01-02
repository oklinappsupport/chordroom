// Room state + operations. Shared by the Durable Object (authoritative) and the
// browser (demo mode / optimistic rendering), so both apply ops identically.

export interface SetlistItem {
  id: string;
  /** Song content in ChordPro, in its original key. */
  chordpro: string;
  /** Original pasted chords-over-lyrics text, kept so the song can be re-imported with a newer parser. */
  source?: string;
  title: string;
  originalKey?: string;
  /** Official key for this session (leader-controlled). */
  officialKey?: string;
  note?: string;
  /** 'note' = a page of plain text (announcement, prayer, order of service), not a song. */
  kind?: 'note';
}

export interface RoomState {
  id: string;
  name: string;
  date?: string;
  createdAt: number;
  lastActivity: number;
  setlist: SetlistItem[];
  currentId: string | null;
  version: number;
  /** True when an editor passcode is set (the passcode itself is never stored in the clear). */
  hasPasscode?: boolean;
  /** Display name of the person who created the session (used when listed in search). */
  ownerName?: string;
  /** Opt-in: true when editors allow finding this session by session or owner name on the home page. */
  listed?: boolean;
}

export interface SearchResult {
  id: string;
  name: string;
  ownerName?: string;
  date?: string;
  songs: number;
  lastActivity: number;
}

/** owner: has the owner key. editor: knows the passcode. viewer: neither (read only). */
export type Role = 'owner' | 'editor' | 'viewer';
/** Ephemeral indicator of which song (and optional line) an editor is currently editing. */
export interface EditFocus {
  songId: string;
  line?: number;
  kind?: 'chord' | 'add' | 'line' | 'text' | 'grid';
}
export interface Member { cid: string; name: string; role: Role; editing?: EditFocus }
export const canEdit = (r: Role | undefined) => r === 'owner' || r === 'editor';

export type Op =
  | { t: 'addSong'; item: SetlistItem; index?: number }
  | { t: 'updateSong'; id: string; patch: Partial<Omit<SetlistItem, 'id'>> }
  | { t: 'removeSong'; id: string }
  | { t: 'move'; id: string; to: number }
  | { t: 'setCurrent'; id: string | null }
  | { t: 'rename'; name: string; date?: string }
  | { t: 'setListed'; listed: boolean }
  | { t: 'setOwner'; ownerName: string };

/** Messages server → client */
export type ServerMsg =
  /** `ttlHours`: the session is deleted this long after `state.lastActivity`. */
  | { type: 'hello'; you: Member; state: RoomState; ttlHours?: number }
  /** Sent when the room requires a session passcode before viewing or editing. */
  | { type: 'locked'; name: string; date?: string }
  | { type: 'state'; state: RoomState }
  | { type: 'presence'; members: Member[] }
  | { type: 'closed'; reason: string }
  /** `retry`: the secret was not checked (too many wrong tries on this room), so it may still be right. */
  | { type: 'denied'; message: string; retry?: boolean }
  | { type: 'ack'; rid: string }
  | { type: 'error'; message: string; rid?: string };

/** Messages client → server */
/** `rid` (optional) asks the server to answer this op with an ack or an error carrying the same id. */
export type ClientMsg =
  | { type: 'op'; op: Op; rid?: string }
  | { type: 'auth'; key?: string; passcode?: string }
  | { type: 'setPasscode'; passcode: string; rid?: string }
  | { type: 'focus'; focus: EditFocus | null }
  | { type: 'ping' };

export const MAX_SONGS = 40;
export const MAX_SONG_CHARS = 20_000;
export const MAX_TITLE = 200;
export const MAX_NOTE = 2_000;
/** Cap on the whole room as JSON in UTF-8 bytes. The Durable Object stores it as one value (hard limit 2 MiB), and CJK text is 3 bytes per character. */
export const MAX_ROOM_BYTES = 1_500_000;
/** Fallback character cap if TextEncoder is unavailable (keeps 3-byte CJK text under 1.5 MB). */
export const MAX_ROOM_CHARS = 500_000;

const ID_RE = /^[a-z0-9]{1,16}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isStr = (v: unknown): v is string => typeof v === 'string';

/** Room name: any text, trimmed and capped. */
export function cleanName(v: unknown): string {
  return isStr(v) ? v.trim().slice(0, 120) : '';
}
/** Session date: YYYY-MM-DD or nothing. */
export function cleanDate(v: unknown): string | undefined {
  return isStr(v) && DATE_RE.test(v) ? v : undefined;
}
/** Validate an ephemeral editor-focus payload from a client. Returns null when invalid or empty. */
const FOCUS_KINDS = new Set(['chord', 'add', 'line', 'text', 'grid']);
export function cleanFocus(v: unknown): EditFocus | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  if (!isStr(r.songId) || !ID_RE.test(r.songId)) return null;
  const out: EditFocus = { songId: r.songId };
  if (typeof r.line === 'number' && Number.isInteger(r.line) && r.line >= 0 && r.line < 1000) out.line = r.line;
  if (isStr(r.kind) && FOCUS_KINDS.has(r.kind)) out.kind = r.kind as EditFocus['kind'];
  return out;
}

/** Display name of the session creator: strip control chars, trim, cap at 40 chars. */
export function cleanOwnerName(v: unknown): string | undefined {
  const s = isStr(v) ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : '';
  return s || undefined;
}

function optStr(v: unknown, max: number, what: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isStr(v)) throw new Error(`${what} must be text`);
  if (v.length > max) throw new Error(`${what} is too long`);
  return v;
}

/** Whitelist the fields of a song. Anything else a client sends is dropped. */
function cleanFields(raw: unknown, requireText: boolean): Partial<SetlistItem> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Bad song');
  const r = raw as Record<string, unknown>;
  const out: Partial<SetlistItem> = {};
  if ('chordpro' in r || requireText) {
    if (!isStr(r.chordpro)) throw new Error('Song text is missing');
    if (r.chordpro.length > MAX_SONG_CHARS) throw new Error('Song is too long');
    out.chordpro = r.chordpro;
  }
  if ('source' in r) out.source = optStr(r.source, MAX_SONG_CHARS, 'Original text');
  if ('title' in r || requireText) {
    if (!isStr(r.title)) throw new Error('Title must be text');
    if (r.title.length > MAX_TITLE) throw new Error('Title is too long');
    out.title = r.title;
  }
  if ('originalKey' in r) out.originalKey = optStr(r.originalKey, 12, 'Key');
  if ('officialKey' in r) out.officialKey = optStr(r.officialKey, 12, 'Key');
  if ('kind' in r) { if (r.kind !== undefined && r.kind !== 'note') throw new Error('Bad kind'); out.kind = r.kind as 'note' | undefined; }
  if ('note' in r) out.note = optStr(r.note, MAX_NOTE, 'Note');
  return out;
}

const utf8Encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
const roomSize = (s: RoomState): number => {
  const json = JSON.stringify(s);
  return utf8Encoder ? utf8Encoder.encode(json).byteLength : json.length;
};
const roomLimit = () => (utf8Encoder ? MAX_ROOM_BYTES : MAX_ROOM_CHARS);

/** Refuse changes that push the room over budget (shrinking a room that is already over is always allowed). */
function checkBudget(s: RoomState, prev: RoomState): RoomState {
  const n = roomSize(s);
  if (n > roomLimit() && n > roomSize(prev)) throw new Error('This session is full — remove a song or shorten some text');
  return s;
}

export function applyOp(s: RoomState, op: Op): RoomState {
  if (!op || typeof op !== 'object') throw new Error('Bad request');
  const setlist = [...s.setlist];
  let currentId = s.currentId;
  const needId = (id: unknown): string => { if (!isStr(id)) throw new Error('Bad song id'); return id; };
  switch (op.t) {
    case 'addSong': {
      if (setlist.length >= MAX_SONGS) throw new Error(`A room can hold at most ${MAX_SONGS} songs`);
      const id = (op.item as { id?: unknown } | undefined)?.id;
      if (!isStr(id) || !ID_RE.test(id)) throw new Error('Bad song id');
      if (setlist.some(x => x.id === id)) throw new Error('That song is already in the list');
      const item = { id, ...cleanFields(op.item, true) } as SetlistItem;
      const idx = op.index;
      const at = typeof idx !== 'number' || !Number.isInteger(idx) ? setlist.length : Math.max(0, Math.min(idx, setlist.length));
      setlist.splice(at, 0, item);
      if (!currentId) currentId = item.id;
      break;
    }
    case 'updateSong': {
      const i = setlist.findIndex(x => x.id === needId(op.id));
      if (i < 0) throw new Error('No such song');
      setlist[i] = { ...setlist[i], ...cleanFields(op.patch, false), id: op.id };
      break;
    }
    case 'removeSong': {
      const i = setlist.findIndex(x => x.id === needId(op.id));
      if (i < 0) return s;
      setlist.splice(i, 1);
      if (currentId === op.id) currentId = setlist[Math.min(i, setlist.length - 1)]?.id ?? null;
      break;
    }
    case 'move': {
      const i = setlist.findIndex(x => x.id === needId(op.id));
      if (i < 0) return s;
      if (typeof op.to !== 'number' || !Number.isInteger(op.to)) throw new Error('Bad position');
      const [it] = setlist.splice(i, 1);
      setlist.splice(Math.max(0, Math.min(op.to, setlist.length)), 0, it);
      break;
    }
    case 'setCurrent':
      if (op.id !== null && !setlist.some(x => x.id === needId(op.id))) throw new Error('No such song');
      currentId = op.id;
      break;
    case 'rename':
      return { ...s, name: cleanName(op.name) || s.name, date: cleanDate(op.date), version: s.version + 1 };
    case 'setListed':
      if (typeof op.listed !== 'boolean') throw new Error('Bad listed flag');
      return { ...s, listed: op.listed, version: s.version + 1 };
    case 'setOwner':
      return { ...s, ownerName: cleanOwnerName(op.ownerName), version: s.version + 1 };
    default:
      throw new Error('Unknown action');
  }
  return checkBudget({ ...s, setlist, currentId, version: s.version + 1 }, s);
}

export function newRoomState(id: string, name: string, date?: string): RoomState {
  const now = Date.now();
  return { id, name: cleanName(name) || 'Session', date: cleanDate(date), createdAt: now, lastActivity: now, setlist: [], currentId: null, version: 0 };
}

/** Time left before a session is deleted, short enough to sit beside the status: "13d 23h", "5h 20m", "35 min". */
export function timeLeft(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(min / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return h ? `${h}h ${min % 60}m` : `${min} min`;
}

/** How long ago something happened: "just now", "40 min ago", "5 h ago", "3 days ago". */
export function agoText(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** The message to send to the band: the link, and the session passcode when set. */
export function inviteText(name: string, link: string, passcode?: string | null): string {
  return [`Join “${name}” on ChordRoom:`, link, ...(passcode ? [`Passcode: ${passcode}`] : [])].join('\n');
}

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
/** Random, unguessable id from the alphabet above (no modulo bias: 256 is a multiple of 32). */
export function randomId(len = 16): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join('');
}

// ── Editor passcode ─────────────────────────────────────────────────────────────────────────────
export const PASSCODE_MIN = 5;
export const PASSCODE_MAX = 32;

/** Passcodes are typed by people: ignore case, spaces and dashes. */
export const normPasscode = (p: unknown) => (typeof p === 'string' ? p.toLowerCase().replace(/[\s-]/g, '').slice(0, 64) : '');

/** Returns the normalised passcode, or throws with a message that says what to fix. */
export function checkPasscode(p: unknown): string {
  const n = normPasscode(p);
  if (!/^[a-z0-9]+$/.test(n)) throw new Error('Use letters and numbers only for the passcode');
  if (n.length < PASSCODE_MIN) throw new Error(`The passcode needs at least ${PASSCODE_MIN} characters`);
  if (n.length > PASSCODE_MAX) throw new Error(`The passcode can be at most ${PASSCODE_MAX} characters`);
  return n;
}

/** A random, easy-to-say passcode to suggest (no look-alike characters). */
export const suggestPasscode = () => randomId(PASSCODE_MIN);

const GDOC_ID_RE = /^[a-zA-Z0-9_-]{20,80}$/;

/** Extract a Google Docs document ID from a pasted link, or null if it is not a valid Google Docs URL. */
export function parseGoogleDocId(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.hostname.toLowerCase() !== 'docs.google.com') return null;
  const m = /^\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(u.pathname);
  return m && GDOC_ID_RE.test(m[1]) ? m[1] : null;
}
