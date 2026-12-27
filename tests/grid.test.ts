import { describe, expect, it } from 'vitest';
import {
  parseGridText, gridRows, gridToChordPro, gridWidth, formatChord, parseChordPro, songToChordPro, transposeSong,
  setSlot, insertBar, deleteBar, repeatPreviousBar, setTime, newGrid, parseGridChord, parseGridMeta,
  type GridSection,
} from '../src/engine';

const sec = (bars: string, time: '4/4' | '3/4' | '6/8' = '4/4'): GridSection =>
  ({ label: 'Intro', kind: 'intro', time, bars: parseGridText(bars, time).bars });

describe('grid text', () => {
  it('parses fast entry with dots, slash chords and bars', () => {
    const { bars } = parseGridText('G . D/F# . | Em . C . |', '4/4');
    expect(bars).toHaveLength(2);
    expect(bars[0].slots.map(s => s && formatChord(s))).toEqual(['G', null, 'D/F#', null]);
    expect(bars[1].slots.map(s => s && formatChord(s))).toEqual(['Em', null, 'C', null]);
  });
  it('pads short bars with holds and drops extras with a warning', () => {
    const a = parseGridText('G | Am', '3/4');
    expect(a.bars[0].slots).toHaveLength(3);
    expect(a.bars[0].slots[1]).toBeNull();
    const b = parseGridText('G . . . . .', '4/4');
    expect(b.bars[0].slots).toHaveLength(4);
    expect(b.warnings.length).toBe(1);
  });
  it('treats a trailing x2 as a repeat of the whole text', () => {
    const { bars } = parseGridText('G . D/F# . | Em . C . | x2', '4/4');
    expect(bars).toHaveLength(2);
    expect(bars[0].repeatStart).toBe(true);
    expect(bars[1].repeatEnd).toBe(2);
  });
  it('% repeats the previous bar', () => {
    const { bars } = parseGridText('| G . D . | % |', '4/4');
    expect(bars[1].slots.map(s => s && formatChord(s))).toEqual(['G', null, 'D', null]);
  });
  it('reads N.C. and flags unknown words without reading them as chords', () => {
    const r = parseGridText('N.C. . . . | hello . . .', '4/4');
    expect(r.bars[0].slots[0]?.root).toBe('N.C.');
    expect(r.warnings.some(w => w.includes('hello'))).toBe(true);
  });
  it('parses repeats, endings and labels', () => {
    const { bars } = parseGridText('|: <A> G . . . | 1. D . . . :|x3 | 2. C . . . |', '4/4');
    expect(bars[0].repeatStart).toBe(true);
    expect(bars[0].label).toBe('A');
    expect(bars[1].ending).toBe(1);
    expect(bars[1].repeatEnd).toBe(3);
    expect(bars[2].ending).toBe(2);
  });
});

describe('grid ChordPro round trip', () => {
  it('rows survive text → bars → text → bars', () => {
    for (const [t, time] of [
      ['|: G . D/F# . | Em . C . :|', '4/4'],
      ['| G . . | D/F# . . | Em . . | C . . |', '3/4'],
      ['|: <A> G . . . . . | 1. D . . . . . :|x3 | 2. N.C. . . . . . |', '6/8'],
    ] as const) {
      const a = parseGridText(t, time).bars;
      const b = parseGridText(gridRows(a).join('\n'), time).bars;
      expect(b).toEqual(a);
    }
  });
  it('sections survive the song round trip, next to lyrics', () => {
    const src = [
      '{title: Test}', '{key: G}', '{time: 4/4}', '',
      '{start_of_grid: Intro}', '{x_grid: intro 4/4}', '|: G . D/F# . | Em . C . :|x2', '{end_of_grid}', '',
      '{start_of_verse: Verse 1}', '[G]Amazing [D]grace', '{end_of_verse}',
    ].join('\n');
    const song = parseChordPro(src);
    const g = song.lines.find(l => l.type === 'grid');
    expect(g && g.type === 'grid' && g.grid.bars).toHaveLength(2);
    expect(song.lines.some(l => l.type === 'section' && l.label === 'Verse 1')).toBe(true);
    const again = parseChordPro(songToChordPro(song));
    expect(again.lines).toEqual(song.lines);
  });
  it('time signature comes from the block, else the song', () => {
    const song = parseChordPro('{title: T}\n{time: 3/4}\n{start_of_grid: Intro}\n| G . . |\n{end_of_grid}');
    const l = song.lines[0];
    expect(l.type === 'grid' && l.grid.time).toBe('3/4');
  });
  it('transposes with the song, keeping holds and N.C.', () => {
    const song = parseChordPro('{title: T}\n{key: G}\n{start_of_grid: Intro}\n| G . D/F# . | Em . N.C. . |\n{end_of_grid}');
    const up = transposeSong(song, 2);
    const l = up.lines[0];
    expect(l.type === 'grid' && l.grid.bars[0].slots.map(s => s && formatChord(s))).toEqual(['A', null, 'E/G#', null]);
    expect(l.type === 'grid' && l.grid.bars[1].slots.map(s => s && formatChord(s))).toEqual(['F#m', null, 'N.C.', null]);
    expect(up.key).toBe('A');
  });
  it('does not turn grid rows into lyric lines', () => {
    const song = parseChordPro('{title: T}\n{start_of_grid}\n| G . . . |\n{end_of_grid}');
    expect(song.lines.every(l => l.type === 'grid')).toBe(true);
  });
});

