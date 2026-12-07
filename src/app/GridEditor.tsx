import { useEffect, useRef, useState } from 'react';
import type { GridSection } from '../engine';
import { ask } from './util';
import { ChordKeypad, type GridCursor } from './ChordKeypad';
import { GridChart } from './GridChart';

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
  const cancel = () => { if (!dirty || ask('Discard your changes to these bars?')) onCancel(); };

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const [err, setErr] = useState('');
  const save = () => {
    const g = flush.current?.() ?? grid; // includes a chord that was typed but not entered yet
    if (g.bars.every(b => b.slots.every(s => !s))) { setErr('Enter at least one chord first.'); return; }
    onSave(g);
  };

  return (
    <div className="modal-back ge-back" onMouseDown={e => e.target === e.currentTarget && cancel()}>
      <div className="modal ge-modal" role="dialog" aria-label="Bar editor">
        <div className="modal-head">
          <h3>{isNew ? `Add bars: ${initial.label || 'instrumental section'}` : 'Edit bars'}</h3>
          <button className="btn icon" aria-label="Close" onClick={cancel}>✕</button>
        </div>
        <div className="ge ge-body">
          <div className="ge-chart sheet" style={{ ['--fs' as string]: '24px' }}>
            <GridChart grid={grid} cursor={cursor} onCursor={setCursor} />
            <div className="ge-width">
              <span className="small muted">Bar width on the sheet</span>
              <div className="seg-toggle" role="group" aria-label="Bar width on the sheet">
                {([['narrow', 'Narrow'], ['medium', 'Medium'], [undefined, 'Full']] as const).map(([w, name]) => (
                  <button type="button" key={name} className={grid.width === w ? 'on' : ''} aria-pressed={grid.width === w} onClick={() => change({ ...grid, width: w })}>{name}</button>
                ))}
              </div>
            </div>
            <p className="muted small">Tap a beat, then pick a chord. Next moves along; at the end it adds a bar.</p>
          </div>
          <ChordKeypad grid={grid} cursor={cursor} canUndo={hist.length > 0} onGrid={change} onCursor={setCursor} onUndo={undo} flushRef={flush} />
        </div>
        <div className="modal-foot">
          {onDelete && <button className="btn ghost danger" onClick={() => { if (!confirmDelete || ask('Remove this bar section from the song?')) onDelete(); }}>Remove section</button>}
          <span className="spacer" />
          <button className="btn ghost" onClick={cancel}>Cancel</button>
          {err && <span className="small error">{err}</span>}
          <button className="btn primary" onClick={save}>{isNew ? 'Add section' : 'Save bars'}</button>
        </div>
      </div>
    </div>
  );
}
