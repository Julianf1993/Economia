const CACHE_PREFIX = 'finanzas-pwa-';
const SW_ASSET_VERSION = '2026-12-26-rendimiento2-v256';
const META_CACHE = 'finanzas-pwa-meta';
const META_KEY = './__sw_version__';
const APP_SHELL = [
  './',
  './index.html',
  './css/styles.css?v=256',
  './css/visual-enhancements.css?v=256',
  './js/core.js?v=256',
  './js/storage-sync.js?v=256',
  './js/ui-helpers.js?v=256',
  './js/resumen.js?v=256',
  './js/sueldo.js?v=256',
  './js/presupuesto.js?v=256',
  './js/nominas.js?v=256',
  './js/customization-backup.js?v=256',
  './js/simulador.js?v=256',
  './js/deudas.js?v=256',
  './js/ahorro.js?v=256',
  './js/calendario.js?v=256',
  './js/supermercados.js?v=256',
  './js/qr-code.js?v=256',
  './js/share.js?v=256',
  './js/app-lock.js?v=256',
  './js/app.js?v=256',
  './js/mejoras-v116.js?v=256',
  './js/asistente-v117.js?v=256',
  './js/mejoras-v123.js?v=256',
  './js/mejoras-v124.js?v=256',
  './js/mejoras-v125.js?v=256',
  './js/mejoras-v126.js?v=256',
  './js/mejoras-v127.js?v=256',
  './js/visual-enhancements.js?v=256',
  './js/visual-v155.js?v=256',
  './js/gestos-busqueda-v156.js?v=256',
  './js/calendario-clima-v159.js?v=256',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

function fnv1aHex(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function computeResponseVersionTag(resp) {
  try {
    const text = `${SW_ASSET_VERSION}\n${await resp.text()}`;
    if (self.crypto && self.crypto.subtle && typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(text);
      const digest = await self.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .slice(0, 6)
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return fnv1aHex(text);
  } catch (_) {
    return `${fnv1aHex(SW_ASSET_VERSION)}-${Date.now()}`;
  }
}

async function setActiveCacheName(cacheName) {
  try {
    const meta = await caches.open(META_CACHE);
    await meta.put(META_KEY, new Response(cacheName, { headers: { 'Content-Type': 'text/plain' } }));
  } catch (_) {}
}

async function getActiveCacheName() {
  try {
    const meta = await caches.open(META_CACHE);
    const hit = await meta.match(META_KEY);
    if (hit) {
      const val = (await hit.text()).trim();
      if (val && val.startsWith(CACHE_PREFIX)) return val;
    }
    const keys = await caches.keys();
    const existing = keys.find(k => k.startsWith(CACHE_PREFIX) && k !== META_CACHE);
    if (existing) return existing;
  } catch (_) {}
  return `${CACHE_PREFIX}initial-${fnv1aHex(SW_ASSET_VERSION)}`;
}

async function pruneOldCaches(keepCacheName) {
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k.startsWith(CACHE_PREFIX) && k !== META_CACHE && k !== keepCacheName)
        .map(k => caches.delete(k))
    );
  } catch (_) {}
}

