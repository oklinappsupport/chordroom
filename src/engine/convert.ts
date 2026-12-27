// Convert pasted "chord line above lyric line" sheets into the Song model.
import { isChord, isChordLineFiller, isInlineChordCue, parseChord } from './chords';
import { GRID_END, GRID_START } from './grid';
import { SECTION_NAME, headingLabel, parseChordPro, trimEmpty, type Line, type Segment, type Song } from './song';

export type LineKind = 'chords' | 'lyrics' | 'section' | 'meta' | 'title' | 'empty' | 'chordpro';

export interface ImportNote { line: number; kind: LineKind; text: string; warning?: string }

export interface ImportResult {
  song: Song;
  /** Per input line, how it was interpreted (for the preview/validation UI). */
  notes: ImportNote[];
  format: 'chordpro' | 'chords-over-lyrics';
  warnings: string[];
}

const SECTION_RE = new RegExp(
  `^\\s*[\\[(【]?\\s*(${SECTION_NAME})\\s*[\\])】]?\\s*(?:x\\s*\\d+|\\d+\\s*x)?\\s*[:：.-]?\\s*(.*)$`,
  'i',
);
// group 2 is the separator ("Key: D"); a dash only counts when a space follows ("By-and-by" is a lyric)
const META_RE = /^\s*(title|artist|by|author|key|tempo|bpm|time|capo)(?![a-z])\s*([:：=]|-(?=\s))?\s*(.+?)\s*$/i;

/**
 * Whether a "word value" line is song information rather than a lyric. With a separator it is. Without one
 * the value has to look the part: a number for tempo, time and capo, and for names a short run of
 * capitalised words above the first chord or section ("By His blood and in His name" stays a lyric).
 */
function isMeta(field: string, sep: string | undefined, value: string, seenMusic: boolean): boolean {
  if (sep) return true;
  if (field === 'key') return !seenMusic; // checked against the chord grammar by the caller
  if (field === 'tempo' || field === 'bpm') return /^\d{2,3}(\s*bpm)?$/i.test(value);
  if (field === 'time') return /^\d{1,2}\s*\/\s*\d{1,2}$/.test(value);
  if (field === 'capo') return /^\d{1,2}(st|nd|rd|th)?(\s+fret)?$/i.test(value);
  const words = value.split(/\s+/);
  return !seenMusic && words.length <= 6 && words.every(w => !/^[a-z]/.test(w) || /^(and|de|van|von)$/.test(w));
}

/** META_RE's match, only when the line really is song information. */
function metaMatch(trimmed: string, seenMusic: boolean): RegExpExecArray | null {
  const m = META_RE.exec(trimmed);
  return m && isMeta(m[1].toLowerCase(), m[2], m[3], seenMusic) ? m : null;
}

/** Column width of a character in a monospace layout (CJK and full-width = 2). */
function charWidth(cp: number): number {
  if (
    (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x20000 && cp <= 0x3fffd)
  ) return 2;
  return 1;
}

function expandTabs(s: string, size = 4): string {
  let out = '';
  for (const ch of s) {
    if (ch === '\t') out += ' '.repeat(size - (out.length % size));
    else out += ch;
  }
  return out;
}

interface Token { text: string; col: number }

function tokenize(line: string): Token[] {
  const tokens: Token[] = [];
  // Keep bar lines separate, keep short parenthesised cues like "(tail 1)" intact as one token,
  // and split chords glued right after a closing ')' like "D)B" into "D)" + "B".
  const re = /\||\((?:tail|ending|end|intro|outro|fill|turn|turnaround|vamp|tag|pass|passing|opt|optional|alt|bar|repeat|cut|hold|break|solo|coda)\b[^()]{0,20}\)|[^\s|]+/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const raw = m[0];
    if (raw.startsWith('(') && /\s/.test(raw)) {
      tokens.push({ text: raw, col: m.index });
      continue;
    }
    // Split a token like "D)B" (closing group paren immediately followed by another chord).
    const glued = /^([^()]+\))([A-G][#b]?.*)$/.exec(raw);
    if (glued && parseChord(glued[2]) && !raw.startsWith('(')) {
      tokens.push({ text: glued[1], col: m.index });
      tokens.push({ text: glued[2], col: m.index + glued[1].length });
    } else {
      tokens.push({ text: raw, col: m.index });
    }
  }
  return tokens;
}

