import { songAsSeen } from '../src/app/util';
import { agoText, inviteText, timeLeft } from '../src/shared/room';
import { describe, expect, it } from 'vitest';
import {
  badChordsInText, chordToStored, gridToStored, respellSong, setAltChordAt, songUsesFlats, transposeKey, transposeSong, songInKey, nudgeChord, chordGap, removeChordAt, addChord, setChordAt,
  deleteLine, insertLine, lineText, moveLine, parseChordPro, setLineText, songToChordPro,
  looksLikeChordPro, formatChord,
} from '../src/engine';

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
  it('includes the passcode only when passed', () => {
    expect(inviteText('Sunday', 'https://example.test/#/r/abc', 'k7m2x').split('\n')).toEqual(['Join “Sunday” on ChordRoom:', 'https://example.test/#/r/abc', 'Passcode: k7m2x']);
    expect(inviteText('Sunday', 'https://example.test/#/r/abc')).not.toMatch(/passcode/i);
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

describe('parser, key spelling and import regressions', () => {
  it('transposeKey preserves enharmonic spelling when semitones % 12 === 0', () => {
    expect(transposeKey('Gb', 0)).toBe('Gb');
    expect(transposeKey('F#', 0)).toBe('F#');
    expect(transposeKey('Gb', 12)).toBe('Gb');
  });

  it('songUsesFlats detects actual chord spelling for ♭/♯ toggling', () => {
    expect(songUsesFlats(parseChordPro('{title: T}\n{key: E}\n[E]One [D#m]two [G#m]three'))).toBe(false);
    expect(songUsesFlats(parseChordPro('{title: T}\n{key: E}\n[E]One [Ebm]two [Abm]three'))).toBe(true);
    expect(songUsesFlats(parseChordPro('{title: T}\n{key: C}\n[C]One [G]two [Am]three'))).toBeNull();
  });
  it('floating alt chords round-trip via {x_alt}, transpose, respell, and survive edits', () => {
    const raw = '{title: T}\n{key: G}\n{x_alt: 2=Tail_2:(Em7) 3=2.:F#m7}\n[G]One [C]two [D]three';
    const s = parseChordPro(raw);
    const l = s.lines[0];
    expect(l.type === 'lyric' && l.segments[1].alt).toBe('(Em7)');
    expect(l.type === 'lyric' && l.segments[1].altTag).toBe('Tail 2');
    expect(l.type === 'lyric' && l.segments[2].alt).toBe('F#m7');
    expect(l.type === 'lyric' && l.segments[2].altTag).toBe('2.');
    expect(songToChordPro(s)).toContain('{x_alt: 2=Tail_2:(Em7) 3=2.:F#m7}');
    // transposing moves alt chords too
    const up = transposeSong(s, 2);
    expect(songToChordPro(up)).toContain('{x_alt: 2=Tail_2:(F#m7) 3=2.:G#m7}');
    // respelling flips alt chords too
    const flat = respellSong(up, true);
    expect(songToChordPro(flat)).toContain('{x_alt: 2=Tail_2:(Gbm7) 3=2.:Abm7}');
    // setAltChordAt sets and clears; invalid ignored
    const edited = setAltChordAt(s, 0, 0, 'Bm7', '1.');
    expect(edited.lines[0].type === 'lyric' && edited.lines[0].segments[0].alt).toBe('Bm7');
    expect(setAltChordAt(edited, 0, 0, 'notachord')).toBe(edited);
    const cleared = setAltChordAt(edited, 0, 0, null);
    expect(cleared.lines[0].type === 'lyric' && cleared.lines[0].segments[0].alt).toBeUndefined();
    // nudge & gap preserve alt + tag
    const gapped = chordGap(s, 0, 2, 1);
    const nudged = nudgeChord(gapped, 0, 2, -1).song;
    expect(songToChordPro(nudged)).toContain('3=2.:F#m7');
    // {x_alt} does not leak across blank lines or sections
    const leaked = parseChordPro('{title: T}\n{x_alt: 1=Bm7}\n\n[G]Next');
    expect(leaked.lines[0].type === 'lyric' && leaked.lines[0].segments[0].alt).toBeUndefined();
    // removing chord 0 clears its alt/altTag too
    const removed0 = removeChordAt(edited, 0, 0);
    expect(removed0.lines[0].type === 'lyric' && removed0.lines[0].segments[0].alt).toBeUndefined();
    expect(removed0.lines[0].type === 'lyric' && removed0.lines[0].segments[0].altTag).toBeUndefined();
    // empty-base floating alt chord round-trips via [] + {x_alt}
    const altOnly = addChord(parseChordPro('{title: T}\nAmazing'), 0, 0, '', 4, 4, 'F#m7', '2.');
    expect(altOnly.seg).toBe(0);
    const altPro = songToChordPro(altOnly.song);
    expect(altPro).toContain('{x_alt: 1=2.:F#m7}');
    expect(altPro).toContain('[]Amazing');
    const reparsed = parseChordPro(altPro);
    expect(reparsed.lines[0].type === 'lyric' && reparsed.lines[0].segments[0].chord).toBe('');
    expect(reparsed.lines[0].type === 'lyric' && reparsed.lines[0].segments[0].alt).toBe('F#m7');
    expect(reparsed.lines[0].type === 'lyric' && reparsed.lines[0].segments[0].altTag).toBe('2.');
    // clearing base chord keeps alt-only slot; clearing alt removes the slot
    const clearedBase = setChordAt(s, 0, 2, '');
    expect(clearedBase.lines[0].type === 'lyric' && clearedBase.lines[0].segments[2].chord).toBe('');
    expect(clearedBase.lines[0].type === 'lyric' && clearedBase.lines[0].segments[2].alt).toBe('F#m7');
    const clearedAlt = setAltChordAt(clearedBase, 0, 2, null);
    expect(clearedAlt.lines[0].type === 'lyric' && clearedAlt.lines[0].segments[2]).toBeUndefined();
    // renaming a bar-grid section updates its label
    const gSong = parseChordPro('{title: T}\n{start_of_grid: Intro}\n| G . D . |\n{end_of_grid}');
    const renamed = setLineText(gSong, 0, 'Intro (soft)');
    expect(renamed.lines[0].type === 'grid' && renamed.lines[0].grid.label).toBe('Intro (soft)');
  });
  it('respellSong switches accidentals across all chords even in a natural key', () => {
    const s = parseChordPro('{title: T}\n{key: E}\n[E]One [D#m]two [G#m]three [C#m]four');
    const flat = respellSong(s, true);
    expect(flat.key).toBe('E');
    expect(songToChordPro(flat)).toContain('[E]One [Ebm]two [Abm]three [Dbm]four');
    const back = respellSong(flat, false);
    expect(songToChordPro(back)).toContain('[E]One [D#m]two [G#m]three [C#m]four');
  });
  it('songInKey respells enharmonic keys for lyrics and grids', () => {
    const s = parseChordPro('{title: T}\n{key: F#}\n{start_of_grid: I}\n| F# . C# . |\n{end_of_grid}\n[F#]One [C#]two [D#m]three');
    const gb = songInKey(s, 'Gb');
    expect(gb.key).toBe('Gb');
    const grid = gb.lines[0];
    expect(grid.type === 'grid' && grid.grid.bars[0].slots.map(c => c && formatChord(c))).toEqual(['Gb', null, 'Db', null]);
    const lyric = gb.lines[1];
    expect(lyric.type === 'lyric' && lyric.segments.map(seg => seg.chord)).toEqual(['Gb', 'Db', 'Ebm']);
  });

  it('ignores prototype directive names safely', () => {
    const s = parseChordPro('{title: T}\n{constructor: x}\n{toString: y}\n{sog: Intro}\n| G . . . |\n{end_of_grid}\n[G]Hi');
    expect(s.title).toBe('T');
    expect((s as any).constructor).toBe(Object);
    expect(s.lines.some(l => l.type === 'lyric')).toBe(true);
  });

  it('clears pending {x_beats} on blank lines, comments, sections and grids', () => {
    const cases = [
      '{title: T}\n{x_beats: 2 2}\n\n[G]Hi [D]there',
      '{title: T}\n{x_beats: 2 2}\n{comment: soft}\n[G]Hi [D]there',
      '{title: T}\n{x_beats: 2 2}\n{start_of_verse: V1}\n[G]Hi [D]there',
      '{title: T}\n{x_beats: 2 2}\n{start_of_grid: Intro}\n| G . . . |\n{end_of_grid}\n[G]Hi [D]there',
    ];
    for (const src of cases) {
      const s = parseChordPro(src);
      const l = s.lines.find(x => x.type === 'lyric');
      expect(l?.type === 'lyric' && l.beats).toBeUndefined();
    }
  });

  it('strips newlines from emitted ChordPro directives', () => {
    const s = {
      title: 'Line1\r\nLine2',
      artist: 'A\nB',
      key: 'G\n',
      lines: [
        { type: 'section' as const, label: 'Verse\r\n1' },
        { type: 'comment' as const, text: 'Note\nline' },
        { type: 'grid' as const, grid: { label: 'Intro\r\nA', kind: 'intro' as const, time: '4/4' as const, bars: [{ slots: [null, null, null, null] }] } },
      ],
    };
    const out = songToChordPro(s);
    expect(out).toContain('{title: Line1 Line2}');
    expect(out).toContain('{artist: A B}');
    expect(out).toContain('{key: G}');
    expect(out).toContain('{start_of_verse: Verse 1}');
    expect(out).toContain('{comment: Note line}');
    expect(out).toContain('{start_of_grid: Intro A}');
  });

  it('gridToStored preserves stored spellings and transposes unknown chords', () => {
    const stored = parseChordPro('{title: T}\n{key: G}\n{start_of_grid: Intro}\n| Bb . N.C. . |\n{end_of_grid}\n[G]Hello [C]there');
    const shift = 2; // viewed in A: G -> A, Bb -> C, D -> E
    const edited = {
      label: 'Intro', kind: 'intro' as const, time: '4/4' as const,
      bars: [{ slots: [{ root: 'C', quality: '' }, { root: 'A', quality: '' }, { root: 'N.C.', quality: '' }, { root: 'E', quality: '' }] }],
    };
    const back = gridToStored(edited, shift, stored);
    expect(back.bars[0].slots.map(c => c && formatChord(c))).toEqual(['Bb', 'G', 'N.C.', 'D']);
    expect(gridToStored(edited, 0, stored)).toBe(edited);
  });

  it('keeps mid-song Key lyrics and sets seenMusic when Key falls back to lyric', () => {
    const r1 = importSongText('My Song\n\nG D\nHello\nKey A door opens\nKey Am I\n');
    const texts1 = r1.song.lines.filter(l => l.type === 'lyric').map(l => l.type === 'lyric' ? l.segments.map(s => s.text).join('') : '');
    expect(texts1).toContain('Key A door opens');
    expect(texts1).toContain('Key Am I');
    expect(r1.song.key).toBe('G');

    const r2 = importSongText('Key of glory\nNext line\n');
    expect(r2.song.title).toBe('Untitled');
    const texts2 = r2.song.lines.filter(l => l.type === 'lyric').map(l => l.type === 'lyric' ? l.segments.map(s => s.text).join('') : '');
    expect(texts2).toEqual(['Key of glory', 'Next line']);
  });

  it('lyricsOnly ignores Key and By metadata lines', () => {
    const r = importSongText('Test Song\nKey: G\nBy His grace\nBy John Smith\n', undefined, { lyricsOnly: true });
    expect(r.song.key).toBeUndefined();
    expect(r.song.artist).toBeUndefined();
    const texts = r.song.lines.filter(l => l.type === 'lyric').map(l => l.type === 'lyric' ? l.segments.map(s => s.text).join('') : '');
    expect(texts).toEqual(['Key: G', 'By His grace', 'By John Smith']);
  });

  it('looksLikeChordPro recognizes expanded directives and space-separated environments', () => {
    for (const s of [
      '{sog}', '{sob}', '{sot}', '{artist: Me}', '{tempo: 120}', '{time: 3/4}', '{capo: 2}',
      '{subtitle: Sub}', '{st: Sub}', '{x_beats: 2 2}', '{x_order: V C}', '{x_note: soft}',
      '{start_of_verse V1}',
    ]) {
      expect(looksLikeChordPro(s)).toBe(true);
    }
  });

  it('ChordPro import ignores # comment lines when matching headings or chord pairs', () => {
    const r = importSongText('{title: T}\n# Chorus\n# G D\nHello\n');
    expect(r.song.lines.some(l => l.type === 'section')).toBe(false);
    expect(r.song.lines.flatMap(l => l.type === 'lyric' ? l.segments.filter(s => s.chord) : [])).toHaveLength(0);
  });
});
