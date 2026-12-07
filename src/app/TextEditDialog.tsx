import { useEffect, useMemo, useRef, useState } from 'react';
import { chordsOverLyricsToSong, displayWidth, songToChordPro, songToChordsOverLyrics, type Song } from '../engine';
import { SongSheet } from './SongSheet';
import { ask } from './util';

/**
 * The whole song as text: chords on their own line above the words (or [inline]). Nothing changes until Apply;
 * Cancel leaves the song as it was. The preview shows how the text will be read.
 */
export function TextEditDialog({ song, onApply, onClose }: {
  song: Song;
  onApply: (next: Song) => void;
  onClose: () => void;
}) {
  const [inline, setInline] = useState(false);
  const initial = useMemo(() => songToChordsOverLyrics(song), [song]);
  const hasWide = useMemo(() => displayWidth(initial) !== Array.from(initial).length, [initial]);
  const [text, setText] = useState(initial);
  const parsed = useMemo(() => chordsOverLyricsToSong(text, song), [text, song]);
  const dirty = text !== initial;
  const changed = useMemo(() => songToChordPro(parsed.song) !== songToChordPro(song), [parsed, song]);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const [narrow] = useState(() => window.matchMedia('(max-width: 640px)').matches); // phones: help folded away

  const cancel = () => { if (!dirty || ask('Discard your changes to the text?')) onClose(); };
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  useEffect(() => { taRef.current?.focus(); taRef.current?.setSelectionRange(0, 0); }, []);

  /** Switch how chords are written; the song itself does not change. */
  function setMode(v: boolean) {
    if (v === inline) return;
    setInline(v);
    setText(songToChordsOverLyrics(parsed.song, { inline: v }));
  }

  return (
    <div className="modal-back" onMouseDown={e => e.target === e.currentTarget && cancel()}>
      <div className="modal te-modal" role="dialog" aria-label="Edit the song as text">
        <div className="modal-head">
          <h3>Edit as text</h3>
          <div className="seg-toggle" role="group" aria-label="How chords are written">
            <button className={!inline ? 'on' : ''} onClick={() => setMode(false)} title="Chords on their own line above the words; add spaces in front of a chord to move it">Chords above</button>
            <button className={inline ? 'on' : ''} onClick={() => setMode(true)} title="Chords in square brackets inside the words, e.g. [G]Amazing [D]grace">[Inline]</button>
          </div>
          <button className="btn icon" aria-label="Close" onClick={cancel}>✕</button>
        </div>
        <div className="te-grid">
          <div className="te-input">
            <details className="small muted te-help" open={!narrow}>
              <summary>How this works</summary>
              {inline
                ? <>Chords go in brackets right before the syllable: <code>[G]Amazing [D]grace</code>. </>
                : <>A chord sits above the letter it is played on: add or remove spaces in front of it to move it. </>}
              <code>[Chorus]</code> starts a section. A line starting with <code>\</code> is always words.
              Bar sections stay as <code>{'{start_of_grid}'}</code> blocks. Title, key and tempo are in Song details.
              {hasWide && !inline && <> Chinese characters count as two spaces; if chords look slightly off in the box, trust the preview or switch to [Inline].</>}
            </details>
            <textarea ref={taRef} value={text} onChange={e => setText(e.target.value)} spellCheck={false} wrap="off"
              autoCapitalize="off" autoCorrect="off" aria-label="Song text" />
          </div>
          <div className="te-preview">
            {parsed.warnings.length > 0 && (
              <ul className="warnings">{parsed.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            )}
            <div className="preview-sheet"><SongSheet song={parsed.song} compactHeader /></div>
          </div>
        </div>
        <div className="modal-foot">
          <span className="small muted grow">{!changed ? 'No changes yet' : parsed.warnings.length ? 'Check the notes above the preview before applying' : 'The preview shows the result'}</span>
          <button className="btn ghost" onClick={cancel}>Cancel</button>
          <button className="btn primary" disabled={!changed} onClick={() => onApply(parsed.song)}>Apply</button>
        </div>
      </div>
    </div>
  );
}
