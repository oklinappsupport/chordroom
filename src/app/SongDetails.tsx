import { useEffect, useRef, useState } from 'react';
import { ALL_KEYS_MAJOR, ALL_KEYS_MINOR, type Song } from '../engine';

const TIMES = ['4/4', '3/4', '6/8', '2/4', '12/8'];

/** Song details in the editor: title, key, tempo, time, capo, play order and the leader's note. Each field saves when you leave it. */
export function SongDetails({ isNote, song, songKey, open = true, onPatch, onKey }: {
  isNote?: boolean;
  /** Start unfolded (phones start folded, to leave room for the song). */
  open?: boolean;
  song: Song;
  songKey: string | undefined;
  onPatch: (p: Partial<Song>) => void;
  onKey: (k: string) => void;
}) {
  const [d, setD] = useState({ title: song.title, artist: song.artist ?? '', tempo: song.tempo ?? '', capo: song.capo ?? '', order: song.order ?? '', note: song.note ?? '' });
  const focusedField = useRef<keyof typeof d | null>(null);
  useEffect(() => {
    setD(prev => {
      const next = {
        title: song.title,
        artist: song.artist ?? '',
        tempo: song.tempo ?? '',
        capo: song.capo ?? '',
        order: song.order ?? '',
        note: song.note ?? '',
      };
      let changed = false;
      const merged = { ...prev };
      for (const k of Object.keys(merged) as (keyof typeof d)[]) {
        if (focusedField.current !== k && prev[k] !== next[k]) {
          merged[k] = next[k];
          changed = true;
        }
      }
      return changed ? merged : prev;
    });
  }, [song.title, song.artist, song.tempo, song.capo, song.order, song.note]);
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD(x => ({ ...x, [k]: e.target.value }));
  const focus = (k: keyof typeof d) => () => { focusedField.current = k; };
  const save = (k: keyof typeof d) => () => {
    if (focusedField.current === k) focusedField.current = null;
    const v = d[k].trim();
    if (k === 'title' && !v) { setD(x => ({ ...x, title: song.title })); return; }
    if ((song[k] ?? '') === v) return;
    onPatch({ [k]: v || undefined } as Partial<Song>);
  };
  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  };
  return (
    <details className="song-details" open={open}>
      <summary>{isNote ? 'Note details' : 'Song details'}</summary>
      <div className="sd-grid">
        <label>Title<input value={d.title} onChange={set('title')} onFocus={focus('title')} onBlur={save('title')} onKeyDown={blurOnEnter} /></label>
        <label>Artist<input value={d.artist} onChange={set('artist')} onFocus={focus('artist')} onBlur={save('artist')} onKeyDown={blurOnEnter} /></label>
        {!isNote && <label title="The key this chart is written in. Changing it only relabels the song; chords do not move.">Song key
          <select value={songKey ?? ''} onChange={e => onKey(e.target.value)}>
            {!songKey && <option value="">—</option>}
            {songKey && !ALL_KEYS_MAJOR.includes(songKey) && !ALL_KEYS_MINOR.includes(songKey) && <option value={songKey}>{songKey}</option>}
            <optgroup label="Major">{ALL_KEYS_MAJOR.map(k => <option key={k} value={k}>{k}</option>)}</optgroup>
            <optgroup label="Minor">{ALL_KEYS_MINOR.map(k => <option key={k} value={k}>{k}</option>)}</optgroup>
          </select>
        </label>}
        {!isNote && <><label>Tempo (BPM)<input inputMode="numeric" value={d.tempo} onChange={set('tempo')} onFocus={focus('tempo')} onBlur={save('tempo')} onKeyDown={blurOnEnter} placeholder="72" /></label>
        <label>Time
          <select value={song.time ?? '4/4'} onChange={e => onPatch({ time: e.target.value })}>
            {[...new Set([song.time ?? '4/4', ...TIMES])].map(t => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>Capo<input value={d.capo} onChange={set('capo')} onFocus={focus('capo')} onBlur={save('capo')} onKeyDown={blurOnEnter} placeholder="0" /></label>
        </>}
      </div>
      <div className="sd-extra">
        {!isNote && (
          <label className="sd-wide">Song order
            <input value={d.order} onChange={set('order')} onFocus={focus('order')} onBlur={save('order')} onKeyDown={blurOnEnter} aria-label="Song order" />
          </label>
        )}
        <label className="sd-wide">Leader’s note
          <textarea rows={2} value={d.note} onChange={set('note')} onFocus={focus('note')} onBlur={save('note')} placeholder="Shared with the whole band (key change, who leads, dynamics…)" />
        </label>
      </div>
    </details>
  );
}
