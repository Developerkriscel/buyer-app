/* Buyer Connect Service Worker
 *
 * Manages versioned app-shell caching and safe in-place PWA updates:
 * - Never intercepts or caches /api/ or /uploads/ requests.
 * - Never touches localStorage, sessionStorage, or IndexedDB (user accounts, tokens, offline DB stay intact).
 * - Cleans up only superseded "bc-shell-*" caches after activation.
 * - Supports postMessage commands from UpdateService: GET_VERSION, SKIP_WAITING, APPLY_UPDATE.
 */

const CACHE_PREFIX = 'bc-shell-';
let ACTIVE_VERSION = '0.2.1';
const SHELL_CORE = [
  './',
  './index.html',
  './version.json',
  './manifest.webmanifest',
  './favicon.png',
  './assets/brand/apple-touch-icon.png',
  './assets/brand/kkonnect-icon-192.png'
];

function cacheNameFor(version) {
  return `${CACHE_PREFIX}${version}`;
}

async function readServerVersion() {
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const info = await readServerVersion();
      if (info?.version) ACTIVE_VERSION = info.version;
      const cache = await caches.open(cacheNameFor(ACTIVE_VERSION));
      await Promise.allSettled(SHELL_CORE.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const info = await readServerVersion();
      if (info?.version) ACTIVE_VERSION = info.version;
      const currentCache = cacheNameFor(ACTIVE_VERSION);
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== currentCache)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        client.postMessage({ type: 'SW_ACTIVATED', version: ACTIVE_VERSION });
      }
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API calls, release downloads, or uploaded customer/admin media.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

  // Always check the network first for version.json and navigations so updates are seen immediately.
  if (url.pathname.endsWith('/version.json') || req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(cacheNameFor(ACTIVE_VERSION)).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  // Static app assets: cache-first with background refresh.
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(cacheNameFor(ACTIVE_VERSION)).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  const port = event.ports && event.ports[0];

  if (data.type === 'GET_VERSION') {
    port?.postMessage({ version: ACTIVE_VERSION });
    return;
  }

  if (data.type === 'SKIP_WAITING') {
    event.waitUntil(
      self.skipWaiting().then(() => port?.postMessage({ ok: true, version: ACTIVE_VERSION }))
    );
    return;
  }

  if (data.type === 'APPLY_UPDATE') {
    const targetVersion = String(data.targetVersion || ACTIVE_VERSION);
    event.waitUntil(
      (async () => {
        try {
          // Warm the new versioned cache with fresh copies of the app shell while reporting progress.
          const newCacheName = cacheNameFor(targetVersion);
          const cache = await caches.open(newCacheName);
          const urls = [...SHELL_CORE];
          let done = 0;
          for (const url of urls) {
            try {
              const res = await fetch(url, { cache: 'reload' });
              if (res.ok) await cache.put(url, res);
            } catch {
              // Skip optional assets that aren't present on dev server.
            }
            done++;
            port?.postMessage({ type: 'PROGRESS', percent: Math.round((done / urls.length) * 100), done, total: urls.length });
          }

          // Delete only previous bc-shell-* caches. Never touch IndexedDB or localStorage.
          ACTIVE_VERSION = targetVersion;
          const keys = await caches.keys();
          await Promise.all(
            keys
              .filter((key) => key.startsWith(CACHE_PREFIX) && key !== newCacheName)
              .map((key) => caches.delete(key))
          );

          await self.skipWaiting();
          await self.clients.claim();
          port?.postMessage({ type: 'DONE', ok: true, version: targetVersion });
        } catch (err) {
          port?.postMessage({ type: 'ERROR', error: err?.message || 'Failed to update app cache.' });
        }
      })()
    );
  }
});
