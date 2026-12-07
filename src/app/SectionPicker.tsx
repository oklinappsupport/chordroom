import { useEffect, useState } from 'react';
import type { SectionPlace } from '../engine';

export type SectionKind = 'words' | 'bars' | 'note';

/** Section types offered when adding a section. `bars`: opens the bar editor (chords by bar, no words). */
const KINDS: { label: string; kind: SectionKind }[] = [
  { label: 'Intro', kind: 'bars' },
  { label: 'Verse', kind: 'words' },
  { label: 'Pre-chorus', kind: 'words' },
  { label: 'Chorus', kind: 'words' },
  { label: 'Bridge', kind: 'words' },
  { label: 'Interlude', kind: 'bars' },
  { label: 'Instrumental', kind: 'bars' },
  { label: 'Tag', kind: 'words' },
  { label: 'Outro', kind: 'words' },
  { label: 'Note', kind: 'note' },
];
const HINT: Record<SectionKind, string> = { words: 'words + chords', bars: 'bars (chords only)', note: 'a note for the band' };

/** "Add a section" sheet: choose where it goes, then a common section, a note, or your own name. */
export function SectionPicker({ places, more = [], onPick, onClose }: {
  /** Where it can go; the first is the default. */
  places: SectionPlace[];
  /** Every other place (after each section), offered in a list. */
  more?: SectionPlace[];
  onPick: (label: string, kind: SectionKind, at: number) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState('');
  const [where, setWhere] = useState(0);
  const [other, setOther] = useState<number | null>(null); // a place picked from `more`
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  const name = custom.trim();
  const at = other !== null ? other : places[where]?.at ?? places[0]?.at ?? 0;
  const extra = more.filter(m => !places.some(p => p.at === m.at));
  return (
    <div className="modal-back sheet-back" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal sec-picker" role="dialog" aria-label="Add a section">
        <div className="modal-head">
          <h3>Add a section</h3>
          <button className="btn icon" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="sp-body">
          <div className="sp-where" role="radiogroup" aria-label="Where">
            <span className="muted small">Where:</span>
            {places.map((p, i) => (
              <button key={p.label} role="radio" aria-checked={other === null && where === i} className={'chip sp-place' + (other === null && where === i ? ' on' : '')}
                onClick={() => { setWhere(i); setOther(null); }}>{p.label}</button>
            ))}
            {extra.length > 0 && (
              <select className={'sp-other' + (other !== null ? ' on' : '')} aria-label="Somewhere else" value={other ?? ''}
                onChange={e => setOther(e.target.value === '' ? null : Number(e.target.value))}>
                <option value="">somewhere else…</option>
                {extra.map(m => <option key={m.at} value={m.at}>{m.label}</option>)}
              </select>
            )}
          </div>
          <div className="sp-grid">
            {KINDS.map(k => (
              <button key={k.label} className={'sp-kind' + (k.kind === 'note' ? ' sp-note' : '')} onClick={() => onPick(k.label, k.kind, at)}>
                <b>{k.kind === 'note' ? '📝 Note' : k.label}</b>
                <small>{HINT[k.kind]}</small>
              </button>
            ))}
          </div>
          <div className="sp-custom">
            <label htmlFor="sp-name">Other name</label>
            <div className="row gap-s">
              <input id="sp-name" value={custom} placeholder="e.g. Ending, Vamp, 副歌" onChange={e => setCustom(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && name) onPick(name, 'words', at); }} />
              <button className="btn" disabled={!name} onClick={() => onPick(name, 'words', at)}>Add with words</button>
              <button className="btn" disabled={!name} onClick={() => onPick(name, 'bars', at)}>Add as bars</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
