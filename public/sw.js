const CACHE_NAME = 'finanzas-pwa-v33';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(
        APP_SHELL.map(url => {
          const bypassHttp = url === './' || url === './index.html' || url === './manifest.webmanifest';
          return fetch(new Request(url, bypassHttp ? { cache: 'no-store' } : undefined))
            .then(resp => (resp && resp.ok ? cache.put(url, resp) : undefined))
            .catch(() => {});
        })
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/__/')) return;

  const isNavigation = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  const isManifest = url.pathname.endsWith('/manifest.webmanifest') || url.pathname.endsWith('/manifest.json');

  if (isNavigation || isManifest) {
    const cacheKey = isManifest ? './manifest.webmanifest' : './index.html';
    event.respondWith(
      fetch(req.url, { cache: 'no-store' })
        .then(resp => {
          if (resp && resp.ok && resp.type === 'basic') {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(cacheKey, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(cacheKey).then(hit => hit || (isNavigation ? caches.match('./') : undefined)))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(cached => {
      const networkFetch = fetch(req)
        .then(resp => {
          if (resp && resp.ok && resp.type === 'basic') {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
