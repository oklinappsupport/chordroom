import { describe, expect, it } from 'vitest';
import {
  importSongText, isChordLine, mergeChordLine, parseChordPro, songToChordPro, songInKey,
  enharmonicKey, transposeChord, transposeKey, setlistToChordPro, splitSongs,
  chordNotes, buildTimeline, timelineFrom, beatsPerBar, parseTempo, gridPlayOrder, parseGridText,
  setBeatsAt, setChordAt, insertChordAt, removeChordAt, packFlow, viewLanguage } from '../src/engine';

const AMAZING = [
  'Amazing Grace',
  'Key: G',
  '',
  'Verse 1',
  'G              D',
  'Amazing grace, how sweet the sound',
  'G' + ' '.repeat(19) + 'C    G',
  'That saved a wretch like me',
  '',
  'Chorus',
  'G                D',
  'I once was lost, but now am found',
  'G' + ' '.repeat(18) + 'C' + ' '.repeat(8) + 'G',
  'Was blind, but now I see',
].join('\n');

describe('chords', () => {
  it('recognises common chords', () => {
    for (const c of ['G', 'Am', 'F#m7', 'Bb', 'Csus4', 'Dsus', 'Gmaj7', 'Em7b5', 'C/E', 'D/F#', 'Bdim', 'Caug', 'C+', 'G7', 'Cadd9', 'C(add9)', 'Ab2', 'E7#9', 'A2/C#'])
      expect(isChordLine(c), c).toBe(true);
  });
  it('does not treat lyrics as chords', () => {
    for (const l of ['Amazing grace', 'A wretch like me', 'Bad day', 'Add to me', 'Be still', 'Cause I am yours', 'Am I'])
      expect(isChordLine(l), l).toBe(false);
  });
  it('accepts bar lines and repeats on chord lines', () => {
    expect(isChordLine('| G  D | Em  C |  x2')).toBe(true);
  });
  it('transposes', () => {
    expect(transposeChord('G', 2)).toBe('A');
    expect(transposeChord('D/F#', 2)).toBe('E/G#');
    expect(transposeChord('Em7', 3, true)).toBe('Gm7');
    expect(transposeChord('C', 1, true)).toBe('Db');
    expect(transposeChord('Bb', 2)).toBe('C');
    expect(transposeChord('Csus4', -1)).toBe('Bsus4');
    expect(transposeKey('G', 3)).toBe('Bb');
    expect(transposeKey('G', 11)).toBe('F#');
    expect(transposeKey('Em', 1)).toBe('Fm');
    expect(transposeKey('E', 2)).toBe('F#');
  });
});

describe('chord-over-lyric import', () => {
  it('merges chords into lyrics at the right columns', () => {
    const segs = mergeChordLine('G              D', 'Amazing grace, how sweet the sound');
    expect(segs).toEqual([
      { chord: 'G', text: 'Amazing grace, ' },
      { chord: 'D', text: 'how sweet the sound' },
    ]);
  });
  it('handles leading text and chords past the end of the line', () => {
    const segs = mergeChordLine('     C          G   D', 'That saved');
    expect(segs.map(s => s.chord)).toEqual([null, 'C', 'G', 'D']);
    expect(segs[0].text).toBe('That ');
  });
  it('handles CJK double-width lyrics', () => {
    // each Chinese character is 2 columns wide in a monospace editor
    const segs = mergeChordLine('G       D', '奇异恩典何等甘甜');
    expect(segs).toEqual([{ chord: 'G', text: '奇异恩典' }, { chord: 'D', text: '何等甘甜' }]);
  });
  it('imports a full sheet with title, key and sections', () => {
    const r = importSongText(AMAZING);
    expect(r.format).toBe('chords-over-lyrics');
    expect(r.song.title).toBe('Amazing Grace');
    expect(r.song.key).toBe('G');
    expect(r.song.lines.filter(l => l.type === 'section').map(l => (l as any).label)).toEqual(['Verse 1', 'Chorus']);
    const cp = songToChordPro(r.song);
    expect(cp).toContain('{title: Amazing Grace}');
    expect(cp).toContain('{start_of_verse: Verse 1}');
    expect(cp).toContain('[G]Amazing grace, [D]how sweet the sound');
    expect(cp).toContain('[G]That saved a wretch [C]like [G]me');
    expect(cp).toContain('[G]Was blind, but now [C]I see [G]');
    expect(cp).toContain('{start_of_chorus: Chorus}');
  });
  it('treats section headings with chords as instrumental lines', () => {
    const r = importSongText('Song\nIntro: G  D  Em  C\n\nVerse\nG\nHello');
    expect(r.song.lines[0]).toEqual({ type: 'section', label: 'Intro' });
    expect(r.song.lines[1].type).toBe('lyric');
    expect(songToChordPro(r.song)).toContain('[G] [D] [Em] [C]');
  });
  it('guesses the key from the first chord when missing, with a warning', () => {
    const r = importSongText('Song\nEm   C\nHello world');
    expect(r.song.key).toBe('Em');
    expect(r.warnings.length).toBe(1);
  });
  it('round-trips ChordPro input unchanged in meaning', () => {
    const r1 = importSongText(AMAZING);
    const cp = songToChordPro(r1.song);
    const r2 = importSongText(cp);
    expect(r2.format).toBe('chordpro');
    expect(songToChordPro(r2.song)).toBe(cp);
  });
  it('splits multiple songs', () => {
    expect(splitSongs('A\nG\nx\n---\nB\nC\ny')).toHaveLength(2);
  });
});

