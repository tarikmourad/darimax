/* MASKAN — Service worker (shell de l'app, réseau d'abord, secours hors-ligne) */
const CACHE = 'maskan-v16';
const CORE = [
  '/', '/index.html', '/css/app.css?v=3', '/js/api.js?v=3', '/js/app.js?v=3',
  '/manifest.webmanifest',
  '/icons/icon-72.png', '/icons/icon-96.png', '/icons/icon-144.png',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith('/api')) return; // jamais de cache sur l'API
  if (e.request.method !== 'GET') return;

  // Stratégie : network-first pour le shell (toujours à jour), cache en secours.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && url.origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(e.request).then((hit) => hit || caches.match('/index.html'))
      )
  );
});