const countParens = (s: string, ch: '(' | ')') => {
  let n = 0;
  for (const c of s) if (c === ch) n++;
  return n;
};

/**
 * Tokenize a chord line and split multi-chord optional groups like "(Am/F# Bm/G# Cm/A)" into
 * individually parenthesised chords: "(Am/F#)", "(Bm/G#)", "(Cm/A)".
 * Preserves internal parens on chords like "Cm(maj7)" / "G7(b9)" and leaves single "(F#m)" intact.
 */
function chordTokens(line: string): Token[] {
  const out: Token[] = [];
  let depth = 0;
  for (const t of tokenize(line)) {
    let text = t.text;
    if (text === '(') { depth++; out.push(t); continue; }
    if (text === ')') { if (depth > 0) depth--; out.push(t); continue; }

    // Peel unbalanced leading '(' that open a multi-chord optional group (e.g. "(Am/F#", "(C(add9)").
    let open = 0;
    while (text.startsWith('(') && countParens(text, '(') > countParens(text, ')')) {
      text = text.slice(1);
      open++;
    }
    const innerDepth = depth + open;
    // Strip trailing list commas inside chord groups, e.g. "(C/Bb, 升F)".
    text = text.replace(/[,，]+$/, '');
    if (!text) continue;

    // Peel unbalanced trailing ')' that close an optional group (e.g. "G)", "Cm/A)", "升F)", "Cm(maj7))")
    // BEFORE calling isChord, since CHORD_RE allows ')' inside quality.
    let close = 0;
    while (text.endsWith(')') && innerDepth - close > 0 && countParens(text, ')') > countParens(text, '(')) {
      text = text.slice(0, -1);
      close++;
    }
    // Handle a comma sitting right before the closing ')' as well, e.g. "C/Bb,)".
    text = text.replace(/[,，]+$/, '');

    const parsed = parseChord(text);
    if (parsed) {
      out.push({ text: innerDepth > 0 && !parsed.paren ? `(${text})` : text, col: t.col });
    } else if (isInlineChordCue(text)) {
      out.push({ text, col: t.col });
    } else {
      out.push(t);
    }
    depth = Math.max(0, innerDepth - close);
  }
  return out;
}

export function isChordLine(line: string): boolean {
  const toks = chordTokens(line);
  if (!toks.length) return false;
  let chords = 0;
  for (const t of toks) {
    if (isChord(t.text)) chords++;
    else if (!isChordLineFiller(t.text)) return false;
  }
  return chords > 0;
}

/** A chord line holding exactly one chord at the very start (columns 0–1). */
function isLoneLeadingChord(line: string): boolean {
  const toks = tokenize(line);
  return toks.length === 1 && toks[0].col <= 1 && isChord(toks[0].text);
}

function sectionMatch(line: string): { label: string; rest: string } | null {
  const m = SECTION_RE.exec(line);
  if (!m) return null;
  const rest = (m[2] ?? '').trim();
  // "Chorus" followed by lyrics is not a heading (unless the rest is chords only)
  if (rest && !isChordLine(rest)) return null;
  return { label: headingLabel(m[1]), rest };
}

