// "Edit as text": the whole song as chords-over-lyrics plain text, and back again.
//
// Format (one song line -> one or two text lines):
//   [Verse 1]               section label (labels that look like a chord are written {start_of_verse: ...})
//   G       D               a chord line above the words: a chord sits over the character in the same column
//   Amazing grace           (CJK characters count as two columns, like in a monospace font)
//   [G]A[D]men              inline ChordPro, used when chords are too close to fit above the words
//   D   G   A   D           a chord line with no words under it (intro, turnaround)
//   \A new day              a line starting with \ is always words, even if it looks like chords
//   {comment: ...}          a comment
//   {start_of_grid: ...} ... {end_of_grid}   bar sections, kept as a ChordPro block
// Song details (title, key, tempo, time, capo, order, note) are not in the text; they are kept as they are.
import { isChord, isChordLineFiller } from './chords';
import { chordOnlySegments, displayWidth, expandTabs, isChordLine, mergeChordLine, sectionMatch } from './convert';
import { GRID_END, GRID_START, gridToChordPro } from './grid';
import { parseChordPro, parseInline, trimEmpty, type Line, type Segment, type Song } from './song';

type Lyric = Extract<Line, { type: 'lyric' }>;

export interface TextModeOptions {
  /** Write every line with chords as inline ChordPro ("[G]Amazing [D]grace") instead of a chord line above the words. */
  inline?: boolean;
}

export interface TextModeResult {
  song: Song;
  /** Things the reader was not sure about, with 1-based line numbers. */
  warnings: string[];
}

const inlineOf = (segs: Segment[]) => segs.map(s => (s.chord !== null ? `[${s.chord}]` : '') + s.text).join('');
const plainOf = (segs: Segment[]) => segs.map(s => s.text).join('');

/** Segments compared by what they show: the words (trailing spaces ignored) and where each chord sits. */
function shape(segs: Segment[]): string {
  const t = plainOf(segs).trimEnd();
  const anchors: [number, string][] = [];
  let at = 0;
  for (const s of segs) {
    if (s.chord !== null) anchors.push([Math.min(at, t.length), s.chord]);
    at += s.text.length;
  }
  return JSON.stringify([t, anchors]);
}

