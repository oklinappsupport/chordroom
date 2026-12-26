// Playback model: turn a song into a plain list of timed chords, and chords into notes.
// The player only needs `Timeline`, so a future bar-chart editor can produce the same thing.
import { noteIndex, parseChord } from './chords';
import { formatChord, slotsPerBar, type GridSection } from './grid';
import type { Song } from './song';

export interface PlayEvent {
  chord: string;
  /** Start, in beats from the first bar. */
  start: number;
  beats: number;
  /** Where to highlight it on the sheet. */
  line: number;
  seg: number;
  /** For bar-grid sections: which bar and beat slot to highlight (seg is -1). */
  bar?: number;
  slot?: number;
}
export interface Timeline { events: PlayEvent[]; totalBeats: number }

/** "4/4" → 4 beats per bar; compound meters (6/8, 9/8, 12/8) count dotted beats (2, 3, 4). */
export function beatsPerBar(time: string | undefined): number {
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(time ?? '');
  if (!m) return 4;
  const n = Number(m[1]), d = Number(m[2]);
  if (!n || !d) return 4;
  return d === 8 && n % 3 === 0 && n >= 6 ? n / 3 : Math.min(n, 16);
}

export function parseTempo(tempo: string | undefined, fallback = 72): number {
  const n = parseInt(tempo ?? '', 10);
  return Number.isFinite(n) ? Math.max(40, Math.min(220, n)) : fallback;
}

/** The order bars are played in: repeats (`repeatStart`/`repeatEnd` = total plays) and 1st/2nd endings. */
export function gridPlayOrder(g: GridSection, limit = 2000): number[] {
  const order: number[] = [];
  let i = 0, pass = 1, startIdx = 0;
  while (i < g.bars.length && order.length < limit) {
    const b = g.bars[i];
    if (b.repeatStart) startIdx = i;
    if (b.ending === 1) {
      let endIdx = i;
      while (endIdx < g.bars.length && !g.bars[endIdx].repeatEnd && g.bars[endIdx].ending !== 2) endIdx++;
      const endBar = g.bars[endIdx]?.repeatEnd ? g.bars[endIdx] : undefined;
      const total = endBar?.repeatEnd ?? 2;
      if (pass >= total) { i = endBar && endBar.ending !== 2 ? endIdx + 1 : i + 1; continue; } // 1st ending: skip on the final pass
    }
    order.push(i);
    if (b.repeatEnd && pass < b.repeatEnd) { pass++; i = startIdx; continue; }
    if (b.repeatEnd || b.ending === 2) { pass = 1; startIdx = i + 1; }
    i++;
  }
  return order;
}

/**
 * Lines with bar marks ("| A // | Asus A |") are read bar by bar: the chords in a bar share it equally,
 * and an empty bar holding only "/" repeats the last chord. Every other chord lasts `chordBeats`.
 */
