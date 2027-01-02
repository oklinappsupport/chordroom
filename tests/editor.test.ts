import { describe, expect, it } from 'vitest';
import {
  addChord, addNote, chordGap, extraGapBefore, insertChordAfter, spaceLine, addSection, chordPosition, deleteSection, duplicateSection, importSongText, lineBeats, lineWords, moveChord, moveSection,
  nextSectionLabel, nudgeChord, parseChordPro, sectionBlocks, sectionPlaces, setLineWords, shiftWords, songToChordPro, moveLines, makeSection, copyLines, deleteLines, type Song, splitLineAt, joinLines } from '../src/engine';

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

  it('offers places: after / before the selected section, the end, the start', () => {
    const s = parseChordPro(SECTIONED);
    const verseLine = s.lines.findIndex(l => l.type === 'lyric' && l.segments[0].chord === 'G');
    const p = sectionPlaces(s, verseLine);
    expect(p.map(x => x.label)).toEqual(['after “Verse 1”', 'before “Verse 1”', 'at the end', 'at the start']);
    expect(sectionPlaces(s, null).map(x => x.label)).toEqual(['at the end', 'at the start']);
    const last = s.lines.length - 1; // in the Bridge: "after" is the end, listed once
    expect(sectionPlaces(s, last).map(x => x.label)).toEqual(['after “Bridge”', 'before “Bridge”', 'at the start']);
  });

  it('adds a section at the chosen place, with blank lines around it', () => {
    const s = parseChordPro(SECTIONED);
    const verseLine = s.lines.findIndex(l => l.type === 'lyric' && l.segments[0].chord === 'G');
    const [after, before, end, start] = sectionPlaces(s, verseLine);
    const a = addSection(s, after.at, 'Pre-chorus');
    expect(labels(a.song)).toEqual(['Verse 1', 'Pre-chorus', 'Chorus', 'Bridge']);
    expect(a.song.lines[a.line]).toEqual({ type: 'section', label: 'Pre-chorus' });
    expect(a.song.lines[a.line + 1].type).toBe('lyric');
    expect(a.song.lines[a.line + 2].type).toBe('empty'); // keeps a gap before the chorus
    expect(labels(addSection(s, before.at, 'Intro').song)).toEqual(['Intro', 'Verse 1', 'Chorus', 'Bridge']);
    const e = addSection(s, end.at, 'Outro');
    expect(labels(e.song).at(-1)).toBe('Outro');
    expect(e.song.lines[e.line - 1].type).toBe('empty');
    const st = addSection(s, start.at, 'Count-in');
    expect(st.line).toBe(0);
    expect(sectionBlocks(st.song)[0].label).toBe('Count-in');
  });

  it('adds a note (a ChordPro comment) that survives saving', () => {
    const s = parseChordPro(SECTIONED);
    const [after] = sectionPlaces(s, 3);
    const n = addNote(s, after.at, 'Key change up a step');
    expect(n.song.lines[n.line]).toEqual({ type: 'comment', text: 'Key change up a step' });
    expect(songToChordPro(n.song)).toContain('{comment: Key change up a step}');
    expect(parseChordPro(songToChordPro(n.song)).lines.some(l => l.type === 'comment')).toBe(true);
  });

  it('numbers verses (and notes and sections keep their place)', () => {
    const s = parseChordPro(SECTIONED);
    expect(nextSectionLabel(s, 'Verse')).toBe('Verse 2');
    expect(nextSectionLabel(parseChordPro('{title: T}\nla'), 'Verse')).toBe('Verse 1');
    expect(nextSectionLabel(s, 'Chorus')).toBe('Chorus');
  });
});


