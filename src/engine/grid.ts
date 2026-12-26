// Bar grids: a section written as bars with one slot per beat (intros, instrumentals, turnarounds).
// Stored in ChordPro as a {start_of_grid} block, e.g.
//   {start_of_grid: Intro}
//   {x_grid: intro 4/4}
//   |: G . D/F# . | Em . C . :|x2
//   {end_of_grid}
// "." means "keep holding the previous chord".
import { parseChord, respellChord, transposeChord } from './chords';

export type TimeSig = '4/4' | '3/4' | '6/8';
export const TIME_SIGS: TimeSig[] = ['4/4', '3/4', '6/8'];
export type GridKind = 'intro' | 'verse' | 'interlude' | 'instrumental' | 'turnaround' | 'outro' | 'other';
export const GRID_KINDS: GridKind[] = ['intro', 'interlude', 'instrumental', 'turnaround', 'outro', 'other'];

/** A chord in a slot. root "N.C." means "no chord". */
export interface Chord { root: string; quality: string; bass?: string }

export interface Bar {
  /** One entry per beat; null = keep holding the previous chord. */
  slots: (Chord | null)[];
  repeatStart?: boolean;
  /** Closes a repeat; the number is how many times the repeated part is played in total (2 = once more). */
  repeatEnd?: number;
  ending?: 1 | 2;
  label?: string;
}

export type GridWidth = 'narrow' | 'medium' | 'full';
export interface GridSection { label: string; kind: GridKind; time: TimeSig; bars: Bar[]; /** How wide the bars are drawn; unset = narrow (the default; only medium and full are written to the file). */ width?: GridWidth; /** Problems found while reading (import only; not saved). */ warnings?: string[] }

export const NC: Chord = { root: 'N.C.', quality: '' };

export function slotsPerBar(time: TimeSig): number {
  return time === '3/4' ? 3 : time === '6/8' ? 6 : 4;
}
export function asTimeSig(t: string | undefined): TimeSig {
  return t === '3/4' || t === '6/8' ? t : '4/4';
}

export function formatChord(c: Chord): string {
  return c.root === 'N.C.' ? 'N.C.' : c.root + c.quality + (c.bass ? '/' + c.bass : '');
}

export function parseGridChord(text: string): Chord | null {
  const t = text.trim();
  if (/^n\.?c\.?$/i.test(t)) return NC;
  const p = parseChord(t);
  return p ? { root: p.root, quality: p.quality, ...(p.bass ? { bass: p.bass } : {}) } : null;
}

export function emptyBar(time: TimeSig): Bar {
  return { slots: Array.from({ length: slotsPerBar(time) }, () => null) };
}

export function sameChord(a: Chord | null, b: Chord | null): boolean {
  return a === b || (!!a && !!b && formatChord(a) === formatChord(b));
}

// ---------- text <-> grid ----------

/** Repeat counts are 2-99; anything else is read as 2 (or capped). */
const clampRepeat = (n: number) => (Number.isFinite(n) ? Math.min(99, Math.max(2, Math.floor(n))) : 2);
export const MAX_BARS = 256;

const TOKEN_RE = /<[^>]*>|\|:|:\|(?:[xX]\d+)?|\||[^\s|<:]+/g;

export interface GridParse { bars: Bar[]; warnings: string[] }

/**
 * Parse bar text. Accepts the stored form and the fast-entry form:
 *   "G . D/F# . | Em . C . | x2"   (a trailing x2 repeats the whole text)
 * `%` alone in a bar repeats the previous bar. A bar with fewer chords than beats is padded with holds.
 */
export function parseGridText(text: string, time: TimeSig): GridParse {
  const n = slotsPerBar(time);
  const bars: Bar[] = [];
  const warnings: string[] = [];
  let toks: string[] = [];
  let nextStart = false;
  let sectionRepeat = 0;

  const flush = (end?: number) => {
    if (!toks.length) {
      if (end && bars.length) bars[bars.length - 1].repeatEnd = end; // ":|" right after a bar line
      return;
    }
    const bar: Bar = { slots: [] };
    const slots: (Chord | null)[] = [];
    let repeatPrev = false;
    for (const t of toks) {
      if (t[0] === '<' && t.endsWith('>')) { bar.label = t.slice(1, -1).trim() || undefined; continue; }
      if (t === '1.' || t === '2.') { bar.ending = t === '1.' ? 1 : 2; continue; }
      if (t === '%') { repeatPrev = true; continue; }
      if (t === '.') { slots.push(null); continue; }
      const c = parseGridChord(t);
      if (c) slots.push(c);
      else warnings.push(`Unknown chord "${t}" ignored`);
    }
    if (repeatPrev && bars.length) {
      bar.slots = bars[bars.length - 1].slots.slice();
    } else {
      if (slots.length > n) warnings.push(`A bar has ${slots.length} slots but ${time} has ${n}; extras dropped`);
      while (slots.length < n) slots.push(null);
      bar.slots = slots.slice(0, n);
    }
    if (nextStart) { bar.repeatStart = true; nextStart = false; }
    if (end) bar.repeatEnd = end;
    bars.push(bar);
    toks = [];
  };

  for (const m of text.matchAll(TOKEN_RE)) {
    const t = m[0];
    if (t === '|') flush();
    else if (t === '|:') { flush(); nextStart = true; }
    else if (t.startsWith(':|')) flush(clampRepeat(Number(t.slice(3))));
    else if (/^x\d+$/i.test(t)) { flush(); sectionRepeat = clampRepeat(Number(t.slice(1))); }
    else toks.push(t);
  }
  flush();
  if (bars.length > MAX_BARS) { bars.length = MAX_BARS; warnings.push(`Only the first ${MAX_BARS} bars are kept`); }
  if (sectionRepeat && bars.length) {
    bars[0].repeatStart = true;
    bars[bars.length - 1].repeatEnd = sectionRepeat;
  }
  return { bars, warnings };
}

