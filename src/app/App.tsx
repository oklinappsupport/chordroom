import { ErrorBoundary } from './ErrorBoundary';
import { useEffect, useMemo, useState } from 'react';
import { canEdit, checkPasscode, suggestPasscode, type SearchResult } from '../shared/room';
import { DemoConnection, LiveConnection, type RoomConnection } from './connection';
import { DEMO_SEED } from './demoSongs';
import { AdminView } from './AdminView';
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

  if (location.hash === '#/admin') return <AdminView onBack={() => { location.hash = ''; }} />;
  if (location.hash === '#/help') return <Help onBack={() => { if (helpFromApp) { helpFromApp = false; history.back(); } else location.hash = ''; }} />;
  if (!route) return <Home name={name} setName={setName} />;
  // Everyone confirms their name the first time they open a session, even if this device remembers one.
  if (!name || !store.get(`wr:named:${route.roomId}`)) {
    return <NameGate roomId={route.roomId} initial={name} isOwner={!!route.key || !!store.get(`wr:leader:${route.roomId}`)} onDone={(n, pass) => {
      store.set('wr:name', n); store.set(`wr:named:${route.roomId}`, true);
      if (pass) store.set(`wr:pass:${route.roomId}`, pass);
      setName(n); bump(x => x + 1);
    }} />;
  }
  return <Room key={route.roomId} roomId={route.roomId} name={name} urlKey={route.key}
    onRename={() => { store.remove(`wr:named:${route.roomId}`); bump(x => x + 1); }}
    onPasscode={p => { if (p) store.set(`wr:pass:${route.roomId}`, p); else store.remove(`wr:pass:${route.roomId}`); bump(x => x + 1); }} />;
}

function Room({ roomId, name, urlKey, onRename, onPasscode }: { roomId: string; name: string; urlKey: string | null; onRename: () => void; onPasscode: (p: string) => void }) {
  const leaderKey = urlKey ?? store.get<string>(`wr:leader:${roomId}`);
  const passcode = store.get<string>(`wr:pass:${roomId}`);
  const [tries, setTries] = useState(0);
  const conn: RoomConnection = useMemo(
    () => (DEMO ? new DemoConnection(roomId, name, 'owner') : new LiveConnection(roomId, name, leaderKey, leaderKey ? null : passcode)),
    [roomId, name, leaderKey, leaderKey ? null : passcode, leaderKey ? 0 : tries], // the owner key wins; `tries` makes re-entering the same (refused) passcode connect again
  );
  useEffect(() => () => conn.close(), [conn]);
  useEffect(() => {
    const unsub = conn.subscribe(s => {
      if (s.state) rememberRoom({ id: roomId, name: s.state.name, date: s.state.date, leader: canEdit(s.me?.role), at: Date.now(), demo: DEMO });
      if (s.denied && !s.deniedRetry) store.remove(`wr:pass:${roomId}`); // a refused passcode is not worth remembering (but one the limiter did not check may still be right)
      if (s.status === 'closed') { store.remove(`wr:pass:${roomId}`); forgetRoom(roomId); store.remove(`wr:leader:${roomId}`); store.remove(`wr:tr:${roomId}`); }
    });
    return unsub;
  }, [conn, roomId]);
  const leave = () => { location.hash = ''; };
  return <ErrorBoundary onLeave={leave}><RoomView roomId={roomId} conn={conn} leaderKey={leaderKey} demo={DEMO} onLeave={leave} onRename={onRename} onPasscode={p => { setTries(t => t + 1); onPasscode(p); }} passcode={passcode} /></ErrorBoundary>;
}

