const CACHE_NAME = 'pos-tecnoaldy-v22'; // ⚠️ OBLIGATORIO SUBIR ESTO PARA ROMPER EL CACHÉ

const urlsToCache = [
  './',
  './index.html',
  './pos',
  './inventario',
  './historial',
  './style.css?v=22.0',
  './app.js?v=22.0',
  './app_inventario.js?v=21.0',
  './app_historial.js?v=21.0',
  './logo.png'
];

self.addEventListener('install', event => {
  self.skipWaiting(); 
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(urlsToCache))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== CACHE_NAME) {
            console.log('🗑️ Borrando caché viejo:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// ESTRATEGIA INYECTADA PARA NO ENLOQUECER AL NAVEGADOR
self.addEventListener('fetch', event => {
  event.respondWith(
    fetch(event.request)
      .catch(() => caches.match(event.request))
  );
});