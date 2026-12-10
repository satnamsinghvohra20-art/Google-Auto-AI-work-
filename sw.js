const CACHE_NAME = 'dashmesh-ai-v2.2';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/rate-card.html',
  '/css/clean-app.css',
  '/css/advanced.css',
  '/js/piexif.min.js',
  '/js/qrcode.min.js',
  '/js/data.js',
  '/js/ai-engine.js',
  '/js/app.js',
  '/public/favicon.png',
  '/manifest.json'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith('dashmesh-ai-') && key !== CACHE_NAME).map(key => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !STATIC_ASSETS.includes(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone()).catch(() => {});
      return response;
    } catch {
      return (await cache.match(event.request)) || Response.error();
    }
  })());
});
