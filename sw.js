// Encuentros con Cristo · la página del ícono, también sin internet.
// Guarda en el celular solo esta página y sus íconos (aquí no hay datos), para que el ícono abra al instante y, sin internet,
// salga «Sin conexión» en lugar de una pantalla en blanco. La app de Google no pasa por aquí: siempre va directo a Google.
// - La página: primero la de internet (así cada cambio llega de inmediato); si no hay red o tarda más de 3.5 segundos, la guardada.
// - Los íconos y el manifiesto: los guardados, y por detrás se actualizan para la siguiente vez.
// Si cambia la lista de ARCHIVOS, cambia también VERSION.
var VERSION = 'ecc-1';
var ARCHIVOS = ['./', 'manifest.webmanifest', 'icono-32.png', 'icono-180.png', 'icono-192.png', 'icono-512.png', 'icono-maskable-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return c.addAll(ARCHIVOS.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (llaves) {
    return Promise.all(llaves.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET') return;
  var url = new URL(r.url);
  if (url.origin !== self.location.origin) return; // Google y todo lo de fuera: directo, sin tocarlo
  if (r.mode === 'navigate') {
    if (url.pathname === '/' || url.pathname === '/index.html') e.respondWith(pagina(e));
    return;
  }
  // Íconos y manifiesto: el guardado al instante; el de internet se guarda para la siguiente vez.
  var red = fetch(r);
  var copia = red.then(function (resp) { return resp.ok ? resp.clone() : null; });
  e.waitUntil(copia.then(function (c) {
    if (c) return caches.open(VERSION).then(function (k) { return k.put(r, c); });
  }).catch(function () { }));
  e.respondWith(caches.match(r, { ignoreSearch: true }).then(function (guardado) { return guardado || red; }));
});

// La página (con cualquier ?…: los datos del link los lee la página misma).
function pagina(e) {
  var fin;
  e.waitUntil(new Promise(function (r) { fin = r; }));
  var red = fetch('./', { cache: 'no-cache' }).then(function (resp) {
    if (resp.ok) {
      var copia = resp.clone();
      caches.open(VERSION).then(function (c) { return c.put('./', copia); }).then(fin, fin);
    } else fin();
    return resp;
  }, function (err) { fin(); throw err; });
  var tarde = new Promise(function (r) { setTimeout(r, 3500); });
  return Promise.race([red.catch(function () { return null; }), tarde]).then(function (resp) {
    if (resp && resp.ok) return resp;
    return caches.match('./').then(function (guardada) { return guardada || red; });
  });
}
