// Pure text edits behind the chord keypad: each key press turns the draft chord text into new text.
import { parseGridChord } from './grid';

const ROOT_RE = /^[A-G][#b]?/;

/** Split "Am7/G" into its parts. `slash` is true once "/" was typed, even before a bass note. */
export function splitDraft(d: string): { root: string; quality: string; slash: boolean; bass: string } {
  const root = ROOT_RE.exec(d)?.[0] ?? '';
  const rest = d.slice(root.length);
  const i = rest.indexOf('/');
  return i < 0 ? { root, quality: rest, slash: false, bass: '' } : { root, quality: rest.slice(0, i), slash: true, bass: rest.slice(i + 1) };
}
const join = (p: { root: string; quality: string; slash: boolean; bass: string }) => p.root + p.quality + (p.slash ? '/' + p.bass : '');

/** A note key: empty → root; after "/" → bass; otherwise replace the root (or the bass if one is set). */
export function tapNote(d: string, note: string): string {
  if (/^n\.?c\.?$/i.test(d)) return note;
  const p = splitDraft(d);
  if (!p.root) return note;
  if (p.slash && !p.bass) return join({ ...p, bass: note });
  return join({ ...p, root: note });
}

/** ♭ / ♯: applies to the bass if there is one, else the root. Pressing it again removes it. */
export function tapAccidental(d: string, acc: '#' | 'b'): string {
  const p = splitDraft(d);
  if (!p.root || (p.slash && !p.bass)) return d;
  const flip = (n: string) => (n.length > 1 && n[1] === acc ? n[0] : n[0] + acc);
  return p.slash ? join({ ...p, bass: flip(p.bass) }) : join({ ...p, root: flip(p.root) });
}

export function tapSlash(d: string): string {
  const p = splitDraft(d);
  if (!p.root || p.slash) return d;
  return d + '/';
}

/**
 * A quality key (m, maj, sus, add, aug, +, or a digit): added after the root, before any bass, so they combine:
 * maj + 7, sus + 4, add + 9, 1 + 1. "m" toggles; a word key tapped again is removed.
 * Three keys know their usual spelling: "dim" replaces a minor m; "ø" writes m7b5; "alt" writes 7alt.
 */
export function tapQuality(d: string, q: string): string {
  const p = splitDraft(d);
  if (!p.root || p.slash) return d;
  if (q === 'm') {
    return join({ ...p, quality: /^m(?!aj)/.test(p.quality) ? p.quality.slice(1) : 'm' + p.quality });
  }
  if (q === 'ø') return join({ ...p, quality: p.quality === 'm7b5' ? '' : 'm7b5' });
  if (q === 'alt') {
    if (p.quality.endsWith('7alt')) return join({ ...p, quality: p.quality.slice(0, -4) });
    return join({ ...p, quality: p.quality + (p.quality.endsWith('7') ? 'alt' : '7alt') });
  }
  if (q === 'dim' && !p.quality.endsWith('dim')) return join({ ...p, quality: p.quality.replace(/^m(?!aj)/, '') + 'dim' });
  if (!/^\d+$/.test(q) && p.quality.endsWith(q)) return join({ ...p, quality: p.quality.slice(0, -q.length) }); // tap again to remove
  return join({ ...p, quality: p.quality + q });
}

export function tapBackspace(d: string): string {
  return d.slice(0, -1);
}

/** Valid to enter: empty (keep holding), N.C., or a real chord. */
export function draftIsValid(d: string): boolean {
  return d.trim() === '' || parseGridChord(d.trim()) !== null;
}
