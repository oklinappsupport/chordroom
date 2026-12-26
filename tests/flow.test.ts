import { describe, expect, it } from 'vitest';
import { fitColumns, flowPlaces, packFlow, type FlowSong } from '../src/engine';

// Choosing which column each song goes in (print / PDF, flow layout).
describe('print flow layout: songs placed in chosen columns', () => {
  const s = (height: number, at?: [number, number], extra: Partial<FlowSong> = {}): FlowSong =>
    ({ height, breaks: [], ...(at ? { at: { page: at[0], column: at[1] } } : {}), ...extra });
  const shape = (r: ReturnType<typeof packFlow>) => r.pages.map(p => p.map(c => c.map(f => f.song)));

  it('stacks songs put in the same column in song order (song 1 → col 1, song 2 → col 2, song 3 → col 1)', () => {
    const r = packFlow([s(100, [0, 0]), s(100, [0, 1]), s(100, [0, 0])], 250, 2, 10, true);
    expect(shape(r)).toEqual([[[0, 2], [1]]]);
    expect(r.crowded).toEqual([]);
  });
  it('fills the space around chosen songs with the automatic ones, in order', () => {
    const r = packFlow([s(100), s(100, [0, 1]), s(100), s(100)], 250, 2, 10, true);
    expect(shape(r)).toEqual([[[0, 2], [1, 3]]]);
  });
  it('keeps room for the chosen songs before adding automatic ones', () => {
    const r = packFlow([s(100), s(100), s(140, [0, 0])], 250, 2, 10, false);
    // only song 1 fits next to the 140-tall song 3, so song 2 goes to column 2
    expect(shape(r)).toEqual([[[0, 2], [1]]]);
  });
  it('lets a song that does not fit its chosen column continue in the next one, and reports it', () => {
    const r = packFlow([s(200, [0, 0]), s(200, [0, 0])], 250, 2, 10, false);
    expect(shape(r)).toEqual([[[0], [1]]]);
    expect(r.crowded).toEqual([1]);
    const split = packFlow([s(200, [0, 0]), s(200, [0, 0], { breaks: [30, 120] })], 250, 2, 10, true);
    expect(split.pages[0][0].map(f => [f.song, f.from, f.to])).toEqual([[0, 0, 200], [1, 0, 30]]);
    expect(split.pages[0][1].map(f => [f.song, f.from, f.to])).toEqual([[1, 30, 200]]);
    expect(split.crowded).toEqual([1]);
  });
  it('moves a song that does not fit into the next column in song order, below the song chosen for that column', () => {
    const r = packFlow([s(200, [0, 0]), s(100, [0, 1]), s(200, [0, 0])], 400, 2, 10, false);
    expect(shape(r)).toEqual([[[0], [1, 2]]]);
    expect(r.crowded).toEqual([2]);
  });
  it('does not report a long song that simply runs on from its own column', () => {
    const r = packFlow([s(400, [0, 0], { breaks: [200] })], 250, 2, 10, true);
    expect(shape(r)).toEqual([[[0], [0]]]);
    expect(r.crowded).toEqual([]);
  });
  it('can put a song on a later page, leaving the columns before it empty', () => {
    const r = packFlow([s(50), s(50, [1, 0])], 250, 2, 10, true);
    expect(shape(r)).toEqual([[[0], []], [[1]]]);
  });
  it('uses the last column when the chosen one is not on the page any more (fewer columns)', () => {
    const r = packFlow([s(50, [0, 2]), s(50)], 250, 2, 10, true);
    expect(shape(r)).toEqual([[[1], [0]]]);
  });
  it('does not cut an automatic song into a column the user chose songs for', () => {
    const r = packFlow([s(200), s(100, undefined, { breaks: [50] }), s(100, [0, 1])], 250, 2, 10, true);
    expect(shape(r)).toEqual([[[0], [1, 2]]]);
  });
  it('spreads a chosen song over the columns from the chosen one, kept on one page', () => {
    const r = packFlow([s(300, [0, 1], { breaks: [150], span: 2 })], 250, 2, 10, true);
    expect(r.pages[0].map(c => c.map(f => [f.song, f.from, f.to]))).toEqual([[[0, 0, 150]], [[0, 150, 300]]]);
  });
  it('tells where each song landed', () => {
    const r = packFlow([s(100, [0, 0]), s(400, undefined, { breaks: [200] }), s(10, [5, 0])], 250, 2, 10, true);
    const at = flowPlaces(r, 4);
    expect(at[0]).toEqual({ page: 0, column: 0, endPage: 0, endColumn: 0 });
    expect(at[1]).toEqual({ page: 0, column: 1, endPage: 1, endColumn: 0 });
    expect(at[2]).toEqual({ page: 5, column: 0, endPage: 5, endColumn: 0 });
    expect(at[3]).toBeNull();
  });
  it('clamps non-finite at.page instead of looping forever', () => {
    const r = packFlow([s(100, [Infinity, 0])], 250, 2, 10, true);
    expect(shape(r)).toEqual([[[0]]]);
    const rNan = packFlow([s(100, [NaN, 0])], 250, 2, 10, true);
    expect(shape(rNan)).toEqual([[[0]]]);
  });
});