describe('real-world imports', () => {
  it('reads parenthesised chords over CJK lyrics', () => {
    const text = 'Song\nA     (F#m)    B7      Esus\n也承        認 你 是 主';
    expect(isChordLine('A     (F#m)    B7      Esus')).toBe(true);
    const r = importSongText(text);
    const lyric = r.song.lines.find(l => l.type === 'lyric');
    expect(lyric && lyric.type === 'lyric' && lyric.segments.map(s => s.chord).filter(Boolean)).toEqual(['A', '(F#m)', 'B7', 'Esus']);
    expect(songToChordPro(r.song)).toContain('[A]也承');
    expect(r.notes.some(n => n.kind === 'lyrics' && n.text.startsWith('也承'))).toBe(true);
  });
  it('transposes parenthesised chords and keeps the parentheses', () => {
    expect(transposeChord('(F#m)', 2)).toBe('(G#m)');
    expect(transposeChord('(D/F#)', 2)).toBe('(E/G#)');
  });
  it('offers enharmonic key swaps and respells G# ↔ Ab and F#m ↔ Gbm', () => {
    expect(enharmonicKey('G#')).toBe('Ab');
    expect(enharmonicKey('Ab')).toBe('G#');
    expect(enharmonicKey('F#m')).toBe('Gbm');
    expect(enharmonicKey('G')).toBeNull();
    const s = parseChordPro('{title: T}\n{key: G#}\n[G#]One [C#]two [D#]three [G#/C]four');
    const ab = songInKey(s, 'Ab');
    expect(ab.key).toBe('Ab');
    expect(songToChordPro(ab)).toContain('[Ab]One [Db]two [Eb]three [Ab/C]four');
    const sm = parseChordPro('{title: T}\n{key: F#m}\n[F#m]One [C#7]two');
    const gbm = songInKey(sm, 'Gbm');
    expect(songToChordPro(gbm)).toContain('[Gbm]One [Db7]two');
  });
  it('does not read parenthesised lyric words as chords', () => {
    for (const l of ['(and)', '(Be still)', '(Oh)', '(add9)', '(A friend)']) expect(isChordLine(l), l).toBe(false);
  });
  it('imports multi-chord optional groups in parentheses as individual optional chords', () => {
    const line = 'A/F#   (Am/F# Bm/G# Cm/A)';
    expect(isChordLine(line)).toBe(true);
    const r = importSongText(['Song', line, '祂掌管明天'].join('\n'));
    const lyric = r.song.lines.find(l => l.type === 'lyric');
    expect(lyric && lyric.type === 'lyric' && lyric.segments.map(s => s.chord).filter(Boolean)).toEqual([
      'A/F#', '(Am/F#)', '(Bm/G#)', '(Cm/A)',
    ]);
    // Also handles non-slash chords ending with ')' and chords with internal parens like C(add9) / Cm(maj7).
    expect(mergeChordLine('(Am G)', 'la la').map(s => s.chord)).toEqual(['(Am)', '(G)']);
    expect(mergeChordLine('(C(add9) Cm(maj7))', 'la la').map(s => s.chord)).toEqual(['(C(add9))', '(Cm(maj7))']);
    // Spaced parentheses too.
    expect(mergeChordLine('( Am/F# Bm/G# )', 'la la').map(s => s.chord).filter(Boolean)).toEqual(['(Am/F#)', '(Bm/G#)']);
    // Round-trips cleanly in ChordPro.
    expect(songToChordPro(r.song)).toContain('[(Am/F#)]');
    expect(songToChordPro(r.song)).toContain('[(Bm/G#)]');
    expect(songToChordPro(r.song)).toContain('[(Cm/A)]');
  });

  it('imports comma-separated optional chords with Chinese key-change cues like (C/Bb, 升F)', () => {
    expect(isChordLine('(C/Bb, 升F)')).toBe(true);
    expect(isChordLine('G   (C/Bb, 升F)')).toBe(true);
    expect(isChordLine('(A/G, 降Eb)')).toBe(true);
    expect(isChordLine('(Am, 升key)')).toBe(true);
    // Chord-only line keeps (C/Bb) as a chord and keeps 升F visible.
    const r = importSongText(['Song', '(C/Bb, 升F)'].join('\n'));
    const l = r.song.lines.find(x => x.type === 'lyric');
    expect(l && l.type === 'lyric' && l.segments.map(s => s.chord).filter(Boolean)).toEqual(['(C/Bb)']);
    expect(songToChordPro(r.song)).toContain('[(C/Bb)]');
    expect(songToChordPro(r.song)).toContain('升F');
    // Over lyrics, keeps both the optional chord and the key-change cue.
    const segs = mergeChordLine('(C/Bb, 升F)', '直到永遠');
    expect(segs.map(s => s.chord).filter(Boolean)).toEqual(['(C/Bb)']);
    expect(segs.map(s => s.text).join('')).toContain('升F');
  });

  it('handles glued closing-paren chords, walk notes, tail cues, and vertical CJK pastes', () => {
    expect(isChordLine('E2  (B/D#   C#m7 C#m7/B          D)B')).toBe(true);
    expect(mergeChordLine('E2  (B/D#   C#m7 C#m7/B          D)B', '因祂活著 不再懼怕').map(s => s.chord).filter(Boolean))
      .toEqual(['E2', '(B/D#)', '(C#m7)', '(C#m7/B)', '(D)', 'B']);
    expect(isChordLine('E  2b 2 3  (D/E   E)')).toBe(true);
    expect(isChordLine('C#m  F# (tail 1)')).toBe(true);
    const sample = [
      '因', '祂', 'B', '活', '著', 'Emaj7', '',
      '我', '能', '面', '對', '明', '天', 'Amaj7', '',
      'E2  (B/D#   C#m7 C#m7/B          D)B',
      '因祂活著                                     不再懼怕',
      'E  2b 2 3  (D/E   E)',
      '我深知道',
      'C#m  F# (tail 1)',
      '(tail 2)',
    ].join('\n');
    const cp = songToChordPro(importSongText(sample).song);
    expect(cp).toContain('因祂[B]活著[Emaj7]');
    expect(cp).toContain('我能面對明天[Amaj7]');
    expect(cp).toContain('[(B/D#)]');
    expect(cp).toContain('[(D)]');
    expect(cp).toContain('[B]');
    expect(cp).toContain('[E]我深知道');
    expect(cp).toContain('(2b 2 3)');
    expect(cp).toContain('[C#m] [F#] (tail 1)');
    expect(cp).toContain('\n(tail 2)');
  });
  it('reads intro bar lines with // repeat marks', () => {
    const text = 'Song\nIntro\n| A // | Asus A | // | Asus A |\n\nVerse 1\nA\nHello there';
    expect(isChordLine('| A // | Asus A | // | Asus A |')).toBe(true);
    expect(isChordLine('|A|Asus|')).toBe(true);
    const r = importSongText(text);
    expect(r.song.lines[0]).toEqual({ type: 'section', label: 'Intro' });
    expect(songToChordPro(r.song)).toContain('| [A] // | [Asus] [A] | // | [Asus] [A] |');
    expect(r.song.lines.filter(l => l.type === 'section').map(l => (l as any).label)).toEqual(['Intro', 'Verse 1']);
  });
  it('joins worshiptogether-style stacked chord/lyric fragments into one line', () => {
    const text = 'Verse 1\n A \nI\'ve heard a \nAsus \nthousand \nA \nstories\n';
    const r = importSongText(text);
    const lyrics = r.song.lines.filter(l => l.type === 'lyric');
    expect(lyrics).toHaveLength(1);
    expect(songToChordPro(r.song)).toContain("[A]I've heard a [Asus]thousand [A]stories");
    expect(r.warnings.some(w => /joined/i.test(w))).toBe(false);
  });
  it('converts a leftover chords-over-lyrics pair inside a ChordPro song, without a warning', () => {
    const text = [
      '{title: 因你聖名我們敬拜 (E)}', '{key: E}', '', '{start_of_verse: Verse}',
      '[E]耶穌 因你聖[G#7add9]名 我 們敬拜 [C#m] [E/B]',
      'A     (F#m)    B7      Esus', '也承        認 你 是 主',
      '{end_of_verse}',
    ].join('\n');
    const r = importSongText(text);
    expect(r.format).toBe('chordpro');
    const cp = songToChordPro(r.song);
    expect(cp).toContain('[E]耶穌 因你聖[G#7add9]名');
    expect(cp).toContain('[A]也承');
    expect(cp).toContain('[(F#m)]');
    expect(cp).not.toContain('Esus\n也承');
    expect(r.warnings).toHaveLength(0);
    expect(r.notes.some(n => n.warning)).toBe(false);
  });
  it('leaves single-word lines alone inside ChordPro', () => {
    const r = importSongText('{title: T}\n[G]Hello [D]world\nA\nstory [C]time');
    expect(r.warnings).toHaveLength(0);
    expect(songToChordPro(r.song)).toContain('\nA\n');
  });
  it('keeps stacked chord/lyric pairs separate when lines start a new phrase', () => {
    const r = importSongText('Song\nG\nAmazing grace\nC\nHow sweet the sound\nG\nThat saved me');
    expect(r.song.lines.filter(l => l.type === 'lyric')).toHaveLength(3);
  });
  it('does not join across punctuation', () => {
    const r = importSongText('Song\nG\nAmazing grace,\nC\nhow sweet the sound');
    expect(r.song.lines.filter(l => l.type === 'lyric')).toHaveLength(2);
  });
});

