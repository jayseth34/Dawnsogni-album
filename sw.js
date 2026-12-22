/* Dawn Sogni — offline app.
   - Pages: network first, the saved copy when offline (so a new deploy shows up straight away).
   - The whole built app (BUILD, filled in at deploy by scripts/sw-precache.mjs), fonts, icons:
     saved on the first visit, served from the phone.
   - content.json: network first, the saved copy when offline (any ?v= query).
   - Cover images in media/: served from the phone, refreshed in the background.
   - Downloaded songs, covers and song videos ("ds-audio", saved by the app's Download button)
     are served from the phone, including the byte-range requests audio/video players make. */
const BUILD = ["assets/apple-touch-icon.png","assets/ds-logo-dark.png","assets/ds-logo-sm.png","assets/fonts/oswald-500.woff2","assets/fonts/oswald-700.woff2","assets/fonts/outfit-300.woff2","assets/fonts/outfit-400.woff2","assets/fonts/outfit-500.woff2","assets/fonts/outfit-600.woff2","assets/fonts/outfit-700.woff2","assets/fonts/syne-700.woff2","assets/fonts/syne-800.woff2","assets/icon-192.png","assets/icon-512.png","assets/icon-maskable-512.png","assets/site-bg.webp","chunk-2VYG3QIH.js","chunk-7CGTOI24.js","chunk-H2CRRKFB.js","chunk-MOPSPCOH.js","chunk-NNTZ2LPC.js","chunk-OQNLR4ON.js","chunk-SLGYJPML.js","main-5ZP5ADMR.js","styles-SXKIHQI2.css"]; /* @build */
const VERSION = '1e67186e83'; /* @version */
const SHELL = 'ds-shell-' + VERSION, MEDIA = 'ds-img-v2', DOWNLOADS = 'ds-audio';
const PRECACHE = ['./', 'index.html', 'manifest.webmanifest', 'content.json', ...BUILD];

self.addEventListener('install', (e) => {
  // add files one by one so a single missing file can't stop the rest being saved
  e.waitUntil(caches.open(SHELL).then((c) => Promise.all(PRECACHE.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => (k.startsWith('ds-shell-') && k !== SHELL) || (k.startsWith('ds-img-') && k !== MEDIA)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const networkFirst = async (req, key, opts) => {
  const c = await caches.open(SHELL);
  try { const r = await fetch(req); if (r.ok) c.put(key || req, r.clone()); return r; }
  catch { return (await c.match(key || req, opts)) || (await caches.match(key || req, opts)) || (await c.match('index.html')) || Response.error(); }
};
const cacheFirst = async (req, name) => {
  const hit = await caches.match(req);
  if (hit) return hit;
  const r = await fetch(req); if (r.ok) (await caches.open(name)).put(req, r.clone()); return r;
};
const staleWhileRevalidate = async (req) => {
  const c = await caches.open(MEDIA), hit = (await c.match(req)) || (await caches.match(req));
  const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit || Response.error());
  return hit || net;
};
// a downloaded song/video, sliced to the byte range the player asked for
const fromDownloads = async (req) => {
  const hit = await (await caches.open(DOWNLOADS)).match(req.url, { ignoreSearch: true });
  if (!hit) return fetch(req);
  const range = req.headers.get('range');
  if (!range) return hit;
  const blob = await hit.blob(), size = blob.size, m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  let start = m[1] ? +m[1] : 0, end = m[2] ? +m[2] : size - 1;
  if (!m[1] && m[2]) { start = Math.max(0, size - +m[2]); end = size - 1; }
  end = Math.min(end, size - 1);
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(blob.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': hit.headers.get('Content-Type') || blob.type || 'application/octet-stream',
    'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const p = url.pathname;
  if (/\/media\/[^/]+\.(m4a|mp3|aac|wav|ogg|mp4|webm|mov)$/i.test(p)) return e.respondWith(fromDownloads(req));
  if (req.headers.has('range')) return;
  if (req.mode === 'navigate') return e.respondWith(networkFirst(req, 'index.html'));
  if (p.endsWith('/content.json')) return e.respondWith(networkFirst(req, 'content.json', { ignoreSearch: true }));
  if (/\/media\/[^/]+\.(jpe?g|png|webp|gif)$/i.test(p)) return e.respondWith(staleWhileRevalidate(req));
  if (/\/(chunk|main|polyfills|styles)-[A-Z0-9]{8}\.(js|css)$/.test(p) || /\/assets\//.test(p) || /\/(media|lyricsync)\.js$/.test(p) || p.endsWith('/manifest.webmanifest'))
    return e.respondWith(cacheFirst(req, SHELL));
});
