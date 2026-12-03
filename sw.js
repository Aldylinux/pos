const CACHE_NAME = 'pos-tecnoaldy-v12'; // Subimos a la versión 12

const urlsToCache = [
  './',
  './index.html',
  './pos',
  './inventario',
  './historial',
  './style.css?v=12.0',
  './app.js?v=12.0',
  './app_inventario.js?v=12.0',
  './app_historial.js?v=11.0',
  './logo.png'
];

// 1. Instalar y guardar en caché la nueva versión
self.addEventListener('install', event => {
  self.skipWaiting(); // Obliga al navegador a instalar esta versión de inmediato
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        return cache.addAll(urlsToCache);
      })
  );
});

// 2. Activar y borrar la basura (cachés antiguos)
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== CACHE_NAME) {
            console.log('Borrando caché antiguo:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// 3. Interceptar peticiones (Estrategia Cache-First)
self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        return response || fetch(event.request);
      })
  );
});