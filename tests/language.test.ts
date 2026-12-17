import { describe, expect, it } from 'vitest';
import { importSongText, isBilingual, viewLanguage, type Song } from '../src/engine';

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
    expect(viewLanguage(song, 'both')).toBe(song);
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
