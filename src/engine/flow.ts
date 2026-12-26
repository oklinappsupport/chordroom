// Print layout: pack songs top-to-bottom into columns, as many whole songs per column as fit.
// Pure arithmetic on measured heights, so it can be tested without a browser.

export interface FlowSong {
  /** Natural height of the song at the chosen text size and column width. */
  height: number;
  /** Offsets from the song's top where it may be cut (the start of a line or section), ascending. */
  breaks: number[];
  /** Offsets where the person wants the next column to start (each one a section heading). */
  cuts?: number[];
  /** Always start this song at the top of a new column. */
  newColumn?: boolean;
  /** Spread the song evenly over this many columns, starting in a fresh one (2 or 3). Needs line breaks to cut at. */
  span?: number;
  /**
   * Put the song in this column (0-based page and column). Songs placed in the same column stack in
   * song order; songs left on automatic fill the free space around them, in order. A song that does
   * not fit where it was put continues in the next column (and is reported in `crowded`).
   */
  at?: { page: number; column: number };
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
  /** Songs put in a column (`at`) that was too full for them, so they (partly) moved on to the next column. */
  crowded: number[];
}

interface Piece { song: number; from: number; to: number; pin?: boolean }

/**
 * @param colH       usable height of one column
 * @param cols       columns per page
 * @param gap        space between songs in a column
 * @param allowSplit let a song that is too tall for what is left (or for a whole column) continue in the next column
 * @param minChunk   when splitting, never leave a piece shorter than this at the bottom of a column
 */
