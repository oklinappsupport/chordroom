import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gridWidth, type GridSection } from '../engine';
import { ask } from './util';
import { ChordKeypad, type GridCursor } from './ChordKeypad';
import { GridChart } from './GridChart';

/** Width of the song column the preview pretends to be (a laptop screen), at the sheet's normal text size. */
const PAGE_W = 760;

/** A small, read-only picture of the bars as they will look on the song sheet, scaled down to fit. */
function SheetPreview({ grid }: { grid: GridSection }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ k: 0.5, h: 80 });
  useLayoutEffect(() => {
    const b = box.current, i = inner.current;
    if (!b || !i) return;
    const run = () => {
      const k = Math.min(0.55, ((b.parentElement?.clientWidth ?? PAGE_W) - 20) / PAGE_W); // small; minus the padding
      setFit(f => (Math.abs(f.k - k) < 0.001 && f.h === i.offsetHeight ? f : { k, h: i.offsetHeight }));
    };
    run();
    const ro = new ResizeObserver(run);
    ro.observe(b.parentElement ?? b);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="ge-preview" ref={box} aria-label="Preview: how the bars look on the sheet" style={{ height: fit.h * fit.k + 28, width: PAGE_W * fit.k + 22 }}>
      <span className="ge-preview-tag">Preview on the sheet</span>
      <div className="ge-preview-page" style={{ width: PAGE_W, transform: `scale(${fit.k})` }}>
        <div className="sheet" ref={inner} style={{ ['--fs' as string]: '20px' }}>
          <GridChart grid={{ ...grid, bars: grid.bars.slice(0, 8) }} />
          <div className="ln-plain ge-preview-words" aria-hidden>The words of the song go on here, as wide as the screen…</div>
        </div>
      </div>
    </div>
  );
}

/** Full-screen editor for one bar-grid section: the chart on the left, the keypad docked beside or below it. */
export function GridEditor({ initial, isNew, onSave, onDelete, onCancel, confirmDelete = true }: {
  initial: GridSection;
  /** Ask before removing the section (not needed where Undo can bring it back). */
  confirmDelete?: boolean;
  isNew: boolean;
  onSave: (g: GridSection) => void;
  onDelete?: () => void;
  onCancel: () => void;
}) {
  const [grid, setGrid] = useState(initial);
  const [cursor, setCursor] = useState<GridCursor>({ bar: 0, slot: 0 });
  const [hist, setHist] = useState<GridSection[]>([]);
  const [dirty, setDirty] = useState(false);
  const flush = useRef<(() => GridSection) | null>(null);

  const change = (g: GridSection) => { setHist(h => [...h.slice(-29), grid]); setGrid(g); setDirty(true); };
  const undo = () => {
    const p = hist[hist.length - 1];
    if (!p) return;
    setHist(h => h.slice(0, -1));
    setGrid(p);
    setCursor(c => ({ bar: Math.min(c.bar, p.bars.length - 1), slot: Math.min(c.slot, p.bars[0].slots.length - 1) }));
  };
  const moveTo = (c: GridCursor) => {
    const flushed = flush.current?.();
    if (flushed && flushed !== grid) change(flushed);
    setCursor(c);
  };
  const clickOut = () => {
    const g = flush.current?.() ?? grid;
    if (g.bars.some(b => b.slots.some(Boolean))) { onSave(g); return; }
    onCancel();
  };
  const cancel = () => { if (!dirty || ask('Discard your changes to these bars?')) onCancel(); };
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); cancelRef.current(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const [err, setErr] = useState('');
  const save = () => {
    const g = flush.current?.() ?? grid; // includes a chord that was typed but not entered yet
    if (g.bars.every(b => b.slots.every(s => !s))) { setErr('Enter at least one chord first.'); return; }
    onSave(g);
  };

  return (
    <div className="modal-back ge-back" onMouseDown={e => e.target === e.currentTarget && clickOut()}>
      <div className="modal ge-modal" role="dialog" aria-label="Bar editor">
        <div className="modal-head">
          <h3>{isNew ? `Add bars: ${initial.label || 'instrumental section'}` : 'Edit bars'}</h3>
          <button className="btn icon" aria-label="Close" onClick={cancel}>✕</button>
        </div>
        <div className="ge ge-body">
          <div className="ge-chart sheet" style={{ ['--fs' as string]: '24px' }}>
            {/* the chart you tap is always drawn full size; the chosen width shows in the small preview below */}
            <GridChart grid={{ ...grid, width: 'full' }} cursor={cursor} onCursor={moveTo} />
            <div className="ge-width">
              <span className="small muted">Width on the sheet</span>
              <div className="seg-toggle" role="group" aria-label="Width on the sheet">
                {([['narrow', 'Narrow'], ['medium', 'Medium'], ['full', 'Full']] as const).map(([w, name]) => (
                  <button type="button" key={name} className={gridWidth(grid) === w ? 'on' : ''} aria-pressed={gridWidth(grid) === w}
                    onClick={() => change({ ...grid, width: w === 'narrow' ? undefined : w })}>{name}</button>
                ))}
              </div>
            </div>
            <SheetPreview grid={grid} />
            <p className="muted small">Tap a beat, then pick a chord. Next moves along; at the end it adds a bar.</p>
          </div>
          <ChordKeypad grid={grid} cursor={cursor} canUndo={hist.length > 0} onGrid={change} onCursor={setCursor} onUndo={undo} flushRef={flush} />
        </div>
        <div className="modal-foot">
          {onDelete && <button className="btn ghost danger" onClick={() => { if (!confirmDelete || ask('Remove this bar section from the song?')) onDelete(); }}>Remove section</button>}
          <span className="spacer" />
          <button className="btn ghost" onClick={cancel}>Cancel</button>
          {err && <span className="small error" role="alert">{err}</span>}
          <button className="btn primary" onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}
