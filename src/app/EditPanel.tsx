import { useState } from 'react';
import { badChordsInText, chordSegs, diatonicChords, isChord, lineBeats, lineText, type Song } from '../engine';
import type { EditSel } from './SongSheet';

const LENGTHS = [0.5, 1, 2, 3, 4, 6, 8];
const fmt = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Bottom sheet for the editor: change a chord, set how long it lasts, or add a chord at a word. */
export function EditPanel({ sel, song, bpb, fallback, canUndo, autoText, onSetChord, onBeats, onRemove, onUndo, onDone, onAddSection, onTextMode, onMoveLine, onDeleteLine, onInsert, onLineText }: {
  sel: EditSel | null;
  song: Song;
  bpb: number;
  fallback: number;
  canUndo: boolean;
  /** Open the selected line's text for typing straight away (a line that was just added). */
  autoText?: boolean;
  onSetChord: (chord: string) => void;
  onBeats: (beats: number) => void;
  onRemove: () => void;
  onUndo: () => void;
  onDone: () => void;
  onAddSection: () => void;
  onTextMode: () => void;
  onMoveLine: (dir: -1 | 1) => void;
  onDeleteLine: () => void;
  onInsert: (kind: 'lyric' | 'blank') => void;
  onLineText: (text: string) => void;
}) {
  const line = sel ? song.lines[sel.line] : undefined;
  const seg = line?.type === 'lyric' ? line.segments[sel!.seg] : undefined;
  const existing = !!sel && sel.offset === null && !!seg?.chord;
  const [val, setVal] = useState(existing ? seg!.chord! : '');
  const k = line?.type === 'lyric' && sel ? chordSegs(line).indexOf(sel.seg) : -1;
  const beats = line?.type === 'lyric' && k >= 0 ? lineBeats(line, fallback)[k] : null;
  const valid = isChord(val.trim());
  const picks = diatonicChords(song.key);

  const curLine = sel ? song.lines[sel.line] : undefined;
  const canText = lineText(curLine) !== null;
  const [txt, setTxt] = useState<string | null>(autoText && canText ? lineText(curLine) : null);
  const bad = txt !== null ? badChordsInText(txt) : [];
  const lineRow = (
    <div className="row gap-s wrap picks line-tools">
      <span className="muted small">{sel ? `Line ${sel.line + 1}:` : 'Lines:'}</span>
      {sel && <button className="btn sm" disabled={sel.line === 0} onClick={() => onMoveLine(-1)} title="Move this line up">↑</button>}
      {sel && <button className="btn sm" disabled={sel.line >= song.lines.length - 1} onClick={() => onMoveLine(1)} title="Move this line down">↓</button>}
      {sel && canText && <button className="btn sm" onClick={() => setTxt(lineText(curLine) ?? '')} title="Retype this line's words, with [G] chords inline">✎ Line text</button>}
      {sel && <button className="btn sm danger" onClick={onDeleteLine}>Delete line</button>}
      <button className="btn sm" onClick={() => onInsert('lyric')}>＋ Lyric line</button>
      <button className="btn sm" onClick={() => onInsert('blank')}>＋ Blank</button>
    </div>
  );
  const textRow = txt !== null && (
    <div className="row gap-s wrap">
      <input className="chord-in wide" autoFocus value={txt} spellCheck={false} placeholder="Words, with chords like [G]Amazing [D]grace"
        onFocus={e => { if (autoText) e.currentTarget.select(); }}
        onChange={e => setTxt(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !bad.length) { onLineText(txt); setTxt(null); } if (e.key === 'Escape') setTxt(null); }} />
      <button className="btn sm primary" disabled={bad.length > 0} onClick={() => { onLineText(txt!); setTxt(null); }}>Apply</button>
      <button className="btn sm" onClick={() => setTxt(null)}>Cancel</button>
      {bad.length > 0 && <span className="small error">Not a chord: {bad.join(', ')}</span>}
    </div>
  );

  const apply = (c: string) => { setVal(c); if (isChord(c.trim())) onSetChord(c.trim()); };

  return (
    <div className="edit-panel" role="region" aria-label="Edit chords">
      {!sel || !seg ? (
        <>
        <div className="row gap-s wrap">
          <button className="btn sm" onClick={onAddSection}>＋ Add section</button>
          <button className="btn sm" onClick={onTextMode} title="Edit the whole song as text, chords above the words">✎ Edit as text</button>
          <span className="spacer" />
          <button className="btn sm" disabled={!canUndo} onClick={onUndo}>↶ Undo</button>
          <button className="btn sm primary" onClick={onDone}>Done</button>
        </div>
        <span className="muted small hint">Tap a chord to change it, drag it to move it (touch: press and hold). Tap a word to add a chord. Drag ⠿ to move a section. Tap ⋮ to select a line.</span>
        {lineRow}
        {textRow}
        </>
      ) : (
        <>
          <div className="row gap-s wrap">
            <b className="small">{existing ? 'Chord' : 'Add chord before “' + seg.text.slice(sel.offset ?? 0).trim().split(/\s+/)[0] + '”'}</b>
            <input
              className="chord-in" value={val} placeholder="e.g. G, Am7, D/F#" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              onChange={e => setVal(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && valid) onSetChord(val.trim()); }}
              aria-invalid={val.trim() !== '' && !valid}
            />
            <button className="btn sm primary" disabled={!valid} onClick={() => onSetChord(val.trim())}>{existing ? 'Change' : 'Add'}</button>
            {existing && <button className="btn sm danger" onClick={onRemove}>Remove</button>}
            <span className="spacer" />
            <button className="btn sm" onClick={onAddSection}>＋ Section</button>
            <button className="btn sm" onClick={onTextMode} title="Edit the whole song as text">✎ Song as text</button>
            <button className="btn sm" disabled={!canUndo} onClick={onUndo}>↶ Undo</button>
            <button className="btn sm primary" onClick={onDone}>Done</button>
          </div>
          {lineRow}
          {textRow}
          {picks.length > 0 && (
            <div className="row gap-s wrap picks">
              <span className="muted small">In {song.key}:</span>
              {picks.map(c => <button key={c} className="btn sm" onClick={() => apply(c)}>{c}</button>)}
            </div>
          )}
          {existing && beats !== null && (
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
        </>
      )}
    </div>
  );
}
