// Song model, ChordPro parsing/serialisation and song-level transposition.
import { parseChord, preferFlats, transposeChord, transposeKey, keyDistance } from './chords';
import { asTimeSig, gridFromBlock, gridToChordPro, parseGridMeta, transposeGrid, type GridSection } from './grid';

/** `under`: the other language's words for the same chord, only in the two-language reading view (never saved). */
export interface Segment { chord: string | null; text: string; under?: string; /** reading view: the chord sits this far (these letters) into `text` */ shift?: string }

export type Line =
  /** `beats`: how long each chord on the line lasts, in order (stored as the custom `{x_beats: …}` directive). */
  | { type: 'lyric'; segments: Segment[]; beats?: number[] }
  | { type: 'grid'; grid: GridSection }
  | { type: 'section'; label: string }
  | { type: 'comment'; text: string }
  | { type: 'empty' };

export interface Song {
  title: string;
  artist?: string;
  key?: string;
  tempo?: string;
  time?: string;
  capo?: string;
  /** Play order for the band, e.g. "Intro · V1 · C · V2 · C · Bridge · C" (custom `{x_order: …}` directive). */
  order?: string;
  /** The leader's note for this song (custom `{x_note: …}` directive). */
  note?: string;
  lines: Line[];
}

const META_KEYS: Record<string, keyof Omit<Song, 'lines'>> = {
  title: 'title', t: 'title',
  artist: 'artist', subtitle: 'artist', st: 'artist', a: 'artist',
  key: 'key', tempo: 'tempo', bpm: 'tempo', time: 'time', capo: 'capo', x_order: 'order', x_note: 'note',
};

export const SECTION_WORDS = [
  'intro', 'verse', 'pre-chorus', 'pre chorus', 'prechorus', 'chorus', 'bridge', 'tag', 'outro', 'ending',
  'interlude', 'instrumental', 'refrain', 'turnaround', 'vamp', 'coda', 'hook', 'breakdown', 'solo',
  '主歌', '副歌', '桥段', '橋段', '前奏', '间奏', '間奏', '尾奏', '结尾', '結尾', '导歌', '導歌',
];
/** A section name with an optional number, as a regex source: "Verse 2", "Pre-chorus", "副歌". */
export const SECTION_NAME = `(?:${SECTION_WORDS.map(w => w.replace(/[-\s]/g, '[-\\s]?')).join('|')})(?:\\s*\\d+[a-z]?)?`;

/** "[Chorus]", "【副歌】", "[Intro] [G] [D]": a heading written in brackets, which is never a chord. */
export const BRACKET_HEADING_RE = new RegExp(`^\\s*[\\[【]\\s*(${SECTION_NAME})\\s*(?:x\\s*\\d+|\\d+\\s*x)?\\s*[:：]?\\s*[\\]】]\\s*[:：]?\\s*(.*)$`, 'i');

export const headingLabel = (name: string) => { const l = name.replace(/\s+/g, ' ').trim(); return l.charAt(0).toUpperCase() + l.slice(1); };

/** Parse a line of inline ChordPro ("[G]Amazing [D]grace") into segments. */
export function parseInline(src: string): Segment[] {
  const segs: Segment[] = [];
  const re = /\[([^\]]*)\]/g;
  let last = 0;
  let pending: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const text = src.slice(last, m.index);
    if (text || pending !== null) segs.push({ chord: pending, text });
    pending = m[1].trim();
    last = m.index + m[0].length;
  }
  const tail = src.slice(last);
  if (tail || pending !== null) segs.push({ chord: pending, text: tail });
  return segs;
}

function sectionLabel(env: string, arg: string): string {
  if (arg) return arg;
  return env.charAt(0).toUpperCase() + env.slice(1);
}

const SHORT_ENVS: Record<string, string> = { soc: 'chorus', sov: 'verse', sob: 'bridge', sot: 'tab', sog: 'grid' };

