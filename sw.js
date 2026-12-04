const CACHE_NAME = 'premium-pos-v31';

// Lista de todos los archivos del sistema que deben descargarse al instalar la app
const urlsToCache = [
  './',
  './index.html',
  './pos',
  './inventario',
  './historial',
  './panel',
  './style.css?v=31.0',
  './app.js?v=31.0',
  './app_inventario.js?v=31.0',
  './app_historial.js?v=31.0',
  './app_panel.js?v=31.0',
  './logo.png'
];

// 1. INSTALACIÓN: Descarga todos los archivos de golpe (Para que funcione offline al 100%)
self.addEventListener('install', event => {
  self.skipWaiting(); // Obliga a instalarse de inmediato
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('Pre-cacheando archivos del sistema...');
        return cache.addAll(urlsToCache);
      })
  );
});

// 2. ACTIVACIÓN: Borra la basura (elimina cachés de versiones viejas)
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
    })
  );
  self.clients.claim();
});

// 3. ESTRATEGIA DE LECTURA: "Red Primero, Caché como Respaldo"
self.addEventListener('fetch', event => {
  event.respondWith(
    fetch(event.request)
      .then(networkResponse => {
        // Si hay internet y hay una versión más nueva en Cloudflare, 
        // la descarga, te la muestra y actualiza el caché silenciosamente.
        return caches.open(CACHE_NAME).then(cache => {
          cache.put(event.request, networkResponse.clone());
          return networkResponse;
        });
      })
      .catch(() => {
        // Si no hay internet, saca la página guardada en el teléfono/PC.
        return caches.match(event.request);
      })
  );
});