import { describe, expect, it } from 'vitest';
import { chordBreak, canJoinNext, joinWithNext, splitWithPartner, carryChords, chordsOnce, importSongText, insertChordAt, isBilingual, moveChord, removeChordAt, setChordAt, syncChords, viewLanguage, type Song } from '../src/engine';

const song = importSongText(['Verse 1', 'C       G', 'Over the green hill', '走過青青的山崗', 'F        C', 'Under the wide sky', '唱在遼闊天空下'].join('\n')).song;
const lines = (s: Song) => s.lines.filter(l => l.type === 'lyric').map(l => (l.type === 'lyric' ? l.segments : []));
const words = (s: Song) => lines(s).map(segs => segs.map(x => x.text).join(''));
const chords = (s: Song) => lines(s).flatMap(segs => segs.map(x => x.chord).filter(Boolean));

describe('two-language songs', () => {
  it('are recognised by their alternating scripts', () => {
    expect(isBilingual(song)).toBe(true);
    expect(isBilingual(importSongText('Verse 1\nC\nOnly English here\nand here').song)).toBe(false);
  });

  it('show both by default, or one language', () => {
    expect(words(viewLanguage(song, 'both'))).toEqual(words(viewLanguage(song, 'latin'))); // the Chinese rides underneath
    expect(words(viewLanguage(song, 'latin'))).toEqual(['Over the green hill', 'Under the wide sky']);
    expect(words(viewLanguage(song, 'cjk'))).toEqual(['走過青青的山崗', '唱在遼闊天空下']);
  });

  it('carry every chord over to the Chinese lines, in order', () => {
    expect(chords(viewLanguage(song, 'cjk'))).toEqual(chords(song));
    expect(chords(viewLanguage(song, 'latin'))).toEqual(chords(song));
  });

  it('keep lines that have no partner', () => {
    const extra = importSongText(['C', 'One two three', '一二三', 'G', 'Four five six', '四五六', 'F', 'La la la'].join('\n')).song;
    expect(words(viewLanguage(extra, 'cjk'))).toEqual(['一二三', '四五六', 'La la la']);
  });
});

describe('editing one language of two', () => {
  const full = carryChords(song, 'cjk');
  const at = (s: Song, i: number) => { const l = s.lines[i]; return l.type === 'lyric' ? l.segments : []; };
  const names = (s: Song, i: number) => at(s, i).flatMap(x => (x.chord ? [x.chord] : []));
  const first = (i: number) => at(full, i).findIndex(x => x.chord);
  const i = song.lines.findIndex(l => l.type === 'lyric'), j = i + 1;

  it('gives the edited language its own chords without changing line numbers', () => {
    expect(full.lines).toHaveLength(song.lines.length);
    expect(names(full, j)).toEqual(names(full, i));
    expect(chords(viewLanguage(full, 'both'))).toEqual(chords(song)); // still shown once
  });

  it('renames and removes on both lines', () => {
    const renamed = syncChords(full, setChordAt(full, j, first(j), 'Am'));
    expect(names(renamed, i)).toEqual(['Am', 'G']);
    const removed = syncChords(full, removeChordAt(full, i, first(i)));
    expect(names(removed, j)).toEqual(['G']);
  });

  it('keeps each line where it was put when a chord only moves', () => {
    const moved = syncChords(full, moveChord(full, { line: j, seg: first(j) }, { line: j, seg: first(j), offset: 1 }, 4).song);
    expect(at(moved, i)).toEqual(at(full, i));
    expect(at(moved, j)).not.toEqual(at(full, j));
    expect(at(viewLanguage(moved, 'cjk'), i)).toEqual(at(chordsOnce(moved, 'cjk'), j));
  });

  it('inserts 1 or 2 chords between adjacent chords on a short Chinese line without duplicating lyrics', () => {
    const tight = importSongText(['Verse 1', 'C     G', 'Over hill and sky', '一二三四', 'F     C', 'Under sun and sea', '五六七八'].join('\n')).song;
    const synced = carryChords(tight, 'cjk');
    const en = synced.lines.findIndex(l => l.type === 'lyric');
    const zh = en + 1;
    // Place C at 0 and G at 1 on the Chinese line so there is no character slot strictly between them
    const packedLines = synced.lines.slice();
    packedLines[zh] = { type: 'lyric', segments: [{ chord: 'C', text: '一' }, { chord: 'G', text: '二三四' }] };
    const base: Song = { ...synced, lines: packedLines };

    const enSeg = (s: Song) => (s.lines[en].type === 'lyric' ? s.lines[en].segments.findIndex(x => x.chord === 'C') : -1);
    const one = syncChords(base, insertChordAt(base, en, enSeg(base), 2, 'Dm'));
    expect(names(one, zh)).toEqual(['C', 'Dm', 'G']);
    expect(at(one, zh).map(x => x.text).join('').replace(/\s/g, '')).toBe('一二三四');

    const twoNext = insertChordAt(one, en, enSeg(one), 1, 'Em');
    const two = syncChords(one, twoNext);
    expect(names(two, zh)).toEqual(['C', 'Em', 'Dm', 'G']);
    expect(at(two, zh).map(x => x.text).join('').replace(/\s/g, '')).toBe('一二三四');

    // Insert 2 chords at once in a single syncChords step between adjacent chords
    const bothInserted = insertChordAt(insertChordAt(base, en, enSeg(base), 4, 'F'), en, enSeg(base), 2, 'Dm');
    const twoAtOnce = syncChords(base, bothInserted);
    expect(names(twoAtOnce, zh)).toEqual(['C', 'Dm', 'F', 'G']);
    expect(at(twoAtOnce, zh).map(x => x.text).join('').replace(/\s/g, '')).toBe('一二三四');
  });
});