describe('chords in front of, between and after the words', () => {
  const one = (src: string) => parseChordPro('{title: T}\n' + src);

  it('a chord in front of the words makes room: the words move one space right', () => {
    const r = addChord(one('[G]Amazing grace'), 0, -1, 'D', 4);
    expect(lyric(r.song, 0)).toBe('[D] [G]Amazing grace');
    expect(r.seg).toBe(0);
    // an indented line without a chord in front just gets the chord over its spaces
    const ind = addChord(one('  Amazing grace'), 0, -1, 'D', 4);
    expect(lyric(ind.song, 0)).toBe('[D]  Amazing grace');
  });

  it('adds between words (on a space it moves onto the next word) and after the end', () => {
    const s = one('[G]Amazing grace');
    expect(lyric(addChord(s, 0, 7, 'C', 4).song, 0)).toBe('[G]Amazing [C]grace');
    expect(lyric(addChord(s, 0, 99, 'D', 4).song, 0)).toBe('[G]Amazing grace [D]');
    expect(addChord(s, 0, 0, 'D', 4).seg).toBe(-1); // G is already there
    expect(addChord(s, 0, 3, 'Xyz', 4).seg).toBe(-1);
  });

  it('keeps chord lengths when adding in front', () => {
    const r = addChord(one('{x_beats: 3 1}\n[G]One [C]two'), 0, -1, 'D', 2);
    const l = r.song.lines[0];
    expect(l.type === 'lyric' && l.beats).toEqual([2, 3, 1]);
  });

  it('pushes the words right or left under a chord, or indents the line', () => {
    const s = one('[D] [G]Amazing grace');
    const right = shiftWords(s, 0, 0, 1);
    expect(lyric(right, 0)).toBe('[D]  [G]Amazing grace');
    expect(lyric(shiftWords(right, 0, 0, -1), 0)).toBe('[D] [G]Amazing grace');
    expect(shiftWords(one('[G]Amazing'), 0, 0, -1).lines[0]).toEqual(one('[G]Amazing').lines[0]); // nothing to remove
    const g = chordPosition(s.lines[0], 1);
    expect(g).toBe(1);
    expect(lyric(shiftWords(s, 0, g, 1), 0)).toBe('[D] [G] Amazing grace'); // room in front of "Amazing" under G
    expect(lyric(shiftWords(one('Hello [C]you'), 0, 0, 1), 0)).toBe(' Hello [C]you');
    // removing the only space between two chords would stack them: refused
    expect(shiftWords(s, 0, 0, -1)).toBe(s);
    // pre-stacked chords: removing extra space after them is still allowed
    const stacked = one('永遠[G/B][A/C#]  [C]愛');
    expect(lyric(shiftWords(stacked, 0, 2, -1), 0)).toBe('永遠[G/B][A/C#] [C]愛');
    // but removing the last space so [C] would merge onto [G/B][A/C#] is still refused
    const tight = shiftWords(stacked, 0, 2, -1);
    expect(shiftWords(tight, 0, 2, -1)).toBe(tight);
  });

  it('nudges a chord one character left or right', () => {
    const s = one('[G]Amazing [C]grace');
    const r = nudgeChord(s, 0, 0, 1);
    expect(lyric(r.song, 0)).toBe('A[G]mazing [C]grace');
    expect(r.seg).toBe(1);
    // pushing first chord back left moves all chords left together
    expect(lyric(nudgeChord(r.song, 0, r.seg, -1).song, 0)).toBe('[G]Amazing[C] grace');
    // onto the space between the words, then onto the next word
    const c = nudgeChord(s, 0, 1, -1);
    expect(lyric(c.song, 0)).toBe('[G]Amazing[C] grace');
    expect(lyric(nudgeChord(c.song, 0, c.seg, -1).song, 0)).toBe('[G]Amazin[C]g grace');
  });

  it('left of the first character makes room in front of the words; right takes it away again', () => {
    const s = one('[G]Amazing grace');
    const a = nudgeChord(s, 0, 0, -1);
    expect(lyric(a.song, 0)).toBe('[G] Amazing grace');
    const b = nudgeChord(a.song, 0, a.seg, -1);
    expect(lyric(b.song, 0)).toBe('[G]  Amazing grace');
    const c = nudgeChord(b.song, 0, b.seg, 1);
    expect(lyric(c.song, 0)).toBe('[G] Amazing grace');
    const d = nudgeChord(c.song, 0, c.seg, 1);
    expect(lyric(d.song, 0)).toBe('[G]Amazing grace');
    expect(lyric(nudgeChord(d.song, 0, d.seg, 1).song, 0)).toBe('A[G]mazing grace');
    // moving the first chord left moves the whole chord sequence together (does not stretch gaps)
    expect(lyric(nudgeChord(one('[G]One [C]two'), 0, 0, -1).song, 0)).toBe('[G] One[C] two');
    expect(lyric(nudgeChord(one('  [G] [C] [D]'), 0, 1, -1).song, 0)).toBe(' [G] [C] [D]');
  });

  it('right past the end adds room before the chord; left takes it away', () => {
    const s = one('Amazing grac[D]e');
    const a = nudgeChord(s, 0, 1, 1);
    expect(lyric(a.song, 0)).toBe('Amazing grace[D]');
    const b = nudgeChord(a.song, 0, a.seg, 1);
    expect(lyric(b.song, 0)).toBe('Amazing grace [D]');
    const c = nudgeChord(b.song, 0, b.seg, -1);
    expect(lyric(c.song, 0)).toBe('Amazing grace[D]');
    expect(lyric(nudgeChord(c.song, 0, c.seg, -1).song, 0)).toBe('Amazing grac[D]e');
  });

  it('moves by one CJK character and never splits an emoji', () => {
    const s = one('[C]清晨的光');
    const r = nudgeChord(s, 0, 0, 1);
    expect(lyric(r.song, 0)).toBe('清[C]晨的光');
    expect(lyric(nudgeChord(r.song, 0, r.seg, 1).song, 0)).toBe('清晨[C]的光');
    const e = nudgeChord(one('[G]🎵la'), 0, 0, 1);
    expect(lyric(e.song, 0)).toBe('🎵[G]la');
    expect(lyric(nudgeChord(e.song, 0, e.seg, -1).song, 0)).toBe('[G]🎵la');
  });

  it('jumps over another chord and keeps every chord length', () => {
    const s = one('{x_beats: 3 1}\nA[D]m[G]azing');
    const r = nudgeChord(s, 0, 2, -1);
    expect(lyric(r.song, 0)).toBe('[G]A[D]mazing');
    const l = r.song.lines[0];
    expect(l.type === 'lyric' && l.beats).toEqual([1, 3]);
    // both chords at the start: the one moved left gets room in front
    const t = nudgeChord(one('[D]A[G]b'), 0, 1, -1);
    expect(lyric(t.song, 0)).toBe('[G] [D]Ab');
    expect(nudgeChord(s, 0, 0, 1).seg).toBe(-1); // no chord on that segment
  });

  it('gap: adds room in front of a chord; the chord and everything after it move, the beats stay', () => {
    const s = one('{x_beats: 4 2 2}\n[G] [C] [D]');
    const a = chordGap(s, 0, 1, 1);
    expect(lyric(a, 0)).toBe('[G]  [C] [D]');
    const l = a.lines[0];
    expect(l.type === 'lyric' && l.beats).toEqual([4, 2, 2]);
    expect(lyric(chordGap(a, 0, 1, -1), 0)).toBe('[G] [C] [D]');
    // the space between two chords can be taken away too; with none left there is nothing to do
    const tight = chordGap(s, 0, 1, -1);
    expect(lyric(tight, 0)).toBe('[G][C] [D]');
    expect(chordGap(tight, 0, 1, -1)).toBe(tight);
    // in front of the first chord: the whole line moves right, and back
    const f = chordGap(s, 0, 0, 1);
    expect(lyric(f, 0)).toBe(' [G] [C] [D]');
    expect(lyric(chordGap(f, 0, 1, -1), 0)).toBe('[G] [C] [D]');
  });

  it('gap over words: never removes the single space between two words', () => {
    const s = one('[G]Amazing [C]grace');
    expect(chordGap(s, 0, 1, -1)).toBe(s);
    const a = chordGap(s, 0, 1, 1);
    expect(lyric(a, 0)).toBe('[G]Amazing  [C]grace');
    expect(lyric(chordGap(a, 0, 1, -1), 0)).toBe('[G]Amazing [C]grace');
    expect(chordGap(one('Amazi[C]ng'), 0, 1, -1).lines[0]).toEqual(one('Amazi[C]ng').lines[0]); // no space there
    // Chinese has no spaces between words: a space put there is room and can be taken away
    const c = chordGap(one('清晨[C]的光'), 0, 1, 1);
    expect(lyric(c, 0)).toBe('清晨 [C]的光');
    expect(lyric(chordGap(c, 0, 1, -1), 0)).toBe('清晨[C]的光');
  });

  it('gap between chords with no words under them (same spot): only this chord and later ones move', () => {
    const s = one('永遠[G/B][A/C#][C/D][D]');
    const a = chordGap(s, 0, 2, 1); // in front of A/C#
    expect(lyric(a, 0)).toBe('永遠[G/B] [A/C#][C/D][D]');
    const b = chordGap(a, 0, 3, 1); // in front of C/D
    expect(lyric(b, 0)).toBe('永遠[G/B] [A/C#] [C/D][D]');
    expect(lyric(parseChordPro(songToChordPro(b)), 0)).toBe(lyric(b, 0));
    expect(lyric(chordGap(chordGap(b, 0, 3, -1), 0, 2, -1), 0)).toBe(lyric(s, 0));
  });

  it('insertChordAfter inserts right after a chord without splitting words and chains progressions cleanly', () => {
    // end of chord-only line
    const a = insertChordAfter(one('[G]'), 0, 0, 'C');
    expect(lyric(a.song, 0)).toBe('[G] [C]');
    const b = insertChordAfter(a.song, 0, a.seg, 'D');
    expect(lyric(b.song, 0)).toBe('[G] [C] [D]');
    // single space between chords gets opened cleanly
    const mid = insertChordAfter(one('[G] [D]'), 0, 0, 'C');
    expect(lyric(mid.song, 0)).toBe('[G] [C] [D]');
    // wide gap reuses existing space without adding extra
    const wide = insertChordAfter(one('[G]  [D]'), 0, 0, 'C');
    expect(lyric(wide.song, 0)).toBe('[G] [C] [D]');
    // back-to-back chords get separated cleanly
    const tight = insertChordAfter(one('[G][D]'), 0, 0, 'C');
    expect(lyric(tight.song, 0)).toBe('[G] [C] [D]');
    const cjk = insertChordAfter(one('永遠[G/B][A/C#]'), 0, 1, 'C');
    expect(lyric(cjk.song, 0)).toBe('永遠[G/B] [C] [A/C#]');
    // over a lyric word: keeps the word intact and preserves following chords/beats
    const w = insertChordAfter(one('{x_beats: 4 2}\n[G]Amazing [D]grace'), 0, 0, 'C', 1);
    expect(lyric(w.song, 0)).toBe('[G] [C]Amazing [D]grace');
    const wl = w.song.lines[0];
    expect(wl.type === 'lyric' && wl.beats).toEqual([4, 1, 2]);
    // invalid chord is ignored
    const bad = insertChordAfter(one('[G]'), 0, 0, 'nope');
    expect(bad.seg).toBe(-1);
  });

  it('gaps survive saving and re-reading ChordPro', () => {
    const s = chordGap(chordGap(one('[G] [C] [D]'), 0, 1, 1), 0, 2, 1);
    const again = parseChordPro(songToChordPro(s));
    expect(lyric(again, 0)).toBe('[G]  [C]  [D]');
  });

  it('extraGapBefore matches removable spaces and protects single English word spaces', () => {
    expect(extraGapBefore(one('[G]Amazing [C]grace').lines[0], 1)).toBe(0);
    expect(extraGapBefore(one('[G]Amazing  [C]grace').lines[0], 1)).toBe(1);
    expect(extraGapBefore(one('[G]Amazing   [C]grace').lines[0], 1)).toBe(2);
    expect(extraGapBefore(one('清晨 [C]的光').lines[0], 1)).toBe(1);
    expect(extraGapBefore(one('  [G]Hi').lines[0], 1)).toBe(2);
    expect(extraGapBefore(one('[G] [C] [D]').lines[0], 1)).toBe(1);
    expect(extraGapBefore(one('[G]Hi').lines[0], 0)).toBe(0);
  });

  it('spaceLine spreads and tightens every chord after the first without changing beats', () => {
    const s = one('{x_beats: 4 2 2}\n[G]我[D]愛[Em]你');
    const wide = spaceLine(s, 0, 1);
    expect(lyric(wide, 0)).toBe('[G]我 [D]愛 [Em]你');
    const l = wide.lines[0];
    expect(l.type === 'lyric' && l.beats).toEqual([4, 2, 2]);
    const back = spaceLine(wide, 0, -1);
    expect(lyric(back, 0)).toBe('[G]我[D]愛[Em]你');
    // back-to-back chords with no lyrics
    const crowded = one('永遠[G/B][A/C#][C/D][D]');
    expect(lyric(spaceLine(crowded, 0, 1), 0)).toBe('永遠[G/B] [A/C#] [C/D] [D]');
    // single English word space is kept on tighten
    const eng = one('[G]Amazing [C]grace [D]now');
    expect(spaceLine(eng, 0, -1)).toBe(eng);
    const engWide = spaceLine(eng, 0, 1);
    expect(lyric(engWide, 0)).toBe('[G]Amazing  [C]grace  [D]now');
    expect(lyric(spaceLine(engWide, 0, -1), 0)).toBe('[G]Amazing [C]grace [D]now');
    // single chord line is unchanged
    const single = one('[G]Alone');
    expect(spaceLine(single, 0, 1)).toBe(single);
  });

  it('leading spaces survive ChordPro saving, re-reading and the importer', () => {
    const s = one('   Indented words\n[D]  [G]Amazing');
    const cp = songToChordPro(s);
    expect(cp).toContain('\n   Indented words\n');
    expect(cp).toContain('\n[D]  [G]Amazing');
    const again = parseChordPro(cp);
    expect(lineWords(again.lines[0])).toBe('   Indented words');
    expect(lyric(again, 1)).toBe('[D]  [G]Amazing');
    const imported = importSongText(cp);
    expect(songToChordPro(imported.song)).toBe(cp);
  });
});