const BRACKET_HEADING = /^\s*\[([^\][]+)\]\s*$/;
const DIRECTIVE = /^\s*\{\s*([a-zA-Z_]+)(?:\s*[:\s]\s*(.*?))?\s*\}\s*$/;
const ESCAPED = /^\s*\\/;
const HAS_BRACKETS = /\[[^\]]*\]/;
const NBSP = String.fromCharCode(160);
const unescapeWords = (l: string) => l.replace(ESCAPED, m => m.slice(0, -1));
/** Text box contents as lines: any line ending, no-break spaces and tabs made plain, trailing spaces dropped. */
const splitLines = (text: string) => text.split(/\r?\n|\r/).map(l => expandTabs(l.split(NBSP).join(' ').trimEnd()));
/** Chords that are also everyday words: a line holding just one of them gets a warning. */
const WORD_CHORDS = /^(A|Am|Em)$/;
const X_GRID =/^\s*\{\s*x_grid\b/i;
const END_DIRECTIVE = /^(end_of_\w+|eo[a-z])$/;
const BAR_MARKS = /^[\s|/\-–.:()x\d]*$/i;

function isHeading(raw: string): boolean {
  const b = BRACKET_HEADING.exec(raw);
  if (b) return !isChord(b[1].trim());
  const s = sectionMatch(raw.trim());
  return !!s && !s.rest;
}

/** Would the reader take this words-only line for something other than words? */
function needsEscape(text: string): boolean {
  if (!text.trim()) return false;
  return isChordLine(text) || /^\s*[\\{]/.test(text) || /[[\]]/.test(text) || isHeading(text);
}

/** Chord line + words for a lyric line, or null when that cannot show it exactly (chords too close, odd chords...). */
function overLyrics(l: Lyric): [string, string] | null {
  if (l.segments.some(s => s.chord !== null && !isChord(s.chord))) return null;
  let chords = '', words = '', col = 0;
  for (const s of l.segments) {
    if (s.chord !== null) {
      if (chords.length && chords.length >= col) return null; // would touch the previous chord
      chords = chords.padEnd(col, ' ') + s.chord;
    }
    words += s.text;
    col += displayWidth(s.text);
  }
  const w = words.trimEnd();
  if (!w.trim() || needsEscape(w)) return null;
  if (shape(mergeChordLine(chords, w)) !== shape(l.segments)) return null; // must read back exactly
  return [chords, w];
}

/** A line that only holds chords (and bar marks), written without brackets; null if that would not read back the same. */
function chordsOnly(l: Lyric): string | null {
  if (l.segments.some(s => s.chord !== null && !isChord(s.chord))) return null;
  if (!l.segments.every(s => BAR_MARKS.test(s.text))) return null;
  const line = l.segments.map(s => (s.chord ?? '') + s.text).join('').trimEnd();
  if (!isChordLine(line)) return null;
  return shape(chordOnlySegments(line)) === shape(l.segments) ? line : null;
}

const isWordsOnly = (l: Line | undefined) => !!l && l.type === 'lyric' && !l.segments.some(s => s.chord !== null);

/** Every song line as the text lines that show it (same order as song.lines). */
export function chordsOverLyricsBlocks(song: Song, opts: TextModeOptions = {}): string[][] {
  return song.lines.map((l, i): string[] => {
    switch (l.type) {
      case 'empty': return [''];
      case 'comment': return [`{comment: ${l.text}}`];
      case 'grid': return gridToChordPro(l.grid);
      case 'section': {
        const label = l.label.replace(/[\r\n]+/g, ' ').trim();
        return [label && !/[[\]]/.test(label) && !isChord(label) ? `[${label}]` : `{start_of_verse: ${label}}`];
      }
      case 'lyric': {
        if (!l.segments.some(s => s.chord !== null)) {
          const t = plainOf(l.segments).trimEnd();
          return [needsEscape(t) ? '\\' + t : t];
        }
        const inline = inlineOf(l.segments).trimEnd();
        if (opts.inline) return [inline];
        // A chords-only line right above a words-only line would be read as that line's chords: keep brackets then.
        const only = !isWordsOnly(song.lines[i + 1]) ? chordsOnly(l) : null;
        if (only !== null) return [only];
        return overLyrics(l) ?? [inline];
      }
    }
  });
}

/** The whole song (without its details) as chords-over-lyrics text for a monospace text box. */
export function songToChordsOverLyrics(song: Song, opts: TextModeOptions = {}): string {
  return chordsOverLyricsBlocks(song, opts).map(b => b.join('\n')).join('\n');
}

const META_NAMES = /^(title|t|artist|subtitle|st|a|key|tempo|bpm|time|capo|x_order|x_note)$/i;

/**
 * Read chords-over-lyrics text back into a song. `base` supplies the song details and lets lines that were
 * not changed come back exactly as they were (including chord lengths and bar sections).
 * Conservative: a line is read as chords only if every word on it is a chord or a bar mark.
 */
export function chordsOverLyricsToSong(text: string, base: Song): TextModeResult {
  const warnings: string[] = [];
  const out: { line: Line; key: string }[] = [];
  let pendingBeats: { beats: number[]; at: number } | null = null;
  const raw = splitLines(text);
  // How every line of the saved song is written (both styles): unchanged lines come back exactly as they were.
  const byKey = new Map<string, number[]>();
  for (const inline of [false, true]) {
    chordsOverLyricsBlocks(base, { inline }).forEach((b, idx) => {
      const k = b.join('\n');
      const list = byKey.get(k) ?? [];
      if (!list.includes(idx)) list.push(idx);
      byKey.set(k, list);
    });
  }
  /** A doubt about a line is only worth a warning if the line was typed or changed now. */
  const doubt = (key: string, msg: string) => { if (!byKey.has(key)) warnings.push(msg); };
  const isDirective = (l: string) => DIRECTIVE.test(l);
  const escaped = (l: string) => ESCAPED.test(l);
  const isWordsLine = (l: string | undefined): boolean =>
    l !== undefined && !!l.trim() && (escaped(l) || (!isChordLine(l) && !isDirective(l) && !HAS_BRACKETS.test(l) && !isHeading(l) && !GRID_START.test(l)));
  const words = (l: string) => (escaped(l) ? unescapeWords(l) : l);
  const pushLyric = (segments: Segment[], key: string) => {
    const line: Lyric = { type: 'lyric', segments };
    const n = segments.filter(s => s.chord).length;
    if (pendingBeats) {
      if (pendingBeats.beats.length === n) line.beats = pendingBeats.beats;
      else warnings.push(`Line ${pendingBeats.at}: {x_beats} has ${pendingBeats.beats.length} lengths but the next line has ${n} chords, so it was ignored`);
      pendingBeats = null;
    }
    out.push({ line, key });
  };

  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    const no = i + 1;
    if (!line.trim()) { out.push({ line: { type: 'empty' }, key: '' }); continue; }

    if (GRID_START.test(line)) {
      const block = [line];
      let closed = false;
      for (i++; i < raw.length; i++) {
        const l = raw[i];
        if (GRID_END.test(l)) { block.push(l); closed = true; break; }
        if (!l.trim() || (isDirective(l) && !X_GRID.test(l))) { i--; break; }
        block.push(l);
      }
      if (!closed) warnings.push(`Line ${no}: bar section has no {end_of_grid}, so it ends at the first blank line`);
      const parsed = parseChordPro(`{time: ${base.time ?? '4/4'}}\n` + block.join('\n') + (closed ? '' : '\n{end_of_grid}'));
      const g = parsed.lines.find(l => l.type === 'grid');
      if (g && g.type === 'grid') {
        for (const w of g.grid.warnings ?? []) warnings.push(`Line ${no}: bars “${g.grid.label}”: ${w}`);
        const { warnings: _w, ...grid } = g.grid;
        out.push({ line: { type: 'grid', grid }, key: block.join('\n') });
      } else warnings.push(`Line ${no}: could not read this bar section, so it was left out`);
      continue;
    }

    if (escaped(line)) { pushLyric([{ chord: null, text: words(line) }], line); continue; }

    const dir = DIRECTIVE.exec(line);
    if (dir) {
      const name = dir[1].toLowerCase();
      if (name === 'x_beats') {
        const beats = (dir[2] ?? '').split(/[\s,]+/).map(Number).filter(n => Number.isFinite(n) && n > 0);
        if (beats.length) pendingBeats = { beats, at: no };
        continue;
      }
      if (END_DIRECTIVE.test(name)) continue;
      const one = parseChordPro(line).lines[0];
      if (one && (one.type === 'section' || one.type === 'comment')) { out.push({ line: one, key: line }); continue; }
      warnings.push(META_NAMES.test(name)
        ? `Line ${no}: {${dir[1]}} is ignored here; change it in Song details`
        : `Line ${no}: {${dir[1]}} is not understood, so it was left out`);
      continue;
    }

    const head = BRACKET_HEADING.exec(line);
    if (head && !isChord(head[1].trim())) { out.push({ line: { type: 'section', label: head[1].trim() }, key: line }); continue; }

    if (HAS_BRACKETS.test(line)) {
      const segments = parseInline(line);
      const bad = segments.filter(s => s.chord !== null && s.chord !== '' && !isChord(s.chord)).map(s => s.chord);
      if (bad.length) doubt(line,`Line ${no}: ${bad.map(b => `“${b}”`).join(', ')} ${bad.length > 1 ? 'are' : 'is'} not a chord; kept as written, please check`);
      pushLyric(segments, line);
      continue;
    }

    const sec = sectionMatch(line.trim());
    if (sec && !sec.rest) { out.push({ line: { type: 'section', label: sec.label }, key: line }); continue; }

    if (isChordLine(line)) {
      const toks = line.trim().split(/\s+/);
      const chordToks = toks.filter(t => isChord(t));
      const next = raw[i + 1];
      const pair = isWordsLine(next);
      if (chordToks.length === 1 && WORD_CHORDS.test(chordToks[0]) && toks.every(t => t === chordToks[0] || isChordLineFiller(t))) {
        doubt(pair ? line + '\n' + next : line, `Line ${no}: “${chordToks[0]}” was read as a chord. If it is a word, start the line with a backslash (\\)`);
      }
      if (pair) {
        pushLyric(mergeChordLine(line, words(next!)), line + '\n' + next);
        i++;
      } else pushLyric(chordOnlySegments(line.trim()), line);
      continue;
    }

    const toks = line.trim().split(/\s+/);
    const chordish = toks.filter(t => isChord(t)).length;
    if (chordish > 0 && chordish >= toks.length / 2) doubt(line,`Line ${no}: “${line.trim()}” looks partly like chords but was read as words. Put chords on their own line above the words.`);
    pushLyric([{ chord: null, text: line }], line);
  }
  const leftover = pendingBeats as { at: number } | null;
  if (leftover) warnings.push(`Line ${leftover.at}: {x_beats} is not followed by a line with chords, so it was ignored`);

  // Lines that were not changed come back exactly as they were (keeps chord lengths and bar sections untouched).
  const used = new Set<number>();
  const chordSeq = (l: Line) => (l.type === 'lyric' ? l.segments.filter(s => s.chord).map(s => s.chord).join(' ') : '');
  const lines: Line[] = out.map(({ line, key }) => {
    const same = (byKey.get(key) ?? []).find(idx => !used.has(idx) && base.lines[idx].type === line.type);
    if (same !== undefined) { used.add(same); return base.lines[same]; }
    if (line.type === 'lyric' && !line.beats && line.segments.some(s => s.chord)) {
      // the words changed but the chords did not: keep their lengths
      const seq = chordSeq(line);
      const match = base.lines.findIndex((b, idx) => !used.has(idx) && b.type === 'lyric' && !!b.beats && chordSeq(b) === seq);
      if (match >= 0) { used.add(match); return { ...line, beats: (base.lines[match] as Lyric).beats }; }
    }
    return line;
  });
  const lost = base.lines.filter((b, idx) => !used.has(idx) && b.type === 'lyric' && b.beats?.length).length;
  if (lost) warnings.push(`${lost} line${lost > 1 ? 's' : ''} with set chord lengths changed chords or were removed; their lengths go back to the default`);
  trimEmpty(lines);
  return { song: { ...base, lines }, warnings };
}
