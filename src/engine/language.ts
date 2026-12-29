// Two-language songs: each line sung in one script with its translation directly underneath (or above).
import { chordPosition, chordSegs, joinLines, moveLine, splitLineAt } from './edit';
import type { Line, Segment, Song } from './song';

export type LangView = 'both' | 'latin' | 'cjk';
type Script = Exclude<LangView, 'both'>;
type LyricLine = Extract<Line, { type: 'lyric' }>;

const CJK = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
const LATIN = /\p{sc=Latin}/u;

const textOf = (l: LyricLine) => l.segments.map(s => s.text).join('');
const chordsIn = (l: LyricLine) => l.segments.some(s => s.chord !== null);

/** The script a lyric line is written in. Chinese with a few English words counts as Chinese. */
function scriptOf(l: Line | undefined): Script | null {
  if (l?.type !== 'lyric') return null;
  const t = textOf(l);
  return CJK.test(t) ? 'cjk' : LATIN.test(t) ? 'latin' : null;
}

/** Neighbouring lines that say the same thing in two scripts, as [first line, second line]. */
function pairs(lines: Line[]): [number, number][] {
  const out: [number, number][] = [];
  let first: Script | null = null; // the script that leads: it stays the same down the song
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = scriptOf(lines[i]), b = scriptOf(lines[i + 1]);
    if (!a || !b || a === b || (first && a !== first)) continue;
    first = a;
    out.push([i, i + 1]);
    i++;
  }
  return out;
}

export function isBilingual(song: Song): boolean {
  return pairs(song.lines).length >= 2;
}

const namesOf = (l: LyricLine) => l.segments.flatMap(s => (s.chord !== null ? [s.chord] : []));

/** A chord and the character of the line it sits on. */
interface Mark { at: number; chord: string; alt?: string; altTag?: string }

function marksOf(l: LyricLine): Mark[] {
  const out: Mark[] = [];
  let pos = 0;
  for (const s of l.segments) {
    if (s.chord !== null) out.push({ at: pos, chord: s.chord, ...(s.alt ? { alt: s.alt } : {}), ...(s.altTag ? { altTag: s.altTag } : {}) });
    pos += Array.from(s.text).length;
  }
  return out;
}

/** The line's words with these chords on them (and only these). */
function withMarks(l: LyricLine, marks: Mark[]): LyricLine {
  const chars = Array.from(textOf(l));
  const segments: Segment[] = [];
  let prev = 0;
  const placed = marks.map(m => ({ ...m, at: (prev = Math.max(prev, Math.min(m.at, chars.length))) }));
  const lead = placed[0]?.at ?? chars.length;
  if (lead > 0) segments.push({ chord: null, text: chars.slice(0, lead).join('') });
  placed.forEach((m, n) => {
    const end = placed[n + 1]?.at ?? chars.length;
    segments.push({
      chord: m.chord,
      text: chars.slice(m.at, end).join('') || (n + 1 < placed.length ? ' ' : ''),
      ...(m.alt ? { alt: m.alt } : {}),
      ...(m.altTag ? { altTag: m.altTag } : {}),
    });
  });
  return { ...l, segments };
}

/** Where a chord may sit in a line: any Chinese character, or the start of a word. */
function startsIn(chars: string[]): number[] {
  return chars.map((_, i) => i).filter(i => CJK.test(chars[i]) || (LATIN.test(chars[i]) && (i === 0 || /\s/.test(chars[i - 1]))));
}

/** The free place nearest `share` (0–1) of the way along, after `after` and before `before`. */
function placeNear(chars: string[], share: number, after: number, before = Infinity): number {
  const target = share * chars.length;
  let at = -1;
  for (const i of startsIn(chars)) if (i > after && i < before && (at < 0 || Math.abs(i - target) < Math.abs(at - target))) at = i;
  if (at >= 0) return at;
  const hi = Math.min(chars.length, before);
  const lo = Math.min(chars.length, Math.max(0, after + 1));
  if (lo <= hi) return Math.min(hi, Math.max(lo, Math.round(target)));
  return Math.min(chars.length, Math.max(0, hi));
}

