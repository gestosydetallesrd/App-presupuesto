// Service worker: guarda la app en el dispositivo para usarla sin conexión.
// Solo atiende archivos del mismo origen; no hace ninguna otra llamada de red.
const CACHE = 'finanzas-383637f98dd8';
const ARCHIVOS = ["./","index.html","app.js","manifest.webmanifest","icon-192.png","icon-512.png","icon-maskable-512.png","apple-touch-icon.png"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('finanzas-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Responde desde la caché al instante y la actualiza en segundo plano (si hay conexión).
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const clave = req.mode === 'navigate' ? new Request(new URL('index.html', self.registration.scope)) : req;
      const guardado = await cache.match(clave, { ignoreSearch: true });
      // no-cache: siempre pregunta al servidor si hay versión nueva (si no cambió, es una respuesta mínima).
      const red = fetch(req, { cache: 'no-cache' })
        .then((r) => {
          if (r.ok && r.type === 'basic') cache.put(clave, r.clone());
          return r;
        })
        .catch(() => undefined);
      if (guardado) {
        e.waitUntil(red);
        return guardado;
      }
      return (await red) ?? new Response('Sin conexión y esta página aún no está guardada.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }),
  );
});
