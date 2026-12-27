// Offline support. The app files are fetched from the network first, so updates arrive as soon as they are published;
// the cached copy is used only when there is no connection. Requests to other sites (weather, recognition models) are left alone.
const CACHE = 'closet-v6';
const FILES = ['./', './index.html', './travel.html', './themes.css', './cutout.js', './label.js', './warmth.js',
  './fonts/gfs-didot-greek.woff2', './fonts/gfs-didot-latin.woff2', './fonts/commissioner-greek.woff2', './fonts/commissioner-latin.woff2', './fonts/comfortaa-greek.woff2', './fonts/comfortaa-latin.woff2',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('closet-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (new URL(req.url).pathname.includes('/models/')) return; // cutout.js keeps its own copy of the model
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, {ignoreSearch: true}).then(r => r || caches.match('./index.html')))
  );
});
