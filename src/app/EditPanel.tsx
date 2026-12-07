import { useState } from 'react';
import { chordSegs, diatonicChords, isChord, lineBeats, type Song } from '../engine';
import type { EditSel } from './SongSheet';

const LENGTHS = [0.5, 1, 2, 3, 4, 6, 8];
const fmt = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Bottom sheet for the editor: change a chord, set how long it lasts, or add a chord at a word. */
export function EditPanel({ sel, song, bpb, fallback, canUndo, onSetChord, onBeats, onRemove, onUndo, onDone, onAddGrid }: {
  sel: EditSel | null;
  song: Song;
  bpb: number;
  fallback: number;
  canUndo: boolean;
  onSetChord: (chord: string) => void;
  onBeats: (beats: number) => void;
  onRemove: () => void;
  onUndo: () => void;
  onDone: () => void;
  onAddGrid: () => void;
}) {
  const line = sel ? song.lines[sel.line] : undefined;
  const seg = line?.type === 'lyric' ? line.segments[sel!.seg] : undefined;
  const existing = !!sel && sel.offset === null && !!seg?.chord;
  const [val, setVal] = useState(existing ? seg!.chord! : '');
  const k = line?.type === 'lyric' && sel ? chordSegs(line).indexOf(sel.seg) : -1;
  const beats = line?.type === 'lyric' && k >= 0 ? lineBeats(line, fallback)[k] : null;
  const valid = isChord(val.trim());
  const picks = diatonicChords(song.key);

  const apply = (c: string) => { setVal(c); if (isChord(c.trim())) onSetChord(c.trim()); };

  return (
    <div className="edit-panel" role="region" aria-label="Edit chords">
      {!sel || !seg ? (
        <div className="row gap-s">
          <span className="muted small grow">Tap a chord to change it or its length. Tap a word to add a chord there.</span>
          <button className="btn sm" onClick={onAddGrid}>＋ Bar section</button>
          <button className="btn sm" disabled={!canUndo} onClick={onUndo}>↶ Undo</button>
          <button className="btn sm primary" onClick={onDone}>Done</button>
        </div>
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
            <button className="btn sm" onClick={onAddGrid}>＋ Bar section</button>
            <button className="btn sm" disabled={!canUndo} onClick={onUndo}>↶ Undo</button>
            <button className="btn sm primary" onClick={onDone}>Done</button>
          </div>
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
