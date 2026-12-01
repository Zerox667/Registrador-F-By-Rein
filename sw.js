/* Bóveda VE — Service Worker v2.0.1
 * Fix: CACHE_VERSION definido + limpieza de caches legacy "undefined-*"
 */
const CACHE_VERSION = 'boveda-ve-pwa-v10';        // ← bump aquí cuando cambies HTML/JS
const CACHE_STATIC  = `${CACHE_VERSION}-static`;
const CACHE_RUNTIME = `${CACHE_VERSION}-runtime`;

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATIC).then((cache) => {
      return Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' }))
            .catch((err) => console.warn('[SW] No se pudo precachear:', url, err.message))
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => {
            // Purga cualquier cache nuestro que NO sea el actual
            const isOurs = k.startsWith('boveda-ve-') || k.startsWith('undefined-');
            const isCurrent = k === CACHE_STATIC || k === CACHE_RUNTIME;
            return isOurs && !isCurrent;
          })
          .map((k) => {
            console.log('[SW] Purgando cache viejo:', k);
            return caches.delete(k);
          })
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  const isRateApi =
    url.hostname.includes('bcv.today') ||
    url.hostname.includes('dolarvzla.com') ||
    url.hostname.includes('grupoclip') ||
    url.pathname.includes('/bcv/');

  if (isRateApi) {
    event.respondWith(
      fetch(request).catch(() =>
        new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
      )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;

      return fetch(request).then((response) => {
        const isCacheable =
          response && response.status === 200 &&
          (response.type === 'basic' || response.type === 'cors') &&
          (url.origin === self.location.origin ||
            url.hostname.includes('tailwindcss.com') ||
            url.hostname.includes('jsdelivr.net') ||
            url.hostname.includes('unpkg.com') ||
            url.hostname.includes('tessdata'));

        if (isCacheable) {
          const clone = response.clone();
          caches.open(CACHE_RUNTIME).then((cache) => cache.put(request, clone)).catch(() => {});
        }
        return response;
      }).catch(() => {
        if (request.mode === 'navigate') {
          return caches.match('./index.html')
            .then((r) => r || new Response('App no cacheada aún. Abre con conexión al menos una vez.', {
              status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            }));
        }
        return new Response('', { status: 503, statusText: 'Offline' });
      });
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
