const CACHE_PREFIX = 'finanzas-pwa-';
const SW_ASSET_VERSION = '2026-12-27-web-audit-v264-pwa-ux-v268-account-sync-v316';
const META_CACHE = 'finanzas-pwa-meta';
const META_KEY = './__sw_version__';
const APP_SHELL = [
  './',
  './index.html',
  './css/styles.css?v=316',
  './css/visual-enhancements.css?v=316',
  './js/core.js?v=316',
  './js/storage-sync.js?v=316',
  './js/ui-helpers.js?v=316',
  './js/resumen.js?v=316',
  './js/sueldo.js?v=316',
  './js/presupuesto.js?v=316',
  './js/nominas.js?v=316',
  './js/customization-backup.js?v=316',
  './js/simulador.js?v=316',
  './js/deudas.js?v=316',
  './js/ahorro.js?v=316',
  './js/calendario.js?v=316',
  './js/supermercados.js?v=316',
  './js/qr-code.js?v=316',
  './js/share.js?v=316',
  './js/app-lock.js?v=316',
  './js/app.js?v=316',
  './js/mejoras-v116.js?v=316',
  './js/asistente-v117.js?v=316',
  './js/mejoras-v123.js?v=316',
  './js/mejoras-v124.js?v=316',
  './js/mejoras-v125.js?v=316',
  './js/mejoras-v126.js?v=316',
  './js/mejoras-v127.js?v=316',
  './js/visual-enhancements.js?v=316',
  './js/visual-v155.js?v=316',
  './js/gestos-busqueda-v156.js?v=316',
  './js/calendario-clima-v159.js?v=316',
  './js/mejoras-v315.js?v=316',
  './js/mejoras-v316.js?v=316',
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

/* v261: fetch con timeout real (AbortController) y temporizador
   cancelado en cuanto la red responde; sin esto, en cobertura mala
   navegación/manifest/JS/CSS podían quedar colgados sin caer al caché. */
async function fetchWithTimeout(input, init, timeoutMs) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(input, controller ? { ...(init || {}), signal: controller.signal } : init);
  } finally {
    if (timer) clearTimeout(timer);
  }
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

/* v262: precache sin "todo o nada". Cada archivo se reintenta una
   vez y Promise.allSettled deja terminar al resto aunque uno falle
   por un microcorte. Solo un fallo CRÍTICO (index, manifest, CSS o
   JS) marca incompleto y evita activar/podar el caché bueno; un
   icono que falle no tira la actualización entera. */
function isCriticalShellUrl(url) {
  return url === './' || url === './index.html' ||
    url === './manifest.webmanifest' ||
    url.startsWith('./css/') || url.startsWith('./js/');
}
async function cacheShellAsset(cache, url) {
  const cacheMode = isCriticalShellUrl(url) ? 'no-store' : 'no-cache';
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetchWithTimeout(url, { cache: cacheMode }, 8000);
      if (!resp || !resp.ok) throw new Error(`HTTP ${resp ? resp.status : 'sin respuesta'}`);
      await cache.put(url, resp);
      return true;
    } catch (err) {
      lastError = err;
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 350));
    }
  }
  if (lastError) throw lastError;
  return false;
}
async function populateShellCache(cacheName, preFetchedIndexResp = null) {
  const cache = await caches.open(cacheName);
  let complete = true;
  if (preFetchedIndexResp && preFetchedIndexResp.ok) {
    const indexResults = await Promise.allSettled([
      cache.put('./index.html', preFetchedIndexResp.clone()),
      cache.put('./', preFetchedIndexResp.clone())
    ]);
    if (indexResults.some(r => r.status === 'rejected')) complete = false;
  }
  const rest = preFetchedIndexResp
    ? APP_SHELL.filter(u => u !== './' && u !== './index.html')
    : APP_SHELL;
  const results = await Promise.allSettled(rest.map(url => cacheShellAsset(cache, url)));
  results.forEach((result, i) => {
    if (result.status === 'rejected' && isCriticalShellUrl(rest[i])) complete = false;
  });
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
      fetchWithTimeout(req.url, { cache: 'no-store' }, 4000)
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
      fetchWithTimeout(req.url, { cache: 'no-store' }, 4000)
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

  /* v261: asistente-v117.js ya no tiene bloque propio; va por el
     camino común isCode (network-first, timeout si hay caché y
     fallback v230 ante 404/5xx transitorios). */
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
    /* v261: JS/CSS con copia en caché cortan a los 4 s y caen a esa
       copia; sin copia se espera a la red (mejor lento que roto). */
    const networkFetch = (isCode && cached
      ? fetchWithTimeout(req.url, { cache: 'no-store' }, 4000)
      : fetch(req, isCode ? { cache: 'no-store' } : undefined))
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