/** The chords of `from` laid over the words of `to`, at about the same place along the line. */
function moveChords(from: LyricLine, to: LyricLine): LyricLine {
  const chars = Array.from(textOf(to));
  const length = Math.max(1, Array.from(textOf(from)).length);
  const marks: Mark[] = [];
  let prev = -1;
  for (const m of marksOf(from)) {
    prev = placeNear(chars, m.at / length, prev);
    marks.push({ ...m, at: prev });
  }
  return { ...withMarks(to, marks), beats: from.beats };
}

/** The pair a line belongs to, as [first, last] line numbers; a line on its own is [i, i]. */
export function pairSpan(song: Song, i: number): [number, number] {
  return pairs(song.lines).find(p => p[0] === i || p[1] === i) ?? [i, i];
}

/** The lines of the other language: the ones a one-language view leaves out. */
export function otherLines(song: Song, view: LangView): Set<number> {
  if (view === 'both' || !isBilingual(song)) return new Set();
  return new Set(pairs(song.lines).map(([i, j]) => (scriptOf(song.lines[i]) === view ? j : i)));
}

/** The song with chords on every line of the language being edited. Line numbers do not change. */
export function carryChords(song: Song, view: LangView): Song {
  if (view === 'both' || !isBilingual(song)) return song;
  let lines: Line[] | null = null;
  for (const [i, j] of pairs(song.lines)) {
    const [keep, drop] = scriptOf(song.lines[i]) === view ? [i, j] : [j, i];
    const kept = song.lines[keep] as LyricLine, dropped = song.lines[drop] as LyricLine;
    if (chordsIn(dropped) && !chordsIn(kept)) (lines ??= [...song.lines])[keep] = moveChords(dropped, kept);
  }
  return lines ? { ...song, lines } : song;
}

/**
 * Each set of chords once: where both lines of a pair carry chords, only the shown language keeps them
 * (the first line when both are shown). Line numbers do not change.
 */
export function chordsOnce(song: Song, view: LangView): Song {
  if (!isBilingual(song)) return song;
  let lines: Line[] | null = null;
  for (const [i, j] of pairs(song.lines)) {
    const bare = view !== 'both' && scriptOf(song.lines[j]) === view ? i : j;
    const a = song.lines[i] as LyricLine, b = song.lines[j] as LyricLine;
    if (!chordsIn(a) || !chordsIn(b)) continue;
    if (view === 'both' && namesOf(a).join(' ') !== namesOf(b).join(' ')) continue; // genuinely different: show both
    (lines ??= [...song.lines])[bare] = withMarks(song.lines[bare] as LyricLine, []);
  }
  return lines ? { ...song, lines } : song;
}

