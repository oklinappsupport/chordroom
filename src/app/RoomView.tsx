import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  beatsPerBar, buildTimeline, enharmonicKey, gridToChordPro, deleteLine, insertLine, moveLines, deleteLines, copyLines, setLineText, asTimeSig, newGrid, parseChordPro, parseTempo,
  removeChordAt, respellSong, setAltChordAt, setBeatsAt, setChordAt, songInKey, songToChordPro, songUsesFlats, transposeKey, transposeGrid, preferFlats, keyDistance, chordToStored, gridToStored, transposeSong, type GridSection, type Song,
  addChord, addNote, addSection, chordSegs, deleteSection, duplicateSection, extraGapBefore, insertBlock, insertChordAfter, lineBeats, moveChord, moveSection, nextSectionLabel, nudgeChord, chordGap, spaceLine,
  sectionBlocks, sectionPlaces, setLineWords, shiftWords, type GridKind, isBilingual, viewLanguage, timelineFrom, makeSection, carryChords, chordsOnce, otherLines, pairSpan, syncChords, splitWithPartner, chordBreak, chordPosition, joinWithNext, canJoinNext, type LangView
} from '../engine';
import { EditPanel } from './EditPanel';
import { DrawIcon, EditIcon, NoteIcon } from './Icons';
import { INK_TOOLS, InkBar, InkOverlay, type InkStroke, type InkToolId, type InkView } from './InkOverlay';
import { SectionPicker, type SectionKind } from './SectionPicker';
import { Player } from './player';
import { canEdit, checkPasscode, suggestPasscode, type EditFocus, type SetlistItem, inviteText, timeLeft, agoText } from '../shared/room';
import { DemoConnection, type RoomConnection, type Snapshot } from './connection';
import { ImportDialog } from './ImportDialog';
import { GridEditor } from './GridEditor';
import { SongDetails } from './SongDetails';
import { PrintDialog } from './PrintDialog';
import { SongSheet, type EditSel, type RemoteEditor } from './SongSheet';
import { store } from './storage';
import { useTheme } from './theme';
import { ask, downloadSetlist, downloadSong, officialSong, setNotifier } from './util';

const REMOTE_COLORS = ['#0d9488', '#d97706', '#7c3aed', '#db2777', '#2563eb', '#16a34a'];
function memberColor(cid: string): string {
  let h = 0;
  for (let i = 0; i < cid.length; i++) h = (h * 31 + cid.charCodeAt(i)) >>> 0;
  return REMOTE_COLORS[h % REMOTE_COLORS.length];
}

/** How many songs are shown on screen at once. (Print / PDF has its own layouts, including flow.) */
type Layout = 'one' | 'two' | 'four';
interface Prefs { font: number; layout: Layout; hideList: boolean; fit: boolean; lang: LangView; /** The reader chose a text size; until then a phone picks one that fits. */ fontSet: boolean; transpose: Record<string, number>; /** Viewer-only enharmonic spelling override per song (e.g. G# → Ab). */ respell?: Record<string, string>; /** Viewer-only sharp/flat spelling override for all chords in a song. */ spelling?: Record<string, 'flat' | 'sharp'>; /** Hide chords and bar grids on this device only. */ lyricsOnly?: boolean; /** Columns in Live view: 1 by default (one-page view), or 2 when explicitly chosen. */ liveCols?: 1 | 2 }

/** The smallest text picked by itself to keep lines whole. */
const AUTO_MIN_FS = 13;

/** The biggest size up to `base` at which every line stays on one line (not below AUTO_MIN_FS). */
function lineFit(room: HTMLElement, stage: HTMLElement, base: number): number {
  room.style.setProperty('--fs', `${base}px`);
  const lines = [...stage.querySelectorAll<HTMLElement>('.col .ln')];
  const widths = lines.map(l => l.clientWidth);
  room.classList.add('measure');
  const scale = Math.min(1, ...lines.map((l, i) => (l.offsetWidth ? widths[i] / l.offsetWidth : 1)));
  room.classList.remove('measure');
  return Math.max(AUTO_MIN_FS, Math.floor(base * scale));
}

function usePrefs(roomId: string) {
  const [prefs, setPrefs] = useState<Prefs>(() => {
    const p: Prefs = {
      font: 20, layout: 'one', hideList: false, fit: false, lang: 'both', ...store.get<Partial<Prefs>>('wr:prefs'),
      transpose: store.get<Record<string, number>>(`wr:tr:${roomId}`) ?? {},
      // sizes saved before this existed count as chosen only if they were changed
      fontSet: store.get<Partial<Prefs>>('wr:prefs')?.fontSet ?? (store.get<Partial<Prefs>>('wr:prefs')?.font ?? 20) !== 20,
    };
    if (!['one', 'two', 'four'].includes(p.layout)) p.layout = 'one'; // an older version saved 'flow' here
    return p;
  });
  useEffect(() => {
    store.set('wr:prefs', { font: prefs.font, layout: prefs.layout, hideList: prefs.hideList, fit: prefs.fit, lang: prefs.lang, fontSet: prefs.fontSet, respell: prefs.respell, spelling: prefs.spelling, lyricsOnly: prefs.lyricsOnly, liveCols: prefs.liveCols });
    store.set(`wr:tr:${roomId}`, prefs.transpose);
  }, [prefs, roomId]);
  return [prefs, setPrefs] as const;
}

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let lock: any = null;
    let cancelled = false;
    const req = () => (navigator as any).wakeLock?.request('screen').then((l: any) => {
      if (cancelled) l?.release?.().catch?.(() => {});
      else lock = l;
    }).catch(() => {});
    req();
    const vis = () => document.visibilityState === 'visible' && req();
    document.addEventListener('visibilitychange', vis);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', vis); lock?.release?.().catch?.(() => {}); };
  }, [on]);
}

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const h = () => setOn(mq.matches);
    h();
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [query]);
  return on;
}

/** Phones (also in landscape) and tablets in portrait: one slim bar, everything else in a menu that closes again. */
/** Where the section picker offers to put the new section; the place that was tapped comes first. */
function placesFor(song: Song, at: number | undefined, line: number | null) {
  const usual = sectionPlaces(song, at === undefined ? line : null);
  if (at === undefined) return usual;
  const next = sectionBlocks(song).find(b => b.start === at);
  return [{ label: next?.label ? `before “${next.label}”` : 'at the start', at }, ...usual.filter(p => p.at !== at)];
}
const NO_TRANSPOSE: Record<string, number> = {};
const COMPACT = '(max-width: 900px), (max-height: 500px)';
/** Live view: below this the text is too small to read, so the song scrolls instead of fitting. */
const LIVE_MIN_FS = 14;
const LIVE_MAX_FS = 40;

