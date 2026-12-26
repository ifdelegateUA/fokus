// Спершу мережа, щоб оновлення приходили одразу; без інтернету беремо збережену копію.
// Після змін онови номер і тут, і в index.html (?v=).
const CACHE = 'fokus-18';
const FILES = ['./', 'index.html', 'styles.css?v=18', 'app.js?v=18', 'sync.js?v=18', 'words.js?v=18', 'manifest.webmanifest',
  'fonts/onest-cyrillic.woff2', 'fonts/onest-latin.woff2', 'img/city-tall-dark.webp', 'img/city-wide-dark.webp', 'img/city-tall-light.webp', 'img/city-wide-light.webp', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

// Адреса github.io спільна для всіх твоїх проєктів, тому чистимо лише свої копії.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('fokus-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(e.request, { cache: 'no-cache' });
      // Адреси з параметрами не зберігаємо.
      if (fresh.ok && !(e.request.mode === 'navigate' && new URL(e.request.url).search)) e.waitUntil(cache.put(e.request, fresh.clone()));
      return fresh;
    } catch {
      return (await cache.match(e.request)) || (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
