// Encuentros con Cristo · la página del ícono, también sin internet, y los avisos en el celular.
// Guarda en el celular solo esta página, su grabadora y sus íconos (aquí no hay datos), para que el ícono abra al instante y, sin internet,
// salga «Sin conexión» en lugar de una pantalla en blanco. La app de Google no pasa por aquí: siempre va directo a Google.
// - La página: primero la de internet (así cada cambio llega de inmediato); si no hay red o tarda más de 3.5 segundos, la guardada.
// - La grabadora (grabadora.js), los íconos y el manifiesto: los guardados, y por detrás se actualizan para la siguiente vez.
// - Los avisos: los manda la app (desde Google) a este celular; aquí solo se muestran, y al tocarlos se abre la app donde va.
// Si cambia la lista de ARCHIVOS, cambia también VERSION.
var VERSION = 'ecc-3';
var ARCHIVOS = ['./', 'grabadora.js', 'manifest.webmanifest', 'icono-32.png', 'icono-180.png', 'icono-192.png', 'icono-512.png',
  'icono-maskable-512.png', 'insignia-96.png'];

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

// ---- Avisos ----
// Cada aviso trae { titulo, cuerpo, m, etiqueta, numero }, sin nombres ni datos: lo de cada quien se ve dentro de la app.
// Siempre se muestra algo: el iPhone le quita los avisos a la app que recibe uno y no lo muestra.
self.addEventListener('push', function (e) {
  var d = null;
  try { d = e.data ? e.data.json() : null; } catch (x) { d = null; }
  if (!d || typeof d !== 'object') d = {};
  var texto = function (v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; };
  var m = typeof d.m === 'string' && /^[a-z]{1,20}$/.test(d.m) ? d.m : '';
  var opciones = {
    body: texto(d.cuerpo, 240) || 'Tienes un aviso nuevo en la app.',
    icon: 'icono-192.png',
    badge: 'insignia-96.png',
    lang: 'es-MX',
    data: { url: './' + (m ? '?m=' + m : '?desde=icono') }
  };
  var etiqueta = texto(d.etiqueta, 60);
  if (etiqueta) { opciones.tag = etiqueta; opciones.renotify = true; }
  var trabajos = [self.registration.showNotification(texto(d.titulo, 80) || 'Encuentros con Cristo', opciones)];
  // El numerito del ícono, si el celular lo permite.
  if (typeof d.numero === 'number' && self.navigator && self.navigator.setAppBadge) {
    trabajos.push(d.numero > 0 ? self.navigator.setAppBadge(Math.min(999, Math.floor(d.numero))) : self.navigator.clearAppBadge());
  }
  e.waitUntil(Promise.all(trabajos.map(function (t) { return Promise.resolve(t).catch(function () { }); })));
});

// Tocan el aviso: si la app ya está abierta, se trae al frente y la página la lleva a donde va el aviso; si no, se abre ahí.
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || './?desde=icono', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (abiertas) {
    for (var i = 0; i < abiertas.length; i++) {
      var c = abiertas[i];
      if (c.url.indexOf(self.registration.scope) === 0 && 'focus' in c) {
        return c.focus().then(function (v) {
          (v || c).postMessage({ ecc: 1, tipo: 'aviso-tocado', url: url });
        }, function () { return self.clients.openWindow(url); });
      }
    }
    return self.clients.openWindow(url);
  }));
});

// Si el celular renueva la suscripción por su cuenta, se vuelve a suscribir con la misma clave; la app la guarda otra vez la
// siguiente vez que se abre (la página se la pasa al saludar).
self.addEventListener('pushsubscriptionchange', function (e) {
  var antes = e.oldSubscription && e.oldSubscription.options;
  if (!antes || !antes.applicationServerKey) return;
  e.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: antes.applicationServerKey })
    .catch(function () { }));
});