/** Merge a chord line into the lyric line beneath it using column positions. */
export function mergeChordLine(chordLine: string, lyricLine: string): Segment[] {
  const allToks = chordTokens(chordLine);
  const chords = allToks.filter(t => isChord(t.text));
  const cues = allToks.filter(t => isInlineChordCue(t.text)).map(t => t.text);
  // Map display columns to string indices of the lyric (handles CJK double-width).
  const chars = Array.from(lyricLine);
  const colToIdx: number[] = [];
  let col = 0;
  chars.forEach((ch, i) => {
    const w = charWidth(ch.codePointAt(0)!);
    for (let k = 0; k < w; k++) colToIdx[col + k] = i;
    col += w;
  });
  const width = col;
  // A first chord indented by one space is just padding; never split a word right after its first letter.
  const pos = chords.map((c, n) => {
    const col = n === 0 && c.col === 1 ? 0 : c.col;
    return col < width ? colToIdx[col] : null;
  });
  const segs: Segment[] = [];
  const firstInside = pos.find(p => p !== null);
  const lead = firstInside ?? chars.length;
  if (lead > 0) segs.push({ chord: null, text: chars.slice(0, lead).join('') });
  let prevEnd = lead;
  chords.forEach((c, n) => {
    const p = pos[n];
    if (p !== null) {
      const start = Math.max(p, prevEnd);
      const nextP = pos.slice(n + 1).find(q => q !== null);
      const end = nextP !== undefined && nextP !== null ? Math.max(nextP, start) : chars.length;
      segs.push({ chord: c.text, text: chars.slice(start, end).join('') });
      prevEnd = end;
    } else {
      // chord sits past the end of the lyric: keep it, separated by a space
      const last = segs[segs.length - 1];
      if (last && last.text && !/\s$/.test(last.text)) last.text += ' ';
      segs.push({ chord: c.text, text: ' ' });
    }
  });
  const last = segs[segs.length - 1];
  if (last && last.chord) last.text = last.text.trimEnd();
  if (cues.length) {
    const cueText = ` (${cues.map(c => c.replace(/^\(|\)$/g, '')).join(' ')})`;
    const tail = segs[segs.length - 1];
    if (tail) tail.text += cueText;
    else segs.push({ chord: null, text: cueText.trimStart() });
  }
  return segs;
}

/**
 * Chord lines copied from a web page or a message often lose their spacing ("D G A D" above a long
 * line). Left alone they would all pile up on the first word, so spread them along the lyric: about
 * evenly, on the start of a word, preferring the start of a phrase nearby. Returns null when the line
 * looks properly spaced (any wider gap, or a lyric not much longer than the chords).
 */
