// Chord suggestions for a key: the diatonic chords first, then extras worship teams use all the time.
import { parseChord, noteIndex, preferFlats } from './chords';

export interface Suggestion { chord: string; /** Roman numeral, e.g. "IV" or "V/vii" */ label: string; group: 'diatonic' | 'extra' }

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** [semitones above the tonic, chord suffix, roman label] */
type Spec = [number, string, string];

const MAJOR: Spec[] = [[0, '', 'I'], [2, 'm', 'ii'], [4, 'm', 'iii'], [5, '', 'IV'], [7, '', 'V'], [9, 'm', 'vi']];
const MAJOR_EXTRA: { semis: number; suffix: string; bass?: number; label: string }[] = [
  { semis: 5, suffix: '', bass: 0, label: 'IV/I' },       // F/C in C
  { semis: 7, suffix: '', bass: 11, label: 'V/vii' },     // D/F# in G
  { semis: 10, suffix: '', label: 'bVII' },
  { semis: 7, suffix: 'sus4', label: 'Vsus4' },
  { semis: 5, suffix: 'add9', label: 'IVadd9' },
  { semis: 0, suffix: '', bass: 4, label: 'I/iii' },      // C/E in C
];
const MINOR: Spec[] = [[0, 'm', 'i'], [3, '', 'III'], [5, 'm', 'iv'], [7, 'm', 'v'], [8, '', 'VI'], [10, '', 'VII']];
const MINOR_EXTRA: { semis: number; suffix: string; bass?: number; label: string }[] = [
  { semis: 7, suffix: '', label: 'V' },
  { semis: 7, suffix: 'sus4', label: 'Vsus4' },
  { semis: 8, suffix: 'add9', label: 'VIadd9' },
  { semis: 0, suffix: 'm', bass: 3, label: 'i/III' },
  { semis: 5, suffix: '', label: 'IV' },
];

export function suggestChords(key: string | undefined): Suggestion[] {
  const p = key ? parseChord(key.trim()) : null;
  if (!p) return suggestChords('C');
  const minor = /^m(?!aj)/.test(p.quality);
  const tonic = noteIndex(p.root);
  const names = preferFlats(key) || (p.root.length > 1 && p.root[1] === 'b') ? FLATS : SHARPS;
  const note = (semis: number) => names[(tonic + semis + 120) % 12];
  const out: Suggestion[] = [];
  for (const [s, suf, label] of minor ? MINOR : MAJOR) out.push({ chord: note(s) + suf, label, group: 'diatonic' });
  for (const e of minor ? MINOR_EXTRA : MAJOR_EXTRA) {
    out.push({ chord: note(e.semis) + e.suffix + (e.bass !== undefined ? '/' + note(e.bass) : ''), label: e.label, group: 'extra' });
  }
  return out;
}
