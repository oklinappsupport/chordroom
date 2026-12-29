import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fitColumns, flowPlaces, keyDistance, packFlow, respellSong, songInKey, transposeSong, viewLanguage, type LangView, type FlowFrag, type FlowResult, type FlowSong, type Song } from '../engine';
import type { SetlistItem } from '../shared/room';
import { SongSheet } from './SongSheet';
import { store } from './storage';
import { officialSong } from './util';
import './print.css';

const MM = 96 / 25.4; // CSS px per mm
const MIN_PT = 6;

/** Largest font size in [MIN_PT, maxPt] (0.5pt steps) where ok(pt) holds, or null if even MIN_PT fails. */
function maxFittingFont(maxPt: number, ok: (pt: number) => boolean): number | null {
  const hi0 = Math.round(maxPt * 2);
  const lo0 = Math.round(MIN_PT * 2);
  if (ok(hi0 / 2)) return hi0 / 2;
  if (!ok(lo0 / 2)) return null;
  let lo = lo0, hi = hi0;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (ok(mid / 2)) lo = mid; else hi = mid;
  }
  return lo / 2;
}
const PAPER = { a4: [210, 297], letter: [215.9, 279.4] } as const;
const COL_GAP = 6 * MM; // between columns
const SONG_GAP = 5 * MM; // between songs stacked in a column (flow layout)
const FOOT_H = 5 * MM, FOOT_GAP = 2 * MM; // optional page number at the foot of each page

type LayoutId = '1' | '2c' | '2r' | '3c' | '4' | '6' | 'flow';
const LAYOUTS: Record<LayoutId, { cols: number; rows: number; label: string }> = {
  flow: { cols: 2, rows: 1, label: 'Flow — as many songs per column as fit' },
  '1': { cols: 1, rows: 1, label: '1 song per page' },
  '2c': { cols: 2, rows: 1, label: '2 per page — side by side' },
  '2r': { cols: 1, rows: 2, label: '2 per page — stacked' },
  '3c': { cols: 3, rows: 1, label: '3 per page — columns' },
  '4': { cols: 2, rows: 2, label: '4 per page — 2 × 2' },
  '6': { cols: 3, rows: 2, label: '6 per page — 3 × 2' },
};

interface Opts {
  paper: keyof typeof PAPER;
  landscape: boolean;
  layout: LayoutId;
  margin: number; // mm
  autoFit: boolean; // fixed-grid layouts: shrink each song to its box
  maxFont: number; // pt
  flowCols: number; // flow layout: columns per page
  splitLong: boolean; // flow layout: a long song may continue in the next column
  soloCols: number; // one song per page: columns, 0 = whichever gives the biggest text
  myKeys: boolean;
  notes: boolean;
  pageNums: boolean;
  labels: boolean; // flow layout: "Song 1 · Column 1" tags on the preview (never printed)
}
const DEFAULTS: Opts = {
  paper: 'a4', landscape: false, layout: 'flow', margin: 14, autoFit: true, maxFont: 11, flowCols: 2, splitLong: true, soloCols: 0,
  myKeys: true, notes: true, pageNums: false, labels: true,
};

interface PrintSong { id: string; num: number; title: string; note?: string; song: Song }
interface Measure { height: number; breaks: number[]; sections?: number[]; /** flow: the text size this song was measured at */ font?: number }
/** One song per page: how that song is set. */
interface Solo { cols: number; font: number; pages: FlowFrag[][][]; sections?: number[] }

/** Height of a rendered song and the places it may be cut. */
/** Whether any line of words is too long for its width and runs onto a second row. */
function wraps(el: HTMLElement): boolean {
  const lines = [...el.querySelectorAll<HTMLElement>('.ln, .ln-plain')];
  const widths = lines.map(l => l.clientWidth);
  el.classList.add('nowrap-measure');
  const long = lines.some((l, i) => l.offsetWidth > widths[i] + 0.5);
  el.classList.remove('nowrap-measure');
  return long;
}

/** The offsets of the chosen sections. */
const cutsFor = (m: Measure, chosen: number[]) => chosen.flatMap(n => (m.sections?.[n] !== undefined ? [m.sections[n]] : []));

function measureSong(el: HTMLElement | null): Measure {
  if (!el) return { height: 0, breaks: [] };
  const top = el.getBoundingClientRect().top;
  const kids = [...el.querySelectorAll<HTMLElement>(':scope > .sheet > *, :scope > .print-note')];
  const breaks: number[] = [];
  kids.forEach((kid, i) => {
    const prev = kids[i - 1];
    // never cut straight after the title block or a section label: keep them with what follows
    if (i === 0 || prev.classList.contains('sec') || prev.classList.contains('sheet-head')) return;
    const y = Math.round(kid.getBoundingClientRect().top - top);
    if (y > 0 && !kid.classList.contains('gap')) breaks.push(y);
  });
  // where each section or bar section starts, in the order the song has them
  const sections = [...el.querySelectorAll<HTMLElement>(':scope > .sheet > .sec, :scope > .sheet > .grid-chart')]
    .map(x => Math.round(x.getBoundingClientRect().top - top));
  return { height: Math.ceil(el.getBoundingClientRect().height), breaks, sections };
}

