/* NickelRun service worker: werkt offline. Eerst het netwerk (nieuwe versie), anders de cache. */
var V = 'nr-v46';
var FILES = ['./', 'index.html', 'app.js', 'engine.js', 'fit.js', 'charts.js', 'demo.js', 'core-wasm.js', 'gcal.js', 'intervals.js', 'kracht.js', 'extra.js', 'bike.js', 'config.js', 'sync.js', 'partner.js', 'mascot.js', 'mascot3d.js', 'three.min.js', 'jszip.min.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(V).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== V; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  /* no-cache: altijd even bij de server navragen, zodat een update niet 10 minuten in de browsercache blijft hangen */
  e.respondWith(fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' }).then(function (res) { var cp = res.clone(); caches.open(V).then(function (c) { c.put(r, cp); }); return res; }).catch(function () { return caches.match(r).then(function (m) { return m || caches.match('index.html'); }); }));
});
