// Pure, immutable edits of a Song for the editor: chords, chord lengths (beats) and key-based suggestions.
import { parseChord } from './chords';
import { parseInline, type Line, type Song } from './song';

type Lyric = Extract<Line, { type: 'lyric' }>;

export const MIN_BEATS = 0.5;
export const MAX_BEATS = 32;

/** True when a segment carries a chord or a floating-only alternate chord (`chord: ''` with `alt`). */
export const isChordSlot = (s: { chord: string | null; alt?: string }) => s.chord !== null && (s.chord !== '' || !!s.alt);

/** Segment indexes that carry a chord (or floating alt chord), in order. The k-th one owns `beats[k]`. */
export function chordSegs(line: Lyric): number[] {
  return line.segments.map((s, i) => (isChordSlot(s) ? i : -1)).filter(i => i >= 0);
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

/** Rename the chord on segment `si` (or clear it to `''` when a floating alt chord is present). */
export function setChordAt(song: Song, li: number, si: number, chord: string): Song {
  const c = chord.trim();
  if (c && !parseChord(c)) return song;
  return withLine(song, li, l => ({
    ...l,
    segments: l.segments.map((s, i) => (i === si && isChordSlot(s) && (c || s.alt) ? { ...s, chord: c } : s)),
  }));
}

/** Set, update, or clear the floating alternate chord above segment `si`. Clearing alt on an empty-base slot removes the slot. */
export function setAltChordAt(song: Song, li: number, si: number, alt: string | null, altTag?: string): Song {
  const c = alt?.trim() ?? '';
  if (c && !parseChord(c)) return song;
  const line = song.lines[li];
  if (!c && line?.type === 'lyric' && line.segments[si]?.chord === '') return removeChordAt(song, li, si);
  const tag = altTag?.trim() || undefined;
  return withLine(song, li, l => ({
    ...l,
    segments: l.segments.map((s, i) => {
      if (i !== si || !isChordSlot(s)) return s;
      const copy = { ...s };
      if (!c) { delete copy.alt; delete copy.altTag; }
      else { copy.alt = c; if (tag) copy.altTag = tag; else delete copy.altTag; }
      return copy;
    }),
  }));
}

/** Remove the chord on segment `si`; its words stay, joined to the previous piece. */
export function removeChordAt(song: Song, li: number, si: number): Song {
  return withLine(song, li, l => {
    const k = chordSegs(l).indexOf(si);
    if (k < 0) return l;
    const segments = l.segments.map(s => ({ ...s }));
    if (si > 0) { segments[si - 1].text += segments[si].text; segments.splice(si, 1); }
    else { segments[si].chord = null; delete segments[si].alt; delete segments[si].altTag; }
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

/** The editable text of a line: lyrics with inline [chords], a section/grid label, or a comment. null for blank lines. */
export function lineText(line: Line | undefined): string | null {
  if (!line) return null;
  if (line.type === 'lyric') return line.segments.map(s => (s.chord !== null ? `[${s.chord}]` : '') + s.text).join('');
  if (line.type === 'section') return line.label;
  if (line.type === 'grid') return line.grid.label;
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
  else if (l.type === 'grid') lines[li] = { type: 'grid', grid: { ...l.grid, label: t.trim() || l.grid.label } };
  else if (l.type === 'comment') lines[li] = { type: 'comment', text: t.trim() };
  else return song;
  return { ...song, lines };
}

/** Chords written in a line's text that are not real chords (so the editor can refuse them). */
export function badChordsInText(text: string): string[] {
  return parseInline(text).filter(s => s.chord !== null && !parseChord(s.chord) && !/^\(.*\)$/.test(s.chord)).map(s => s.chord as string);
}

// ── Moving a chord (drag and drop) ───────────────────────────────────────────────────────────

interface Anchor { at: number; chord: string; beats?: number; alt?: string; altTag?: string }

/** A lyric line as plain words plus the character position of every chord. */
function anchorsOf(l: Lyric): { text: string; anchors: Anchor[] } {
  const anchors: Anchor[] = [];
  let at = 0, k = 0;
  for (const s of l.segments) {
    if (isChordSlot(s)) {
      anchors.push({ at, chord: s.chord ?? '', beats: l.beats?.[k], ...(s.alt ? { alt: s.alt } : {}), ...(s.altTag ? { altTag: s.altTag } : {}) });
      k++;
    }
    at += s.text.length;
  }
  return { text: l.segments.map(s => s.text).join(''), anchors };
}

/** Rebuild a lyric line from words + chord positions (anchors sorted by position). */
function fromAnchors(text: string, anchors: Anchor[], withBeats: boolean, fallback: number): Lyric {
  const segments: Lyric['segments'] = [];
  const first = anchors.length ? anchors[0].at : text.length;
  if (first > 0 || !anchors.length) segments.push({ chord: null, text: text.slice(0, first) });
  anchors.forEach((a, n) => segments.push({
    chord: a.chord,
    text: text.slice(a.at, n + 1 < anchors.length ? anchors[n + 1].at : text.length),
    ...(a.alt ? { alt: a.alt } : {}),
    ...(a.altTag ? { altTag: a.altTag } : {}),
  }));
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

export interface SectionPlace { label: string; at: number }

/**
 * Where something new can go, the default first: after / before the section holding line `line`,
 * at the start, at the end. `at` is a line index for insertBlock. Places that land on the same line are listed once.
 */
export function sectionPlaces(song: Song, line: number | null): SectionPlace[] {
  const out: SectionPlace[] = [];
  const blk = line === null ? undefined : sectionBlocks(song).find(x => line >= x.start && line < x.end);
  if (blk) {
    const name = blk.label ? `“${blk.label}”` : 'the opening lines';
    out.push({ label: `after ${name}`, at: blk.end }, { label: `before ${name}`, at: blk.start });
  }
  out.push({ label: 'at the end', at: song.lines.length }, { label: 'at the start', at: 0 });
  return out.filter((p, i) => out.findIndex(q => q.at === p.at) === i);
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

/** Add a section label with one line of words to fill in, at line index `at`. Returns the label's line index. */
export function addSection(song: Song, at: number, label: string, placeholder = 'New line'): { song: Song; line: number } {
  const l = label.trim() || 'Section';
  const r = insertBlock(song, at, [{ type: 'section', label: l }, { type: 'lyric', segments: [{ chord: null, text: placeholder }] }]);
  return { song: r.song, line: r.first };
}

/** Add a free-text note for the band (a ChordPro comment line) at line index `at`. Returns its line index. */
export function addNote(song: Song, at: number, text = 'Note'): { song: Song; line: number } {
  const r = insertBlock(song, at, [{ type: 'comment', text: text.trim() || 'Note' }]);
  return { song: r.song, line: r.first };
}

// ── Chords in front of, between and after the words; editing the words under the chords ─────────

/** The words of a lyric line without its chords. */
export function lineWords(line: Line | undefined): string {
  return line?.type === 'lyric' ? line.segments.map(s => s.text).join('') : '';
}

/** Character position of the chord on segment `si` in the line's words (-1 if there is none). */
export function chordPosition(line: Line | undefined, si: number): number {
  if (!line || line.type !== 'lyric' || !line.segments[si]?.chord) return -1;
  return line.segments.slice(0, si).reduce((n, s) => n + s.text.length, 0);
}

const segAt = (l: Lyric, pos: number, chord: string) =>
  l.segments.findIndex((s, i) => s.chord === chord && l.segments.slice(0, i).reduce((n, x) => n + x.text.length, 0) === pos);

/**
 * Add a chord at character `pos` of a lyric line's words. `pos` -1 = in front of the words: they move one
 * space to the right to make room (unless the line already starts with a space that has no chord).
 * `pos` at or past the end = after the last word. A position on a space moves onto the next word.
 * Unchanged (seg -1) if the chord is not valid or a chord is already there. `seg` = the new chord's segment.
 */
export function addChord(song: Song, li: number, pos: number, chord: string, beats = 4, fallback = 4, alt?: string, altTag?: string): { song: Song; seg: number } {
  const none = { song, seg: -1 };
  const c = chord.trim();
  const a = alt?.trim() ?? '';
  const l = song.lines[li];
  if ((!c && !a) || (c && !parseChord(c)) || (a && !parseChord(a)) || !l || l.type !== 'lyric') return none;
  let { text, anchors } = anchorsOf(l);
  let at: number;
  if (pos < 0) {
    if (/^\s/.test(text) && !anchors.some(x => x.at === 0)) at = 0;
    else { text = ' ' + text; anchors = anchors.map(x => ({ ...x, at: x.at + 1 })); at = 0; }
  } else {
    at = Math.min(pos, text.length);
    while (at < text.length && /\s/.test(text[at])) at++;
    if (at >= text.length && text.trim() && !/\s$/.test(text)) { text += ' '; at = text.length; }
  }
  if (anchors.some(x => x.at === at)) return none;
  const tag = altTag?.trim() || undefined;
  const placed: Anchor = { at, chord: c, beats, ...(a ? { alt: a } : {}), ...(a && tag ? { altTag: tag } : {}) };
  const lines = song.lines.slice();
  const next = fromAnchors(text, [...anchors, placed].sort((x, y) => x.at - y.at), !!l.beats, fallback);
  lines[li] = next;
  return { song: { ...song, lines }, seg: segAt(next, at, c) };
}

/**
 * Insert a new chord right after the chord on segment `si` (without splitting words).
 * - If there are already 2+ spaces right after `si` (e.g. "[G]  [D]"), drops into that gap.
 * - Otherwise inserts a space after `si` (and another after the new chord if back-to-back with the next chord)
 *   so "[G]" → "[G] [C]", "[G] [D]" → "[G] [C] [D]", "[G][D]" → "[G] [C] [D]", and
 *   "[G]Amazing" → "[G] [C]Amazing".
 * Returns `{ song, seg: -1 }` if invalid.
 */
export function insertChordAfter(song: Song, li: number, si: number, chord: string, beats = 4, fallback = 4, alt?: string, altTag?: string): { song: Song; seg: number } {
  const none = { song, seg: -1 };
  const c = chord.trim();
  const a = alt?.trim() ?? '';
  const l = song.lines[li];
  if ((!c && !a) || (c && !parseChord(c)) || (a && !parseChord(a)) || !l || l.type !== 'lyric') return none;
  const k = chordSegs(l).indexOf(si);
  if (k < 0) return none;
  const src = anchorsOf(l);
  let text = src.text;
  let anchors = src.anchors.slice();
  const at = anchors[k].at;
  const nextAt = k + 1 < anchors.length ? anchors[k + 1].at : null;
  const between = nextAt !== null ? text.slice(at, nextAt) : '';
  let pos: number;
  if (nextAt !== null && between.length >= 2 && !between.trim()) {
    pos = at + 1;
  } else {
    text = text.slice(0, at) + ' ' + text.slice(at);
    anchors = anchors.map((x, i) => (i > k ? { ...x, at: x.at + 1 } : x));
    pos = at + 1;
    if (nextAt === at) {
      text = text.slice(0, pos) + ' ' + text.slice(pos);
      anchors = anchors.map((x, i) => (i > k ? { ...x, at: x.at + 1 } : x));
    }
  }
  const tag = altTag?.trim() || undefined;
  const all = [...anchors];
  all.splice(k + 1, 0, { at: pos, chord: c, beats, ...(a ? { alt: a } : {}), ...(a && tag ? { altTag: tag } : {}) });
  const next = fromAnchors(text, all, !!l.beats, fallback);
  const lines = song.lines.slice();
  lines[li] = next;
  return { song: { ...song, lines }, seg: chordSegs(next)[k + 1] ?? -1 };
}

/**
 * Push the words right (+1: insert a space) or left (-1: remove a space) at character `pos`, e.g. under a
 * chord so it gets room in front of its word, or at 0 to indent the whole line. Chords after `pos` move with
 * their words; a chord exactly at `pos` stays put. Unchanged if there is no space to remove there.
 */
export function shiftWords(song: Song, li: number, pos: number, dir: -1 | 1, fallback = 4): Song {
  const l = song.lines[li];
  if (!l || l.type !== 'lyric') return song;
  const { text, anchors } = anchorsOf(l);
  const p = Math.max(0, Math.min(pos, text.length));
  let next: string;
  let moved: Anchor[];
  if (dir > 0) {
    next = text.slice(0, p) + ' ' + text.slice(p);
    moved = anchors.map(a => (a.at > p ? { ...a, at: a.at + 1 } : a));
  } else {
    if (!/\s/.test(text[p] ?? '')) return song;
    next = text.slice(0, p) + text.slice(p + 1);
    moved = anchors.map(a => (a.at > p ? { ...a, at: a.at - 1 } : a));
    if (new Set(moved.map(a => a.at)).size < new Set(anchors.map(a => a.at)).size) return song; // two chords would land on one spot
  }
  const lines = song.lines.slice();
  lines[li] = fromAnchors(next, moved, !!l.beats, fallback);
  return { ...song, lines };
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/**
 * Move the chord on segment `si` one character left (-1) or right (+1) in the line's words. A character is
 * one letter, space or CJK character (never half of an emoji). The chord keeps its length in beats.
 * - Left from the first character makes room: the words move one space right and the chord stays in front.
 *   Right again (while the chord sits over that room) takes the room away.
 * - Right from the end adds a space before the chord; left from there (over a trailing space) removes it.
 * - A place that already has a chord is jumped over.
 * Returns the song unchanged and seg -1 if there is no chord there. `seg` = the chord's new segment.
 */
export function nudgeChord(song: Song, li: number, si: number, dir: -1 | 1, fallback = 4): { song: Song; seg: number } {
  const none = { song, seg: -1 };
  const l = song.lines[li];
  if (!l || l.type !== 'lyric') return none;
  const k = chordSegs(l).indexOf(si);
  if (k < 0) return none;
  const src = anchorsOf(l);
  let text = src.text;
  const moved = src.anchors[k];
  let others = src.anchors.filter((_, i) => i !== k);
  const taken = (p: number) => others.some(a => a.at === p);
  const step = (p: number, d: number) => (d > 0
    ? p + (isHigh(text.charCodeAt(p)) && isLow(text.charCodeAt(p + 1)) ? 2 : 1)
    : p - (isLow(text.charCodeAt(p - 1)) && isHigh(text.charCodeAt(p - 2)) ? 2 : 1));
  let at = moved.at;
  if (dir > 0) {
    if (at === 0 && /\s/.test(text[0] ?? '') && !taken(1)) { // over the room in front of the words: take one space away
      text = text.slice(1);
      others = others.map(a => ({ ...a, at: a.at - 1 }));
    } else {
      do at = at >= text.length ? text.length + 1 : step(at, 1); while (at <= text.length && taken(at));
      if (at > text.length) { text += ' '; at = text.length; } // past the end: one more space before the chord
    }
  } else if (at > 0 && at === text.length && /\s/.test(text[at - 1]) && !taken(at - 1)) {
    text = text.slice(0, -1); // after the end, over a trailing space: take that space away
    at = text.length;
  } else if (k === 0 && dir < 0) {
    // Pushing the first chord left moves the whole chord sequence together so spacing between chords stays intact.
    if (at === 0) {
      text = ' ' + text;
      // Keep every chord at its same character position (all move left relative to the words together).
    } else if (!text.trim()) {
      text = text.slice(1);
      at--;
      others = others.map(a => ({ ...a, at: Math.max(0, a.at - 1) }));
    } else {
      const nextAt = step(at, -1);
      const delta = at - nextAt;
      at = nextAt;
      others = others.map(a => ({ ...a, at: Math.max(0, a.at - delta) }));
    }
  } else {
    do at = step(at, -1); while (at >= 0 && taken(at));
    if (at < 0) { // in front of the first character: the words move right to make room
      text = ' ' + text;
      others = others.map(a => ({ ...a, at: a.at + 1 }));
      at = 0;
    }
  }
  const placed: Anchor = { ...moved, at };
  const next = fromAnchors(text, [...others, placed].sort((a, b) => a.at - b.at), !!l.beats, fallback);
  const lines = song.lines.slice();
  lines[li] = next;
  return { song: { ...song, lines }, seg: segAt(next, at, moved.chord) };
}

const CJK_CHAR = /[⺀-鿿가-힯豈-﫿＀-￯]/;

/**
 * Add (+1) or remove (-1) a space of room in front of the chord on segment `si`: the chord, its words and
 * everything after it move right / left; nothing before it moves, and no chord changes its length in beats.
 * Used to spread chords apart (e.g. "G C D" on a line of their own) without touching the bars.
 * Chords with no words between them share one spot: only this chord and the ones after it move.
 * Removing only takes away a space that is extra room, never the single space between two words.
 * Unchanged (same object) when there is nothing to do.
 */
export function chordGap(song: Song, li: number, si: number, dir: -1 | 1, fallback = 4): Song {
  const l = song.lines[li];
  if (!l || l.type !== 'lyric') return song;
  const k = chordSegs(l).indexOf(si);
  if (k < 0) return song;
  const { text, anchors } = anchorsOf(l);
  const at = anchors[k].at;
  let next: string;
  let moved: Anchor[];
  if (dir > 0) {
    next = text.slice(0, at) + ' ' + text.slice(at);
    moved = anchors.map((a, i) => (i >= k ? { ...a, at: a.at + 1 } : a)); // by order, not place: see above
  } else {
    const p = at - 1;
    if (p < 0 || !/\s/.test(text[p])) return song;
    const before = text[p - 1], after = text[at];
    // one space between two words (of a language that uses spaces) is part of the words, not room
    const wordSpace = p > 0 && !/\s/.test(before) && after !== undefined && !/\s/.test(after) && !CJK_CHAR.test(before) && !CJK_CHAR.test(after);
    if (wordSpace) return song;
    next = text.slice(0, p) + text.slice(at);
    moved = anchors.map((a, i) => (i >= k ? { ...a, at: a.at - 1 } : a));
  }
  const lines = song.lines.slice();
  lines[li] = fromAnchors(next, moved, !!l.beats, fallback);
  return { ...song, lines };
}

/**
 * How many removable spaces sit right in front of the chord on segment `si` (exact match with `chordGap(..., -1)`).
 * A single space between two non-CJK words is part of the words, not extra room.
 */
export function extraGapBefore(line: Line | undefined, si: number): number {
  if (!line || line.type !== 'lyric') return 0;
  const k = chordSegs(line).indexOf(si);
  if (k < 0) return 0;
  const { text, anchors } = anchorsOf(line);
  const at = anchors[k].at;
  let p = at - 1;
  while (p >= 0 && /\s/.test(text[p])) p--;
  const run = at - 1 - p;
  if (run <= 0) return 0;
  const before = text[p], after = text[at];
  const keepsWordSpace = p >= 0 && after !== undefined && !/\s/.test(after) && !CJK_CHAR.test(before) && !CJK_CHAR.test(after);
  return Math.max(0, keepsWordSpace ? run - 1 : run);
}

/**
 * Add (+1) or remove (-1) one space of room in front of every chord after the first on lyric line `li`.
 * Keeps the first chord anchored where it is, preserves beats, and never removes single English word spaces.
 */
export function spaceLine(song: Song, li: number, dir: -1 | 1, fallback = 4): Song {
  const l = song.lines[li];
  if (!l || l.type !== 'lyric') return song;
  const total = chordSegs(l).length;
  if (total < 2) return song;
  let next = song;
  // Right-to-left by chord order so earlier segment indexes stay stable.
  for (let k = total - 1; k >= 1; k--) {
    const cur = next.lines[li];
    if (cur?.type !== 'lyric') break;
    const si = chordSegs(cur)[k];
    if (si !== undefined) next = chordGap(next, li, si, dir, fallback);
  }
  return next;
}

const MAX_LCS_LEN = 1000;

function toCodePoints(s: string): { chars: string[]; offsets: number[] } {
  const chars: string[] = [];
  const offsets: number[] = [0];
  let off = 0;
  for (const ch of s) {
    const low = ch.toLowerCase();
    // keep 1-code-point length so positions never shift: "Amazing" → "amazing" is the same word
    chars.push(Array.from(low).length === 1 ? low : ch);
    off += ch.length;
    offsets.push(off);
  }
  return { chars, offsets };
}

/** For each UTF-16 position 0..a0.length in `a0`, the matching position in `b0` (LCS over code points). */
function mapPositions(a0: string, b0: string): number[] {
  const { chars: a, offsets: aOff } = toCodePoints(a0);
  const { chars: b, offsets: bOff } = toCodePoints(b0);
  const n = a.length, m = b.length;
  let pre = 0;
  while (pre < n && pre < m && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) suf++;

  const cpMap = new Array<number>(n + 1);
  for (let k = 0; k < pre; k++) cpMap[k] = k;

  const na = n - pre - suf, nb = m - pre - suf;
  if (na > 0) {
    if (nb === 0) {
      for (let i = 0; i < na; i++) cpMap[pre + i] = pre;
    } else if (na <= MAX_LCS_LEN && nb <= MAX_LCS_LEN) {
      const dp: Uint16Array[] = Array.from({ length: na + 1 }, () => new Uint16Array(nb + 1));
      for (let i = na - 1; i >= 0; i--) {
        const ai = a[pre + i];
        for (let j = nb - 1; j >= 0; j--)
          dp[i][j] = ai === b[pre + j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
      let i = 0, j = 0, lastNew = pre; // where the text after the last kept character starts in b
      while (i < na) {
        if (j < nb && a[pre + i] === b[pre + j]) { cpMap[pre + i] = pre + j; lastNew = pre + j + 1; i++; j++; }
        else if (j < nb && dp[i][j + 1] >= dp[i + 1][j]) j++; // inserted in b
        else { cpMap[pre + i] = lastNew; i++; } // deleted from a: where its replacement starts
      }
    } else {
      for (let i = 0; i < na; i++) cpMap[pre + i] = pre + Math.round((i * nb) / na);
    }
  }

  for (let s = 0; s < suf; s++) cpMap[n - suf + s] = m - suf + s;
  cpMap[n] = m;

  const map = new Array<number>(a0.length + 1);
  for (let k = 0; k <= n; k++) {
    const target = bOff[cpMap[k]];
    map[aOff[k]] = target;
    if (k < n) for (let u = aOff[k] + 1; u < aOff[k + 1]; u++) map[u] = target;
  }
  return map;
}

/**
 * Replace the words of a lyric line, keeping its chords on the same syllables (by matching the old and new
 * words character by character). A chord whose word was replaced moves to where the new word starts.
 * Text with [chords] in it is read as inline ChordPro instead. Leading spaces are kept.
 */
export function setLineWords(song: Song, li: number, words: string, fallback = 4): Song {
  const l = song.lines[li];
  if (!l || l.type !== 'lyric') return song;
  const t = words.replace(/[\r\n]+/g, ' ');
  if (/\[[^\]]*\]/.test(t)) return setLineText(song, li, t);
  const { text, anchors } = anchorsOf(l);
  if (t === text) return song;
  const map = mapPositions(text, t);
  const moved = anchors.map(a => {
    let at = Math.min(map[a.at], t.length);
    if (!/\s/.test(text[a.at] ?? '')) while (at < t.length && /\s/.test(t[at])) at++; // a chord on a word stays on a word
    return { ...a, at };
  }).sort((x, y) => x.at - y.at);
  const lines = song.lines.slice();
  lines[li] = fromAnchors(t, moved, !!l.beats, fallback);
  return { ...song, lines };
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

// ---- several neighbouring lines at once: `a` to `b`, both included ----

/** Move the lines one place up or down, past the line next to them. */
export function moveLines(song: Song, a: number, b: number, dir: -1 | 1): Song {
  if (a < 0 || b >= song.lines.length || a > b || a + dir < 0 || b + dir >= song.lines.length) return song;
  const lines = song.lines.slice();
  const block = lines.splice(a, b - a + 1);
  lines.splice(a + dir, 0, ...block);
  return { ...song, lines };
}

export function deleteLines(song: Song, a: number, b: number): Song {
  if (a < 0 || b >= song.lines.length || a > b) return song;
  const lines = song.lines.slice();
  lines.splice(a, b - a + 1);
  return { ...song, lines };
}

/** Put a copy of the lines straight after them. */
export function copyLines(song: Song, a: number, b: number): Song {
  if (a < 0 || b >= song.lines.length || a > b) return song;
  const lines = song.lines.slice();
  lines.splice(b + 1, 0, ...structuredClone(lines.slice(a, b + 1)));
  return { ...song, lines };
}

/**
 * Put lines `a` to `b` under their own section heading. Lines after them that belonged to the old section
 * get its heading again, so they do not slide into the new one. Returns the new heading's line index.
 */
export function makeSection(song: Song, a: number, b: number, label: string): { song: Song; line: number } {
  if (a < 0 || b >= song.lines.length || a > b) return { song, line: -1 };
  let before = song.lines.slice(0, a);
  const inside = song.lines.slice(a, b + 1);
  const after = song.lines.slice(b + 1);
  // the heading the lines are under now (or the last one selected, if the selection holds headings)
  let old: string | null = null;
  for (const l of [...before, ...inside]) if (l.type === 'section') old = l.label;
  const body = inside.filter(l => l.type !== 'section');
  // a heading left with nothing under it goes: the new one takes its place
  let h = before.length - 1;
  while (h >= 0 && before[h].type === 'empty') h--;
  if (before[h]?.type === 'section') before = before.slice(0, h);
  const next = after.find(l => l.type !== 'empty');
  const tail: Line[] = next && next.type !== 'section' && next.type !== 'grid' ? [{ type: 'section', label: old ?? nextSectionLabel({ ...song, lines: [...song.lines, { type: 'section', label }] }, 'Verse') }, ...after] : after;
  return { song: { ...song, lines: [...before, { type: 'section', label }, ...body, ...tail] }, line: before.length };
}

// ---- breaking a line in two, and joining two lines ----

/**
 * Break a lyric line before character `pos`: the words from there on (and the chords on them) become the next
 * line. Spaces at the break are dropped. Unchanged when there is nothing on one side. `line` = the new line.
 */
export function splitLineAt(song: Song, li: number, pos: number, fallback = 4): { song: Song; line: number } {
  const l = song.lines[li];
  if (!l || l.type !== 'lyric') return { song, line: -1 };
  const { text, anchors } = anchorsOf(l);
  // never inside a word: a break (or a chord) in the middle of one takes the whole word down with it
  const wide = /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef，。！？、；：]/;
  const inWord = (i: number) => i > 0 && i < text.length && !/\s/.test(text[i - 1]) && !/\s/.test(text[i]) && !wide.test(text[i - 1]) && !wide.test(text[i]);
  while (pos > 0 && inWord(pos)) pos--;

  if (pos <= 0 || pos >= text.length || !text.slice(0, pos).trim() || !text.slice(pos).trim()) return { song, line: -1 };
  const head = text.slice(0, pos).trimEnd();
  const lead = text.slice(pos).length - text.slice(pos).trimStart().length;
  const tailText = text.slice(pos + lead);
  const a = anchors.filter(x => x.at < pos).map(x => ({ ...x, at: Math.min(x.at, head.length) }));
  const b = anchors.filter(x => x.at >= pos).map(x => ({ ...x, at: Math.max(0, x.at - pos - lead) }));
  const lines = song.lines.slice();
  lines.splice(li, 1, fromAnchors(head, a, !!l.beats, fallback), fromAnchors(tailText, b, !!l.beats, fallback));
  return { song: { ...song, lines }, line: li + 1 };
}

/** Join lyric line `li` with the one below it, with one space between the words. */
export function joinLines(song: Song, li: number, fallback = 4): Song {
  const a = song.lines[li], b = song.lines[li + 1];
  if (!a || !b || a.type !== 'lyric' || b.type !== 'lyric') return song;
  const x = anchorsOf(a), y = anchorsOf(b);
  const left = x.text.trimEnd();
  const right = y.text.trimStart();
  // one space between words, none between Chinese/Japanese/Korean characters
  const wide = /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef，。！？、；：]/;
  const gap = left && right && !(wide.test(left.slice(-1)) || wide.test(right[0])) ? ' ' : '';
  const cut = y.text.length - right.length;
  const anchors = [...x.anchors.map(n => ({ ...n, at: Math.min(n.at, left.length) })), ...y.anchors.map(n => ({ ...n, at: left.length + gap.length + Math.max(0, n.at - cut) }))];
  const lines = song.lines.slice();
  lines.splice(li, 2, fromAnchors(left + gap + right, anchors, !!a.beats || !!b.beats, fallback));
  return { ...song, lines };
}
