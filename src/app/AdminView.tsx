import { useState } from 'react';

interface AdminRoom { id: string; name: string; createdAt: number; lastActivity: number; expiresAt: number; songs: number; hasPasscode: boolean }
interface AdminData { now: number; ttlHours: number; rooms: AdminRoom[] }

const ago = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min ago`;
  if (m < 2880) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};
const left = (ms: number) => {
  if (ms <= 0) return 'expired';
  const h = ms / 3600000;
  return h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`;
};

/** Owner-only overview of the sessions on this deployment. Needs the ADMIN_TOKEN secret (see DEPLOY.md). */
export function AdminView({ onBack }: { onBack: () => void }) {
  const [token, setToken] = useState(() => sessionStorage.getItem('wr:admin') ?? '');
  const [data, setData] = useState<AdminData | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function load(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/admin/rooms', { headers: { authorization: `Bearer ${token.trim()}` } });
      if (res.status === 404) throw new Error('Admin view is not switched on for this deployment (no ADMIN_TOKEN secret).');
      if (!res.ok) throw new Error(res.status === 401 ? 'Wrong admin token.' : 'Could not load.');
      setData((await res.json()) as AdminData);
      sessionStorage.setItem('wr:admin', token.trim());
    } catch (x) { setData(null); setErr((x as Error).message); } finally { setBusy(false); }
  }

  async function remove(r: AdminRoom) {
    if (!window.confirm(`Delete “${r.name}” (${r.id}) for everyone? Its songs are removed. This can’t be undone.`)) return;
    setErr('');
    const res = await fetch('/api/admin/rooms/delete', { method: 'POST', headers: { authorization: `Bearer ${token.trim()}`, 'content-type': 'application/json' }, body: JSON.stringify({ id: r.id }) });
    if (!res.ok) { setErr(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not delete.'); return; }
    await load();
  }

  const live = data?.rooms.filter(r => r.expiresAt > data.now) ?? [];
  return (
    <div className="home help">
      <p><button className="btn ghost" onClick={onBack}>← Back</button></p>
      <h1>Sessions overview</h1>
      <form className="row" onSubmit={load}>
        <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="Admin token" autoComplete="off" />
        <button className="btn primary" disabled={!token.trim() || busy}>{busy ? 'Loading…' : data ? 'Refresh' : 'Show'}</button>
      </form>
      {err && <p className="error">{err}</p>}
      {data && (
        <section className="card">
          <h3>{live.length} session{live.length === 1 ? '' : 's'} live</h3>
          <p className="muted small">A session is deleted {Math.round(data.ttlHours / 24)} days after its last activity. Ids are shortened; names are shown as the owner typed them.</p>
          <div className="admin-table">
            <table>
              <thead><tr><th>Session</th><th>Id</th><th>Songs</th><th>Editors</th><th>Last activity</th><th>Deleted in</th><th></th></tr></thead>
              <tbody>
                {data.rooms.map(r => (
                  <tr key={r.id + r.createdAt} className={r.expiresAt <= data.now ? 'muted' : ''}>
                    <td>{r.name}</td><td><code>{r.id}</code></td><td>{r.songs}</td><td>{r.hasPasscode ? 'passcode' : 'owner only'}</td>
                    <td>{ago(data.now - r.lastActivity)}</td><td>{left(r.expiresAt - data.now)}</td>
                    <td><button className="btn sm danger" onClick={() => remove(r)}>Delete</button></td>
                  </tr>
                ))}
                {!data.rooms.length && <tr><td colSpan={7} className="muted">No sessions right now.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