describe('editing the words under the chords', () => {
  const one = (src: string) => parseChordPro('{title: T}\n' + src);

  it('keeps chords on their syllables when words are added or changed', () => {
    const s = one('[G]Amazing [D]grace how [C]sweet');
    expect(lyric(setLineWords(s, 0, 'Amazing grace, how very sweet'), 0)).toBe('[G]Amazing [D]grace, how very [C]sweet');
    expect(lyric(setLineWords(s, 0, 'Amazing love how sweet'), 0)).toBe('[G]Amazing [D]love how [C]sweet'); // replaced word: chord moves to the new word
    expect(lyric(setLineWords(s, 0, 'Oh amazing grace how sweet'), 0)).toBe('Oh [G]amazing [D]grace how [C]sweet');
  });

  it('works by character for Chinese lyrics and keeps lengths', () => {
    const s = one('{x_beats: 2 4}\n[G]奇异恩典[D]何等甘甜');
    const r = setLineWords(s, 0, '奇异恩典真是何等甘甜');
    expect(lyric(r, 0)).toBe('[G]奇异恩典真是[D]何等甘甜');
    const l = r.lines[0];
    expect(l.type === 'lyric' && l.beats).toEqual([2, 4]);
  });

  it('keeps leading spaces typed in front, and a chord in front of the words stays in front', () => {
    const s = one('[D] [G]Amazing grace');
    expect(lyric(setLineWords(s, 0, ' Amazing grace!'), 0)).toBe('[D] [G]Amazing grace!');
    expect(lyric(setLineWords(one('Hello'), 0, '   Hello'), 0)).toBe('   Hello');
  });

  it('a chord whose words were all deleted goes to the end; [chords] typed in are read as ChordPro', () => {
    expect(lyric(setLineWords(one('Hello [C]world'), 0, 'Hello'), 0)).toBe('Hello[C]');
    expect(lyric(setLineWords(one('Hello'), 0, '[G]Hello [D]there'), 0)).toBe('[G]Hello [D]there');
  });

  it('handles emoji without splitting surrogate pairs', () => {
    const s = one('[G]🎵hello [D]world');
    expect(lyric(setLineWords(s, 0, '🎶🎵hello dear world'), 0)).toBe('🎶[G]🎵hello dear [D]world');
    const mid = one('a[G]🎵b');
    expect(lyric(setLineWords(mid, 0, 'a🎶🎵b'), 0)).toBe('a🎶[G]🎵b');
  });

  it('handles very long lines (2,500+ chars) with prefix/suffix trimming and linear fallback', () => {
    const base = 'word '.repeat(520); // 2,600 chars
    const s = one(`[G]${base}[D]end`);
    const edited = `${base}more `;
    expect(lyric(setLineWords(s, 0, `${edited}end`), 0)).toBe(`[G]${edited}[D]end`);
    // fully changed long line (> 1000 trimmed chars) falls back to linear mapping
    const replaced = 'note '.repeat(520) + 'fin';
    const res = setLineWords(s, 0, replaced);
    const l = res.lines[0];
    expect(l.type === 'lyric' && l.segments.map(x => x.text).join('')).toBe(replaced);
    expect(l.type === 'lyric' && l.segments.map(x => x.chord).filter(Boolean)).toEqual(['G', 'D']);
  });
});

