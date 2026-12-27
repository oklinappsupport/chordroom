// Chord recognition and transposition.

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const NOTE_INDEX: Record<string, number> = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};

/** Keys that are conventionally written with flats. */
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);

// "alt" only as in C7alt, so no ordinary word ("Galt") starts to read as a chord.
const QUALITY = '(?:7alt|maj|min|dim|aug|sus|add|m|M|\\+|°|ø|-|\\d|\\(|\\)|#|b|,)*';
const NOTE = '[A-G](?:#|b)?';
export const CHORD_RE = new RegExp(`^(${NOTE})(${QUALITY})(?:\\/(${NOTE}))?$`);

export interface ParsedChord { root: string; quality: string; bass?: string; paren?: boolean }

export function parseChord(token: string): ParsedChord | null {
  // "(F#m)" = an optional / passing chord; the whole chord is wrapped in parentheses.
  let paren = false;
  let t = token;
  if (t.length > 2 && t[0] === '(' && t[t.length - 1] === ')') { paren = true; t = t.slice(1, -1); }
  const m = CHORD_RE.exec(t);
  if (!m) return null;
  return { root: m[1], quality: m[2] ?? '', bass: m[3], ...(paren ? { paren: true } : {}) };
}

export function isChord(token: string): boolean {
  return parseChord(token) !== null;
}

/** Key-change cues commonly written in Chinese chord sheets (e.g. "升F", "升F調", "升key", "降B", "升半音"). */
export function isKeyCue(token: string): boolean {
  return /^(?:升|降)(?:[A-G][#b]?m?調?|key|半音|一音|\d+個?半音)$/i.test(token);
}

/** Short parenthesised cues or scale-degree walk notes allowed alongside chords (e.g. "2b", "2", "3", "(tail 1)"). */
export function isInlineChordCue(token: string): boolean {
  return isKeyCue(token)
    || /^(?:[1-7][#b]?|[#b][1-7])$/.test(token)
    || /^\((?:tail|ending|end|intro|outro|fill|turn|turnaround|vamp|tag|pass|passing|opt|optional|alt|bar|repeat|cut|hold|break|solo|coda)\b[^()]{0,20}\)$/i.test(token);
}

/** Tokens allowed on a chord line that are not chords (bar lines, repeats, N.C., commas, key/walk cues). */
export function isChordLineFiller(token: string): boolean {
  return /^(\||\|\||\/+|-|–|\.|:|,|，|N\.?C\.?|x\d+|\(?x?\d+x?\)?|\(|\))$/i.test(token) || isInlineChordCue(token);
}

export function noteIndex(note: string): number {
  const i = NOTE_INDEX[note];
  if (i === undefined) throw new Error(`Unknown note ${note}`);
  return i;
}

export function preferFlats(key: string | undefined): boolean {
  if (!key) return false;
  return FLAT_KEYS.has(key.trim());
}

function shiftNote(note: string, semitones: number, flats: boolean): string {
  const idx = (((noteIndex(note) + semitones) % 12) + 12) % 12;
  return (flats ? FLATS : SHARPS)[idx];
}

export function transposeChord(chord: string, semitones: number, flats = false): string {
  const p = parseChord(chord);
  if (!p || semitones % 12 === 0) return chord;
  const root = shiftNote(p.root, semitones, flats);
  const bass = p.bass ? '/' + shiftNote(p.bass, semitones, flats) : '';
  const out = root + p.quality + bass;
  return p.paren ? `(${out})` : out;
}

/** Respell a chord using flats or sharps without changing its pitch. */
export function respellChord(chord: string, flats: boolean): string {
  const p = parseChord(chord);
  if (!p) return chord;
  const root = shiftNote(p.root, 0, flats);
  const bass = p.bass ? '/' + shiftNote(p.bass, 0, flats) : '';
  const out = root + p.quality + bass;
  return p.paren ? `(${out})` : out;
}

/** Transpose a key name like "G", "Em", "Bb". */
export function transposeKey(key: string, semitones: number): string {
  if (semitones % 12 === 0) return key;
  const p = parseChord(key);
  if (!p) return key;
  const minor = /^m(?!aj)/.test(p.quality);
  // Choose spelling by trying sharps; if resulting key is conventionally flat, use flats.
  const sharp = shiftNote(p.root, semitones, false) + (minor ? 'm' : '');
  const flat = shiftNote(p.root, semitones, true) + (minor ? 'm' : '');
  if (FLAT_KEYS.has(flat) && flat !== 'Gb') return flat;
  return sharp;
}

const ENHARMONIC_KEYS: Record<string, string> = {
  'C#': 'Db', Db: 'C#', 'D#': 'Eb', Eb: 'D#', 'F#': 'Gb', Gb: 'F#', 'G#': 'Ab', Ab: 'G#', 'A#': 'Bb', Bb: 'A#',
  'C#m': 'Dbm', Dbm: 'C#m', 'D#m': 'Ebm', Ebm: 'D#m', 'F#m': 'Gbm', Gbm: 'F#m', 'G#m': 'Abm', Abm: 'G#m', 'A#m': 'Bbm', Bbm: 'A#m',
};

/** Enharmonic equivalent for sharp/flat keys (e.g. "G#" ↔ "Ab", "F#" ↔ "Gb"), or null for natural keys. */
export function enharmonicKey(key: string | undefined): string | null {
  return key ? (Object.hasOwn(ENHARMONIC_KEYS, key.trim()) ? ENHARMONIC_KEYS[key.trim()] : null) : null;
}

/** Semitone distance from one key to another (0..11). */
export function keyDistance(from: string, to: string): number {
  const a = parseChord(from), b = parseChord(to);
  if (!a || !b) return 0;
  return (((noteIndex(b.root) - noteIndex(a.root)) % 12) + 12) % 12;
}

export const ALL_KEYS_MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const ALL_KEYS_MINOR = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

export function isMinorKey(key: string | undefined): boolean {
  const p = key ? parseChord(key) : null;
  return !!p && /^m(?!aj)/.test(p.quality);
}
