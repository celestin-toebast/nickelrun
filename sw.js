/* NickelRun service worker: werkt offline. Eerst het netwerk (nieuwe versie); lukt dat niet binnen 4 seconden, dan de cache. */
var V = 'nr-v54';
var FILES = ['./', 'index.html', 'app.js', 'engine.js', 'fit.js', 'charts.js', 'demo.js', 'core-wasm.js', 'gcal.js', 'intervals.js', 'kracht.js', 'extra.js', 'bike.js', 'config.js', 'sync.js', 'partner.js', 'mascot.js', 'mascot3d.js', 'three.min.js', 'jszip.min.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(V).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== V; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
var traag = 0; // tot wanneer de verbinding als traag geldt; dan alles uit de cache, zodat oud en nieuw niet door elkaar lopen
self.addEventListener('fetch', function (e) {
  var r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  var uitCache = function () { return caches.match(r, { ignoreSearch: r.mode === 'navigate' }).then(function (m) { return m || (r.mode === 'navigate' ? caches.match('index.html') : undefined); }); };
  /* no-cache: altijd even bij de server navragen, zodat een update niet 10 minuten in de browsercache blijft hangen */
  var net = fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' }).then(function (res) {
    if (!res.ok) return uitCache().then(function (m) { return m || res; }); // storing bij de server: niet bewaren
    var cp = res.clone(); caches.open(V).then(function (c) { return c.put(r, cp); }).catch(function () {}); return res;
  });
  net.catch(function () {});
  e.respondWith(new Promise(function (ok) {
    var klok = setTimeout(function () { uitCache().then(function (m) { if (m) { traag = Date.now() + 15000; ok(m); } }); }, Date.now() < traag ? 0 : 4000);
    net.then(function (res) { clearTimeout(klok); ok(res); }, function () { clearTimeout(klok); uitCache().then(function (m) { ok(m || Response.error()); }); });
  }));
});
