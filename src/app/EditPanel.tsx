import { useState } from 'react';
import { chordPosition, chordSegs, isChord, lineBeats, lineWords, shiftWords, type Song } from '../engine';
import { ChordKeys } from './ChordKeys';
import type { EditSel } from './SongSheet';

const LENGTHS = [0.5, 1, 2, 3, 4, 6, 8];
const fmt = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : n.toFixed(1));
const touch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/**
 * Bottom sheet for the editor. What it shows depends on what is selected:
 * nothing → add a section, undo, done; a chord or an empty chord position → the chord keypad;
 * a line (⋮) → move / delete / add lines.
 */
export function EditPanel({ sel, song, bpb, fallback, canUndo, onSetChord, onBeats, onRemove, onShift, onClose, onUndo, onDone, onAddSection, onMoveLine, onDeleteLine, onInsert }: {
  sel: EditSel | null;
  song: Song;
  bpb: number;
  fallback: number;
  canUndo: boolean;
  onSetChord: (chord: string) => void;
  onBeats: (beats: number) => void;
  onRemove: () => void;
  /** Push the words right (+1) or left (-1): under the selected chord, or at the start of the selected line. */
  onShift: (dir: -1 | 1) => void;
  /** Close the chord / line tools. */
  onClose: () => void;
  onUndo: () => void;
  onDone: () => void;
  onAddSection: () => void;
  onMoveLine: (dir: -1 | 1) => void;
  onDeleteLine: () => void;
  onInsert: (kind: 'lyric' | 'blank') => void;
}) {
  const line = sel ? song.lines[sel.line] : undefined;
  const lyric = line?.type === 'lyric' ? line : null;
  const chordSel = sel?.kind === 'chord' && lyric ? sel : null;
  const addSel = sel?.kind === 'add' && lyric ? sel : null;
  const [val, setVal] = useState(chordSel ? lyric!.segments[chordSel.seg]?.chord ?? '' : '');
  const valid = isChord(val.trim());
  const k = chordSel ? chordSegs(lyric!).indexOf(chordSel.seg) : -1;
  const beats = chordSel && k >= 0 ? lineBeats(lyric!, fallback)[k] : null;

  const base = (
    <div className="row gap-s wrap">
      <button className="btn sm" onClick={onAddSection}>＋ Add section</button>
      <span className="spacer" />
      <button className="btn sm" disabled={!canUndo} onClick={onUndo}>↶ Undo</button>
      <button className="btn sm primary" onClick={onDone}>Done</button>
    </div>
  );

  if (chordSel || addSel) {
    const words = lineWords(lyric!);
    let title = 'Chord';
    if (addSel) {
      if (addSel.at < 0) title = 'Add a chord in front of the words';
      else if (addSel.at >= words.length) title = 'Add a chord after the last word';
      else {
        const w = Array.from(words.slice(addSel.at).trim().split(/\s+/)[0] ?? '');
        title = `Add a chord on “${w.length > 6 ? w.slice(0, 4).join('') + '…' : w.join('')}”`;
      }
    }
    const pos = chordSel ? chordPosition(lyric!, chordSel.seg) : -1;
    const canLeft = pos >= 0 && shiftWords(song, chordSel!.line, pos, -1, fallback) !== song;
    const save = () => { if (valid) onSetChord(val.trim()); };
    return (
      <div className="edit-panel" role="region" aria-label="Edit chord">
        <div className="row gap-s wrap">
          <b className="small ep-title">{title}</b>
          <input className="chord-in" value={val} placeholder="e.g. G, Am7, D/F#" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
            inputMode={touch() ? 'none' : 'text'} autoFocus={!touch()} aria-label="Chord" aria-invalid={val.trim() !== '' && !valid}
            onChange={e => setVal(/^[a-g]/.test(e.target.value) ? e.target.value[0].toUpperCase() + e.target.value.slice(1) : e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') onClose(); }} />
          <button className="btn sm primary" disabled={!valid} onClick={save}>{chordSel ? 'Change' : 'Add'}</button>
          {chordSel && <button className="btn sm danger" onClick={onRemove}>Remove</button>}
          <span className="spacer" />
          <button className="btn sm" disabled={!canUndo} onClick={onUndo} title="Undo">↶</button>
          <button className="btn sm" onClick={onClose} aria-label="Close" title="Close">✕</button>
        </div>
        <ChordKeys draft={val} onDraft={setVal} />
        {chordSel && (
          <div className="row gap-s wrap picks">
            <span className="muted small">Words under this chord:</span>
            <button className="btn sm" disabled={!canLeft} onClick={() => onShift(-1)} title="Move the words left (remove a space)" aria-label="Move the words left">◀</button>
            <button className="btn sm" onClick={() => onShift(1)} title="Move the words right (add a space), to make room in front of them" aria-label="Move the words right">▶</button>
          </div>
        )}
        {chordSel && beats !== null && (
          <div className="row gap-s wrap picks">
            <span className="muted small">Lasts (beats):</span>
            {LENGTHS.map(n => <button key={n} className={'btn sm' + (beats === n ? ' primary' : '')} onClick={() => onBeats(n)}>{fmt(n)}</button>)}
            <button className={'btn sm' + (beats === bpb ? ' primary' : '')} onClick={() => onBeats(bpb)}>1 bar</button>
            <button className={'btn sm' + (beats === bpb * 2 ? ' primary' : '')} onClick={() => onBeats(bpb * 2)}>2 bars</button>
            <button className="btn sm" onClick={() => onBeats(Math.max(0.5, beats - 0.5))}>−</button>
            <b>{fmt(beats)}</b>
            <button className="btn sm" onClick={() => onBeats(beats + 0.5)}>+</button>
          </div>
        )}
      </div>
    );
  }

  if (sel?.kind === 'line' && line) {
    const canLeft = !!lyric && shiftWords(song, sel.line, 0, -1, fallback) !== song;
    return (
      <div className="edit-panel" role="region" aria-label="Line options">
        <div className="row gap-s wrap line-tools">
          <b className="small">Line {sel.line + 1}</b>
          <button className="btn sm" disabled={sel.line === 0} onClick={() => onMoveLine(-1)} title="Move this line up" aria-label="Move line up">↑</button>
          <button className="btn sm" disabled={sel.line >= song.lines.length - 1} onClick={() => onMoveLine(1)} title="Move this line down" aria-label="Move line down">↓</button>
          {lyric && <>
            <button className="btn sm" disabled={!canLeft} onClick={() => onShift(-1)} title="Move the whole line left (remove a space in front)" aria-label="Move the line left">◀</button>
            <button className="btn sm" onClick={() => onShift(1)} title="Move the whole line right (add a space in front)" aria-label="Move the line right">▶</button>
          </>}
          <button className="btn sm danger" onClick={onDeleteLine}>Delete line</button>
          <span className="spacer" />
          <button className="btn sm" onClick={onClose} aria-label="Close" title="Close">✕</button>
        </div>
        <div className="row gap-s wrap">
          <button className="btn sm" onClick={() => onInsert('lyric')}>＋ Line below</button>
          <button className="btn sm" onClick={() => onInsert('blank')}>＋ Blank below</button>
          <button className="btn sm" onClick={onAddSection} title="Add a section or a note next to this one">＋ Section…</button>
          <span className="spacer" />
          <button className="btn sm" disabled={!canUndo} onClick={onUndo}>↶ Undo</button>
        </div>
      </div>
    );
  }

  return (
    <div className="edit-panel" role="region" aria-label="Edit song">
      {base}
      <span className="muted small hint">
        {sel?.kind === 'text'
          ? 'Typing: Enter or tapping elsewhere saves, Esc cancels. Chords stay on their syllables.'
          : 'Tap the words to type them. Tap a chord to change it, or the space above the words to add one (+ in front / after). Drag chords and ⠿ sections to move them. ⋮ = line options.'}
      </span>
    </div>
  );
}
