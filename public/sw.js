// Keeps the app itself on the device, so the page opens with no signal. It never stores songs or answers /api requests:
// the saved copy of the last session is kept by the page (see connection.ts).
const SHELL = 'chordroom-shell-';
const SOUNDS = 'chordroom-sounds';
const EXTRA = ['/reload-once.js', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];
let activeShell = null;

const hash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

/** The page loaded fine: keep it, and the scripts and styles it names, for the next time there is no signal. */
async function keepShell(res) {
  const html = await res.text();
  const files = [...new Set([...EXTRA, ...[...html.matchAll(/["'](\/assets\/[^"'?#]+)["']/g)].map(m => m[1])])];
  const name = SHELL + hash(files.join());
  const cache = await caches.open(name);
  activeShell = name;
  const expected = ['/', ...files];
  const matches = await Promise.all(expected.map(f => cache.match(f)));
  if (matches.every(Boolean)) {
    for (const k of await caches.keys()) if (k.startsWith(SHELL) && k !== name) await caches.delete(k);
    return;
  }
  if (!matches[0]) {
    const headers = new Headers(res.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    if (!headers.has('content-type')) headers.set('content-type', 'text/html; charset=utf-8');
    await cache.put('/', new Response(html, { status: res.status, statusText: res.statusText, headers }));
  }
  await Promise.all(files.filter((_, i) => !matches[i + 1]).map(f => cache.add(f).catch(() => {})));
  for (const k of await caches.keys()) if (k.startsWith(SHELL) && k !== name) await caches.delete(k);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => { if (res.ok) e.waitUntil(keepShell(res.clone()).catch(() => {})); return res; })
        .catch(async () => (await caches.match('/')) ?? Response.error()),
    );
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/samples/') || EXTRA.includes(url.pathname)) {
    e.respondWith(
      caches.match(req).then(hit => hit ?? fetch(req).then(res => {
        if (res.ok) {
          const copy = res.clone();
          e.waitUntil((async () => {
            if (url.pathname.startsWith('/samples/')) {
              const c = await caches.open(SOUNDS);
              await c.put(req, copy);
              return;
            }
            const shellKeys = (await caches.keys()).filter(k => k.startsWith(SHELL));
            const into = activeShell && shellKeys.includes(activeShell) ? activeShell : shellKeys[shellKeys.length - 1];
            if (!into || !(await caches.has(into))) return;
            const c = await caches.open(into);
            await c.put(req, copy);
          })().catch(() => {}));
        }
        return res;
      })),
    );
  }
});
