import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { flowPlaces, packFlow, transposeSong, type FlowFrag, type FlowPlace, type FlowResult, type FlowSong, type Song } from '../engine';
import type { SetlistItem } from '../shared/room';
import { SongSheet } from './SongSheet';
import { store } from './storage';
import { officialSong } from './util';
import './print.css';

const MM = 96 / 25.4; // CSS px per mm
const MIN_PT = 6;
const PAPER = { a4: [210, 297], letter: [215.9, 279.4] } as const;
const COL_GAP = 6 * MM; // between columns
const SONG_GAP = 5 * MM; // between songs stacked in a column (flow layout)
const HEAD_H = 8 * MM, HEAD_GAP = 3 * MM; // optional page header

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
  myKeys: boolean;
  notes: boolean;
  header: boolean;
  labels: boolean; // flow layout: "Song 1 · Column 1" tags on the preview (never printed)
}
const DEFAULTS: Opts = {
  paper: 'a4', landscape: false, layout: 'flow', margin: 10, autoFit: true, maxFont: 11, flowCols: 2, splitLong: true,
  myKeys: false, notes: true, header: false, labels: true,
};

interface PrintSong { id: string; num: number; title: string; note?: string; song: Song }
interface Measure { height: number; breaks: number[] }

/**
 * Flow layout: where each song goes, kept per session. A placement is 'fill' (follow on under the previous
 * song) or 'p2c1' (page 2, column 1; 1-based). Songs without one start a new column.
 */
interface Arrange { place: Record<string, string>; spans: Record<string, number>; order: string[] }
const NO_ARRANGE: Arrange = { place: {}, spans: {}, order: [] };
const parsePlace = (v: string | undefined) => {
  const m = /^p(\d+)c(\d+)$/.exec(v ?? '');
  return m ? { page: Number(m[1]) - 1, column: Number(m[2]) - 1 } : null;
};
const placeName = (page: number, col: number, cols: number) => (cols > 1 ? `Page ${page + 1} · Column ${col + 1}` : `Page ${page + 1}`);
/** "Page 1 · Column 2", or "Page 1 · Column 2 → 3" for a song that runs on into later columns. */
function whereText(w: FlowPlace, cols: number) {
  const start = placeName(w.page, w.column, cols);
  if (w.endPage === w.page && w.endColumn === w.column) return start;
  if (w.endPage === w.page) return `${start} → ${w.endColumn + 1}`;
  return `${start} → ${placeName(w.endPage, w.endColumn, cols)}`;
}
const arrangeKey = (sessionName: string) => `wr:print:arrange:${/^#\/r\/([a-z0-9]+)/.exec(location.hash)?.[1] ?? sessionName}`;

function chunk<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