describe('grid editing helpers', () => {
  const g = sec('G . D . | Em . C .');
  it('sets a slot without mutating', () => {
    const n = setSlot(g, 0, 1, parseGridChord('Am'));
    expect(formatChord(n.bars[0].slots[1]!)).toBe('Am');
    expect(g.bars[0].slots[1]).toBeNull();
  });
  it('inserts and deletes bars, keeping at least one', () => {
    expect(insertBar(g, 0).bars).toHaveLength(3);
    expect(insertBar(g, -1).bars[0].slots.every(s => s === null)).toBe(true);
    expect(deleteBar(g, 0).bars).toHaveLength(1);
    expect(deleteBar(deleteBar(g, 0), 0).bars).toHaveLength(1);
  });
  it('repeats the previous bar', () => {
    const n = repeatPreviousBar(insertBar(g, 1), 2);
    expect(n.bars[2].slots).toEqual(n.bars[1].slots);
  });
  it('changes time signature by padding and trimming', () => {
    const n = setTime(g, '3/4');
    expect(n.bars[0].slots).toHaveLength(3);
    expect(setTime(g, '6/8').bars[0].slots).toHaveLength(6);
    expect(newGrid('intro', '3/4', 2).bars[1].slots).toHaveLength(3);
  });
});

import { tapNote, tapAccidental, tapQuality, tapSlash, tapBackspace, tapParen, draftIsValid } from '../src/engine';

