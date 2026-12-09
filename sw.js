/* Dawn Sogni — offline app shell.
   - Pages: network first, the saved copy when offline (so a new deploy shows up straight away).
   - Built files (hashed names), fonts, icons: saved once, served from the phone.
   - content.json: network first, the saved copy when offline.
   - Cover images in media/: served from the phone, refreshed in the background.
   - Audio and video are never touched here (downloads use their own "ds-audio" store; streaming needs range requests). */
const SHELL = 'ds-shell-v1', MEDIA = 'ds-img-v1';
const PRECACHE = ['./', 'index.html', 'manifest.webmanifest', 'assets/icon-192.png', 'assets/ds-logo-dark.png',
  'assets/fonts/outfit-400.woff2', 'assets/fonts/outfit-500.woff2', 'assets/fonts/outfit-600.woff2', 'assets/fonts/syne-800.woff2'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => (k.startsWith('ds-shell-') && k !== SHELL) || (k.startsWith('ds-img-') && k !== MEDIA)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const networkFirst = async (req, key) => {
  const c = await caches.open(SHELL);
  try { const r = await fetch(req); if (r.ok) c.put(key || req, r.clone()); return r; }
  catch { return (await c.match(key || req)) || (await c.match('index.html')) || Response.error(); }
};
const cacheFirst = async (req, name) => {
  const c = await caches.open(name), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r;
};
const staleWhileRevalidate = async (req) => {
  const c = await caches.open(MEDIA), hit = await c.match(req);
  const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
  return hit || net;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const p = url.pathname;
  if (req.mode === 'navigate') return e.respondWith(networkFirst(req, 'index.html'));
  if (p.endsWith('/content.json')) return e.respondWith(networkFirst(req));
  if (/\/media\/[^/]+\.(jpe?g|png|webp|gif)$/i.test(p)) return e.respondWith(staleWhileRevalidate(req));
  if (/\/(chunk|main|polyfills|styles)-[A-Z0-9]{8}\.(js|css)$/.test(p) || /\/assets\//.test(p) || p.endsWith('/manifest.webmanifest'))
    return e.respondWith(cacheFirst(req, SHELL));
});
