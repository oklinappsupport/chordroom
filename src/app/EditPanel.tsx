import { useEffect, useState } from 'react';
import { chordSegs, isChord, lineBeats, lineWords, shiftWords, type Song } from '../engine';
import { ChordKeys } from './ChordKeys';
import type { EditSel } from './SongSheet';

const LENGTHS = [0.5, 1, 2, 3, 4, 6, 8];
const fmt = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : n.toFixed(1));
const touch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/**
 * The editor's panel, docked at the bottom of the song only while something is selected, and kept small so the
 * song stays visible: a chord → move it ◀ ▶, the gap in front of it, its length, remove (the keypad opens when you
 * tap the chord's name; on a wide screen it is always open); an empty chord position → the keypad;
 * a line (⋮) → move / delete / add lines. Nothing selected → no panel (Undo, Done, Add section are in the top bar).
 */
export function EditPanel({ sel, song, bpb, fallback, compact, onSetChord, onSetAlt, onAddAlt, altTab = false, onAltTab, onAddAfter, onBeats, onRemove, onNudge, onGap, gapCount, canGapLess, canSpaceLine, canSpaceLineLess, onSpaceLine, onShift, onClose, onAddSection, onMoveLine, onDeleteLine, onInsert, onSelectMore, onCopyLines, playing, onPlayFrom, onMakeSection, canBreak, onBreak, canJoin, onJoin, canBreakAt, onBreakAt, canJoinAbove, onJoinAbove }: {
  sel: EditSel | null;
  song: Song;
  bpb: number;
  fallback: number;
  /** Phone-sized screen: compact labels so rows fit on one line. */
  compact: boolean;
  onSetChord: (chord: string, keepAdding?: boolean) => void;
  /** Set or clear the floating alternate chord above the selected chord. */
  onSetAlt: (alt: string | null, altTag?: string) => void;
  /** Add an empty-base floating alternate chord at the current add spot. */
  onAddAlt: (alt: string, altTag: string, keepAdding?: boolean) => void;
  /** Whether the chord keypad is editing the floating alternate chord. */
  altTab?: boolean;
  onAltTab?: (on: boolean) => void;
  /** Open "add a chord" immediately after the currently selected chord. */
  onAddAfter: () => void;
  onBeats: (beats: number) => void;
  onRemove: () => void;
  /** Move the selected chord one character left (-1) or right (+1). */
  onNudge: (dir: -1 | 1) => void;
  /** Add (+1) or take away (-1) room in front of the selected chord. */
  onGap: (dir: -1 | 1) => void;
  /** Number of removable extra spaces currently in front of the selected chord. */
  gapCount: number;
  /** Is there extra room in front of the selected chord to take away? */
  canGapLess: boolean;
  /** True when the selected line(s) have at least 2 chords on a lyric line to spread/tighten together. */
  canSpaceLine: boolean;
  /** True when at least one chord after the first has removable space in front of it. */
  canSpaceLineLess: boolean;
  /** Add (+1) or take away (-1) one space before every chord after the first on the selected line(s). */
  onSpaceLine: (dir: -1 | 1) => void;
  /** Push the selected line's words right (+1) or left (-1). */
  onShift: (dir: -1 | 1) => void;
  /** Close the chord / line tools. */
  onClose: () => void;
  onAddSection: () => void;
  onMoveLine: (dir: -1 | 1) => void;
  onDeleteLine: () => void;
  onInsert: (kind: 'lyric' | 'blank') => void;
  /** Turn "tap another line to select up to it" on or off. */
  onSelectMore: () => void;
  onCopyLines: () => void;
  /** Play-along from the selected line (or stop it). */
  playing: boolean;
  onPlayFrom: () => void;
  /** Put the selected lines under a heading of this kind. */
  onMakeSection: (kind: string) => void;
  /** Break the line before the selected chord: it and what follows go to a new line below. */
  canBreak: boolean;
  onBreak: () => void;
  /** Join the selected line with the one below it. */
  canJoin: boolean;
  onJoin: () => void;
  /** An empty chord spot is selected: break the line before that word, or (at the very start) join it to the line above. */
  canBreakAt: boolean;
  onBreakAt: () => void;
  canJoinAbove: boolean;
  onJoinAbove: () => void;
}) {
  const line = sel ? song.lines[sel.line] : undefined;
  const lyric = line?.type === 'lyric' ? line : null;
  const chordSel = sel?.kind === 'chord' && lyric ? sel : null;
  const addSel = sel?.kind === 'add' && lyric ? sel : null;
  const current = chordSel ? lyric!.segments[chordSel.seg]?.chord ?? '' : '';
  const curAlt = chordSel ? lyric!.segments[chordSel.seg]?.alt ?? '' : '';
  const curAltTag = chordSel ? lyric!.segments[chordSel.seg]?.altTag ?? '' : '';
  const [val, setVal] = useState(current);
  const [altVal, setAltVal] = useState(curAlt);
  const [altTag, setAltTag] = useState(curAltTag);
  const [naming, setNaming] = useState(false);
  useEffect(() => { setVal(current); }, [current]);
  useEffect(() => { setAltVal(curAlt); setAltTag(curAltTag); }, [curAlt, curAltTag]);
  const valid = isChord(val.trim());
  const altValid = isChord(altVal.trim());
  const k = chordSel ? chordSegs(lyric!).indexOf(chordSel.seg) : -1;
  const beats = chordSel && k >= 0 ? lineBeats(lyric!, fallback)[k] : null;
  const save = (keepAdding = false) => { if (valid) onSetChord(val.trim(), keepAdding); };
  const saveAlt = () => { if (altValid) onSetAlt(altVal.trim(), altTag); };
  const closeBtn = <button className="btn sm" onClick={onClose} aria-label="Close" title="Close">✕</button>;

  const chordInput = (placeholder: string, allowChain = false, shouldFocus = false) => (
    <input className="chord-in" value={val} placeholder={placeholder} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
      inputMode={touch() ? 'none' : 'text'} autoFocus={shouldFocus && !touch()} aria-label="Chord" aria-invalid={val.trim() !== '' && !valid}
      onChange={e => setVal(/^[a-g]/.test(e.target.value) ? e.target.value[0].toUpperCase() + e.target.value.slice(1) : e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(allowChain && e.shiftKey); } if (e.key === 'Escape') onClose(); }} />
  );

  if (addSel) {
    const words = lineWords(lyric!);
    const prevSeg = addSel.afterSeg !== undefined ? lyric!.segments[addSel.afterSeg] : null;
    const prevChord = prevSeg ? (prevSeg.chord || prevSeg.alt || null) : null;
    let where: string;
    if (prevChord) where = `after ${prevChord}`;
    else if (addSel.at < 0) where = 'in front of the words';
    else if (addSel.at >= words.length) where = 'after the last word';
    else {
      const w = Array.from(words.slice(addSel.at).trim().split(/\s+/)[0] ?? '');
      where = `on “${w.length > 6 ? w.slice(0, 4).join('') + '…' : w.join('')}”`;
    }
    const saveAddAlt = (keepAdding = false) => { if (altValid) onAddAlt(altVal.trim(), altTag, keepAdding); };
    return (
      <div className="edit-panel" role="region" aria-label="Add a chord">
        <div className="ep-row ep-row-head">
          {!compact && <b className="small ep-title">Add a chord {where}</b>}
          {compact && prevChord && <span className="ep-after-pill" title={`Adding after ${prevChord}`}>After {prevChord}</span>}
          {!altTab ? (
            <>
              {chordInput(compact ? (prevChord ? 'Chord' : `Chord ${where}`) : 'e.g. G, Am7, D/F#', true, true)}
              <button className="btn sm primary" disabled={!valid} onClick={() => save(false)}>Add</button>
              <button className="btn sm" disabled={!valid} onClick={() => save(true)} title="Add this chord and immediately add another one right after it (Shift+Enter)">{compact ? 'Next ›' : 'Add & next ›'}</button>
            </>
          ) : (
            <>
              <input className="chord-in" value={altVal} placeholder="e.g. F#m7 or (F#m7)" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                inputMode={touch() ? 'none' : 'text'} autoFocus={!touch()} aria-label="Floating alternate chord" aria-invalid={altVal.trim() !== '' && !altValid}
                onChange={e => setAltVal(/^[a-g]/.test(e.target.value) ? e.target.value[0].toUpperCase() + e.target.value.slice(1) : e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveAddAlt(e.shiftKey); } if (e.key === 'Escape') onClose(); }} />
              <button className="btn sm primary" disabled={!altValid} onClick={() => saveAddAlt(false)}>Add</button>
              <button className="btn sm" disabled={!altValid} onClick={() => saveAddAlt(true)} title="Add this floating chord and immediately add another right after it (Shift+Enter)">{compact ? 'Next ›' : 'Add & next ›'}</button>
            </>
          )}
          {closeBtn}
        </div>
        <div className="ep-row ep-alt-tabs" role="tablist" aria-label="Add primary or floating-only chord">
          <button role="tab" aria-selected={!altTab} className={'btn sm' + (!altTab ? ' primary' : '')} onClick={() => onAltTab?.(false)}>Chord</button>
          <button role="tab" aria-selected={altTab} className={'btn sm' + (altTab ? ' primary' : '')} onClick={() => onAltTab?.(true)}>Above (alt only)</button>
          {addSel.afterSeg === undefined && (addSel.at <= 0
            ? <button className="btn sm" disabled={!canJoinAbove} onClick={onJoinAbove} title="Put this line on the end of the line above">⤴ Join above</button>
            : <button className="btn sm" disabled={!canBreakAt} onClick={onBreakAt} title="Move this word and what follows to a new line below">↵ Next line</button>)}
        </div>
        {altTab && (
          <div className="ep-row ep-alt-tags" aria-label="Floating chord label">
            <span className="muted small">Label</span>
            {['', '1.', '2.', 'Tail 2'].map(t => (
              <button key={t || 'none'} className={'btn sm' + (altTag === t ? ' primary' : ' ghost')} onClick={() => setAltTag(t)}>{t || 'None'}</button>
            ))}
          </div>
        )}
        <ChordKeys draft={altTab ? altVal : val} onDraft={altTab ? setAltVal : setVal} paren />
      </div>
    );
  }

  if (chordSel) {
    return (
      <div className="edit-panel" role="region" aria-label="Edit chord">
        <div className="ep-row ep-row-head">
          <span className="ep-name on" title="The selected chord">{current || (curAlt ? `↑${curAlt}` : '—')}</span>
          <span className="ep-move" role="group" aria-label="Move the chord">
            <button className="btn sm ep-arrow" onClick={() => onNudge(-1)} aria-label="Move the chord one character left"
              title="Move the chord one character left (←). Moving the first chord left shifts the whole chord sequence together.">◀</button>
            <button className="btn sm ep-arrow" onClick={() => onNudge(1)} aria-label="Move the chord one character right"
              title="Move the chord one character right (→)">▶</button>
          </span>
          <button className="btn sm" onClick={onAddAfter} aria-label="Add a chord right after this chord" title="Add a chord right after this chord (+)">{compact ? '＋' : '＋ After'}</button>
          <button className="btn sm" disabled={!canBreak} onClick={onBreak} aria-label="Move this chord and what follows to the next line"
            title={canBreak ? 'Move this chord and everything after it to a new line below' : 'This is the start of the line: nothing to move down'}>{compact ? '↵' : '↵ Next line'}</button>
          <span className="spacer" />
          <button className="btn sm danger" onClick={onRemove} aria-label="Remove this chord" title="Remove this chord">🗑</button>
          {closeBtn}
        </div>
        <div className="ep-row ep-gap">
          <span className="muted small ep-lbl" title="Blank space in front of this chord. Moves the chord and everything after it without changing beats or breaking .pro files.">{compact ? 'Gap' : 'Gap before'}</span>
          <button className="btn sm" disabled={!canGapLess} onClick={() => onGap(-1)} aria-label="Less room in front of this chord" title="Remove one space in front of this chord (Shift + ←)">−</button>
          <span className="ep-gap-n" aria-live="polite" title={`${gapCount} extra space${gapCount === 1 ? '' : 's'} before this chord`}>{gapCount}</span>
          <button className="btn sm" onClick={() => onGap(1)} aria-label="More room in front of this chord" title="Add one blank space in front of this chord (Shift + →)">+</button>
          {canSpaceLine && (
            <>
              <span className="muted small ep-gap-sep" title="Adjust spacing between all chords on this line at once">Line</span>
              <button className="btn sm" disabled={!canSpaceLineLess} onClick={() => onSpaceLine(-1)} aria-label="Tighten chord spacing on this line" title="Remove one space before each chord after the first">−</button>
              <button className="btn sm" onClick={() => onSpaceLine(1)} aria-label="Spread out chords on this line" title="Add one space before each chord after the first">+</button>
            </>
          )}
          {!compact && <span className="muted small ep-hint">←/→ move · Shift+←/→ gap · + add</span>}
        </div>
        <div className="ep-row ep-alt-tabs" role="tablist" aria-label="Edit primary or floating chord">
          <button role="tab" aria-selected={!altTab} className={'btn sm' + (!altTab ? ' primary' : '')} onClick={() => onAltTab?.(false)}>Chord</button>
          <button role="tab" aria-selected={altTab} className={'btn sm' + (altTab ? ' primary' : '')} onClick={() => onAltTab?.(true)}>
            Above{curAlt ? `: ${curAlt}` : ' (alt)'}
          </button>
        </div>
        {!altTab ? (
          <>
            <div className="ep-row">
              {chordInput('e.g. G, Am7, D/F#', false, false)}
              <button className="btn sm primary" disabled={!valid || val.trim() === current} onClick={() => save(false)}>Change</button>
              {curAlt && current !== '' && <button className="btn sm" onClick={() => onSetChord('')} title="Leave base chord empty and keep only the floating alternate chord">Empty</button>}
            </div>
            <ChordKeys draft={val} onDraft={setVal} paren />
          </>
        ) : (
          <>
            <div className="ep-row ep-alt-tags" aria-label="Floating chord label">
              <span className="muted small">Label</span>
              {['', '1.', '2.', 'Tail 2'].map(t => (
                <button key={t || 'none'} className={'btn sm' + (altTag === t ? ' primary' : ' ghost')} onClick={() => {
                  setAltTag(t);
                  if (curAlt && altVal.trim() === curAlt) onSetAlt(curAlt, t);
                }}>{t || 'None'}</button>
              ))}
            </div>
            <div className="ep-row">
              <input className="chord-in" value={altVal} placeholder="e.g. F#m7 or (F#m7)" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                inputMode={touch() ? 'none' : 'text'} aria-label="Floating alternate chord" aria-invalid={altVal.trim() !== '' && !altValid}
                onChange={e => setAltVal(/^[a-g]/.test(e.target.value) ? e.target.value[0].toUpperCase() + e.target.value.slice(1) : e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveAlt(); } if (e.key === 'Escape') onClose(); }} />
              <button className="btn sm primary" disabled={!altValid} onClick={saveAlt}>Set</button>
              {curAlt && <button className="btn sm danger" onClick={() => onSetAlt(null)}>Clear</button>}
            </div>
            <ChordKeys draft={altVal} onDraft={setAltVal} paren />
          </>
        )}
        {beats !== null && (
          <div className="ep-row ep-beats">
            <span className="muted small">Lasts</span>
            <button className="btn sm" onClick={() => onBeats(Math.max(0.5, beats - 0.5))} aria-label="Shorter">−</button>
            <b className="ep-bn">{fmt(beats)} beat{beats === 1 ? '' : 's'}</b>
            <button className="btn sm" onClick={() => onBeats(beats + 0.5)} aria-label="Longer">+</button>
            {!compact && LENGTHS.map(n => <button key={n} className={'btn sm' + (beats === n ? ' primary' : '')} onClick={() => onBeats(n)}>{fmt(n)}</button>)}
            <button className={'btn sm' + (beats === bpb ? ' primary' : '')} onClick={() => onBeats(bpb)}>1 bar</button>
            <button className={'btn sm' + (beats === bpb * 2 ? ' primary' : '')} onClick={() => onBeats(bpb * 2)}>2 bars</button>
          </div>
        )}
      </div>
    );
  }

  if (sel?.kind === 'line' && line) {
    const lo = Math.min(sel.line, sel.to ?? sel.line), hi = Math.max(sel.line, sel.to ?? sel.line);
    const lyrics = song.lines.slice(lo, hi + 1).map((l, n) => (l.type === 'lyric' ? lo + n : -1)).filter(i => i >= 0);
    const canLeft = lyrics.some(i => shiftWords(song, i, 0, -1, fallback) !== song);
    const many = hi > lo;
    return (
      <div className="edit-panel" role="region" aria-label="Line options">
        <div className="ep-row ep-row-head">
          <b className="small">{many ? `${hi - lo + 1} lines` : `Line ${sel.line + 1}`}</b>
          <button className="btn sm" disabled={lo === 0} onClick={() => onMoveLine(-1)} title="Move up" aria-label="Move up">↑</button>
          <button className="btn sm" disabled={hi >= song.lines.length - 1} onClick={() => onMoveLine(1)} title="Move down" aria-label="Move down">↓</button>
          <span className="spacer" />
          <button className="btn sm danger" onClick={onDeleteLine} aria-label={many ? 'Delete these lines' : 'Delete line'} title={many ? 'Delete these lines' : 'Delete this line'}>🗑</button>
          {closeBtn}
        </div>
        {(lyrics.length > 0 || canSpaceLine) && (
          <div className="ep-row">
            {lyrics.length > 0 && <>
              <button className="btn sm" disabled={!canLeft} onClick={() => onShift(-1)} title="Move the words left (remove a space in front)" aria-label="Move left">⇤</button>
              <button className="btn sm" onClick={() => onShift(1)} title="Move the words right (add a space in front)" aria-label="Move right">⇥</button>
            </>}
            {canSpaceLine && (
              <span className="ep-move" role="group" aria-label="Space chords on this line">
                <button className="btn sm" disabled={!canSpaceLineLess} onClick={() => onSpaceLine(-1)} title="Tighten spacing between chords on the selected line(s)" aria-label="Tighten chord spacing">↔−</button>
                <button className="btn sm" onClick={() => onSpaceLine(1)} title="Add a space between every chord on the selected line(s)" aria-label="Space out chords">↔+</button>
              </span>
            )}
          </div>
        )}
        <div className="ep-row">
          <button className={'btn sm' + (sel.more ? ' primary' : '')} aria-pressed={!!sel.more} onClick={onSelectMore}>{sel.more ? 'Done selecting' : 'Select more'}</button>
          <button className="btn sm" onClick={onCopyLines} title="Duplicate the selected line(s) right below">⧉ Duplicate</button>
          {!many && <button className="btn sm" disabled={!canJoin} onClick={onJoin} title="Join this line with the one below it">⤴ Join next</button>}
          <button className={'btn sm' + (playing ? ' primary' : '')} onClick={onPlayFrom}>{playing ? '■ Stop' : '▶ Play from here'}</button>
          {sel.more && <span className="muted small" role="status">Tap the last line you want.</span>}
        </div>
        <div className="ep-row">
          <button className={'btn sm' + (naming ? ' primary' : '')} aria-expanded={naming} onClick={() => setNaming(n => !n)} title="Give the selected lines their own heading">¶ Make section</button>
          {naming && ['Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Intro', 'Outro'].map(k => (
            <button key={k} className="btn sm ghost" onClick={() => { setNaming(false); onMakeSection(k); }}>{k}</button>
          ))}
        </div>
        <div className="ep-row">
          <button className="btn sm" onClick={() => onInsert('lyric')}>＋ Line</button>
          <button className="btn sm" onClick={onAddSection} title="Add a section or a note next to this one">＋ Section</button>
        </div>
      </div>
    );
  }

  return null; // nothing selected: Undo, Done and Add section are in the bar at the top
}
