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

// ── Moving a chord (drag and drop) ───────────────────────────────────────────────────────────

interface Anchor { at: number; chord: string; beats?: number }

/** A lyric line as plain words plus the character position of every chord. */
function anchorsOf(l: Lyric): { text: string; anchors: Anchor[] } {
  const anchors: Anchor[] = [];
  let at = 0, k = 0;
  for (const s of l.segments) {
    if (s.chord) { anchors.push({ at, chord: s.chord, beats: l.beats?.[k] }); k++; }
    at += s.text.length;
  }
  return { text: l.segments.map(s => s.text).join(''), anchors };
}

/** Rebuild a lyric line from words + chord positions (anchors sorted by position). */
function fromAnchors(text: string, anchors: Anchor[], withBeats: boolean, fallback: number): Lyric {
  const segments: Lyric['segments'] = [];
  const first = anchors.length ? anchors[0].at : text.length;
  if (first > 0 || !anchors.length) segments.push({ chord: null, text: text.slice(0, first) });
  anchors.forEach((a, n) => segments.push({ chord: a.chord, text: text.slice(a.at, n + 1 < anchors.length ? anchors[n + 1].at : text.length) }));
  const out: Lyric = { type: 'lyric', segments };
  if (withBeats && anchors.length) out.beats = anchors.map(a => a.beats ?? fallback);
  return out;
}

export interface ChordRef { line: number; seg: number }
export interface TextRef { line: number; seg: number; offset: number }

/** Where a chord dropped at (seg, offset) would land: a character position in the line's words, moved off spaces onto the next word. */
export function dropPosition(line: Line | undefined, seg: number, offset: number): number | null {
  if (!line || line.type !== 'lyric' || !line.segments[seg]) return null;
  const text = line.segments.map(s => s.text).join('');
  let pos = line.segments.slice(0, seg).reduce((n, s) => n + s.text.length, 0) + Math.max(0, Math.min(offset, line.segments[seg].text.length));
  while (pos < text.length && /\s/.test(text[pos])) pos++;
  return pos;
}

/**
 * Move the chord on `from` to another place in the words (same line or another lyric line).
 * The chord keeps its length in beats. Returns the song unchanged (and seg -1) when the target already
 * has a chord, is not a lyric line, or is where the chord already is. `seg` is the moved chord's new segment.
 */
export function moveChord(song: Song, from: ChordRef, to: TextRef, fallback: number): { song: Song; seg: number } {
  const none = { song, seg: -1 };
  const src = song.lines[from.line], dst = song.lines[to.line];
  if (!src || src.type !== 'lyric' || !dst || dst.type !== 'lyric') return none;
  const k = chordSegs(src).indexOf(from.seg);
  if (k < 0) return none;
  let pos = dropPosition(dst, to.seg, to.offset);
  if (pos === null) return none;
  const same = from.line === to.line;
  const s = anchorsOf(src);
  const moved: Anchor = { ...s.anchors[k], beats: lineBeats(src, fallback)[k] };
  const d = same ? s : anchorsOf(dst);
  if (same && pos === moved.at) return none;
  const others = same ? d.anchors.filter((_, i) => i !== k) : d.anchors.slice();
  let text = d.text;
  if (pos >= text.length && text.trim() && !/\s$/.test(text)) { text += ' '; pos = text.length; } // after the last word: keep a space before it
  if (others.some(a => a.at === pos)) return none; // a chord is already there
  const placed = { ...moved, at: pos };
  const all = [...others, placed].sort((a, b) => a.at - b.at);
  const lines = song.lines.slice();
  const dstBeats = !!src.beats || !!dst.beats;
  lines[to.line] = fromAnchors(text, all, dstBeats, fallback);
  if (!same) {
    const rest = s.anchors.filter((_, i) => i !== k);
    lines[from.line] = fromAnchors(s.text, rest, !!src.beats, fallback);
  }
  const newLine = lines[to.line] as Lyric;
  const seg = newLine.segments.findIndex((sg, i) => sg.chord === placed.chord && newLine.segments.slice(0, i).reduce((n, x) => n + x.text.length, 0) === pos);
  return { song: { ...song, lines }, seg };
}

// ── Sections: a label (or a bar section) plus the lines up to the next one ────────────────────

export interface SectionBlock {
  /** First line of the block. */
  start: number;
  /** End of the block's content (exclusive): blank lines after it are its gap. */
  core: number;
  /** End of the block including the blank lines that follow it (exclusive). */
  end: number;
  /** The label shown for the block; null for lines before the first section. */
  label: string | null;
  kind: 'section' | 'grid' | 'start';
}

