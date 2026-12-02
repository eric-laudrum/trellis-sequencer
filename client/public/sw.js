self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open('trellis-v1').then((cache) => {
            return cache.addAll(['/', '/index.html']);
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName.startsWith('trellis-') && cacheName !== 'trellis-v1') {
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    // Non-GET requests and Vite assets are left entirely to the browser/network.
    if (e.request.method !== 'GET' || e.request.url.includes('/assets/')) {
        return;
    }

    e.respondWith(
        caches.match(e.request).then((cached) => {
            if (cached && cached.ok) {
                return cached;
            }
            // Drop non-OK cache entries and fall back to the network.
            return fetch(e.request).then((response) => {
                if (response && response.ok && new URL(e.request.url).origin === self.location.origin) {
                    const copy = response.clone();
                    caches.open('trellis-v1').then((cache) => cache.put(e.request, copy));
                }
                return response;
            });
        })
    );
});