const sameItem = (a: SetlistItem, b: SetlistItem) =>
  a.id === b.id && a.kind === b.kind && a.chordpro === b.chordpro && a.source === b.source && a.title === b.title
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
  // Every device has its own view of the shared setlist: which song you look at is yours alone.
  const [dialog, setDialog] = useState<null | { editing?: SetlistItem }>(null);
  const [drawer, setDrawer] = useState(false);
  const compact = useMedia(COMPACT);
  const roomy = useMedia('(min-width: 780px)'); // tablets: the top bar has space for the common controls
  const [menu, setMenu] = useState(false); // phones: the menu sheet with every other control
  const [printOpen, setPrintOpen] = useState(false);
  const [panel, setPanel] = useState<null | 'share' | 'people' | 'download' | 'edit'>(null);
  const [passIn, setPassIn] = useState('');
  const [passErr, setPassErr] = useState('');
  const [ownerIn, setOwnerIn] = useState('');
  const [viewOnly, setViewOnly] = useState(() => !leaderKey && !demo);
  const [noteOpen, setNoteOpen] = useState(false);
  const [myNotes, setMyNotes] = useState<Record<string, string>>(() => store.get<Record<string, string>>(`wr:notes:${roomId}`) ?? {});
  useEffect(() => { store.set(`wr:notes:${roomId}`, myNotes); }, [myNotes, roomId]);
  const [drawMode, setDrawMode] = useState(false);
  const [inkView, setInkView] = useState<InkView>({ x: 0, y: 0, scale: 1 });
  useEffect(() => { if (!drawMode) setInkView({ x: 0, y: 0, scale: 1 }); }, [drawMode, viewId]);
  useEffect(() => { setDrawMode(false); }, [viewId]);
  const [inkToolId, setInkToolId] = useState<InkToolId>('black');
  const [inkMap, setInkMap] = useState<Record<string, InkStroke[]>>(() => store.get<Record<string, InkStroke[]>>(`wr:ink:${roomId}`) ?? {});
  useEffect(() => { store.set(`wr:ink:${roomId}`, inkMap); }, [inkMap, roomId]);
  const inkTool = INK_TOOLS.find(t => t.id === inkToolId) ?? INK_TOOLS[0];
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null); // insert-before position 0..n while dragging
  const listRef = useRef<HTMLOListElement>(null);
  const [toast, setToast] = useState<string | null>(null);
  useWakeLock(snap.status === 'live');
  useEffect(() => { setNotifier(setToast); return () => setNotifier(() => {}); }, []);
  // Every message goes away by itself; longer ones (a link to copy by hand) stay longer.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.length > 60 ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const state = snap.state;
  useEffect(() => { if (panel === 'share') setOwnerIn(state?.ownerName ?? ''); }, [panel, state?.ownerName]);
  // The browser tab carries the session’s own name, so several open tabs can be told apart.
  useEffect(() => {
    if (!state?.name) return;
    const before = document.title;
    document.title = state.name;
    return () => { document.title = before; };
  }, [state?.name]);
  const isEditor = canEdit(snap.me?.role);
  const setlist = state?.setlist ?? [];
  const viewOk = !!viewId && setlist.some(x => x.id === viewId);
  const shownId = viewOk ? viewId : state?.currentId ?? null;
  const idx = setlist.findIndex(s => s.id === shownId);
  // Every broadcast delivers brand-new objects. Keep the same object while the song's content is unchanged,
  // so a leader reordering or adding songs does not rebuild this song's timeline and stop the metronome.
  const stable = useRef<SetlistItem | null>(null);
  const rawItem = idx >= 0 ? setlist[idx] : null;
  const item = rawItem && stable.current && sameItem(stable.current, rawItem) ? stable.current : rawItem;
  stable.current = item;

  useEffect(() => { if (snap.denied) { setPanel('edit'); setPassIn(''); setPassErr(snap.denied + ' Try again.'); setToast(snap.denied + ' — you are viewing only'); } }, [snap.denied]);
  useEffect(() => { if (snap.error) setToast(snap.error); }, [snap.error]);

  // Editors in View mode (or viewers) only change their own screen (capo key & spelling); Band/Edit mode changes everyone's.
  const canMutate = isEditor && !viewOnly;
  const actingAsViewer = !canMutate;
  const mine = actingAsViewer ? prefs.transpose : NO_TRANSPOSE;
  const semis = item ? mine[item.id] ?? 0 : 0;
  const official = useMemo(() => (item ? officialSong(item) : null), [item]);
  const rawShown = useMemo(() => (official ? transposeSong(official, semis) : null), [official, semis]);
  const viewerRespell = actingAsViewer && item ? prefs.respell?.[item.id] : undefined;
  const viewerSpelling = actingAsViewer && item ? prefs.spelling?.[item.id] : undefined;
  const applyViewerSpelling = (song: Song, songId: string): Song => {
    if (!actingAsViewer) return song;
    const sp = prefs.spelling?.[songId];
    if (sp) return respellSong(song, sp === 'flat');
    const rs = prefs.respell?.[songId];
    if (rs && song.key && keyDistance(song.key, rs) === 0) return songInKey(song, rs);
    return song;
  };
  const shown = useMemo(() => (rawShown && item ? applyViewerSpelling(rawShown, item.id) : rawShown), [rawShown, item?.id, actingAsViewer, viewerRespell, viewerSpelling]);
  // Two-language songs can be read in one language. Editing always shows both.
  const view = useMemo(() => (shown ? viewLanguage(shown, prefs.lang) : null), [shown, prefs.lang]);
  const songCache = useRef(new Map<string, Song>());
  const [liveView, setLiveView] = useState(false);
  // Live view shows one song only; the layout setting is for the normal view.
  const count = liveView ? 1 : prefs.layout === 'two' ? 2 : prefs.layout === 'four' ? 4 : 1;
  // Paged layouts show fixed "pages" of `count` songs (1–2, 3–4, …) that contain the current song, each in your own key.
  // Changing the setting takes effect immediately, wherever you are.
  const start = idx < 0 ? 0 : Math.floor(idx / count) * count;
  const columns = useMemo(
    () => (idx < 0 || !shown ? [] : setlist.slice(start, start + count).map(it => {
      const s = it.id === shownId ? shown : applyViewerSpelling(cachedSong(songCache.current, it, mine[it.id] ?? 0), it.id);
      return {
        it,
        current: it.id === shownId,
        song: it.id === shownId ? view! : viewLanguage(s, prefs.lang),
        // the choice is offered only where there are two languages to choose from
        bilingual: isBilingual(s),
      };
    })),
    [setlist, idx, start, count, shown, view, shownId, mine, prefs.lang, actingAsViewer, prefs.spelling, prefs.respell],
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
  const [bpmText, setBpmText] = useState('72');
  const [meter, setMeter] = useState('4/4');
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<{ line: number; seg: number; bar?: number; slot?: number } | null>(null);
  // Chords always play; only the count-in bar clicks. How long each chord lasts comes from the editor (bar grids and chord lengths).
  const live = useRef({ click: false, chords: true });
  const bpb = beatsPerBar(meter);
  const chordBeats = bpb; // chords nobody has given a length yet last one bar
  const [editing, setEditing] = useState(false);
  // line numbers must match what is on screen; while editing both lines of a pair are there, so their chords count once
  const played = useMemo(() => (!editing ? view : shown ? chordsOnce(carryChords(shown, prefs.lang), prefs.lang) : null), [editing, view, shown, prefs.lang]);
  const timeline = useMemo(() => (played ? buildTimeline(played, bpb, chordBeats) : { events: [], totalBeats: 0 }), [played, bpb, chordBeats]);
  const clampBpm = (n: number) => Math.max(40, Math.min(220, Math.round(n) || 72));

  function stopPlay() {
    playerRef.current?.stop();
    setPlaying(false);
    setNow(null);
  }
  function togglePlay() {
    if (playing) stopPlay();
    else void play(timeline);
  }
  /** Play `part` of the song (all of it, or from a chosen line on), after the count-in. */
  async function play(part: typeof timeline) {
    if (!part.events.length) return;
    const tempo = clampBpm(bpm);
    playerRef.current ??= new Player();
    setPlaying(true);
    try {
      await playerRef.current.start({
        timeline: part, bpm: tempo, beatsPerBar: bpb, live: live.current,
        onEvent: i => { const e = part.events[i]; setNow({ line: e.line, seg: e.seg, bar: e.bar, slot: e.slot }); },
        onEnd: () => { setPlaying(false); setNow(null); },
      });
    } catch { stopPlay(); setToast('Could not start sound on this device'); }
  }
  // ---- Editor mode (leader): edit the song in its original key; every change is saved straight away ----
  const [sel, setSel] = useState<EditSel | null>(null);
  // bar section being edited on stage: `line` is its index in song.lines (insert position when isNew)
  const [gridEdit, setGridEdit] = useState<null | { line: number; isNew: boolean; orig?: string; label?: string; kind?: GridKind }>(null);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setClock(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const [addSec, setAddSec] = useState<false | { at?: number }>(false); // the "Add a section" picker, and where it was asked for
  // After deleting something: a short note beside Undo in the top bar (no "are you sure?" popups for things Undo brings back)
  const [undoMsg, setUndoMsg] = useState<string | null>(null);
  const undoTimer = useRef(0);
  function removed(msg: string) {
    setUndoMsg(msg);
    clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndoMsg(null), 8000);
  }
  const history = useRef<string[]>([]);
  const [undoable, setUndoable] = useState(false);
  const saved = useRef(''); // the song as our last change left it
  const editBase = useRef(''); // the chordpro we last loaded or saved while editing
  const inFlight = useRef<Set<string>>(new Set()); // our own recent sends, so rapid-tap echoes do not look like remote conflicts
  const [conflict, setConflict] = useState<null | { remote: string }>(null);
  const trackSend = (chordpro: string) => {
    const s = inFlight.current;
    s.add(chordpro);
    if (s.size > 40) s.delete(s.values().next().value!);
  };
  // Editing one language of two: its lines get chords of their own to move, the other language is out of sight.
  const editSong = useMemo(() => {
    if (!item) return null;
    const s = parseChordPro(item.chordpro);
    return editing ? carryChords(s, prefs.lang) : s;
  }, [item, editing, prefs.lang]);
  const hidden = useMemo(() => (editSong ? otherLines(editSong, prefs.lang) : new Set<number>()), [editSong, prefs.lang]);

  // Warn instead of silently clobbering edits when another editor updates the song mid-edit.
  useEffect(() => {
    if (!editing || !item) return;
    if (inFlight.current.has(item.chordpro)) {
      inFlight.current.delete(item.chordpro);
      return;
    }
    if (item.chordpro !== saved.current && item.chordpro !== editBase.current) {
      setConflict({ remote: item.chordpro });
    }
  }, [editing, item?.chordpro, item?.id]);

  // The editor shows your own key; what you type is turned back into the song's key before it is saved.
  const viewShift = editSong?.key && shown?.key ? keyDistance(editSong.key, shown.key) : ((semis % 12) + 12) % 12;
  const inView = editSong && viewShift && shown ? carryChords(shown, prefs.lang) : editSong;

  function useTheirVersion() {
    if (!item) return;
    const remote = conflict?.remote ?? item.chordpro;
    history.current = [];
    setUndoable(false);
    saved.current = remote;
    editBase.current = remote;
    inFlight.current.clear();
    setSel(null);
    setUndoMsg(null);
    setConflict(null);
  }
  function keepMyVersion() {
    if (!item) return;
    const minePro = saved.current || editBase.current;
    if (!minePro) { useTheirVersion(); return; }
    saved.current = minePro;
    editBase.current = minePro;
    inFlight.current.clear();
    trackSend(minePro);
    setConflict(null);
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: minePro, source: '' } });
  }

  function commit(next: Song, extra: Partial<SetlistItem> = {}) {
    if (!item || !editSong || next === editSong) return;
    next = syncChords(editSong, next); // a chord changed in one language changes in the other
    history.current.push(conflict ? (saved.current || item.chordpro) : item.chordpro);
    if (history.current.length > 30) history.current.shift();
    setUndoable(true);
    // `source` (the original paste) no longer matches once the chords are edited here
    saved.current = songToChordPro(next);
    trackSend(saved.current);
    if (!conflict) editBase.current = saved.current;
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: saved.current, source: '', ...extra } });
  }
  /** Editors: keep the tempo and time signature with the song, so they are saved in the file and everyone starts from them. */
  function saveTempoTime(b: number, m: string) {
    if (!canMutate || !item) return;
    const song = parseChordPro(item.chordpro);
    if (song.tempo === String(b) && (song.time ?? '4/4') === m) return;
    const nextPro = songToChordPro({ ...song, tempo: String(b), time: m });
    trackSend(nextPro);
    if (editing && !conflict) { saved.current = nextPro; editBase.current = nextPro; }
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: nextPro, source: '' } });
  }
  /** Declare the key the chart is written in. Chords stay exactly as they are; only the label changes. */
  function setSongKey(k: string) {
    if (!item || !k) return;
    const song = officialSong(item); // the chords as they are shown now, even after a key change
    const nextPro = songToChordPro({ ...song, key: k });
    trackSend(nextPro);
    if (editing && !conflict) { saved.current = nextPro; editBase.current = nextPro; }
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: nextPro, originalKey: k, officialKey: k } });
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
    g = gridToStored(g, viewShift, editSong);
    const lines = editSong.lines.slice();
    const at = gridLineNow(lines);
    if (!gridEdit.isNew && at >= 0) { lines[at] = { type: 'grid', grid: g }; commit({ ...editSong, lines }); }
    else commit(insertBlock(editSong, gridEdit.line, [{ type: 'grid', grid: g }]).song); // with blank lines around it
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
    removed('Bar section deleted');
  }
  function undoEdit() {
    const prev = history.current.pop();
    setUndoable(history.current.length > 0);
    setSel(null); // line and chord positions may differ in the restored version
    setUndoMsg(null);
    if (prev !== undefined) {
      saved.current = prev;
      trackSend(prev);
      if (!conflict) editBase.current = prev;
    }
    if (prev !== undefined && item) conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: prev, source: '' } });
  }
  function editSetChord(typed: string, keepAdding = false) {
    if (!editSong || !sel) return;
    const raw = typed.trim();
    const chord = raw ? chordToStored(raw, viewShift, editSong) : '';
    if (sel.kind === 'chord') { commit(setChordAt(editSong, sel.line, sel.seg, chord)); }
    else if (sel.kind === 'add') {
      const r = sel.afterSeg !== undefined
        ? insertChordAfter(editSong, sel.line, sel.afterSeg, chord, chordBeats, chordBeats)
        : addChord(editSong, sel.line, sel.at, chord, chordBeats, chordBeats);
      if (r.seg < 0) { setToast('There is already a chord there'); return; }
      commit(r.song);
      setSel(keepAdding ? { kind: 'add', line: sel.line, at: 0, afterSeg: r.seg } : { kind: 'chord', line: sel.line, seg: r.seg });
    }
  }
  function editAddAlt(alt: string, altTag: string, keepAdding = false) {
    if (!editSong || sel?.kind !== 'add') return;
    const storedAlt = chordToStored(alt.trim(), viewShift, editSong);
    const r = sel.afterSeg !== undefined
      ? insertChordAfter(editSong, sel.line, sel.afterSeg, '', chordBeats, chordBeats, storedAlt, altTag)
      : addChord(editSong, sel.line, sel.at, '', chordBeats, chordBeats, storedAlt, altTag);
    if (r.seg < 0) { setToast('There is already a chord there'); return; }
    commit(r.song);
    setSel(keepAdding ? { kind: 'add', line: sel.line, at: 0, afterSeg: r.seg } : { kind: 'chord', line: sel.line, seg: r.seg });
    if (!keepAdding) setAltTab(true);
  }
  function editAddAfter() {
    if (!editSong || sel?.kind !== 'chord') return;
    setSel({ kind: 'add', line: sel.line, at: 0, afterSeg: sel.seg });
  }
  /** Indent the selected line: push all its words right / left. */
  function editShift(dir: -1 | 1) {
    if (!editSong || sel?.kind !== 'line') return;
    let next = editSong;
    for (let i = Math.min(sel.line, sel.to ?? sel.line); i <= Math.max(sel.line, sel.to ?? sel.line); i++) next = shiftWords(next, i, 0, dir, chordBeats);
    commit(next);
  }
  /** Move the selected chord one character left / right (past the ends the words make room). */
  function editNudge(dir: -1 | 1) {
    if (!editSong || sel?.kind !== 'chord') return;
    const r = nudgeChord(editSong, sel.line, sel.seg, dir, chordBeats);
    if (r.seg < 0) return;
    commit(r.song);
    setSel({ kind: 'chord', line: sel.line, seg: r.seg });
  }
  /** Add or take away room in front of the selected chord (nothing changes length). */
  function editGap(dir: -1 | 1) {
    if (!editSong || sel?.kind !== 'chord') return;
    const before = editSong.lines[sel.line];
    const next = chordGap(editSong, sel.line, sel.seg, dir, chordBeats);
    if (next === editSong || before?.type !== 'lyric') return;
    commit(next);
    // the same chord stays selected (room in front of the first chord adds a piece of words before it)
    const k = chordSegs(before).indexOf(sel.seg);
    const l = next.lines[sel.line];
    if (l?.type === 'lyric' && k >= 0) setSel({ kind: 'chord', line: sel.line, seg: chordSegs(l)[k] });
  }
  /** Add or take away one space before every chord after the first on the selected line(s). */
  function editSpaceLine(dir: -1 | 1) {
    if (!editSong || !sel) return;
    if (sel.kind === 'chord') {
      const before = editSong.lines[sel.line];
      const next = spaceLine(editSong, sel.line, dir, chordBeats);
      if (next === editSong || before?.type !== 'lyric') return;
      commit(next);
      const k = chordSegs(before).indexOf(sel.seg);
      const l = next.lines[sel.line];
      if (l?.type === 'lyric' && k >= 0) setSel({ kind: 'chord', line: sel.line, seg: chordSegs(l)[k] });
      return;
    }
    if (sel.kind === 'line') {
      let next = editSong;
      for (let i = Math.min(sel.line, sel.to ?? sel.line); i <= Math.max(sel.line, sel.to ?? sel.line); i++) next = spaceLine(next, i, dir, chordBeats);
      if (next !== editSong) commit(next);
    }
  }
  const [altTab, setAltTab] = useState(false);
  function editSetAlt(alt: string | null, altTag?: string) {
    if (!editSong || sel?.kind !== 'chord') return;
    const stored = alt?.trim() ? chordToStored(alt.trim(), viewShift, editSong) : null;
    const before = editSong.lines[sel.line];
    const next = setAltChordAt(editSong, sel.line, sel.seg, stored, altTag);
    commit(next);
    if (!stored) {
      setAltTab(false);
      if (before?.type === 'lyric' && before.segments[sel.seg]?.chord === '') setSel(null);
    }
  }
  /** Save typed words (keeping chords on their syllables), a section/grid name or a note. */
  function saveText(li: number, text: string) {
    setSel(null);
    if (!editSong) return;
    const l = editSong.lines[li];
    if (l?.type === 'lyric') commit(setLineWords(editSong, li, text, chordBeats));
    else if (l?.type === 'section' || l?.type === 'grid' || l?.type === 'comment') { if (text.trim()) commit(setLineText(editSong, li, text)); }
  }
  // A selection to make once the edited song has come back: until then the lines under it are the old ones.
  const afterUpdate = useRef<EditSel | null>(null);
  useEffect(() => {
    if (afterUpdate.current) { setSel(afterUpdate.current); afterUpdate.current = null; }
  }, [item?.chordpro]);
  /** Break the line before the selected chord. */
  function breakAtChord() {
    if (!editSong || sel?.kind !== 'chord') return;
    const { pos, k } = chordBreak(editSong, sel.line, sel.seg);
    const r = splitWithPartner(editSong, sel.line, pos, k, chordBeats);
    if (r.line < 0) return;
    afterUpdate.current = { kind: 'chord', line: r.line, seg: 0 }; // the chord that moved, now first on its line
    setSel(null);
    commit(r.song);
  }
  /** The word at an empty chord spot starts a new line; the chord on it (if any) goes with it. */
  function breakAtSpot(): number | null {
    if (!editSong || sel?.kind !== 'add') return null;
    const l = editSong.lines[sel.line];
    if (l?.type !== 'lyric') return null;
    const exact = l.segments.findIndex((_, i) => chordPosition(l, i) === sel.at && l.segments[i].chord);
    const k = exact >= 0 ? chordSegs(l).indexOf(exact) : null; // a chord right there: the other language breaks at its matching chord
    const r = splitWithPartner(editSong, sel.line, sel.at, k, chordBeats);
    return r.line < 0 ? null : (afterUpdate.current = { kind: 'line', line: r.line }, setSel(null), commit(r.song), r.line);
  }
  /** The line above, when it can be joined to this one (a pair: the pair above). */
  const joinAbove = () => {
    if (!editSong || sel?.kind !== 'add') return null;
    const first = pairSpan(editSong, sel.line)[0];
    if (first === 0) return null;
    const start = pairSpan(editSong, first - 1)[0];
    return canJoinNext(editSong, start) && pairSpan(editSong, start)[1] === first - 1 ? start : null;
  };
  /** Enter in the middle of a line's words: keep what was typed and break the line at the cursor. */
  function splitText(li: number, text: string, caret: number) {
    if (!editSong) return;
    const l = editSong.lines[li];
    if (l?.type !== 'lyric' || /\[[^\]]*\]/.test(text)) { saveText(li, text); return; }
    const typed = setLineWords(editSong, li, text, chordBeats);
    const r = splitWithPartner(typed, li, caret, null, chordBeats);
    if (r.line < 0) { saveText(li, text); return; }
    afterUpdate.current = { kind: 'text', line: r.line, at: 0 }; // type on at the start of the new line
    setSel(null);
    commit(r.song);
  }
  function renameSession(name: string) {
    if (!state) return;
    conn.request({ t: 'rename', name, date: state.date }).then(() => setToast('Session renamed'), (x: Error) => setToast(x.message));
  }
  /** The lines selected with ⋮, first to last. */
  /** A line, or both lines of its pair when the other one is out of sight: they are moved and deleted together. */
  const unit = (i: number): [number, number] => (editSong && hidden.size ? pairSpan(editSong, i) : [i, i]);
  const picked = sel?.kind === 'line' ? { lo: unit(Math.min(sel.line, sel.to ?? sel.line))[0], hi: unit(Math.max(sel.line, sel.to ?? sel.line))[1] } : null;
  /** While selecting several lines, a tap anywhere on another line stretches the selection to it. */
  function extendTo(line: number, force = false): boolean {
    if (sel?.kind !== 'line' || !(sel.more || force)) return false;
    setSel({ ...sel, to: line === sel.line ? undefined : line });
    return true;
  }
  function deleteOneLine(li: number) {
    if (!editSong) return;
    const l = editSong.lines[li];
    const [a, b] = unit(li);
    commit(a === b ? deleteLine(editSong, li) : deleteLines(editSong, a, b));
    setSel(null);
    removed(l?.type === 'comment' ? 'Note deleted' : 'Line deleted');
  }
  const startEditAfterAdd = useRef<string | null>(null);
  useEffect(() => {
    const id = startEditAfterAdd.current;
    if (!id || dialog || !editSong || !item || item.id !== id) return; // wait until the dialog closes and the new song arrives
    startEditAfterAdd.current = null;
    startEditing();
  }, [dialog, editSong, item]);
  function startEditing() {
    stopPlay(); setSel(null); setDrawMode(false);
    // Undo still works after Done, unless the song has been changed by someone else since.
    if (item?.chordpro.trim() !== saved.current.trim()) history.current = [];
    editBase.current = item?.chordpro ?? '';
    inFlight.current.clear();
    setConflict(null);
    setUndoable(history.current.length > 0);
    setEditing(true);
  }
  // Keep the line being edited in view above the edit panel (the chord keypad is tall on a phone).
  useEffect(() => {
    if (!sel) return;
    const id = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`.sheet-edit .ln[data-li="${sel.line}"], .sheet-edit .lrow.sel, .sheet-edit .sec-bar.sel, .sheet-edit .note-line`);
      const stage = el?.closest<HTMLElement>('.stage');
      const panel = document.querySelector<HTMLElement>('.edit-panel');
      if (!el || !stage) return;
      const r = el.getBoundingClientRect(), s = stage.getBoundingClientRect();
      const bar = document.querySelector<HTMLElement>('.edit-top');
      const top = (bar ? bar.getBoundingClientRect().bottom : s.top) + 8; // below the sticky bar at the top
      const bottom = Math.min(s.bottom, panel ? panel.getBoundingClientRect().top : s.bottom) - 12;
      if (r.bottom > bottom) stage.scrollTop += Math.min(r.bottom - bottom, r.top - top);
      else if (r.top < top) stage.scrollTop -= top - r.top;
    });
    return () => cancelAnimationFrame(id);
  }, [sel, altTab]);
  function stopEditing() {
    if (conflict) {
      setToast('Someone else edited this song — choose whether to use their version or keep yours.');
      return;
    }
    setEditing(false); setSel(null); setGridEdit(null); setAddSec(false); setUndoMsg(null);
  }

  // ---- Sections and moving chords ----
  function pickSection(label: string, kind: SectionKind, at: number) {
    if (!editSong) return;
    setAddSec(false);
    if (kind === 'note') {
      const r = addNote(editSong, at, 'Note');
      commit(r.song);
      setSel({ kind: 'text', line: r.line, fresh: true }); // type the note straight away
      return;
    }
    const name = nextSectionLabel(editSong, label);
    if (kind === 'bars') {
      const kinds: Record<string, GridKind> = { intro: 'intro', interlude: 'interlude', instrumental: 'instrumental', outro: 'outro', turnaround: 'turnaround' };
      setGridEdit({ line: at, isNew: true, label: name, kind: kinds[name.toLowerCase()] ?? 'other' });
      return;
    }
    const r = addSection(editSong, at, name);
    commit(r.song);
    setSel({ kind: 'text', line: r.line + 1, fresh: true }); // the new line of words, open for typing
  }
  function sectionMove(from: number, to: number) {
    if (!editSong) return;
    commit(moveSection(editSong, from, to));
    setSel(null);
  }
  function sectionDuplicate(b: number) {
    if (!editSong) return;
    commit(duplicateSection(editSong, b));
    setSel(null);
  }
  function sectionDelete(b: number) {
    const blk = editSong ? sectionBlocks(editSong)[b] : undefined;
    if (!editSong || !blk) return;
    commit(deleteSection(editSong, b));
    setSel(null);
    removed(`“${blk.label || 'Section'}” deleted`);
  }
  function chordMove(from: { line: number; seg: number }, to: { line: number; seg: number; offset: number }) {
    if (!editSong) return;
    let r: { song: Song; seg: number };
    if (to.seg < 0) { // dropped in front of the words
      const l = editSong.lines[from.line];
      if (l?.type !== 'lyric') return;
      const srcSeg = l.segments[from.seg];
      const chord = srcSeg?.chord;
      const k = chordSegs(l).indexOf(from.seg);
      if (!chord || k < 0) return;
      r = addChord(removeChordAt(editSong, from.line, from.seg), to.line, -1, chord, lineBeats(l, chordBeats)[k], chordBeats);
      if (r.seg >= 0 && srcSeg?.alt) r = { ...r, song: setAltChordAt(r.song, to.line, r.seg, srcSeg.alt, srcSeg.altTag) };
    } else r = moveChord(editSong, from, to, chordBeats);
    if (r.seg < 0) return;
    commit(r.song);
    // Dragging only moves: the chord's tools open on a click. If they were already open for this chord, they follow it.
    setSel(s => (s?.kind === 'chord' && s.line === from.line && s.seg === from.seg ? { kind: 'chord', line: to.line, seg: r.seg } : null));
  }

  // A different song: stop, and load that song's tempo and time signature.
  useEffect(() => {
    stopPlay();
    setSel(null);
    setGridEdit(null); // its line index belongs to the previous song
    setConflict(null);
    editBase.current = item?.chordpro ?? '';
    inFlight.current.clear();
    history.current = [];
    setUndoable(false);
    const nextBpm = parseTempo(shown?.tempo);
    setBpm(nextBpm);
    setBpmText(String(nextBpm));
    setMeter(shown?.time && /^\d+\s*\/\s*\d+$/.test(shown.time) ? shown.time.replace(/\s+/g, '') : '4/4');
  }, [item?.id]);
  // Changing tempo, meter, chord length or the key while playing would shift the timing: stop instead.
  useEffect(() => { if (playing) stopPlay(); }, [bpm, timeline]);
  useEffect(() => () => {
    playerRef.current?.dispose();
    clearTimeout(undoTimer.current);
    clearTimeout(liveUiTimer.current);
  }, []);
  // The line tapped to play from. Line numbers mean something else in another song or language.
  const [mark, setMark] = useState<number | null>(null);
  useEffect(() => { setMark(null); }, [shownId, prefs.lang, editing]);
  function tapLine(line: number) {
    if (playing) { setMark(line); void play(timelineFrom(timeline, line)); return; } // jump there
    setMark(m => (m === line ? null : line));
  }
  // Keep the chord being played in view.
  useEffect(() => {
    if (now) document.querySelector('.col.cur .ch.now, .col.cur .gc-slot.now')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [now?.line, now?.bar]);

  /** Show a song on this device only. */
  function show(id: string) {
    if (startEditAfterAdd.current && startEditAfterAdd.current !== id) startEditAfterAdd.current = null;
    setViewId(id);
  }
  function go(delta: number) {
    // Prev/Next turn the page (first song of the previous / next page).
    const next = idx < 0 ? undefined : setlist[start + delta * count];
    if (!next) return;
    show(next.id);
  }
  const [fit, setFit] = useState<{ fs: number; cols: number; scroll: boolean } | null>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const liveFit = liveView && !editing;
  const fitOn = (prefs.fit || liveView) && !editing;
  // One page, no scrolling: the biggest text size at which the whole page fits the screen.
  // Live view always fits, and may use columns when they give larger text; only below a readable size does it scroll.
  useLayoutEffect(() => {
    const room = roomRef.current;
    const stage = room?.querySelector<HTMLElement>('.stage');
    if (!fitOn || !room || !stage) { setFit(null); return; }
    const set = (fs: number, cols: number) => { room.style.setProperty('--fs', fs + 'px'); room.style.setProperty('--cols', String(cols)); };
    /** Largest size from lo..hi at which `fits` holds (lo - 1 if none). */
    const largest = (lo: number, hi: number, fits: (px: number) => boolean) => {
      if (!fits(lo)) return lo - 1;
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; }
      return lo;
    };
    const run = () => {
      if (!liveFit) {
        const page = Math.max(10, largest(10, 48, px => { set(px, 1); return stage.scrollHeight <= stage.clientHeight + 1 && stage.scrollWidth <= stage.clientWidth + 1; }));
        set(page, 1);
        const fs = lineFit(room, stage, page); // a short song must not get so big that its lines break
        set(fs, 1);
        setFit({ fs, cols: 1, scroll: false });
        return;
      }
      room.classList.remove('live-scroll');
      const flow = stage.querySelector<HTMLElement>('.sheet-flow') ?? stage.querySelector<HTMLElement>('.col');
      if (!flow) return;
      const gap = parseFloat(getComputedStyle(flow).columnGap) || 0;
      // a column must hold a line of about 14 characters' width, or the lines break up too much to read
      const wideEnough = (cols: number, px: number) => cols === 1 || (flow.clientWidth - gap * (cols - 1)) / cols >= 14 * px;
      const fitsIn = (cols: number) => (px: number) => {
        if (!wideEnough(cols, px)) return false;
        set(px, cols);
        return flow.scrollWidth <= flow.clientWidth + 1 && flow.scrollHeight <= flow.clientHeight + 1;
      };
      // Default to 1-column one-page view; only use 2 columns when explicitly chosen by the user.
      const wantCols = prefs.liveCols === 2 ? 2 : 1;
      const fs = largest(LIVE_MIN_FS - 4, LIVE_MAX_FS, fitsIn(wantCols));
      if (fs < LIVE_MIN_FS) { // too small to read on one page: stay in one column at a readable size, and scroll
        room.classList.add('live-scroll');
        set(Math.max(LIVE_MIN_FS, prefs.font), 1);
        setFit({ fs: Math.max(LIVE_MIN_FS, prefs.font), cols: 1, scroll: true });
        return;
      }
      set(fs, wantCols);
      setFit({ fs, cols: wantCols, scroll: false });
    };
    run();
    const ro = new ResizeObserver(() => run());
    ro.observe(stage);
    return () => { ro.disconnect(); room.classList.remove('live-scroll'); };
  }, [fitOn, liveFit, shownId, shown, view, prefs.layout, prefs.font, prefs.hideList, prefs.lyricsOnly, prefs.liveCols, noteOpen, item ? myNotes[item.id] : '', snap.state ? snap.state.setlist.length : 0, compact]);

  // Phones, until a text size is chosen: the biggest size (up to the usual one) at which the song's
  // longest line stays on one line. Very long lines still wrap rather than become unreadable.
  const [autoFs, setAutoFs] = useState<number | null>(null);
  const autoOn = compact && !prefs.fontSet && !fitOn && !editing;
  useLayoutEffect(() => {
    const room = roomRef.current;
    const stage = room?.querySelector<HTMLElement>('.stage');
    if (!autoOn || !room || !stage) { setAutoFs(null); return; }
    let width = 0;
    const run = () => {
      width = stage.clientWidth;
      const fs = lineFit(room, stage, prefs.font);
      room.style.setProperty('--fs', `${fs}px`);
      setAutoFs(fs);
    };
    run();
    const ro = new ResizeObserver(() => { if (stage.clientWidth !== width) run(); }); // turning the phone
    ro.observe(stage);
    return () => ro.disconnect();
  }, [autoOn, view, shownId, prefs.font, prefs.layout, snap.state ? snap.state.setlist.length : 0]);

  function pick(id: string) {
    show(id);
    setDrawer(false);
  }
  function setTranspose(n: number) {
    if (!item) return;
    const v = ((n % 12) + 18) % 12 - 6; // keep in −5…+6
    setPrefs(p => {
      const nextRespell = { ...p.respell };
      const nextSpelling = { ...p.spelling };
      delete nextRespell[item.id];
      delete nextSpelling[item.id];
      return { ...p, transpose: { ...p.transpose, [item.id]: v }, respell: nextRespell, spelling: nextSpelling };
    });
  }
  // The key we last asked for, so quick taps add up before the server has answered.
  const asked = useRef<{ id: string; from: string; to: string } | null>(null);
  function stepKey(d: number) {
    if (!item) return;
    if (actingAsViewer) { setTranspose(semis + d); return; }
    const current = item.officialKey ?? item.originalKey;
    if (!current || !editSong?.key) { // no key to count from: move the chords themselves
      const nextPro = songToChordPro(transposeSong(parseChordPro(item.chordpro), d));
      trackSend(nextPro);
      if (editing && !conflict) { saved.current = nextPro; editBase.current = nextPro; }
      conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: nextPro, source: '' } });
      return;
    }
    const last = asked.current;
    const to = transposeKey(last && last.id === item.id && last.from === current ? last.to : current, d);
    asked.current = { id: item.id, from: current, to };
    conn.send({ t: 'updateSong', id: item.id, patch: { officialKey: to } });
  }

  // ---- Live view: the song and nothing else. Tap right = next, left = back, middle = a few controls for a moment. ----
  const [liveUi, setLiveUi] = useState(false);
  const [liveHint, setLiveHint] = useState(false);
  const liveUiTimer = useRef(0);
  const ownFullscreen = useRef(false);
  function showLiveUi(on: boolean) {
    clearTimeout(liveUiTimer.current);
    setLiveUi(on);
    if (on) liveUiTimer.current = window.setTimeout(() => setLiveUi(false), 4000);
  }
  function enterLive() {
    if (conflict) { stopEditing(); return; }
    stopEditing();
    setMenu(false);
    closePanel();
    setDrawer(false);
    setLiveView(true);
    setLiveUi(false);
    if (!store.get('wr:livehint')) { setLiveHint(true); store.set('wr:livehint', true); }
    // Keep Live view inside the browser window (OS-level fullscreen pops Surface/desktop Chrome out of tabs).
    // Users who want true browser fullscreen can still press ⛶ in the toolbar.
  }
  function exitLive() {
    setLiveView(false);
    setLiveUi(false);
    setLiveHint(false);
    if (ownFullscreen.current && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    ownFullscreen.current = false;
  }
  // Leaving full screen (Esc, the back gesture) also leaves live view.
  useEffect(() => {
    const h = () => { if (!document.fullscreenElement && ownFullscreen.current) { ownFullscreen.current = false; setLiveView(false); setLiveUi(false); setLiveHint(false); } };
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  useEffect(() => { if (!liveHint) return; const t = setTimeout(() => setLiveHint(false), 6000); return () => clearTimeout(t); }, [liveHint]);
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const swiped = useRef(false);
  function liveDown(e: React.PointerEvent) {
    if (drawMode) return;
    swipe.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    swiped.current = false;
  }
  function liveUp(e: React.PointerEvent) {
    if (drawMode) return;
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - s.t < 800) { swiped.current = true; go(dx < 0 ? 1 : -1); }
  }
  function liveTap(e: React.MouseEvent<HTMLElement>) {
    if (drawMode) return;
    if (swiped.current) { swiped.current = false; return; }
    if (liveHint) { setLiveHint(false); return; }
    if (window.getSelection()?.toString()) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (x < 0.3) go(-1);
    else if (x > 0.7) go(1);
    else showLiveUi(!liveUi);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Arrow keys belong to an open dialog / bar editor (its beat buttons can hold focus), not to song paging.
      if (dialog || gridEdit || printOpen || addSec || (e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'Escape') {
        if (liveView) { exitLive(); return; }
        if (menu) { setMenu(false); return; }
        if (panel) { closePanel(); return; }
        if (drawer) { setDrawer(false); return; }
      }
      if (menu || panel || drawer) return;
      if (editing) { // arrows move the selected chord; Shift+arrows adjust the gap before it; + adds a chord right after
        if (sel?.kind === 'chord' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
          e.preventDefault();
          const dir = e.key === 'ArrowRight' ? 1 : -1;
          if (e.shiftKey) editGap(dir); else editNudge(dir);
        } else if (sel?.kind === 'chord' && e.key === '+') {
          e.preventDefault();
          editAddAfter();
        }
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const base = `${location.origin}${location.pathname}`;
  // Broadcast ephemeral editing focus (which song and line this editor is on) so teammates see who is editing where.
  const myFocus: EditFocus | null = useMemo(() => {
    if (!isEditor || !editing || !item || snap.status !== 'live') return null;
    if (gridEdit) return { songId: item.id, line: gridEdit.line, kind: 'grid' };
    if (sel) return { songId: item.id, line: sel.line, kind: sel.kind };
    return { songId: item.id };
  }, [isEditor, editing, item?.id, snap.status, gridEdit?.line, sel?.kind, sel?.line]);
  const lastFocusKey = useRef<string | null>(null);
  useEffect(() => {
    const key = myFocus ? `${myFocus.songId}:${myFocus.line ?? ''}` : '';
    if (lastFocusKey.current === key) return;
    lastFocusKey.current = key;
    conn.setFocus(myFocus);
  }, [conn, myFocus]);
  useEffect(() => () => { conn.setFocus(null); }, [conn]);

  const otherEditors = useMemo(() => snap.members.filter(m => m.cid !== snap.me?.cid && m.editing), [snap.members, snap.me?.cid]);
  const editorsBySong = useMemo(() => {
    const map = new Map<string, RemoteEditor[]>();
    for (const m of otherEditors) {
      const f = m.editing!;
      const arr = map.get(f.songId) ?? [];
      arr.push({ cid: m.cid, name: m.name, color: memberColor(m.cid), kind: f.kind });
      map.set(f.songId, arr);
    }
    return map;
  }, [otherEditors]);
  const remoteFocusFor = (songId: string | null | undefined): Map<number, RemoteEditor[]> | undefined => {
    if (!songId) return undefined;
    const map = new Map<number, RemoteEditor[]>();
    for (const m of otherEditors) {
      const f = m.editing!;
      if (f.songId !== songId || f.line === undefined) continue;
      const arr = map.get(f.line) ?? [];
      arr.push({ cid: m.cid, name: m.name, color: memberColor(m.cid), kind: f.kind });
      map.set(f.line, arr);
    }
    return map.size ? map : undefined;
  };
  const remoteBanner = (songId: string | null | undefined) => {
    if (!songId) return null;
    const here = otherEditors.filter(m => m.editing?.songId === songId);
    if (!here.length) return null;
    return (
      <div className="remote-bar" role="status" aria-live="polite">
        {here.map(m => {
          const line = m.editing?.line;
          return (
            <span key={m.cid} className="remote-pill">
              <span className="remote-dot" style={{ background: memberColor(m.cid) }} aria-hidden />
              <b>{m.name}</b> is editing{line !== undefined ? ` · line ${line + 1}` : ''}
            </span>
          );
        })}
      </div>
    );
  };
  /** Two-language songs: which lyrics to show, or to edit. */
  const langPick = (
    <div className="lang-pick" role="group" aria-label="Lyrics language" onClick={e => e.stopPropagation()}>
      {([['both', 'Both'], ['latin', 'English'], ['cjk', '中文']] as const).map(([id, label]) => (
        <button key={id} className={'btn sm' + (prefs.lang === id ? ' primary' : ' ghost')} aria-pressed={prefs.lang === id}
          onClick={() => { setSel(null); setPrefs(p => ({ ...p, lang: id })); }}>{label}</button>
      ))}
    </div>
  );
  const musicianLink = `${base}#/r/${roomId}`;
  const copy = (t: string, done = 'Link copied') => navigator.clipboard?.writeText(t).then(() => setToast(done), () => setToast(t));

  if (snap.status === 'closed') {
    return (
      <div className="center-card">
        <h2>Session ended</h2>
        <p className="muted">{snap.closedReason}</p>
        <button className="btn primary" onClick={onLeave}>Back to start</button>
      </div>
    );
  }
  if (snap.status === 'locked') {
    return (
      <form className="center-card" onSubmit={e => {
        e.preventDefault();
        try { const p = checkPasscode(passIn); setPassErr(''); setPassIn(''); onPasscode?.(p); }
        catch (x) { setPassErr((x as Error).message); }
      }}>
        <h2>Enter session passcode</h2>
        {snap.lockedName && <p className="muted">{snap.lockedName}</p>}
        <label>Session passcode
          <input autoFocus value={passIn} onChange={e => { setPassIn(e.target.value); setPassErr(''); }} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Ask the session owner" />
        </label>
        {(passErr || snap.denied) && <p className="error" role="alert">{passErr || snap.denied}</p>}
        <p className="muted small">Once inside, you can switch between <b>View</b> and <b>Edit</b> at the top.</p>
        <div className="row">
          <button type="submit" className="btn primary" disabled={!passIn.trim()}>Enter</button>
          <button type="button" className="btn" onClick={onLeave}>Back to start</button>
        </div>
      </form>
    );
  }
  if (!state) return <div className="center-card"><p className="muted">Connecting to the session…</p></div>;

  const officialKey = item?.officialKey ?? item?.originalKey;
  const isNote = item?.kind === 'note';

  const keyLabel = shown?.key ?? (officialKey ? transposeKey(officialKey, semis) : String(semis));
  const swapKey = item && !isNote && officialKey ? enharmonicKey(keyLabel) : null;
  const curFlats = viewerSpelling ? viewerSpelling === 'flat' : (shown ? songUsesFlats(shown) : null) ?? (preferFlats(keyLabel) || keyLabel.includes('b'));
  function flipAccidental() {
    if (!item) return;
    const wantFlats = !curFlats;
    if (shown && songUsesFlats(shown) === null && !swapKey) {
      setToast('No sharp or flat chords in this song');
      return;
    }
    if (actingAsViewer) {
      setPrefs(p => {
        const nextRespell = { ...p.respell };
        delete nextRespell[item.id];
        return { ...p, respell: nextRespell, spelling: { ...p.spelling, [item.id]: wantFlats ? 'flat' : 'sharp' } };
      });
      return;
    }
    const baseSong = officialSong(item);
    const respelled = respellSong(baseSong, wantFlats);
    const nextPro = songToChordPro(respelled);
    const nextKey = respelled.key ?? officialKey;
    if (editing) {
      history.current.push(item.chordpro);
      if (history.current.length > 50) history.current.shift();
      setUndoable(true);
    }
    trackSend(nextPro);
    if (editing && !conflict) { saved.current = nextPro; editBase.current = nextPro; }
    asked.current = null;
    conn.send({ t: 'updateSong', id: item.id, patch: { chordpro: nextPro, source: '', ...(nextKey ? { originalKey: nextKey, officialKey: nextKey } : {}) } });
  }
  const curMyNote = item ? myNotes[item.id] ?? '' : '';
  const curInk = item ? inkMap[item.id] ?? [] : [];
  const addStroke = (s: InkStroke) => { if (!item) return; setInkMap(m => ({ ...m, [item.id]: [...(m[item.id] ?? []), s] })); };
  const eraseStroke = (index: number) => { if (!item) return; setInkMap(m => ({ ...m, [item.id]: (m[item.id] ?? []).filter((_, i) => i !== index) })); };
  const undoStroke = () => { if (!item) return; setInkMap(m => ({ ...m, [item.id]: (m[item.id] ?? []).slice(0, -1) })); };
  const clearStrokes = () => { if (!item) return; setInkMap(m => { const n = { ...m }; delete n[item.id]; return n; }); };
  const setCurMyNote = (text: string) => {
    if (!item) return;
    setMyNotes(prev => {
      const next = { ...prev };
      if (text) next[item.id] = text; else delete next[item.id];
      return next;
    });
  };
  const toggleLyricsOnly = () => setPrefs(p => ({ ...p, lyricsOnly: !p.lyricsOnly }));
  const toggleViewOnly = (next: boolean) => { if (next && editing) stopEditing(); setViewOnly(next); };
  const statusText = snap.status === 'live' ? (demo ? 'Demo' : 'Live') : snap.status === 'reconnecting' ? 'Reconnecting…' : snap.status === 'offline' ? 'Offline · saved copy' : 'Connecting…';
  // Countdown to deletion. Any change (or someone joining later in the day) pushes it back out.
  const msLeft = snap.ttlHours && state && snap.status !== 'offline' ? state.lastActivity + snap.ttlHours * 3600_000 - clock : null;
  const ending = msLeft !== null && msLeft < 86_400_000;
  const ttlDays = Math.round((snap.ttlHours ?? 0) / 24);
  const leftTitle = msLeft === null ? (snap.status === 'offline' && snap.savedAt ? `No connection: showing the copy saved ${agoText(clock - snap.savedAt)}. It is read-only and updates when the connection returns.` : statusText) : `This session is deleted in ${timeLeft(msLeft)} unless it is used again. Created ${agoText(clock - state.createdAt)}; deleted after ${ttlDays} days unused.`;
  const statusPill = (
    <span className={'status s-' + snap.status + (ending ? ' ending' : '')} title={leftTitle}>
      {statusText}{msLeft !== null && ` · ${timeLeft(msLeft)} left`}
    </span>
  );
  // A− / A+ count from the size on screen; they end One page, and from then on the size is the reader's own.
  const resize = (by: number) => setPrefs(p => ({ ...p, fit: false, fontSet: true, font: Math.max(12, Math.min(44, ((p.fit && fit ? fit.fs : autoFs) ?? p.font) + by)) }));
  const fontDown = () => resize(-2);
  const fontUp = () => resize(2);
  const toggleFit = () => setPrefs(p => ({ ...p, fit: !p.fit }));
  const toggleList = () => (compact || window.matchMedia('(max-width: 900px)').matches ? setDrawer(d => !d) : setPrefs(p => ({ ...p, hideList: !p.hideList })));
  /** Open or close a panel (share, people, …); from the phone menu, the menu closes first. */
  const closePanel = () => { setPanel(null); setPassIn(''); setPassErr(''); };
  const openPanel = (p: 'share' | 'people' | 'download' | 'edit') => { setMenu(false); setPassIn(''); setPassErr(''); setPanel(cur => (cur === p ? null : p)); };
  const toggleEditing = () => { setMenu(false); if (editing) stopEditing(); else startEditing(); };
  const canPrev = idx >= 0 && start > 0;
  const canNext = idx >= 0 && start + count < setlist.length;
  const modeToggle = isEditor && (
    <div className="seg-toggle" role="group" aria-label="Editing or viewing mode">
      <button className={!viewOnly ? 'on' : ''} onClick={() => toggleViewOnly(false)} title="Band mode: key changes and edits apply for everyone">Edit</button>
      <button className={viewOnly ? 'on' : ''} onClick={() => toggleViewOnly(true)} title="View mode: change key/spelling only on your own screen (e.g. capo)">View</button>
    </div>
  );
  const roleToggle = demo && conn instanceof DemoConnection && (
    <div className="seg-toggle" role="group" aria-label="View as">
      <button className={isEditor ? 'on' : ''} onClick={() => conn.setRole('owner')}>Editor</button>
      <button className={!isEditor ? 'on' : ''} onClick={() => conn.setRole('viewer')}>Viewer</button>
    </div>
  );
  const playCtl = !isNote && (
    <div className="ctl play">
      <button className={'btn sm' + (playing ? ' primary' : '')} disabled={!timeline.events.length} onClick={togglePlay} title={timeline.events.length ? 'Play the chords, bar by bar, with a one-bar count-in' : 'This song has no chords to play'}>
        {playing ? '■ Stop' : '▶ Play'}
      </button>
      <label className="ctl"><span className="tb-wide">BPM</span>
        <input className="bpm" type="number" inputMode="numeric" min={40} max={220} value={bpmText} aria-label="BPM" title="Tempo (beats per minute)"
          onChange={e => {
            setBpmText(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value.trim() !== '' && Number.isFinite(n)) setBpm(n);
          }}
          onBlur={() => { const b = clampBpm(Number(bpmText)); setBpm(b); setBpmText(String(b)); saveTempoTime(b, meter); }} />
      </label>
      <select aria-label="Time signature" title="Time signature (the bar length)" value={meter} onChange={e => { setMeter(e.target.value); saveTempoTime(bpm, e.target.value); }}>
        {[...new Set([meter, '4/4', '3/4', '2/4', '6/8', '12/8'])].map(m => <option key={m}>{m}</option>)}
      </select>
    </div>
  );
  const myKeyCtl = item && !isNote && (
    <div className="ctl">
      <span>{actingAsViewer ? 'My key' : 'Key'}</span>
      <button className="btn sm" onClick={() => stepKey(-1)} aria-label="Key down">−</button>
      <b className="mykey" title={actingAsViewer ? (semis ? `${semis > 0 ? '+' : ''}${semis} from the band’s key (only you see this)` : 'The band’s key. − and + change only your screen (capo).') : 'The song’s key. − and + change it for everyone.'}>{keyLabel}</b>
      <button className="btn sm" onClick={() => stepKey(1)} aria-label="Key up">+</button>
      <button className="btn sm" onClick={flipAccidental} aria-label={curFlats ? 'Respell all chords with sharps' : 'Respell all chords with flats'}
        title={actingAsViewer ? (curFlats ? 'Switch all chords to sharps (only you see this)' : 'Switch all chords to flats (only you see this)') : (curFlats ? 'Switch all chords to sharps (for everyone)' : 'Switch all chords to flats (for everyone)')}>
        {swapKey ?? (curFlats ? '♯' : '♭')}
      </button>
    </div>
  );
  const layoutCtl = (
    <label className="ctl"><span className="tb-wide">Layout</span>
      <select value={prefs.layout} onChange={e => setPrefs(p => ({ ...p, layout: e.target.value as Layout }))} title="How songs are laid out on the page">
        <option value="one">1 column per page</option>
        <option value="two">2 columns per page</option>
        <option value="four">4 per page (2 × 2)</option>
      </select>
    </label>
  );

  return (
    <div className={'room' + (liveView ? ' liveview' : '') + (liveFit ? ' livefit' : '') + (liveFit && fit?.scroll ? ' live-scroll' : '') + (editing ? ' editing' : '') + (liveView && prefs.lyricsOnly ? ' lyrics-only' : '') + (fitOn ? ' fit' : '') + (compact ? ' compact' : '')}
      ref={roomRef} style={{ ['--fs' as any]: `${fitOn && fit ? fit.fs : autoFs ?? prefs.font}px`, ['--cols' as any]: fitOn && fit ? fit.cols : 1 }}>
      {liveView && (
        <>
          <button className="live-x" aria-label="Exit live view" title="Exit live view (Esc)" onClick={exitLive}>✕</button>
          {liveUi && (
            <>
              <div className="live-edge l" aria-hidden>‹</div>
              <div className="live-edge r" aria-hidden>›</div>
              <div className="live-ui" onPointerDown={() => showLiveUi(true)}>
                <button className="btn sm" onClick={exitLive}>✕ Exit</button>
                <select aria-label="Song" value={shownId ?? ''} onChange={e => pick(e.target.value)}>
                  {setlist.map((x, n) => <option key={x.id} value={x.id}>{n + 1}. {x.title}</option>)}
                </select>
                {item && !isNote && (
                  <span className="ctl">
                    <button className="btn sm" onClick={() => stepKey(-1)} aria-label="Key down">−</button>
                    <b className="mykey">{keyLabel}</b>
                    <button className="btn sm" onClick={() => stepKey(1)} aria-label="Key up">+</button>
                    <button className="btn sm" onClick={flipAccidental} aria-label={curFlats ? 'Respell with sharps' : 'Respell with flats'} title={curFlats ? 'Switch to sharps' : 'Switch to flats'}>{swapKey ?? (curFlats ? '♯' : '♭')}</button>
                  </span>
                )}
                {item && (
                  <button className={'btn sm' + (noteOpen || curMyNote ? ' primary' : '')} onClick={() => setNoteOpen(o => !o)} aria-label="My note (only you)" title="My note (only you see this)"><NoteIcon /></button>
                )}
                {item && (
                  <button className={'btn sm' + (drawMode ? ' primary' : '')} aria-pressed={drawMode} onClick={() => { setLiveUi(false); setDrawMode(d => !d); }} aria-label="Draw annotation (only you)" title={drawMode ? 'Stop drawing' : curInk.length ? 'Draw annotations (only you — has saved drawings)' : 'Freehand annotations (only you see this)'}>
                    <DrawIcon />{drawMode ? ' Drawing' : curInk.length ? ' •' : ''}
                  </button>
                )}
                <button className={'btn sm' + (prefs.liveCols === 2 ? ' primary' : '')} onClick={() => setPrefs(p => ({ ...p, liveCols: p.liveCols === 2 ? 1 : 2 }))} aria-label="Toggle 1 or 2 columns" title="Switch between 1-column and 2-column page layout">{prefs.liveCols === 2 ? '2 col' : '1 col'}</button>
                <button className={'btn sm' + (prefs.lyricsOnly ? ' primary' : '')} onClick={toggleLyricsOnly} aria-label="Lyrics only">{prefs.lyricsOnly ? 'Chords' : 'Lyrics'}</button>
              </div>
            </>
          )}
          {liveHint && (
            <div className="live-hint" role="status" onClick={() => setLiveHint(false)}>
              <div className="lh-zones"><span>‹ Back</span><span>Menu</span><span>Next ›</span></div>
              <p>Tap the right side for the next song, the left side to go back (or swipe). Tap the middle for the key and the song list. <b>✕</b> in the corner or Esc leaves live view.</p>
              <span className="muted small">Tap to start</span>
            </div>
          )}
        </>
      )}
      {!liveView && compact && (
        <header className="topbar topbar-compact">
          <button className="btn icon tb-menu-btn" aria-label="Setlist" onClick={toggleList}>
            ☰{otherEditors.length > 0 && <span className="tb-dot" style={{ background: memberColor(otherEditors[0].cid) }} aria-label="Someone is editing" />}
          </button>
          <button className="btn icon home-btn-icon" aria-label="Back to home page" title="Home page" onClick={onLeave}>⌂</button>
          <button className="cur-song" onClick={toggleList} title={`${state.name} · ${statusText}`}>
            {idx >= 0 && <span className="cs-num">{idx + 1}/{setlist.length}</span>}
            <span className="cs-t">{item?.title ?? state.name}</span>
            {snap.status !== 'live' && <span className={'cs-status s-' + snap.status}>{statusText}</span>}
            {ending && <span className="cs-status ending">{timeLeft(msLeft!)} left</span>}
          </button>
          <button className="btn icon" aria-label="Previous song" disabled={!canPrev} onClick={() => go(-1)}>‹</button>
          <button className="btn icon" aria-label="Next song" disabled={!canNext} onClick={() => go(1)}>›</button>
          {roomy && item && (
            <div className="tb-tab">
              <button className="btn sm" onClick={enterLive} title="Live performance view" aria-label="Live view">▣</button>
              <button className={'btn sm' + (playing ? ' primary' : '')} disabled={!timeline.events.length} onClick={togglePlay} title={playing ? 'Stop play-along' : 'Play along'} aria-label={playing ? 'Stop' : 'Play'}>{playing ? '■' : '▶'}</button>
              {myKeyCtl}
              <button className={'btn sm' + (prefs.fit ? ' primary' : '')} aria-pressed={prefs.fit} onClick={toggleFit} title="Fit the whole song on one screen" aria-label="One page">⤢</button>
              {canMutate && <button className={'btn sm' + (editing ? ' primary' : '')} onClick={toggleEditing} title={editing ? 'Stop editing' : 'Edit chords'} aria-label={editing ? 'Stop editing' : 'Edit chords'}><EditIcon /></button>}
            </div>
          )}
          <button className={'btn icon' + (menu ? ' primary' : '')} aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(m => !m)}>⋯</button>
        </header>
      )}
      {!liveView && !compact && (
        <header className="topbar">
          <button className="btn icon" aria-label="Setlist" title={prefs.hideList ? 'Show setlist' : 'Hide setlist'} onClick={toggleList}>☰</button>
          <button className="btn sm home-btn" aria-label="Back to home page" title="Leave this session and go to the home page (you can rejoin from Recent)" onClick={onLeave}>⌂ Home</button>
          <div className="room-title">
            <SessionName name={state.name} canRename={isEditor} onRename={renameSession} />
            {state.date && <span className="muted"> · {state.date}</span>}
          </div>
          {statusPill}
          <div className="spacer" />
          {roleToggle}
          {modeToggle}
          <button className="btn ghost" onClick={() => openPanel('people')}>👥 {snap.members.length}</button>
          {!isEditor && state.hasPasscode && !demo && snap.status !== 'offline' && <button className="btn ghost" onClick={() => openPanel('edit')} title="You are viewing only. Enter the editor passcode to change the session.">View only · Edit…</button>}
          <button className="btn ghost" onClick={() => openPanel('share')}>Share</button>
          <button className="btn ghost" onClick={() => openPanel('download')}>Download</button>
          <a className="btn icon" href="#/help" target="_blank" rel="noopener" aria-label="Help" title="Quick tutorial (opens in a new tab)">?</a>
          <button className="btn icon" aria-label="Toggle theme" title={theme === 'dark' ? 'Switch to white background' : 'Switch to dark background'} onClick={toggleTheme}>{theme === 'dark' ? '☀' : '☾'}</button>
        </header>
      )}

      {!liveView && !compact && (
        <div className="toolbar">
          <div className="ctl-group">
            {playCtl}
            {myKeyCtl}
            <div className="ctl">
              <button className="btn sm" onClick={fontDown} aria-label="Smaller text">A−</button>
              <button className="btn sm" onClick={fontUp} aria-label="Larger text">A+</button>
            </div>
            {layoutCtl}
            <button className="btn sm" onClick={enterLive} disabled={!item} title="Performance view: only the song, fitted to the screen. Tap the right side for the next song, the left side to go back." aria-label="Live view">▣<span className="tb-wide"> Live</span></button>
            <button className={'btn sm' + (prefs.fit ? ' primary' : '')} onClick={toggleFit} title="Fit the whole song on one screen, no scrolling" aria-label="One page">⤢<span className="tb-wide"> One page</span></button>
            <button className="btn sm" aria-label="Full screen" title="Browser fullscreen (Esc to exit)" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {})}>⛶</button>
            {item && (
              <button className={'btn sm' + (noteOpen || curMyNote ? ' primary' : '')} aria-pressed={noteOpen} onClick={() => setNoteOpen(o => !o)} title="Private note for this song — saved only on this device, not shown to others" aria-label="My note (only you)"><NoteIcon /><span className="tb-wide"> My note</span></button>
            )}
            {item && !editing && (
              <button className={'btn sm' + (drawMode ? ' primary' : '')} aria-pressed={drawMode} onClick={() => setDrawMode(d => !d)} title={drawMode ? 'Stop drawing' : curInk.length ? 'Private drawings (only you) — this song has saved drawings' : 'Private freehand drawing — saved only on this device, not shown to others'} aria-label="Draw annotations (only you)"><DrawIcon />{!drawMode && curInk.length > 0 && <span aria-hidden> •</span>}<span className="tb-wide"> {drawMode ? 'Drawing' : 'Draw'}</span></button>
            )}
            {canMutate && item && (
              <button className={'btn sm' + (editing ? ' primary' : '')} onClick={toggleEditing} title="Edit chords and how long each lasts">
                <EditIcon /> {editing ? 'Editing' : <>Edit<span className="tb-wide"> chords</span></>}
              </button>
            )}
          </div>
        </div>
      )}

      {menu && compact && !liveView && (
        <>
          <div className="scrim menu-scrim" onClick={() => setMenu(false)} />
          <div className="menu-sheet" role="dialog" aria-label="Menu">
            <div className="ms-head">
              <div className="ms-title"><SessionName name={state.name} canRename={isEditor} onRename={renameSession} />{state.date && <span className="muted small"> · {state.date}</span>}</div>
              {statusPill}
              <button className="btn icon" aria-label="Close menu" onClick={() => setMenu(false)}>✕</button>
            </div>
            <div className="ms-actions">
              <button className="ms-big" disabled={!item} onClick={enterLive}><span aria-hidden>▣</span>Live</button>
              {isEditor && !viewOnly && item && <button className={'ms-big' + (editing ? ' on' : '')} onClick={toggleEditing}><EditIcon />{editing ? 'Stop editing' : 'Edit chords'}</button>}
              <button className={'ms-big' + (prefs.fit ? ' on' : '')} aria-pressed={prefs.fit} onClick={toggleFit}><span aria-hidden>⤢</span>One page</button>
              {item && <button className={'ms-big' + (noteOpen || curMyNote ? ' on' : '')} onClick={() => { setNoteOpen(o => !o); setMenu(false); }}><NoteIcon />My note</button>}
              {item && !editing && <button className={'ms-big' + (drawMode ? ' on' : '')} aria-pressed={drawMode} onClick={() => { setDrawMode(d => !d); setMenu(false); }}><DrawIcon />{drawMode ? 'Stop drawing' : curInk.length ? 'Draw •' : 'Draw'}</button>}
              {item && !isNote && <button className={'ms-big' + (playing ? ' on' : '')} disabled={!timeline.events.length} onClick={() => { togglePlay(); setMenu(false); }}><span aria-hidden>{playing ? '■' : '▶'}</span>{playing ? 'Stop' : 'Play'}</button>}
            </div>
            {modeToggle && <div className="ms-row"><span className="muted small">Mode</span>{modeToggle}</div>}
            {myKeyCtl && <div className="ms-row">{myKeyCtl}</div>}
            {playCtl && (
              <div className="ms-row">
                <div className="ctl"><span>Tempo</span>
                  <input className="bpm" type="number" inputMode="numeric" min={40} max={220} value={bpmText} aria-label="BPM"
                    onChange={e => {
                      setBpmText(e.target.value);
                      const n = Number(e.target.value);
                      if (e.target.value.trim() !== '' && Number.isFinite(n)) setBpm(n);
                    }}
                    onBlur={() => { const b = clampBpm(Number(bpmText)); setBpm(b); setBpmText(String(b)); saveTempoTime(b, meter); }} />
                  <select aria-label="Time signature" value={meter} onChange={e => { setMeter(e.target.value); saveTempoTime(bpm, e.target.value); }}>
                    {[...new Set([meter, '4/4', '3/4', '2/4', '6/8', '12/8'])].map(m => <option key={m}>{m}</option>)}
                  </select>
                </div>
              </div>
            )}
            <div className="ms-row">
              <div className="ctl"><span>Text</span>
                <button className="btn sm" onClick={fontDown} aria-label="Smaller text">A−</button>
                <button className="btn sm" onClick={fontUp} aria-label="Larger text">A+</button>
              </div>
              {layoutCtl}
            </div>
            <div className="ms-list">
              <button onClick={() => openPanel('share')}>🔗 Share link{isEditor ? ' and passcode' : ''}</button>
              <button onClick={() => openPanel('people')}>👥 People ({snap.members.length})</button>
              <button onClick={() => openPanel('download')}>⤓ Download / Save as PDF</button>
              {!isEditor && state.hasPasscode && !demo && snap.status !== 'offline' && <button onClick={() => openPanel('edit')}>✎ View only · enter the passcode to edit</button>}
              {roleToggle && <div className="ms-role"><span className="muted small">Demo: view as</span>{roleToggle}</div>}
              <button onClick={toggleTheme}>{theme === 'dark' ? '☀ White background' : '☾ Dark background'}</button>
              <a href="#/help" target="_blank" rel="noopener" onClick={() => setMenu(false)}>? Help (opens in a new tab)</a>
              <button onClick={onLeave}>⌂ Leave session (home page)</button>
            </div>
          </div>
        </>
      )}
      {compact && playing && !liveView && !menu && <button className="play-chip" onClick={stopPlay}>■ Stop</button>}

      {panel && !liveView && (
        <>
        <div className="pop-scrim" onClick={closePanel} />
        <div className="popover" role="dialog" aria-label={panel === 'edit' ? 'Editor passcode' : panel[0].toUpperCase() + panel.slice(1)}>
          <div className="pop-head">
            <b>{panel === 'people' ? `People (${snap.members.length})` : panel === 'share' ? 'Share' : panel === 'download' ? 'Download' : 'Edit this session'}</b>
            <button className="btn icon" aria-label="Close" onClick={closePanel}>✕</button>
          </div>
          {panel === 'people' && (
            <ul className="people">
              {snap.members.map(m => {
                const ed = m.editing;
                const edSong = ed ? setlist.find(x => x.id === ed.songId) : undefined;
                return (
                  <li key={m.cid} className="people-row">
                    <span className="people-dot" style={{ background: memberColor(m.cid) }} aria-hidden />
                    <span>{m.name}</span>
                    {m.role !== 'viewer' && <span className="pill">{m.role}</span>}
                    {ed && (
                      <span className="muted small people-status">
                        Editing {edSong ? `“${edSong.title}”` : 'a song'}{ed.line !== undefined ? ` · line ${ed.line + 1}` : ''}
                      </span>
                    )}
                  </li>
                );
              })}
              {onRename && <li><button className="link" onClick={onRename}>Change my name…</button></li>}
            </ul>
          )}
          {panel === 'share' && (
            <div className="share">
              <label>Session link — everyone uses this one</label>
              <div className="row"><input readOnly value={musicianLink} /><button className="btn" onClick={() => copy(inviteText(state.name, musicianLink), 'Copied: link only')}>Copy link</button></div>
              {isEditor && state.hasPasscode && passcode && (
                <button className="btn primary" onClick={() => copy(inviteText(state.name, musicianLink, passcode), 'Copied: link and passcode')}>🔑 Copy link + passcode</button>
              )}
              <p className="muted small">{state.hasPasscode ? <>Joining needs the session passcode. Once inside, everyone can switch between <b>View</b> and <b>Edit</b> at the top.</> : <>Anyone with this link can view. Set a passcode below if you want to require one to join and allow editing.</>}</p>
              {msLeft !== null && (
                <p className={'small ' + (ending ? 'error' : 'muted')}>
                  Created {agoText(clock - state.createdAt)} · deleted after {ttlDays} days unused.<br />
                  Time left: <b>{timeLeft(msLeft)}</b>. Any change restarts it.
                </p>
              )}
              {isEditor && (
                <>
                  <label className="check-row small" title="When on, people can search for this session on the home page by its name or owner name. Editing still needs the passcode.">
                    <input type="checkbox" checked={!!state.listed} onChange={e => {
                      const on = e.target.checked;
                      conn.request({ t: 'setListed', listed: on }).then(() => setToast(on ? 'Now findable in search' : 'Hidden from search'), (x: Error) => setToast(x.message));
                    }} />
                    <span>Allow finding this session by name</span>
                  </label>
                  {state.listed && (
                    <form className="row" onSubmit={e => {
                      e.preventDefault();
                      conn.request({ t: 'setOwner', ownerName: ownerIn }).then(() => setToast(ownerIn.trim() ? 'Owner name saved for search' : 'Owner name cleared'), (x: Error) => setToast(x.message));
                    }}>
                      <input value={ownerIn} onChange={e => setOwnerIn(e.target.value)} placeholder="Owner name (for search, e.g. Alvin)" aria-label="Owner name for search" />
                      <button type="submit" className="btn sm" disabled={ownerIn.trim() === (state.ownerName ?? '')}>Save</button>
                    </form>
                  )}
                  <label>Session passcode</label>
                  {state.hasPasscode
                    ? <p className="small">{passcode ? <>Current passcode: <b className="passcode">{passcode}</b></> : 'A passcode is set.'}</p>
                    : <p className="muted small">No passcode yet — anyone with the link can view, and only you can edit.</p>}
                  {isEditor && (
                    <div className="row">
                      <input value={passIn} placeholder={state.hasPasscode ? 'New passcode' : 'Choose a passcode'} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                        onChange={e => { setPassIn(e.target.value); setPassErr(''); }} />
                      <button className="btn" onClick={() => setPassIn(suggestPasscode())} title="Suggest a random one">🎲</button>
                      <button className="btn primary" disabled={!passIn.trim()} onClick={async () => {
                        try { const p = checkPasscode(passIn); await conn.setPasscode(p); onPasscode?.(p); setPassIn(''); setPassErr(''); setToast('Passcode saved. Others in the room need to enter it again.'); }
                        catch (e) { setPassErr((e as Error).message); }
                      }}>Set</button>
                    </div>
                  )}
                  {isEditor && state.hasPasscode && <button className="link small" onClick={async () => { try { await conn.setPasscode(''); onPasscode?.(''); setToast('Passcode removed — anyone with the link can view'); } catch (e) { setPassErr((e as Error).message); } }}>Remove passcode (open view-only link)</button>}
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
              <button onClick={() => downloadSetlist(state, mine, actingAsViewer ? prefs.spelling : undefined, actingAsViewer ? prefs.respell : undefined)} disabled={!setlist.length}>Whole setlist (.pro)</button>
              <button onClick={() => item && downloadSong(item, semis, viewerSpelling, viewerRespell)} disabled={!item}>This song (.pro)</button>
              <button onClick={() => { closePanel(); setPrintOpen(true); }} disabled={!setlist.length}>Save as PDF…</button>
              {isEditor && <hr />}
              {isEditor && <button className="danger" onClick={() => { if (ask('Close this session for everyone? Song sheets stored in it will be deleted.')) conn.closeRoom().catch(e => setToast(e.message)); }}>Close session…</button>}
            </div>
          )}
        </div>
        </>
      )}

      <div className={'room-body' + (prefs.hideList ? ' no-list' : '')}>
        {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
        <aside className={'setlist' + (drawer ? ' open' : '')} inert={compact && !drawer ? true : undefined}>
          <div className="setlist-head">
            <h4>Setlist</h4>
            {canMutate && <button className="btn primary sm" onClick={() => setDialog({})}>+ Add songs</button>}
          </div>
          {!setlist.length && <p className="muted small pad">{canMutate ? 'Add songs by pasting a sheet or dropping files.' : 'The leader has not added any songs yet.'}</p>}
          <ol ref={listRef}>
            {setlist.map((s, i) => (
              <li
                key={s.id}
                className={
                  (s.id === shownId ? 'on ' : '') + (dragId === s.id ? 'dragging ' : '') +
                  (dragId && dropAt === i ? 'drop-before ' : '') + (dragId && dropAt === setlist.length && i === setlist.length - 1 ? 'drop-after' : '')
                }
              >
                {canMutate && (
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
                  <span className="num">{i + 1}</span>
                  <span className="t">{s.title}</span>
                  {editorsBySong.get(s.id)?.map(r => (
                    <span key={r.cid} className="setlist-edit-dot" style={{ background: r.color }} title={`${r.name} is editing`} aria-label={`${r.name} is editing`} />
                  ))}
                  <span className="k">{s.kind === 'note' ? '📝' : s.officialKey ?? s.originalKey}</span>
                </button>
                {canMutate && (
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

        <main className="stage" {...(liveView && !drawMode ? { onClick: liveTap, onPointerDown: liveDown, onPointerUp: liveUp } : {})}>
          {isEditor && editing && editSong ? (
            <>
              <div className="edit-top" role="toolbar" aria-label="Editing" style={conflict ? { flexWrap: 'wrap' } : undefined}>
                <button className="btn sm" disabled={!undoable} onClick={undoEdit} title="Undo the last change">↶ Undo</button>
                <span className="et-info muted small" role="status">
                  {undoMsg ? <b className="et-undo">{undoMsg}</b>
                    : compact ? (officialKey ? `Key ${keyLabel}` : 'Changes save instantly') : <>Editing{officialKey ? ` in ${keyLabel}` : ''}: changes save instantly for everyone. Bar lines show where each {bpb}-beat bar ends.</>}
                </span>
                <button className="btn sm primary" onClick={stopEditing}>Done</button>
                {conflict && (
                  <div role="alert" style={{ flexBasis: '100%', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingTop: 6, borderTop: '1px solid var(--warn, #d97706)' }}>
                    <span className="small grow"><b>Conflict:</b> someone else changed this song while you were editing.</span>
                    <button className="btn sm" onClick={useTheirVersion}>Use their version</button>
                    <button className="btn sm primary" onClick={keepMyVersion}>Keep mine (overwrite)</button>
                  </div>
                )}
              </div>
              <SongDetails key={item!.id} isNote={isNote} song={editSong} songKey={officialKey} open={!compact}
                onPatch={p => commit({ ...editSong, ...p }, p.title ? { title: p.title } : {})} onKey={setSongKey} />
              {remoteBanner(item!.id)}
              <SongSheet
                song={inView!}
                now={now}
                hidden={hidden}
                remoteFocus={remoteFocusFor(item!.id)}
                tools={isBilingual(editSong) && langPick}
                edit={{
                  bpb, fallback: chordBeats, sel,
                  onChord: (line, seg) => {
                    if (extendTo(line)) return;
                    setSel({ kind: 'chord', line, seg });
                    setAltTab(false);
                  },
                  onAltChord: (line, seg) => {
                    if (extendTo(line)) return;
                    setSel({ kind: 'chord', line, seg });
                    setAltTab(true);
                  },
                  onAdd: (line, at) => { if (extendTo(line)) return; setSel({ kind: 'add', line, at }); setAltTab(false); },
                  onLine: (line, extend) => {
                    if (extendTo(line, extend)) return;
                    setSel(s => (s?.kind === 'line' && s.line === line && s.to === undefined ? null : { kind: 'line', line }));
                  },
                  onText: (line, at) => { if (!extendTo(line)) setSel({ kind: 'text', line, at }); },
                  onTextSave: saveText,
                  onTextSplit: splitText,
                  onTextCancel: () => setSel(null),
                  onDeleteLine: deleteOneLine,
                  onMoveChord: chordMove,
                  onSectionMove: sectionMove,
                  onSectionDuplicate: sectionDuplicate,
                  onSectionDelete: sectionDelete,
                  onAddSection: at => setAddSec({ at }),
                  onAddLineEnd: () => {
                    const at = editSong.lines.length;
                    afterUpdate.current = { kind: 'text', line: at, fresh: true };
                    setSel(null);
                    commit(insertLine(editSong, at, { type: 'lyric', segments: [{ chord: null, text: 'New line' }] }));
                  },
                }}
                onOpenGrid={openGridN}
              />
              {sel && sel.kind !== 'text' && <EditPanel
                key={sel ? `${sel.kind}-${sel.line}-${sel.kind === 'chord' ? sel.seg : sel.kind === 'add' ? `${sel.at}-${sel.afterSeg ?? ''}` : ''}` : 'none'}
                sel={sel}
                song={inView!}
                bpb={bpb}
                fallback={chordBeats}
                onSetChord={editSetChord}
                onSetAlt={editSetAlt}
                onAddAlt={editAddAlt}
                altTab={altTab}
                onAltTab={setAltTab}
                onAddAfter={editAddAfter}
                onBeats={b => sel?.kind === 'chord' && commit(setBeatsAt(editSong, sel.line, sel.seg, b, chordBeats))}
                onRemove={() => { if (sel?.kind === 'chord') { commit(removeChordAt(editSong, sel.line, sel.seg)); setSel(null); } }}
                onShift={editShift}
                onNudge={editNudge}
                onGap={editGap}
                gapCount={sel?.kind === 'chord' ? extraGapBefore(editSong.lines[sel.line], sel.seg) : 0}
                canGapLess={sel?.kind === 'chord' && chordGap(editSong, sel.line, sel.seg, -1, chordBeats) !== editSong}
                canSpaceLine={(() => {
                  if (!sel || (sel.kind !== 'chord' && sel.kind !== 'line')) return false;
                  const lo = sel.kind === 'line' ? Math.min(sel.line, sel.to ?? sel.line) : sel.line;
                  const hi = sel.kind === 'line' ? Math.max(sel.line, sel.to ?? sel.line) : sel.line;
                  for (let i = lo; i <= hi; i++) {
                    const l = editSong.lines[i];
                    if (l?.type === 'lyric' && chordSegs(l).length >= 2) return true;
                  }
                  return false;
                })()}
                canSpaceLineLess={(() => {
                  if (!sel || (sel.kind !== 'chord' && sel.kind !== 'line')) return false;
                  const lo = sel.kind === 'line' ? Math.min(sel.line, sel.to ?? sel.line) : sel.line;
                  const hi = sel.kind === 'line' ? Math.max(sel.line, sel.to ?? sel.line) : sel.line;
                  for (let i = lo; i <= hi; i++) if (spaceLine(editSong, i, -1, chordBeats) !== editSong) return true;
                  return false;
                })()}
                onSpaceLine={editSpaceLine}
                compact={compact}
                onClose={() => setSel(null)}
                onMoveLine={dir => {
                  if (!picked || sel?.kind !== 'line') return;
                  // past the neighbouring line, or past both lines of the neighbouring pair
                  const beside = dir < 0 ? picked.lo - 1 : picked.hi + 1;
                  if (beside < 0 || beside >= editSong.lines.length) return;
                  const [a, b] = unit(beside), steps = b - a + 1;
                  let next = editSong;
                  for (let n = 0; n < steps; n++) next = moveLines(next, picked.lo + dir * n, picked.hi + dir * n, dir);
                  commit(next);
                  const single = sel.to === undefined;
                  setSel({ kind: 'line', line: (single ? sel.line : picked.lo) + dir * steps, to: single ? undefined : picked.hi + dir * steps });
                }}
                onDeleteLine={() => {
                  if (!picked) return;
                  if (picked.hi === picked.lo || (hidden.size && unit(picked.lo)[1] === picked.hi)) { deleteOneLine(picked.lo); return; }
                  commit(deleteLines(editSong, picked.lo, picked.hi));
                  setSel(null);
                  removed(`${picked.hi - picked.lo + 1} lines deleted`);
                }}
                onMakeSection={kind => {
                  if (!picked) return;
                  const r = makeSection(editSong, picked.lo, picked.hi, nextSectionLabel(editSong, kind)); // verses get the next number
                  if (r.line < 0) return;
                  commit(r.song);
                  setSel(null);
                }}
                canBreak={sel?.kind === 'chord' && (() => { const b = chordBreak(editSong, sel.line, sel.seg); return splitWithPartner(editSong, sel.line, b.pos, b.k, chordBeats).line >= 0; })()}
                onBreak={breakAtChord}
                canBreakAt={sel?.kind === 'add' && sel.at > 0 && splitWithPartner(editSong, sel.line, sel.at, null, chordBeats).line >= 0}
                onBreakAt={() => { breakAtSpot(); }}
                canJoinAbove={joinAbove() !== null}
                onJoinAbove={() => {
                  const start = joinAbove();
                  if (start === null) return;
                  afterUpdate.current = { kind: 'line', line: start };
                  setSel(null);
                  commit(joinWithNext(editSong, start, chordBeats));
                }}
                canJoin={sel?.kind === 'line' && !sel.to && canJoinNext(editSong, sel.line)}
                onJoin={() => {
                  if (sel?.kind !== 'line') return;
                  commit(joinWithNext(editSong, sel.line, chordBeats));
                  setSel({ kind: 'line', line: sel.line });
                }}
                playing={playing}
                onPlayFrom={() => { if (playing) stopPlay(); else if (picked) void play(timelineFrom(timeline, picked.lo)); }}
                onSelectMore={() => setSel(s => (s?.kind === 'line' ? { ...s, more: !s.more } : s))}
                onCopyLines={() => {
                  if (!picked) return;
                  commit(copyLines(editSong, picked.lo, picked.hi));
                  const n = picked.hi - picked.lo + 1;
                  setSel({ kind: 'line', line: picked.lo + n, to: n > 1 ? picked.hi + n : undefined });
                }}
                onInsert={kind => {
                  const at = picked ? picked.hi + 1 : sel ? sel.line + 1 : editSong.lines.length;
                  const line = kind === 'blank' ? { type: 'empty' as const } : { type: 'lyric' as const, segments: [{ chord: null, text: 'New line' }] };
                  afterUpdate.current = kind === 'lyric' ? { kind: 'text', line: at, fresh: true } : { kind: 'line', line: at };
                  setSel(null);
                  commit(insertLine(editSong, at, line));
                }}
                onAddSection={() => setAddSec({})}
              />}
              {addSec && <SectionPicker places={placesFor(editSong, addSec.at, sel ? sel.line : null)} onPick={pickSection} onClose={() => setAddSec(false)}
                more={sectionBlocks(editSong).filter(b => b.label).map(b => ({ label: `after “${b.label}”`, at: b.end }))} />}
              {gridEdit && (() => {
                const cur = editSong.lines[gridEdit.line];
                const fresh = newGrid(gridEdit.kind ?? 'instrumental', asTimeSig(editSong.time));
                const g = !gridEdit.isNew && cur?.type === 'grid' ? transposeGrid(cur.grid, viewShift, preferFlats(shown?.key)) : gridEdit.label ? { ...fresh, label: gridEdit.label } : fresh;
                return <GridEditor key={gridEdit.line + (gridEdit.isNew ? 'n' : 'e')} initial={g} isNew={gridEdit.isNew}
                  onSave={saveGrid} onDelete={gridEdit.isNew ? undefined : deleteGrid} confirmDelete={false} onCancel={() => setGridEdit(null)} />;
              })()}
            </>
          ) : shown ? (
            <div className={'multi' + (columns.length > 1 ? ' on' : '') + (prefs.layout === 'four' ? ' four' : '')} style={{ ['--n' as any]: columns.length }}>
              {columns.map((x, n) => (
                <div className={'col' + (x.current ? ' cur' : '')} data-song={n} key={x.it.id}
                  onClick={() => !x.current && pick(x.it.id)}>
                  {!liveView && remoteBanner(x.it.id)}
                  {x.current && noteOpen && (
                    <div className="my-note-box" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
                      <div className="my-note-head">
                        <b className="small">My note <span className="muted">(only you see this)</span></b>
                        <button className="btn sm" onClick={() => setNoteOpen(false)} aria-label="Close note">Done</button>
                      </div>
                      <textarea value={curMyNote} onChange={e => setCurMyNote(e.target.value)} placeholder="Quick reminder for this song (e.g. capo 2, slow down on bridge, tag 2×)…" aria-label="My personal note for this song" />
                    </div>
                  )}
                  {x.current && !noteOpen && curMyNote && (
                    <button className="my-note-chip" onClick={e => { e.stopPropagation(); setNoteOpen(true); }} onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()} title="Tap to edit your personal note">
                      <NoteIcon /> {curMyNote}
                    </button>
                  )}
                  <div className={x.current ? 'ink-host' : undefined}
                    style={x.current && drawMode && (inkView.scale !== 1 || inkView.x || inkView.y) ? { transform: `translate(${inkView.x}px, ${inkView.y}px) scale(${inkView.scale})`, transformOrigin: '0 0' } : undefined}>
                    <div className="sheet-flow">
                      <SongSheet song={x.song} now={x.current ? now : null}
                        remoteFocus={!liveView && !x.bilingual ? remoteFocusFor(x.it.id) : undefined}
                        marked={x.current ? mark : null} onMark={x.current && !liveView && !drawMode && !isNote ? tapLine : undefined}
                        onPlayMarked={() => { if (mark !== null) void play(timelineFrom(timeline, mark)); }} tools={x.current && x.bilingual && langPick} />
                      {x.it.note && !x.song.note && <div className="note">{x.it.note}</div>}
                    </div>
                    {x.current && (
                      <InkOverlay strokes={curInk} active={drawMode} tool={inkTool} erasing={inkToolId === 'eraser'} view={inkView} onView={setInkView} onAdd={addStroke} onErase={eraseStroke} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : <div className="empty-stage muted">{isEditor ? 'Add a song to get started.' : 'Waiting for the leader…'}</div>}
        </main>
      </div>
      {drawMode && !editing && item && (
        <InkBar toolId={inkToolId} onTool={setInkToolId} canUndo={curInk.length > 0} onUndo={undoStroke}
          canClear={curInk.length > 0} onClear={clearStrokes}
          zoomed={inkView.scale > 1.05 || Math.abs(inkView.x) > 5 || Math.abs(inkView.y) > 5}
          onResetView={() => setInkView({ x: 0, y: 0, scale: 1 })}
          onDone={() => setDrawMode(false)} />
      )}

      {!liveView && !compact && (
        <footer className="controls">
          <button className="btn" disabled={!canPrev} onClick={() => go(-1)}>‹ Prev</button>
          <button className="btn" disabled={!canNext} onClick={() => go(1)}>Next ›</button>
        </footer>
      )}

      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}

      {printOpen && (
        <PrintDialog
          setlist={setlist}
          currentId={shownId}
          transpose={mine}
          spelling={actingAsViewer ? prefs.spelling : undefined}
          respell={actingAsViewer ? prefs.respell : undefined}
          lang={prefs.lang}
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

/** The session's name in the header. Editors click it to change it: Enter or clicking away saves, Esc keeps the old one. */
function SessionName({ name, canRename, onRename }: { name: string; canRename: boolean; onRename: (name: string) => void }) {
  const [typing, setTyping] = useState(false);
  const cancelled = useRef(false);
  if (!canRename) return <b>{name}</b>;
  if (!typing) {
    return (
      <button type="button" className="name-btn" title="Rename the session" onClick={() => { cancelled.current = false; setTyping(true); }}>
        <b>{name}</b><span className="name-pen" aria-hidden>✎</span>
      </button>
    );
  }
  return (
    <input className="name-in" autoFocus defaultValue={name} maxLength={120} aria-label="Session name"
      onFocus={e => e.currentTarget.select()}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') cancelled.current = true;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
      onBlur={e => {
        const next = e.currentTarget.value.trim();
        setTyping(false);
        if (!cancelled.current && next && next !== name) onRename(next);
      }} />
  );
}
