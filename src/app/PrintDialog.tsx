import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { flowPlaces, packFlow, transposeSong, type FlowFrag, type FlowResult, type FlowSong, type Song } from '../engine';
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
  myKeys: boolean;
  notes: boolean;
  pageNums: boolean;
  labels: boolean; // flow layout: "Song 1 · Column 1" tags on the preview (never printed)
}
const DEFAULTS: Opts = {
  paper: 'a4', landscape: false, layout: 'flow', margin: 10, autoFit: true, maxFont: 11, flowCols: 2, splitLong: true,
  myKeys: true, notes: true, pageNums: false, labels: true,
};

interface PrintSong { id: string; num: number; title: string; note?: string; song: Song }
interface Measure { height: number; breaks: number[] }

/**
 * Flow layout, kept per session: songs whose place is 'fill' follow on under the previous song; every
 * other song starts a new column. (Older stored values such as 'p1c2' are ignored.)
 */
interface Arrange { place: Record<string, string>; spans: Record<string, number>; order: string[] }
const NO_ARRANGE: Arrange = { place: {}, spans: {}, order: [] };
const OPTS_KEY = 'wr:print:v2'; // v2: leader notes and my keys on by default, no header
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
  const [opts, setOpts] = useState<Opts>(() => ({ ...DEFAULTS, ...store.get<Partial<Opts>>(OPTS_KEY) }));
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
  const innerH = pageH - 2 * marginPx - (opts.pageNums ? FOOT_H + FOOT_GAP : 0);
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
  }, [flow, songs, opts.layout, opts.paper, opts.landscape, opts.margin, opts.autoFit, opts.maxFont, opts.notes, opts.pageNums]);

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
      return { ...m, newColumn: place[id] !== 'fill' && opts.flowCols > 1, span: spans[id] ?? 1 };
    });
    return packFlow(input, innerH - 2, opts.flowCols, SONG_GAP, opts.splitLong, innerH * 0.12);
  }, [flow, measures, songs, place, spans, innerH, opts.flowCols, opts.splitLong]);
  const places = useMemo(() => flowPlaces(flowResult, songs.length), [flowResult, songs.length]);
  /** Columns are numbered on across pages: page 2 of a 2-column layout holds columns 3 and 4. */
  const colNo = (page: number, col: number) => page * opts.flowCols + col + 1;
  const placeOf = new Map(songs.map((s, k) => [s.id, places[k]]));
  // songs set to follow on that had to start a new column anyway, because the column before was full
  const noRoom = new Set(songs.filter((s, k) => {
    const w = places[k], prev = places[k - 1];
    return k > 0 && w && prev && place[s.id] === 'fill' && colNo(w.page, w.column) !== colNo(prev.endPage, prev.endColumn);
  }).map(s => s.id));

  const gridPages = flow ? [] : chunk(songs, per);
  const nPages = flow ? flowResult.pages.length : gridPages.length;
  const flowTooBig = flowResult.overflow.map(i => songs[i]?.title).filter(Boolean) as string[];
  const warn = flow ? flowTooBig : tooBig;
  const arranged = setlist.some(s => place[s.id] === 'fill' || (spans[s.id] ?? 1) > 1) || arrange.order.length > 0;
  const setFill = (id: string, fill: boolean) => setArrange(a => {
    const next = { ...a.place };
    if (fill) next[id] = 'fill'; else delete next[id];
    return { ...a, place: next };
  });
  const cycleSpan = (id: string) => setArrange(a => {
    const n = (a.spans[id] ?? 1) >= Math.max(1, opts.flowCols) ? 1 : (a.spans[id] ?? 1) + 1;
    return { ...a, spans: { ...a.spans, [id]: n } };
  });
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
      <div className="print-page print-scope" key={p} style={{ width: pageW, height: preview ? pageH : pageH - 2, padding: marginPx }}>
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

  function renderFlowPage(page: FlowFrag[][], p: number, preview: boolean) {
    return (
      <div className="print-page print-scope" key={p} style={{ width: pageW, height: preview ? pageH : pageH - 2, padding: marginPx }}>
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
        <div className="modal print-modal" role="dialog" aria-label="Save as PDF">
          <div className="modal-head">
            <h3>Save as PDF</h3>
            <button className="btn icon" aria-label="Close" onClick={onClose}>✕</button>
          </div>

          <div className="print-body">
            <div className="print-opts">
              <label>Layout
                <select value={opts.layout} onChange={e => { const l = e.target.value as LayoutId; setOpts(o => ({ ...o, layout: l, landscape: l !== 'flow' && LAYOUTS[l].cols >= 3 ? true : o.landscape })); }}>
                  {(Object.keys(LAYOUTS) as LayoutId[]).map(id => <option key={id} value={id}>{LAYOUTS[id].label}</option>)}
                </select>
              </label>
              <div className="two">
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
                    const span = spans[s.id] ?? 1;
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
                            <button
                              className={'col-wide' + (span > 1 ? ' on' : '')}
                              title="Spread a long song evenly over several columns"
                              aria-label={`Width of ${s.title}: ${span} column${span > 1 ? 's' : ''}. Change`}
                              onClick={() => cycleSpan(s.id)}
                            >{span > 1 ? `${span} cols wide` : 'wide?'}</button>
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
                  <input type="range" min={4} max={25} step={1} value={opts.margin} onChange={e => set('margin', Number(e.target.value))} />
                </label>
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
            <span className="muted small grow">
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
