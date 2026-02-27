// =============================================
// Service Worker — Galeri PICIV (Smart Cache)
// =============================================

const CACHE_VERSION = 'v1';
const STATIC_CACHE = `piciv-static-${CACHE_VERSION}`;
const DYNAMIC_CACHE = `piciv-dynamic-${CACHE_VERSION}`;
const IMAGE_CACHE = `piciv-images-${CACHE_VERSION}`;

// Assets to pre-cache on install
const PRE_CACHE_ASSETS = [
    '/',
    '/offline',
    '/static/manifest.json',
    '/static/icon-192.png',
    '/static/icon-512.png'
];

// Max items in dynamic caches to prevent unlimited growth
const IMAGE_CACHE_LIMIT = 100;
const DYNAMIC_CACHE_LIMIT = 50;

// ---- Helpers ----

function trimCache(cacheName, maxItems) {
    caches.open(cacheName).then(cache => {
        cache.keys().then(keys => {
            if (keys.length > maxItems) {
                // Delete oldest entries (FIFO)
                cache.delete(keys[0]).then(() => trimCache(cacheName, maxItems));
            }
        });
    });
}

function isImageRequest(url) {
    return url.pathname.startsWith('/images/') ||
           /\.(png|jpg|jpeg|gif|webp|svg|ico)(\?.*)?$/i.test(url.pathname);
}

function isNavigationOrPage(request, url) {
    return request.mode === 'navigate' ||
           request.headers.get('accept')?.includes('text/html') ||
           url.pathname === '/' ||
           url.pathname.startsWith('/work/');
}

function isCDNRequest(url) {
    return url.origin !== self.location.origin;
}

// ---- Install ----

self.addEventListener('install', event => {
    console.log('[SW] Installing...');
    event.waitUntil(
        caches.open(STATIC_CACHE)
            .then(cache => {
                console.log('[SW] Pre-caching app shell');
                return cache.addAll(PRE_CACHE_ASSETS);
            })
            .then(() => self.skipWaiting())
    );
});

// ---- Activate ----

self.addEventListener('activate', event => {
    console.log('[SW] Activating...');
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames
                    .filter(name => {
                        // Delete old version caches
                        return name.startsWith('piciv-') &&
                               name !== STATIC_CACHE &&
                               name !== DYNAMIC_CACHE &&
                               name !== IMAGE_CACHE;
                    })
                    .map(name => {
                        console.log('[SW] Deleting old cache:', name);
                        return caches.delete(name);
                    })
            );
        }).then(() => self.clients.claim())
    );
});

// ---- Fetch ----

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);

    // Only handle GET requests
    if (event.request.method !== 'GET') return;

    // --- Strategy 1: Cache First for Images ---
    if (isImageRequest(url)) {
        event.respondWith(cacheFirst(event.request, IMAGE_CACHE, IMAGE_CACHE_LIMIT));
        return;
    }

    // --- Strategy 2: Cache First for CDN (Tailwind etc.) ---
    if (isCDNRequest(url)) {
        event.respondWith(cacheFirst(event.request, STATIC_CACHE));
        return;
    }

    // --- Strategy 3: Network First for HTML pages ---
    if (isNavigationOrPage(event.request, url)) {
        event.respondWith(networkFirst(event.request));
        return;
    }

    // --- Strategy 4: Stale While Revalidate for other static assets ---
    event.respondWith(staleWhileRevalidate(event.request));
});

// ---- Caching Strategies ----

/**
 * Cache First: Try cache, fallback to network, then store in cache.
 * Best for: images and CDN assets that rarely change.
 */
async function cacheFirst(request, cacheName, limit) {
    const cached = await caches.match(request);
    if (cached) {
        return cached;
    }

    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(cacheName);
            cache.put(request, response.clone());
            if (limit) trimCache(cacheName, limit);
        }
        return response;
    } catch (err) {
        // If image fails, return a transparent pixel
        if (isImageRequest(new URL(request.url))) {
            return new Response(
                '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
                { headers: { 'Content-Type': 'image/svg+xml' } }
            );
        }
        return new Response('Offline', { status: 503 });
    }
}

/**
 * Network First: Try network, fallback to cache, then offline page.
 * Best for: HTML pages that may update frequently.
 */
async function networkFirst(request) {
    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(DYNAMIC_CACHE);
            cache.put(request, response.clone());
            trimCache(DYNAMIC_CACHE, DYNAMIC_CACHE_LIMIT);
        }
        return response;
    } catch (err) {
        const cached = await caches.match(request);
        if (cached) return cached;

        // Fallback to offline page
        const offlinePage = await caches.match('/offline');
        if (offlinePage) return offlinePage;

        return new Response('Offline', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' }
        });
    }
}

/**
 * Stale While Revalidate: Return cache immediately, update in background.
 * Best for: CSS, JS, fonts — fast load with eventual freshness.
 */
async function staleWhileRevalidate(request) {
    const cache = await caches.open(STATIC_CACHE);
    const cached = await cache.match(request);

    const fetchPromise = fetch(request).then(response => {
        if (response.ok) {
            cache.put(request, response.clone());
        }
        return response;
    }).catch(() => cached);

    return cached || fetchPromise;
}
