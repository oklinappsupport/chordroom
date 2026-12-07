import { describe, expect, it } from 'vitest';
import {
  addSection, chordsOverLyricsToSong, deleteSection, duplicateSection, lineBeats, moveChord, moveSection,
  nextSectionLabel, parseChordPro, sectionBlocks, songToChordPro, songToChordsOverLyrics, type Song,
} from '../src/engine';

const body = (s: Song) => songToChordPro(s).split('\n').slice(1).join('\n'); // without the title line
const labels = (s: Song) => s.lines.filter(l => l.type === 'section').map(l => (l.type === 'section' ? l.label : ''));
const lyric = (s: Song, i: number) => { const l = s.lines[i]; return l.type === 'lyric' ? l.segments.map(x => (x.chord ? `[${x.chord}]` : '') + x.text).join('') : null; };

describe('moveChord', () => {
  const song = () => parseChordPro('{title: T}\n{time: 4/4}\n\n{x_beats: 3 1}\n[G]Amazing [D]grace\nHow sweet the sound\n[C]One [G]two\n');

  it('moves a chord to a word on another line and keeps its length', () => {
    const r = moveChord(song(), { line: 0, seg: 1 }, { line: 1, seg: 0, offset: 4 }, 4);
    expect(lyric(r.song, 0)).toBe('[G]Amazing grace');
    expect(lyric(r.song, 1)).toBe('How [D]sweet the sound');
    expect(r.seg).toBe(1);
    const l0 = r.song.lines[0], l1 = r.song.lines[1];
    expect(l0.type === 'lyric' && l0.beats).toEqual([3]);
    expect(l1.type === 'lyric' && l1.beats).toEqual([1]);
  });

  it('moves within a line, mid-word, and reorders the lengths with the chords', () => {
    const r = moveChord(song(), { line: 0, seg: 0 }, { line: 0, seg: 1, offset: 3 }, 4);
    expect(lyric(r.song, 0)).toBe('Amazing [D]gra[G]ce');
    const l = r.song.lines[0];
    expect(l.type === 'lyric' && l.beats).toEqual([1, 3]);
  });

  it('gives a line without lengths the default for its other chords', () => {
    const r = moveChord(song(), { line: 0, seg: 1 }, { line: 2, seg: 1, offset: 1 }, 4);
    expect(lyric(r.song, 2)).toBe('[C]One [G]t[D]wo');
    const l = r.song.lines[2];
    expect(l.type === 'lyric' && lineBeats(l, 4)).toEqual([4, 4, 1]);
  });

  it('lines without lengths stay without lengths', () => {
    const s = parseChordPro('{title: T}\n[C]One [G]two\nthree four\n');
    const r = moveChord(s, { line: 0, seg: 1 }, { line: 1, seg: 0, offset: 6 }, 4);
    expect(lyric(r.song, 0)).toBe('[C]One two');
    expect(lyric(r.song, 1)).toBe('three [G]four');
    expect(r.song.lines.some(l => l.type === 'lyric' && l.beats)).toBe(false);
  });

  it('snaps a drop on a space onto the next word, and ignores drops on itself or on another chord', () => {
    const s = song();
    expect(moveChord(s, { line: 0, seg: 1 }, { line: 0, seg: 0, offset: 7 }, 4).song).toBe(s); // the space before "grace" = where D already is
    expect(moveChord(s, { line: 0, seg: 1 }, { line: 0, seg: 0, offset: 0 }, 4).song).toBe(s); // G is there
    const r = moveChord(s, { line: 2, seg: 1 }, { line: 1, seg: 0, offset: 3 }, 4); // "How| sweet"
    expect(lyric(r.song, 1)).toBe('How [G]sweet the sound');
  });

  it('can put a chord after the last word', () => {
    const r = moveChord(song(), { line: 2, seg: 0 }, { line: 1, seg: 0, offset: 19 }, 4);
    expect(lyric(r.song, 1)).toBe('How sweet the sound [C]');
    expect(lyric(r.song, 2)).toBe('One [G]two');
    expect(body(parseChordPro(songToChordPro(r.song)))).toBe(body(r.song));
  });

  it('works by character in Chinese lyrics', () => {
    const s = parseChordPro('{title: T}\n[G]奇异恩典[D]何等甘甜\n');
    const r = moveChord(s, { line: 0, seg: 1 }, { line: 0, seg: 0, offset: 2 }, 4);
    expect(lyric(r.song, 0)).toBe('[G]奇异[D]恩典何等甘甜');
  });
});

