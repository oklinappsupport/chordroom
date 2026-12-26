import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  GRID_KINDS, TIME_SIGS, draftIsValid, formatChord, gridRows, insertBar, deleteBar, parseGridChord, parseGridText,
  patchBar, repeatPreviousBar, setSlot, setTime, slotsPerBar, tapBackspace,
  type GridKind, type GridSection, type TimeSig,
} from '../engine';
import { ChordKeys } from './ChordKeys';
import { store } from './storage';

export interface GridCursor { bar: number; slot: number }

const RECENT_KEY = 'wr:chords';
const BAR_LABELS = ['', 'A', 'B', 'C', 'D'];

type Tab = 'chord' | 'bar' | 'section';

/**
 * iReal-style chord keypad for a bar grid. It edits `grid` at `cursor`; the parent owns both
 * (and the undo history) so the chart and the keypad always agree.
 */
export function ChordKeypad({ grid, cursor, canUndo, onGrid, onCursor, onUndo, flushRef }: {
  grid: GridSection;
  cursor: GridCursor;
  canUndo: boolean;
  onGrid: (g: GridSection) => void;
  onCursor: (c: GridCursor) => void;
  onUndo: () => void;
  /** Lets the parent read the grid with a chord that was typed but not yet entered (Save without pressing Next). */
  flushRef?: MutableRefObject<(() => GridSection) | null>;
}) {
  const [tab, setTab] = useState<Tab>('chord');
  const [pickTime, setPickTime] = useState(false); // the time-signature choices under the options row
  const bar = grid.bars[cursor.bar];
  const cur = bar?.slots[cursor.slot] ?? null;
  const curText = cur ? formatChord(cur) : '';
  const [draft, setDraft] = useState(curText);
  const [recent, setRecent] = useState<string[]>(() => store.get<string[]>(RECENT_KEY) ?? []);
  const inputRef = useRef<HTMLInputElement>(null);
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  // Moving the cursor (or the slot changing from outside) loads that slot's chord into the draft.
  useEffect(() => { setDraft(curText); }, [cursor.bar, cursor.slot, curText]);

  const valid = draftIsValid(draft);
  if (flushRef) flushRef.current = () => {
    const t = draft.trim();
    if (!t) return setSlot(grid, cursor.bar, cursor.slot, null);
    const ch = parseGridChord(t);
    return ch ? setSlot(grid, cursor.bar, cursor.slot, ch) : grid;
  };
  const recents = recent.slice(0, 6);
  const refocus = () => { if (!touch) inputRef.current?.focus({ preventScroll: true }); };

  const lastBar = grid.bars.length - 1;
  const barHasChord = (g: GridSection, i: number) => g.bars[i]?.slots.some(Boolean) ?? false;

  /** Where "next beat" goes from `c`; adds a bar after the last one when that bar has chords in it. */
  const stepNext = (g: GridSection, c: GridCursor): { g: GridSection; c: GridCursor } => {
    if (c.slot + 1 < (g.bars[c.bar]?.slots.length ?? 0)) return { g, c: { bar: c.bar, slot: c.slot + 1 } };
    return stepBar(g, c);
  };
  const stepBar = (g: GridSection, c: GridCursor): { g: GridSection; c: GridCursor } => {
    if (c.bar < g.bars.length - 1) return { g, c: { bar: c.bar + 1, slot: 0 } };
    if (barHasChord(g, c.bar)) return { g: insertBar(g, c.bar), c: { bar: c.bar + 1, slot: 0 } };
    return { g, c };
  };

  /** Write `text` into the cursor slot, then move. */
  const commit = (text: string, move: 'stay' | 'next' | 'bar') => {
    const t = text.trim();
    const chord = t ? parseGridChord(t) : null;
    if (t && !chord) return;
    let g = setSlot(grid, cursor.bar, cursor.slot, chord);
    if (t) {
      const next = [t, ...recent.filter(x => x !== t)].slice(0, 12);
      setRecent(next); store.set(RECENT_KEY, next);
    }
    let c = cursor;
    if (move === 'next') ({ g, c } = stepNext(g, cursor));
    if (move === 'bar') ({ g, c } = stepBar(g, cursor));
    if (g !== grid) onGrid(g);
    if (c !== cursor) onCursor(c);
    setDraft(g.bars[c.bar]?.slots[c.slot] ? formatChord(g.bars[c.bar].slots[c.slot]!) : '');
    refocus();
  };

  const moveCursor = (dBar: number, dSlot: number) => {
    // commit a valid pending draft first so arrows never throw typing away
    let g = grid;
    if (valid && draft !== curText) { const ch = draft.trim() ? parseGridChord(draft.trim()) : null; g = setSlot(grid, cursor.bar, cursor.slot, ch); onGrid(g); }
    let b = cursor.bar, s = cursor.slot;
    if (dBar) b = Math.min(Math.max(0, b + dBar), g.bars.length - 1);
    if (dSlot) {
      s += dSlot;
      if (s < 0) { if (b > 0) { b -= 1; s = g.bars[b].slots.length - 1; } else s = 0; }
      else if (s >= g.bars[b].slots.length) { if (b < g.bars.length - 1) { b += 1; s = 0; } else s = g.bars[b].slots.length - 1; }
    }
    s = Math.min(s, g.bars[b].slots.length - 1);
    onCursor({ bar: b, slot: s });
  };

  const backspace = () => {
    if (draft) setDraft(tapBackspace(draft));
    else if (cur) onGrid(setSlot(grid, cursor.bar, cursor.slot, null));
    else moveCursor(0, -1);
    refocus();
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case ' ': e.preventDefault(); if (valid) commit(draft, 'next'); break;
      case '|': e.preventDefault(); if (valid) commit(draft, 'bar'); break;
      case 'Enter': e.preventDefault(); if (valid) commit(draft, 'stay'); break;
      case 'ArrowLeft': e.preventDefault(); moveCursor(0, -1); break;
      case 'ArrowRight': e.preventDefault(); moveCursor(0, 1); break;
      case 'ArrowUp': e.preventDefault(); moveCursor(-4, 0); break;
      case 'ArrowDown': e.preventDefault(); moveCursor(4, 0); break;
      case 'Backspace': if (!draft) { e.preventDefault(); backspace(); } break;
    }
  };
  const onType = (v: string) => {
    // Space and "|" also arrive here (mobile keyboards) when no keydown told us first.
    // Only auto-commit a single trailing delimiter; don't silently truncate a multi-character paste.
    if (v.length === draft.length + 1) {
      const m = /^([^ |]*?)([ |])$/.exec(v);
      if (m && draftIsValid(m[1])) { commit(m[1], m[2] === '|' ? 'bar' : 'next'); return; }
    }
    setDraft(/^[a-g]/.test(v) ? v[0].toUpperCase() + v.slice(1) : v);
  };

  const key = (label: string, fn: () => void, cls = '', title?: string, disabled = false) => (
    <button type="button" key={label} className={'kp-key ' + cls} title={title} disabled={disabled}
      onMouseDown={e => e.preventDefault()} onClick={() => { fn(); refocus(); }}>{label}</button>
  );

  const percent = () => {
    if (cursor.bar < 1) return;
    const g = repeatPreviousBar(grid, cursor.bar);
    const s = stepBar(g, { bar: cursor.bar, slot: 0 });
    onGrid(s.g); onCursor(s.c);
  };

  const patch = (p: Parameters<typeof patchBar>[2]) => onGrid(patchBar(grid, cursor.bar, p));
  const chooseTime = (t: TimeSig) => {
    onGrid(setTime(grid, t));
    onCursor({ bar: cursor.bar, slot: Math.min(cursor.slot, slotsPerBar(t) - 1) });
    setPickTime(false);
  };
  /** The grid with a chord that is typed but not entered yet, so adding or removing a bar never drops it. */
  const held = () => (valid && draft !== curText ? setSlot(grid, cursor.bar, cursor.slot, draft.trim() ? parseGridChord(draft.trim()) : null) : grid);
  const addBarAfter = () => { onGrid(insertBar(held(), cursor.bar)); onCursor({ bar: cursor.bar + 1, slot: 0 }); };
  const removeBar = () => { onGrid(deleteBar(grid, cursor.bar)); onCursor({ bar: Math.min(cursor.bar, lastBar - 1), slot: 0 }); };
  const cycleRepeatEnd = () => patch({ repeatEnd: !bar?.repeatEnd ? 2 : bar.repeatEnd >= 4 ? undefined : bar.repeatEnd + 1 });
  /** The bar-label key steps A → B → C → D → none; a label typed by hand is changed on the Bar tab. */
  const nextLabel = () => {
    const at = BAR_LABELS.indexOf(bar?.label ?? '');
    if (at < 0) setTab('bar'); else patch({ label: BAR_LABELS[(at + 1) % BAR_LABELS.length] || undefined });
  };
  const opt = (id: string, label: string, title: string, fn: () => void, on?: boolean, disabled = false, cls = '') => (
    <button type="button" key={id} className={'kp-key opt ' + cls + (on ? ' on' : '')} title={title} aria-label={title} aria-pressed={on} disabled={disabled}
      onMouseDown={e => e.preventDefault()} onClick={() => { fn(); refocus(); }}>{label}</button>
  );

  const [fast, setFast] = useState(() => gridRows(grid.bars).join('\n'));
  const [fastWarn, setFastWarn] = useState<string[]>([]);
  useEffect(() => { if (tab === 'section') setFast(gridRows(grid.bars).join('\n')); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="keypad" role="group" aria-label="Chord keypad">
      <div className="kp-tabs" role="tablist">
        {(['chord', 'bar', 'section'] as Tab[]).map(t => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'chord' ? 'Chord' : t === 'bar' ? 'Bar' : 'Section'}
          </button>
        ))}
        <span className="kp-pos">Bar {cursor.bar + 1}/{grid.bars.length} · beat {cursor.slot + 1}</span>
      </div>

      {tab === 'chord' && (
        <>
          <div className="kp-top">
            <div className={'kp-preview' + (valid ? '' : ' bad')} aria-live="polite">{draft.trim() ? draft : cur ? curText : '·'}</div>
            <input
              ref={inputRef} className="kp-input" value={draft} placeholder="type a chord" aria-label="Chord"
              aria-invalid={!valid} inputMode={touch ? 'none' : 'text'} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              autoFocus={!touch} onChange={e => onType(e.target.value)} onKeyDown={onKey}
            />
          </div>

          {recents.length > 0 && (
            <div className="kp-sug-row" aria-label="Recent chords">
              <span className="kp-lbl">Recent</span>
              {recents.map(c => <button key={c} type="button" className="kp-sg recent" onMouseDown={e => e.preventDefault()} onClick={() => commit(c, 'next')}>{c}</button>)}
            </div>
          )}

          <ChordKeys draft={draft} onDraft={setDraft} onBackspace={backspace} noChord onPress={refocus} after={<>
            {opt('rs', '𝄆', 'Repeat start', () => patch({ repeatStart: !bar?.repeatStart }), !!bar?.repeatStart, false, 'sign')}
            {opt('re', bar?.repeatEnd && bar.repeatEnd > 2 ? `𝄇${bar.repeatEnd}` : '𝄇', 'Repeat end (tap again for ×3, ×4)', cycleRepeatEnd, !!bar?.repeatEnd, false, 'sign')}
            {opt('e1', '1.', '1st ending', () => patch({ ending: bar?.ending === 1 ? undefined : 1 }), bar?.ending === 1)}
            {opt('e2', '2.', '2nd ending', () => patch({ ending: bar?.ending === 2 ? undefined : 2 }), bar?.ending === 2)}
            {opt('lb', bar?.label ? bar.label.slice(0, 3) : '[A]', 'Bar label (A, B, C, D)', nextLabel, !!bar?.label)}
            {opt('ts', grid.time, 'Time signature', () => setPickTime(v => !v), pickTime)}
            {opt('add', '+bar', 'Add a bar after this one', addBarAfter, undefined, false, 'tight')}
            {opt('del', '−bar', 'Delete this bar', removeBar, undefined, grid.bars.length <= 1, 'tight')}
            {opt('pc', '%', 'Repeat the previous bar', percent, undefined, cursor.bar < 1)}
            {opt('un', '↶', 'Undo', onUndo, undefined, !canUndo)}
            {pickTime && (
              <div className="kp-times" role="group" aria-label="Time signature (whole section)">
                {TIME_SIGS.map(t => <button type="button" key={t} className={'kp-key' + (grid.time === t ? ' on' : '')} aria-pressed={grid.time === t} onClick={() => chooseTime(t)}>{t}</button>)}
              </div>
            )}
            <button type="button" className="kp-key next" disabled={!valid} onMouseDown={e => e.preventDefault()} onClick={() => commit(draft, 'next')}>Next ›</button>
          </>} />
          <div className="kp-hint muted small">Keyboard: type a chord · Space next beat · | next bar · Enter confirm · arrows move</div>
        </>
      )}

      {tab === 'bar' && bar && (
        <div className="kp-panel">
          <div className="kp-row">
            <button className="kp-key" onClick={() => onGrid(insertBar(grid, cursor.bar - 1))}>＋ Bar before</button>
            <button className="kp-key" onClick={() => { const g = insertBar(grid, cursor.bar); onGrid(g); onCursor({ bar: cursor.bar + 1, slot: 0 }); }}>＋ Bar after</button>
            <button className="kp-key danger" disabled={grid.bars.length <= 1} onClick={removeBar}>Delete bar</button>
          </div>
          <div className="kp-row">
            <button className={'kp-key' + (bar.repeatStart ? ' on' : '')} aria-pressed={!!bar.repeatStart} onClick={() => patch({ repeatStart: !bar.repeatStart })}>𝄆 Repeat start</button>
            <button className={'kp-key' + (bar.repeatEnd ? ' on' : '')} aria-pressed={!!bar.repeatEnd} onClick={cycleRepeatEnd}>
              𝄇 Repeat end{bar.repeatEnd ? ` ×${bar.repeatEnd}` : ''}
            </button>
          </div>
          <div className="kp-row">
            <button className={'kp-key' + (bar.ending === 1 ? ' on' : '')} aria-pressed={bar.ending === 1} onClick={() => patch({ ending: bar.ending === 1 ? undefined : 1 })}>1st ending</button>
            <button className={'kp-key' + (bar.ending === 2 ? ' on' : '')} aria-pressed={bar.ending === 2} onClick={() => patch({ ending: bar.ending === 2 ? undefined : 2 })}>2nd ending</button>
          </div>
          <label className="kp-field">Bar label (e.g. A, B)
            <input value={bar.label ?? ''} maxLength={8} onChange={e => patch({ label: e.target.value.replace(/[<>|]/g, '') || undefined })} />
          </label>
          <div className="kp-field">Time signature (whole section)
            <div className="kp-row">
              {TIME_SIGS.map(t => <button key={t} className={'kp-key' + (grid.time === t ? ' on' : '')} aria-pressed={grid.time === t} onClick={() => chooseTime(t)}>{t}</button>)}
            </div>
          </div>
        </div>
      )}

      {tab === 'section' && (
        <div className="kp-panel">
          <label className="kp-field">Section label
            <input value={grid.label} maxLength={40} onChange={e => onGrid({ ...grid, label: e.target.value })} />
          </label>
          <label className="kp-field">Kind
            <select value={grid.kind} onChange={e => onGrid({ ...grid, kind: e.target.value as GridKind })}>
              {GRID_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label className="kp-field">Type the bars (G . D/F# . | Em . C . | x2)
            <textarea rows={4} value={fast} spellCheck={false} onChange={e => setFast(e.target.value)} />
          </label>
          <div className="kp-row">
            <button className="kp-key" onClick={() => {
              const r = parseGridText(fast, grid.time);
              setFastWarn(r.warnings);
              if (r.bars.length) { onGrid({ ...grid, bars: r.bars }); onCursor({ bar: 0, slot: 0 }); }
            }}>Apply bars</button>
          </div>
          {fastWarn.length > 0 && <div className="small error">{fastWarn.join(' · ')}</div>}
        </div>
      )}
    </div>
  );
}