function barText(b: Bar): string {
  const parts: string[] = [];
  if (b.label) parts.push(`<${b.label}>`);
  if (b.ending) parts.push(`${b.ending}.`);
  for (const s of b.slots) parts.push(s ? formatChord(s) : '.');
  return parts.join(' ');
}

/** Serialise bars, four to a row. */
export function gridRows(bars: Bar[], perRow = 4): string[] {
  const rows: string[] = [];
  for (let i = 0; i < bars.length; i += perRow) {
    let row = '';
    bars.slice(i, i + perRow).forEach((b, j) => {
      row += b.repeatStart ? '|: ' : j === 0 ? '| ' : '';
      row += barText(b);
      row += b.repeatEnd ? (b.repeatEnd > 2 ? ` :|x${b.repeatEnd}` : ' :|') : ' |';
      row += ' ';
    });
    rows.push(row.trim());
  }
  return rows;
}

/** How wide a section is drawn: narrow unless medium or full was chosen. */
export function gridWidth(g: Pick<GridSection, 'width'>): GridWidth {
  return g.width === 'medium' || g.width === 'full' ? g.width : 'narrow';
}

/** The ChordPro lines for one grid section. */
export function gridToChordPro(g: GridSection): string[] {
  const w = gridWidth(g);
  const label = g.label.replace(/[\r\n]+/g, ' ').trim();
  return [`{start_of_grid: ${label}}`, `{x_grid: ${g.kind} ${g.time}${w !== 'narrow' ? ` ${w}` : ''}}`, ...gridRows(g.bars), '{end_of_grid}'];
}

/** Build a section from the lines found inside a {start_of_grid} block. */
export function gridFromBlock(label: string, meta: { kind?: GridKind; time?: TimeSig; width?: GridWidth }, body: string[], defaultTime: TimeSig): GridSection {
  const time = meta.time ?? defaultTime;
  const kind = meta.kind ?? 'other';
  const r = parseGridText(body.join(' '), time);
  return { label: label || kind.charAt(0).toUpperCase() + kind.slice(1), kind, time, bars: r.bars, ...(meta.width && meta.width !== 'narrow' ? { width: meta.width } : {}), ...(r.warnings.length ? { warnings: r.warnings } : {}) };
}

export function parseGridMeta(arg: string): { kind?: GridKind; time?: TimeSig; width?: GridWidth } {
  const out: { kind?: GridKind; time?: TimeSig; width?: GridWidth } = {};
  for (const w of arg.split(/\s+/)) {
    if (TIME_SIGS.includes(w as TimeSig)) out.time = w as TimeSig;
    else if (w === 'medium' || w === 'narrow' || w === 'full') out.width = w;
    else if ([...GRID_KINDS, 'verse'].includes(w as GridKind)) out.kind = w as GridKind;
  }
  return out;
}

// ---------- transposing ----------

export function transposeGrid(g: GridSection, semitones: number, flats: boolean, respell = false): GridSection {
  const mv = (c: Chord | null): Chord | null => {
    if (!c || c.root === 'N.C.') return c;
    const text = formatChord(c);
    const next = respell && semitones % 12 === 0 ? respellChord(text, flats) : transposeChord(text, semitones, flats);
    return parseGridChord(next) ?? c;
  };
  return { ...g, bars: g.bars.map(b => ({ ...b, slots: b.slots.map(mv) })) };
}

// ---------- pure editing helpers (used by the editor) ----------

const withBars = (g: GridSection, bars: Bar[]): GridSection => ({ ...g, bars });

export function setSlot(g: GridSection, bar: number, slot: number, chord: Chord | null): GridSection {
  if (!g.bars[bar] || slot < 0 || slot >= g.bars[bar].slots.length) return g;
  return withBars(g, g.bars.map((b, i) => i !== bar ? b : { ...b, slots: b.slots.map((s, j) => j === slot ? chord : s) }));
}

/** Insert an empty bar after `after` (-1 = at the start). */
export function insertBar(g: GridSection, after: number): GridSection {
  const bars = g.bars.slice();
  bars.splice(after + 1, 0, emptyBar(g.time));
  return withBars(g, bars);
}

export function deleteBar(g: GridSection, bar: number): GridSection {
  if (g.bars.length <= 1 || !g.bars[bar]) return g;
  return withBars(g, g.bars.filter((_, i) => i !== bar));
}