export function spreadStacked(chordLine: string, lyricLine: string): string | null {
  const line = chordLine.trimEnd();
  if (!/^ ?[^ ]+( [^ ]+)+$/.test(line)) return null;
  const names = line.trim().split(' ');
  if (!names.every(isChord)) return null;
  const chars = Array.from(lyricLine.trimEnd());
  const widths = chars.map(ch => charWidth(ch.codePointAt(0)!));
  const total = widths.reduce((a, b) => a + b, 0);
  // Chinese characters are so wide that single-spaced chords land on neighbouring characters and crowd each
  // other, so three or more of them are spread even when the lyric is not much wider than the chord line.
  const crowded = names.length >= 3 && widths.filter(w => w === 2).length >= names.length * 2;
  if (!crowded && total < line.trim().length * 2.5) return null;

  // where a chord may sit: the start of a word, or any Chinese/Japanese/Korean character
  const starts: { col: number; phrase: boolean }[] = [];
  let col = 0;
  chars.forEach((ch, i) => {
    const prev = chars[i - 1];
    const letter = /[\p{L}\p{N}'’]/u.test(ch);
    if (letter && (i === 0 || /\s/.test(prev) || widths[i] === 2)) {
      const before = chars.slice(0, i).join('').trimEnd();
      starts.push({ col, phrase: /[,.;:!?，。；：！？、]$/.test(before) || /^\p{Lu}/u.test(ch) });
    }
    col += widths[i];
  });

  let out = names[0];
  let prevCol = 0;
  for (let k = 1; k < names.length; k++) {
    const target = (total * k) / names.length;
    const free = starts.filter(st => st.col >= Math.max(out.length + 1, prevCol + 1));
    const near = free.filter(st => st.phrase && Math.abs(st.col - target) <= total / (names.length * 2));
    const best = (near.length ? near : free).reduce<number>((b, st) => (b < 0 || Math.abs(st.col - target) < Math.abs(b - target) ? st.col : b), -1);
    const at = best < 0 ? out.length + 1 : best;
    out += ' '.repeat(at - out.length) + names[k];
    prevCol = at;
  }
  return out;
}

const SPREAD_WARNING = 'Some chord lines had lost their spacing, so their chords were spread along the words. Check where they fall.';

const CJK_TEXT = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;

/**
 * Single-language Chinese sheets pasted vertically (one character and/or one chord per line —
 * often what happens when copying a flex/column chord layout from a browser).
 * Joins consecutive short CJK/chord lines back into one horizontal lyric line with inline chords.
 */
function verticalChordRun(lines: string[], from: number): { line: Line; end: number } | null {
  const shortCjk = (t: string) => {
    if (!t || !CJK_TEXT.test(t) || isChordLine(t) || sectionMatch(t)) return false;
    const bare = t.replace(/[\s,.;:!?，。；：！？、'"‘’“”()（）]/g, '');
    return Array.from(bare).length >= 1 && Array.from(bare).length <= 3;
  };
  const singleChord = (t: string) => {
    if (!t) return false;
    const toks = chordTokens(t);
    return toks.length === 1 && isChord(toks[0].text);
  };
  const items: { kind: 'cjk' | 'chord'; text: string }[] = [];
  let i = from;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t) break;
    if (singleChord(t)) { items.push({ kind: 'chord', text: chordTokens(t)[0].text }); i++; continue; }
    if (shortCjk(t)) { items.push({ kind: 'cjk', text: t }); i++; continue; }
    break;
  }
  const cjkCount = items.filter(x => x.kind === 'cjk').length;
  const chordCount = items.filter(x => x.kind === 'chord').length;
  if (cjkCount < 3 || chordCount < 1) return null;

  const segs: Segment[] = [];
  let pending: string | null = null;
  for (const it of items) {
    if (it.kind === 'chord') {
      if (pending !== null) segs.push({ chord: pending, text: ' ' });
      pending = it.text;
    } else if (pending !== null) {
      segs.push({ chord: pending, text: it.text });
      pending = null;
    } else if (segs.length) {
      segs[segs.length - 1].text += it.text;
    } else {
      segs.push({ chord: null, text: it.text });
    }
  }
  if (pending !== null) segs.push({ chord: pending, text: '' });
  return { line: { type: 'lyric', segments: segs }, end: i };
}

/**
 * Two-language sheets copied one chord at a time: chord, a few English words, the matching Chinese, over and
 * over. Returns the pieces from `from` on as whole lines (English, then Chinese), the chords on both.
 */
function twoLanguageRun(lines: string[], from: number): { lines: Line[]; end: number } | null {
  interface Unit { chord: string | null; latin: string; cjk: string }
  const units: Unit[] = [];
  let i = from;
  for (;;) {
    const chord = isLoneLeadingChord(lines[i] ?? '') ? lines[i].trim() : null;
    const k = chord ? i + 1 : i;
    const latin = lines[k]?.trim() ?? '', cjk = lines[k + 1]?.trim() ?? '';
    const words = (t: string) => !!t && !isChordLine(t) && !sectionMatch(t);
    if (!words(latin) || !words(cjk) || !/\p{sc=Latin}/u.test(latin) || CJK_TEXT.test(latin) || !CJK_TEXT.test(cjk)) break;
    // without a chord only a tiny pick-up ("O" / "齊") counts, so that titles are never swallowed
    if (!chord && (units.length || latin.length > 6 || Array.from(cjk).length > 3)) break;
    units.push({ chord, latin, cjk });
    i = k + 2;
  }
  if (units.filter(u => u.chord).length < 3) return null;
  const out: Line[] = [];
  let phrase: Unit[] = [];
  units.forEach((u, n) => {
    phrase.push(u);
    if (n + 1 < units.length && !/[,.;:!?]["')”’]*$/.test(u.latin)) return;
    out.push({ type: 'lyric', segments: phrase.map((p, k) => ({ chord: p.chord, text: p.latin + (k + 1 < phrase.length ? ' ' : '') })) });
    out.push({ type: 'lyric', segments: phrase.map(p => ({ chord: p.chord, text: p.cjk })) });
    phrase = [];
  });
  return { lines: out, end: i };
}

/** A chord-only line (instrumental, intro) becomes chords separated by spaces. */
function chordOnlySegments(line: string): Segment[] {
  const toks = chordTokens(line);
  const segs: Segment[] = [];
  toks.forEach((t, i) => {
    const gap = i < toks.length - 1 ? ' ' : '';
    if (isChord(t.text)) segs.push({ chord: t.text, text: gap });
    else if (segs.length) segs[segs.length - 1].text += t.text + gap;
    else segs.push({ chord: null, text: t.text + gap });
  });
  return segs;
}

export function looksLikeChordPro(text: string): boolean {
  if (/^\s*\{\s*(?:(?:title|t|artist|subtitle|st|key|tempo|time|capo|comment|c|x_beats|x_order|x_note)\s*[:}]|(?:start_of_\w+|soc|sov|sob|sot|sog)(?:\s*[:}]|\s+[^}]*\}))/im.test(text)) return true;
  // only real chords count: "[Chorus]" and "[Bridge]" start with C and B but are headings
  const inline = text.match(/\[[A-G(][^\]\s]{0,10}\]/g)?.filter(t => parseChord(t.slice(1, -1)));
  return !!inline && inline.length >= 3;
}

