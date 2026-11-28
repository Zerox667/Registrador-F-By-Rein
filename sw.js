/**
 * Service Worker de Bóveda VE - Modo 100% Cache-First Offline
 * Sirve la aplicación, estilos y motor OCR al instante desde la caché local sin esperar red.
 */
const CACHE_NAME = 'boveda-ve-pwa-v8';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
];

const RATE_HOSTS = [
  'bcv.today',
  'rates.dolarvzla.com',
  'cdn.jsdelivr.net'
];

function isRateRequest(url) {
  return RATE_HOSTS.some((host) => url.hostname.includes(host)) && url.pathname.includes('rate');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        CORE_ASSETS.map(async (url) => {
          try {
            const req = new Request(url, { mode: url.startsWith('http') ? 'cors' : 'same-origin' });
            const res = await fetch(req);
            if (res && (res.ok || res.type === 'opaque')) {
              await cache.put(url, res);
            }
          } catch (_) {
            try {
              const resNoCors = await fetch(url, { mode: 'no-cors' });
              if (resNoCors) await cache.put(url, resNoCors);
            } catch (__) {}
          }
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Las consultas de tasa BCV van directo a red y nunca se guardan en caché offline
  if (isRateRequest(url)) {
    event.respondWith(
      fetch(event.request).catch(() => new Response('{}', {
        status: 503,
        headers: { 'Content-Type': 'application/json' }
      }))
    );
    return;
  }

  // Navegación principal: devolver desde caché al instante y actualizar en segundo plano
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cachedPage) => {
        const networkUpdate = fetch(event.request)
          .then((netRes) => {
            if (netRes && netRes.status === 200) {
              const copy = netRes.clone();
              caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy));
            }
            return netRes;
          })
          .catch(() => cachedPage);

        return cachedPage || networkUpdate;
      })
    );
    return;
  }

  // Recursos estáticos, Tailwind y Tesseract: Cache-First con actualización en segundo plano
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseClone);
            });
          }
          return networkResponse;
        })
        .catch(() => null);

      return cached || fetchPromise || new Response('', { status: 503, statusText: 'Offline' });
    })
  );
});
