// Service worker: guarda la app y las 19 páginas para usarla sin internet.
const CACHE = 'eilu-metziot-v18';
const AMUDIM = ['24b','25a','25b','26a','26b','27a','27b','28a','28b','29a','29b','30a','30b','31a','31b','32a','32b','33a','33b'];
const CORE = ['./', 'index.html', 'style.css', 'app.js', 'sugerencias.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
const IMAGES = AMUDIM.flatMap(a => [`img/jt/${a}.png`, `img/jt/${a}.json`]);

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(CORE);
    for (const u of IMAGES) { try { await c.add(u); } catch (err) {} }
    self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// Imágenes, fuentes e íconos: primero la caché. Código: primero la red (así llegan las actualizaciones).
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const staticAsset = /\/(img|fonts|icons)\//.test(url.pathname);
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (staticAsset) { const hit = await cache.match(e.request, { ignoreSearch: true }); if (hit) return hit; }
    try {
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      return (await cache.match(e.request, { ignoreSearch: true })) || (await cache.match('index.html')) || Response.error();
    }
  })());
});
