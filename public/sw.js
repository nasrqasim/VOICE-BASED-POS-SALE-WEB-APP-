// ERP PWA Service Worker v1.0
// Offline-first: cache app shell, skip API routes

const CACHE_NAME = 'erp-v1';
const APP_SHELL = [
  '/',
  '/login',
  '/offline',
  '/manifest.json',
];

// Never cache these patterns
const NEVER_CACHE = [
  '/api/',
  '/backup',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_SHELL).catch(() => {
        // Non-critical: some shell pages may not be pre-cached
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Skip non-GET requests
  if (event.request.method !== 'GET') return;

  // Skip API routes - never cache financial data
  if (NEVER_CACHE.some((p) => url.pathname.startsWith(p))) return;

  // Skip cross-origin requests
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        // Return cached, but fetch fresh in background (stale-while-revalidate)
        fetch(event.request)
          .then((response) => {
            if (response && response.status === 200) {
              caches.open(CACHE_NAME).then((cache) => {
                cache.put(event.request, response);
              });
            }
          })
          .catch(() => {});
        return cached;
      }

      return fetch(event.request)
        .then((response) => {
          if (!response || response.status !== 200) return response;

          // Cache JS, CSS, fonts, images
          const ct = response.headers.get('content-type') || '';
          if (
            ct.includes('javascript') ||
            ct.includes('css') ||
            ct.includes('font') ||
            ct.includes('image')
          ) {
            const toCache = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, toCache);
            });
          }

          return response;
        })
        .catch(() => {
          // Offline fallback
          return caches.match('/offline') || new Response('Offline', { status: 503 });
        });
    })
  );
});