describe('playback', () => {
  const pcs = (c: string) => (chordNotes(c)?.notes ?? []).map(n => n % 12).sort((a, b) => a - b);
  it('spells chords as notes', () => {
    expect(pcs('C')).toEqual([0, 4, 7]);
    expect(pcs('Am')).toEqual([0, 4, 9]);
    expect(pcs('G7')).toEqual([2, 5, 7, 11]);
    expect(pcs('Dsus')).toEqual([2, 7, 9]);
    expect(pcs('Esus')).toEqual([4, 9, 11]);
    expect(pcs('Cmaj7')).toEqual([0, 4, 7, 11]);
    expect(pcs('Bdim')).toEqual([2, 5, 11]);
    expect(pcs('C+')).toEqual([0, 4, 8]);
    expect(pcs('Cadd9')).toEqual([0, 2, 4, 7]);
    expect(pcs('(F#m)')).toEqual([1, 6, 9]);
    expect(pcs('G#7add9')).toEqual([0, 3, 6, 8, 10]); // G# C D# F# A#
  });
  it('spells extended, suspended, altered and uppercase-M chords accurately', () => {
    expect(pcs('E7#9')).toEqual([2, 4, 7, 8, 11]);     // no natural 9 (F# = 6)
    expect(pcs('E7b9')).toEqual([2, 4, 5, 8, 11]);     // no natural 9 (F# = 6)
    expect(pcs('Cmaj7#11')).toEqual([0, 4, 6, 7, 11]); // #11 (6), no natural 11 (5)
    expect(pcs('Csus#11')).toEqual([0, 5, 6, 7]);      // no dominant b7 (10)
    expect(pcs('C7b13')).toEqual([0, 4, 7, 8, 10]);    // b13 (8), no natural 13 (9)
    expect(pcs('C69')).toEqual([0, 2, 4, 7, 9]);       // major 6 (9), no dominant b7 (10)
    expect(pcs('CM9')).toEqual([0, 2, 4, 7, 11]);      // major 7 (11)
    expect(pcs('CM11')).toEqual([0, 4, 5, 7, 11]);
    expect(pcs('CM13')).toEqual([0, 4, 7, 9, 11]);
    expect(pcs('C7alt')).toEqual([0, 1, 4, 8, 10]);    // altered: b9 (1) and #5/b13 (8)
    expect(pcs('Am7')).toEqual([0, 4, 7, 9]);          // A C E G
    expect(pcs('Am9')).toEqual([0, 4, 7, 9, 11]);      // A C E G B
  });
  it('repeats the requested number of passes when a 1st ending has repeatEnd >= 3', () => {
    const g = { label: 'Intro', kind: 'intro' as const, time: '4/4' as const, bars: parseGridText('|: G . . . | 1. D . . . :|x3 | 2. A . . . |', '4/4').bars };
    expect(gridPlayOrder(g)).toEqual([0, 1, 0, 1, 0, 2]);
  });
  it('puts the slash bass in the bass and keeps chord tones above it', () => {
    const n = chordNotes('E/G#')!;
    expect(n.bass % 12).toBe(8);
    expect(Math.min(...n.notes)).toBeGreaterThan(n.bass);
    expect(chordNotes('Xyz')).toBeNull();
  });
  it('reads time signatures and tempo', () => {
    expect(beatsPerBar('3/4')).toBe(3);
    expect(beatsPerBar('6/8')).toBe(2);
    expect(beatsPerBar('12/8')).toBe(4);
    expect(beatsPerBar(undefined)).toBe(4);
    expect(parseTempo('76 BPM')).toBe(76);
    expect(parseTempo('9')).toBe(40);
    expect(parseTempo(undefined, 80)).toBe(80);
  });
  it('gives each chord on a plain line one chord length', () => {
    const song = importSongText('Song\nKey: G\nVerse\nG       D\nAmazing grace\nEm      C\nhow sweet').song;
    const tl = buildTimeline(song, 4, 4);
    expect(tl.events.map(e => [e.chord, e.start, e.beats])).toEqual([['G', 0, 4], ['D', 4, 4], ['Em', 8, 4], ['C', 12, 4]]);
    expect(tl.totalBeats).toBe(16);
    expect(buildTimeline(song, 4, 2).totalBeats).toBe(8);
  });
  it('reads bar lines: chords share a bar, "//" holds, an empty "/" bar repeats', () => {
    const song = importSongText('Song\nIntro\n| A // | Asus A | // | Asus A |').song;
    const tl = buildTimeline(song, 4, 4);
    expect(tl.events.map(e => [e.chord, e.beats])).toEqual([['A', 4], ['Asus', 2], ['A', 2], ['A', 4], ['Asus', 2], ['A', 2]]);
    expect(tl.totalBeats).toBe(16);
    expect(tl.events.map(e => e.start)).toEqual([0, 4, 6, 8, 12, 14]);
  });
});