const SECTIONED = [
  '{title: T}', '{time: 4/4}', '',
  'Lead-in words', '',
  '{start_of_verse: Verse 1}', '[G]Verse one', '{end_of_verse}', '',
  '{start_of_chorus: Chorus}', '{x_beats: 2 2}', '[C]Chorus [D]line', '{end_of_chorus}', '',
  '{start_of_grid: Interlude}', '{x_grid: interlude 4/4}', '| G . . . | C . . . |', '{end_of_grid}', '',
  '{start_of_verse: Bridge}', '[Em]Bridge line', '{end_of_verse}',
].join('\n');

describe('sections', () => {
  it('splits the song into sections; lines before the first label are their own block', () => {
    const b = sectionBlocks(parseChordPro(SECTIONED));
    expect(b.map(x => [x.kind, x.label])).toEqual([['start', null], ['section', 'Verse 1'], ['section', 'Chorus'], ['grid', 'Interlude'], ['section', 'Bridge']]);
    expect(b[1].end - b[1].core).toBe(1); // one blank line after Verse 1
  });

  it('a bar section straight under a label belongs to that label', () => {
    const s = parseChordPro('{title: T}\n{start_of_verse: Intro}\n{end_of_verse}\n{start_of_grid: Intro}\n| G . . . |\n{end_of_grid}\n\n{start_of_verse: V}\nla\n');
    expect(sectionBlocks(s).map(x => x.label)).toEqual(['Intro', 'V']);
  });

  it('moves a whole section and keeps the blank lines between sections where they were', () => {
    const s = parseChordPro(SECTIONED);
    const m = moveSection(s, 4, 1); // Bridge before Verse 1
    expect(labels(m)).toEqual(['Bridge', 'Verse 1', 'Chorus']);
    expect(m.lines.length).toBe(s.lines.length);
    const again = parseChordPro(songToChordPro(m));
    expect(sectionBlocks(again).map(x => x.label)).toEqual([null, 'Bridge', 'Verse 1', 'Chorus', 'Interlude']);
    // the chorus keeps its chord lengths and the grid its bars
    const ch = again.lines.find(l => l.type === 'lyric' && l.beats);
    expect(ch && ch.type === 'lyric' && ch.beats).toEqual([2, 2]);
    expect(songToChordPro(again)).toContain('| G . . . | C . . . |');
    // moving to the end, and no-op moves
    expect(labels(moveSection(s, 1, 5))).toEqual(['Chorus', 'Bridge', 'Verse 1']);
    expect(moveSection(s, 2, 2)).toBe(s);
    expect(moveSection(s, 2, 3)).toBe(s);
    expect(moveSection(s, 9, 0)).toBe(s);
  });

  it('duplicates a section right after itself, with a blank line between', () => {
    const s = parseChordPro(SECTIONED);
    const d = duplicateSection(s, 2);
    expect(labels(d)).toEqual(['Verse 1', 'Chorus', 'Chorus', 'Bridge']);
    const b = sectionBlocks(d);
    expect(b[3].label).toBe('Chorus');
    expect(d.lines[b[2].core].type).toBe('empty');
    expect(d.lines[b[3].start]).not.toBe(d.lines[b[2].start]); // a copy, not the same object
    const last = duplicateSection(s, 4); // the last section has no blank line after it
    expect(labels(last)).toEqual(['Verse 1', 'Chorus', 'Bridge', 'Bridge']);
    expect(songToChordPro(last)).toContain('{end_of_bridge}\n\n{start_of_bridge: Bridge}');
  });

  it('deletes a whole section', () => {
    const s = parseChordPro(SECTIONED);
    const d = deleteSection(s, 2);
    expect(labels(d)).toEqual(['Verse 1', 'Bridge']);
    expect(songToChordPro(d)).not.toContain('Chorus');
    expect(deleteSection(s, 99)).toBe(s);
    expect(sectionBlocks(deleteSection(s, 3)).map(x => x.kind)).not.toContain('grid');
  });

  it('adds a section after the section holding the selected line, or at the end', () => {
    const s = parseChordPro(SECTIONED);
    const verseLine = s.lines.findIndex(l => l.type === 'lyric' && l.segments[0].chord === 'G');
    const a = addSection(s, verseLine, 'Pre-chorus');
    expect(labels(a.song)).toEqual(['Verse 1', 'Pre-chorus', 'Chorus', 'Bridge']);
    expect(a.song.lines[a.line]).toEqual({ type: 'section', label: 'Pre-chorus' });
    expect(a.song.lines[a.line + 1].type).toBe('lyric');
    expect(a.song.lines[a.line + 2].type).toBe('empty'); // keeps a gap before the chorus
    const e = addSection(s, null, 'Outro');
    expect(labels(e.song).at(-1)).toBe('Outro');
    expect(e.song.lines[e.line - 1].type).toBe('empty');
  });

  it('numbers verses', () => {
    const s = parseChordPro(SECTIONED);
    expect(nextSectionLabel(s, 'Verse')).toBe('Verse 2');
    expect(nextSectionLabel(parseChordPro('{title: T}\nla'), 'Verse')).toBe('Verse 1');
    expect(nextSectionLabel(s, 'Chorus')).toBe('Chorus');
  });
});

