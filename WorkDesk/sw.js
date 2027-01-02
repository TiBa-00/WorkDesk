// Hält die App offline verfügbar. Bei neuer Version CACHE erhöhen.
const CACHE = 'workdesk-v96';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'ui.js', 'views.js', 'sheets.js', 'logic.js', 'store.js', 'reports.js', 'yearpdf.js', 'check.js', 'tools.js', 'money.js', 'advances.js', 'holidays.js', 'infobox.js', 'tutorial.js', 'gehalt.js', 'gehaltpdf.js', 'gehaltui.js', 'xlsx.js', 'route.js', 'extras.js', 'nav.js', 'events.js', 'map.js', 'vendor/jspdf.umd.min.js', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'manifest.webmanifest',
  'icons/icon-blue-180.png', 'icons/icon-green-180.png', 'icons/icon-violet-180.png', 'icons/icon-orange-180.png',
  'icons/icon-red-180.png', 'icons/icon-teal-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', event => {
  // cache: 'reload' holt jede Datei frisch vom Server, nicht aus dem Browser-Zwischenspeicher.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Sofort aus dem Speicher antworten, im Hintergrund aktualisieren.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(request, { ignoreSearch: true });
    const network = fetch(request.url, { cache: 'no-cache' }).then(response => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    }).catch(() => cached);
    return cached || network;
  }));
});
