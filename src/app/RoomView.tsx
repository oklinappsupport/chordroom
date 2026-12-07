import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_KEYS_MAJOR, ALL_KEYS_MINOR, beatsPerBar, buildTimeline, gridToChordPro, deleteLine, insertChordAt, insertLine, isMinorKey, moveLine, setLineText, asTimeSig, newGrid, parseChordPro, parseTempo,
  removeChordAt, setBeatsAt, setChordAt, songToChordPro, transposeKey, transposeSong, type GridSection, type Song,
} from '../engine';
import { EditPanel } from './EditPanel';
import { Player } from './player';
import { canEdit, checkPasscode, suggestPasscode, type SetlistItem } from '../shared/room';
import { DemoConnection, type RoomConnection, type Snapshot } from './connection';
import { ImportDialog } from './ImportDialog';
import { GridEditor } from './GridEditor';
import { SongDetails } from './SongDetails';
import { PrintDialog } from './PrintDialog';
import { SongSheet, type EditSel } from './SongSheet';
import { store } from './storage';
import { useTheme } from './theme';
import { ask, downloadSetlist, downloadSong, officialSong, setNotifier } from './util';

/** flow: the whole setlist runs on in two columns; one/two/four: that many songs per page. */
type Layout = 'flow' | 'one' | 'two' | 'four';
interface Prefs { font: number; layout: Layout; hideList: boolean; fit: boolean; transpose: Record<string, number> }

function usePrefs(roomId: string) {
  const [prefs, setPrefs] = useState<Prefs>(() => ({
    font: 20, layout: 'flow', hideList: false, fit: false, ...store.get<Partial<Prefs>>('wr:prefs'),
    transpose: store.get<Record<string, number>>(`wr:tr:${roomId}`) ?? {},
  }));
  useEffect(() => {
    store.set('wr:prefs', { font: prefs.font, layout: prefs.layout, hideList: prefs.hideList, fit: prefs.fit });
    store.set(`wr:tr:${roomId}`, prefs.transpose);
  }, [prefs, roomId]);
  return [prefs, setPrefs] as const;
}

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let lock: any = null;
    const req = () => (navigator as any).wakeLock?.request('screen').then((l: any) => (lock = l)).catch(() => {});
    req();
    const vis = () => document.visibilityState === 'visible' && req();
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); lock?.release?.(); };
  }, [on]);
}

const sameItem = (a: SetlistItem, b: SetlistItem) =>
  a.id === b.id && a.chordpro === b.chordpro && a.source === b.source && a.title === b.title
  && a.originalKey === b.originalKey && a.officialKey === b.officialKey && a.note === b.note;

/** Parse + transpose a song once per (content, key); parsing again on every broadcast is wasted work. */
function cachedSong(cache: Map<string, Song>, it: SetlistItem, semis: number): Song {
  const k = `${it.id}|${it.officialKey ?? ''}|${semis}|${it.chordpro.length}|${it.chordpro}`;
  let song = cache.get(k);
  if (!song) {
    if (cache.size > 80) cache.clear();
    song = transposeSong(officialSong(it), semis);
    cache.set(k, song);
  }
  return song;
}