describe('keypad taps', () => {
  it('note on empty sets the root, on a chord replaces the root, after / sets the bass', () => {
    expect(tapNote('', 'G')).toBe('G');
    expect(tapNote('Am7', 'D')).toBe('Dm7');
    expect(tapNote('F#m7/C#', 'E')).toBe('Em7/C#');
    expect(tapNote('D/', 'F')).toBe('D/F');
    expect(tapNote('N.C.', 'C')).toBe('C');
  });
  it('accidentals apply to the root, or to the bass when there is one, and toggle', () => {
    expect(tapAccidental('F', '#')).toBe('F#');
    expect(tapAccidental('F#', '#')).toBe('F');
    expect(tapAccidental('Bm7', 'b')).toBe('Bbm7');
    expect(tapAccidental('D/F', '#')).toBe('D/F#');
    expect(tapAccidental('', '#')).toBe('');
    expect(tapAccidental('D/', '#')).toBe('D/');
  });
  it('qualities append before the bass; m toggles; repeating removes', () => {
    expect(tapQuality('G', 'm')).toBe('Gm');
    expect(tapQuality('Gm', 'm')).toBe('G');
    expect(tapQuality('G', 'maj7')).toBe('Gmaj7');
    expect(tapQuality('Gmaj7', 'maj7')).toBe('G');
    expect(tapQuality('G', 'sus4')).toBe('Gsus4');
    expect(tapQuality('', '7')).toBe('');
    // words and digits combine
    expect(tapQuality(tapQuality('G', 'maj'), '7')).toBe('Gmaj7');
    expect(tapQuality(tapQuality('D', 'sus'), '4')).toBe('Dsus4');
    expect(tapQuality(tapQuality('C', 'add'), '9')).toBe('Cadd9');
    expect(tapQuality(tapQuality('G', '1'), '1')).toBe('G11');
    expect(tapQuality(tapQuality(tapQuality('A', 'm'), '1'), '3')).toBe('Am13');
    expect(tapQuality('D/F#', '7')).toBe('D/F#');
  });
  it('slash and backspace', () => {
    expect(tapSlash('D')).toBe('D/');
    expect(tapSlash('D/F')).toBe('D/F');
    expect(tapSlash('')).toBe('');
    expect(tapBackspace('Dm7')).toBe('Dm');
  });
  it('parentheses toggle optional chords and keep keypad edits working inside', () => {
    expect(tapParen('G')).toBe('(G)');
    expect(tapParen('(G)')).toBe('G');
    expect(tapParen('Am7/G')).toBe('(Am7/G)');
    expect(tapParen('')).toBe('');
    expect(tapParen('N.C.')).toBe('N.C.');
    expect(tapNote('(G)', 'A')).toBe('(A)');
    expect(tapQuality('(A)', 'm')).toBe('(Am)');
    expect(tapAccidental('(Am)', 'b')).toBe('(Abm)');
    expect(tapSlash('(Am)')).toBe('(Am/)');
    expect(tapNote('(Am/)', 'G')).toBe('(Am/G)');
    expect(tapBackspace('(Am)')).toBe('(A)');
    expect(tapBackspace('(A)')).toBe('');
  });
  it('validity: empty and N.C. are fine, half-typed chords are not', () => {
    expect(draftIsValid('')).toBe(true);
    expect(draftIsValid('N.C.')).toBe(true);
    expect(draftIsValid('D/F#')).toBe(true);
    expect(draftIsValid('D/')).toBe(false);
    expect(draftIsValid('H7')).toBe(false);
  });
});

import { findGridBlocks, replaceGridBlock, insertGridBlock } from '../src/engine';

describe('grid blocks in text', () => {
  const g = sec('| G . . . |');
  const text = '{title: T}\n\n{start_of_grid: Intro}\n| C . . . |\n{end_of_grid}\n\n{start_of_verse}\n[G]Hi\n{end_of_verse}\n';
  it('finds blocks', () => {
    const b = findGridBlocks(text);
    expect(b).toHaveLength(1);
    expect(text.slice(b[0].start, b[0].end)).toBe('{start_of_grid: Intro}\n| C . . . |\n{end_of_grid}\n');
  });
  it('replaces and deletes a block', () => {
    const r = replaceGridBlock(text, 0, g);
    expect(r).toContain('| G . . . |');
    expect(r).not.toContain('| C . . . |');
    expect(parseChordPro(r).lines.filter(l => l.type === 'grid')).toHaveLength(1);
    const d = replaceGridBlock(text, 0, null);
    expect(d).not.toContain('grid');
    expect(d).toContain('{start_of_verse}');
  });
  it('inserts at the caret line with blank lines around, and skips past a block it lands in', () => {
    const at = text.indexOf('{start_of_verse}') + 3;
    const r = insertGridBlock(text, at, g);
    const lines = parseChordPro(r).lines;
    expect(lines.filter(l => l.type === 'grid')).toHaveLength(2);
    expect(r.indexOf('| G . . . |')).toBeLessThan(r.indexOf('{start_of_verse}'));
    const inside = insertGridBlock(text, text.indexOf('| C') + 2, g);
    expect(findGridBlocks(inside)).toHaveLength(2);
    expect(insertGridBlock('', 0, g)).toBe(gridToChordPro(g).join('\n') + '\n');
  });
});

import { importSongText, MAX_BARS } from '../src/engine';