export function buildTimeline(song: Song, bpb: number, chordBeats: number): Timeline {
  const events: PlayEvent[] = [];
  let at = 0;
  const push = (chord: string, beats: number, line: number, seg: number) => {
    events.push({ chord, start: at, beats, line, seg });
    at += beats;
  };

  song.lines.forEach((line, li) => {
    if (line.type === 'grid') {
      // One slot = a beat (a third of a beat in 6/8). An empty slot holds the chord before it, so the sound just lasts longer.
      const g = line.grid;
      const slotBeats = beatsPerBar(g.time) / slotsPerBar(g.time);
      let last: PlayEvent | null = null;
      for (const bi of gridPlayOrder(g)) {
        g.bars[bi].slots.forEach((c, si) => {
          if (c) {
            last = { chord: formatChord(c), start: at, beats: slotBeats, line: li, seg: -1, bar: bi, slot: si };
            events.push(last);
          } else if (last && Math.abs(last.start + last.beats - at) < 1e-6) last.beats += slotBeats;
          at += slotBeats;
        });
      }
      return;
    }
    if (line.type !== 'lyric' || !line.segments.some(s => s.chord && parseChord(s.chord))) return;
    // Explicit chord lengths (set in the editor) win over bar lines and the default chord length.
    if (line.beats?.length) {
      let k = 0;
      line.segments.forEach((s, si) => {
        if (!s.chord) return;
        const beats = line.beats![k++] ?? chordBeats;
        if (parseChord(s.chord)) push(s.chord, beats, li, si);
      });
      return;
    }
    const barred = line.segments.some(s => s.text.includes('|'));
    if (!barred) {
      line.segments.forEach((s, si) => { if (s.chord && parseChord(s.chord)) push(s.chord, chordBeats, li, si); });
      return;
    }
    let cur: { chord: string; seg: number }[] = [];
    let slash = false;
    let last: { chord: string; seg: number } | null = null;
    const closeBar = () => {
      if (cur.length) {
        const each = bpb / cur.length;
        cur.forEach(c => push(c.chord, each, li, c.seg));
        last = cur[cur.length - 1];
      } else if (slash && last) push(last.chord, bpb, li, last.seg);
      cur = [];
      slash = false;
    };
    line.segments.forEach((s, si) => {
      if (s.chord && parseChord(s.chord)) cur.push({ chord: s.chord, seg: si });
      const parts = s.text.split('|');
      parts.forEach((part, k) => {
        if (k > 0) closeBar(); // each "|" ends the bar that was open
        if (!cur.length && /[/%]/.test(part)) slash = true;
      });
    });
    closeBar(); // a last bar with no closing "|"
  });
  return { events, totalBeats: at };
}

export interface ChordNotes { bass: number; notes: number[] }

/** MIDI notes for a chord: a bass note (octave 2) and the chord tones in one close voicing. */
export function chordNotes(chord: string): ChordNotes | null {
  const p = parseChord(chord);
  if (!p) return null;
  const pc = noteIndex(p.root);
  const q = p.quality;
  const sus4 = /sus(?!2)/.test(q), sus2 = /sus2/.test(q);
  const dim = /dim|°/.test(q), halfDim = /ø|m7b5/.test(q), aug = /aug|\+/.test(q);
  const alt = /alt/.test(q);
  const sixNine = /6\/?9/.test(q);
  const minor = /^(?:m|min|-)(?!aj)/.test(q) || dim || halfDim;
  const iv = [0];
  iv.push(sus4 ? 5 : sus2 ? 2 : minor ? 3 : 4);
  iv.push(dim || halfDim || /b5/.test(q) ? 6 : aug || /#5/.test(q) || alt ? 8 : 7);
  if (/maj(?:7|9|11|13)|M(?:7|9|11|13)/.test(q)) iv.push(11);
  else if (dim && /7/.test(q)) iv.push(9);
  else if (sixNine) iv.push(9);
  else if (halfDim || /(?:7|9|11|13)/.test(q.replace(/add\d+|#11|b13/g, ''))) iv.push(10);
  else if (/6/.test(q)) iv.push(9);
  if (/add9|(?<![#b\d])9|6\/?9|^2|(?<=[A-Za-z#b])2$|add2/.test(q) && !sus2) iv.push(14);
  if (/add11|(?<!#)11/.test(q)) iv.push(17);
  if (/#11/.test(q)) iv.push(18);
  if (/(?<!b)13/.test(q)) iv.push(21);
  if (/b13/.test(q)) iv.push(20);
  if (/#9/.test(q)) iv.push(15);
  if (/b9/.test(q) || alt) iv.push(13);
  const base = 55 + ((pc - 7 + 12) % 12); // root lands between G3 and F#4
  const bassPc = p.bass ? noteIndex(p.bass) : pc;
  return { bass: 36 + bassPc, notes: [...new Set(iv)].sort((a, b) => a - b).map(i => base + i) };
}

/** The rest of the song from line `line` on: its first chord (or the next one after it) becomes beat 0. */
export function timelineFrom(t: Timeline, line: number): Timeline {
  const first = t.events.findIndex(e => e.line >= line);
  if (first < 0) return { events: [], totalBeats: 0 };
  const skip = t.events[first].start;
  return { events: t.events.slice(first).map(e => ({ ...e, start: e.start - skip })), totalBeats: t.totalBeats - skip };
}
