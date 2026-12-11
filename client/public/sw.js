const CACHE_NAME = 'trellis-v2';

// Dev/Vite module requests must never be cached, otherwise code changes never show up
const isUncacheable = (url) => (
    url.includes('/assets/') ||
    url.includes('/src/') ||
    url.includes('/@vite') ||
    url.includes('/@react-refresh') ||
    url.includes('/node_modules/') ||
    url.includes('?t=') ||
    url.includes('?import')
);

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(['/', '/index.html']))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName.startsWith('trellis-') && cacheName !== CACHE_NAME) {
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    if (e.request.method !== 'GET' || isUncacheable(e.request.url)) {
        return;
    }

    // Network first so new builds are picked up; cache is only an offline fallback
    e.respondWith(
        fetch(e.request)
            .then((response) => {
                if (response && response.ok && new URL(e.request.url).origin === self.location.origin) {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy));
                }
                return response;
            })
            .catch(() => caches.match(e.request).then((cached) => cached || Response.error()))
    );
});