function NameGate({ roomId, initial, isOwner, onDone }: { roomId: string; initial: string; isOwner: boolean; onDone: (n: string, pass?: string) => void }) {
  const [n, setN] = useState(initial);
  const [needsPass, setNeedsPass] = useState<boolean | null>(DEMO || isOwner ? false : null);
  const [pass, setPass] = useState(() => store.get<string>(`wr:pass:${roomId}`) ?? '');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (DEMO || isOwner) return;
    let dead = false;
    fetch(`/api/rooms/${roomId}/state`).then(r => (r.ok ? r.json() : null)).then((d: { hasPasscode?: boolean } | null) => {
      if (!dead && d) setNeedsPass(!!d.hasPasscode);
    }).catch(() => {});
    return () => { dead = true; };
  }, [roomId, isOwner]);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!n.trim()) return;
    if (!isOwner && (needsPass === true || pass.trim())) {
      try { checkPasscode(pass); } catch (x) { setErr((x as Error).message); return; }
      onDone(n.trim(), pass.trim());
    } else onDone(n.trim());
  }
  return (
    <form className="center-card" onSubmit={submit}>
      <h2>Join session</h2>
      <label>Your name<input autoFocus onFocus={e => e.currentTarget.select()} value={n} onChange={e => setN(e.target.value)} placeholder="e.g. Grace – keys" /></label>
      {isOwner ? <p className="muted small">You created this session on this device, so you can edit.</p> : needsPass !== false && (
        <>
          <label>Session passcode{needsPass === null ? ' (if required)' : ''}
            <input value={pass} onChange={e => { setPass(e.target.value); setErr(''); }} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Ask the session owner" />
          </label>
          <p className="muted small">You can switch between <b>View</b> and <b>Edit</b> at the top once inside.</p>
          {err && <p className="error" role="alert">{err}</p>}
        </>
      )}
      <button className="btn primary" disabled={!n.trim() || (!isOwner && needsPass === true && !pass.trim())}>Join</button>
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
  const [listed, setListed] = useState(false);
  const [join, setJoin] = useState('');
  const [query, setQuery] = useState('');
  const [searchedQuery, setSearchedQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [passcode, setPasscode] = useState(() => suggestPasscode());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [, setTick] = useState(0); // re-read the recent list after a delete
  const recent = recentRooms().filter(r => !!r.demo === DEMO);
  const [theme, toggleTheme] = useTheme();

  /** Leader (with the key on this device): delete the session for everyone. Otherwise: just forget it here. */
  async function removeRecent(r: RecentRoom) {
    setErr(null);
    const key = store.get<string>(`wr:leader:${r.id}`);
    const pass = store.get<string>(`wr:pass:${r.id}`);
    if (r.leader && (key || pass)) {
      if (!ask(`Delete “${r.name}” for everyone? Its songs are removed and the link stops working. This can’t be undone.`)) return;
      if (DEMO) { DemoConnection.memory.delete(r.id); store.remove(`wr:demo:${r.id}`); }
      else {
        try {
          const res = await fetch(`/api/rooms/${r.id}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, passcode: pass }) });
          if (!res.ok && res.status !== 404) throw new Error('Could not delete the session — try again');
        } catch (e) { setErr((e as Error).message); return; }
      }
      store.remove(`wr:leader:${r.id}`); store.remove(`wr:pass:${r.id}`);
    } else if (!ask(`Remove “${r.name}” from this list? The session itself stays open for everyone else.`)) return;
    forgetRoom(r.id);
    setTick(t => t + 1);
  }

  async function create(seed = false) {
    setErr(null);
    if (!name.trim()) { setErr('Enter your name first'); return; }
    store.set('wr:name', name.trim());
    let pass = '';
    if (passcode.trim()) { try { pass = checkPasscode(passcode); } catch (e) { setErr((e as Error).message); return; } }
    if (DEMO) {
      const id = DemoConnection.create(seed ? 'Demo – Jam Session' : title, date, seed ? DEMO_SEED : [], { ownerName: name.trim(), listed });
      store.set(`wr:named:${id}`, true);
      location.hash = `#/r/${id}`;
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: title, date, passcode: pass, ownerName: name.trim(), listed }) });
      if (!res.ok) { const j = (await res.json().catch(() => ({}))) as { error?: string }; throw new Error(j.error ?? 'Could not create the session'); }
      const { id, leaderKey } = (await res.json()) as { id: string; leaderKey: string };
      store.set(`wr:leader:${id}`, leaderKey);
      if (pass) store.set(`wr:pass:${id}`, pass);
      store.set(`wr:named:${id}`, true);
      location.hash = `#/r/${id}`;
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  function doJoin() {
    const m = /([a-z0-9]{8,})\/?(?:\?k=([a-z0-9]+))?\s*$/.exec(join.trim());
    if (!m) { setErr('Paste the session link you were sent'); return; }
    location.hash = `#/r/${m[1]}${m[2] ? `?k=${m[2]}` : ''}`;
  }

  async function doSearch(e?: React.FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    setSearchErr(null);
    if (q.length < 2) { setSearchErr('Enter at least 2 characters to search'); return; }
    setSearchedQuery(q);
    if (DEMO) { setSearchResults(DemoConnection.search(q)); return; }
    setSearching(true);
    try {
      const res = await fetch(`/api/rooms/search?q=${encodeURIComponent(q)}`);
      const j = (await res.json().catch(() => ({}))) as { rooms?: SearchResult[]; error?: string };
      if (!res.ok) throw new Error(j.error ?? 'Could not search sessions');
      setSearchResults(j.rooms ?? []);
    } catch (x) {
      setSearchErr((x as Error).message);
      setSearchResults(null);
    } finally { setSearching(false); }
  }

  return (
    <div className="home">
      <button className="btn icon theme-btn" aria-label="Toggle theme" title={theme === 'dark' ? 'Switch to white background' : 'Switch to dark background'} onClick={toggleTheme}>{theme === 'dark' ? '☀' : '☾'}</button>
      <div className="brand">
        <div className="logo">♪</div>
        <div>
          <h1>ChordRoom</h1>
          <p className="muted">Shared chord sheets for your band or worship team. Free, no sign-up, nothing to install.</p>
        </div>
      </div>
      <div className="how">
        <ol aria-label="How it works">
          <li><b>Start a session</b> and paste in your songs.</li>
          <li><b>Share one link</b> with your team.</li>
          <li><b>Play together</b>: chord and lyric changes show up for everyone.</li>
        </ol>
        <a className="btn sm how-tour" href="#/help">▶ Watch how it works</a>
      </div>
      {DEMO && (
        <div className="demo-banner">
          <b>Preview build.</b> Sessions here live only in this browser — open a session in a second tab to see leader changes sync. The deployed version syncs across devices through Cloudflare.
          <button className="btn primary sm" onClick={() => { const owner = name.trim() || 'Leader'; if (!name.trim()) setName(owner); store.set('wr:name', owner); const id = DemoConnection.create('Demo – Jam Session', today(), DEMO_SEED, { ownerName: owner, listed }); store.set(`wr:named:${id}`, true); location.hash = `#/r/${id}`; }}>Open demo session</button>
        </div>
      )}
      <div className="home-grid">
        <section className="card">
          <h3>Start a session</h3>
          <label>Your name<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Daniel – leader" /></label>
          <label>Session<input value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label>Date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
          <label>Session passcode
            <input value={passcode} onChange={e => setPasscode(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <span className="muted small">Required to join (both viewing and editing). Everyone can switch between View and Edit at the top. Leave empty to let anyone with the link view (only you can edit).</span>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={listed} onChange={e => setListed(e.target.checked)} />
            <span>Allow finding this session by name</span>
          </label>
          <button className="btn primary" disabled={busy} onClick={() => create()}>{busy ? 'Creating…' : 'Create session'}</button>
        </section>
        <section className="card">
          <h3>Join a session</h3>
          <label>Session link<input value={join} onChange={e => setJoin(e.target.value)} placeholder="Paste the session link" /></label>
          <button className="btn" onClick={doJoin}>Join</button>
          <h4 className="mt">Find a session</h4>
          <form className="row search-form" onSubmit={e => void doSearch(e)}>
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Session or owner name" aria-label="Search sessions by name or owner" />
            <button type="submit" className="btn" disabled={searching}>{searching ? '…' : 'Search'}</button>
          </form>
          {searchErr && <p className="small error" role="alert">{searchErr}</p>}
          {searchResults !== null && (
            searchResults.length ? (
              <ul className="recent search-results">
                {searchResults.map(r => (
                  <li key={r.id}>
                    <a href={`#/r/${r.id}`}>{r.name}</a>
                    <span className="muted small right">{[r.ownerName, r.date, `${r.songs} song${r.songs === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="muted small">No listed sessions matched “{searchedQuery}”. Private sessions still need their link.</p>
          )}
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
      {err && <p className="error" role="alert">{err}</p>}
      <p className="muted small foot">Sessions are deleted automatically after 7 days without activity. Keep your own copies of your song files.</p>
      <p className="muted small foot">Piano sound: Salamander Grand Piano by Alexander Holm, licensed CC BY 3.0 (creativecommons.org/licenses/by/3.0).</p>
    </div>
  );
}