describe('several lines at once', () => {
  const song = parseChordPro('[C]one\n[D]two\n[E]three\n[F]four');
  const words = (s: typeof song) => s.lines.map(l => (l.type === 'lyric' ? l.segments.map(x => x.text).join('') : ''));

  it('moves, copies and deletes them together', () => {
    expect(words(moveLines(song, 1, 2, -1))).toEqual(['two', 'three', 'one', 'four']);
    expect(words(moveLines(song, 1, 2, 1))).toEqual(['one', 'four', 'two', 'three']);
    expect(words(copyLines(song, 1, 2))).toEqual(['one', 'two', 'three', 'two', 'three', 'four']);
    expect(words(deleteLines(song, 1, 2))).toEqual(['one', 'four']);
  });

  it('does nothing past either end', () => {
    expect(moveLines(song, 0, 1, -1)).toBe(song);
    expect(moveLines(song, 2, 3, 1)).toBe(song);
  });
});

describe('making a section from selected lines', () => {
  const song = parseChordPro('{start_of_verse: Verse 1}\n[C]one\n[D]two\n[E]three\n[F]four');
  const outline = (s: typeof song) => s.lines.map(l => (l.type === 'section' ? `# ${l.label}` : l.type === 'lyric' ? l.segments.map(x => x.text).join('') : ''));

  it('heads the lines and gives the rest their old heading back', () => {
    const r = makeSection(song, 2, 3, 'Chorus');
    expect(outline(r.song)).toEqual(['# Verse 1', 'one', '# Chorus', 'two', 'three', '# Verse 1', 'four']);
    expect(r.line).toBe(2);
  });

  it('replaces a heading that would be left empty', () => {
    expect(outline(makeSection(song, 1, 4, 'Chorus').song)).toEqual(['# Chorus', 'one', 'two', 'three', 'four']);
    expect(outline(makeSection(song, 0, 2, 'Bridge').song)).toEqual(['# Bridge', 'one', 'two', '# Verse 1', 'three', 'four']);
  });
});

