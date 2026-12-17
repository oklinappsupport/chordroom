// Two-language songs: each line sung in one script with its translation directly underneath (or above).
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

/** The chords of `from` laid over the words of `to`, at about the same place along the line. */
function moveChords(from: LyricLine, to: LyricLine): LyricLine {
  const chars = Array.from(textOf(to));
  const length = Math.max(1, Array.from(textOf(from)).length);
  // where a chord may sit: any Chinese character, or the start of a word
  const starts = chars.map((_, i) => i).filter(i => CJK.test(chars[i]) || (LATIN.test(chars[i]) && (i === 0 || /\s/.test(chars[i - 1]))));
  const marks: { at: number; chord: string }[] = [];
  let pos = 0, prev = -1;
  for (const s of from.segments) {
    if (s.chord !== null) {
      const target = (pos / length) * chars.length;
      let at = -1;
      for (const i of starts) if (i > prev && (at < 0 || Math.abs(i - target) < Math.abs(at - target))) at = i;
      if (at < 0) at = chars.length; // more chords than words: the rest follow the line
      marks.push({ at, chord: s.chord });
      prev = at;
    }
    pos += Array.from(s.text).length;
  }
  const segments: Segment[] = [];
  const lead = marks[0]?.at ?? chars.length;
  if (lead > 0) segments.push({ chord: null, text: chars.slice(0, lead).join('') });
  marks.forEach((m, n) => {
    const end = marks[n + 1]?.at ?? chars.length;
    segments.push({ chord: m.chord, text: chars.slice(m.at, end).join('') || (n + 1 < marks.length ? ' ' : '') });
  });
  return { ...from, segments };
}

/**
 * The song with only one of its two languages, for reading. Lines that exist in one language only are
 * always kept. If the language kept has no chords of its own, they are carried over from the other.
 * The number and order of chords never changes, so play-along stays in step.
 */
export function viewLanguage(song: Song, view: LangView): Song {
  if (view === 'both' || !isBilingual(song)) return song;
  const lines: (Line | null)[] = [...song.lines];
  for (const [i, j] of pairs(song.lines)) {
    const [keep, drop] = scriptOf(song.lines[i]) === view ? [i, j] : [j, i];
    const kept = song.lines[keep] as LyricLine, dropped = song.lines[drop] as LyricLine;
    if (chordsIn(dropped) && chordsIn(kept)) continue; // both carry chords: dropping one would lose some
    if (chordsIn(dropped)) lines[keep] = moveChords(dropped, kept);
    lines[drop] = null;
  }
  return { ...song, lines: lines.filter((l): l is Line => l !== null) };
}
