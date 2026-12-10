// Keeps the app itself on the device, so the page opens with no signal. It never stores songs or answers /api requests:
// the saved copy of the last session is kept by the page (see connection.ts).
const SHELL = 'chordroom-shell-';
const SOUNDS = 'chordroom-sounds';

const hash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

/** The page loaded fine: keep it, and the scripts and styles it names, for the next time there is no signal. */
async function keepShell(res) {
  const html = await res.text();
  const files = [...new Set([...html.matchAll(/["'](\/assets\/[^"'?#]+)["']/g)].map(m => m[1]))];
  const name = SHELL + hash(files.join());
  if (await caches.has(name)) return;
  const cache = await caches.open(name);
  await cache.put('/', new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  await Promise.all(files.map(f => cache.add(f).catch(() => {})));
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
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/samples/')) {
    e.respondWith(
      caches.match(req).then(hit => hit ?? fetch(req).then(async res => {
        if (res.ok) {
          const into = url.pathname.startsWith('/samples/') ? SOUNDS : (await caches.keys()).filter(k => k.startsWith(SHELL)).pop();
          if (into) e.waitUntil(caches.open(into).then(c => c.put(req, res.clone())));
        }
        return res;
      })),
    );
  }
});