/** A break inside a word ("hi|ll") moves back to the start of that word, so words stay whole. */
function wholeWords(segments: Segment[]): Segment[] {
  const out = segments.map(s => ({ ...s }));
  for (const row of ['text', 'under'] as const) for (let i = 1; i < out.length; i++) {
    const here = out[i][row] ?? '', before = out[i - 1][row] ?? '';
    if (!/^[\p{sc=Latin}'’]/u.test(here)) continue;
    const head = before.match(/[\p{sc=Latin}'’-]+$/u)?.[0];
    if (!head || head === before) continue; // the whole box is that word: nothing to move
    out[i - 1][row] = before.slice(0, -head.length);
    out[i][row] = head + here;
    if (row === 'text') out[i].shift = head; // the word stays whole; the chord still sits where it was, inside it
  }
  return out;
}

/** One line that reads as two: each chord's words in the first language with the other's underneath. */
function stack(a: LyricLine, b: LyricLine): LyricLine {
  const split = (l: LyricLine) => ({
    lead: l.segments.filter(s => s.chord === null).map(s => s.text).join(''),
    rest: l.segments.filter(s => s.chord !== null),
  });
  const x = split(a), y = split(b);
  const segments: Segment[] = x.lead || y.lead ? [{ chord: null, text: x.lead, under: y.lead }] : [];
  x.rest.forEach((s, n) => segments.push({ ...s, under: y.rest[n].text }));
  return { ...a, segments: wholeWords(segments) };
}

/**
 * Both languages lined up: a pair with the same chords becomes one line, broken at the chords, each line at its
 * own positions (estimated where one has none yet). Pairs with different chords stay as two lines.
 */
function stackPairs(song: Song): Song {
  const two = isBilingual(song);
  const lines: Line[] = [...song.lines];
  const gone = new Set<number>();
  for (const [i, j] of pairs(song.lines)) {
    let a = song.lines[i] as LyricLine, b = song.lines[j] as LyricLine;
    if (!chordsIn(a) && !chordsIn(b)) continue;
    // one pair on its own proves little: only line it up when both lines already carry the same chords
    if (!two && !(chordsIn(a) && chordsIn(b))) continue;
    if (!chordsIn(b)) b = moveChords(a, b);
    if (!chordsIn(a)) a = moveChords(b, a);
    if (namesOf(a).join(' ') !== namesOf(b).join(' ')) continue; // genuinely different: show both
    lines[i] = stack(a, b);
    gone.add(j);
  }
  return gone.size ? { ...song, lines: lines.filter((_, i) => !gone.has(i)) } : song;
}

/** `partner` after the same chords were renamed, added or removed as between `was` and `now`. */
function follow(partner: LyricLine, was: LyricLine, now: LyricLine): LyricLine {
  const before = namesOf(was), after = namesOf(now), marks = marksOf(partner);
  if (marks.length !== before.length) return partner; // already different: leave it to the person
  let head = 0, tail = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const added = after.slice(head, after.length - tail);
  const removed = before.length - head - tail;
  const source = marksOf(now);
  if (removed === added.length) added.forEach((chord, n) => {
    const src = source[head + n];
    const nextMark: Mark = { at: marks[head + n].at, chord };
    if (src?.alt) nextMark.alt = src.alt;
    if (src?.altTag) nextMark.altTag = src.altTag;
    marks[head + n] = nextMark;
  });
  else {
    const chars = Array.from(textOf(partner));
    const length = Math.max(1, Array.from(textOf(now)).length);
    const next = marks[head + removed]?.at ?? Infinity;
    let prev = marks[head - 1]?.at ?? -1;
    marks.splice(head, removed, ...added.map((chord, n) => {
      const src = source[head + n];
      return {
        at: (prev = placeNear(chars, src.at / length, prev, next)),
        chord,
        ...(src?.alt ? { alt: src.alt } : {}),
        ...(src?.altTag ? { altTag: src.altTag } : {}),
      };
    }));
  }
  return { ...withMarks(partner, marks), beats: now.beats };
}

/**
 * After an edit, give the other language the same chords: a chord renamed, added, removed or given a new
 * length on one line changes on its partner too. Where each line's chords sit stays its own.
 */
export function syncChords(prev: Song, next: Song): Song {
  if (prev.lines.length !== next.lines.length) return next; // lines were added or removed, not chords
  const altSig = (l: LyricLine) => l.segments.filter(s => s.chord !== null).map(s => `${s.altTag ?? ''}:${s.alt ?? ''}`).join(',');
  const sound = (l: LyricLine) => `${namesOf(l).join(' ')}|${l.beats?.join(' ') ?? ''}|${altSig(l)}`;
  let lines: Line[] | null = null;
  for (const [i, j] of pairs(prev.lines)) {
    const a = next.lines[i], b = next.lines[j];
    if (a.type !== 'lyric' || b.type !== 'lyric') continue;
    const was = prev.lines[i] as LyricLine, had = prev.lines[j] as LyricLine;
    const one = sound(a) !== sound(was), two = sound(b) !== sound(had);
    if (one && !two && chordsIn(had)) (lines ??= [...next.lines])[j] = follow(b, was, a);
    if (two && !one && chordsIn(was)) (lines ??= [...next.lines])[i] = follow(a, had, b);
  }
  return lines ? { ...next, lines } : next;
}

/**
 * The song for reading in one language or both. Lines that exist in one language only are always kept.
 * A kept line without chords of its own gets them from its partner. In one language, the number and order
 * of chords never changes, so play-along stays in step.
 */
export function viewLanguage(song: Song, view: LangView): Song {
  if (view === 'both') return stackPairs(song);
  if (!isBilingual(song)) return song;
  const full = carryChords(song, view);
  const drop = otherLines(full, view);
  return { ...full, lines: full.lines.filter((_, i) => !drop.has(i)) };
}

/**
 * Break a line before character `pos` (or before its `k`-th chord). In a two-language song the other language
 * of its pair is broken at the matching chord (or the same share of the way along), so the pairs stay together:
 * the result reads first half, its translation, second half, its translation. `line` = the second half of `li`.
 */
export function splitWithPartner(song: Song, li: number, pos: number, k: number | null, fallback = 4): { song: Song; line: number } {
  const own = song.lines[li];
  const span = pairSpan(song, li);
  if (own?.type !== 'lyric' || span[0] === span[1] || !isBilingual(song)) return splitLineAt(song, li, pos, fallback);
  const [i, j] = span;
  const mate = song.lines[li === i ? j : i] as LyricLine;
  const ownText = textOf(own);
  const posCp = Array.from(ownText.slice(0, Math.max(0, Math.min(pos, ownText.length)))).length;
  const length = Math.max(1, Array.from(ownText).length);
  const mateChars = Array.from(textOf(mate));
  const marks = marksOf(mate);
  let at = k !== null && marks.length === namesOf(own).length ? marks[k]?.at ?? -1 : -1;
  if (at <= 0) at = placeNear(mateChars, posCp / length, 0);
  const atUtf16 = mateChars.slice(0, at).join('').length;
  const posI = li === i ? pos : atUtf16, posJ = li === j ? pos : atUtf16;
  const second = splitLineAt(song, j, posJ, fallback);
  if (second.line < 0) return splitLineAt(song, li, pos, fallback);
  const first = splitLineAt(second.song, i, posI, fallback);
  if (first.line < 0) return splitLineAt(song, li, pos, fallback);
  // [A1, A2, B1, B2] → [A1, B1, A2, B2]
  return { song: moveLine(first.song, i + 1, 1), line: li === i ? i + 2 : i + 3 };
}

/** Where the `k`-th chord of a line sits, for breaking the line there. */
export function chordBreak(song: Song, li: number, seg: number): { pos: number; k: number } {
  const l = song.lines[li];
  return { pos: chordPosition(l, seg), k: l?.type === 'lyric' ? chordSegs(l).indexOf(seg) : -1 };
}

/** Join a line with the next one; for a two-language pair, with the next pair (each language with its own). */
export function joinWithNext(song: Song, li: number, fallback = 4): Song {
  const [i, j] = pairSpan(song, li);
  if (i === j || !isBilingual(song)) return joinLines(song, li, fallback);
  const [i2, j2] = pairSpan(song, j + 1);
  if (i2 !== j + 1 || j2 !== i2 + 1) return song;
  // [A1, B1, A2, B2] → [A1, A2, B1, B2] → join each language
  const ordered = moveLine(song, i2, -1);
  return joinLines(joinLines(ordered, i, fallback), i + 1, fallback);
}

/** Can this line be joined with the one after it? */
export function canJoinNext(song: Song, li: number): boolean {
  const [i, j] = pairSpan(song, li);
  if (i === j || !isBilingual(song)) return song.lines[li]?.type === 'lyric' && song.lines[li + 1]?.type === 'lyric';
  const [i2, j2] = pairSpan(song, j + 1);
  return i2 === j + 1 && j2 === i2 + 1;
}
