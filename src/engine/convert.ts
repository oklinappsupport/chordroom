// Convert pasted "chord line above lyric line" sheets into the Song model.
import { isChord, isChordLineFiller, parseChord } from './chords';
import { GRID_END, GRID_START } from './grid';
import { parseChordPro, trimEmpty, type Line, type Segment, type Song } from './song';

export type LineKind = 'chords' | 'lyrics' | 'section' | 'meta' | 'title' | 'empty' | 'chordpro';

export interface ImportNote { line: number; kind: LineKind; text: string; warning?: string }

export interface ImportResult {
  song: Song;
  /** Per input line, how it was interpreted (for the preview/validation UI). */
  notes: ImportNote[];
  format: 'chordpro' | 'chords-over-lyrics';
  warnings: string[];
}

const SECTION_WORDS = [
  'intro', 'verse', 'pre-chorus', 'pre chorus', 'prechorus', 'chorus', 'bridge', 'tag', 'outro', 'ending',
  'interlude', 'instrumental', 'refrain', 'turnaround', 'vamp', 'coda', 'hook', 'breakdown', 'solo',
  '主歌', '副歌', '桥段', '橋段', '前奏', '间奏', '間奏', '尾奏', '结尾', '結尾', '导歌', '導歌',
];
const SECTION_RE = new RegExp(
  `^\\s*[\\[(]?\\s*((?:${SECTION_WORDS.map(w => w.replace(/[-\s]/g, '[-\\s]?')).join('|')})(?:\\s*\\d+[a-z]?)?)\\s*[\\])]?\\s*(?:x\\s*\\d+|\\d+\\s*x)?\\s*[:：.-]?\\s*(.*)$`,
  'i',
);
const META_RE = /^\s*(title|artist|by|author|key|tempo|bpm|time|capo)\s*[:：=-]?\s*(.+?)\s*$/i;

/** Column width of a character in a monospace layout (CJK and full-width = 2). */
export function charWidth(cp: number): number {
  if (
    (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x20000 && cp <= 0x3fffd)
  ) return 2;
  return 1;
}

/** Columns a string takes in a monospace layout (CJK and full-width characters count 2). */
export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0)!);
  return w;
}

export function expandTabs(s: string, size = 4): string {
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
  const re = /\||[^\s|]+/g; // a bar line is always its own token, even in "|A|Asus|"
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) tokens.push({ text: m[0], col: m.index });
  return tokens;
}

export function isChordLine(line: string): boolean {
  const toks = tokenize(line);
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

export function sectionMatch(line: string): { label: string; rest: string } | null {
  const m = SECTION_RE.exec(line);
  if (!m) return null;
  const rest = (m[2] ?? '').trim();
  // "Chorus" followed by lyrics is not a heading (unless the rest is chords only)
  if (rest && !isChordLine(rest)) return null;
  const label = m[1].replace(/\s+/g, ' ').trim();
  return { label: label.charAt(0).toUpperCase() + label.slice(1), rest };
}

/** Merge a chord line into the lyric line beneath it using column positions. */
export function mergeChordLine(chordLine: string, lyricLine: string): Segment[] {
  const chords = tokenize(chordLine).filter(t => isChord(t.text));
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
  return segs;
}

/** A chord-only line (instrumental, intro) becomes chords separated by spaces. */
export function chordOnlySegments(line: string): Segment[] {
  const toks = tokenize(line);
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
  if (/^\s*\{\s*(title|t|start_of_\w+|soc|sov|key|comment|c)\s*[:}]/im.test(text)) return true;
  const inline = text.match(/\[[A-G][^\]\s]{0,8}\]/g);
  return !!inline && inline.length >= 3;
}

/** `lyricsOnly`: the text is plain lyrics; never read a line as chords (chords are added later on the page). */
export function importSongText(text: string, fileName?: string, opts: { lyricsOnly?: boolean } = {}): ImportResult {
  const src = text.replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  if (looksLikeChordPro(src)) {
    const inLines = src.split('\n');
    const warnings: string[] = [];
    const notes: ImportNote[] = inLines.map((t, i) => ({ line: i, kind: (t.trim() ? 'chordpro' : 'empty') as LineKind, text: t }));
    // A ChordPro file can still contain a pasted chords-over-lyrics pair (chord line + plain lyric line).
    // Convert it, but only for chord lines with 2+ chords (a lone "A" could be a word) and flag it.
    const outLines: string[] = [];
    let inGrid = false; // bar rows inside {start_of_grid} are not chords-over-lyrics: leave them alone
    for (let i = 0; i < inLines.length; i++) {
      const raw = inLines[i];
      if (GRID_START.test(raw)) { inGrid = true; outLines.push(raw); continue; }
      if (inGrid) {
        if (GRID_END.test(raw)) inGrid = false;
        else if (!raw.trim() || /^\s*\{/.test(raw) && !/^\s*\{\s*x_grid\b/i.test(raw)) inGrid = false; // unterminated block
        if (inGrid || GRID_END.test(raw)) { outLines.push(raw); continue; }
      }
      const cur = expandTabs(inLines[i].trimEnd());
      const nxt = i + 1 < inLines.length ? expandTabs(inLines[i + 1].trimEnd()) : '';
      const plain = (l: string) => l.trim() !== '' && !/[[\]{}]/.test(l);
      if (plain(cur) && isChordLine(cur) && tokenize(cur).filter(t => isChord(t.text)).length >= 2
        && plain(nxt) && !isChordLine(nxt) && !sectionMatch(nxt.trim())) {
        outLines.push(mergeChordLine(cur, nxt).map(s => (s.chord !== null ? `[${s.chord}]` : '') + s.text).join(''));
        const msg = 'Chords-over-lyrics pair inside ChordPro — converted, check this line';
        notes[i].kind = 'chords'; notes[i].warning = msg;
        notes[i + 1].kind = 'lyrics';
        warnings.push(`Line ${i + 1}: ${msg}`);
        i++;
      } else outLines.push(inLines[i]);
    }
    const song = parseChordPro(outLines.join('\n'));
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

    const meta = META_RE.exec(trimmed);
    if (meta && !chordLine(trimmed)) {
      const k = meta[1].toLowerCase();
      const v = meta[2];
      const field = ({ by: 'artist', author: 'artist', bpm: 'tempo' } as Record<string, string>)[k] ?? k;
      if (field === 'key') {
        const keyTok = v.split(/\s+/)[0].replace(/[()]/g, '');
        if (parseChord(keyTok)) (song as any).key = keyTok; else { notes.push({ line: i, kind: 'lyrics', text: line }); song.lines.push({ type: 'lyric', segments: [{ chord: null, text: trimmed }] }); continue; }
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
      const nextIsLyric = next !== undefined && next.trim() !== '' && !chordLine(next) && !sectionMatch(next.trim()) && !(META_RE.test(next.trim()));
      notes.push({ line: i, kind: 'chords', text: line });
      if (nextIsLyric) {
        const segs = mergeChordLine(line, next);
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
          const msg = 'Joined with the line above (chord was on its own line) — check this line';
          notes[notes.length - 1].warning = msg;
          warnings.push(`Line ${i + 1}: ${msg}`);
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

/** Split a pasted blob containing several songs separated by a line of "---" or "===". */
export function splitSongs(text: string): string[] {
  return text.split(/\n\s*(?:-{3,}|={3,}|\{new_song\})\s*\n/).map(s => s.trim()).filter(Boolean);
}