/* Lote C: true solo si el precache quedó COMPLETO; incompleto = no activar ni podar el caché bueno anterior. */
async function populateShellCache(cacheName, preFetchedIndexResp = null) {
  const cache = await caches.open(cacheName);
  let complete = true;
  if (preFetchedIndexResp && preFetchedIndexResp.ok) {
    await Promise.all([
      cache.put('./index.html', preFetchedIndexResp.clone()),
      cache.put('./', preFetchedIndexResp.clone())
    ]);
  }
  const rest = preFetchedIndexResp
    ? APP_SHELL.filter(u => u !== './' && u !== './index.html')
    : APP_SHELL;

  await Promise.all(
    rest.map(url => {
      const isFreshCritical =
        url === './' ||
        url === './index.html' ||
        url === './manifest.webmanifest' ||
        url.startsWith('./css/') ||
        url.startsWith('./js/');
      return fetch(new Request(url, { cache: isFreshCritical ? 'no-store' : 'no-cache' }))
        .then(async resp => {
          if (resp && resp.ok) { await cache.put(url, resp); }
          else { complete = false; }
        })
        .catch(() => { complete = false; });
    })
  );
  return complete;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    let targetCache = `${CACHE_PREFIX}initial-${fnv1aHex(SW_ASSET_VERSION)}`;
    let indexResp = null;
    try {
      const fetched = await fetch(new Request('./index.html', { cache: 'no-store' }));
      if (fetched && fetched.ok) {
        indexResp = fetched;
        const tag = await computeResponseVersionTag(fetched.clone());
        targetCache = `${CACHE_PREFIX}${tag}`;
      }
    } catch (_) {}

    const complete = await populateShellCache(targetCache, indexResp);
    if (complete) {
      await setActiveCacheName(targetCache);
      await self.skipWaiting();
    } else {
      // v181: precache incompleto = no activar ni podar el caché bueno.
      await caches.delete(targetCache).catch(() => {});
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const activeName = await getActiveCacheName();
    await pruneOldCaches(activeName);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/__/')) return;

  const isNavigation = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  const isManifest = url.pathname.endsWith('/manifest.webmanifest') || url.pathname.endsWith('/manifest.json');

  if (isNavigation) {
    event.respondWith(
      Promise.race([
        fetch(req.url, { cache: 'no-store' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('nav-timeout')), 4000))
      ])
        .then(resp => {
          if (resp && resp.ok && resp.type === 'basic') {
            const bgCopy = resp.clone();
            event.waitUntil((async () => {
              try {
                const tag = await computeResponseVersionTag(bgCopy.clone());
                const nextCache = `${CACHE_PREFIX}${tag}`;
                const prevCache = await getActiveCacheName();
                if (nextCache !== prevCache) {
                  const complete = await populateShellCache(nextCache, bgCopy);
                  if (complete) {
                    await setActiveCacheName(nextCache);
                  await pruneOldCaches(nextCache);
                  } else {
                    await caches.delete(nextCache).catch(() => {});
                  }
                } else {
                  const cache = await caches.open(nextCache);
                  await Promise.all([
                    cache.put('./index.html', bgCopy.clone()),
                    cache.put('./', bgCopy)
                  ]);
                }
              } catch (_) {}
            })());
          }
          return resp;
        })
        .catch(async () => {
          const activeName = await getActiveCacheName();
          const cache = await caches.open(activeName);
          return (
            (await cache.match('./index.html')) ||
            (await cache.match('./')) ||
            (await caches.match('./index.html')) ||
            (await caches.match('./')) || Response.error()
          );
        })
    );
    return;
  }

  if (isManifest) {
    event.respondWith(
      Promise.race([
        fetch(req.url, { cache: 'no-store' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('nav-timeout')), 4000))
      ])
        .then(resp => {
          if (resp && resp.ok && resp.type === 'basic') {
            const copy = resp.clone();
            event.waitUntil((async () => {
              try {
                const activeName = await getActiveCacheName();
                const cache = await caches.open(activeName);
                await cache.put('./manifest.webmanifest', copy);
              } catch (_) {}
            })());
          }
          return resp;
        })
        .catch(async () => {
          const activeName = await getActiveCacheName();
          const cache = await caches.open(activeName);
          return (await cache.match('./manifest.webmanifest')) || (await caches.match('./manifest.webmanifest')) || Response.error();
        })
    );
    return;
  }

  if (url.pathname.endsWith('/js/asistente-v117.js')) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then(resp => {
          if (resp && resp.ok && resp.type === 'basic') {
            const copy = resp.clone();
            event.waitUntil((async () => {
              try {
                const activeName = await getActiveCacheName();
                const cache = await caches.open(activeName);
                await cache.put(req, copy);
              } catch (_) {}
            })());
          }
          return resp;
        })
        .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (await caches.match('./js/asistente-v117.js', { ignoreSearch: true })) || Response.error())
    );
    return;
  }

  event.respondWith((async () => {
    const activeName = await getActiveCacheName();
    const cache = await caches.open(activeName);
    const cached = (await cache.match(req)) || (await caches.match(req))
      || (await cache.match(req, { ignoreSearch: true }))
      || (await caches.match(req, { ignoreSearch: true }));
    /* v181: JS/CSS network-first. Cache-first servía código viejo con
       index nuevo (mezcla de versiones tras cada publicación) y la
       puerta de acceso podía quedar con handlers de otra versión.
       Sin red, cae al caché (ignoreSearch incluido). */
    const isCode = url.pathname.endsWith('.js') || url.pathname.endsWith('.css');
    const networkFetch = fetch(req, isCode ? { cache: 'no-store' } : undefined)
      .then(resp => {
        if (resp && resp.ok && resp.type === 'basic') {
          const copy = resp.clone();
          cache.put(req, copy).catch(() => {});
          return resp;
        }
        // v230: un 404/5xx transitorio de un JS (p. ej. core.js durante
        // la propagación) no debe dejar la app sin cloudState: se sirve
        // la copia en caché de ese archivo si existe.
        if (isCode && cached) return cached;
        return resp;
      })
      .catch(() => cached);
    return (isCode ? (await networkFetch) || cached : cached || (await networkFetch)) || Response.error();
  })());
});