describe('chord lengths and editing', () => {
  const cp = (s: string) => parseChordPro(s);
  const lyric = (song: ReturnType<typeof parseChordPro>, i: number) => song.lines[i] as Extract<ReturnType<typeof parseChordPro>['lines'][number], { type: 'lyric' }>;

  it('stores chord lengths as an x_beats directive and reads them back', () => {
    const song = cp('{title: T}\n{x_beats: 4 2 2}\n[G]Hello [D]there [C]you\n[Em]plain line');
    expect(lyric(song, 0).beats).toEqual([4, 2, 2]);
    expect(lyric(song, 1).beats).toBeUndefined();
    const out = songToChordPro(song);
    expect(out).toContain('{x_beats: 4 2 2}\n[G]Hello [D]there [C]you');
    expect(parseChordPro(out).lines[0]).toEqual(song.lines[0]);
  });
  it('keeps chord lengths when transposing', () => {
    const song = cp('{key: G}\n{x_beats: 8 4}\n[G]Hello [D]there');
    const up = songInKey(song, 'A');
    expect(lyric(up, 0).beats).toEqual([8, 4]);
    expect(songToChordPro(up)).toContain('{x_beats: 8 4}');
  });
  it('plays explicit lengths in preference to bars and the default', () => {
    const song = cp('{x_beats: 8 2 2}\n[G]Hello [D]there [C]you\n[Em]plain [Am]line');
    const tl = buildTimeline(song, 4, 4);
    expect(tl.events.map(e => [e.chord, e.start, e.beats])).toEqual([['G', 0, 8], ['D', 8, 2], ['C', 10, 2], ['Em', 12, 4], ['Am', 16, 4]]);
  });
  it('sets a chord length, filling the others with the default', () => {
    const s = setBeatsAt(cp('[G]Hello [D]there [C]you'), 0, 1, 2, 4); // the D
    expect(lyric(s, 0).beats).toEqual([4, 2, 4]);
    expect(setBeatsAt(s, 0, 2, 999, 4).lines[0]).toMatchObject({ beats: [4, 2, 32] }); // the C, clamped to 32
  });
  it('renames a chord and refuses an invalid name', () => {
    const song = cp('[G]Hello [D]there');
    expect(songToChordPro(setChordAt(song, 0, 1, 'Dsus'))).toContain('[G]Hello [Dsus]there');
    expect(setChordAt(song, 0, 1, 'hello')).toBe(song);
  });
  it('adds a chord in the middle of a word run and keeps the words intact', () => {
    const song = cp('[G]Amazing grace how sweet');
    const added = insertChordAt(song, 0, 0, 'Amazing grace '.length, 'D');
    expect(songToChordPro(added)).toContain('[G]Amazing grace [D]how sweet');
    const lead = insertChordAt(cp('Plain words here'), 0, 0, 0, 'E');
    expect(songToChordPro(lead)).toContain('[E]Plain words here');
    const mid = insertChordAt(cp('Plain words here'), 0, 0, 6, 'E');
    expect(songToChordPro(mid)).toContain('Plain [E]words here');
  });
  it('inserts a chord into existing lengths at the right place', () => {
    const song = cp('{x_beats: 4 2}\n[G]Amazing grace [C]how');
    const added = insertChordAt(song, 0, 0, 'Amazing '.length, 'D', 3);
    expect(songToChordPro(added)).toContain('[G]Amazing [D]grace [C]how');
    expect(lyric(added, 0).beats).toEqual([4, 3, 2]);
  });
  it('removes a chord, joins its words to the previous piece and drops its length', () => {
    const song = cp('{x_beats: 4 2 2}\n[G]Hello [D]there [C]you');
    const r = removeChordAt(song, 0, 1);
    expect(songToChordPro(r)).toContain('[G]Hello there [C]you');
    expect(lyric(r, 0).beats).toEqual([4, 2]);
    const first = removeChordAt(cp('[G]Hello [D]there'), 0, 0);
    expect(songToChordPro(first)).toContain('Hello [D]there');
  });
});

