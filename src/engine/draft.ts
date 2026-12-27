// Pure text edits behind the chord keypad: each key press turns the draft chord text into new text.
import { parseGridChord } from './grid';

const ROOT_RE = /^[A-G][#b]?/;

const unwrapParen = (d: string): [boolean, string] =>
  d.length >= 2 && d[0] === '(' && d[d.length - 1] === ')' ? [true, d.slice(1, -1)] : [false, d];
const wrapParen = (paren: boolean, inner: string) => (paren && inner ? `(${inner})` : inner);

/** Split "Am7/G" (or "(Am7/G)") into its parts. `slash` is true once "/" was typed, even before a bass note. */
export function splitDraft(d: string): { root: string; quality: string; slash: boolean; bass: string } {
  const [, inner] = unwrapParen(d);
  const root = ROOT_RE.exec(inner)?.[0] ?? '';
  const rest = inner.slice(root.length);
  const i = rest.indexOf('/');
  return i < 0 ? { root, quality: rest, slash: false, bass: '' } : { root, quality: rest.slice(0, i), slash: true, bass: rest.slice(i + 1) };
}
const join = (p: { root: string; quality: string; slash: boolean; bass: string }) => p.root + p.quality + (p.slash ? '/' + p.bass : '');

/** Toggle outer parentheses around a chord: "G" ↔ "(G)" (optional / passing chord). */
export function tapParen(d: string): string {
  const t = d.trim();
  if (!t || /^n\.?c\.?$/i.test(t)) return d;
  const [paren, inner] = unwrapParen(t);
  return paren ? inner : `(${inner})`;
}

/** A note key: empty → root; after "/" → bass; otherwise replace the root (or the bass if one is set). */
export function tapNote(d: string, note: string): string {
  const [paren, inner] = unwrapParen(d);
  if (/^n\.?c\.?$/i.test(inner)) return note;
  const p = splitDraft(inner);
  if (!p.root) return wrapParen(paren, note);
  if (p.slash && !p.bass) return wrapParen(paren, join({ ...p, bass: note }));
  return wrapParen(paren, join({ ...p, root: note }));
}

/** ♭ / ♯: applies to the bass if there is one, else the root. Pressing it again removes it. */
export function tapAccidental(d: string, acc: '#' | 'b'): string {
  const [paren, inner] = unwrapParen(d);
  const p = splitDraft(inner);
  if (!p.root || (p.slash && !p.bass)) return d;
  const flip = (n: string) => (n.length > 1 && n[1] === acc ? n[0] : n[0] + acc);
  return wrapParen(paren, p.slash ? join({ ...p, bass: flip(p.bass) }) : join({ ...p, root: flip(p.root) }));
}

export function tapSlash(d: string): string {
  const [paren, inner] = unwrapParen(d);
  const p = splitDraft(inner);
  if (!p.root || p.slash) return d;
  return wrapParen(paren, inner + '/');
}

/**
 * A quality key (m, maj, sus, add, aug, +, or a digit): added after the root, before any bass, so they combine:
 * maj + 7, sus + 4, add + 9, 1 + 1. "m" toggles; a word key tapped again is removed.
 * Three keys know their usual spelling: "dim" replaces a minor m; "ø" writes m7b5; "alt" writes 7alt.
 */
export function tapQuality(d: string, q: string): string {
  const [paren, inner] = unwrapParen(d);
  const p = splitDraft(inner);
  if (!p.root || p.slash) return d;
  if (q === 'm') {
    return wrapParen(paren, join({ ...p, quality: /^m(?!aj)/.test(p.quality) ? p.quality.slice(1) : 'm' + p.quality }));
  }
  if (q === 'ø') return wrapParen(paren, join({ ...p, quality: p.quality === 'm7b5' ? '' : 'm7b5' }));
  if (q === 'alt') {
    if (p.quality.endsWith('7alt')) return wrapParen(paren, join({ ...p, quality: p.quality.slice(0, -4) }));
    return wrapParen(paren, join({ ...p, quality: p.quality + (p.quality.endsWith('7') ? 'alt' : '7alt') }));
  }
  if (q === 'dim' && !p.quality.endsWith('dim')) return wrapParen(paren, join({ ...p, quality: p.quality.replace(/^m(?!aj)/, '') + 'dim' }));
  if (!/^\d+$/.test(q) && p.quality.endsWith(q)) return wrapParen(paren, join({ ...p, quality: p.quality.slice(0, -q.length) })); // tap again to remove
  return wrapParen(paren, join({ ...p, quality: p.quality + q }));
}

export function tapBackspace(d: string): string {
  const [paren, inner] = unwrapParen(d);
  return wrapParen(paren, inner.slice(0, -1));
}

/** Valid to enter: empty (keep holding), N.C., or a real chord. */
export function draftIsValid(d: string): boolean {
  return d.trim() === '' || parseGridChord(d.trim()) !== null;
}
