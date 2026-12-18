// BKV Scrabble Kulübü - PWA Service Worker (v2.0)
// index.html './sw.js' olarak kaydeder. Push (FCM) için ayrı firebase-messaging-sw.js kullanılır (scope: ./fcm-push/).
const CACHE_NAME = 'bkv-scrabble-cache-v4';
// index.html'in kullandığı yerel varlıklar. Biri yoksa (örn. config.js) diğerleri yine önbelleğe alınır.
const STATIC_ASSETS = [
    './',
    'Logo.jpg',
    'manifest.json',
    'config.js',
    'kelimelik.js',
    'kelimeler.txt.gz'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) =>
            Promise.all(STATIC_ASSETS.map((asset) =>
                cache.add(asset).catch((err) => console.warn('[SW] Önbelleğe alınamadı:', asset, err))
            ))
        ).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(
            keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : undefined))
        )).then(() => self.clients.claim())
    );
});

// Network-first, ağ yoksa önbellek. Firebase (Auth / Firestore / FCM) istekleri önbelleğe alınmaz.
self.addEventListener('fetch', (event) => {
    const req = event.request;
    const url = new URL(req.url);
    if (req.method !== 'GET' ||
        !/^https?:$/.test(url.protocol) ||
        url.hostname.includes('firebase') ||
        url.hostname.includes('firestore') ||
        url.hostname.includes('googleapis') ||
        url.pathname.startsWith('/__/') ||
        url.pathname.endsWith('firebase-messaging-sw.js') ||
        url.pathname.includes('/fcm-push/')) {
        return;
    }
    event.respondWith(
        fetch(req).then((networkRes) => {
            if (networkRes && networkRes.status === 200) {
                const resClone = networkRes.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone)).catch(() => {});
            }
            return networkRes;
        }).catch(() => caches.match(req).then((cachedRes) => {
            if (cachedRes) return cachedRes;
            if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
                return caches.match('./').then((r) => r || Response.error());
            }
            return Response.error();
        }))
    );
});

// index.html bildirimleri reg.showNotification(..., { data: { url: './' } }) ile gösterir;
// tıklanınca açık sekmeye odaklan, yoksa uygulamayı aç.
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const target = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
            for (const c of list) {
                if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus();
            }
            return self.clients.openWindow(target);
        })
    );
});
