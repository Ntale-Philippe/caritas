// Garde toute l'appli sur l'appareil pour qu'elle marche sans internet.
// VERSION est calculée par « npm run version » à chaque changement de fichier.
const VERSION = 'a72c3ba261';
const FICHIERS = [
  './', 'style.css', 'manifest.webmanifest', 'lib/jszip.min.js',
  'js/app.js', 'js/excel.js', 'js/icones.js', 'js/recherche.js', 'js/sauvegarde.js', 'js/stockage.js',
  'icones/icone-192.png', 'icones/icone-512.png', 'icones/icone-masque-512.png',
];
const CACHE = `repas-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const n of await caches.keys()) if (n.startsWith('repas-') && n !== CACHE) await caches.delete(n);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const r = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return r ?? fetch(e.request);
  })());
});