export function packFlow(songs: FlowSong[], colH: number, cols: number, gap: number, allowSplit: boolean, minChunk = 0): FlowResult {
  if (songs.some(s => s.cuts?.length)) return packParts(songs, colH, cols, gap, allowSplit, minChunk);
  const C = Math.max(1, Math.floor(cols));
  const columns: FlowFrag[][] = []; // all columns of all pages, in reading order (page * C + column)
  const overflow = new Set<number>();
  const crowded = new Set<number>();
  const pinned = new Map<number, Piece[]>(); // column → pieces the user put there, in song order
  const pending = new Map<number, Piece[]>(); // column → pieces carried over to its top
  const moved = new Map<number, Piece[]>(); // column → whole songs pushed on from the column before (placed in song order)
  const addTo = (m: Map<number, Piece[]>, g: number, p: Piece) => { const l = m.get(g); if (l) l.push(p); else m.set(g, [p]); };
  const spanOf = (s: FlowSong) => Math.min(Math.max(1, Math.floor(s.span ?? 1)), C);

  /** Cut points that divide the song into `k` pieces of similar height, each cut at an allowed break. */
  const evenCuts = (s: FlowSong, k: number): number[] | null => {
    if (k < 2) return null;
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

  // Songs the user put in a column are booked there up front; the rest flow in order.
  const autos: number[] = [];
  songs.forEach((s, i) => {
    if (!s.at) { autos.push(i); return; }
    const page = Number.isFinite(s.at.page) ? Math.max(0, Math.floor(s.at.page)) : 0;
    let c = Math.min(Number.isFinite(s.at.column) ? Math.max(0, Math.floor(s.at.column)) : 0, C - 1);
    const span = spanOf(s);
    const cuts = evenCuts(s, span);
    if (cuts) {
      c = Math.min(c, C - span); // a spread song keeps all its columns on one page
      const edges = [0, ...cuts, s.height];
      for (let n = 0; n < edges.length - 1; n++) addTo(pinned, page * C + c + n, { song: i, from: edges[n], to: edges[n + 1], pin: true });
    } else addTo(pinned, page * C + c, { song: i, from: 0, to: s.height, pin: true });
  });
  const lastPin = pinned.size ? Math.max(...pinned.keys()) : -1;

  let ai = 0; // next automatic song
  for (let g = 0; g < 100000; g++) {
    if (ai >= autos.length && g > lastPin && ![...pending.keys(), ...moved.keys()].some(k => k >= g)) break;
    const col: FlowFrag[] = [];
    let used = 0;
    const room = () => colH - used - (col.length ? gap : 0);
    const put = (f: FlowFrag) => { used += (col.length ? gap : 0) + (f.to - f.from); col.push(f); };
    /** Place a piece here. A cut-off rest continues at the top of the next column; a whole song that has to move on joins the next column in song order. */
    const fit = (p: Piece): 'all' | 'part' | 'none' => {
      const r = room();
      if (p.to - p.from <= r + 0.5) { put({ song: p.song, from: p.from, to: p.to }); return 'all'; }
      let cut = -1;
      if (allowSplit) for (const b of songs[p.song].breaks) if (b > p.from && b < p.to && b - p.from <= r) cut = b;
      if (cut > p.from && (col.length === 0 || cut - p.from >= minChunk)) {
        put({ song: p.song, from: p.from, to: cut });
        addTo(pending, g + 1, { ...p, from: cut });
        return 'part';
      }
      if (col.length) { addTo(moved, g + 1, p); return 'none'; }
      put({ song: p.song, from: p.from, to: p.to, overflow: true }); // nothing helps: clip it
      overflow.add(p.song);
      used = colH;
      return 'all';
    };

    // 1. whatever was carried over from the previous column goes on top
    for (const p of pending.get(g) ?? []) fit(p);
    pending.delete(g);

    const pins = [...(pinned.get(g) ?? []), ...(moved.get(g) ?? [])];
    moved.delete(g);
    if (pins.length) {
      // 2a. a column the user chose songs for: keep room for them, then add waiting songs that fit whole
      let free = colH - used - pins.reduce((t, p, n) => t + (p.to - p.from) + (n || col.length ? gap : 0), 0);
      const items: Piece[] = [...pins];
      while (ai < autos.length) {
        const s = songs[autos[ai]];
        if (s.newColumn || evenCuts(s, spanOf(s))) break; // these want a column of their own
        if (s.height + gap > free + 0.5) break;
        items.push({ song: autos[ai], from: 0, to: s.height });
        free -= s.height + gap;
        ai++;
      }
      items.sort((a, b) => a.song - b.song || a.from - b.from); // songs in a column keep song order
      for (const p of items) {
        const r = fit(p);
        if (p.pin && r !== 'all' && (r === 'none' || p.to - p.from <= colH + 0.5)) crowded.add(p.song);
      }
    } else {
      // 2b. an ordinary column: fill it with the next songs in order
      while (ai < autos.length) {
        const i = autos[ai], s = songs[i];
        const cuts = evenCuts(s, spanOf(s));
        if (cuts) {
          // start in a fresh column, on a page that still has enough columns left
          if (col.length || (g % C > 0 && (g % C) + cuts.length + 1 > C)) break;
          const edges = [0, ...cuts, s.height];
          put({ song: i, from: 0, to: edges[1] });
          for (let n = 1; n < edges.length - 1; n++) addTo(pending, g + n, { song: i, from: edges[n], to: edges[n + 1] });
          ai++;
          break; // the last piece's column keeps its free space for the next song
        }
        if (s.newColumn && col.length) break;
        const r = room();
        if (s.height <= r + 0.5) { put({ song: i, from: 0, to: s.height }); ai++; continue; }
        // don't run into a column the user chose songs for, unless the song can't fit anywhere whole
        let cut = -1;
        if (allowSplit && (col.length === 0 || !pinned.has(g + 1))) for (const b of s.breaks) if (b > 0 && b < s.height && b <= r) cut = b;
        if (cut > 0 && (col.length === 0 || cut >= minChunk)) {
          put({ song: i, from: 0, to: cut });
          addTo(pending, g + 1, { song: i, from: cut, to: s.height });
          ai++;
          break;
        }
        if (col.length) break; // try again in the next column
        put({ song: i, from: 0, to: s.height, overflow: true }); // nothing helps: clip it
        overflow.add(i);
        ai++;
        break;
      }
    }
    columns.push(col);
  }

  while (columns.length && !columns[columns.length - 1].length) columns.pop();
  const pages: FlowFrag[][][] = [];
  for (let i = 0; i < columns.length; i += C) pages.push(columns.slice(i, i + C));
  return { pages, overflow: [...overflow], crowded: [...crowded] };
}

const validCuts = (s: FlowSong) => [...new Set(s.cuts ?? [])].filter(c => c > 0 && c < s.height).sort((a, b) => a - b);

/** `packFlow` for songs cut by hand: each part is packed like a song that wants a column of its own. */
function packParts(songs: FlowSong[], colH: number, cols: number, gap: number, allowSplit: boolean, minChunk: number): FlowResult {
  const C = Math.max(1, Math.floor(cols));
  const parts: FlowSong[] = [];
  const owner: { song: number; base: number }[] = [];
  songs.forEach((s, song) => {
    const cuts = validCuts(s);
    const edges = [0, ...cuts, s.height];
    const startAt = s.at
      ? {
          page: Number.isFinite(s.at.page) ? Math.max(0, Math.floor(s.at.page)) : 0,
          column: Math.min(Number.isFinite(s.at.column) ? Math.max(0, Math.floor(s.at.column)) : 0, C - 1),
        }
      : undefined;
    const startG = startAt ? startAt.page * C + startAt.column : 0;
    for (let n = 0; n < edges.length - 1; n++) {
      const base = edges[n], end = edges[n + 1];
      parts.push({
        height: end - base,
        breaks: s.breaks.filter(b => b > base && b < end).map(b => b - base),
        newColumn: n ? true : s.newColumn,
        span: cuts.length ? undefined : s.span, // cut by hand: not also spread evenly
        at: startAt ? { page: Math.floor((startG + n) / C), column: (startG + n) % C } : undefined,
      });
      owner.push({ song, base });
    }
  });
  const r = packFlow(parts, colH, cols, gap, allowSplit, minChunk);
  const whose = (list: number[]) => [...new Set(list.map(i => owner[i].song))];
  return {
    pages: r.pages.map(page => page.map(col => col.map(f => {
      const o = owner[f.song];
      return { ...f, song: o.song, from: f.from + o.base, to: f.to + o.base };
    }))),
    overflow: whose(r.overflow),
    crowded: whose(r.crowded),
  };
}

/**
 * One song alone on a page, spread over `cols` columns. Columns are kept as even as the allowed breaks
 * permit (the shortest column height that still fits on one page). `fits` is false when even full-height
 * columns are not enough; the pages then run on so nothing is lost.
 */
export function fitColumns(song: FlowSong, colH: number, cols: number): FlowResult & { fits: boolean } {
  const pack = (h: number) => packFlow([{ height: song.height, breaks: song.breaks, cuts: song.cuts }], h, cols, 0, true, h * 0.12);
  // more hand-made cuts than columns means more pages, which is what was asked for
  const asked = Math.max(1, Math.ceil((validCuts(song).length + 1) / Math.max(1, cols)));
  const ok = (r: FlowResult) => r.pages.length <= asked && !r.overflow.length;
  const full = pack(colH);
  if (!ok(full)) return { ...full, fits: false };
  let best = full;
  let lo = Math.min(colH, song.height / Math.max(1, cols)), hi = colH;
  while (hi - lo > 4) {
    const mid = (lo + hi) / 2;
    const r = pack(mid);
    if (ok(r)) { best = r; hi = mid; } else lo = mid;
  }
  return { ...best, fits: true };
}

export interface FlowPlace {
  /** Where the song starts (0-based page and column) … */
  page: number;
  column: number;
  /** … and where its last piece is. */
  endPage: number;
  endColumn: number;
}

/** Where each of `n` songs landed in a packed layout (null: not printed). */
export function flowPlaces(result: FlowResult, n: number): (FlowPlace | null)[] {
  const out: (FlowPlace | null)[] = Array.from({ length: n }, () => null);
  result.pages.forEach((page, p) => page.forEach((col, c) => col.forEach(f => {
    const o = out[f.song];
    if (!o) out[f.song] = { page: p, column: c, endPage: p, endColumn: c };
    else { o.endPage = p; o.endColumn = c; }
  })));
  return out;
}