describe('both languages lined up', () => {
  const view = viewLanguage(song, 'both');
  const paired = view.lines.flatMap(l => (l.type === 'lyric' && l.segments.some(s => s.under !== undefined) ? [l] : []));

  it('makes one line of each pair without losing words or chords', () => {
    expect(paired.length).toBeGreaterThanOrEqual(2);
    expect(chords(view)).toEqual(chords(song));
    const words = (s: Song) => s.lines.flatMap(l => (l.type === 'lyric' ? l.segments.flatMap(x => [x.text, x.under ?? '']) : [])).join('').replace(/\s/g, '');
    expect(Array.from(words(view)).sort()).toEqual(Array.from(words(song)).sort());
  });

  it('never breaks inside an English word', () => {
    for (const l of paired) l.segments.forEach((s, i) => {
      if (i) expect(/[a-z]$/i.test(l.segments[i - 1].text) && /^[a-z]/i.test(s.text)).toBe(false);
    });
  });

  it('does not overwrite text shift when under splits a Latin word', () => {
    const cjkLead: Song = {
      title: 'Test',
      lines: [
        { type: 'lyric', segments: [{ chord: 'C', text: '一二三' }, { chord: 'G', text: '四五六' }] },
        { type: 'lyric', segments: [{ chord: 'C', text: 'hello wor' }, { chord: 'G', text: 'ld today' }] },
        { type: 'lyric', segments: [{ chord: 'F', text: '七八九' }, { chord: 'C', text: '十' }] },
        { type: 'lyric', segments: [{ chord: 'F', text: 'singing' }, { chord: 'C', text: 'now' }] },
      ],
    };
    const stacked = viewLanguage(cjkLead, 'both');
    const first = stacked.lines[0];
    expect(first.type).toBe('lyric');
    if (first.type === 'lyric') {
      expect(first.segments[1].under).toBe('world today');
      expect(first.segments[1].shift).toBeUndefined();
    }
  });
});

describe('breaking and joining lines', () => {
  const cho = (s: Song) => s.lines.flatMap(l => (l.type === 'lyric' ? [l.segments.map(x => (x.chord ? `[${x.chord}]` : '') + x.text).join('')] : []));
  const i = song.lines.findIndex(l => l.type === 'lyric');

  it('breaks a line and its translation at the same chord, keeping pairs together', () => {
    const full = carryChords(song, 'cjk');
    const before = cho(full);
    const at = chordBreak(full, i, full.lines[i].type === 'lyric' ? full.lines[i].segments.findIndex((x, n) => n > 0 && x.chord) : 0);
    const r = splitWithPartner(full, i, at.pos, at.k);
    const after = cho(r.song);
    expect(after.length).toBe(before.length + 2);
    // the second halves sit after the first halves of both languages
    expect(r.song.lines[i + 1].type).toBe('lyric');
    expect(isBilingual(r.song)).toBe(true);
  });

  it('splits proportionally using code points when non-BMP emoji precede the split', () => {
    const emojiSong: Song = {
      title: 'Emoji',
      lines: [
        { type: 'lyric', segments: [{ chord: null, text: '🎵🎵🎵🎵 one two three four' }] },
        { type: 'lyric', segments: [{ chord: null, text: '一二三四五六七八' }] },
        { type: 'lyric', segments: [{ chord: null, text: 'five six' }] },
        { type: 'lyric', segments: [{ chord: null, text: '九十' }] },
      ],
    };
    const ownText = '🎵🎵🎵🎵 one two three four';
    const pos = ownText.indexOf('three'); // UTF-16: 17; code points: 13 / 23 (~0.565) → target ~4.52 in 8-char mate
    const r = splitWithPartner(emojiSong, 0, pos, null);
    const mateFirst = r.song.lines[1];
    const mateSecond = r.song.lines[3];
    expect(mateFirst.type).toBe('lyric');
    expect(mateSecond.type).toBe('lyric');
    if (mateFirst.type === 'lyric' && mateSecond.type === 'lyric') {
      expect(mateFirst.segments.map(x => x.text).join('')).toBe('一二三四五');
      expect(mateSecond.segments.map(x => x.text).join('')).toBe('六七八');
    }
  });

  it('joins pairs back into one', () => {
    const full = carryChords(song, 'cjk');
    const at = chordBreak(full, i, full.lines[i].type === 'lyric' ? full.lines[i].segments.findIndex((x, n) => n > 0 && x.chord) : 0);
    const split = splitWithPartner(full, i, at.pos, at.k).song;
    expect(canJoinNext(split, i)).toBe(true);
    expect(cho(joinWithNext(split, i)).join('|').replace(/\s/g, '')).toBe(cho(full).join('|').replace(/\s/g, ''));
  });
});
