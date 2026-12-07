// Print layout: pack songs top-to-bottom into columns, as many whole songs per column as fit.
// Pure arithmetic on measured heights, so it can be tested without a browser.

export interface FlowSong {
  /** Natural height of the song at the chosen text size and column width. */
  height: number;
  /** Offsets from the song's top where it may be cut (the start of a line or section), ascending. */
  breaks: number[];
  /** Always start this song at the top of a new column. */
  newColumn?: boolean;
  /** Spread the song evenly over this many columns, starting in a fresh one (2 or 3). Needs line breaks to cut at. */
  span?: number;
}
export interface FlowFrag {
  song: number;
  /** The slice of the song shown: from → to (offsets from its top). */
  from: number;
  to: number;
  /** Taller than a whole column and could not be split: it will be clipped. */
  overflow?: boolean;
}
export interface FlowResult {
  /** pages → columns → pieces, top to bottom. */
  pages: FlowFrag[][][];
  /** Songs that did not fit even in an empty column. */
  overflow: number[];
}

/**
 * @param colH       usable height of one column
 * @param cols       columns per page
 * @param gap        space between songs in a column
 * @param allowSplit let a song that is too tall for what is left (or for a whole column) continue in the next column
 * @param minChunk   when splitting, never leave a piece shorter than this at the bottom of a column
 */
export function packFlow(songs: FlowSong[], colH: number, cols: number, gap: number, allowSplit: boolean, minChunk = 0): FlowResult {
  const pages: FlowFrag[][][] = [];
  let page: FlowFrag[][] = [];
  let col: FlowFrag[] = [];
  let used = 0;
  const overflow = new Set<number>();
  const nextCol = () => {
    page.push(col);
    col = [];
    used = 0;
    if (page.length === Math.max(1, cols)) { pages.push(page); page = []; }
  };

  /** Cut points that divide the song into `k` pieces of similar height, each cut at an allowed break. */
  const evenCuts = (s: FlowSong, k: number): number[] | null => {
    const cuts: number[] = [];
    let prev = 0;
    for (let j = 1; j < k; j++) {
      const ideal = (s.height * j) / k;
      let best = -1;
      for (const b of s.breaks) if (b > prev && b < s.height && (best < 0 || Math.abs(b - ideal) < Math.abs(best - ideal))) best = b;
      if (best < 0) return null;
      cuts.push(best);
      prev = best;
    }
    const edges = [0, ...cuts, s.height];
    return edges.slice(1).every((e, n) => e - edges[n] <= colH + 0.5) ? cuts : null; // every piece must fit a column
  };

  songs.forEach((s, i) => {
    const span = Math.min(Math.max(1, Math.floor(s.span ?? 1)), Math.max(1, cols));
    const cuts = span > 1 ? evenCuts(s, span) : null;
    if (cuts) {
      // start in a fresh column, on a page that still has `span` columns left
      if (col.length) nextCol();
      while (page.length > 0 && page.length + span > cols) nextCol();
      const edges = [0, ...cuts, s.height];
      for (let n = 0; n < edges.length - 1; n++) {
        col.push({ song: i, from: edges[n], to: edges[n + 1] });
        used = edges[n + 1] - edges[n];
        if (n < edges.length - 2) nextCol(); // the last piece's column keeps its free space for the next song
      }
      return;
    }
    if (s.newColumn && col.length) nextCol();
    let y0 = 0;
    for (let guard = 0; guard < 1000; guard++) {
      const g = col.length ? gap : 0;
      const room = colH - used - g;
      const need = s.height - y0;
      if (need <= room + 0.5) {
        col.push({ song: i, from: y0, to: s.height });
        used += g + need;
        return;
      }
      let cut = -1;
      if (allowSplit) for (const b of s.breaks) if (b > y0 && b - y0 <= room) cut = b;
      if (cut > y0 && (col.length === 0 || cut - y0 >= minChunk)) {
        col.push({ song: i, from: y0, to: cut });
        nextCol();
        y0 = cut;
        continue;
      }
      if (col.length) { nextCol(); continue; } // try again in a fresh column
      col.push({ song: i, from: y0, to: s.height, overflow: true }); // nothing helps: clip it
      overflow.add(i);
      used = colH;
      return;
    }
  });
  if (col.length) page.push(col);
  if (page.length) pages.push(page);
  return { pages, overflow: [...overflow] };
}