describe('grids survive re-import (review fixes)', () => {
  const rows = [
    '{title: T}', '{key: G}', '',
    '{start_of_grid: Intro}', '{x_grid: intro 4/4}',
    '| G . . . | C . . . | D . . . | G . . . |',
    '|: <B> Em . . . | 1. C . . . | D . . . :|x3 | 2. G . . . |',
    '{end_of_grid}', '',
    '{start_of_verse: Verse 1}', '[G]Amazing [D]grace', '{end_of_verse}',
  ].join('\n');
  it('importSongText leaves grid rows alone (labels, endings, repeats, %)', () => {
    const a = parseChordPro(rows);
    const b = importSongText(songToChordPro(a)).song;
    expect(b.lines).toEqual(a.lines);
    const withPercent = rows.replace('| D . . . :|x3', '| % :|x3');
    const c = parseChordPro(withPercent);
    expect(importSongText(songToChordPro(c)).song.lines).toEqual(c.lines);
  });
  it('an unterminated grid ends at the blank line and keeps the song', () => {
    const song = parseChordPro('{title: T}\n{start_of_grid}\n| G . . . |\n\n{start_of_chorus}\n[G]Hi there\n{end_of_chorus}');
    expect(song.lines.filter(l => l.type === 'grid')).toHaveLength(1);
    expect(song.lines.some(l => l.type === 'section')).toBe(true);
    expect(song.lines.some(l => l.type === 'lyric')).toBe(true);
    const noBlank = parseChordPro('{title: T}\n{start_of_grid}\n| G . . . |\n{start_of_chorus}\n[G]Hi');
    expect(noBlank.lines.some(l => l.type === 'lyric')).toBe(true);
  });
  it('reports grid problems as import warnings', () => {
    const r = importSongText('{title: T}\n{start_of_grid}\n| G hello . . |\n{end_of_grid}');
    expect(r.warnings.some(w => w.includes('hello'))).toBe(true);
  });
  it('clamps repeat counts and bar count', () => {
    const { bars } = parseGridText('G | D :|x99999999999999999999', '4/4');
    expect(bars[1].repeatEnd).toBe(99);
    expect(parseGridText('G :|x1', '4/4').bars[0].repeatEnd).toBe(2);
    const many = parseGridText(Array(1000).fill('G').join(' | '), '4/4');
    expect(many.bars).toHaveLength(MAX_BARS);
    expect(many.warnings.length).toBe(1);
  });
  it('long trailing whitespace parses fast', () => {
    const t0 = Date.now();
    parseChordPro('{title: T}\n[G]hi' + ' '.repeat(100_000));
    expect(Date.now() - t0).toBeLessThan(500);
  });
  it('malformed unclosed directive parses fast', () => {
    const t0 = Date.now();
    parseChordPro('{title: T}\n{a' + ' '.repeat(100_000));
    expect(Date.now() - t0).toBeLessThan(500);
  });
  it('parses uppercase :|X2 as a bar repeat, not a section repeat', () => {
    const { bars } = parseGridText('| G . . . | D . . . :|X2 | C . . . |', '4/4');
    expect(bars[0].repeatStart).toBeUndefined();
    expect(bars[1].repeatEnd).toBe(2);
    expect(bars[2].repeatEnd).toBeUndefined();
  });
  it('preserves grid label containing = while ignoring attribute syntax', () => {
    const s1 = parseChordPro('{title: T}\n{start_of_grid: 1 = C}\n| G . . . |\n{end_of_grid}');
    expect(s1.lines[0].type === 'grid' && s1.lines[0].grid.label).toBe('1 = C');
    const s2 = parseChordPro('{title: T}\n{start_of_grid: label=Intro}\n{x_grid: intro 4/4}\n| G . . . |\n{end_of_grid}');
    expect(s2.lines[0].type === 'grid' && s2.lines[0].grid.label).toBe('Intro');
  });
  it('findGridBlocks and replaceGridBlock stop at blank line or directive for unterminated grids', () => {
    const withBlank = '{title: T}\n\n{start_of_grid: Intro}\n| C . . . |\n\n{start_of_verse}\n[G]Hi\n{end_of_verse}\n';
    const b1 = findGridBlocks(withBlank);
    expect(b1).toHaveLength(1);
    expect(withBlank.slice(b1[0].start, b1[0].end)).toBe('{start_of_grid: Intro}\n| C . . . |\n');
    const replaced = replaceGridBlock(withBlank, 0, sec('| G . . . |'));
    expect(replaced).toContain('{start_of_verse}\n[G]Hi');
    const deleted = replaceGridBlock(withBlank, 0, null);
    expect(deleted).not.toContain('grid');
    expect(deleted).toContain('{start_of_verse}\n[G]Hi');

    const noBlank = '{title: T}\n{start_of_grid: Intro}\n{x_grid: intro 4/4}\n| C . . . |\n{start_of_chorus}\n[G]Hi\n{end_of_chorus}\n';
    const b2 = findGridBlocks(noBlank);
    expect(b2).toHaveLength(1);
    expect(noBlank.slice(b2[0].start, b2[0].end)).toBe('{start_of_grid: Intro}\n{x_grid: intro 4/4}\n| C . . . |\n');
    expect(replaceGridBlock(noBlank, 0, null)).toContain('{start_of_chorus}\n[G]Hi');
  });
  it('replaceGridBlock and insertGridBlock preserve CRLF line endings', () => {
    const crlf = '{title: T}\r\n\r\n{start_of_grid: Intro}\r\n| C . . . |\r\n{end_of_grid}\r\n\r\n{start_of_verse}\r\n[G]Hi\r\n';
    const r = replaceGridBlock(crlf, 0, sec('| G . . . |'));
    expect(r).toContain('| G . . . |\r\n{end_of_grid}\r\n');
    expect(r).not.toMatch(/(?<!\r)\n/);
    const d = replaceGridBlock(crlf, 0, null);
    expect(d).toBe('{title: T}\r\n\r\n{start_of_verse}\r\n[G]Hi\r\n');
    const ins = insertGridBlock(crlf, crlf.indexOf('{start_of_verse}'), sec('| D . . . |'));
    expect(ins).not.toMatch(/(?<!\r)\n/);
    expect(findGridBlocks(ins)).toHaveLength(2);
  });
  it('terminated grid with an internal blank line stays intact on import', () => {
    const src = '{title: T}\n{start_of_grid: Intro}\n| G . . . |\n\n| C . . . |\n{end_of_grid}\n';
    const r = importSongText(src);
    const grids = r.song.lines.filter(l => l.type === 'grid');
    expect(grids).toHaveLength(1);
    expect(grids[0].type === 'grid' && grids[0].grid.bars).toHaveLength(2);
  });
});