export function RoomView({ roomId, conn, leaderKey, passcode, demo, onLeave, onRename, onPasscode }: {
  roomId: string; conn: RoomConnection; leaderKey: string | null; passcode?: string | null; demo: boolean; onLeave: () => void; onRename?: () => void; onPasscode?: (p: string) => void;
}) {
  const [snap, setSnap] = useState<Snapshot>({ status: 'connecting', state: null, me: null, members: [] });
  useEffect(() => conn.subscribe(setSnap), [conn]);
  const [prefs, setPrefs] = usePrefs(roomId);
  const [theme, toggleTheme] = useTheme();
  const [viewId, setViewId] = useState<string | null>(null);
  // Every device has its own view of the shared setlist. The leader can choose to lead (everyone who follows is moved too).
  const [follow, setFollow] = useState(false);
  const [lead, setLead] = useState(false); // this device is the one leading
  const [dialog, setDialog] = useState<null | { editing?: SetlistItem }>(null);
  const [drawer, setDrawer] = useState(false);
  const [tbOpen, setTbOpen] = useState(false); // phones: the full toolbar is folded away until asked for
  const [printOpen, setPrintOpen] = useState(false);
  const [panel, setPanel] = useState<null | 'share' | 'people' | 'download' | 'edit'>(null);
  const [passIn, setPassIn] = useState('');
  const [passErr, setPassErr] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null); // insert-before position 0..n while dragging
  const listRef = useRef<HTMLOListElement>(null);
  const [toast, setToast] = useState<string | null>(null);
  useWakeLock(snap.status === 'live');
  useEffect(() => setNotifier(m => { setToast(m); setTimeout(() => setToast(null), 3500); }), []);

  const state = snap.state;
  const isEditor = canEdit(snap.me?.role);
  const setlist = state?.setlist ?? [];
  const viewOk = !!viewId && setlist.some(x => x.id === viewId);
  const leaderName = state?.leadBy && snap.members.some(m => m.name.replace(/ \(\d+\)$/, '') === state.leadBy) ? state.leadBy : undefined; // only while that person is still in the session
  const shownId = !lead && follow ? state?.currentId ?? null : viewOk ? viewId : state?.currentId ?? null;
  const idx = setlist.findIndex(s => s.id === shownId);
  // When an editor starts leading, everyone else is asked to follow (they can stop any time). If another editor takes over, this device stops leading.
  useEffect(() => {
    if (!leaderName) return;
    if (!lead) setFollow(true);
    else if (snap.me && leaderName !== snap.me.name.replace(/ \(\d+\)$/, '')) setLead(false);
  }, [leaderName]);
  // Every broadcast delivers brand-new objects. Keep the same object while the song's content is unchanged,
  // so a leader reordering or adding songs does not rebuild this song's timeline and stop the metronome.
  const stable = useRef<SetlistItem | null>(null);
  const rawItem = idx >= 0 ? setlist[idx] : null;
  const item = rawItem && stable.current && sameItem(stable.current, rawItem) ? stable.current : rawItem;
  stable.current = item;

  useEffect(() => { if (snap.denied) { setPanel('edit'); setPassIn(''); setPassErr(snap.denied + ' Try again.'); setToast(snap.denied + ' — you are viewing only'); const t = setTimeout(() => setToast(null), 4500); return () => clearTimeout(t); } }, [snap.denied]);
  useEffect(() => { if (snap.error) { setToast(snap.error); const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); } }, [snap.error]);

  const semis = item ? prefs.transpose[item.id] ?? 0 : 0;
  const official = useMemo(() => (item ? officialSong(item) : null), [item]);
  const shown = useMemo(() => (official ? transposeSong(official, semis) : null), [official, semis]);
  const songCache = useRef(new Map<string, Song>());
  const flow = !['one', 'two', 'four'].includes(prefs.layout);
  const count = prefs.layout === 'two' ? 2 : prefs.layout === 'four' ? 4 : 1;
  // Paged layouts show fixed "pages" of `count` songs (1–2, 3–4, …) that contain the current song, each in your own key.
  // Flow shows the whole setlist running on in columns. Changing the setting takes effect immediately, wherever you are.
  const start = flow || idx < 0 ? 0 : Math.floor(idx / count) * count;
  const columns = useMemo(
    () => (idx < 0 || !shown ? [] : (flow ? setlist : setlist.slice(start, start + count)).map(it => ({
      it,
      current: it.id === shownId,
      song: it.id === shownId ? shown : cachedSong(songCache.current, it, prefs.transpose[it.id] ?? 0),
    }))),
    [setlist, idx, start, count, flow, shown, shownId, prefs.transpose],
  );

  /** Insert-before position (0..n) for a pointer at clientY, based on the rows' midpoints. */
  function positionAt(clientY: number): number {
    const rows = Array.from(listRef.current?.children ?? []) as HTMLElement[];
    for (let p = 0; p < rows.length; p++) {
      const r = rows[p].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return p;
    }
    return rows.length;
  }

  // Pointer-based drag (works with mouse, pen and touch, unlike HTML5 drag events on iPad).
  function startDrag(e: React.PointerEvent, id: string) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragId(id);
    setDropAt(positionAt(e.clientY));
  }
  function moveDrag(e: React.PointerEvent) {
    if (dragId) setDropAt(positionAt(e.clientY));
  }
  function endDrag(e: React.PointerEvent, commit: boolean) {
    if (!dragId) return;
    const from = setlist.findIndex(x => x.id === dragId);
    const p = commit ? positionAt(e.clientY) : from;
    const to = p > from ? p - 1 : p; // index after the dragged row is removed
    if (commit && from >= 0 && to !== from) conn.send({ t: 'move', id: dragId, to });
    setDragId(null);
    setDropAt(null);
  }

  // ---- Simple playback: metronome + chords by bar, with the sheet scrolling along ----
  const playerRef = useRef<Player | null>(null);
  const [bpm, setBpm] = useState(72);
  const [meter, setMeter] = useState('4/4');
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<{ line: number; seg: number; bar?: number; slot?: number } | null>(null);
  // Chords always play; only the count-in bar clicks. How long each chord lasts comes from the editor (bar grids and chord lengths).
  const live = useRef({ click: false, chords: true });
  const bpb = beatsPerBar(meter);
  const chordBeats = bpb; // chords nobody has given a length yet last one bar
  const timeline = useMemo(() => (shown ? buildTimeline(shown, bpb, chordBeats) : { events: [], totalBeats: 0 }), [shown, bpb, chordBeats]);
  const clampBpm = (n: number) => Math.max(40, Math.min(220, Math.round(n) || 72));

  function stopPlay() {
    playerRef.current?.stop();
    setPlaying(false);
    setNow(null);
  }
  async function togglePlay() {
    if (playing) { stopPlay(); return; }
    if (!timeline.events.length) return;
    const tempo = clampBpm(bpm);
    playerRef.current ??= new Player();
    setPlaying(true);
    try {
      await playerRef.current.start({
        timeline, bpm: tempo, beatsPerBar: bpb, live: live.current,
        onEvent: i => { const e = timeline.events[i]; setNow({ line: e.line, seg: e.seg, bar: e.bar, slot: e.slot }); },
        onEnd: () => { setPlaying(false); setNow(null); },
      });
    } catch { stopPlay(); setToast('Could not start sound on this device'); }
  }
  // ---- Editor mode (leader): edit the song in its original key; every change is saved straight away ----
  const [editing, setEditing] = useState(false);
  const [sel, setSel] = useState<EditSel | null>(null);
  // bar section being edited on stage: `line` is its index in song.lines (insert position when isNew)
  const [gridEdit, setGridEdit] = useState<null | { line: number; isNew: boolean; orig?: string }>(null);
  const history = useRef<string[]>([]);
  const [undoable, setUndoable] = useState(false);
  const editSong = useMemo(() => (item ? parseChordPro(item.chordpro) : null), [item]);

  function commit(next: Song, extra: Partial<SetlistItem> = {}) {
    if (!item || !editSong || next === editSong) return;
    history.current.push(item.chordpro);
    if (history.current.length > 30) history.current.shift();
    setUndoable(true);
    // `source` (the original paste) no longer matches once the chords are edited here
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: songToChordPro(next), source: '', ...extra } });
  }
  /** Editors: keep the tempo and time signature with the song, so they are saved in the file and everyone starts from them. */
  function saveTempoTime(b: number, m: string) {
    if (!isEditor || !item) return;
    const song = parseChordPro(item.chordpro);
    if (song.tempo === String(b) && (song.time ?? '4/4') === m) return;
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: songToChordPro({ ...song, tempo: String(b), time: m }) } });
  }
  /** Declare the key the chart is written in. Chords stay exactly as they are; only the label changes. */
  function setSongKey(k: string) {
    if (!item || !k) return;
    const song = parseChordPro(item.chordpro);
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: songToChordPro({ ...song, key: k }), originalKey: k, officialKey: k } });
    setTranspose(0);
  }
  /** Leader: make the current personal transposition the song's real key for everyone. */
  function applyForEveryone() {
    if (!item || !shown?.key) return;
    history.current = []; setUndoable(false);
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: songToChordPro(shown), originalKey: shown.key, officialKey: shown.key } });
    setTranspose(0);
  }
  function openGridN(n: number) {
    if (!editSong) return;
    let k = -1;
    const idx = editSong.lines.findIndex(l => l.type === 'grid' && ++k === n);
    const l = editSong.lines[idx];
    if (l?.type === 'grid') setGridEdit({ line: idx, isNew: false, orig: gridToChordPro(l.grid).join('\n') });
  }
  /** Where the section being edited is now: the stored line if it is unchanged, else the same text elsewhere (another leader may have edited the song). */
  function gridLineNow(lines: Song['lines']): number {
    if (!gridEdit || gridEdit.isNew) return -1;
    const same = (i: number) => { const l = lines[i]; return l?.type === 'grid' && gridToChordPro(l.grid).join('\n') === gridEdit.orig; };
    if (same(gridEdit.line)) return gridEdit.line;
    return lines.findIndex((_, i) => same(i));
  }
  function saveGrid(g: GridSection) {
    if (!editSong || !gridEdit) return;
    const lines = editSong.lines.slice();
    const at = gridLineNow(lines);
    if (!gridEdit.isNew && at >= 0) lines[at] = { type: 'grid', grid: g };
    else lines.splice(Math.min(gridEdit.line, lines.length), 0, { type: 'grid', grid: g });
    commit({ ...editSong, lines });
    setGridEdit(null);
    setSel(null); // line numbers after the insert point have shifted
  }
  function deleteGrid() {
    if (!editSong || !gridEdit || gridEdit.isNew) return;
    const lines = editSong.lines.slice();
    const at = gridLineNow(lines);
    if (at < 0) { setGridEdit(null); return; } // the song changed underneath: never delete a lyric line
    lines.splice(at, 1);
    commit({ ...editSong, lines });
    setGridEdit(null);
    setSel(null);
  }
  function undoEdit() {
    const prev = history.current.pop();
    setUndoable(history.current.length > 0);
    if (prev !== undefined && item) conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: prev, source: '' } });
  }
  function editSetChord(chord: string) {
    if (!editSong || !sel) return;
    if (sel.offset === null) commit(setChordAt(editSong, sel.line, sel.seg, chord));
    else {
      commit(insertChordAt(editSong, sel.line, sel.seg, sel.offset, chord, chordBeats));
      setSel({ line: sel.line, seg: sel.offset > 0 ? sel.seg + 1 : sel.seg, offset: null }); // select the new chord
    }
  }
  const startEditAfterAdd = useRef<string | null>(null);
  useEffect(() => {
    const id = startEditAfterAdd.current;
    if (!id || !editSong || !item || item.id !== id) return; // wait until the new song has arrived and is shown
    startEditAfterAdd.current = null;
    startEditing();
  });
  function startEditing() { stopPlay(); setSel(null); history.current = []; setUndoable(false); setEditing(true); }
  function stopEditing() { setEditing(false); setSel(null); setGridEdit(null); }

  // A different song: stop, and load that song's tempo and time signature.
  useEffect(() => {
    stopPlay();
    setSel(null);
    setGridEdit(null); // its line index belongs to the previous song
    history.current = [];
    setUndoable(false);
    setBpm(parseTempo(shown?.tempo));
    setMeter(shown?.time && /^\d+\s*\/\s*\d+$/.test(shown.time) ? shown.time.replace(/\s+/g, '') : '4/4');
  }, [item?.id]);
  // Changing tempo, meter, chord length or the key while playing would shift the timing: stop instead.
  useEffect(() => { if (playing) stopPlay(); }, [bpm, timeline]);
  useEffect(() => () => playerRef.current?.stop(), []);
  // Keep the chord being played in view.
  useEffect(() => {
    if (now) document.querySelector('.col.cur .ch.now, .col.cur .gc-slot.now')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [now?.line, now?.bar]);

  /** Show a song on this device only. A leading leader also moves everyone who is following. */
  function show(id: string) {
    setViewId(id);
    if (lead) conn.send({ t: 'setCurrent', id });
    else setFollow(false);
  }
  function go(delta: number) {
    // Flow: one song at a time. Paged layouts: Prev/Next turn the page (first song of the previous / next page).
    const next = idx < 0 ? undefined : flow ? setlist[idx + delta] : setlist[start + delta * count];
    if (!next) return;
    show(next.id);
  }
  const [liveView, setLiveView] = useState(false);
  const [fitFs, setFitFs] = useState<number | null>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const fitOn = prefs.fit && !editing;
  // One page, no scrolling: the biggest text size at which the whole page fits the screen.
  useLayoutEffect(() => {
    const room = roomRef.current;
    const stage = room?.querySelector<HTMLElement>('.stage');
    if (!fitOn || !room || !stage) { setFitFs(null); return; }
    const run = () => {
      let lo = 10, hi = 48;
      const fits = (px: number) => { room.style.setProperty('--fs', px + 'px'); return stage.scrollHeight <= stage.clientHeight + 1 && stage.scrollWidth <= stage.clientWidth + 1; };
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; }
      room.style.setProperty('--fs', lo + 'px');
      setFitFs(lo);
    };
    run();
    const ro = new ResizeObserver(run);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [fitOn, shownId, shown, prefs.layout, liveView, prefs.hideList, snap.state ? snap.state.setlist.length : 0]);

  // Flow: which column(s) each song sits in, so it is easy to see where a song fits. Measured from the real layout.
  const flowRef = useRef<HTMLDivElement>(null);
  const [flowCols, setFlowCols] = useState<string[]>([]);
  useLayoutEffect(() => {
    const el = flowRef.current;
    if (!flow || !el) { setFlowCols(prev => (prev.length ? [] : prev)); return; }
    const run = () => {
      const cs = getComputedStyle(el);
      const n = Math.max(1, parseInt(cs.columnCount, 10) || 1);
      const gap = parseFloat(cs.columnGap) || 0;
      const step = (el.clientWidth + gap) / n;
      const box = el.getBoundingClientRect();
      const out: string[] = [];
      el.querySelectorAll<HTMLElement>(':scope > .col').forEach((c, i) => {
        const idxs = Array.from(c.getClientRects()).filter(r => r.height > 1).map(r => Math.min(n - 1, Math.max(0, Math.floor((r.left - box.left + 2) / step))));
        if (!idxs.length) { out[i] = ''; return; }
        const a = Math.min(...idxs) + 1, b = Math.max(...idxs) + 1;
        out[i] = n === 1 ? '' : a === b ? `column ${a}` : `columns ${a}–${b}`;
      });
      setFlowCols(prev => (prev.length === out.length && prev.every((v, i) => v === out[i]) ? prev : out));
    };
    run();
    const ro = new ResizeObserver(run);
    ro.observe(el);
    return () => ro.disconnect();
  }, [flow, columns, fitFs, prefs.font, editing]);

  function pick(id: string) {
    show(id);
    setDrawer(false);
  }
  function setTranspose(n: number) {
    if (!item) return;
    const v = ((n % 12) + 18) % 12 - 6; // keep in −5…+6
    setPrefs(p => ({ ...p, transpose: { ...p.transpose, [item.id]: v } }));
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Arrow keys belong to an open dialog / bar editor (its beat buttons can hold focus), not to song paging.
      if (dialog || gridEdit || printOpen || (e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'Escape' && liveView) setLiveView(false);
      if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const base = `${location.origin}${location.pathname}`;
  const musicianLink = `${base}#/r/${roomId}`;
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => setToast('Link copied'), () => setToast(t));

  if (snap.status === 'closed') {
    return (
      <div className="center-card">
        <h2>Session ended</h2>
        <p className="muted">{snap.closedReason}</p>
        <button className="btn primary" onClick={onLeave}>Back to start</button>
      </div>
    );
  }
  if (!state) return <div className="center-card"><p className="muted">Connecting to the session…</p></div>;

  const keyChoices = isMinorKey(item?.originalKey) ? ALL_KEYS_MINOR : ALL_KEYS_MAJOR;
  const officialKey = item?.officialKey ?? item?.originalKey;
  const leaderSong = setlist.find(s => s.id === state.currentId);
  const isNote = item?.kind === 'note';

  return (
    <div className={'room' + (liveView ? ' liveview' : '') + (editing ? ' editing' : '') + (fitOn ? ' fit' : '')} ref={roomRef} style={{ ['--fs' as any]: `${fitOn && fitFs ? fitFs : prefs.font}px` }}>
      {liveView && (
        <div className="live-bar">
          <select aria-label="Song" value={shownId ?? ''} onChange={e => pick(e.target.value)}>
            {setlist.map((x, n) => <option key={x.id} value={x.id}>{n + 1}. {x.title}</option>)}
          </select>
          {item && (
            <span className="ctl">
              <button className="btn sm" onClick={() => setTranspose(semis - 1)}>−</button>
              <b className="mykey">{officialKey ? transposeKey(officialKey, semis) : semis}</b>
              <button className="btn sm" onClick={() => setTranspose(semis + 1)}>+</button>
            </span>
          )}
          <button className={'btn sm' + (prefs.fit ? ' primary' : '')} onClick={() => setPrefs(p => ({ ...p, fit: !p.fit }))} title="Fit the whole song on one screen">⤢ One page</button>
          {!prefs.fit && <span className="ctl">
            <button className="btn sm" onClick={() => setPrefs(p => ({ ...p, font: Math.max(12, p.font - 2) }))}>A−</button>
            <button className="btn sm" onClick={() => setPrefs(p => ({ ...p, font: Math.min(44, p.font + 2) }))}>A+</button>
          </span>}
          <span className="spacer" />
          <button className="btn sm" onClick={() => setLiveView(false)}>Exit live</button>
        </div>
      )}
      <header className="topbar">
        <button
          className="btn icon"
          aria-label="Setlist"
          title={prefs.hideList ? 'Show setlist' : 'Hide setlist'}
          onClick={() => (window.matchMedia('(max-width: 900px)').matches ? setDrawer(d => !d) : setPrefs(p => ({ ...p, hideList: !p.hideList })))}
        >☰</button>
        <div className="room-title">
          <b>{state.name}</b>
          {state.date && <span className="muted"> · {state.date}</span>}
        </div>
        <span className={'status s-' + snap.status} title={snap.status}>{snap.status === 'live' ? (demo ? 'Demo' : 'Live') : snap.status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}</span>
        <div className="spacer" />
        {demo && conn instanceof DemoConnection && (
          <div className="seg-toggle" role="group" aria-label="View as">
            <button className={isEditor ? 'on' : ''} onClick={() => conn.setRole('owner')}>Editor</button>
            <button className={!isEditor ? 'on' : ''} onClick={() => { conn.setRole('viewer'); setFollow(true); }}>Viewer</button>
          </div>
        )}
        <button className="btn ghost" onClick={() => setPanel(p => (p === 'people' ? null : 'people'))}>👥 {snap.members.length}</button>
        {!isEditor && state.hasPasscode && !demo && <button className="btn ghost" onClick={() => setPanel(p => (p === 'edit' ? null : 'edit'))} title="You are viewing only. Enter the editor passcode to change the session.">View only · Edit…</button>}
        <button className="btn ghost" onClick={() => setPanel(p => (p === 'share' ? null : 'share'))}>Share</button>
        <button className="btn ghost" onClick={() => setPanel(p => (p === 'download' ? null : 'download'))}>Download</button>
        <a className="btn icon" href="#/help" target="_blank" rel="noopener" aria-label="Help" title="Quick tutorial (opens in a new tab)">?</a>
        <button className="btn icon" aria-label="Toggle theme" title={theme === 'dark' ? 'Switch to white background' : 'Switch to dark background'} onClick={toggleTheme}>{theme === 'dark' ? '☀' : '☾'}</button>
        <button className="btn ghost home-btn" aria-label="Back to home page" title="Leave this session and go to the home page (you can rejoin from Recent)" onClick={onLeave}>⌂ Home</button>
      </header>

      <div className={'toolbar' + (tbOpen ? '' : ' collapsed')}>
        <div className="ctl-group">
          <button className="btn sm tb-toggle" aria-expanded={tbOpen} onClick={() => setTbOpen(o => !o)}>⚙ {tbOpen ? 'Fewer controls' : 'More controls'}</button>
          {!isNote && <div className="ctl play keep">
            <button className={'btn sm' + (playing ? ' primary' : '')} disabled={!timeline.events.length} onClick={togglePlay} title={timeline.events.length ? 'Play the chords, bar by bar, with a one-bar count-in' : 'This song has no chords to play'}>
              {playing ? '■ Stop' : '▶ Play'}
            </button>
            <label className="ctl">BPM
              <input className="bpm" type="number" inputMode="numeric" min={40} max={220} value={bpm}
                onChange={e => setBpm(Number(e.target.value))} onBlur={() => { const b = clampBpm(bpm); setBpm(b); saveTempoTime(b, meter); }} />
            </label>
            <select aria-label="Time signature" title="Time signature (the bar length)" value={meter} onChange={e => { setMeter(e.target.value); saveTempoTime(bpm, e.target.value); }}>
              {[...new Set([meter, '4/4', '3/4', '2/4', '6/8', '12/8'])].map(m => <option key={m}>{m}</option>)}
            </select>
          </div>}
          {isEditor && item && !isNote && (
            <label className="ctl" title="The key this chart is written in. Changing it only relabels the song; it does not move any chords. Use My key − / + to transpose.">Song key
              <select value={officialKey ?? ''} onChange={e => setSongKey(e.target.value)}>
                {!officialKey && <option value="">—</option>}
                {[...new Set([...(officialKey ? [officialKey] : []), ...keyChoices])].map(k => <option key={k}>{k}</option>)}
              </select>
            </label>
          )}
          {item && !isNote && (
            <div className="ctl">
              <span>My key</span>
              <button className="btn sm" onClick={() => setTranspose(semis - 1)}>−</button>
              <b className="mykey" title={semis ? `${semis > 0 ? '+' : ''}${semis} from the song key (only you see this)` : 'Same as the song key'}>
                {officialKey ? transposeKey(officialKey, semis) : semis}
              </b>
              <button className="btn sm" onClick={() => setTranspose(semis + 1)}>+</button>
              {semis !== 0 && <button className="link sm" onClick={() => setTranspose(0)}>reset</button>}
              {semis !== 0 && isEditor && <button className="link sm" onClick={applyForEveryone} title="Rewrite the chart in your key for everyone">set for everyone</button>}
            </div>
          )}
          <div className="ctl">
            <button className="btn sm" onClick={() => setPrefs(p => ({ ...p, font: Math.max(12, p.font - 2) }))}>A−</button>
            <button className="btn sm" onClick={() => setPrefs(p => ({ ...p, font: Math.min(44, p.font + 2) }))}>A+</button>
            <button className="btn sm" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {})}>⛶</button>
          </div>
          <label className="ctl">Layout
            <select value={flow ? 'flow' : prefs.layout} onChange={e => setPrefs(p => ({ ...p, layout: e.target.value as Layout }))} title="How songs are laid out on the page">
              <option value="flow">Flow · 2 columns</option>
              <option value="one">1 per page</option>
              <option value="two">2 per page · side by side</option>
              <option value="four">4 per page</option>
            </select>
          </label>
          <button className="btn sm keep" onClick={() => { stopEditing(); setLiveView(true); }} title="Full-screen performance view: tap the left or right edge to change songs">▣ Live</button>
          <button className={'btn sm keep' + (prefs.fit ? ' primary' : '')} onClick={() => setPrefs(p => ({ ...p, fit: !p.fit }))} title="Fit the whole song on one screen, no scrolling">⤢ One page</button>
          {isEditor && item && (
            <button className={'btn sm' + (editing ? ' primary' : '')} onClick={() => (editing ? stopEditing() : startEditing())} title="Edit chords and how long each lasts">
              ✎ {editing ? 'Editing' : 'Edit chords'}
            </button>
          )}
          {!lead && (
            <label className="ctl check" title="Move to the song the leader is on, whenever they change it"><input type="checkbox" checked={follow} onChange={e => setFollow(e.target.checked)} /> Follow leader</label>
          )}
          {isEditor && (
            <label className="ctl check" title="When on, everyone in the session is asked to follow: they move to the song you open (it shows green in the setlist) and can stop following any time. Off: everyone browses on their own.">
              <input type="checkbox" checked={lead} onChange={e => { const on = e.target.checked; setLead(on); conn.send({ t: 'setLead', by: on ? snap.me?.name ?? 'Leader' : null }); if (on && shownId) conn.send({ t: 'setCurrent', id: shownId }); }} /> Lead: everyone follows me
            </label>
          )}
        </div>
      </div>

      {panel && (
        <div className="popover" onMouseLeave={() => setPanel(null)}>
          {panel === 'people' && (
            <ul className="people">
              {snap.members.map(m => <li key={m.cid}>{m.name} {m.role !== 'viewer' && <span className="pill">{m.role}</span>}</li>)}
              {onRename && <li><button className="link" onClick={onRename}>Change my name…</button></li>}
            </ul>
          )}
          {panel === 'share' && (
            <div className="share">
              <label>Session link — everyone uses this one</label>
              <div className="row"><input readOnly value={musicianLink} /><button className="btn" onClick={() => copy(musicianLink)}>Copy</button></div>
              <p className="muted small">People open it, then choose <b>View only</b> or <b>Edit</b>. Editing needs the passcode.</p>
              {isEditor && (
                <>
                  <label>Editor passcode</label>
                  {state.hasPasscode
                    ? <p className="small">{passcode ? <>Current passcode: <b className="passcode">{passcode}</b></> : 'A passcode is set.'}</p>
                    : <p className="muted small">No passcode yet — nobody can edit with the session link.</p>}
                  {isEditor && (
                    <div className="row">
                      <input value={passIn} placeholder={state.hasPasscode ? 'New passcode' : 'Choose a passcode'} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                        onChange={e => { setPassIn(e.target.value); setPassErr(''); }} />
                      <button className="btn" onClick={() => setPassIn(suggestPasscode())} title="Suggest a random one">🎲</button>
                      <button className="btn primary" disabled={!passIn.trim()} onClick={async () => {
                        try { const p = checkPasscode(passIn); await conn.setPasscode(p); onPasscode?.(p); setPassIn(''); setPassErr(''); setToast('Passcode saved. Other editors need to enter it again.'); }
                        catch (e) { setPassErr((e as Error).message); }
                      }}>Set</button>
                    </div>
                  )}
                  {isEditor && state.hasPasscode && <button className="link small" onClick={async () => { try { await conn.setPasscode(''); onPasscode?.(''); setToast('Editing with a passcode is switched off'); } catch (e) { setPassErr((e as Error).message); } }}>Remove passcode (nobody can edit with the link)</button>}
                  {passErr && <p className="small error">{passErr}</p>}
                </>
              )}
              {demo && <p className="muted small">Demo mode: this session only lives in this browser. Open the link in another tab to see sync.</p>}
            </div>
          )}
          {panel === 'edit' && (
            <form className="share" onSubmit={e => {
              e.preventDefault();
              try { const p = checkPasscode(passIn); setPassErr(''); setPanel(null); setPassIn(''); onPasscode?.(p); } catch (x) { setPassErr((x as Error).message); }
            }}>
              <label>Editor passcode</label>
              <div className="row">
                <input autoFocus value={passIn} placeholder="Ask the session owner" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => { setPassIn(e.target.value); setPassErr(''); }} />
                <button className="btn primary" disabled={!passIn.trim()}>Edit</button>
              </div>
              {passErr && <p className="small error">{passErr}</p>}
            </form>
          )}
          {panel === 'download' && (
            <div className="menu">
              <button onClick={() => downloadSetlist(state)} disabled={!setlist.length}>Whole setlist (.pro)</button>
              <button onClick={() => item && downloadSong(item)} disabled={!item}>This song (.pro)</button>
              <button onClick={() => { setPanel(null); setPrintOpen(true); }} disabled={!setlist.length}>Print / PDF…</button>
              {isEditor && <hr />}
              {isEditor && <button className="danger" onClick={() => { if (ask('Close this session for everyone? Song sheets stored in it will be deleted.')) conn.closeRoom().catch(e => setToast(e.message)); }}>Close session…</button>}
            </div>
          )}
        </div>
      )}

      <div className={'room-body' + (prefs.hideList ? ' no-list' : '')}>
        {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
        <aside className={'setlist' + (drawer ? ' open' : '')}>
          <div className="setlist-head">
            <h4>Setlist</h4>
            {isEditor && <button className="btn primary sm" onClick={() => setDialog({})}>+ Add songs</button>}
          </div>
          {!setlist.length && <p className="muted small pad">{isEditor ? 'Add songs by pasting a sheet or dropping files.' : 'The leader has not added any songs yet.'}</p>}
          <ol ref={listRef}>
            {setlist.map((s, i) => (
              <li
                key={s.id}
                className={
                  (s.id === shownId ? 'on ' : '') + (s.id === state.currentId ? 'live ' : '') + (dragId === s.id ? 'dragging ' : '') +
                  (dragId && dropAt === i ? 'drop-before ' : '') + (dragId && dropAt === setlist.length && i === setlist.length - 1 ? 'drop-after' : '')
                }
              >
                {isEditor && (
                  <span
                    className="grip"
                    role="button"
                    aria-label={`Drag to reorder “${s.title}”`}
                    title="Drag to reorder"
                    onPointerDown={e => startDrag(e, s.id)}
                    onPointerMove={moveDrag}
                    onPointerUp={e => endDrag(e, true)}
                    onPointerCancel={e => endDrag(e, false)}
                  >⠿</span>
                )}
                <button className="song-btn" onClick={() => pick(s.id)}>
                  <span className="num" title={s.id === state.currentId ? 'Green: the song the leader is on (when Lead is on)' : undefined}>{i + 1}</span>
                  <span className="t">{s.title}</span>
                  <span className="k">{s.kind === 'note' ? '📝' : s.officialKey ?? s.originalKey}</span>
                </button>
                {isEditor && (
                  <span className="item-tools">
                    <button aria-label="Move up" disabled={i === 0} onClick={() => conn.send({ t: 'move', id: s.id, to: i - 1 })}>↑</button>
                    <button aria-label="Move down" disabled={i === setlist.length - 1} onClick={() => conn.send({ t: 'move', id: s.id, to: i + 1 })}>↓</button>
                    <button aria-label="Edit this song" title="Edit this song: chords, words, key, tempo, order and note" onClick={() => { startEditAfterAdd.current = s.id; show(s.id); setDrawer(false); }}>✎</button>
                    <button aria-label="Remove" onClick={() => ask(`Remove “${s.title}” from the setlist?`) && conn.send({ t: 'removeSong', id: s.id })}>🗑</button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </aside>

        <main className="stage" onClick={liveView ? e => {
          const r = e.currentTarget.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width;
          if (x < 0.2) go(-1); else if (x > 0.8) go(1);
        } : undefined}>
          {!lead && leaderName && follow && (
            <button className="follow-chip" onClick={() => setFollow(false)} title="Stop following and browse on your own">Following {leaderName} · tap to stop</button>
          )}
          {!lead && !follow && leaderSong && leaderSong.id !== shownId && (
            <button className="follow-chip" onClick={() => setFollow(true)}>{leaderName ? `${leaderName} is leading` : 'Leader'} is on “{leaderSong.title}” — jump there</button>
          )}
          {isEditor && editing && editSong ? (
            <>
              <div className="edit-bar">
                Editing in the song’s own key{editSong.key ? ` (${editSong.key})` : ''} — changes save instantly for everyone. Bar lines show where each {bpb}-beat bar ends.
              </div>
              <SongDetails key={item!.id} isNote={isNote} song={editSong} keyChoices={keyChoices} songKey={officialKey}
                onPatch={p => commit({ ...editSong, ...p }, p.title ? { title: p.title } : {})} onKey={setSongKey} />
              <SongSheet
                song={editSong}
                now={now}
                edit={{ bpb, fallback: chordBeats, sel, onChord: (line, seg) => setSel({ line, seg, offset: null }), onWord: (line, seg, offset) => setSel({ line, seg, offset }), onLine: line => setSel({ line, seg: -1, offset: null }) }}
                onOpenGrid={openGridN}
              />
              <EditPanel
                key={sel ? `${sel.line}-${sel.seg}-${sel.offset}` : 'none'}
                sel={sel}
                song={editSong}
                bpb={bpb}
                fallback={chordBeats}
                canUndo={undoable}
                onSetChord={editSetChord}
                onBeats={b => sel && commit(setBeatsAt(editSong, sel.line, sel.seg, b, chordBeats))}
                onRemove={() => { if (sel) { commit(removeChordAt(editSong, sel.line, sel.seg)); setSel(null); } }}
                onUndo={undoEdit}
                onDone={stopEditing}
                onMoveLine={dir => { if (sel) { commit(moveLine(editSong, sel.line, dir)); setSel({ line: sel.line + dir, seg: -1, offset: null }); } }}
                onDeleteLine={() => { if (sel) { commit(deleteLine(editSong, sel.line)); setSel(null); } }}
                onInsert={kind => {
                  const at = sel ? sel.line + 1 : editSong.lines.length;
                  const line = kind === 'section' ? { type: 'section' as const, label: 'Verse' } : kind === 'blank' ? { type: 'empty' as const } : { type: 'lyric' as const, segments: [{ chord: null, text: 'New line' }] };
                  commit(insertLine(editSong, at, line));
                  setSel({ line: at, seg: -1, offset: null });
                }}
                onLineText={text => { if (sel) commit(setLineText(editSong, sel.line, text)); }}
                onAddGrid={() => setGridEdit({ line: sel ? sel.line + 1 : 0, isNew: true })}
              />
              {gridEdit && (() => {
                const cur = editSong.lines[gridEdit.line];
                const g = !gridEdit.isNew && cur?.type === 'grid' ? cur.grid : newGrid('instrumental', asTimeSig(editSong.time));
                return <GridEditor key={gridEdit.line + (gridEdit.isNew ? 'n' : 'e')} initial={g} keyName={editSong.key} isNew={gridEdit.isNew}
                  onSave={saveGrid} onDelete={gridEdit.isNew ? undefined : deleteGrid} onCancel={() => setGridEdit(null)} />;
              })()}
            </>
          ) : shown ? (
            <div ref={flowRef} className={flow ? 'flow' : 'multi' + (columns.length > 1 ? ' on' : '') + (prefs.layout === 'four' ? ' four' : '')} style={flow ? undefined : { ['--n' as any]: columns.length }}>
              {columns.map((x, n) => (
                <div className={'col' + (x.current ? ' cur' : '')} data-song={n} key={x.it.id} onClick={() => !x.current && pick(x.it.id)}>
                  {flow && columns.length > 1 && <div className="flow-tag">Song {n + 1}{flowCols[n] ? ` · ${flowCols[n]}` : ''}</div>}
                  <SongSheet song={x.song} now={x.current ? now : null} />
                  {x.it.note && !x.song.note && <div className="note">{x.it.note}</div>}
                </div>
              ))}
            </div>
          ) : <div className="empty-stage muted">{isEditor ? 'Add a song to get started.' : 'Waiting for the leader…'}</div>}
        </main>
      </div>

      <footer className="controls">
        <button className="btn" disabled={idx < 0 || (flow ? idx <= 0 : start <= 0)} onClick={() => go(-1)}>‹ Prev</button>
        <button className="btn" disabled={idx < 0 || (flow ? idx >= setlist.length - 1 : start + count >= setlist.length)} onClick={() => go(1)}>Next ›</button>
      </footer>

      {toast && <div className="toast">{toast}</div>}

      {printOpen && (
        <PrintDialog
          setlist={setlist}
          currentId={shownId}
          transpose={prefs.transpose}
          sessionName={state.name}
          date={state.date}
          onClose={() => setPrintOpen(false)}
        />
      )}

      {dialog && (
        <ImportDialog
          editing={dialog.editing}
          onClose={() => setDialog(null)}
          onSave={async it => {
            await conn.request(dialog.editing
              ? { t: 'updateSong', id: it.id, patch: { chordpro: it.chordpro, source: it.source, title: it.title, originalKey: it.originalKey, officialKey: it.officialKey } }
              : { t: 'addSong', item: it });
            // Words only? Open the song straight in the chord editor so chords can go on top.
            if (!dialog.editing && !/\[[^\]]+\]/.test(it.chordpro) && !/\{start_of_grid/.test(it.chordpro)) { startEditAfterAdd.current = it.id; show(it.id); }
          }}
        />
      )}
    </div>
  );
}