const FULL = [
  '{title: 奇异恩典}', '{artist: John Newton}', '{key: G}', '{tempo: 72}', '{time: 3/4}', '{capo: 2}',
  '{x_order: V1 C V1}', '{x_note: Soft start}', '',
  '{start_of_verse: Verse 1}', '{x_beats: 3 3}', '[G]奇异恩典[D]何等甘甜', 'That [G]saved a [Em]wretch like [D]me', '{end_of_verse}', '',
  '{start_of_chorus: 副歌}', '[C]耶穌 因你聖[G#7add9]名 我 們敬拜', 'Words with no chords', '{comment: Slow down}', '{end_of_chorus}', '',
  '{start_of_grid: Interlude}', '{x_grid: interlude 3/4}', '| G . . | D . . |', '| C . . | G . . |', '{end_of_grid}', '',
  '{start_of_verse: Outro}', '[D] [G] [A] [D]', '[G]A[D]men', '{end_of_verse}',
].join('\n');

describe('edit as text (chords over lyrics)', () => {
  it('writes chords above the words, CJK counted as two columns', () => {
    const t = songToChordsOverLyrics(parseChordPro(FULL));
    const lines = t.split('\n');
    expect(lines[0]).toBe('[Verse 1]');
    expect(lines[1]).toBe('G       D'); // 奇异恩典 = 8 columns
    expect(lines[2]).toBe('奇异恩典何等甘甜');
    expect(lines[3]).toBe('     G       Em          D');
    expect(lines).toContain('[副歌]');
    expect(lines).toContain('{comment: Slow down}');
    expect(lines).toContain('{start_of_grid: Interlude}');
    expect(lines).toContain('D G A D');
    expect(lines).toContain('[G]A[D]men'); // chords too close to sit above the words: inline
    expect(t).not.toContain('{title');
  });

  it('round-trips with nothing changed: details, labels, blank lines, comments, lengths and bars survive', () => {
    const s = parseChordPro(FULL);
    const r = chordsOverLyricsToSong(songToChordsOverLyrics(s), s);
    expect(r.warnings).toEqual([]);
    expect(songToChordPro(r.song)).toBe(songToChordPro(s));
  });

  it('reads the text back the same even without the original song (fresh parse)', () => {
    const s = parseChordPro(FULL);
    const r = chordsOverLyricsToSong(songToChordsOverLyrics(s), { title: '', lines: [] });
    const strip = (x: Song) => body({ ...x, title: '' }).replace(/\{x_beats: [^}]*\}\n/g, '').split('\n').filter(l => !/^\{(artist|key|tempo|time|capo|x_order|x_note)/.test(l)).join('\n');
    expect(strip(r.song)).toBe(strip(s));
  });

  it('moves a chord when spaces are added in front of it, and keeps the chord lengths', () => {
    const s = parseChordPro(FULL);
    const t = songToChordsOverLyrics(s).replace('G       D\n奇异恩典', 'G   D\n奇异恩典');
    const r = chordsOverLyricsToSong(t, s);
    const cp = songToChordPro(r.song);
    expect(cp).toContain('[G]奇异[D]恩典何等甘甜');
    expect(cp).toContain('{x_beats: 3 3}');
    expect(r.song.title).toBe('奇异恩典');
    expect(r.song.order).toBe('V1 C V1');
    expect(r.song.note).toBe('Soft start');
  });

  it('accepts inline ChordPro, plain headings and new sections typed in the box', () => {
    const base = parseChordPro('{title: T}\nla');
    const r = chordsOverLyricsToSong('Chorus\n[G]Hal[D]le\n\n[Tag]\nC       G\nSing it again', base);
    expect(r.song.lines.map(l => l.type)).toEqual(['section', 'lyric', 'empty', 'section', 'lyric']);
    expect(songToChordPro(r.song)).toContain('[C]Sing it [G]again');
  });

  it('stays conservative: words are never read as chords, ambiguous lines get a warning', () => {
    const base = parseChordPro('{title: T}\nla');
    const r = chordsOverLyricsToSong('Am I wrong to sing\nA\nnew day', base);
    expect(lyric(r.song, 0)).toBe('Am I wrong to sing');
    expect(lyric(r.song, 1)).toBe('[A]new day');
    expect(r.warnings.some(w => w.startsWith('Line 2:'))).toBe(true);
    const esc = chordsOverLyricsToSong('\\A\nnew day', base);
    expect(lyric(esc.song, 0)).toBe('A');
    expect(lyric(esc.song, 1)).toBe('new day');
    expect(chordsOverLyricsToSong('[Xyz]oops', base).warnings[0]).toContain('not a chord');
    expect(chordsOverLyricsToSong('{key: A}\nla', base).warnings[0]).toContain('Song details');
    // once saved, the same line is not flagged again every time the text box opens
    expect(chordsOverLyricsToSong(songToChordsOverLyrics(r.song), r.song).warnings).toEqual([]);
  });

  it('escapes word lines that would read as chords or headings', () => {
    const s = parseChordPro('{title: T}\nG D Em C\nChorus\n[G]la');
    const t = songToChordsOverLyrics(s);
    expect(t.split('\n').slice(0, 2)).toEqual(['\\G D Em C', '\\Chorus']);
    expect(songToChordPro(chordsOverLyricsToSong(t, { title: 'T', lines: [] }).song)).toBe(songToChordPro(s));
  });

  it('keeps a chords-only line in brackets when words without chords follow it', () => {
    const s = parseChordPro('{title: T}\n[D] [G]\nplain words\n');
    const t = songToChordsOverLyrics(s);
    expect(t.split('\n')[0]).toBe('[D] [G]');
    expect(songToChordPro(chordsOverLyricsToSong(t, { title: 'T', lines: [] }).song)).toBe(songToChordPro(s));
  });

  it('inline mode writes [chords] in the words; both read back the same', () => {
    const s = parseChordPro(FULL);
    const t = songToChordsOverLyrics(s, { inline: true });
    expect(t).toContain('[G]奇异恩典[D]何等甘甜');
    expect(songToChordPro(chordsOverLyricsToSong(t, s).song)).toBe(songToChordPro(s));
    expect(songToChordPro(chordsOverLyricsToSong(t, { ...s, lines: [] }).song).replace(/\{x_beats: [^}]*\}\n/g, ''))
      .toBe(songToChordPro(s).replace(/\{x_beats: [^}]*\}\n/g, ''));
  });

  it('warns about a bar section that lost its end marker, and still reads it', () => {
    const base = parseChordPro('{title: T}\nla');
    const r = chordsOverLyricsToSong('{start_of_grid: Intro}\n| G . . . | C . . . |\n\n[G]la', base);
    expect(r.warnings[0]).toContain('end_of_grid');
    expect(r.song.lines[0].type).toBe('grid');
    expect(r.song.lines.at(-1)?.type).toBe('lyric');
  });
});
