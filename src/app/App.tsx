import { ErrorBoundary } from './ErrorBoundary';
import { useEffect, useMemo, useState } from 'react';
import { DemoConnection, LiveConnection, type RoomConnection } from './connection';
import { DEMO_SEED } from './demoSongs';
import { Help } from './Help';
import { RoomView } from './RoomView';
import { forgetRoom, recentRooms, rememberRoom, store, type RecentRoom } from './storage';
import { ask } from './util';
import { useTheme } from './theme';

export const DEMO = import.meta.env.MODE === 'preview';

function parseHash() {
  const m = /^#\/r\/([a-z0-9]+)(?:\?k=([a-z0-9]+))?/.exec(location.hash);
  return m ? { roomId: m[1], key: m[2] ?? null } : null;
}

/** True when #/help was reached from another page of this app in this tab, so Back can return there (e.g. to the room). */
let helpFromApp = false;

function useRoute() {
  const [route, setRoute] = useState(parseHash);
  const [, bump] = useState(0);
  useEffect(() => {
    const on = (e: HashChangeEvent) => {
      if (location.hash === '#/help') helpFromApp = !e.oldURL.endsWith('#/help');
      setRoute(parseHash()); bump(n => n + 1);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function App() {
  const route = useRoute();
  const [, bump] = useState(0);
  const [name, setName] = useState<string>(() => store.get<string>('wr:name') ?? '');

  // A leader link carries ?k=…; remember the key on this device and hide it from the address bar.
  useEffect(() => {
    if (route?.key) {
      store.set(`wr:leader:${route.roomId}`, route.key);
      history.replaceState(null, '', `#/r/${route.roomId}`);
    }
  }, [route]);

  if (location.hash === '#/help') return <Help onBack={() => { if (helpFromApp) { helpFromApp = false; history.back(); } else location.hash = ''; }} />;
  if (!route) return <Home name={name} setName={setName} />;
  // Everyone confirms their name the first time they open a session, even if this device remembers one.
  if (!name || !store.get(`wr:named:${route.roomId}`)) {
    return <NameGate initial={name} onDone={n => { store.set('wr:name', n); store.set(`wr:named:${route.roomId}`, true); setName(n); bump(x => x + 1); }} />;
  }
  return <Room key={route.roomId} roomId={route.roomId} name={name} urlKey={route.key}
    onRename={() => { store.remove(`wr:named:${route.roomId}`); bump(x => x + 1); }} />;
}

function Room({ roomId, name, urlKey, onRename }: { roomId: string; name: string; urlKey: string | null; onRename: () => void }) {
  const leaderKey = urlKey ?? store.get<string>(`wr:leader:${roomId}`);
  const conn: RoomConnection = useMemo(
    () => (DEMO ? new DemoConnection(roomId, name, 'leader') : new LiveConnection(roomId, name, leaderKey)),
    [roomId, name, leaderKey],
  );
  useEffect(() => () => conn.close(), [conn]);
  useEffect(() => {
    const unsub = conn.subscribe(s => {
      if (s.state) rememberRoom({ id: roomId, name: s.state.name, date: s.state.date, leader: s.me?.role === 'leader', at: Date.now(), demo: DEMO });
      if (s.status === 'closed') { forgetRoom(roomId); store.remove(`wr:leader:${roomId}`); store.remove(`wr:tr:${roomId}`); }
    });
    return unsub;
  }, [conn, roomId]);
  const leave = () => { location.hash = ''; };
  return <ErrorBoundary onLeave={leave}><RoomView roomId={roomId} conn={conn} leaderKey={leaderKey} demo={DEMO} onLeave={leave} onRename={onRename} /></ErrorBoundary>;
}

function NameGate({ initial, onDone }: { initial: string; onDone: (n: string) => void }) {
  const [n, setN] = useState(initial);
  return (
    <form className="center-card" onSubmit={e => { e.preventDefault(); n.trim() && onDone(n.trim()); }}>
      <h2>Join session</h2>
      <label>Your name<input autoFocus onFocus={e => e.currentTarget.select()} value={n} onChange={e => setN(e.target.value)} placeholder="e.g. Grace – keys" /></label>
      <button className="btn primary" disabled={!n.trim()}>Join</button>
    </form>
  );
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function Home({ name, setName }: { name: string; setName: (n: string) => void }) {
  const [title, setTitle] = useState('Jam Session');
  const [date, setDate] = useState(today());
  const [join, setJoin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [, setTick] = useState(0); // re-read the recent list after a delete
  const recent = recentRooms().filter(r => !!r.demo === DEMO);
  const [theme, toggleTheme] = useTheme();

  /** Leader (with the key on this device): delete the session for everyone. Otherwise: just forget it here. */
  async function removeRecent(r: RecentRoom) {
    setErr(null);
    const key = store.get<string>(`wr:leader:${r.id}`);
    if (r.leader && key) {
      if (!ask(`Delete “${r.name}” for everyone? Its songs are removed and the link stops working. This can’t be undone.`)) return;
      if (DEMO) { DemoConnection.memory.delete(r.id); store.remove(`wr:demo:${r.id}`); }
      else {
        try {
          const res = await fetch(`/api/rooms/${r.id}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
          if (!res.ok && res.status !== 404) throw new Error('Could not delete the session — try again');
        } catch (e) { setErr((e as Error).message); return; }
      }
      store.remove(`wr:leader:${r.id}`);
    } else if (!ask(`Remove “${r.name}” from this list? The session itself stays open for everyone else.`)) return;
    forgetRoom(r.id);
    setTick(t => t + 1);
  }

  async function create(seed = false) {
    setErr(null);
    if (!name.trim()) { setErr('Enter your name first'); return; }
    store.set('wr:name', name.trim());
    if (DEMO) {
      const id = DemoConnection.create(seed ? 'Demo – Jam Session' : title, date, seed ? DEMO_SEED : []);
      store.set(`wr:named:${id}`, true);
      location.hash = `#/r/${id}`;
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: title, date }) });
      if (!res.ok) throw new Error('Could not create the session');
      const { id, leaderKey } = (await res.json()) as { id: string; leaderKey: string };
      store.set(`wr:leader:${id}`, leaderKey);
      store.set(`wr:named:${id}`, true);
      location.hash = `#/r/${id}`;
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  function doJoin() {
    const m = /([a-z0-9]{8,})(?:\?k=([a-z0-9]+))?\s*$/.exec(join.trim());
    if (!m) { setErr('Paste the session link you were sent'); return; }
    location.hash = `#/r/${m[1]}${m[2] ? `?k=${m[2]}` : ''}`;
  }

  return (
    <div className="home">
      <button className="btn icon theme-btn" aria-label="Toggle theme" title={theme === 'dark' ? 'Switch to white background' : 'Switch to dark background'} onClick={toggleTheme}>{theme === 'dark' ? '☀' : '☾'}</button>
      <div className="brand">
        <div className="logo">♪</div>
        <div>
          <h1>ChordRoom</h1>
          <p className="muted">One link for the whole team — the setlist, the sheets, the keys.</p>
        </div>
      </div>
      {DEMO && (
        <div className="demo-banner">
          <b>Preview build.</b> Sessions here live only in this browser — open a session in a second tab to see leader changes sync. The deployed version syncs across devices through Cloudflare.
          <button className="btn primary sm" onClick={() => { if (!name.trim()) setName('Leader'); store.set('wr:name', name.trim() || 'Leader'); const id = DemoConnection.create('Demo – Jam Session', today(), DEMO_SEED); store.set(`wr:named:${id}`, true); location.hash = `#/r/${id}`; }}>Open demo session</button>
        </div>
      )}
      <div className="home-grid">
        <section className="card">
          <h3>Start a session</h3>
          <label>Your name<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Daniel – leader" /></label>
          <label>Session<input value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label>Date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
          <button className="btn primary" disabled={busy} onClick={() => create()}>{busy ? 'Creating…' : 'Create session'}</button>
        </section>
        <section className="card">
          <h3>Join a session</h3>
          <label>Session link<input value={join} onChange={e => setJoin(e.target.value)} placeholder="Paste the link from your leader" /></label>
          <button className="btn" onClick={doJoin}>Join</button>
          {recent.length > 0 && (
            <>
              <h4 className="mt">Recent</h4>
              <ul className="recent">
                {recent.map(r => (
                  <li key={r.id}>
                    <a href={`#/r/${r.id}`}>{r.name}</a>
                    <span className="muted small grow right">{r.date ?? ''} {r.leader ? '· leader' : ''}</span>
                    <button
                      className="recent-del"
                      aria-label={r.leader ? `Delete ${r.name}` : `Remove ${r.name} from this list`}
                      title={r.leader ? 'Delete this session for everyone' : 'Remove from this list'}
                      onClick={() => removeRecent(r)}
                    >🗑</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
      {err && <p className="error">{err}</p>}
      <p className="muted small foot"><a href="#/help">New here? Read the quick tutorial</a></p>
      <p className="muted small foot">Sessions are deleted automatically after 14 days without activity. Keep your own copies of your song files.</p>
      <p className="muted small foot">Piano sound: Salamander Grand Piano by Alexander Holm, licensed CC BY 3.0 (creativecommons.org/licenses/by/3.0).</p>
    </div>
  );
}
