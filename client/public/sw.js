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
                    if (cacheName.startsWith('trellis-') && cacheName !== 'trellis-v1')
                        return caches.delete(cacheName)
                })
            )
        })
    )
})

self.addEventListener('fetch', (e) => {
    // Don't cache Vite assets; let the network handle them
    const assetPattern = e.request.url.match(/\.(\d+)\.\w+(\?.*)?$/);
    if (assetPattern && e.request.url.includes('/assets/')) {
        return fetch(e.request);
    }

    e.respondWith(
        caches.match(e.request).then((response) => {
            if (response) {
                // Serve from cache only if response is OK
                if (response.ok) {
                    return response;
                }
            }
            return fetch(e.request);
        })
    );
});