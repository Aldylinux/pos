const CACHE_NAME = 'pos-tecnoaldy-v1';
const urlsToCache = [
  './pos.html',
  './inventario.html',
  './historial.html',
  './index.html',
  './style.css',
  './app.js',
  './app_inventario.js',
  './app_historial.js',
  './logo.png'
];

// Instalar y guardar en caché
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        return cache.addAll(urlsToCache);
      })
  );
});

// Interceptar peticiones (Estrategia Cache-First para velocidad)
self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        // Devuelve la versión en caché si existe, si no, va al servidor (Firebase)
        return response || fetch(event.request);
      })
  );
});