/**
 * Flow layout, kept per session: songs whose place is 'fill' follow on under the previous song; every
 * other song starts a new column. (Older stored values such as 'p1c2' are ignored.)
 */
interface Arrange { place: Record<string, string>; order: string[]; /** songs given a text size of their own, in pt */ sizes: Record<string, number>; /** sections (counted within the song) that start a new column */ cutAt: Record<string, number[]> }
const NO_ARRANGE: Arrange = { place: {}, order: [], sizes: {}, cutAt: {} };
/** The range of a song's own text size. */
const SONG_PT = { min: 7, max: 32 };
const OPTS_KEY = 'wr:print:v2'; // v2: leader notes and my keys on by default, no header
const arrangeKey = (sessionName: string) => `wr:print:arrange:${/^#\/r\/([a-z0-9]+)/.exec(location.hash)?.[1] ?? sessionName}`;

function chunk<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

export function PrintDialog({ setlist, currentId, transpose, spelling, respell, lang, sessionName, date, onClose }: {
  setlist: SetlistItem[];
  currentId: string | null;
  transpose: Record<string, number>;
  /** Viewer-only sharp/flat spelling overrides per song. */
  spelling?: Record<string, 'flat' | 'sharp'>;
  /** Viewer-only enharmonic spelling overrides per song (e.g. G# → Ab). */
  respell?: Record<string, string>;
  /** Two-language songs print in the language(s) shown on screen. */
  lang: LangView;
  sessionName: string;
  date?: string;
  onClose: () => void;
}) {
  const [opts, setOpts] = useState<Opts>(() => ({ ...DEFAULTS, ...store.get<Partial<Opts>>(OPTS_KEY) }));
  const [picked, setPicked] = useState<Set<string>>(() => new Set(setlist.map(s => s.id)));
  const [arrange, setArrange] = useState<Arrange>(() => ({ ...NO_ARRANGE, ...store.get<Partial<Arrange>>(arrangeKey(sessionName)) }));
  const { place, sizes: own, cutAt } = arrange;
  const [fits, setFits] = useState<number[]>([]);
  const [tooBig, setTooBig] = useState<string[]>([]);
  const [measures, setMeasures] = useState<Measure[]>([]);
  const [solos, setSolos] = useState<Solo[]>([]);
  const [paneW, setPaneW] = useState(560);
  const [showOpts, setShowOpts] = useState(false);
  const paneRef = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const mEls = useRef<(HTMLDivElement | null)[]>([]);
  const savedTitle = useRef<string | null>(null);

  useEffect(() => () => {
    if (savedTitle.current !== null) {
      document.title = savedTitle.current;
      savedTitle.current = null;
    }
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => { store.set(OPTS_KEY, opts); }, [opts]);
  useEffect(() => {
    const key = arrangeKey(sessionName);
    if (arrange === NO_ARRANGE) store.remove(key); else store.set(key, arrange);
  }, [arrange, sessionName]);
  const set = <K extends keyof Opts>(k: K, v: Opts[K]) => setOpts(o => ({ ...o, [k]: v }));

  // While this dialog is open, printing shows only the print pages (see styles.css).
  useEffect(() => {
    document.body.classList.add('print-setup');
    return () => document.body.classList.remove('print-setup');
  }, []);
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const update = () => { if (el.clientWidth > 0) setPaneW(el.clientWidth); };
    const ro = new ResizeObserver(update);
    ro.observe(el);
    update();
    return () => ro.disconnect();
  }, []);

  // Print order: the setlist order unless the leader moved songs up or down here.
  const ordered = useMemo(() => {
    const byId = new Map(setlist.map((s, i) => [s.id, { item: s, num: i + 1 }]));
    const ids = [...arrange.order.filter(id => byId.has(id)), ...setlist.map(s => s.id).filter(id => !arrange.order.includes(id))];
    return ids.map(id => byId.get(id)!);
  }, [setlist, arrange.order]);

  const songs: PrintSong[] = useMemo(
    () => ordered.filter(({ item }) => picked.has(item.id)).map(({ item: it, num }) => {
      const base = officialSong(it);
      const semis = transpose[it.id] ?? 0;
      const shifted = opts.myKeys && semis ? transposeSong(base, semis) : base;
      const sp = spelling?.[it.id];
      const rKey = respell?.[it.id];
      const spelled = sp ? respellSong(shifted, sp === 'flat') : rKey && shifted.key && keyDistance(shifted.key, rKey) === 0 ? songInKey(shifted, rKey) : shifted;
      return { id: it.id, num, title: it.title, note: it.note, song: viewLanguage(spelled, lang) };
    }),
    [ordered, picked, opts.myKeys, transpose, spelling, respell, lang],
  );

  const flow = opts.layout === 'flow';
  const solo = opts.layout === '1';
  const [pw0, ph0] = PAPER[opts.paper];
  const [pwMm, phMm] = opts.landscape ? [ph0, pw0] : [pw0, ph0];
  const pageW = pwMm * MM, pageH = phMm * MM, marginPx = opts.margin * MM;
  const innerW = pageW - 2 * marginPx;
  const innerH = pageH - 2 * marginPx - (opts.pageNums ? FOOT_H + FOOT_GAP : 0);
  const { cols, rows } = flow ? { cols: opts.flowCols, rows: 1 } : LAYOUTS[opts.layout];
  const per = cols * rows;
  const colW = (innerW - (cols - 1) * COL_GAP) / cols;
  const scale = Math.max(0.2, Math.min(1, (paneW - 40) / pageW));

  // ---- Fixed grid layouts: shrink each song's text until it fits its box ----
  useLayoutEffect(() => {
    if (flow) { setTooBig(t => (t.length ? [] : t)); return; }
    if (solo) return; // fitted below
    els.current.length = songs.length;
    const sizes: number[] = [];
    const big: string[] = [];
    songs.forEach((s, k) => {
      const el = els.current[k];
      const cell = el?.parentElement;
      if (!el || !cell) { sizes.push(opts.maxFont); return; }
      let fs = own[s.id] ?? opts.maxFont;
      const ok = () => el.offsetHeight <= cell.clientHeight + 1 && el.scrollWidth <= cell.clientWidth + 1;
      el.style.fontSize = fs + 'pt';
      if (opts.autoFit && !own[s.id]) {
        const shrink = (good: () => boolean) => { while (!good() && fs > MIN_PT) { fs -= 0.5; el.style.fontSize = fs + 'pt'; } };
        shrink(() => ok() && !wraps(el));
        if (wraps(el) || !ok()) { fs = opts.maxFont; el.style.fontSize = fs + 'pt'; shrink(ok); } // a line too long even when small: let it wrap
      }
      if (!ok()) big.push(s.title);
      sizes.push(fs);
    });
    setFits(prev => (prev.length === sizes.length && prev.every((v, i) => v === sizes[i]) ? prev : sizes));
    setTooBig(prev => (prev.join('|') === big.join('|') ? prev : big));
  }, [flow, solo, songs, opts.layout, opts.paper, opts.landscape, opts.margin, opts.autoFit, opts.maxFont, opts.notes, opts.pageNums, own]);

  // ---- Flow layout: measure every song at the real column width, then pack ----
  useLayoutEffect(() => {
    if (!flow) return;
    const next = songs.map((s, k) => {
      const el = mEls.current[k];
      if (!el) return measureSong(el);
      // Automatic size: as big as the chosen size, smaller where a line would otherwise run onto a second row.
      let fs = own[s.id] ?? opts.maxFont;
      el.style.fontSize = `${fs}pt`;
      if (!own[s.id]) {
        const found = maxFittingFont(opts.maxFont, pt => {
          el.style.fontSize = `${pt}pt`;
          return !wraps(el);
        });
        fs = found ?? opts.maxFont;
        el.style.fontSize = `${fs}pt`;
      }
      const m = { ...measureSong(el), font: fs };
      el.style.fontSize = `${own[s.id] ?? opts.maxFont}pt`;
      return m;
    });
    setMeasures(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [flow, songs, colW, opts.maxFont, opts.notes, opts.flowCols, opts.paper, opts.landscape, opts.margin, own]);

  // ---- One song per page: try each column count and keep the one that allows the biggest text ----
  useLayoutEffect(() => {
    if (!solo) return;

    const big: string[] = [];
    const next: Solo[] = songs.map((s, k) => {
      const el = mEls.current[k];
      if (!el) return { cols: 1, font: opts.maxFont, pages: [] };
      const chosen = cutAt[s.id] ?? [];
      // sections sent to new columns need at least that many columns
      const counts = opts.soloCols ? [opts.soloCols] : [1, 2, 3].filter(n => n >= Math.min(3, chosen.length + 1));
      const tryAt = (n: number, fs: number) => {
        el.style.fontSize = `${fs}pt`;
        // Auto must not win by chopping lines in two: a narrow column may only be a little taller than a full-width one
        let wide = Infinity;
        if (!opts.soloCols && n > 1) { el.style.width = `${innerW}px`; wide = measureSong(el).height; }
        const w = (innerW - (n - 1) * COL_GAP) / n;
        el.style.width = `${w}px`;
        const m = measureSong(el);
        const sections = m.sections ?? [];
        const r = fitColumns({ ...m, cuts: cutsFor(m, chosen) }, innerH - 2, n);
        return { r, sections, fits: r.fits && el.scrollWidth <= w + 1, whole: m.height <= wide * 1.12, wrapped: wraps(el) };
      };
      const mine = own[s.id]; // a size of its own is kept as it is: more columns or pages instead of smaller text
      let best: (Solo & { fits: boolean; whole: boolean; wrapped: boolean }) | null = null;
      for (const n of counts) {
        let fs = mine ?? opts.maxFont;
        const initial = tryAt(n, fs);
        let t = initial;
        if (opts.autoFit && !mine && !(initial.fits && initial.whole && !initial.wrapped)) {
          const search = (ok: (res: ReturnType<typeof tryAt>) => boolean) => {
            const lo0 = Math.round(MIN_PT * 2);
            const hi0 = Math.round(opts.maxFont * 2);
            const minRes = tryAt(n, lo0 / 2);
            if (!ok(minRes)) return { fs: lo0 / 2, t: minRes, found: false };
            let lo = lo0, hi = hi0;
            let bestFs = lo0 / 2, bestRes = minRes;
            while (lo + 1 < hi) {
              const mid = (lo + hi) >> 1;
              const res = tryAt(n, mid / 2);
              if (ok(res)) { lo = mid; bestFs = mid / 2; bestRes = res; }
              else hi = mid;
            }
            return { fs: bestFs, t: bestRes, found: true };
          };
          const strict = search(r => r.fits && r.whole && !r.wrapped);
          fs = strict.fs;
          t = strict.t;
          if (!strict.found) { // some line is too long even when small: let it wrap rather than print tiny
            if (initial.fits && initial.whole) {
              fs = opts.maxFont;
              t = initial;
            } else {
              const loose = search(r => r.fits && r.whole);
              fs = loose.fs;
              t = loose.t;
            }
          }
        }
        const c = { cols: n, font: fs, pages: t.r.pages, sections: t.sections, fits: t.fits, whole: t.whole, wrapped: t.wrapped };
        // one that fits beats one that does not, then unbroken lines, then bigger text; on a tie the fewer columns stay
        const better = !best || (c.fits && !best.fits) || (c.fits === best.fits && (mine
          ? (c.whole && !best.whole) || (c.whole === best.whole && c.pages.length < best.pages.length)
          : (!c.wrapped && best.wrapped) || (c.wrapped === best.wrapped && c.font > best.font)));
        if (better) best = c;
      }
      el.style.width = '';
      el.style.fontSize = `${mine ?? opts.maxFont}pt`;
      if (!best!.fits) big.push(s.title);
      return { cols: best!.cols, font: best!.font, pages: best!.pages, sections: best!.sections };
    });
    setSolos(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    setTooBig(prev => (prev.join('|') === big.join('|') ? prev : big));
  }, [solo, songs, innerW, innerH, opts.soloCols, opts.autoFit, opts.maxFont, opts.notes, own, cutAt]);
  /** One-song-per-page sheets in print order; a song too long for its page takes more than one. */
  const soloPages = solo && solos.length === songs.length
    ? solos.flatMap((s, k) => s.pages.map(pg => ({ k, cols: s.cols, font: s.font, pg: pg.map(col => col.map(f => ({ ...f, song: k }))) })))
    : [];

  const flowResult: FlowResult = useMemo(() => {
    if (!flow || measures.length !== songs.length) return { pages: [], overflow: [], crowded: [] };
    const input: FlowSong[] = measures.map((m, k) => {
      const id = songs[k].id;
      return { ...m, cuts: cutsFor(m, cutAt[id] ?? []), newColumn: place[id] !== 'fill' && opts.flowCols > 1 };
    });
    return packFlow(input, innerH - 2, opts.flowCols, SONG_GAP, opts.splitLong, innerH * 0.12);
  }, [flow, measures, songs, place, innerH, opts.flowCols, opts.splitLong, cutAt]);
  const places = useMemo(() => flowPlaces(flowResult, songs.length), [flowResult, songs.length]);
  /** Columns are numbered on across pages: page 2 of a 2-column layout holds columns 3 and 4. */
  const colNo = (page: number, col: number) => page * opts.flowCols + col + 1;
  const placeOf = new Map(songs.map((s, k) => [s.id, places[k]]));
  // songs set to follow on that had to start a new column anyway, because the column before was full
  const noRoom = new Set(songs.filter((s, k) => {
    const w = places[k], prev = places[k - 1];
    return k > 0 && w && prev && place[s.id] === 'fill' && colNo(w.page, w.column) !== colNo(prev.endPage, prev.endColumn);
  }).map(s => s.id));

  const gridPages = flow || solo ? [] : chunk(songs, per);
  const nPages = flow ? flowResult.pages.length : solo ? soloPages.length : gridPages.length;
  const flowTooBig = flowResult.overflow.map(i => songs[i]?.title).filter(Boolean) as string[];
  const warn = flow ? flowTooBig : tooBig;
  const arranged = setlist.some(s => place[s.id] === 'fill') || arrange.order.length > 0;
  const setFill = (id: string, fill: boolean) => setArrange(a => {
    const next = { ...a.place };
    if (fill) next[id] = 'fill'; else delete next[id];
    return { ...a, place: next };
  });
  const setSize = (id: string, pt: number | null) => setArrange(a => {
    const next = { ...a.sizes };
    if (pt === null) delete next[id]; else next[id] = Math.max(SONG_PT.min, Math.min(SONG_PT.max, pt));
    return { ...a, sizes: next };
  });
  /** Which sections of a song start a new column, in song order. */
  const setCuts = (id: string, list: number[]) => setArrange(a => {
    const next = { ...a.cutAt };
    if (list.length) next[id] = [...new Set(list)].sort((x, y) => x - y); else delete next[id];
    return { ...a, cutAt: next };
  });
  /** The song's sections that could start a new column (not the one right under the title). */
  const sectionsOf = (song: Song) => {
    const all = song.lines
      .flatMap((l, i) => (l.type === 'section' ? [{ label: l.label || 'Section', i }] : l.type === 'grid' ? [{ label: l.grid.label || 'Bars', i }] : []))
      .map((x, n) => ({ ...x, n }));
    return all.map(x => {
      // two with one name are told apart by number and first words
      const same = all.filter(y => y.label === x.label);
      const next = song.lines[x.i + 1];
      const words = next?.type === 'lyric' ? next.segments.map(seg => seg.text).join('').trim().slice(0, 14) : '';
      return { ...x, name: same.length > 1 ? `${x.label} (${same.indexOf(x) + 1})${words ? ` · ${words}` : ''}` : x.label };
    }).filter(x => song.lines.slice(0, x.i).some(l => l.type !== 'empty'));
  };
  /** The page a chosen section landed on, when it is not the page the song starts on. */
  const pageOf = (k: number, offset: number | undefined) => {
    const pages = solo ? solos[k]?.pages : flowResult.pages;
    const p = pages?.findIndex(pg => pg.some(col => col.some(f => (solo || f.song === k) && f.from === offset))) ?? -1;
    return p > (solo ? 0 : places[k]?.page ?? 0) ? p + 1 : 0;
  };
  /** A new break goes to the unused section nearest the middle of the longest stretch. */
  const nextCut = (k: number, list: number[], free: number[]) => {
    const offsets = (solo ? solos[k]?.sections : measures[k]?.sections) ?? [];
    const edges = [0, ...list.map(n => offsets[n] ?? 0), (solo ? solos[k]?.pages.flat(2).reduce((h, f) => Math.max(h, f.to), 0) : measures[k]?.height) ?? 0];
    let mid = 0, longest = -1;
    for (let i = 1; i < edges.length; i++) if (edges[i] - edges[i - 1] > longest) { longest = edges[i] - edges[i - 1]; mid = (edges[i] + edges[i - 1]) / 2; }
    return free.reduce((a, b) => (Math.abs((offsets[b] ?? 0) - mid) < Math.abs((offsets[a] ?? 0) - mid) ? b : a));
  };
  /** The size a song is printed at now. */
  const sizeNow = (id: string, k: number) => own[id] ?? (solo ? solos[k]?.font : flow ? measures[k]?.font : fits[k]) ?? opts.maxFont;
  /** "Column 3" / "Column 3–4", and the page(s) when there is more than one page. */
  const columnText = (k: number) => {
    const w = places[k];
    if (!w) return { col: '…', page: '' };
    const a = colNo(w.page, w.column), b = colNo(w.endPage, w.endColumn);
    return {
      col: a === b ? `Column ${a}` : `Column ${a}–${b}`,
      page: nPages < 2 ? '' : w.page === w.endPage ? `page ${w.page + 1}` : `pages ${w.page + 1}–${w.endPage + 1}`,
    };
  };
  const move = (id: string, d: -1 | 1) => setArrange(a => {
    const ids = ordered.map(o => o.item.id);
    const i = ids.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= ids.length) return a;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    return { ...a, order: ids.every((x, n) => x === setlist[n]?.id) ? [] : ids };
  });

  function foot(p: number) {
    return opts.pageNums ? <div className="print-foot" style={{ height: FOOT_H, marginTop: FOOT_GAP }}>{p + 1} / {nPages}</div> : null;
  }

  function renderGridPage(group: PrintSong[], p: number, preview: boolean) {
    return (
      <div className="print-page print-scope" key={p} style={{ width: pageW, height: pageH - 2, padding: marginPx }}>
        <div className="print-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
          {group.map((s, j) => {
            const k = p * per + j;
            return (
              <div className="print-cell" key={s.id}>
                <div className="print-song" ref={preview ? el => { els.current[k] = el; } : undefined} style={{ fontSize: `${fits[k] ?? opts.maxFont}pt` }}>
                  <SongSheet song={s.song} />
                  {opts.notes && s.note && <div className="print-note">{s.note}</div>}
                </div>
              </div>
            );
          })}
        </div>
        {foot(p)}
      </div>
    );
  }

  function renderFlowPage(page: FlowFrag[][], p: number, preview: boolean, one?: { cols: number; font: number }) {
    const n = one?.cols ?? cols;
    const font = one?.font ?? opts.maxFont;
    return (
      <div className="print-page print-scope" key={p} style={{ width: pageW, height: pageH - 2, padding: marginPx }}>
        <div className="flow-cols" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: COL_GAP }}>
          {Array.from({ length: n }, (_, c) => (
            <div className="flow-col" key={c}>
              {(page[c] ?? []).map((f, j) => {
                const s = songs[f.song];
                const first = places[f.song]?.page === p && places[f.song]?.column === c && f.from === 0;
                return (
                  <div className="flow-frag" key={`${f.song}-${f.from}`} style={{ height: f.to - f.from, marginTop: j ? SONG_GAP : 0 }}>
                    <div className="print-song" style={{ fontSize: `${(flow && measures[f.song]?.font) || font}pt`, marginTop: -f.from }}>
                      <SongSheet song={s.song} />
                      {opts.notes && s.note && <div className="print-note">{s.note}</div>}
                    </div>
                    {preview && !one && opts.labels && (
                      // on screen only: which song this is and where it landed
                      <span
                        className={'pv-tag' + (noRoom.has(s.id) ? ' warn' : place[s.id] === 'fill' ? ' chosen' : '')}
                        style={{ fontSize: 10 / scale }}
                      >
                        Song {s.num}{first ? (cols > 1 ? ` · Column ${colNo(p, c)}` : '') : ' (continued)'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {foot(p)}
      </div>
    );
  }

  const renderPage = (p: number, preview: boolean) =>
    flow ? renderFlowPage(flowResult.pages[p], p, preview)
      : solo ? renderFlowPage(soloPages[p].pg, p, preview, soloPages[p])
        : renderGridPage(gridPages[p], p, preview);
  const renderPages = (preview: boolean) => Array.from({ length: nPages }, (_, p) => renderPage(p, preview));

  function doPrint() {
    if (savedTitle.current === null) savedTitle.current = document.title;
    document.title = [sessionName, date].filter(Boolean).join(' ');
    window.addEventListener('afterprint', () => {
      if (savedTitle.current !== null) {
        document.title = savedTitle.current;
        savedTitle.current = null;
      }
    }, { once: true });
    window.print();
  }

  const togglePick = (id: string) => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <>
      <style>{`@page { size: ${opts.paper === 'a4' ? 'A4' : 'letter'} ${opts.landscape ? 'landscape' : 'portrait'}; margin: 0; }`}</style>
      <div className="modal-back" onMouseDown={e => e.target === e.currentTarget && onClose()}>
        <div className="modal print-modal" role="dialog" aria-label="Save as PDF">
          <div className="modal-head print-head">
            <h3>Save as PDF</h3>
            <div className="seg-toggle print-tabs" role="tablist" aria-label="PDF view">
              <button role="tab" aria-selected={!showOpts} className={!showOpts ? 'on' : ''} onClick={() => setShowOpts(false)}>Preview ({nPages})</button>
              <button role="tab" aria-selected={showOpts} className={showOpts ? 'on' : ''} onClick={() => setShowOpts(true)}>⚙ Settings</button>
            </div>
            <button className="btn icon" aria-label="Close" onClick={onClose}>✕</button>
          </div>

          <div className={'print-body' + (showOpts ? ' show-opts' : '')}>
            <div className="print-opts">
              <label>Layout
                <select value={opts.layout} onChange={e => { const l = e.target.value as LayoutId; setOpts(o => ({ ...o, layout: l, landscape: l !== 'flow' && LAYOUTS[l].cols >= 3 ? true : o.landscape })); }}>
                  {(Object.keys(LAYOUTS) as LayoutId[]).map(id => <option key={id} value={id}>{LAYOUTS[id].label}</option>)}
                </select>
              </label>
              <div className="two">
                {solo && (
                  <label>Columns per page
                    <select value={opts.soloCols} onChange={e => set('soloCols', Number(e.target.value))}>
                      <option value={0}>Auto</option>
                      {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                )}
                {flow && (
                  <label>Columns per page
                    <select value={opts.flowCols} onChange={e => set('flowCols', Number(e.target.value))}>
                      {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                )}
                <label>Paper
                  <select value={opts.paper} onChange={e => set('paper', e.target.value as Opts['paper'])}>
                    <option value="a4">A4</option>
                    <option value="letter">Letter</option>
                  </select>
                </label>
                <label>Orientation
                  <select value={opts.landscape ? 'l' : 'p'} onChange={e => set('landscape', e.target.value === 'l')}>
                    <option value="p">Portrait</option>
                    <option value="l">Landscape</option>
                  </select>
                </label>
              </div>
              <label>{!flow && opts.autoFit ? 'Largest text size' : 'Text size'}: {opts.maxFont} pt
                <input type="range" min={7} max={24} step={0.5} value={opts.maxFont} onChange={e => set('maxFont', Number(e.target.value))} />
              </label>

              <div className="songs-pick">
                <div className="row gap-s">
                  <b>Songs ({songs.length}/{setlist.length})</b>
                  <span className="spacer" />
                  <button className="link" onClick={() => setPicked(new Set(setlist.map(s => s.id)))}>All</button>
                  <button className="link" onClick={() => setPicked(new Set())}>None</button>
                  {currentId && <button className="link" onClick={() => setPicked(new Set([currentId]))}>Only this one</button>}
                </div>
                {flow && opts.flowCols > 1 && (
                  <div className="arrange-help small muted">
                    <span>Each song starts a new column. Press <b>−</b> to put a song under the one before it, <b>+</b> to give it its own column again.</span>
                    {arranged && <button className="btn sm ghost arrange-reset" onClick={() => setArrange(NO_ARRANGE)}>Reset</button>}
                  </div>
                )}
                {(() => {
                  let k = -1; // index among the songs being printed
                  return ordered.map(({ item: s, num }, i) => {
                    const on = picked.has(s.id);
                    if (on) k++;
                    const fill = place[s.id] === 'fill';
                    const stepper = flow && on && opts.flowCols > 1;
                    return (
                      <div className={'pick-item' + (on ? '' : ' off')} key={s.id}>
                        <div className="pick-top">
                          <label className="check-row">
                            <input type="checkbox" checked={on} onChange={() => togglePick(s.id)} />
                            <span className="pick-title"><b>{num}.</b> {s.title}</span>
                          </label>
                          <span className="pick-move">
                            <button className="link" aria-label={`Move ${s.title} up`} title="Earlier" disabled={i === 0} onClick={() => move(s.id, -1)}>↑</button>
                            <button className="link" aria-label={`Move ${s.title} down`} title="Later" disabled={i === ordered.length - 1} onClick={() => move(s.id, 1)}>↓</button>
                          </span>
                        </div>
                        {on && (
                          <div className="pick-size">
                            <span className="muted small">Text</span>
                            <button className="col-step" aria-label={`Smaller text for ${s.title}`} disabled={sizeNow(s.id, k) <= SONG_PT.min} onClick={() => setSize(s.id, sizeNow(s.id, k) - 1)}>A−</button>
                            <span className={'col-name' + (own[s.id] ? ' chosen' : '')}>{sizeNow(s.id, k)} pt</span>
                            <button className="col-step" aria-label={`Larger text for ${s.title}`} disabled={sizeNow(s.id, k) >= SONG_PT.max} onClick={() => setSize(s.id, sizeNow(s.id, k) + 1)}>A+</button>
                            {own[s.id] !== undefined && <button className="link" aria-label={`Automatic text size for ${s.title}`} onClick={() => setSize(s.id, null)}>Auto</button>}
                          </div>
                        )}
                        {on && (flow || solo) && songs[k] && (() => {
                          const all = sectionsOf(songs[k].song);
                          const list = (cutAt[s.id] ?? []).filter(n => all.some(x => x.n === n)).sort((x, y) => x - y);
                          const free = all.filter(x => !list.includes(x.n)).map(x => x.n);
                          if (!all.length) return null;
                          const at = k; // `k` moves on to the next song before these buttons are pressed
                          const word = (solo ? opts.soloCols === 1 : opts.flowCols === 1) ? 'Page' : 'Column';
                          const offsets = (solo ? solos[at]?.sections : measures[at]?.sections) ?? [];
                          return (
                            <div className="pick-cuts">
                              {list.map((n, row) => {
                                const page = word === 'Page' ? 0 : pageOf(at, offsets[n]);
                                return (
                                  <div className="cut-row" key={n}>
                                    <span className="muted small">{word} {row + 2} starts at</span>
                                    <select aria-label={`${word} ${row + 2} of ${s.title} starts at`} value={n} onChange={e => setCuts(s.id, list.map(x => (x === n ? Number(e.target.value) : x)))}>
                                      {all.filter(x => x.n > (list[row - 1] ?? -1) && x.n < (list[row + 1] ?? Infinity)).map(x => <option key={x.n} value={x.n}>{x.name}</option>)}
                                    </select>
                                    <button className="link" aria-label={`Remove the ${word.toLowerCase()} break ${row + 1} of ${s.title}`} title="Remove" onClick={() => setCuts(s.id, list.filter(x => x !== n))}>✕</button>
                                    {page > 0 && <span className="muted small">page {page}</span>}
                                  </div>
                                );
                              })}
                              {free.length > 0 && <button className="btn sm ghost" onClick={() => setCuts(s.id, [...list, nextCut(at, list, free)])}>＋ Add {word.toLowerCase()}</button>}
                            </div>
                          );
                        })()}
                        {stepper && (
                          <div className="pick-col">
                            <button
                              className="col-step"
                              aria-label={`Put ${s.title} under the previous song`}
                              title="Put it under the previous song"
                              disabled={k === 0 || fill}
                              onClick={() => setFill(s.id, true)}
                            >−</button>
                            <span className={'col-name' + (noRoom.has(s.id) ? ' warn' : fill ? ' chosen' : '')}>
                              {columnText(k).col}{columnText(k).page && <small>{columnText(k).page}</small>}
                            </span>
                            <button
                              className="col-step"
                              aria-label={`Give ${s.title} its own column`}
                              title="Give it its own column"
                              disabled={!fill}
                              onClick={() => setFill(s.id, false)}
                            >+</button>
                          </div>
                        )}
                        {stepper && noRoom.has(s.id) && (
                          <div className="col-msg">No room under the previous song, so it starts a new column. Make the text smaller or use fewer songs.</div>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>

              <div className="more-opts">
                <b>More options</b>
                <label className="check-row"><input type="checkbox" checked={opts.notes} onChange={e => set('notes', e.target.checked)} /> Include leader notes</label>
                {Object.values(transpose).some(Boolean) && <label className="check-row"><input type="checkbox" checked={opts.myKeys} onChange={e => set('myKeys', e.target.checked)} /> Use my key changes (otherwise the band’s key)</label>}
                <label className="check-row"><input type="checkbox" checked={opts.pageNums} onChange={e => set('pageNums', e.target.checked)} /> Page numbers</label>
                {flow && <label className="check-row"><input type="checkbox" checked={opts.splitLong} onChange={e => set('splitLong', e.target.checked)} /> A long song may continue in the next column</label>}
                {!flow && <label className="check-row"><input type="checkbox" checked={opts.autoFit} onChange={e => set('autoFit', e.target.checked)} /> Shrink each song to fit its space</label>}
                {flow && opts.flowCols > 1 && (
                  <label className="check-row"><input type="checkbox" checked={opts.labels} onChange={e => set('labels', e.target.checked)} /> Show song labels on the preview (not saved)</label>
                )}
                <label>Margins: {opts.margin} mm
                  <input type="range" min={6} max={25} step={1} value={opts.margin} onChange={e => set('margin', Number(e.target.value))} />
                  <span className="muted small">Tip: use 12–16 mm if a printer clips near the edge.</span>
                </label>
                <button className="btn primary print-apply-btn" onClick={() => setShowOpts(false)}>Done · View preview ({nPages})</button>
              </div>
            </div>

            <div className="print-preview" ref={paneRef}>
              {!songs.length && <div className="empty-preview">Pick at least one song</div>}
              {warn.length > 0 && (
                <div className="warnings pv-warn">
                  {flow
                    ? <>Too tall for one column, so cut off: {warn.join(', ')}. Allow it to continue in the next column, use fewer columns, or make the text smaller.</>
                    : <>Doesn’t fit even at {MIN_PT} pt: {warn.join(', ')}. Use fewer songs per page or smaller margins.</>}
                </div>
              )}
              {Array.from({ length: nPages }, (_, p) => (
                <div key={p} className="pv-block">
                  <div className="pv-wrap" style={{ width: pageW * scale, height: (pageH - 2) * scale }}>
                    <div className="pv-scale" style={{ width: pageW, height: pageH - 2, transform: `scale(${scale})` }}>
                      {renderPage(p, true)}
                    </div>
                  </div>
                  <div className="pv-label">Page {p + 1} of {nPages}</div>
                </div>
              ))}
              {(flow || solo) && (
                <div className="flow-measure" aria-hidden style={{ width: colW }}>
                  {songs.map((s, k) => (
                    <div className="print-song print-scope" key={s.id} ref={el => { mEls.current[k] = el; }} style={{ fontSize: `${own[s.id] ?? opts.maxFont}pt` }}>
                      <SongSheet song={s.song} />
                      {opts.notes && s.note && <div className="print-note">{s.note}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="modal-foot">
            <span className="muted small grow print-foot-tip">
              {nPages} page{nPages === 1 ? '' : 's'} · In the window that opens, set the destination to <b>Save as PDF</b> (iPhone/iPad: tap Share, then Save to Files).
            </span>
            <button className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={!songs.length} onClick={doPrint}>Save as PDF</button>
          </div>
        </div>
      </div>
      {createPortal(<div className="print-root">{renderPages(false)}</div>, document.body)}
    </>
  );
}