import { buildTimeline, gridPlayOrder } from '../src/engine';

describe('bar playback', () => {
  const play = (bars: string, time: '4/4' | '3/4' | '6/8' = '4/4') => {
    const song = parseChordPro(`{title: T}\n{start_of_grid: I}\n{x_grid: intro ${time}}\n${bars}\n{end_of_grid}`);
    return { song, tl: buildTimeline(song, 4, 4), g: (song.lines[0] as any).grid as GridSection };
  };
  it('plays bars in order, one beat per slot, and holds stretch the chord', () => {
    const { tl } = play('| G . D/F# . | Em . . . |');
    expect(tl.events.map(e => [e.chord, e.start, e.beats])).toEqual([['G', 0, 2], ['D/F#', 2, 2], ['Em', 4, 4]]);
    expect(tl.totalBeats).toBe(8);
    expect(tl.events[1]).toMatchObject({ line: 0, seg: -1, bar: 0, slot: 2 });
  });
  it('repeats: |: A | B :|x3 plays three times', () => {
    const { g, tl } = play('|: A . . . | B . . . :|x3');
    expect(gridPlayOrder(g)).toEqual([0, 1, 0, 1, 0, 1]);
    expect(tl.totalBeats).toBe(24);
  });
  it('a section-level x2 repeats the whole section', () => {
    const { g } = play('G | D | x2');
    expect(gridPlayOrder(g)).toEqual([0, 1, 0, 1]);
  });
  it('1st and 2nd endings', () => {
    const { g } = play('|: G | C | 1. D :| 2. A | E');
    expect(gridPlayOrder(g)).toEqual([0, 1, 2, 0, 1, 3, 4]);
  });
  it('a repeat after an ending section starts fresh', () => {
    const { g } = play('|: G | 1. D :| 2. A | |: E | F :|');
    expect(gridPlayOrder(g)).toEqual([0, 1, 0, 2, 3, 4, 3, 4]);
  });
  it('3/4 is 3 beats a bar; 6/8 slots are a third of a beat', () => {
    expect(play('| G . . | C . . |', '3/4').tl.totalBeats).toBe(6);
    const six = play('| G . . D . . |', '6/8');
    expect(six.tl.totalBeats).toBeCloseTo(2, 6);
    expect(six.tl.events.map(e => e.beats)).toEqual([expect.closeTo(1, 6), expect.closeTo(1, 6)]);
  });
  it('N.C. is silent but timed, leading empty slots are a rest, and no-chord grids add no events', () => {
    const a = play('| . . G . | N.C. . . . |');
    expect(a.tl.events.map(e => [e.chord, e.start, e.beats])).toEqual([['G', 2, 2], ['N.C.', 4, 4]]);
    expect(play('| . . . . |').tl.events).toHaveLength(0);
  });
  it('grids and lyric lines share one timeline in song order', () => {
    const song = parseChordPro('{title: T}\n{start_of_grid: I}\n| G . . . |\n{end_of_grid}\n[C]Hello [D]there');
    const tl = buildTimeline(song, 4, 4);
    expect(tl.events.map(e => e.chord)).toEqual(['G', 'C', 'D']);
    expect(tl.events[1].start).toBe(4);
  });
});