describe('print flow layout', () => {
  const s = (height: number, breaks: number[] = [], newColumn = false) => ({ height, breaks, newColumn });
  const shape = (r: ReturnType<typeof packFlow>) => r.pages.map(p => p.map(c => c.map(f => f.song)));

  it('puts as many whole songs in a column as fit (2 short in one column, the next in the next)', () => {
    const r = packFlow([s(100), s(100), s(100)], 250, 2, 10, false);
    expect(shape(r)).toEqual([[[0, 1], [2]]]);
    expect(r.overflow).toEqual([]);
  });
  it('gives a tall song a column of its own and starts the next song after it', () => {
    const r = packFlow([s(240), s(100), s(100)], 250, 2, 10, false);
    expect(shape(r)).toEqual([[[0], [1, 2]]]);
  });
  it('moves on to a new page when the columns are full', () => {
    const r = packFlow([s(200), s(200), s(200)], 250, 2, 10, false);
    expect(shape(r)).toEqual([[[0], [1]], [[2]]]);
  });
  it('splits a long song at a line break and continues in the next column', () => {
    const r = packFlow([s(400, [100, 200, 300])], 250, 2, 10, true);
    expect(r.pages[0][0]).toEqual([{ song: 0, from: 0, to: 200 }]);
    expect(r.pages[0][1]).toEqual([{ song: 0, from: 200, to: 400 }]);
  });
  it('fills the rest of a column with the start of the next song when splitting is on', () => {
    const r = packFlow([s(150), s(300, [60, 120, 180, 240])], 250, 2, 10, true, 50);
    expect(r.pages[0][0].map(f => [f.song, f.from, f.to])).toEqual([[0, 0, 150], [1, 0, 60]]);
    expect(r.pages[0][1].map(f => [f.song, f.from, f.to])).toEqual([[1, 60, 300]]);
  });
  it('does not leave a tiny piece at the bottom of a column', () => {
    const r = packFlow([s(200), s(300, [30, 150])], 250, 2, 10, true, 80);
    // only 30 would fit under song 0, so song 1 starts in the next column instead (and, being taller than a column, runs on)
    expect(r.pages[0][0].map(f => f.song)).toEqual([0]);
    expect(r.pages[0][1].map(f => [f.song, f.from, f.to])).toEqual([[1, 0, 150]]);
    expect(r.pages[1][0].map(f => [f.song, f.from, f.to])).toEqual([[1, 150, 300]]);
  });
  it('can start a song in a new column on request', () => {
    const r = packFlow([s(50), s(50, [], true), s(50)], 250, 2, 10, false);
    expect(shape(r)).toEqual([[[0], [1, 2]]]);
  });
  it('clips and reports a song that cannot fit a whole column and may not be split', () => {
    const r = packFlow([s(500), s(50)], 250, 2, 10, false);
    expect(r.overflow).toEqual([0]);
    expect(r.pages[0][0][0].overflow).toBe(true);
    expect(r.pages[0][1].map(f => f.song)).toEqual([1]);
  });
  it('handles no songs', () => {
    expect(packFlow([], 250, 2, 10, true).pages).toEqual([]);
  });
  it('spreads a long song evenly over 2 columns and lets the next song fill under its last piece', () => {
    const r = packFlow([{ height: 400, breaks: [100, 190, 210, 300], span: 2 }, s(100)], 500, 2, 10, false);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0][0].map(f => [f.song, f.from, f.to])).toEqual([[0, 0, 190]]); // 190 is the break nearest the middle (200)
    expect(r.pages[0][1].map(f => [f.song, f.from, f.to])).toEqual([[0, 190, 400], [1, 0, 100]]);
  });
  it('starts a spanned song on a page with enough columns left', () => {
    const r = packFlow([s(50), { height: 300, breaks: [150], span: 2 }], 500, 2, 10, false);
    expect(shape(r)).toEqual([[[0], []], [[1], [1]]]); // page 1 ends early: 1 column left is not enough for 2
  });
  it('spreads over 3 columns', () => {
    const r = packFlow([{ height: 300, breaks: [100, 200], span: 3 }], 500, 3, 10, false);
    expect(r.pages[0].map(c => c.map(f => [f.from, f.to]))).toEqual([[[0, 100]], [[100, 200]], [[200, 300]]]);
  });
  it('ignores a span the song cannot be cut for, or that asks for more columns than the page has', () => {
    expect(shape(packFlow([{ height: 300, breaks: [], span: 2 }], 500, 2, 10, false))).toEqual([[[0]]]);
    expect(packFlow([{ height: 300, breaks: [100, 200], span: 3 }], 500, 2, 10, false).pages[0]).toHaveLength(2);
  });
});