/** `lyricsOnly`: the text is plain lyrics; never read a line as chords (chords are added later on the page).
 *  `dropEmptySections`: remove section headings with nothing under them and report them in `warnings`. */
export function importSongText(text: string, fileName?: string, opts: { lyricsOnly?: boolean; dropEmptySections?: boolean } = {}): ImportResult {
  const src = text.replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  if (looksLikeChordPro(src)) {
    const inLines = src.split('\n');
    const warnings: string[] = [];
    const notes: ImportNote[] = inLines.map((t, i) => ({ line: i, kind: (t.trim() ? 'chordpro' : 'empty') as LineKind, text: t }));
    // A ChordPro file can still contain a pasted chords-over-lyrics pair (chord line + plain lyric line).
    // Convert it quietly, but only for chord lines with 2+ chords (a lone "A" could be a word).
    // Warnings are for lines left for the person to decide, not for fixes already made.
    const outLines: string[] = [];
    const hasEnd = (from: number) => {
      for (let j = from; j < inLines.length; j++) {
        if (GRID_END.test(inLines[j])) return true;
        if (/^\s*\{\s*(start_of_\w+|so[a-z]|title|t)\b/i.test(inLines[j])) return false;
      }
      return false;
    };
    let inGrid = false; // bar rows inside {start_of_grid} are not chords-over-lyrics: leave them alone
    let gridTerminated = false;
    for (let i = 0; i < inLines.length; i++) {
      const raw = inLines[i];
      if (GRID_START.test(raw)) { inGrid = true; gridTerminated = hasEnd(i + 1); outLines.push(raw); continue; }
      if (inGrid) {
        if (GRID_END.test(raw)) { inGrid = false; outLines.push(raw); continue; }
        if (!gridTerminated && (!raw.trim() || (/^\s*\{/.test(raw) && !/^\s*\{\s*x_grid\b/i.test(raw)))) inGrid = false; // unterminated block
        else { outLines.push(raw); continue; }
      }
      const cur = expandTabs(inLines[i].trimEnd());
      const nxt = i + 1 < inLines.length ? expandTabs(inLines[i + 1].trimEnd()) : '';
      const plain = (l: string) => l.trim() !== '' && !/^\s*#/.test(l) && !/[[\]{}]/.test(l);
      if (plain(cur) && isChordLine(cur) && chordTokens(cur).filter(t => isChord(t.text)).length >= 2
        && plain(nxt) && !isChordLine(nxt) && !sectionMatch(nxt.trim())) {
        const spread = spreadStacked(cur, nxt);
        if (spread && !warnings.includes(SPREAD_WARNING)) warnings.push(SPREAD_WARNING);
        outLines.push(mergeChordLine(spread ?? cur, nxt).map(s => (s.chord !== null ? `[${s.chord}]` : '') + s.text).join(''));
        notes[i].kind = 'chords';
        notes[i + 1].kind = 'lyrics';
        i++;
      } else {
        // a heading typed on its own line ("Verse 2", "Chorus:") becomes a section
        const sec = plain(cur) ? sectionMatch(cur.trim()) : null;
        if (sec && !sec.rest) { outLines.push(`{start_of_verse: ${sec.label}}`); notes[i].kind = 'section'; }
        else outLines.push(inLines[i]);
      }
    }
    const song = parseChordPro(outLines.join('\n'));
    if (opts.dropEmptySections) {
      const dropped = dropEmptySections(song.lines);
      if (dropped.length) warnings.push(emptySectionsWarning(dropped));
    }
    for (const l of song.lines) if (l.type === 'grid') for (const w of l.grid.warnings ?? []) warnings.push(`Bars “${l.grid.label}”: ${w}`);
    if (!song.title && fileName) song.title = fileName.replace(/\.[^.]+$/, '');
    return { song, format: 'chordpro', warnings, notes };
  }

  const chordLine = (l: string) => !opts.lyricsOnly && isChordLine(l);
  const rawLines = src.split('\n').map(l => expandTabs(l.trimEnd()));
  const song: Song = { title: '', lines: [] };
  const notes: ImportNote[] = [];
  const warnings: string[] = [];
  let seenMusic = false;
  let lastStacked: Line | null = null; // most recent lyric line built from a one-chord-line + fragment pair

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();
    if (!trimmed) { notes.push({ line: i, kind: 'empty', text: line }); if (seenMusic) song.lines.push({ type: 'empty' }); continue; }

    const run = opts.lyricsOnly ? null : twoLanguageRun(rawLines, i);
    if (run) {
      song.lines.push(...run.lines);
      for (let k = i; k < run.end; k++) notes.push({ line: k, kind: isLoneLeadingChord(rawLines[k]) ? 'chords' : 'lyrics', text: rawLines[k] });
      seenMusic = true;
      lastStacked = null;
      i = run.end - 1;
      continue;
    }

    const vert = !opts.lyricsOnly ? verticalChordRun(rawLines, i) : null;
    if (vert) {
      seenMusic = true;
      lastStacked = null;
      song.lines.push(vert.line);
      for (let k = i; k < vert.end; k++) notes.push({ line: k, kind: isChordLine(rawLines[k]) ? 'chords' : 'lyrics', text: rawLines[k] });
      i = vert.end - 1;
      continue;
    }

    const meta = opts.lyricsOnly ? null : metaMatch(trimmed, seenMusic);
    if (meta && !chordLine(trimmed)) {
      const k = meta[1].toLowerCase();
      const v = meta[3];
      const field = ({ by: 'artist', author: 'artist', bpm: 'tempo' } as Record<string, string>)[k] ?? k;
      if (field === 'key') {
        const keyTok = v.split(/\s+/)[0].replace(/[()]/g, '');
        if (parseChord(keyTok)) (song as any).key = keyTok; else { seenMusic = true; notes.push({ line: i, kind: 'lyrics', text: line }); song.lines.push({ type: 'lyric', segments: [{ chord: null, text: trimmed }] }); continue; }
      } else (song as any)[field] = v;
      notes.push({ line: i, kind: 'meta', text: line });
      continue;
    }

    const sec = sectionMatch(trimmed);
    if (sec) {
      seenMusic = true;
      song.lines.push({ type: 'section', label: sec.label });
      notes.push({ line: i, kind: 'section', text: line });
      if (sec.rest) song.lines.push({ type: 'lyric', segments: chordOnlySegments(sec.rest) });
      continue;
    }

    if (chordLine(line)) {
      seenMusic = true;
      const next = rawLines[i + 1];
      const nextIsLyric = next !== undefined && next.trim() !== '' && !chordLine(next) && !isInlineChordCue(next.trim()) && !sectionMatch(next.trim()) && !metaMatch(next.trim(), true);
      notes.push({ line: i, kind: 'chords', text: line });
      if (nextIsLyric) {
        const spread = spreadStacked(line, next);
        if (spread && !warnings.includes(SPREAD_WARNING)) warnings.push(SPREAD_WARNING);
        const segs = mergeChordLine(spread ?? line, next);
        const stacked = isLoneLeadingChord(line);
        const prev = song.lines[song.lines.length - 1];
        // Some sites (worshiptogether.com) put every chord change on its own line, splitting one
        // sung line into fragments. Join a fragment back only when the whole stanza is stacked,
        // it continues in lowercase and the previous fragment didn't end the phrase.
        if (stacked && prev && prev === lastStacked && prev.type === 'lyric'
          && /^\p{Ll}/u.test(next.trim()) && !/[.,;:!?…。，！？；：]["')”’]*$/.test(prev.segments.map(s => s.text).join('').trim())) {
          const tail = prev.segments[prev.segments.length - 1];
          if (tail && !/\s$/.test(tail.text)) tail.text += ' ';
          prev.segments.push(...segs);
        } else {
          const added: Line = { type: 'lyric', segments: segs };
          song.lines.push(added);
          lastStacked = stacked ? added : null;
        }
        notes.push({ line: i + 1, kind: 'lyrics', text: next });
        i++;
      } else {
        song.lines.push({ type: 'lyric', segments: chordOnlySegments(line) });
        lastStacked = null;
      }
      continue;
    }

    // First plain line before any music is treated as the title.
    if (!seenMusic && !song.title) {
      song.title = trimmed.replace(/^title\s*[:：]\s*/i, '');
      notes.push({ line: i, kind: 'title', text: line });
      continue;
    }

    seenMusic = true;
    const toks = tokenize(trimmed);
    const chordish = toks.filter(t => isChord(t.text)).length;
    const note: ImportNote = { line: i, kind: 'lyrics', text: line };
    if (chordish > 0 && chordish >= toks.length / 2) {
      note.warning = 'Looks partly like chords — check this line';
      warnings.push(`Line ${i + 1}: "${trimmed}" looks partly like chords`);
    }
    notes.push(note);
    song.lines.push({ type: 'lyric', segments: [{ chord: null, text: trimmed }] });
  }

  collapseEmpty(song.lines);
  trimEmpty(song.lines);
  if (opts.dropEmptySections) {
    const dropped = dropEmptySections(song.lines);
    if (dropped.length) warnings.push(emptySectionsWarning(dropped));
  }
  if (!song.title) song.title = fileName ? fileName.replace(/\.[^.]+$/, '') : 'Untitled';
  if (!song.key) {
    const first = song.lines.find(l => l.type === 'lyric' && l.segments.some(s => s.chord));
    if (first && first.type === 'lyric') {
      const c = parseChord(first.segments.find(s => s.chord)!.chord!);
      if (c) { song.key = c.root + (/^m(?!aj)/.test(c.quality) ? 'm' : ''); warnings.push(`No key given — guessed ${song.key} from the first chord`); }
    }
  }
  return { song, notes, format: 'chords-over-lyrics', warnings };
}

function collapseEmpty(lines: Line[]) {
  for (let i = lines.length - 1; i > 0; i--) {
    if (lines[i].type === 'empty' && lines[i - 1].type === 'empty') lines.splice(i, 1);
  }
}

/** Drop section headings that have only blank lines (or another section / end of song) beneath them. */
function dropEmptySections(lines: Line[]): string[] {
  const dropped: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.type !== 'section') continue;
    let j = i + 1;
    while (j < lines.length && lines[j].type === 'empty') j++;
    if (j >= lines.length || lines[j].type === 'section') {
      dropped.unshift(l.label || 'Section');
      lines.splice(i, 1);
    }
  }
  if (dropped.length) { collapseEmpty(lines); trimEmpty(lines); }
  return dropped;
}

const emptySectionsWarning = (labels: string[]) =>
  `Removed ${labels.length} empty section${labels.length === 1 ? '' : 's'} from preview: ${labels.join(', ')}`;

/** Split a pasted blob containing several songs separated by a line of "---" or "===". */
export function splitSongs(text: string): string[] {
  return text.split(/\n\s*(?:-{3,}|={3,}|\{new_song\})\s*\n/).map(s => s.trim()).filter(Boolean);
}
