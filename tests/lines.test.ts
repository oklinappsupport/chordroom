import { songAsSeen } from '../src/app/util';
import { agoText, inviteText, timeLeft } from '../src/shared/room';
import { describe, expect, it } from 'vitest';
import { badChordsInText, chordToStored, transposeSong, deleteLine, insertLine, lineText, moveLine, parseChordPro, setLineText, songToChordPro } from '../src/engine';

const song = () => parseChordPro('{title: T}\n{key: G}\n\n[G]One [D]two\nThree\n\n{comment: hi}\n');

describe('line editing', () => {
  it('moves lines and ignores moves off the ends', () => {
    const s = song();
    const m = moveLine(s, 1, -1);
    expect(m.lines[0]).toEqual(s.lines[1]);
    expect(m.lines[1]).toEqual(s.lines[0]);
    expect(moveLine(s, 0, -1)).toBe(s);
    expect(moveLine(s, s.lines.length - 1, 1)).toBe(s);
  });
  it('deletes and inserts', () => {
    const s = song();
    expect(deleteLine(s, 0).lines).toHaveLength(s.lines.length - 1);
    const i = insertLine(s, 1, { type: 'empty' });
    expect(i.lines[1]).toEqual({ type: 'empty' });
    expect(deleteLine(s, 99)).toBe(s);
  });
  it('round-trips lyric text with inline chords', () => {
    const s = song();
    const t = lineText(s.lines[0])!;
    expect(t).toBe('[G]One [D]two');
    const n = setLineText(s, 0, '[G]One [Em]two [D]more');
    expect(songToChordPro(n)).toContain('[G]One [Em]two [D]more');
  });
  it('edits section and comment text, leaves blank lines alone', () => {
    const s = song();
    const ci = s.lines.findIndex(l => l.type === 'comment');
    expect(setLineText(s, ci, 'bye').lines[ci]).toEqual({ type: 'comment', text: 'bye' });
    const ei = s.lines.findIndex(l => l.type === 'empty');
    expect(setLineText(s, ei, 'x')).toBe(s);
    expect(lineText(s.lines[ei])).toBeNull();
  });
  it('flags chords that are not chords', () => {
    expect(badChordsInText('[G]ok [Xyz]no [(Am)]paren')).toEqual(['Xyz']);
  });
});

import { importSongText } from '../src/engine';
describe('lyrics-only import', () => {
  it('never reads words as chords, keeps sections', () => {
    const text = 'Test Song\n\nVerse 1\nG D Em C\nA\nAm I wrong\n';
    const r = importSongText(text, undefined, { lyricsOnly: true });
    const chords = r.song.lines.flatMap(l => (l.type === 'lyric' ? l.segments.filter(s => s.chord) : []));
    expect(chords).toHaveLength(0);
    expect(r.song.lines.some(l => l.type === 'section')).toBe(true);
    expect(r.song.lines.filter(l => l.type === 'lyric').map(l => (l.type === 'lyric' ? l.segments.map(s => s.text).join('') : ''))).toContain('G D Em C');
  });
});

import { parseChordPro as _p, songToChordPro as _s } from '../src/engine';
import { it as _it, expect as _e } from 'vitest';
_it('keeps song order and note through ChordPro', () => {
  const song = _p('{title: T}\n{x_order: V1 C V2 C}\n{x_note: Slow start}\n[G]Hello');
  _e(song.order).toBe('V1 C V2 C');
  _e(song.note).toBe('Slow start');
  const again = _p(_s(song));
  _e(again.order).toBe('V1 C V2 C');
  _e(again.note).toBe('Slow start');
});

describe('editing in a transposed view', () => {
  const stored = parseChordPro(['{title: T}', '{key: G}', '[G]Hello [C]there [Bb]again'].join('\n'));
  const shift = 2; // viewed in A

  it('turns a typed chord back into the song key', () => {
    expect(chordToStored('A', shift, stored)).toBe('G');
    expect(chordToStored('F#m7', shift, stored)).toBe('Em7');
    expect(chordToStored('E/G#', shift, stored)).toBe('D/F#');
  });
  it('keeps the spelling of a chord the song already has', () => {
    const view = transposeSong(stored, shift);
    const l = view.lines[0];
    const shownBb = l.type === 'lyric' ? l.segments[2].chord! : '';
    expect(chordToStored(shownBb, shift, stored)).toBe('Bb');
  });
  it('changes nothing when the view is the song key', () => {
    expect(chordToStored('Em', 0, stored)).toBe('Em');
  });
});

describe('session countdown and invite', () => {
  it('shows days, then hours, then minutes', () => {
    expect(timeLeft(14 * 86_400_000 - 60_000)).toBe('13d 23h');
    expect(timeLeft(5 * 3600_000 + 20 * 60_000)).toBe('5h 20m');
    expect(timeLeft(35 * 60_000)).toBe('35 min');
    expect(timeLeft(-5)).toBe('0 min');
  });
  it('includes the passcode only in an editor invite', () => {
    expect(inviteText('Sunday', 'https://example.test/#/r/abc', 'k7m2x').split('\n')).toEqual(['Join “Sunday” on ChordRoom:', 'https://example.test/#/r/abc', 'Editor passcode: k7m2x']);
    expect(inviteText('Sunday', 'https://example.test/#/r/abc')).not.toContain('passcode');
  });
});

describe('how long ago', () => {
  it('uses minutes, hours, then days', () => {
    expect(agoText(20_000)).toBe('just now');
    expect(agoText(40 * 60_000)).toBe('40 min ago');
    expect(agoText(5 * 3600_000)).toBe('5 h ago');
    expect(agoText(86_400_000)).toBe('1 day ago');
    expect(agoText(3 * 86_400_000 + 5000)).toBe('3 days ago');
  });
});

describe('downloads are saved in the key you see', () => {
  const item = { id: 'a', title: 'T', chordpro: ['{title: T}', '{key: G}', '[G]Hello [D]there'].join('\n'), originalKey: 'G', officialKey: 'G' } as any;
  it('moves the chords and the key by your own shift', () => {
    const s = songAsSeen(item, 2);
    expect(s.key).toBe('A');
    expect(songToChordPro(s)).toContain('[A]Hello [E]there');
    expect(songAsSeen(item).key).toBe('G');
  });
  it('follows the room key an editor set for everyone', () => {
    expect(songAsSeen({ ...item, officialKey: 'A' }).key).toBe('A');
  });
});