describe('ChordPro', () => {
  it('parses directives, sections and inline chords', () => {
    const s = parseChordPro('{t: Test}\n{key: D}\n{soc}\n[D]Hal[A]le[Bm]lujah\n{eoc}\n{c: Repeat}');
    expect(s.title).toBe('Test');
    expect(s.key).toBe('D');
    expect(s.lines[0]).toEqual({ type: 'section', label: 'Chorus' });
    expect(s.lines[1]).toEqual({ type: 'lyric', segments: [{ chord: 'D', text: 'Hal' }, { chord: 'A', text: 'le' }, { chord: 'Bm', text: 'lujah' }] });
    expect(s.lines[2]).toEqual({ type: 'comment', text: 'Repeat' });
  });
  it('transposes a whole song into a target key with correct spelling', () => {
    const song = importSongText(AMAZING).song;
    const bb = songInKey(song, 'Bb');
    expect(bb.key).toBe('Bb');
    const cp = songToChordPro(bb);
    expect(cp).toContain('[Bb]Amazing grace, [F]how');
    expect(cp).toContain('[Eb]like');
    expect(songToChordPro(songInKey(song, 'A'))).toContain('[A]Amazing grace, [E]how');
  });
  it('exports a setlist with new_song separators', () => {
    const s = importSongText(AMAZING).song;
    const out = setlistToChordPro([s, s]);
    expect(out.match(/\{new_song\}/g)).toHaveLength(1);
  });
});

