// localStorage wrapper that never throws (private mode, sandboxed iframes, quota).
const mem = new Map<string, string>();

export const store = {
  get<T>(key: string): T | null {
    try {
      const v = localStorage.getItem(key);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      const v = mem.get(key);
      return v ? (JSON.parse(v) as T) : null;
    }
  },
  set(key: string, value: unknown) {
    const v = JSON.stringify(value);
    try { localStorage.setItem(key, v); } catch { mem.set(key, v); }
  },
  remove(key: string) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
    mem.delete(key);
  },
};

export interface RecentRoom { id: string; name: string; date?: string; leader: boolean; at: number; demo?: boolean }

export function rememberRoom(r: RecentRoom) {
  const list = (store.get<RecentRoom[]>('wr:recent') ?? []).filter(x => x.id !== r.id);
  list.unshift(r);
  store.set('wr:recent', list.slice(0, 12));
}

export function recentRooms(): RecentRoom[] {
  return store.get<RecentRoom[]>('wr:recent') ?? [];
}

export function forgetRoom(id: string) {
  store.set('wr:recent', recentRooms().filter(r => r.id !== id));
}