export function parseChordPro(content: string): Song {
  const song: Song = { title: '', lines: [] };
  let pendingBeats: number[] | null = null;
  let grid: { label: string; meta: ReturnType<typeof parseGridMeta>; body: string[]; terminated: boolean } | null = null;
  const endGrid = () => {
    if (!grid) return;
    song.lines.push({ type: 'grid', grid: gridFromBlock(grid.label, grid.meta, grid.body, asTimeSig(song.time)) });
    grid = null;
  };
  const all = content.replace(/\r\n?/g, '\n').split('\n');
  /** Is there an {end_of_grid} before the next section starts? If not, the grid ends at a blank line or the next directive. */
  const hasEnd = (from: number) => {
    for (let j = from; j < all.length; j++) {
      if (/^\s*\{\s*(end_of_grid|eog)\s*\}/i.test(all[j])) return true;
      if (/^\s*\{\s*(start_of_\w+|so[a-z]|title|t)\b/i.test(all[j])) return false;
    }
    return false;
  };
  for (let li = 0; li < all.length; li++) {
    const line = all[li].trimEnd();
    const dir = /^\s*\{\s*([a-zA-Z_]+)(?:\s*[:\s]\s*(.*?))?\s*\}\s*$/.exec(line);
    if (grid) {
      if (dir && /^(end_of_grid|eog)$/i.test(dir[1])) { endGrid(); continue; }
      if (dir && dir[1].toLowerCase() === 'x_grid') { grid.meta = parseGridMeta(dir[2] ?? ''); continue; }
      if (!grid.terminated && (dir || !line.trim())) endGrid(); // unterminated block: stop here, then read this line normally
      else { if (line.trim() && !dir) grid.body.push(line); continue; }
    }
    if (dir) {
      const name = dir[1].toLowerCase();
      const arg = (dir[2] ?? '').trim();
      if (name === 'start_of_grid' || name === 'sog') {
        grid = { label: arg.includes('=') ? '' : arg, meta: {}, body: [], terminated: hasEnd(li + 1) };
        continue;
      }
      if (name === 'x_beats') {
        pendingBeats = arg.split(/[\s,]+/).map(Number).filter(n => Number.isFinite(n) && n > 0);
        continue;
      }
      if (META_KEYS[name]) { (song as any)[META_KEYS[name]] = arg; continue; }
      if (name === 'comment' || name === 'c' || name === 'comment_italic' || name === 'ci' || name === 'highlight') {
        song.lines.push({ type: 'comment', text: arg }); continue;
      }
      const env = SHORT_ENVS[name] ?? (/^start_of_(.+)$/.exec(name)?.[1]);
      if (env) { song.lines.push({ type: 'section', label: sectionLabel(env, arg) }); continue; }
      if (name === 'chorus') { song.lines.push({ type: 'section', label: arg || 'Chorus' }); continue; }
      continue; // end_of_*, eoc, unknown directives: ignored
    }
    if (line.trim() === '') { song.lines.push({ type: 'empty' }); continue; }
    if (/^\s*#/.test(line)) continue; // ChordPro comment line
    let rest = line;
    const head = BRACKET_HEADING_RE.exec(line);
    if (head) {
      song.lines.push({ type: 'section', label: headingLabel(head[1]) });
      rest = head[2];
      if (pendingBeats) pendingBeats = pendingBeats.slice(1); // the heading was counted as a chord before
      if (!rest.trim()) { pendingBeats = null; continue; }
    }
    const segments = parseInline(rest);
    song.lines.push(pendingBeats?.length ? { type: 'lyric', segments, beats: pendingBeats } : { type: 'lyric', segments });
    pendingBeats = null;
  }
  endGrid();
  trimEmpty(song.lines);
  return song;
}

export function trimEmpty(lines: Line[]) {
  while (lines.length && lines[0].type === 'empty') lines.shift();
  while (lines.length && lines[lines.length - 1].type === 'empty') lines.pop();
}

function envFor(label: string): string {
  const l = label.toLowerCase();
  if (/chorus|refrain|副歌/.test(l) && !/pre/.test(l)) return 'chorus';
  if (/bridge|桥段|橋段/.test(l)) return 'bridge';
  return 'verse';
}

/** Serialise to standard ChordPro. Sections become start_of_X / end_of_X environments. */
export function songToChordPro(song: Song): string {
  const out: string[] = [];
  out.push(`{title: ${song.title || 'Untitled'}}`);
  if (song.artist) out.push(`{artist: ${song.artist}}`);
  if (song.key) out.push(`{key: ${song.key}}`);
  if (song.tempo) out.push(`{tempo: ${song.tempo}}`);
  if (song.time) out.push(`{time: ${song.time}}`);
  if (song.capo) out.push(`{capo: ${song.capo}}`);
  if (song.order?.trim()) out.push(`{x_order: ${song.order.replace(/[\r\n]+/g, ' ').trim()}}`);
  if (song.note?.trim()) out.push(`{x_note: ${song.note.replace(/[\r\n]+/g, ' / ').trim()}}`);
  out.push('');
  let open: string | null = null;
  const close = () => {
    if (!open) return;
    // move trailing blank lines outside the environment
    let blanks = 0;
    while (out.length && out[out.length - 1] === '') { out.pop(); blanks++; }
    out.push(`{end_of_${open}}`);
    for (let i = 0; i < blanks; i++) out.push('');
    open = null;
  };
  for (const line of song.lines) {
    switch (line.type) {
      case 'section':
        close();
        open = envFor(line.label);
        out.push(`{start_of_${open}: ${line.label}}`);
        break;
      case 'grid': close(); out.push(...gridToChordPro(line.grid)); break;
      case 'comment': out.push(`{comment: ${line.text}}`); break;
      case 'empty': out.push(''); break;
      case 'lyric':
        if (line.beats?.length && line.segments.some(s => s.chord)) out.push(`{x_beats: ${line.beats.join(' ')}}`);
        out.push(line.segments.map(s => (s.chord !== null ? `[${s.chord}]` : '') + s.text).join(''));
        break;
    }
  }
  close();
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n') + '\n';
}

export function transposeSong(song: Song, semitones: number, targetKey?: string): Song {
  const n = ((semitones % 12) + 12) % 12;
  if (n === 0) return song;
  const newKey = song.key ? transposeKey(song.key, n) : targetKey;
  const flats = preferFlats(targetKey ?? newKey);
  return {
    ...song,
    key: newKey,
    lines: song.lines.map(l => l.type === 'grid' ? { ...l, grid: transposeGrid(l.grid, n, flats) } : l.type !== 'lyric' ? l : {
      ...l, // keeps the chord lengths (beats)
      type: 'lyric',
      segments: l.segments.map(s => ({ ...s, chord: s.chord && parseChord(s.chord) ? transposeChord(s.chord, n, flats) : s.chord })),
    }),
  };
}

/** Transpose a song so it is in `toKey` (requires song.key). */
export function songInKey(song: Song, toKey: string | undefined): Song {
  if (!toKey || !song.key || toKey === song.key) return song;
  const out = transposeSong(song, keyDistance(song.key, toKey), toKey);
  return { ...out, key: toKey };
}

export function setlistToChordPro(songs: Song[]): string {
  // ChordPro has {new_song} to separate songs in one file.
  return songs.map(songToChordPro).join('\n{new_song}\n\n');
}

/**
 * Editing in a transposed view: turn a chord typed in that view back into the stored song's key.
 * `shift` = semitones from the stored song to the view. A chord the song already has keeps its own
 * spelling (Bb stays Bb, never A#).
 */
export function chordToStored(chord: string, shift: number, stored: Song): string {
  if (shift % 12 === 0) return chord;
  const viewFlats = preferFlats(stored.key ? transposeKey(stored.key, ((shift % 12) + 12) % 12) : undefined);
  for (const line of stored.lines) {
    const have = line.type === 'lyric' ? line.segments.map(s => s.chord)
      : line.type === 'grid' ? line.grid.bars.flatMap(b => b.slots.map(c => (c ? c.root + c.quality + (c.bass ? '/' + c.bass : '') : null))) : [];
    const same = have.find(c => !!c && !!parseChord(c) && transposeChord(c, shift, viewFlats) === chord);
    if (same) return same;
  }
  return transposeChord(chord, -shift, preferFlats(stored.key));
}

/** The same for every chord of a bar section edited in the transposed view. */
export function gridToStored(g: GridSection, shift: number, stored: Song): GridSection {
  if (shift % 12 === 0) return g;
  return {
    ...g,
    bars: g.bars.map(b => ({
      ...b,
      slots: b.slots.map(c => {
        if (!c || c.root === 'N.C.') return c;
        const p = parseChord(chordToStored(c.root + c.quality + (c.bass ? '/' + c.bass : ''), shift, stored));
        return p ? { root: p.root, quality: p.quality, ...(p.bass ? { bass: p.bass } : {}) } : c;
      }),
    })),
  };
}
