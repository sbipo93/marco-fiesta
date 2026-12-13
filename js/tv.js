/* Pantalla de la tele: el marco, el reproductor y el aviso de ruido.
   Recibe órdenes y niveles de volumen de los móviles a través de Enlace. */
(function () {
  'use strict';

  var C = Comun;
  function $(id) { return document.getElementById(id); }

  var marco = $('marco');
  var pantalla = $('pantalla');
  var barra = $('barra');

  var SIN_MICRO_MS = 3000;     // sin niveles durante este rato = no hay micro
  var MOVIL_PRESENTE_MS = 25000;
  var COLA_MAX = 50;

  function leer(clave) { try { return localStorage.getItem(clave); } catch (e) { return null; } }
  function guardar(clave, valor) { try { localStorage.setItem(clave, valor); } catch (e) { /* sin almacenamiento */ } }
  function clase(nombre, poner) { marco.classList[poner ? 'add' : 'remove'](nombre); }

  // ---------- estado ----------

  // La sala se conserva entre recargas para que el móvil no tenga que volver a escanear.
  var sala = leer('mf-sala');
  if (!C.salaValida(sala)) { sala = C.nuevaSala(); guardar('mf-sala', sala); }

  var limite = parseFloat(leer('mf-limite'));
  if (!C.limiteValido(limite)) { limite = C.LIMITE_INICIAL; }

  var empezado = false;
  var actual = null;           // lo que suena: { tipo, id, lista, indice, url, titulo }
  var cola = [];
  var pausa = false;

  var micro = { id: null, db: -100, visto: 0 };
  var habiaMicro = false;
  var movilVisto = 0;
  var detector = C.crearDetector();
  var alto = false;

  var tono = null;             // tono del contenido; null = paseo de colores
  var tonoPintado = null;      // lo que se ve: persigue a "tono" poco a poco
  var rojez = 0;               // 0 = tranquilo, 1 = aviso
  var colorPintado = '';
  var anchoPintado = '';

  var enlace = null;
  var conectado = false;
  var sinConexionDesde = Date.now();
  var indiceServidor = 0;

  // ---------- colocación ----------

  /* El hueco del reproductor es el mayor 16:9 que cabe dejando un borde
     arriba y a los lados y la barra abajo. Con el aviso activo la barra
     crece y el vídeo encoge: el marco "se come" la pantalla. */
  function colocar() {
    var W = window.innerWidth, H = window.innerHeight;
    var borde = Math.max(10, Math.round(W * 0.02));
    var alturaBarra = Math.round(W * (alto ? 0.085 : 0.045));
    var w = Math.max(160, Math.min(W - 2 * borde, (H - borde - alturaBarra) * 16 / 9));
    var h = w * 9 / 16;
    var x = Math.round((W - w) / 2);
    var y = Math.round(borde + (H - borde - alturaBarra - h) / 2);

    pantalla.style.left = x + 'px';
    pantalla.style.top = y + 'px';
    pantalla.style.width = Math.round(w) + 'px';
    pantalla.style.height = Math.round(h) + 'px';
    barra.style.height = alturaBarra + 'px';
    barra.style.paddingLeft = barra.style.paddingRight = x + 'px';
  }

  function vista(nombre, tipo) {
    clase('inicio', nombre === 'inicio');
    clase('espera', nombre === 'espera');
    clase('suena', nombre === 'suena');
    clase('youtube', tipo === 'youtube');
    clase('soundcloud', tipo === 'soundcloud');
  }

  // ---------- textos ----------

  var mensaje = null;          // aviso pasajero en la barra: { texto, hasta }

  function pintarTitulo() {
    var texto = '';
    if (mensaje && Date.now() < mensaje.hasta) { texto = mensaje.texto; }
    else if (actual) { texto = actual.titulo || (actual.tipo === 'youtube' ? 'YouTube' : 'SoundCloud'); }
    $('titulo').textContent = texto;
  }

  function avisoBreve(texto) {
    mensaje = { texto: texto, hasta: Date.now() + 4000 };
    pintarTitulo();
    setTimeout(pintarTitulo, 4100);
  }

  function pintarEspera() {
    var texto;
    if (!conectado) {
      texto = Date.now() - sinConexionDesde < 12000 ? 'Conectando…'
        : 'No consigo conectar. ¿Tiene internet la tele? Sigo intentándolo…';
    }
    else if (Date.now() - movilVisto < MOVIL_PRESENTE_MS) { texto = 'Móvil conectado. Pega un enlace en el móvil para poner música.'; }
    else { texto = 'Esperando al móvil…'; }
    $('espera-estado').textContent = texto;
  }

  // ---------- código QR ----------

  function direccionMando() {
    return location.href.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + 'mando.html';
  }

  function pintarQR() {
    var destino = direccionMando() + '?sala=' + sala + '&b=' + indiceServidor;
    var local = Enlace.servidorLocal();
    if (local) { destino += '&enlace=' + encodeURIComponent(local); }

    var q = qrcode(0, 'M');
    q.addData(destino);
    q.make();
    var n = q.getModuleCount(), escala = 8;
    var lienzo = $('qr');
    lienzo.width = lienzo.height = n * escala;
    var ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.fillStyle = '#000';
    for (var f = 0; f < n; f++) {
      for (var c = 0; c < n; c++) {
        if (q.isDark(f, c)) { ctx.fillRect(c * escala, f * escala, escala, escala); }
      }
    }
    lienzo.setAttribute('data-destino', destino);
  }

  // ---------- color del contenido ----------

  function tonoDeImagen(direccion, listo) {
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      try {
        var lienzo = document.createElement('canvas');
        lienzo.width = 32; lienzo.height = 18;
        var ctx = lienzo.getContext('2d');
        ctx.drawImage(img, 0, 0, 32, 18);
        listo(C.tonoDominante(ctx.getImageData(0, 0, 32, 18).data));
      } catch (e) {
        listo(null);     // imagen de otro sitio sin permiso para leerla
      }
    };
    img.onerror = function () { listo(null); };
    img.src = direccion;
  }

  function tonoDesde(direccion, de) {
    tonoDeImagen(direccion, function (h) {
      if (h !== null && actual === de) { tono = h; }
    });
  }

  /* Sin nada sonando, el marco pasea despacio por los colores sin pisar el rojo. */
  function paseo(ahora) {
    var fase = (ahora % 80000) / 80000;
    var ida = fase < 0.5 ? fase * 2 : 2 - fase * 2;
    return 50 + ida * 255;
  }

  // ---------- YouTube ----------

  var yt = { api: null, listo: false, cargando: false, espera: [], pendiente: null };

  function cargarYT(listo) {
    if (window.YT && window.YT.Player) { listo(); return; }
    yt.espera.push(listo);
    if (yt.cargando) { return; }
    yt.cargando = true;
    window.onYouTubeIframeAPIReady = function () {
      var e = yt.espera;
      yt.espera = [];
      for (var i = 0; i < e.length; i++) { e[i](); }
    };
    var s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = function () {
      yt.cargando = false;
      yt.espera = [];
      avisoBreve('No se puede cargar YouTube. ¿Hay internet?');
    };
    document.head.appendChild(s);
  }

  function ponerYT(a) {
    yt.pendiente = a;
    cargarYT(function () {
      if (yt.api) {
        if (yt.listo) { cargarPendienteYT(); }
        return;
      }
      yt.api = new YT.Player('yt', {
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, iv_load_policy: 3, fs: 0 },
        events: {
          onReady: function () { yt.listo = true; cargarPendienteYT(); },
          onStateChange: alCambiarYT,
          onError: alFallarYT
        }
      });
    });
  }

  function cargarPendienteYT() {
    var a = yt.pendiente;
    yt.pendiente = null;
    if (!a || a !== actual) { return; }
    if (a.lista) { yt.api.loadPlaylist({ list: a.lista, listType: 'playlist', index: a.indice || 0 }); }
    else { yt.api.loadVideoById(a.id); }
  }

  function quedanEnListaYT() {
    try {
      var lista = yt.api.getPlaylist();
      var i = yt.api.getPlaylistIndex();
      return !!lista && i >= 0 && i < lista.length - 1;
    } catch (e) {
      return false;
    }
  }

  function alCambiarYT(ev) {
    if (!actual || actual.tipo !== 'youtube') { return; }
    if (ev.data === 1) {                 // reproduciendo
      pausa = false;
      var d = yt.api.getVideoData ? yt.api.getVideoData() : null;
      if (d) {
        if (d.title) { actual.titulo = d.title; }
        if (d.video_id && d.video_id !== actual.visto) {
          actual.visto = d.video_id;
          tonoDesde('https://i.ytimg.com/vi/' + d.video_id + '/mqdefault.jpg', actual);
        }
      }
      pintarTitulo();
      publicar();
    } else if (ev.data === 2) {          // en pausa
      pausa = true;
      publicar();
    } else if (ev.data === 0) {          // terminado
      if (actual.lista && quedanEnListaYT()) { return; }   // la lista sigue sola
      siguiente(false);
    }
  }

  function alFallarYT() {
    if (!actual || actual.tipo !== 'youtube') { return; }
    var a = actual;
    avisoBreve('Ese vídeo no se puede ver aquí. Paso al siguiente.');
    setTimeout(function () {
      if (actual !== a) { return; }
      if (a.lista && quedanEnListaYT()) { yt.api.nextVideo(); } else { siguiente(false); }
    }, 2500);
  }

  function pararYT() {
    yt.pendiente = null;
    if (yt.api && yt.listo) { try { yt.api.stopVideo(); } catch (e) { /* aún sin vídeo */ } }
  }

  // ---------- SoundCloud ----------

  var sc = { widget: null, cargando: false, espera: [] };

  function cargarSC(listo) {
    if (window.SC && window.SC.Widget) { listo(); return; }
    sc.espera.push(listo);
    if (sc.cargando) { return; }
    sc.cargando = true;
    var s = document.createElement('script');
    s.src = 'https://w.soundcloud.com/player/api.js';
    s.onload = function () {
      var e = sc.espera;
      sc.espera = [];
      for (var i = 0; i < e.length; i++) { e[i](); }
    };
    s.onerror = function () {
      sc.cargando = false;
      sc.espera = [];
      avisoBreve('No se puede cargar SoundCloud. ¿Hay internet?');
    };
    document.head.appendChild(s);
  }

  function ponerSC(a) {
    var caja = $('sc-caja');
    caja.innerHTML = '';
    sc.widget = null;
    cargarSC(function () {
      if (a !== actual) { return; }
      var marcoSC = document.createElement('iframe');
      marcoSC.setAttribute('allow', 'autoplay');
      marcoSC.setAttribute('scrolling', 'no');
      marcoSC.src = 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(a.url) +
        '&auto_play=true&visual=true&hide_related=true&show_comments=false&show_teaser=false&show_reposts=false';
      caja.appendChild(marcoSC);

      var w = SC.Widget(marcoSC);
      var E = SC.Widget.Events;
      sc.widget = w;

      function leerPista() {
        w.getCurrentSound(function (pista) {
          if (a !== actual || !pista) { return; }
          a.titulo = pista.title + (pista.user && pista.user.username ? ' · ' + pista.user.username : '');
          var imagen = pista.artwork_url || (pista.user && pista.user.avatar_url);
          if (imagen && imagen !== a.visto) { a.visto = imagen; tonoDesde(imagen, a); }
          pintarTitulo();
          publicar();
        });
      }

      w.bind(E.READY, function () { if (a === actual) { leerPista(); } });
      w.bind(E.PLAY, function () { if (a === actual) { pausa = false; leerPista(); } });
      w.bind(E.PAUSE, function () { if (a === actual) { pausa = true; publicar(); } });
      w.bind(E.FINISH, function () {
        if (a !== actual) { return; }
        // En una lista de SoundCloud el propio reproductor pasa de pista.
        w.getSounds(function (pistas) {
          w.getCurrentSoundIndex(function (i) {
            if (a === actual && (!pistas || i >= pistas.length - 1)) { siguiente(false); }
          });
        });
      });
      w.bind(E.ERROR, function () {
        if (a !== actual) { return; }
        avisoBreve('Eso no se puede escuchar aquí. Paso al siguiente.');
        setTimeout(function () { if (actual === a) { siguiente(false); } }, 2500);
      });
    });
  }

  function pararSC() {
    sc.widget = null;
    $('sc-caja').innerHTML = '';
  }

  // ---------- reproducción ----------

  function reproducir(e) {
    actual = { tipo: e.tipo, id: e.id, lista: e.lista, indice: e.indice, url: e.url, titulo: '', visto: null };
    pausa = false;
    // Color provisional hasta que se pueda leer la carátula.
    tono = C.tonoDeTexto(e.id || e.lista || e.url);
    if (e.tipo === 'youtube') {
      pararSC();
      vista('suena', 'youtube');
      ponerYT(actual);
    } else {
      pararYT();
      vista('suena', 'soundcloud');
      ponerSC(actual);
    }
    pintarTitulo();
    publicar();
  }

  function detener() {
    pararYT();
    pararSC();
    actual = null;
    pausa = false;
    tono = null;
    vista('espera');
    pintarTitulo();
    pintarEspera();
    publicar();
  }

  /* manual = lo ha pedido alguien desde el móvil (no es que haya acabado la canción). */
  function siguiente(manual) {
    if (manual && actual && actual.tipo === 'youtube' && actual.lista && yt.listo && quedanEnListaYT()) {
      yt.api.nextVideo();
      return;
    }
    var e = cola.shift();
    if (e) { reproducir(e); } else { detener(); }
  }

  function alternar() {
    if (!actual) { return; }
    if (actual.tipo === 'youtube') {
      if (!yt.listo) { return; }
      if (yt.api.getPlayerState() === 1) { yt.api.pauseVideo(); } else { yt.api.playVideo(); }
    } else if (sc.widget) {
      sc.widget.toggle();
    }
  }

  // ---------- enlace con los móviles ----------

  function publicar() {
    if (!enlace) { return; }
    enlace.enviar('estado', {
      t: 'estado',
      empezado: empezado,
      actual: actual ? { tipo: actual.tipo, titulo: actual.titulo || '' } : null,
      cola: cola.length,
      pausa: pausa,
      limite: limite,
      micro: habiaMicro ? micro.id : null
    });
  }

  function alMensaje(m) {
    var ahora = Date.now();
    var e;
    switch (m.t) {
      case 'nivel':
        if (typeof m.db !== 'number' || !isFinite(m.db) || typeof m.id !== 'string' || m.id.length > 16) { return; }
        // Solo manda un micro a la vez; otro móvil entra si el primero calla.
        if (micro.id === null || micro.id === m.id || ahora - micro.visto >= SIN_MICRO_MS) {
          micro.id = m.id;
          micro.db = Math.max(-100, Math.min(6, m.db));
          micro.visto = ahora;
        }
        break;
      case 'hola':
        if (m.quiere) { publicar(); }
        break;
      case 'limite':
        if (!C.limiteValido(m.db)) { return; }
        limite = Math.round(m.db * 10) / 10;
        guardar('mf-limite', String(limite));
        publicar();
        break;
      case 'poner':
      case 'cola':
        e = C.elementoValido(m.e);
        if (!e) { return; }
        if (empezado && (m.t === 'poner' || !actual)) { reproducir(e); }
        else if (cola.length < COLA_MAX) { cola.push(e); publicar(); }
        break;
      case 'alternar':
        alternar();
        break;
      case 'siguiente':
        if (empezado) { siguiente(true); }
        break;
      default:
        return;
    }
    var estabaElMovil = ahora - movilVisto < MOVIL_PRESENTE_MS;
    movilVisto = ahora;
    if (!estabaElMovil) { pintarEspera(); }
  }

  function conectar() {
    enlace = Enlace.crear({
      sala: sala,
      escucha: 'tv',
      alMensaje: alMensaje,
      alCambiar: function (hay, indice) {
        if (conectado && !hay) { sinConexionDesde = Date.now(); }
        conectado = hay;
        if (hay) {
          indiceServidor = indice;
          pintarQR();
          publicar();
        }
        pintarEspera();
      }
    });
  }

  // ---------- bucle de pintado ----------

  function pintar() {
    var ahora = Date.now();
    var hayMicro = ahora - micro.visto < SIN_MICRO_MS;
    var db = hayMicro ? micro.db : -100;

    var antes = alto;
    if (hayMicro) { alto = detector(db, limite, ahora); }
    else { detector.reiniciar(); alto = false; }
    if (alto !== antes) { clase('alto', alto); colocar(); }

    if (hayMicro !== habiaMicro) {
      habiaMicro = hayMicro;
      if (!hayMicro) { micro.id = null; }
      clase('sin-micro', !hayMicro);
      publicar();
    }

    // Los tonos válidos caen todos entre el amarillo y el morado, así que ir
    // de uno a otro en línea recta nunca cruza el rojo.
    var meta = tono === null ? paseo(ahora) : tono;
    tonoPintado = tonoPintado === null ? meta : tonoPintado + (meta - tonoPintado) * 0.15;
    rojez += ((alto ? 1 : C.cercania(db, limite)) - rojez) * 0.25;
    var color = C.colorDeMarco(tonoPintado, rojez);
    var css = 'rgb(' + color[0] + ',' + color[1] + ',' + color[2] + ')';
    if (css !== colorPintado) { marco.style.backgroundColor = css; colorPintado = css; }

    // La raya del límite está al 75 % del medidor: 30 dB por debajo, 10 por encima.
    var lleno = hayMicro ? (db - (limite - 30)) / 40 : 0;
    var ancho = (Math.max(0, Math.min(1, lleno)) * 100).toFixed(1) + '%';
    if (ancho !== anchoPintado) { $('medidor-nivel').style.width = ancho; anchoPintado = ancho; }
  }

  // ---------- arranque ----------

  /* Hace falta una pulsación para que el navegador deje sonar vídeos solos. */
  function empezar() {
    if (empezado) { return; }
    empezado = true;
    var raiz = document.documentElement;
    var completa = raiz.requestFullscreen || raiz.webkitRequestFullscreen || raiz.webkitRequestFullScreen;
    if (completa) {
      try {
        var p = completa.call(raiz);
        if (p && p.then) { p.then(null, function () { /* el navegador no quiere: da igual */ }); }
      } catch (e) { /* da igual */ }
    }
    cargarYT(function () {});
    if (cola.length) { siguiente(false); } else { vista('espera'); publicar(); }
  }

  $('espera-url').textContent = direccionMando().replace(/^https?:\/\//, '');
  $('espera-sala').textContent = sala;
  $('sala-mini').textContent = 'Sala ' + sala;
  $('empezar').onclick = empezar;
  document.addEventListener('keydown', function (ev) {
    if (!empezado && (ev.keyCode === 13 || ev.keyCode === 32)) { ev.preventDefault(); empezar(); }
  });
  window.addEventListener('resize', colocar);

  colocar();
  pintar();
  pintarEspera();
  conectar();
  setInterval(pintar, 50);
  setInterval(publicar, 10000);
  setInterval(pintarEspera, 5000);
})();
