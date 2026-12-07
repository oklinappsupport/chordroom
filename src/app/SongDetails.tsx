import { useState } from 'react';
import type { Song } from '../engine';

const TIMES = ['4/4', '3/4', '6/8', '2/4', '12/8'];

/** Song details in the editor: title, key, tempo, time, capo, play order and the leader's note. Each field saves when you leave it. */
export function SongDetails({ isNote, song, keyChoices, songKey, open = true, onPatch, onKey }: {
  isNote?: boolean;
  /** Start unfolded (phones start folded, to leave room for the song). */
  open?: boolean;
  song: Song;
  keyChoices: string[];
  songKey: string | undefined;
  onPatch: (p: Partial<Song>) => void;
  onKey: (k: string) => void;
}) {
  const [d, setD] = useState({ title: song.title, artist: song.artist ?? '', tempo: song.tempo ?? '', capo: song.capo ?? '', order: song.order ?? '', note: song.note ?? '' });
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD(x => ({ ...x, [k]: e.target.value }));
  const save = (k: keyof typeof d) => () => {
    const v = d[k].trim();
    if (k === 'title' && !v) { setD(x => ({ ...x, title: song.title })); return; }
    if ((song[k] ?? '') === v) return;
    onPatch({ [k]: v || undefined } as Partial<Song>);
  };
  return (
    <details className="song-details" open={open}>
      <summary>{isNote ? 'Note details' : 'Song details'}</summary>
      <div className="sd-grid">
        <label>Title<input value={d.title} onChange={set('title')} onBlur={save('title')} /></label>
        <label>Artist<input value={d.artist} onChange={set('artist')} onBlur={save('artist')} /></label>
        {!isNote && <label title="The key this chart is written in. Changing it only relabels the song; chords do not move.">Song key
          <select value={songKey ?? ''} onChange={e => onKey(e.target.value)}>
            {!songKey && <option value="">—</option>}
            {[...new Set([...(songKey ? [songKey] : []), ...keyChoices])].map(k => <option key={k}>{k}</option>)}
          </select>
        </label>}
        {!isNote && <><label>Tempo (BPM)<input inputMode="numeric" value={d.tempo} onChange={set('tempo')} onBlur={save('tempo')} placeholder="72" /></label>
        <label>Time
          <select value={song.time ?? '4/4'} onChange={e => onPatch({ time: e.target.value })}>
            {[...new Set([song.time ?? '4/4', ...TIMES])].map(t => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>Capo<input value={d.capo} onChange={set('capo')} onBlur={save('capo')} placeholder="0" /></label>
        <label className="sd-wide">Song order
          <input value={d.order} onChange={set('order')} onBlur={save('order')} placeholder="Intro · V1 · C · V2 · C · Bridge · C · Outro" />
        </label></>}
        <label className="sd-wide">Leader’s note
          <textarea rows={2} value={d.note} onChange={set('note')} onBlur={save('note')} placeholder="Anything the band should know: key change, who leads, dynamics…" />
        </label>
      </div>
    </details>
  );
}
