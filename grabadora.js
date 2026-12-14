// Encuentros con Cristo · grabar las juntas de Dirección desde la página del ícono.
// La app está adentro, en un sitio de Google, y desde ahí el celular no le presta el micrófono: solo esta página puede, y solo
// con un toque aquí mismo. Por eso la app manda «grabar-empezar» y aquí sale la hoja «¿Grabamos la junta?».
// - Se graba en pedazos (el primero de 1 minuto, los demás de 2) y cada pedazo se le pasa a la app, que lo manda a pasar a
//   texto. El audio no se guarda en Google ni en ningún otro lado: solo el texto.
// - Cada pedazo se queda en este celular hasta que la app avisa que ya quedó en texto. Si se va la señal, se cierra la app o el
//   celular la cierra, no se pierde: se manda en cuanto la app vuelve a abrir (a los 14 días se borra solo).
// - Mientras graba y la app no está en la pantalla de la junta, arriba sale «Grabando la junta · 12:34»; tocarla regresa a ella.
// - En pausa no se graba nada. Si el celular corta el micrófono (por ejemplo, al apagarse la pantalla), queda en pausa y se
//   sigue con un toque.
// Mensajes que entiende (de la app y de nadie más; siempre con ecc: 1; si traen «id», la respuesta trae el mismo):
//   grabar-estado (soloContar)       → «grabacion»: puede, activa {id, segundos, nivel, pausada, cortada}, pendientes, pendientesDe;
//                                      y le vuelve a pasar a la app los pedazos que todavía no confirma.
//   grabar-empezar (junta, n0, seg0) → la hoja; contesta «grabacion» (o con motivo: cancelado | permiso | otra | no-soportado | error)
//   grabar-pausa · grabar-seguir · grabar-terminar → contesta «grabacion»
//   grabar-barra (ver)               → muestra u oculta la barra de arriba
//   grabacion-listo (junta, n)       → ese pedazo ya quedó en texto: se borra de este celular
// Le manda a la app: «grabacion» (dos veces por segundo mientras graba), «grabacion-parte» (junta, n, desde, dur, mime, audio)
// y «grabacion-ir» (tocaron la barra).
(function () {
  if (!window.EMBEBER) return;
  var ORIGEN_APP = /^https:\/\/[a-z0-9-]+-script\.googleusercontent\.com$/;
  var JUNTA = /^J\d{8}-[0-9a-z]{5}$/;
  var PRIMERO = 60, PEDAZO = 120, MAXIMO = 4 * 3600, GUARDAR_DIAS = 14;
  var puede = !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  var TIPO = '';
  if (puede && MediaRecorder.isTypeSupported) {
    // Android: webm (opus); iPhone: mp4 (aac). Los dos los lee la IA.
    var tipos = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < tipos.length && !TIPO; i++) if (MediaRecorder.isTypeSupported(tipos[i])) TIPO = tipos[i];
  }
  var app = null;        // a dónde contestar: { ventana, origen }
  var G = null;          // la grabación activa
  var verBarra = true;   // la app la oculta mientras está en la pantalla de la junta
  var PARTES = {};       // los pedazos que la app no ha confirmado (también en IndexedDB)
  var CERRANDO = {};     // junta → pedazos que se están terminando de guardar
  var enviados = {};     // k → { ventana, t }
  var esperas = [];
  var pidiendo = false;  // hay una hoja abierta
  var reloj = 0, barra = null, cargado = null;
  var MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';

  var estilo = document.createElement('style');
  estilo.textContent = [
    '.grabando { position: fixed; top: 0; left: 0; right: 0; z-index: 4; display: flex; align-items: center; gap: 8px; height: calc(40px + env(safe-area-inset-top, 0px));',
    '  padding: env(safe-area-inset-top, 0px) 16px 0; margin: 0; border: 0; background: #8B1D2C; color: #fff; font: inherit; font-size: 14.5px; font-weight: 700;',
    '  text-align: left; cursor: pointer; -webkit-appearance: none; appearance: none; -webkit-tap-highlight-color: transparent; }',
    '.grabando[hidden] { display: none; }',
    '.grabando.pausa { background: #5B5B5B; }',
    '.grabando:focus-visible { outline: 3px solid #E2B4BB; outline-offset: -3px; }',
    '.grabando-punto { flex: none; width: 9px; height: 9px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 3px rgba(255,255,255,.25); animation: grabando-late 1.4s ease-in-out infinite; }',
    '.grabando.pausa .grabando-punto { animation: none; opacity: .75; }',
    '.grabando-reloj { font-variant-numeric: tabular-nums; font-weight: 600; opacity: .92; }',
    '.grabando-ir { margin-left: auto; font-size: 13.5px; opacity: .92; }',
    '.grabando-ir:not(:empty)::after { content: " ›"; }',
    '.con-barra #app { top: calc(40px + env(safe-area-inset-top, 0px)); height: calc(100vh - 40px);',
    '  height: calc(100dvh - 40px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)); }',
    '.hoja .grab-icono { color: #8B1D2C; }',
    '@keyframes grabando-late { 50% { opacity: .35; transform: scale(.82); } }',
    '@media (prefers-reduced-motion: reduce) { .grabando-punto { animation: none; } }'
  ].join('\n');
  document.head.appendChild(estilo);

  // ¿El mensaje viene de la app que está aquí adentro? (de su ventana o de una dentro de ella)
  function deLaApp(w) {
    var marco = document.getElementById('app');
    for (var i = 0; w && marco && i < 6; i++) {
      if (w === marco.contentWindow) return true;
      var p = null;
      try { p = w.parent; } catch (x) { return false; }
      if (!p || p === w) return false;
      w = p;
    }
    return false;
  }

  // ---- Los pedazos guardados en este celular (IndexedDB; si no se puede, en memoria mientras siga abierta) ----
  var BD = null;
  function bd() {
    if (!BD) BD = new Promise(function (ok, mal) {
      try {
        var r = indexedDB.open('ecc-juntas', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('partes', { keyPath: 'k' }); };
        r.onsuccess = function () { ok(r.result); };
        r.onerror = r.onblocked = function () { mal(r.error || new Error('bd')); };
      } catch (e) { mal(e); }
    });
    return BD;
  }
  function tx(hacer) {
    if (!window.indexedDB) return Promise.resolve(false);
    return bd().then(function (db) {
      return new Promise(function (ok) {
        var t = db.transaction('partes', 'readwrite');
        hacer(t.objectStore('partes'));
        t.oncomplete = function () { ok(true); };
        t.onerror = t.onabort = function () { ok(false); };
      });
    }).catch(function () { return false; });
  }
  function cargar() {
    if (!cargado) cargado = tx(function (s) {
      var c = s.openCursor();
      c.onsuccess = function () {
        var cur = c.result;
        if (!cur) return;
        var p = cur.value;
        if (!p || !p.k || !JUNTA.test(p.junta) || !p.datos || Date.now() - (p.t || 0) > GUARDAR_DIAS * 86400000) cur['delete']();
        else { PARTES[p.k] = p; recordarN(p.junta, p.n); }
        cur['continue']();
      };
    });
    return cargado;
  }
  function leerBuffer(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (ok, mal) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = mal; r.readAsArrayBuffer(blob); });
  }
  // El número del siguiente pedazo de cada junta (si se graba en dos partes, sigue la numeración).
  function numeros() { try { return JSON.parse(localStorage.getItem('ecc-juntas-n') || '{}') || {}; } catch (e) { return {}; } }
  function recordarN(junta, n) {
    var m = numeros();
    if (m[junta] != null && m[junta] >= n) return;
    m[junta] = n;
    var ks = Object.keys(m);
    if (ks.length > 40) delete m[ks[0]];
    try { localStorage.setItem('ecc-juntas-n', JSON.stringify(m)); } catch (e) { }
  }
  function siguienteN(junta, n0) {
    var m = numeros(), n = Math.max(0, Math.round(Number(n0)) || 0);
    if (m[junta] != null) n = Math.max(n, m[junta] + 1);
    for (var k in PARTES) if (PARTES[k].junta === junta) n = Math.max(n, PARTES[k].n + 1);
    return Math.min(600, n);
  }

  // ---- A la app ----
  function seg() { return G ? G.base + (G.p && !G.pausada ? (Date.now() - G.p.t0) / 1000 : 0) : 0; }
  function estado() {
    var de = {}, total = 0, k;
    for (k in PARTES) { de[PARTES[k].junta] = (de[PARTES[k].junta] || 0) + 1; total++; }
    for (k in CERRANDO) { de[k] = (de[k] || 0) + CERRANDO[k]; total += CERRANDO[k]; }
    return { tipo: 'grabacion', puede: puede, pendientes: total, pendientesDe: de,
      activa: G ? { id: G.id, segundos: Math.round(seg() * 10) / 10, nivel: Math.round(G.nivel * 100) / 100, pausada: G.pausada, cortada: G.cortada } : null };
  }
  function aLaApp(datos) {
    if (!app) return;
    datos.ecc = 1;
    try { app.ventana.postMessage(datos, app.origen); } catch (x) { }
  }
  function avisar() { aLaApp(estado()); }
  function mandar(p, espera) {
    if (!app) return;
    var e = enviados[p.k];
    if (espera && e && e.ventana === app.ventana && Date.now() - e.t < espera) return;
    enviados[p.k] = { ventana: app.ventana, t: Date.now() };
    aLaApp({ tipo: 'grabacion-parte', junta: p.junta, n: p.n, desde: p.desde, dur: p.dur, mime: p.mime, audio: new Blob([p.datos], { type: p.mime }) });
  }
  function mandarPendientes(espera) {
    Object.keys(PARTES).map(function (k) { return PARTES[k]; })
      .sort(function (a, b) { return a.junta === b.junta ? a.n - b.n : a.t - b.t; })
      .forEach(function (p) { mandar(p, espera); });
  }
  function tipoDe(m) {
    m = String(m || '').split(';')[0].toLowerCase();
    if (m === 'video/webm') return 'audio/webm';
    if (!m || m === 'video/mp4' || m === 'audio/x-m4a' || m === 'audio/aac') return 'audio/mp4';
    return m;
  }

  // ---- Grabar ----
  function nuevoContexto() {
    var AC = window.AudioContext || window.webkitAudioContext;
    try { return AC ? new AC() : null; } catch (e) { return null; }
  }
  function abrirMicro() {
    // Para una junta: sin cancelar eco y con volumen automático (se oye a quien está lejos del celular).
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      .catch(function (e) {
        if (e && (e.name === 'OverconstrainedError' || e.name === 'TypeError')) return navigator.mediaDevices.getUserMedia({ audio: true });
        throw e;
      });
  }
  function motivoDe(e) {
    var n = e && e.name;
    return n === 'NotAllowedError' || n === 'SecurityError' ? 'permiso' : n === 'NotFoundError' || n === 'NotSupportedError' ? 'no-soportado' : 'error';
  }
  // El volumen se mide 10 veces por segundo y se queda con lo más alto (baja despacio): así las barras siguen a quien habla.
  function medidor(ctx, stream) {
    var g = G;
    g.medir = null;
    clearInterval(g.medirReloj);
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      var an = ctx.createAnalyser();
      an.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(an);
      var buf = new Uint8Array(an.fftSize);
      g.medir = function () {
        an.getByteTimeDomainData(buf);
        var s = 0;
        for (var i = 0; i < buf.length; i++) { var v = (buf[i] - 128) / 128; s += v * v; }
        // En decibeles, como un medidor de audio: el silencio (-60 dB) es 0; una voz cerca, casi 1. Así se nota también a quien está lejos.
        var rms = Math.sqrt(s / buf.length), db = rms > 0 ? 20 * Math.log(rms) / Math.LN10 : -100;
        g.nivel = Math.max(Math.max(0, Math.min(1, (db + 60) / 50)), g.nivel * 0.82);
      };
      g.medirReloj = setInterval(function () { if (G === g && !g.pausada && g.medir) g.medir(); }, 100);
    } catch (e) { g.medir = null; }
  }
  function vigilarPista(stream) {
    stream.getAudioTracks().forEach(function (t) {
      t.addEventListener('ended', function () { if (G && G.stream === stream && !G.cortada) cortar(); });
    });
  }
  function pistaViva() {
    return !!(G && G.stream && G.stream.getAudioTracks().some(function (t) { return t.readyState === 'live'; }));
  }
  function microEncendido(si) { if (G && G.stream) G.stream.getAudioTracks().forEach(function (t) { t.enabled = si; }); }
  function soltarMicro(stream, ctx) {
    if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { } });
    if (ctx && ctx.close) ctx.close()['catch'](function () { });
  }
  function despierto() {
    if (!G || G.wl || G.pidiendoWl || document.hidden || !navigator.wakeLock) return;
    G.pidiendoWl = true;
    var g = G;
    navigator.wakeLock.request('screen').then(function (w) {
      g.pidiendoWl = false;
      if (G !== g) { w.release(); return; }
      g.wl = w;
      w.addEventListener('release', function () { if (g.wl === w) g.wl = null; });
    }, function () { g.pidiendoWl = false; });
  }

  function empezarCon(stream, ctx, d) {
    G = { id: d.junta, stream: stream, ctx: ctx, n: siguienteN(d.junta, d.n0), base: Math.max(0, Math.min(36000, Number(d.seg0) || 0)),
      pausada: false, cortada: false, nivel: 0, p: null, primero: true, wl: null };
    medidor(ctx, stream);
    vigilarPista(stream);
    nuevoPedazo();
    despierto();
    clearInterval(reloj);
    reloj = setInterval(tic, 500);
    pintarBarra();
  }
  function nuevoPedazo() {
    if (!G || G.pausada) return;
    var rec;
    try { rec = TIPO ? new MediaRecorder(G.stream, { mimeType: TIPO, audioBitsPerSecond: 32000 }) : new MediaRecorder(G.stream); }
    catch (e) { try { rec = new MediaRecorder(G.stream); } catch (e2) { cortar(); return; } }
    var p = { junta: G.id, n: G.n, desde: Math.round(G.base), t0: Date.now(), trozos: [], rec: rec, limite: G.primero ? PRIMERO : PEDAZO };
    G.n = Math.min(600, G.n + 1);
    G.primero = false;
    recordarN(p.junta, p.n);
    rec.ondataavailable = function (e) { if (e.data && e.data.size) p.trozos.push(e.data); };
    rec.onstop = function () {
      if (G && G.p === p) { // se detuvo solo: el celular cortó el micrófono
        apartar(p, G.oculto && G.oculto > p.t0 ? G.oculto : Date.now());
        if (!G.pausada) marcarCortada();
      }
      cerrarPedazo(p);
    };
    rec.onerror = function () { try { if (rec.state !== 'inactive') rec.stop(); } catch (x) { } };
    G.p = p;
    try { rec.start(1000); } catch (e) { G.p = null; cortar(); }
  }
  // El pedazo deja de ser el actual: cuenta su tiempo y queda «terminándose de guardar».
  function apartar(p, fin) {
    p.fin = fin;
    G.base += Math.max(0, (fin - p.t0) / 1000);
    G.p = null;
    CERRANDO[p.junta] = (CERRANDO[p.junta] || 0) + 1;
  }
  // Termina el pedazo actual (con conNuevo, empieza otro antes de detenerlo: así no se pierde ni una palabra).
  function soltarPedazo(conNuevo) {
    var p = G && G.p;
    if (!p) { if (conNuevo) nuevoPedazo(); return; }
    apartar(p, Date.now());
    if (conNuevo) nuevoPedazo();
    if (p.rec.state !== 'inactive') { try { p.rec.stop(); } catch (e) { cerrarPedazo(p); } }
    setTimeout(function () { cerrarPedazo(p); }, 5000); // por si el celular nunca avisa que se detuvo
  }
  function cerrarPedazo(p) {
    if (p.cerrado) return;
    p.cerrado = true;
    var k = p.junta + '|' + p.n;
    var dur = Math.max(0, Math.round(((p.fin || Date.now()) - p.t0) / 1000));
    var mime = tipoDe(p.rec.mimeType || TIPO);
    var blob = new Blob(p.trozos, { type: mime });
    p.trozos = [];
    var listo = function () {
      CERRANDO[p.junta] = (CERRANDO[p.junta] || 1) - 1;
      if (CERRANDO[p.junta] <= 0) delete CERRANDO[p.junta];
      avisar();
      revisarEsperas();
    };
    if (blob.size < 1500 || dur < 1) { tx(function (s) { s['delete'](k); }).then(listo); return; }
    leerBuffer(blob).then(function (buf) {
      var parte = { k: k, junta: p.junta, n: p.n, desde: p.desde, dur: dur, mime: mime, datos: buf, t: Date.now() };
      PARTES[k] = parte;
      return tx(function (s) { s.put(parte); }).then(function () { mandar(parte, 0); });
    })['catch'](function () { }).then(listo);
  }
  // Cada 15 segundos (y al salir de la app) lo que va del pedazo se guarda en el celular: si el celular cierra la app de golpe,
  // al volver a abrirla se manda lo que alcanzó a grabarse.
  function borradorPedazo(p) {
    if (!p || p.cerrado || !p.trozos.length) return;
    p.guardado = Date.now();
    var mime = tipoDe(p.rec.mimeType || TIPO);
    var dur = Math.round((Date.now() - p.t0) / 1000);
    leerBuffer(new Blob(p.trozos, { type: mime })).then(function (buf) {
      if (p.cerrado) return;
      tx(function (s) { if (!p.cerrado) s.put({ k: p.junta + '|' + p.n, junta: p.junta, n: p.n, desde: p.desde, dur: dur, mime: mime, datos: buf, t: Date.now(), parcial: true }); });
    })['catch'](function () { });
  }
  function revisarEsperas() { esperas = esperas.filter(function (f) { return !f(); }); }
  function tic() {
    if (!G) { clearInterval(reloj); reloj = 0; return; }
    if (G.pausada || !G.medir) G.nivel = 0;
    var p = G.p;
    if (p && !G.pausada) {
      if ((Date.now() - p.t0) / 1000 >= p.limite) soltarPedazo(true);
      else if (Date.now() - (p.guardado || p.t0) > 15000) borradorPedazo(p);
    }
    if (seg() >= MAXIMO) { terminar(); return; }
    pintarReloj();
    avisar();
  }
  function marcarCortada() {
    G.cortada = true;
    G.pausada = true;
    clearInterval(G.medirReloj);
    soltarMicro(G.stream, null);
    pintarBarra();
    avisar();
  }
  function cortar() {
    if (!G) return;
    soltarPedazo(false);
    marcarCortada();
  }
  function pausar() {
    if (!G || G.pausada) return;
    soltarPedazo(false);
    G.pausada = true;
    microEncendido(false);
    pintarBarra();
    avisar();
  }
  function seguir(responde) {
    if (!G || !G.pausada) { if (responde) responde({}); return; }
    if (G.cortada || !pistaViva()) { pedirSeguir(responde); return; }
    microEncendido(true);
    G.pausada = false;
    nuevoPedazo();
    despierto();
    pintarBarra();
    avisar();
    if (responde) responde({});
  }
  function terminar() {
    return new Promise(function (ok) {
      if (!G) return ok();
      var g = G;
      soltarPedazo(false);
      G = null;
      clearInterval(reloj);
      clearInterval(g.medirReloj);
      reloj = 0;
      if (g.wl) { try { g.wl.release(); } catch (e) { } }
      pintarBarra();
      var hecho = false;
      var fin = function () {
        if (hecho) return true;
        hecho = true;
        soltarMicro(g.stream, g.ctx);
        ok();
        return true;
      };
      setTimeout(fin, 6000);
      esperas.push(function () { return CERRANDO[g.id] ? false : fin(); });
      revisarEsperas();
    });
  }

  // ---- Las hojas: «¿Grabamos la junta?» y «¿Seguimos grabando?» ----
  function hoja(o) {
    var fondo = document.createElement('div');
    fondo.className = 'hoja-fondo';
    var caja = document.createElement('div');
    caja.className = 'hoja';
    caja.setAttribute('role', 'dialog');
    caja.setAttribute('aria-modal', 'true');
    caja.setAttribute('aria-labelledby', 'grab-titulo');
    caja.tabIndex = -1;
    var icono = document.createElement('div');
    icono.className = 'hoja-campana grab-icono';
    icono.setAttribute('aria-hidden', 'true');
    icono.innerHTML = MIC;
    var titulo = document.createElement('b');
    titulo.className = 'hoja-titulo';
    titulo.id = 'grab-titulo';
    titulo.textContent = o.titulo;
    caja.appendChild(icono);
    caja.appendChild(titulo);
    o.textos.forEach(function (t, i) {
      var p = document.createElement('p');
      if (i) p.className = 'mini';
      p.textContent = t;
      caja.appendChild(p);
    });
    var si = document.createElement('button');
    si.type = 'button';
    si.className = 'boton';
    si.textContent = o.si;
    var no = document.createElement('button');
    no.type = 'button';
    no.className = 'hoja-no';
    no.textContent = o.no;
    caja.appendChild(si);
    caja.appendChild(no);
    fondo.appendChild(caja);
    var cerrada = false;
    var cerrar = function () { if (cerrada) return; cerrada = true; fondo.remove(); document.removeEventListener('keydown', tecla); };
    var tecla = function (e) { if (e.key === 'Escape' && !si.disabled) { cerrar(); o.alNo(); } };
    // El toque en «sí» es el que deja usar el micrófono: todo empieza aquí mismo, sin esperar.
    si.addEventListener('click', function () {
      if (si.disabled) return;
      si.disabled = true;
      si.textContent = 'Abriendo el micrófono…';
      o.alSi(cerrar);
    });
    no.addEventListener('click', function () { if (si.disabled) return; cerrar(); o.alNo(); });
    fondo.addEventListener('click', function (e) { if (e.target === fondo && !si.disabled) { cerrar(); o.alNo(); } });
    document.addEventListener('keydown', tecla);
    document.body.appendChild(fondo);
    setTimeout(function () { try { caja.focus(); } catch (e) { } }, 30);
    return cerrar;
  }
  var NO_SE_APAGUE = navigator.wakeLock ? '' : ' Para que no se apague la pantalla: Ajustes › Pantalla y brillo › Bloqueo automático › Nunca (mientras dura la junta).';
  function pedirEmpezar(d, responde) {
    if (!puede) { responde({ motivo: 'no-soportado' }); return; }
    if (G) { responde(G.id === d.junta ? {} : { motivo: 'otra' }); return; }
    if (pidiendo) { responde({ motivo: 'otra' }); return; }
    pidiendo = true;
    hoja({
      titulo: '¿Grabamos la junta?',
      textos: ['Se graba con el micrófono de este celular y cada 2 minutos se pasa a texto para la minuta. El audio no se guarda.',
        'Avísales a todos que se va a grabar. Deja la app abierta en este celular.' + NO_SE_APAGUE],
      si: 'Empezar a grabar', no: 'Ahora no',
      alSi: function (cerrar) {
        var ctx = nuevoContexto();
        abrirMicro().then(function (stream) {
          pidiendo = false;
          cerrar();
          if (G) { soltarMicro(stream, ctx); responde(G.id === d.junta ? {} : { motivo: 'otra' }); return; }
          empezarCon(stream, ctx, d);
          responde({});
        }, function (e) {
          pidiendo = false;
          cerrar();
          soltarMicro(null, ctx);
          responde({ motivo: motivoDe(e) });
        });
      },
      alNo: function () { pidiendo = false; responde({ motivo: 'cancelado' }); }
    });
  }
  function pedirSeguir(responde) {
    var r = responde || function () { };
    if (!G || pidiendo) { r({}); return; }
    pidiendo = true;
    var g = G;
    hoja({
      titulo: '¿Seguimos grabando?',
      textos: [g.cortada ? 'El celular dejó de grabar (por ejemplo, porque se apagó la pantalla). Lo grabado hasta aquí ya está guardado.' : 'La junta está en pausa.',
        'Al seguir, se graba otra vez con el micrófono de este celular.' + NO_SE_APAGUE],
      si: 'Seguir grabando', no: 'Ahora no',
      alSi: function (cerrar) {
        var ctx = nuevoContexto();
        abrirMicro().then(function (stream) {
          pidiendo = false;
          cerrar();
          if (G !== g) { soltarMicro(stream, ctx); r({}); return; }
          soltarMicro(g.stream, g.ctx);
          g.stream = stream;
          g.ctx = ctx;
          g.cortada = false;
          g.pausada = false;
          medidor(ctx, stream);
          vigilarPista(stream);
          nuevoPedazo();
          despierto();
          pintarBarra();
          avisar();
          r({});
        }, function (e) {
          pidiendo = false;
          cerrar();
          soltarMicro(null, ctx);
          r({ motivo: motivoDe(e) });
        });
      },
      alNo: function () { pidiendo = false; r({}); }
    });
  }

  // ---- La barra de arriba ----
  function mmss(s) {
    s = Math.max(0, Math.floor(s));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x;
  }
  function pintarBarra() {
    var ver = !!(G && verBarra);
    if (!barra && !ver) return;
    if (!barra) {
      barra = document.createElement('button');
      barra.type = 'button';
      barra.className = 'grabando';
      barra.innerHTML = '<span class="grabando-punto" aria-hidden="true"></span><span class="grabando-texto"></span><span class="grabando-reloj"></span><span class="grabando-ir"></span>';
      barra.addEventListener('click', function () {
        if (!G) return;
        if (G.cortada) { pedirSeguir(null); return; }
        aLaApp({ tipo: 'grabacion-ir' });
      });
      document.body.appendChild(barra);
    }
    barra.hidden = !ver;
    document.documentElement.classList.toggle('con-barra', ver);
    if (!ver) return;
    barra.classList.toggle('pausa', G.pausada);
    barra.querySelector('.grabando-texto').textContent = G.cortada ? 'Se detuvo la grabación · toca para seguir' : G.pausada ? 'Junta en pausa' : 'Grabando la junta';
    barra.querySelector('.grabando-ir').textContent = G.cortada ? '' : 'Volver';
    pintarReloj();
  }
  function pintarReloj() {
    if (!barra || barra.hidden || !G) return;
    var t = G.cortada ? '' : '· ' + mmss(seg());
    var r = barra.querySelector('.grabando-reloj');
    if (r.textContent !== t) r.textContent = t;
    barra.setAttribute('aria-label', (G.cortada ? 'Se detuvo la grabación. Toca para seguir grabando.' : (G.pausada ? 'Junta en pausa, ' : 'Grabando la junta, ') + mmss(seg()) + '. Toca para volver a la junta.'));
  }

  // ---- Mensajes de la app ----
  function atender(d, responde) {
    if (d.tipo === 'grabar-estado') { responde({}); mandarPendientes(d.soloContar ? 45000 : 20000); }
    else if (d.tipo === 'grabar-empezar') {
      if (!JUNTA.test(String(d.junta || ''))) { responde({ motivo: 'error' }); return; }
      pedirEmpezar(d, responde);
    } else if (d.tipo === 'grabar-pausa') { pausar(); responde({}); }
    else if (d.tipo === 'grabar-seguir') seguir(responde);
    else if (d.tipo === 'grabar-terminar') terminar().then(function () { responde({}); });
    else if (d.tipo === 'grabacion-listo') {
      var k = String(d.junta || '') + '|' + Math.round(Number(d.n));
      if (!JUNTA.test(String(d.junta || '')) || !PARTES[k]) return;
      delete PARTES[k];
      delete enviados[k];
      tx(function (s) { s['delete'](k); });
      avisar();
    }
  }
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || typeof d !== 'object' || d.ecc !== 1 || typeof d.tipo !== 'string' || !ORIGEN_APP.test(e.origin) || !deLaApp(e.source)) return;
    var nueva = !app || app.ventana !== e.source;
    if (d.tipo === 'hola' || nueva) {
      // La app se abrió (o se volvió a abrir): la barra se ve hasta que la app diga otra cosa.
      if (!/^(grabar|grabacion)/.test(d.tipo) && d.tipo !== 'hola') return;
      app = { ventana: e.source, origen: e.origin };
      verBarra = true;
      pintarBarra();
      if (G) avisar();
      if (d.tipo === 'hola') return;
    }
    if (!/^grabar-|^grabacion-listo$/.test(d.tipo)) return;
    app = { ventana: e.source, origen: e.origin };
    if (d.tipo === 'grabar-barra') { verBarra = !!d.ver; pintarBarra(); return; }
    var id = (typeof d.id === 'string' && d.id.length <= 40) || (typeof d.id === 'number' && isFinite(d.id)) ? d.id : null;
    var fuente = e.source, origen = e.origin;
    var responde = function (extra) {
      var x = estado();
      for (var k in extra) x[k] = extra[k];
      x.ecc = 1;
      if (id !== null) x.id = id;
      try { fuente.postMessage(x, origen); } catch (z) { }
    };
    cargar().then(function () { atender(d, responde); });
  });
  document.addEventListener('visibilitychange', function () {
    if (!G) return;
    if (document.hidden) { G.oculto = Date.now(); borradorPedazo(G.p); return; }
    G.oculto = 0;
    if (!G.pausada && !pistaViva()) cortar();
    despierto();
    pintarBarra();
    avisar();
  });
  window.addEventListener('pagehide', function () { if (G) borradorPedazo(G.p); });
})();