/** Split the song into sections. A bar section right under a label belongs to that label. */
export function sectionBlocks(song: Song): SectionBlock[] {
  const out: SectionBlock[] = [];
  let cur: SectionBlock | null = null;
  const close = (at: number) => {
    if (!cur) return;
    cur.end = at;
    let c = at;
    while (c > cur.start + 1 && song.lines[c - 1].type === 'empty') c--;
    cur.core = c;
    out.push(cur);
    cur = null;
  };
  song.lines.forEach((l, i) => {
    const onlyLabelSoFar = !!cur && cur.kind === 'section' && song.lines.slice(cur.start + 1, i).every(x => x.type === 'empty');
    if (l.type === 'section' || (l.type === 'grid' && !onlyLabelSoFar)) {
      close(i);
      cur = { start: i, core: i + 1, end: i + 1, label: l.type === 'section' ? l.label : l.grid.label, kind: l.type === 'section' ? 'section' : 'grid' };
    } else if (!cur) cur = { start: i, core: i + 1, end: i + 1, label: null, kind: 'start' };
  });
  close(song.lines.length);
  return out;
}

/** Index of the block that contains line `li` (-1 if none). */
export function blockOfLine(song: Song, li: number): number {
  return sectionBlocks(song).findIndex(b => li >= b.start && li < b.end);
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/**
 * Move block `from` so it sits before block `to` (0..blocks.length; blocks.length = the end).
 * The blank lines between sections stay where they were, so the spacing of the song does not change.
 */
export function moveSection(song: Song, from: number, to: number): Song {
  const blocks = sectionBlocks(song);
  if (from < 0 || from >= blocks.length || to < 0 || to > blocks.length) return song;
  const dest = to > from ? to - 1 : to;
  if (dest === from) return song;
  const order = blocks.map((_, i) => i);
  order.splice(from, 1);
  order.splice(dest, 0, from);
  const lines = order.flatMap((bi, pos) => [
    ...song.lines.slice(blocks[bi].start, blocks[bi].core),
    ...song.lines.slice(blocks[pos].core, blocks[pos].end),
  ]);
  return { ...song, lines };
}

/** Repeat a section (e.g. the chorus) straight after itself. */
export function duplicateSection(song: Song, b: number): Song {
  const blocks = sectionBlocks(song);
  const blk = blocks[b];
  if (!blk) return song;
  const core = song.lines.slice(blk.start, blk.core);
  const gap = song.lines.slice(blk.core, blk.end);
  const usesGaps = blocks.some(x => x.end > x.core);
  const mid = gap.length ? gap : usesGaps ? [{ type: 'empty' as const }] : [];
  const lines = [...song.lines.slice(0, blk.start), ...core, ...mid, ...clone(core), ...gap, ...song.lines.slice(blk.end)];
  return { ...song, lines };
}

/** Remove a whole section: its label and every line up to the next section. */
export function deleteSection(song: Song, b: number): Song {
  const blk = sectionBlocks(song)[b];
  if (!blk) return song;
  const lines = song.lines.slice();
  lines.splice(blk.start, blk.end - blk.start);
  trimEnds(lines);
  return { ...song, lines };
}

function trimEnds(lines: Line[]) {
  while (lines.length && lines[0].type === 'empty') lines.shift();
  while (lines.length && lines[lines.length - 1].type === 'empty') lines.pop();
}

/** Where a new section goes: after the section holding line `afterLine`, or at the end of the song. */
export function sectionInsertAt(song: Song, afterLine: number | null): number {
  if (afterLine === null) return song.lines.length;
  const blk = sectionBlocks(song).find(x => afterLine >= x.start && afterLine < x.end);
  return blk ? blk.end : song.lines.length;
}

/** Insert lines at `at`, with a blank line on either side when the neighbours are not blank. `first` = index of the first inserted line. */
export function insertBlock(song: Song, at: number, add: Line[]): { song: Song; first: number } {
  const lines = song.lines.slice();
  const p = Math.max(0, Math.min(at, lines.length));
  const before = p > 0 && lines[p - 1].type !== 'empty';
  const after = p < lines.length && lines[p].type !== 'empty';
  lines.splice(p, 0, ...(before ? [{ type: 'empty' as const }] : []), ...add, ...(after ? [{ type: 'empty' as const }] : []));
  return { song: { ...song, lines }, first: p + (before ? 1 : 0) };
}

/** Add a section label with one line of words to fill in. Returns the label's line index. */
export function addSection(song: Song, afterLine: number | null, label: string, placeholder = 'New line'): { song: Song; line: number } {
  const l = label.trim() || 'Section';
  const r = insertBlock(song, sectionInsertAt(song, afterLine), [{ type: 'section', label: l }, { type: 'lyric', segments: [{ chord: null, text: placeholder }] }]);
  return { song: r.song, line: r.first };
}

/** A sensible label for another section of this type: Verse → "Verse 1", then "Verse 2", … Other names are used as they are. */
export function nextSectionLabel(song: Song, base: string): string {
  if (!/^verse$/i.test(base.trim())) return base;
  let n = 0;
  for (const l of song.lines) {
    if (l.type !== 'section') continue;
    const m = /^verse\s*(\d+)?\b/i.exec(l.label.trim());
    if (m) n = Math.max(n, m[1] ? Number(m[1]) : 1);
  }
  return `Verse ${n + 1}`;
}
