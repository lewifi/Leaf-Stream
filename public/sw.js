// Always prefers the live version; falls back to the last good copy when there is no signal.
const CACHE = 'leaf-creek';
const FILES = ['./', 'sim.js', 'render.js', 'leaf3d.js', 'scores.js', 'game.js', 'leaf.bin', 'leaf.webp', 'manifest.webmanifest', 'icon-32.png', 'icon-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
