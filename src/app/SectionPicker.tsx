import { useEffect, useState } from 'react';

/** Section types offered when adding a section. `bars`: opens the bar editor (chords by bar, no words). */
const KINDS: { label: string; bars?: boolean; hint?: string }[] = [
  { label: 'Intro', bars: true },
  { label: 'Verse' },
  { label: 'Pre-chorus' },
  { label: 'Chorus' },
  { label: 'Bridge' },
  { label: 'Interlude', bars: true },
  { label: 'Instrumental', bars: true },
  { label: 'Tag' },
  { label: 'Outro' },
];

/** "Add a section" sheet: pick a common section (or type a name); bar sections open the bar editor. */
export function SectionPicker({ where, onPick, onClose }: {
  /** Where it will go, e.g. "after Verse 1" or "at the end". */
  where: string;
  onPick: (label: string, bars: boolean) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState('');
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  const name = custom.trim();
  return (
    <div className="modal-back sheet-back" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal sec-picker" role="dialog" aria-label="Add a section">
        <div className="modal-head">
          <h3>Add a section <span className="muted small">{where}</span></h3>
          <button className="btn icon" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="sp-body">
          <div className="sp-grid">
            {KINDS.map(k => (
              <button key={k.label} className="sp-kind" onClick={() => onPick(k.label, !!k.bars)}>
                <b>{k.label}</b>
                <small>{k.bars ? 'bars (chords only)' : 'words + chords'}</small>
              </button>
            ))}
          </div>
          <div className="sp-custom">
            <label htmlFor="sp-name">Other name</label>
            <div className="row gap-s wrap">
              <input id="sp-name" value={custom} placeholder="e.g. Ending, Vamp, 副歌" onChange={e => setCustom(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && name) onPick(name, false); }} />
              <button className="btn" disabled={!name} onClick={() => onPick(name, false)}>Add with words</button>
              <button className="btn" disabled={!name} onClick={() => onPick(name, true)}>Add as bars</button>
            </div>
          </div>
          <p className="muted small">Tip: drag a section by its ⠿ handle to move it; ⧉ Repeat copies it (e.g. the chorus again).</p>
        </div>
      </div>
    </div>
  );
}
