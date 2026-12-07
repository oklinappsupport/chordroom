// Pure, immutable edits of a Song for the editor: chords, chord lengths (beats) and key-based suggestions.
import { noteIndex, parseChord, preferFlats, transposeChord } from './chords';
import { parseInline, type Line, type Song } from './song';

type Lyric = Extract<Line, { type: 'lyric' }>;

export const MIN_BEATS = 0.5;
export const MAX_BEATS = 32;

/** Segment indexes that carry a chord, in order. The k-th one owns `beats[k]`. */
export function chordSegs(line: Lyric): number[] {
  return line.segments.map((s, i) => (s.chord ? i : -1)).filter(i => i >= 0);
}

/** Length in beats of every chord on a line: the explicit value, or `fallback`. */
export function lineBeats(line: Lyric, fallback: number): number[] {
  return chordSegs(line).map((_, k) => line.beats?.[k] ?? fallback);
}

function withLine(song: Song, li: number, fn: (l: Lyric) => Lyric): Song {
  const l = song.lines[li];
  if (!l || l.type !== 'lyric') return song;
  const lines = song.lines.slice();
  lines[li] = fn(l);
  return { ...song, lines };
}

/** Rename the chord on segment `si` (ignored if `chord` isn't a valid chord). */
export function setChordAt(song: Song, li: number, si: number, chord: string): Song {
  const c = chord.trim();
  if (!parseChord(c)) return song;
  return withLine(song, li, l => ({ ...l, segments: l.segments.map((s, i) => (i === si && s.chord ? { ...s, chord: c } : s)) }));
}

/** Remove the chord on segment `si`; its words stay, joined to the previous piece. */
export function removeChordAt(song: Song, li: number, si: number): Song {
  return withLine(song, li, l => {
    const k = chordSegs(l).indexOf(si);
    if (k < 0) return l;
    const segments = l.segments.map(s => ({ ...s }));
    if (si > 0) { segments[si - 1].text += segments[si].text; segments.splice(si, 1); }
    else segments[si].chord = null;
    const beats = l.beats?.filter((_, i) => i !== k);
    const out: Lyric = { ...l, segments };
    if (beats?.length && segments.some(s => s.chord)) out.beats = beats; else delete out.beats;
    return out;
  });
}

/**
 * Put a new chord inside segment `si`, `offset` characters into its text.
 * Offset 0 on a piece without a chord just gives it one. If the line already has explicit lengths,
 * the new chord gets `beats` (default one bar's worth is chosen by the caller).
 */
export function insertChordAt(song: Song, li: number, si: number, offset: number, chord: string, beats = 4): Song {
  const c = chord.trim();
  if (!parseChord(c)) return song;
  return withLine(song, li, l => {
    const seg = l.segments[si];
    if (!seg) return l;
    if (offset <= 0 && seg.chord) return l; // that is the chord itself: use setChordAt
    const segments = l.segments.slice();
    let at = si;
    if (offset <= 0) segments[si] = { ...seg, chord: c };
    else {
      segments.splice(si, 1, { chord: seg.chord, text: seg.text.slice(0, offset) }, { chord: c, text: seg.text.slice(offset) });
      at = si + 1;
    }
    const out: Lyric = { ...l, segments };
    if (l.beats) {
      const k = chordSegs(out).indexOf(at);
      const nb = l.beats.slice();
      nb.splice(k, 0, beats);
      out.beats = nb;
    }
    return out;
  });
}

/** Set how many beats the chord on segment `si` lasts (other chords on the line keep their current length). */
export function setBeatsAt(song: Song, li: number, si: number, beats: number, fallback: number): Song {
  const b = Math.round(Math.max(MIN_BEATS, Math.min(MAX_BEATS, beats)) * 100) / 100;
  return withLine(song, li, l => {
    const k = chordSegs(l).indexOf(si);
    if (k < 0) return l;
    const arr = lineBeats(l, fallback);
    arr[k] = b;
    return { ...l, beats: arr };
  });
}

/** The chords that usually belong to a key, for quick picking (I ii iii IV V V7 vi, or the minor equivalents). */
export function diatonicChords(key: string | undefined): string[] {
  const p = key ? parseChord(key) : null;
  if (!p) return [];
  const flats = preferFlats(key);
  const minor = /^m(?!aj)/.test(p.quality);
  const steps: [number, string][] = minor
    ? [[0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [7, ''], [8, ''], [10, '']]
    : [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [7, '7'], [9, 'm']];
  noteIndex(p.root); // throws on unknown notes, like the rest of the engine
  return steps.map(([semi, q]) => transposeChord(p.root, semi, flats) + q);
}

// ── Whole-line edits (the editor works like a text editor with chords) ──────────────────────────

/** Move line `li` up (-1) or down (+1). */
export function moveLine(song: Song, li: number, dir: -1 | 1): Song {
  const to = li + dir;
  if (li < 0 || li >= song.lines.length || to < 0 || to >= song.lines.length) return song;
  const lines = song.lines.slice();
  [lines[li], lines[to]] = [lines[to], lines[li]];
  return { ...song, lines };
}

export function deleteLine(song: Song, li: number): Song {
  if (li < 0 || li >= song.lines.length) return song;
  const lines = song.lines.slice();
  lines.splice(li, 1);
  return { ...song, lines };
}

/** Insert a new line at index `at` (clamped). */
export function insertLine(song: Song, at: number, line: Line): Song {
  const lines = song.lines.slice();
  lines.splice(Math.max(0, Math.min(at, lines.length)), 0, line);
  return { ...song, lines };
}

/** The editable text of a line: lyrics with inline [chords], a section's label, or a comment. null for blank/bar lines. */
export function lineText(line: Line | undefined): string | null {
  if (!line) return null;
  if (line.type === 'lyric') return line.segments.map(s => (s.chord !== null ? `[${s.chord}]` : '') + s.text).join('');
  if (line.type === 'section') return line.label;
  if (line.type === 'comment') return line.text;
  return null;
}

/** Replace a line's text (see lineText). Chord lengths are kept when the number of chords is unchanged. */
export function setLineText(song: Song, li: number, text: string): Song {
  const l = song.lines[li];
  if (!l) return song;
  const lines = song.lines.slice();
  const t = text.replace(/[\r\n]+/g, ' ');
  if (l.type === 'lyric') {
    const segments = parseInline(t);
    const next: Lyric = { type: 'lyric', segments: segments.length ? segments : [{ chord: null, text: '' }] };
    if (l.beats && next.segments.filter(s => s.chord).length === l.beats.length) next.beats = l.beats;
    lines[li] = next;
  } else if (l.type === 'section') lines[li] = { type: 'section', label: t.trim() || l.label };
  else if (l.type === 'comment') lines[li] = { type: 'comment', text: t.trim() };
  else return song;
  return { ...song, lines };
}

/** Chords written in a line's text that are not real chords (so the editor can refuse them). */
export function badChordsInText(text: string): string[] {
  return parseInline(text).filter(s => s.chord !== null && !parseChord(s.chord) && !/^\(.*\)$/.test(s.chord)).map(s => s.chord as string);
}