describe('section headings are never chords', () => {
  const labels = (r: ReturnType<typeof importSongText>) => r.song.lines.flatMap(l => (l.type === 'section' ? [l.label] : []));
  const chords = (r: ReturnType<typeof importSongText>) => r.song.lines.flatMap(l => (l.type === 'lyric' ? l.segments.flatMap(s => (s.chord ? [s.chord] : [])) : []));

  it('a chords-over-lyrics sheet with bracketed headings is not mistaken for ChordPro', () => {
    const r = importSongText(['Song', '[Intro]', 'G  D', '', '[Chorus]', 'G      C', 'Hello world', '', '[Bridge]', 'D   Em', 'Sing again', '', '[Chorus]', 'G', 'Hello'].join('\n'));
    expect(r.format).toBe('chords-over-lyrics');
    expect(labels(r)).toEqual(['Intro', 'Chorus', 'Bridge', 'Chorus']);
    expect(chords(r)).not.toContain('Chorus');
  });
  it('in a ChordPro song, bracketed and plain headings become sections', () => {
    const r = importSongText(['{title: T}', '[Verse 1]', '[G]Hello [D]world', 'Verse 2', '[C]Sing', '【副歌】', '[Intro] [G] [D]'].join('\n'));
    expect(labels(r)).toEqual(['Verse 1', 'Verse 2', '副歌', 'Intro']);
    expect(chords(r)).toEqual(['G', 'D', 'C', 'G', 'D']);
    expect(r.warnings).toHaveLength(0);
  });
  it('a saved song that had a heading read as a chord is now shown with a section', () => {
    const song = parseChordPro(['{title: T}', '[Chorus]', '[G]Hello'].join('\n'));
    expect(song.lines[0]).toEqual({ type: 'section', label: 'Chorus' });
    expect(song.lines).toHaveLength(2);
  });
});

describe('song information vs lyrics that start with the same word', () => {
  it('keeps mid-song lines starting with By / Time / Key as lyrics, with their chords', () => {
    for (const lyric of ['By the old stone wall we go', 'Time after time we go', 'Tempo of the rain', 'By-and-by we go', 'Bye bye old friend']) {
      const r = importSongText(['Verse 1', 'G      D', lyric].join('\n'));
      expect(r.song.artist).toBeUndefined();
      const line = r.song.lines.find(l => l.type === 'lyric');
      expect(line?.type === 'lyric' && line.segments.map(s => s.text).join('').trim()).toBe(lyric);
    }
  });

  it('still reads the header', () => {
    const r = importSongText(['Title: Test', 'By Jane Doe', 'Key G', 'Tempo 72', 'Time 3/4', 'Capo 2', '', 'Verse 1', 'G', 'la la'].join('\n'));
    expect([r.song.artist, r.song.key, r.song.tempo, r.song.time, String(r.song.capo)]).toEqual(['Jane Doe', 'G', '72', '3/4', '2']);
  });
});