describe('breaking a line in two', () => {
  const base = parseChordPro('[G]Hello there [D]friend of [Em]mine');
  const text = (s: ReturnType<typeof parseChordPro>) => s.lines.map(l => (l.type === 'lyric' ? l.segments.map(x => (x.chord ? `[${x.chord}]` : '') + x.text).join('') : ''));

  it('moves the words from the cursor on, with their chords, to a new line', () => {
    const r = splitLineAt(base, 0, 12);
    expect(text(r.song)).toEqual(['[G]Hello there', '[D]friend of [Em]mine']);
    expect(r.line).toBe(1);
  });

  it('never breaks inside a word: the whole word goes down with its chord', () => {
    const mid = parseChordPro('[G]Joyful and tri[C]umphant now');
    const r = splitLineAt(mid, 0, 15); // the chord is on "um"
    expect(text(r.song)).toEqual(['[G]Joyful and', 'tri[C]umphant now']);
    expect(splitLineAt(parseChordPro('[G]Hel[D]lo'), 0, 4).line).toBe(-1); // one word: nothing to break
  });

  it('does nothing at the very start or end', () => {
    expect(splitLineAt(base, 0, 0).line).toBe(-1);
    expect(splitLineAt(base, 0, 100).line).toBe(-1);
  });

  it('joins them back, and keeps chord lengths', () => {
    const r = splitLineAt(base, 0, 12);
    expect(text(joinLines(r.song, 0))).toEqual(['[G]Hello there [D]friend of [Em]mine']);
  });
});