/** Fill a bar with the same chords as the bar before it (the "%" key). */
export function repeatPreviousBar(g: GridSection, bar: number): GridSection {
  if (bar < 1 || !g.bars[bar]) return g;
  return withBars(g, g.bars.map((b, i) => i !== bar ? b : { ...b, slots: g.bars[bar - 1].slots.slice() }));
}

export function patchBar(g: GridSection, bar: number, patch: Partial<Bar>): GridSection {
  if (!g.bars[bar]) return g;
  const next = { ...g.bars[bar], ...patch };
  for (const k of Object.keys(next) as (keyof Bar)[]) if (next[k] === undefined || next[k] === false) delete next[k];
  return withBars(g, g.bars.map((b, i) => i === bar ? next : b));
}

/** Change the time signature, padding or trimming every bar. */
export function setTime(g: GridSection, time: TimeSig): GridSection {
  const n = slotsPerBar(time);
  return {
    ...g, time,
    bars: g.bars.map(b => ({ ...b, slots: Array.from({ length: n }, (_, i) => b.slots[i] ?? null) })),
  };
}

export function newGrid(kind: GridKind = 'instrumental', time: TimeSig = '4/4', bars = 4): GridSection {
  return {
    label: kind.charAt(0).toUpperCase() + kind.slice(1), kind, time,
    bars: Array.from({ length: bars }, () => emptyBar(time)),
  };
}

/** The distinct chords used in a grid, in order of first use (for "recent chords"). */
export function gridChords(g: GridSection): string[] {
  const seen: string[] = [];
  for (const b of g.bars) for (const s of b.slots) if (s && s.root !== 'N.C.') { const t = formatChord(s); if (!seen.includes(t)) seen.push(t); }
  return seen;
}

// ---------- grid blocks inside ChordPro text (for the edit dialog) ----------

export interface GridBlock { start: number; end: number }
export const GRID_START = /^\s*\{\s*(start_of_grid|sog)\b/i;
export const GRID_END = /^\s*\{\s*(end_of_grid|eog)\s*\}/i;

const GRID_STOP = /^\s*\{\s*(start_of_\w+|so[a-z]|title|t)\b/i;
const GRID_DIR = /^\s*\{\s*([a-zA-Z_]+)(?:(?::|\s)(.*))?\}\s*$/;

function gridHasEnd(text: string, from: number): boolean {
  let pos = from;
  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const end = nl < 0 ? text.length : nl + 1;
    const line = text.slice(pos, end);
    if (GRID_END.test(line)) return true;
    if (GRID_STOP.test(line)) return false;
    pos = end;
  }
  return false;
}

/** Character ranges of every {start_of_grid}…{end_of_grid} block, whole lines including the final newline. */
export function findGridBlocks(text: string): GridBlock[] {
  const out: GridBlock[] = [];
  let pos = 0;
  let open = -1;
  let terminated = false;
  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const end = nl < 0 ? text.length : nl + 1;
    const line = text.slice(pos, end);
    if (open < 0) {
      if (GRID_START.test(line)) { open = pos; terminated = gridHasEnd(text, end); }
    } else if (GRID_END.test(line)) {
      out.push({ start: open, end });
      open = -1;
    } else if (!terminated) {
      const trimmed = line.replace(/\r?\n$/, '');
      const dir = GRID_DIR.exec(trimmed);
      if (!trimmed.trim() || (dir && dir[1].toLowerCase() !== 'x_grid')) {
        out.push({ start: open, end: pos });
        open = -1;
        if (GRID_START.test(line)) { open = pos; terminated = gridHasEnd(text, end); }
      }
    }
    pos = end;
  }
  if (open >= 0) out.push({ start: open, end: text.length });
  return out;
}

const blockText = (g: GridSection, eol = '\n') => gridToChordPro(g).join(eol) + eol;

/** Replace the n-th grid block (or delete it when `grid` is null). */
export function replaceGridBlock(text: string, n: number, grid: GridSection | null): string {
  const b = findGridBlocks(text)[n];
  if (!b) return text;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  let end = b.end;
  if (!grid) {
    if (text.slice(end).startsWith('\r\n')) end += 2;
    else if (text.slice(end).startsWith('\n')) end += 1; // drop the blank line that followed
  }
  return text.slice(0, b.start) + (grid ? blockText(grid, eol) : '') + text.slice(end);
}

/** Insert a grid block at the start of the line holding `caret`, or after the block if the caret is inside one. */
export function insertGridBlock(text: string, caret: number, grid: GridSection): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  let at = Math.max(0, Math.min(caret, text.length));
  at = text.lastIndexOf('\n', at - 1) + 1;
  const inside = findGridBlocks(text).find(b => at > b.start && at < b.end);
  if (inside) at = inside.end;
  const before = text.slice(0, at);
  const after = text.slice(at);
  const lead = before && !/\r?\n\r?\n$/.test(before) ? (/\r?\n$/.test(before) ? eol : eol + eol) : '';
  const tail = after && !/^\r?\n/.test(after) ? eol : '';
  return before + lead + blockText(grid, eol) + tail + after;
}
