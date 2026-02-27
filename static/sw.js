// =============================================
// Service Worker — Galeri PICIV (Selective Cache)
// Hanya cache gambar dari karya yang disukai!
// =============================================

const CACHE_VERSION = 'v2';
const STATIC_CACHE = `piciv-static-${CACHE_VERSION}`;
const DYNAMIC_CACHE = `piciv-dynamic-${CACHE_VERSION}`;
const LIKED_CACHE = `piciv-liked-${CACHE_VERSION}`;

// Assets to pre-cache on install
const PRE_CACHE_ASSETS = [
    '/',
    '/offline',
    '/static/manifest.json',
    '/static/icon-192.png',
    '/static/icon-512.png'
];

const DYNAMIC_CACHE_LIMIT = 30;

// Set of liked work titles (synced from page via postMessage)
let likedWorks = new Set();

// ---- Helpers ----

function trimCache(cacheName, maxItems) {
    caches.open(cacheName).then(cache => {
        cache.keys().then(keys => {
            if (keys.length > maxItems) {
                cache.delete(keys[0]).then(() => trimCache(cacheName, maxItems));
            }
        });
    });
}

function isImageRequest(url) {
    return url.pathname.startsWith('/images/');
}

function isLikedImage(url) {
    // URL pattern: /images/<work_title>/filename.ext
    const parts = url.pathname.split('/');
    // parts = ['', 'images', 'work_title', 'filename']
    if (parts.length >= 3) {
        const workTitle = decodeURIComponent(parts[2]);
        return likedWorks.has(workTitle);
    }
    return false;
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
    console.log('[SW] Installing v2 (selective cache)...');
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
                        return name.startsWith('piciv-') &&
                            name !== STATIC_CACHE &&
                            name !== DYNAMIC_CACHE &&
                            name !== LIKED_CACHE;
                    })
                    .map(name => {
                        console.log('[SW] Deleting old cache:', name);
                        return caches.delete(name);
                    })
            );
        }).then(() => self.clients.claim())
    );
});

// ---- Message Handler (from page) ----

self.addEventListener('message', event => {
    const { type, title, likes } = event.data;

    switch (type) {
        case 'CACHE_WORK':
            // User liked a work → cache all its images
            console.log('[SW] Caching images for liked work:', title);
            likedWorks.add(title);
            cacheWorkImages(title);
            break;

        case 'UNCACHE_WORK':
            // User unliked a work → remove its images from cache
            console.log('[SW] Removing cached images for:', title);
            likedWorks.delete(title);
            uncacheWorkImages(title);
            break;

        case 'SYNC_LIKES':
            // Full sync of likes list (e.g. on page load)
            console.log('[SW] Syncing likes:', likes);
            likedWorks = new Set(likes || []);
            break;
    }
});

async function cacheWorkImages(title) {
    try {
        const response = await fetch(`/api/work/${encodeURIComponent(title)}/images`);
        if (!response.ok) return;

        const data = await response.json();
        const cache = await caches.open(LIKED_CACHE);

        const promises = data.images.map(url => {
            return fetch(url).then(res => {
                if (res.ok) cache.put(url, res);
            }).catch(() => { /* ignore individual failures */ });
        });

        await Promise.all(promises);
        console.log(`[SW] Cached ${data.images.length} images for "${title}"`);
    } catch (err) {
        console.error('[SW] Failed to cache work images:', err);
    }
}

async function uncacheWorkImages(title) {
    try {
        const cache = await caches.open(LIKED_CACHE);
        const keys = await cache.keys();
        const prefix = `/images/${title}/`;

        let deleted = 0;
        for (const request of keys) {
            const url = new URL(request.url);
            if (decodeURIComponent(url.pathname).startsWith(prefix)) {
                await cache.delete(request);
                deleted++;
            }
        }
        console.log(`[SW] Removed ${deleted} cached images for "${title}"`);
    } catch (err) {
        console.error('[SW] Failed to uncache work images:', err);
    }
}

// ---- Fetch ----

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);

    if (event.request.method !== 'GET') return;

    // --- Images: only cache if liked ---
    if (isImageRequest(url)) {
        if (isLikedImage(url)) {
            // Liked image → Cache First
            event.respondWith(cacheFirstLiked(event.request));
        } else {
            // Not liked → Network Only (no caching, hemat penyimpanan)
            event.respondWith(networkOnly(event.request));
        }
        return;
    }

    // --- CDN (Tailwind etc.) → Stale While Revalidate ---
    if (isCDNRequest(url)) {
        event.respondWith(staleWhileRevalidate(event.request, STATIC_CACHE));
        return;
    }

    // --- HTML pages → Network First ---
    if (isNavigationOrPage(event.request, url)) {
        event.respondWith(networkFirst(event.request));
        return;
    }

    // --- Other static assets → Stale While Revalidate ---
    event.respondWith(staleWhileRevalidate(event.request, STATIC_CACHE));
});

// ---- Caching Strategies ----

async function cacheFirstLiked(request) {
    const cached = await caches.match(request);
    if (cached) return cached;

    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(LIKED_CACHE);
            cache.put(request, response.clone());
        }
        return response;
    } catch (err) {
        return new Response(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
            { headers: { 'Content-Type': 'image/svg+xml' } }
        );
    }
}

async function networkOnly(request) {
    try {
        return await fetch(request);
    } catch (err) {
        return new Response(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
            { headers: { 'Content-Type': 'image/svg+xml' } }
        );
    }
}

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

        const offlinePage = await caches.match('/offline');
        if (offlinePage) return offlinePage;

        return new Response('Offline', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' }
        });
    }
}

async function staleWhileRevalidate(request, cacheName) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);

    const fetchPromise = fetch(request).then(response => {
        if (response.ok) {
            cache.put(request, response.clone());
        }
        return response;
    }).catch(() => cached);

    return cached || fetchPromise;
}
