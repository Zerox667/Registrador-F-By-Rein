/* Bóveda VE — Service Worker v2.0.0
 * Estrategia:
 *  - App shell (HTML, manifest, iconos, CDNs): cache-first
 *  - Tasa BCV: network-first con fallback silencioso
 *  - Navegación: cache-first con fallback al index
 */
const CACHE_NAME = 'boveda-ve-pwa-v9';
const CACHE_STATIC  = `${CACHE_VERSION}-static`;
const CACHE_RUNTIME = `${CACHE_VERSION}-runtime`;

// Recursos que SIEMPRE deben estar offline desde la primera carga
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
];

// ---- INSTALL: precachear app shell ----
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATIC).then((cache) => {
      // Uno por uno: si un CDN falla, no se aborta todo el install
      return Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' }))
            .catch((err) => console.warn('[SW] No se pudo precachear:', url, err.message))
        )
      );
    }).then(() => self.skipWaiting())
  );
});

// ---- ACTIVATE: limpiar caches viejos ----
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('boveda-ve-') && k !== CACHE_STATIC && k !== CACHE_RUNTIME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ---- FETCH ----
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1) APIs de tasa BCV → network-first (siempre datos frescos, con fallback)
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

  // 2) Todo lo demás → cache-first con relleno dinámico
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;

      return fetch(request).then((response) => {
        // Cachear dinámicamente respuestas válidas (mismo origen o CDNs conocidos)
        const isCacheable =
          response &&
          response.status === 200 &&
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
        // Fallback offline para navegación (abrir la app sin red)
        if (request.mode === 'navigate') {
          return caches.match('./index.html')
            .then((r) => r || caches.match('./RegisVdeep.html'))
            .then((r) => r || new Response('App no cacheada aún. Abre con conexión al menos una vez.', {
              status: 200,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            }));
        }
        return new Response('', { status: 503, statusText: 'Offline' });
      });
    })
  );
});

// ---- Mensajes desde la app (opcional: forzar update) ----
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