export function PrintDialog({ setlist, currentId, transpose, sessionName, date, onClose }: {
  setlist: SetlistItem[];
  currentId: string | null;
  transpose: Record<string, number>;
  sessionName: string;
  date?: string;
  onClose: () => void;
}) {
  const [opts, setOpts] = useState<Opts>(() => ({ ...DEFAULTS, ...store.get<Partial<Opts>>('wr:print') }));
  const [picked, setPicked] = useState<Set<string>>(() => new Set(setlist.map(s => s.id)));
  const [arrange, setArrange] = useState<Arrange>(() => ({ ...NO_ARRANGE, ...store.get<Partial<Arrange>>(arrangeKey(sessionName)) }));
  const { place, spans } = arrange;
  const [fits, setFits] = useState<number[]>([]);
  const [tooBig, setTooBig] = useState<string[]>([]);
  const [measures, setMeasures] = useState<Measure[]>([]);
  const [paneW, setPaneW] = useState(560);
  const paneRef = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const mEls = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => { store.set('wr:print', opts); }, [opts]);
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
    const ro = new ResizeObserver(() => setPaneW(el.clientWidth));
    ro.observe(el);
    setPaneW(el.clientWidth);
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
      return { id: it.id, num, title: it.title, note: it.note, song: opts.myKeys && semis ? transposeSong(base, semis) : base };
    }),
    [ordered, picked, opts.myKeys, transpose],
  );

  const flow = opts.layout === 'flow';
  const [pw0, ph0] = PAPER[opts.paper];
  const [pwMm, phMm] = opts.landscape ? [ph0, pw0] : [pw0, ph0];
  const pageW = pwMm * MM, pageH = phMm * MM, marginPx = opts.margin * MM;
  const innerW = pageW - 2 * marginPx;
  const innerH = pageH - 2 * marginPx - (opts.header ? HEAD_H + HEAD_GAP : 0);
  const { cols, rows } = flow ? { cols: opts.flowCols, rows: 1 } : LAYOUTS[opts.layout];
  const per = cols * rows;
  const colW = (innerW - (cols - 1) * COL_GAP) / cols;
  const scale = Math.max(0.2, Math.min(1, (paneW - 40) / pageW));

  // ---- Fixed grid layouts: shrink each song's text until it fits its box ----
  useLayoutEffect(() => {
    if (flow) { setTooBig(t => (t.length ? [] : t)); return; }
    els.current.length = songs.length;
    const sizes: number[] = [];
    const big: string[] = [];
    songs.forEach((s, k) => {
      const el = els.current[k];
      const cell = el?.parentElement;
      if (!el || !cell) { sizes.push(opts.maxFont); return; }
      let fs = opts.maxFont;
      const ok = () => el.offsetHeight <= cell.clientHeight + 1 && el.scrollWidth <= cell.clientWidth + 1;
      el.style.fontSize = fs + 'pt';
      if (opts.autoFit) while (!ok() && fs > MIN_PT) { fs -= 0.5; el.style.fontSize = fs + 'pt'; }
      if (!ok()) big.push(s.title);
      sizes.push(fs);
    });
    setFits(prev => (prev.length === sizes.length && prev.every((v, i) => v === sizes[i]) ? prev : sizes));
    setTooBig(prev => (prev.join('|') === big.join('|') ? prev : big));
  }, [flow, songs, opts.layout, opts.paper, opts.landscape, opts.margin, opts.autoFit, opts.maxFont, opts.notes, opts.header]);

  // ---- Flow layout: measure every song at the real column width, then pack ----
  useLayoutEffect(() => {
    if (!flow) return;
    const next: Measure[] = songs.map((_, k) => {
      const el = mEls.current[k];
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
      return { height: Math.ceil(el.getBoundingClientRect().height), breaks };
    });
    setMeasures(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [flow, songs, colW, opts.maxFont, opts.notes, opts.flowCols, opts.paper, opts.landscape, opts.margin]);

  const flowResult: FlowResult = useMemo(() => {
    if (!flow || measures.length !== songs.length) return { pages: [], overflow: [], crowded: [] };
    const input: FlowSong[] = measures.map((m, k) => {
      const id = songs[k].id;
      const at = parsePlace(place[id]);
      return { ...m, newColumn: !at && place[id] !== 'fill' && opts.flowCols > 1, span: spans[id] ?? 1, ...(at ? { at } : {}) };
    });
    return packFlow(input, innerH - 2, opts.flowCols, SONG_GAP, opts.splitLong, innerH * 0.12);
  }, [flow, measures, songs, place, spans, innerH, opts.flowCols, opts.splitLong]);
  const places = useMemo(() => flowPlaces(flowResult, songs.length), [flowResult, songs.length]);
  const placeOf = new Map(songs.map((s, k) => [s.id, places[k]]));
  const crowdedIds = new Set(flowResult.crowded.map(k => songs[k]?.id));

  const gridPages = flow ? [] : chunk(songs, per);
  const nPages = flow ? flowResult.pages.length : gridPages.length;
  const flowTooBig = flowResult.overflow.map(i => songs[i]?.title).filter(Boolean) as string[];
  const warn = flow ? flowTooBig : tooBig;
  /** The column a song was put in, as the selector shows it (a column past the page width counts as the last). */
  const placeValue = (id: string) => {
    const at = parsePlace(place[id]);
    if (at) return `p${at.page + 1}c${Math.min(at.column, opts.flowCols - 1) + 1}`;
    return place[id] === 'fill' && opts.flowCols > 1 ? 'fill' : 'auto';
  };
  // pages offered in the selector: every page there is, plus one more
  const pageChoices = Math.max(nPages, ...songs.map(s => (parsePlace(place[s.id])?.page ?? -1) + 1)) + 1;
  const arranged = setlist.some(s => (place[s.id] && place[s.id] !== 'new') || (spans[s.id] ?? 1) > 1) || arrange.order.length > 0;
  const setPlace = (id: string, v: string) => setArrange(a => {
    const next = { ...a.place };
    if (v === 'auto') delete next[id]; else next[id] = v;
    return { ...a, place: next };
  });
  const move = (id: string, d: -1 | 1) => setArrange(a => {
    const ids = ordered.map(o => o.item.id);
    const i = ids.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= ids.length) return a;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    return { ...a, order: ids.every((x, n) => x === setlist[n]?.id) ? [] : ids };
  });

  function head(p: number) {
    return opts.header ? (
      <div className="print-head" style={{ height: HEAD_H, marginBottom: HEAD_GAP }}>
        <b>{sessionName}</b>{date && <span>· {date}</span>}
        <span className="pn">{p + 1} / {nPages}</span>
      </div>
    ) : null;
  }

  function renderGridPage(group: PrintSong[], p: number, preview: boolean) {
    return (
      <div className="print-page print-scope" key={p} style={{ width: pageW, height: preview ? pageH : pageH - 2, padding: marginPx }}>
        {head(p)}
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
      </div>
    );
  }

  function renderFlowPage(page: FlowFrag[][], p: number, preview: boolean) {
    return (
      <div className="print-page print-scope" key={p} style={{ width: pageW, height: preview ? pageH : pageH - 2, padding: marginPx }}>
        {head(p)}
        <div className="flow-cols" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: COL_GAP }}>
          {Array.from({ length: cols }, (_, c) => (
            <div className="flow-col" key={c}>
              {(page[c] ?? []).map((f, j) => {
                const s = songs[f.song];
                const first = places[f.song]?.page === p && places[f.song]?.column === c && f.from === 0;
                return (
                  <div className="flow-frag" key={`${f.song}-${f.from}`} style={{ height: f.to - f.from, marginTop: j ? SONG_GAP : 0 }}>
                    <div className="print-song" style={{ fontSize: `${opts.maxFont}pt`, marginTop: -f.from }}>
                      <SongSheet song={s.song} />
                      {opts.notes && s.note && <div className="print-note">{s.note}</div>}
                    </div>
                    {preview && opts.labels && (
                      // on screen only: which song this is and where it landed
                      <span
                        className={'pv-tag' + (crowdedIds.has(s.id) ? ' warn' : parsePlace(place[s.id]) ? ' chosen' : '')}
                        style={{ fontSize: 10 / scale }}
                      >
                        Song {s.num}{first ? (cols > 1 ? ` · Column ${c + 1}` : '') : ' (continued)'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const renderPages = (preview: boolean) =>
    flow ? flowResult.pages.map((pg, p) => renderFlowPage(pg, p, preview)) : gridPages.map((g, p) => renderGridPage(g, p, preview));

  function doPrint() {
    const prev = document.title;
    document.title = [sessionName, date].filter(Boolean).join(' ');
    window.addEventListener('afterprint', () => { document.title = prev; }, { once: true });
    window.print();
  }

  const togglePick = (id: string) => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <>
      <style>{`@page { size: ${opts.paper === 'a4' ? 'A4' : 'letter'} ${opts.landscape ? 'landscape' : 'portrait'}; margin: 0; }`}</style>
      <div className="modal-back" onMouseDown={e => e.target === e.currentTarget && onClose()}>
        <div className="modal print-modal" role="dialog" aria-label="Print setup">
          <div className="modal-head">
            <h3>Print / PDF setup</h3>
            <button className="btn icon" aria-label="Close" onClick={onClose}>✕</button>
          </div>

          <div className="print-body">
            <div className="print-opts">
              <label>Layout
                <select value={opts.layout} onChange={e => { const l = e.target.value as LayoutId; setOpts(o => ({ ...o, layout: l, landscape: l !== 'flow' && LAYOUTS[l].cols >= 3 ? true : o.landscape })); }}>
                  {(Object.keys(LAYOUTS) as LayoutId[]).map(id => <option key={id} value={id}>{LAYOUTS[id].label}</option>)}
                </select>
              </label>
              {flow && (
                <>
                  <label>Columns per page
                    <select value={opts.flowCols} onChange={e => set('flowCols', Number(e.target.value))}>
                      {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  <label className="check-row"><input type="checkbox" checked={opts.splitLong} onChange={e => set('splitLong', e.target.checked)} /> A long song may continue in the next column</label>
                </>
              )}
              <div className="two">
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
              <label>Margins: {opts.margin} mm
                <input type="range" min={4} max={25} step={1} value={opts.margin} onChange={e => set('margin', Number(e.target.value))} />
              </label>
              <label>{!flow && opts.autoFit ? 'Largest text size' : 'Text size'}: {opts.maxFont} pt
                <input type="range" min={7} max={24} step={0.5} value={opts.maxFont} onChange={e => set('maxFont', Number(e.target.value))} />
              </label>
              {!flow && <label className="check-row"><input type="checkbox" checked={opts.autoFit} onChange={e => set('autoFit', e.target.checked)} /> Shrink each song to fit its space</label>}
              <label className="check-row"><input type="checkbox" checked={opts.header} onChange={e => set('header', e.target.checked)} /> Session name and page number on each page</label>
              <label className="check-row"><input type="checkbox" checked={opts.notes} onChange={e => set('notes', e.target.checked)} /> Include leader notes</label>
              <label className="check-row"><input type="checkbox" checked={opts.myKeys} onChange={e => set('myKeys', e.target.checked)} /> Use my key changes (otherwise the song key)</label>

              <div className="songs-pick">
                <div className="row gap-s">
                  <b>Songs ({songs.length}/{setlist.length})</b>
                  <span className="spacer" />
                  <button className="link" onClick={() => setPicked(new Set(setlist.map(s => s.id)))}>All</button>
                  <button className="link" onClick={() => setPicked(new Set())}>None</button>
                  {currentId && <button className="link" onClick={() => setPicked(new Set([currentId]))}>Only this one</button>}
                </div>
                {flow && (
                  <div className="arrange-help small muted">
                    <span>Each song starts a new column. Pick a column for a song, or let it follow on under the previous one.</span>
                    {arranged && <button className="btn sm ghost arrange-reset" onClick={() => setArrange(NO_ARRANGE)}>Reset to automatic</button>}
                  </div>
                )}
                {flow && (
                  <label className="check-row small">
                    <input type="checkbox" checked={opts.labels} onChange={e => set('labels', e.target.checked)} /> Show song labels on the preview (not printed)
                  </label>
                )}
                {ordered.map(({ item: s, num }, i) => {
                  const on = picked.has(s.id);
                  const where = flow && on ? placeOf.get(s.id) : null;
                  const chosen = parsePlace(place[s.id]);
                  const crowded = crowdedIds.has(s.id);
                  return (
                    <div className={'pick-item' + (on ? '' : ' off')} key={s.id}>
                      <div className="pick-top">
                        <label className="check-row">
                          <input type="checkbox" checked={on} onChange={() => togglePick(s.id)} />
                          <span className="pick-title"><b>Song {num}</b> · {s.title}</span>
                        </label>
                        <span className="pick-move">
                          <button className="link" aria-label={`Move ${s.title} up`} title="Print earlier" disabled={i === 0} onClick={() => move(s.id, -1)}>↑</button>
                          <button className="link" aria-label={`Move ${s.title} down`} title="Print later" disabled={i === ordered.length - 1} onClick={() => move(s.id, 1)}>↓</button>
                        </span>
                      </div>
                      {flow && on && (
                        <div className="pick-place">
                          <select
                            aria-label={`Where to put ${s.title}`}
                            value={placeValue(s.id)}
                            className={'place-sel' + (chosen ? ' chosen' : '')}
                            onChange={e => setPlace(s.id, e.target.value)}
                          >
                            <option value="auto">{opts.flowCols > 1 ? 'Auto · new column' : 'Auto'}</option>
                            {opts.flowCols > 1 && <option value="fill">Follow on under the previous song</option>}
                            {Array.from({ length: pageChoices }, (_, p) => (
                              <optgroup key={p} label={`Page ${p + 1}`}>
                                {Array.from({ length: opts.flowCols }, (_, c) => (
                                  <option key={c} value={`p${p + 1}c${c + 1}`}>{placeName(p, c, opts.flowCols)}</option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                          {opts.flowCols > 1 && (
                            <select
                              aria-label={`Width of ${s.title}`}
                              title="Spread a long song evenly over several columns"
                              value={spans[s.id] ?? 1}
                              onChange={e => { const n = Number(e.target.value); setArrange(a => ({ ...a, spans: { ...a.spans, [s.id]: n } })); }}
                            >
                              <option value={1}>1 column wide</option>
                              {Array.from({ length: opts.flowCols - 1 }, (_, n) => n + 2).map(n => <option key={n} value={n}>Spread over {n} columns</option>)}
                            </select>
                          )}
                          <span className={'where' + (crowded ? ' warn' : chosen ? ' chosen' : '')}>
                            {where ? <>→ {whereText(where, opts.flowCols)}{crowded && ' · too full'}</> : '…'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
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
              {flow && flowResult.crowded.length > 0 && (
                <div className="warnings pv-warn">
                  Not enough room:{' '}
                  {flowResult.crowded.map((k, n) => {
                    const s = songs[k], at = parsePlace(place[s?.id ?? '']);
                    return s && at ? (
                      <span key={s.id}>
                        {n > 0 && '; '}Song {s.num} “{s.title}” doesn’t fit in {placeName(at.page, Math.min(at.column, opts.flowCols - 1), opts.flowCols)}, so it moves on to the next column
                      </span>
                    ) : null;
                  })}
                  . Choose another column for one of the songs there, or make the text smaller.
                </div>
              )}
              {Array.from({ length: nPages }, (_, p) => (
                <div key={p} className="pv-block">
                  <div className="pv-wrap" style={{ width: pageW * scale, height: pageH * scale }}>
                    <div className="pv-scale" style={{ width: pageW, height: pageH, transform: `scale(${scale})` }}>
                      {flow ? renderFlowPage(flowResult.pages[p], p, true) : renderGridPage(gridPages[p], p, true)}
                    </div>
                  </div>
                  <div className="pv-label">Page {p + 1} of {nPages}</div>
                </div>
              ))}
              {flow && (
                <div className="flow-measure" aria-hidden style={{ width: colW }}>
                  {songs.map((s, k) => (
                    <div className="print-song print-scope" key={s.id} ref={el => { mEls.current[k] = el; }} style={{ fontSize: `${opts.maxFont}pt` }}>
                      <SongSheet song={s.song} />
                      {opts.notes && s.note && <div className="print-note">{s.note}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="modal-foot">
            <span className="muted small grow">{nPages} page{nPages === 1 ? '' : 's'} · in the print window choose “Save as PDF”</span>
            <button className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={!songs.length} onClick={doPrint}>Print / Save as PDF</button>
          </div>
        </div>
      </div>
      {createPortal(<div className="print-root">{renderPages(false)}</div>, document.body)}
    </>
  );
}
