/* Lógica compartida por la tele y el móvil. No depende del navegador, así que
   también se carga desde Node en las pruebas. Está escrita sin sintaxis
   reciente porque los navegadores de las teles suelen ser antiguos. */
(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { raiz.Comun = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- código de sala ----------

  // Sin 0/O ni 1/I/L, que se confunden al leerlos en la tele.
  var LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var RE_SALA = /^[A-HJKMNP-Z2-9]{6}$/;

  function nuevaSala() {
    var n = 6, azar = [], i, s = '';
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      azar = crypto.getRandomValues(new Uint8Array(n));
    } else {
      for (i = 0; i < n; i++) { azar.push(Math.floor(Math.random() * 256)); }
    }
    for (i = 0; i < n; i++) { s += LETRAS.charAt(azar[i] % LETRAS.length); }
    return s;
  }

  function salaValida(s) { return typeof s === 'string' && RE_SALA.test(s); }

  // ---------- enlaces de música ----------

  var RE_VIDEO = /^[A-Za-z0-9_-]{11}$/;
  var RE_LISTA = /^[A-Za-z0-9_-]{10,64}$/;
  var RE_SOUNDCLOUD = /^https:\/\/(on\.)?soundcloud\.com\/[^\s"'<>\\]+$/;

  /* Convierte lo que pega la gente (a veces "Título https://…") en algo que
     la tele sabe reproducir, o en { error: motivo }. */
  function interpretarEnlace(texto) {
    texto = String(texto === undefined || texto === null ? '' : texto).replace(/^\s+|\s+$/g, '');
    if (!texto) { return { error: 'vacio' }; }

    var m = /https?:\/\/[^\s]+/i.exec(texto);
    var bruto = m ? m[0] : texto;
    if (!m) {
      if (/\s/.test(bruto) || bruto.indexOf('.') < 0) { return { error: 'no-enlace' }; }
      bruto = 'https://' + bruto;
    }

    var u;
    try { u = new URL(bruto); } catch (e) { return { error: 'no-enlace' }; }
    var host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    var partes = u.pathname.split('/').filter(function (p) { return p; });

    if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
      var id = null;
      var lista = u.searchParams.get('list');
      if (host === 'youtu.be') { id = partes[0]; }
      else if (partes[0] === 'watch') { id = u.searchParams.get('v'); }
      else if (['shorts', 'embed', 'live', 'v'].indexOf(partes[0]) >= 0) { id = partes[1]; }

      id = RE_VIDEO.test(id || '') ? id : null;
      lista = RE_LISTA.test(lista || '') ? lista : null;
      // Las "mezclas" automáticas (RD…) no se pueden cargar incrustadas.
      var mezcla = lista && lista.indexOf('RD') === 0;
      if (mezcla) { lista = null; }

      if (!id && !lista) { return { error: mezcla ? 'mezcla' : 'youtube-raro' }; }
      var r = { tipo: 'youtube', id: id, lista: lista };
      var pos = parseInt(u.searchParams.get('index'), 10);
      if (lista && pos >= 1 && pos <= 500) { r.indice = pos - 1; }
      return r;
    }

    if (host === 'soundcloud.com' || host === 'on.soundcloud.com') {
      if (!partes.length) { return { error: 'soundcloud-raro' }; }
      var limpio = 'https://' + host + u.pathname.replace(/\/+$/, '');
      if (limpio.length > 300 || !RE_SOUNDCLOUD.test(limpio)) { return { error: 'soundcloud-raro' }; }
      return { tipo: 'soundcloud', url: limpio };
    }

    if (host === 'open.spotify.com' || host === 'spotify.link' || host === 'spotify.com') {
      return { error: 'spotify' };
    }
    return { error: 'no-soportado' };
  }

  /* La tele no se fía de lo que llega por la red: devuelve una copia limpia
     del elemento, o null si no tiene buena pinta. */
  function elementoValido(e) {
    if (!e || typeof e !== 'object') { return null; }
    if (e.tipo === 'youtube') {
      var id = typeof e.id === 'string' && RE_VIDEO.test(e.id) ? e.id : null;
      var lista = typeof e.lista === 'string' && RE_LISTA.test(e.lista) ? e.lista : null;
      if (!id && !lista) { return null; }
      var r = { tipo: 'youtube', id: id, lista: lista };
      if (lista && typeof e.indice === 'number' && e.indice >= 0 && e.indice < 500) {
        r.indice = Math.floor(e.indice);
      }
      return r;
    }
    if (e.tipo === 'soundcloud') {
      if (typeof e.url !== 'string' || e.url.length > 300 || !RE_SOUNDCLOUD.test(e.url)) { return null; }
      return { tipo: 'soundcloud', url: e.url };
    }
    return null;
  }

  // ---------- ruido ----------

  var LIMITE_INICIAL = -20;   // dB respecto al máximo del micro; se ajusta desde el móvil
  var LIMITE_MIN = -70;
  var LIMITE_MAX = 0;
  var MARGEN_DB = 6;          // el marco empieza a enrojecer 6 dB antes del límite

  function dbDeCuadrado(mediaCuadrados) {
    return mediaCuadrados > 1e-10 ? 10 * Math.log(mediaCuadrados) / Math.LN10 : -100;
  }

  function limiteValido(db) {
    return typeof db === 'number' && isFinite(db) && db >= LIMITE_MIN && db <= LIMITE_MAX;
  }

  /* 0 = sala tranquila, 1 = en el límite o por encima. */
  function cercania(db, limite) {
    var x = (db - (limite - MARGEN_DB)) / MARGEN_DB;
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }

  /* Decide cuándo saltar el aviso. Pide que el ruido aguante un rato por
     encima del límite (una palmada no cuenta) y que baje con algo de holgura
     durante unos segundos antes de quitarlo, para que no parpadee. */
  function crearDetector(opciones) {
    var o = opciones || {};
    var subirMs = o.subirMs || 1200;
    var bajarMs = o.bajarMs || 3000;
    var holgura = o.holguraDb || 2;
    var alto = false;
    var desde = null;

    function paso(db, limite, ahora) {
      var cambia = alto ? db < limite - holgura : db >= limite;
      if (!cambia) { desde = null; return alto; }
      if (desde === null) { desde = ahora; }
      if (ahora - desde >= (alto ? bajarMs : subirMs)) { alto = !alto; desde = null; }
      return alto;
    }
    paso.reiniciar = function () { alto = false; desde = null; };
    return paso;
  }

  // ---------- color ----------

  function hslARgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs((h / 60) % 2 - 1));
    var m = l - c / 2;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  /* Color del marco: el tono del contenido girado hacia el rojo según la
     "rojez" (0 = tranquilo, 1 = aviso). Se gira por el lado corto de la rueda
     de color (verde → amarillo → rojo, azul → morado → rojo) para que el
     camino sea siempre de colores vivos y no pase por grises. */
  function colorDeMarco(tono, rojez) {
    var r = rojez < 0 ? 0 : rojez > 1 ? 1 : rojez;
    var h = tono <= 180 ? tono * (1 - r) : tono + (360 - tono) * r;
    return hslARgb(h, 0.72 + 0.23 * r, 0.46 + 0.06 * r);
  }

  /* El rojo está reservado para el aviso: un contenido rojizo se lleva al
     dorado o al morado para que el cambio a rojo siempre se note. */
  var ROJO_DESDE = 320, ROJO_HASTA = 40;
  function tonoSeguro(h) {
    h = ((h % 360) + 360) % 360;
    if (h >= ROJO_DESDE) { return 295; }
    if (h <= ROJO_HASTA) { return 50; }
    return h;
  }

  /* Tono de reserva, estable para un mismo texto, por si no hay imagen. */
  function tonoDeTexto(s) {
    var n = 0, i;
    s = String(s);
    for (i = 0; i < s.length; i++) { n = (n * 31 + s.charCodeAt(i)) % 100003; }
    return ROJO_HASTA + 10 + n % (ROJO_DESDE - ROJO_HASTA - 20);
  }

  /* Tono dominante de una imagen (datos RGBA de un canvas). Pesan más los
     píxeles vivos; una imagen gris o casi negra devuelve null. */
  function tonoDominante(datos) {
    var sx = 0, sy = 0, peso = 0, n = datos.length / 4, i;
    for (i = 0; i < datos.length; i += 4) {
      var r = datos[i], g = datos[i + 1], b = datos[i + 2];
      var max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (max === min) { continue; }
      var sat = (max - min) / max;
      var w = sat * sat * (max / 255);
      if (w < 0.04) { continue; }
      var h;
      if (max === r) { h = ((g - b) / (max - min)) % 6; }
      else if (max === g) { h = (b - r) / (max - min) + 2; }
      else { h = (r - g) / (max - min) + 4; }
      var ang = h * Math.PI / 3;
      sx += Math.cos(ang) * w;
      sy += Math.sin(ang) * w;
      peso += w;
    }
    if (!n || peso / n < 0.01) { return null; }
    // Colores opuestos a partes iguales se anulan: tampoco hay dominante.
    if (Math.sqrt(sx * sx + sy * sy) / peso < 0.15) { return null; }
    var tono = Math.atan2(sy, sx) * 180 / Math.PI;
    return tonoSeguro(tono);
  }

  return {
    nuevaSala: nuevaSala,
    salaValida: salaValida,
    interpretarEnlace: interpretarEnlace,
    elementoValido: elementoValido,
    LIMITE_INICIAL: LIMITE_INICIAL,
    LIMITE_MIN: LIMITE_MIN,
    LIMITE_MAX: LIMITE_MAX,
    MARGEN_DB: MARGEN_DB,
    dbDeCuadrado: dbDeCuadrado,
    limiteValido: limiteValido,
    cercania: cercania,
    crearDetector: crearDetector,
    hslARgb: hslARgb,
    colorDeMarco: colorDeMarco,
    tonoSeguro: tonoSeguro,
    tonoDeTexto: tonoDeTexto,
    tonoDominante: tonoDominante
  };
});
