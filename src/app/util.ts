import { parseChordPro, setlistToChordPro, songInKey, songToChordPro, type Song } from '../engine';
import type { RoomState, SetlistItem } from '../shared/room';

export function slug(s: string) {
  return s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'song';
}

const DEMO = import.meta.env.MODE === 'preview';

/** The hosted preview runs in a sandbox that blocks downloads and confirm(); fall back gracefully. */
export function ask(msg: string): boolean {
  return DEMO ? true : window.confirm(msg);
}

export let notify: (msg: string) => void = () => {};
export function setNotifier(fn: (msg: string) => void) { notify = fn; }

export function download(filename: string, text: string, type = 'text/plain') {
  if (DEMO) {
    navigator.clipboard?.writeText(text).then(
      () => notify(`Preview can't download files — ${filename} copied to clipboard instead`),
      () => notify(`Downloads are disabled in the preview (${filename})`),
    );
    return;
  }
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** The official version of a setlist item: original song transposed to the session key. */
export function officialSong(item: SetlistItem): Song {
  const song = parseChordPro(item.chordpro);
  return songInKey(song, item.officialKey ?? song.key);
}

export function downloadSong(item: SetlistItem) {
  download(`${slug(item.title)}.pro`, songToChordPro(officialSong(item)));
}

export function downloadSetlist(state: RoomState) {
  const songs = state.setlist.map(officialSong);
  const name = [slug(state.name), state.date].filter(Boolean).join('-');
  download(`${name || 'setlist'}.pro`, setlistToChordPro(songs));
}

export function downloadBackup(state: RoomState) {
  download(`${slug(state.name)}-backup.json`, JSON.stringify(state, null, 2), 'application/json');
}

export function uid() {
  return Math.random().toString(36).slice(2, 10);
}