describe('chord lines that lost their spacing', () => {
  const chordsAt = (chords: string, lyric: string) => {
    const r = importSongText(['Verse 1', chords, lyric].join('\n'));
    const line = r.song.lines.find(l => l.type === 'lyric');
    const segs = line?.type === 'lyric' ? line.segments : [];
    return { warnings: r.warnings, segs: segs.filter(s => s.chord).map(s => [s.chord, s.text.trim().split(' ')[0]]) };
  };

  it('spreads them along the line, on the start of phrases where there is one nearby', () => {
    const r = chordsAt('D G A D', 'Over the green hill we walked Under the wide sky we sang');
    expect(r.segs.map(s => s[0])).toEqual(['D', 'G', 'A', 'D']);
    expect(r.segs[0][1]).toBe('Over');
    expect(r.segs[2][1]).toBe('Under');
    expect(r.warnings.join()).toContain('lost their spacing');
  });

  it('works on Chinese lyrics', () => {
    const r = importSongText(['Verse 1', 'C G', '一二三四五六七八'].join('\n'));
    const line = r.song.lines.find(l => l.type === 'lyric');
    expect(line?.type === 'lyric' && line.segments.map(s => s.text)).toEqual(['一二三四', '五六七八']);
  });

  it('leaves spaced chord lines and short lyrics exactly where they are', () => {
    expect(chordsAt('D  G', 'Over the green hill we walked').warnings.join()).not.toContain('spacing');
    expect(chordsAt('D G', 'Oh yes').warnings.join()).not.toContain('spacing');
  });
});


describe('play from a line', () => {
  const t = buildTimeline(importSongText('[C]one [G]two\njust words\n[D]three\n[E]four').song, 4, 4);

  it('starts at that line, with the count beginning again at 0', () => {
    const part = timelineFrom(t, 2);
    expect(part.events.map(e => [e.chord, e.start])).toEqual([['D', 0], ['E', 4]]);
    expect(part.totalBeats).toBe(8);
  });

  it('goes to the next chord from a line without one, and is empty past the last', () => {
    expect(timelineFrom(t, 1).events[0].chord).toBe('D');
    expect(timelineFrom(t, 9).events).toEqual([]);
  });
});

describe('single-spaced chords over Chinese words', () => {
  it('are spread along the phrases, not stacked on neighbouring characters', () => {
    const r = importSongText('Eb Bb/D Cm Eb/Bb Ab Bb7\n你是榮耀的君王， 你是和平之主，');
    const line = r.song.lines.find(l => l.type === 'lyric');
    const segs = line?.type === 'lyric' ? line.segments : [];
    expect(segs.flatMap(s => (s.chord ? [s.chord] : []))).toEqual(['Eb', 'Bb/D', 'Cm', 'Eb/Bb', 'Ab', 'Bb7']);
    for (const s of segs) expect(Array.from(s.text.trim()).length).toBeGreaterThanOrEqual(2);
    expect(segs.find(s => s.chord === 'Eb/Bb')?.text.startsWith('你是')).toBe(true); // the second phrase starts on its own chord
    expect(r.warnings.some(w => /spread/.test(w))).toBe(true);
  });
});

describe('two languages copied one chord at a time', () => {
  const text = 'O\n齊\nF\nCome All Ye\n來， 忠信\nC\nFaithful\n聖徒，\nF\nJoyful\n大家\nBb\nand\n喜樂\nC\ntriumphant,\n盈盈\n';

  it('joins into one English line over one Chinese line', () => {
    const r = importSongText(text);
    const out = songToChordPro(r.song);
    expect(out).toContain('O [F]Come All Ye [C]Faithful [F]Joyful [Bb]and [C]triumphant,');
    expect(out).toContain('齊[F]來， 忠信[C]聖徒，[F]大家[Bb]喜樂[C]盈盈');
    expect(r.song.title).toBe('Untitled');
  });

  it('shows the chords once when both languages are shown', () => {
    const lines = viewLanguage(importSongText(text).song, 'both').lines;
    expect(lines).toHaveLength(1);
    expect(lines[0].type === 'lyric' && lines[0].segments.map(s => s.chord ?? '').join(' ').trim()).toBe('F C F Bb C');
  });

  it('keeps a title above it', () => {
    expect(importSongText('Adeste Fideles\n' + text).song.title).toBe('Adeste Fideles');
  });
});