describe('bar width', () => {
  it('is narrow by default, also for sections saved without a width', () => {
    const g = newGrid('intro', '4/4', 1);
    expect(gridWidth(g)).toBe('narrow');
    expect(gridToChordPro(g)[1]).toBe('{x_grid: intro 4/4}');
    expect(gridToChordPro({ ...g, width: 'narrow' })[1]).toBe('{x_grid: intro 4/4}');
    const old = parseChordPro('{title: T}\n{start_of_grid: Intro}\n{x_grid: intro 4/4}\n| G . . . |\n{end_of_grid}');
    const l = old.lines.find(x => x.type === 'grid');
    expect(l?.type === 'grid' && gridWidth(l.grid)).toBe('narrow');
  });

  it('keeps medium and full through ChordPro', () => {
    for (const w of ['medium', 'full'] as const) {
      const g = { ...newGrid('intro', '4/4', 1), width: w };
      const lines = gridToChordPro(g);
      expect(lines[1]).toBe(`{x_grid: intro 4/4 ${w}}`);
      expect(parseGridMeta(`intro 4/4 ${w}`).width).toBe(w);
      const back = parseChordPro('{title: T}\n' + lines.join('\n'));
      const l = back.lines.find(x => x.type === 'grid');
      expect(l?.type === 'grid' && l.grid.width).toBe(w);
    }
    expect(gridWidth({ width: undefined })).toBe('narrow');
    expect(parseGridMeta('intro 4/4 narrow').width).toBe('narrow');
  });
});

describe('keypad: °, ø, alt and +', () => {
  it('writes the usual spellings, and a second tap removes them', () => {
    expect(tapQuality('B', 'dim')).toBe('Bdim');
    expect(tapQuality('Bm', 'dim')).toBe('Bdim');
    expect(tapQuality(tapQuality('B', 'dim'), '7')).toBe('Bdim7');
    expect(tapQuality('Bm', 'ø')).toBe('Bm7b5');
    expect(tapQuality('Bm7b5', 'ø')).toBe('B');
    expect(tapQuality('G', 'alt')).toBe('G7alt');
    expect(tapQuality('G7', 'alt')).toBe('G7alt');
    expect(tapQuality('G7alt', 'alt')).toBe('G');
    expect(tapQuality('C', '+')).toBe('C+');
    expect(tapQuality('C+', '+')).toBe('C');
  });
  it('they are valid chords; "alt" only after a 7, so words stay words', () => {
    for (const c of ['G7alt', 'C+', 'Bm7b5', 'Bdim7', 'E7alt/G#']) expect(draftIsValid(c)).toBe(true);
    for (const w of ['Galt', 'Balt', 'Dalt']) expect(draftIsValid(w)).toBe(false);
  });
});
