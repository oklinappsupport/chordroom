import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  GRID_KINDS, TIME_SIGS, draftIsValid, formatChord, gridRows, insertBar, deleteBar, parseGridChord, parseGridText,
  patchBar, repeatPreviousBar, setSlot, setTime, suggestChords, tapAccidental, tapBackspace, tapNote, tapQuality, tapSlash,
  type GridKind, type GridSection, type TimeSig,
} from '../engine';
import { store } from './storage';

export interface GridCursor { bar: number; slot: number }

const NOTES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// Words and digits combine: maj + 7, sus + 4, add + 9, 1 + 3 = 13.
const WORDS = ['maj', 'sus', 'add', 'dim', 'aug', 'ø'];
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const RECENT_KEY = 'wr:chords';

type Tab = 'chord' | 'bar' | 'section';

/**
 * iReal-style chord keypad for a bar grid. It edits `grid` at `cursor`; the parent owns both
 * (and the undo history) so the chart and the keypad always agree.
 */
export function ChordKeypad({ grid, cursor, keyName, canUndo, onGrid, onCursor, onUndo, flushRef }: {
  grid: GridSection;
  cursor: GridCursor;
  keyName?: string;
  canUndo: boolean;
  onGrid: (g: GridSection) => void;
  onCursor: (c: GridCursor) => void;
  onUndo: () => void;
  /** Lets the parent read the grid with a chord that was typed but not yet entered (Save without pressing Next). */
  flushRef?: MutableRefObject<(() => GridSection) | null>;
}) {
  const [tab, setTab] = useState<Tab>('chord');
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
    const ch = t ? parseGridChord(t) : null;
    return t && !ch ? grid : setSlot(grid, cursor.bar, cursor.slot, ch ?? cur);
  };
  const suggestions = useMemo(() => suggestChords(keyName), [keyName]);
  const known = new Set(suggestions.map(s => s.chord));
  const recents = recent.filter(c => !known.has(c)).slice(0, 4);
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
    // Space and "|" also arrive here (mobile keyboards, pasted text) when no keydown told us first.
    const m = /^(.*?)([ |])$/.exec(v);
    if (m && draftIsValid(m[1])) { commit(m[1], m[2] === '|' ? 'bar' : 'next'); return; }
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

          <div className="kp-sug">
            <div className="kp-sug-row" aria-label={`Chords in ${keyName ?? 'C'}`}>
              {suggestions.filter(s => s.group === 'diatonic').map(s => (
                <button key={s.label} type="button" className="kp-sg" onMouseDown={e => e.preventDefault()} onClick={() => commit(s.chord, 'next')}>
                  {s.chord}<small>{s.label}</small>
                </button>
              ))}
            </div>
            <div className="kp-sug-row" aria-label="Common extras">
              {suggestions.filter(s => s.group === 'extra').map(s => (
                <button key={s.label} type="button" className="kp-sg extra" onMouseDown={e => e.preventDefault()} onClick={() => commit(s.chord, 'next')}>
                  {s.chord}<small>{s.label}</small>
                </button>
              ))}
            </div>
            {recents.length > 0 && (
              <div className="kp-sug-row" aria-label="Recent chords">
                <span className="kp-lbl">Recent</span>
                {recents.map(c => <button key={c} type="button" className="kp-sg recent" onMouseDown={e => e.preventDefault()} onClick={() => commit(c, 'next')}>{c}</button>)}
              </div>
            )}
          </div>

          <div className="kp-keys">
            {NOTES.map(n => key(n, () => setDraft(tapNote(draft, n)), 'nt'))}
            {key('♭', () => setDraft(tapAccidental(draft, 'b')), 'acc', 'Flat')}
            {key('♯', () => setDraft(tapAccidental(draft, '#')), 'acc', 'Sharp')}
            {key('/', () => setDraft(tapSlash(draft)), 'acc', 'Slash chord: next note is the bass')}
            {key('m', () => setDraft(tapQuality(draft, 'm')), 'q')}
            {WORDS.slice(0, 1).map(q => key(q, () => setDraft(tapQuality(draft, q)), 'q'))}
            {key('N.C.', () => setDraft('N.C.'), 'fn', 'No chord')}
            {WORDS.slice(1).map(q => key(q, () => setDraft(tapQuality(draft, q)), 'q'))}
            {DIGITS.slice(0, 6).map(q => key(q, () => setDraft(tapQuality(draft, q)), 'q'))}
            {DIGITS.slice(6).map(q => key(q, () => setDraft(tapQuality(draft, q)), 'q'))}
            {key('↶', onUndo, 'fn', 'Undo', !canUndo)}
            {key('%', percent, 'fn', 'Repeat the previous bar', cursor.bar < 1)}
            {key('⌫', backspace, 'fn', 'Backspace')}
            <button type="button" className="kp-key next" disabled={!valid} onMouseDown={e => e.preventDefault()} onClick={() => commit(draft, 'next')}>Next ›</button>
          </div>
          <div className="kp-hint muted small">Keyboard: type a chord · Space next beat · | next bar · Enter confirm · arrows move</div>
        </>
      )}

      {tab === 'bar' && bar && (
        <div className="kp-panel">
          <div className="kp-row">
            <button className="kp-key" onClick={() => onGrid(insertBar(grid, cursor.bar - 1))}>＋ Bar before</button>
            <button className="kp-key" onClick={() => { const g = insertBar(grid, cursor.bar); onGrid(g); onCursor({ bar: cursor.bar + 1, slot: 0 }); }}>＋ Bar after</button>
            <button className="kp-key danger" disabled={grid.bars.length <= 1} onClick={() => { onGrid(deleteBar(grid, cursor.bar)); onCursor({ bar: Math.min(cursor.bar, lastBar - 1), slot: 0 }); }}>Delete bar</button>
          </div>
          <div className="kp-row">
            <button className={'kp-key' + (bar.repeatStart ? ' on' : '')} aria-pressed={!!bar.repeatStart} onClick={() => patch({ repeatStart: !bar.repeatStart })}>𝄆 Repeat start</button>
            <button className={'kp-key' + (bar.repeatEnd ? ' on' : '')} aria-pressed={!!bar.repeatEnd}
              onClick={() => patch({ repeatEnd: !bar.repeatEnd ? 2 : bar.repeatEnd >= 4 ? undefined : bar.repeatEnd + 1 })}>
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
              {TIME_SIGS.map(t => <button key={t} className={'kp-key' + (grid.time === t ? ' on' : '')} aria-pressed={grid.time === t} onClick={() => { onGrid(setTime(grid, t as TimeSig)); onCursor({ bar: cursor.bar, slot: Math.min(cursor.slot, (t === '3/4' ? 3 : t === '6/8' ? 6 : 4) - 1) }); }}>{t}</button>)}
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