describe('one song per page, in columns', () => {
  const song = { height: 600, breaks: [100, 200, 300, 400, 500] };

  it('splits the song evenly even when one column would hold it all', () => {
    const r = fitColumns(song, 1000, 2);
    expect(r.fits).toBe(true);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0].map(c => [c[0].from, c[0].to])).toEqual([[0, 300], [300, 600]]);
  });

  it('fits a long song on one page by using more columns', () => {
    expect(fitColumns(song, 250, 1).fits).toBe(false);
    expect(fitColumns(song, 250, 3).fits).toBe(true);
  });

  it('runs on to further pages rather than losing lines', () => {
    const r = fitColumns(song, 250, 1);
    const pieces = r.pages.flat(2);
    expect(r.pages.length).toBeGreaterThan(1);
    expect(pieces[pieces.length - 1].to).toBe(600);
  });
});

describe('sections that start a new column', () => {
  const at = (r: ReturnType<typeof packFlow>) => r.pages.map(p => p.map(c => c.map(f => [f.song, f.from, f.to])));

  it('cuts where asked, even though the whole song would fit one column', () => {
    const r = packFlow([{ height: 300, breaks: [100, 200], cuts: [200] }, { height: 50, breaks: [] }], 500, 2, 10, true);
    expect(at(r)).toEqual([[[[0, 0, 200]], [[0, 200, 300], [1, 0, 50]]]]);
  });

  it('runs on to the next page when there are more parts than columns', () => {
    const r = packFlow([{ height: 300, breaks: [100, 200], cuts: [100, 200] }], 500, 2, 10, true);
    expect(at(r)).toEqual([[[[0, 0, 100]], [[0, 100, 200]]], [[[0, 200, 300]]]]);
  });

  it('counts those pages as fitting when one song has a page to itself', () => {
    const r = fitColumns({ height: 300, breaks: [100, 200], cuts: [100, 200] }, 500, 2);
    expect(r.fits).toBe(true);
    expect(r.pages).toHaveLength(2);
  });

  it('keeps parts following sequentially after part 0 when cuts and at are both set', () => {
    const r = packFlow([{ height: 300, breaks: [100, 200], cuts: [100, 200], at: { page: 1, column: 0 } }], 500, 2, 10, true);
    expect(at(r)).toEqual([[[], []], [[[0, 0, 100]], [[0, 100, 200]]], [[[0, 200, 300]]]]);
  });

  it('ignores duplicate and out-of-range cuts when checking fitColumns', () => {
    const r = fitColumns({ height: 300, breaks: [100, 200], cuts: [0, 100, 100, 300, 400] }, 100, 2);
    expect(r.fits).toBe(false);
    expect(r.pages.length).toBe(2);
  });
});
