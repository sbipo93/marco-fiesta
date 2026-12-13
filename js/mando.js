/* Página del móvil: mide el ruido con el micrófono y hace de mando.
   A la tele solo le manda el nivel (un número); el sonido no sale del móvil. */
(function () {
  'use strict';

  var C = Comun;
  function $(id) { return document.getElementById(id); }
  function ver(el, si) { el.hidden = !si; }

  var parametros = new URLSearchParams(location.search);
  var sala = (parametros.get('sala') || '').toUpperCase();
  var servidor = parseInt(parametros.get('b'), 10);
  var miId = Math.random().toString(36).slice(2, 10);

  var TELE_PRESENTE_MS = 25000;
  var TEXTO_CALIBRAR = 'Calibrar con el ruido de ahora';
  var MENSAJES = {
    'vacio': 'Pega primero un enlace.',
    'no-enlace': 'Eso no parece un enlace.',
    'youtube-raro': 'No encuentro el vídeo en ese enlace de YouTube.',
    'mezcla': 'Las mezclas automáticas de YouTube no se pueden poner. Prueba con un vídeo o una lista normal.',
    'soundcloud-raro': 'No encuentro la canción en ese enlace de SoundCloud.',
    'spotify': 'Spotify todavía no está. Por ahora solo valen YouTube y SoundCloud.',
    'no-soportado': 'Por ahora solo valen enlaces de YouTube y SoundCloud.'
  };

  // ---------- sin sala en la dirección: se pide el código ----------

  if (!C.salaValida(sala)) {
    ver($('entrar'), true);
    $('conexion').textContent = 'Sin sala';
    $('entrar').onsubmit = function (ev) {
      ev.preventDefault();
      var codigo = $('entrar-sala').value.replace(/\s/g, '').toUpperCase();
      if (!C.salaValida(codigo)) { ver($('entrar-error'), true); return; }
      parametros.set('sala', codigo);
      location.search = '?' + parametros.toString();
    };
    return;
  }

  ver($('micro'), true);
  ver($('musica'), true);

  // ---------- conexión con la tele ----------

  var conectado = false;
  var sinConexionDesde = Date.now();
  var estado = null;           // lo último que ha contado la tele
  var teleVista = 0;

  function hayTele() { return conectado && Date.now() - teleVista < TELE_PRESENTE_MS; }

  function pintarConexion() {
    var chip = $('conexion');
    var texto;
    if (!conectado) { texto = Date.now() - sinConexionDesde < 12000 ? 'Conectando…' : 'Sin conexión. Sigo intentándolo…'; }
    else if (!hayTele()) { texto = 'Sala ' + sala + ' · buscando la tele…'; }
    else if (estado && !estado.empezado) { texto = 'Pulsa OK en la tele'; }
    else { texto = 'Sala ' + sala + ' · tele conectada'; }
    chip.textContent = texto;
    chip.className = 'chip' + (hayTele() ? ' bien' : '');
  }

  function saludar() {
    // "quiere" pide a la tele que cuente su estado ya, sin esperar a su turno.
    enlace.enviar('tv', { t: 'hola', id: miId, quiere: Date.now() - teleVista > 12000 });
  }

  var enlace = Enlace.crear({
    sala: sala,
    escucha: 'estado',
    indice: isNaN(servidor) ? 0 : servidor,
    alMensaje: function (m) {
      if (m.t !== 'estado') { return; }
      estado = m;
      teleVista = Date.now();
      pintarEstado();
    },
    alCambiar: function (hay) {
      if (conectado && !hay) { sinConexionDesde = Date.now(); }
      conectado = hay;
      if (hay) { saludar(); }
      pintarConexion();
    }
  });

  setInterval(function () {
    if (conectado) { saludar(); }
    pintarConexion();
  }, 8000);

  // ---------- lo que cuenta la tele ----------

  function pintarEstado() {
    var a = estado.actual;
    $('sonando').textContent = a ? (a.titulo || 'Cargando…') : 'Nada sonando';
    $('alternar').textContent = estado.pausa ? 'Seguir' : 'Pausa';
    $('alternar').disabled = !a;
    $('siguiente').disabled = !a;
    $('cola').textContent = estado.cola ? 'En cola: ' + estado.cola : '';
    if (!tocandoLimite && C.limiteValido(estado.limite)) { ponerLimite(estado.limite, false); }
    pintarMicro();
    pintarConexion();
  }

  // ---------- límite ----------

  var limite = C.LIMITE_INICIAL;
  var tocandoLimite = false;

  function fraccion(db) {
    var f = (db - C.LIMITE_MIN) / (C.LIMITE_MAX - C.LIMITE_MIN);
    return Math.max(0, Math.min(1, f));
  }

  function ponerLimite(db, enviar) {
    limite = Math.round(Math.max(C.LIMITE_MIN, Math.min(C.LIMITE_MAX, db)));
    $('limite').value = limite;
    $('medidor-limite').style.left = (fraccion(limite) * 100) + '%';
    if (enviar) { enlace.enviar('tv', { t: 'limite', db: limite }); }
  }

  $('limite').oninput = function () {
    tocandoLimite = true;
    ponerLimite(parseFloat(this.value), false);
  };
  $('limite').onchange = function () {
    ponerLimite(parseFloat(this.value), true);
    setTimeout(function () { tocandoLimite = false; }, 1000);
  };

  // ---------- micrófono ----------

  var audio = null;            // { ctx, flujo, analizador, datos, reloj }
  var tramos = [];             // potencia media de los últimos tramos (medio segundo)
  var nivelDb = -100;
  var ultimoEnvio = 0;
  var calibracion = null;      // { suma, n, hasta }
  var cerrojo = null;          // para que no se apague la pantalla

  function falloMicro(texto) {
    $('micro-error').textContent = texto;
    ver($('micro-error'), true);
  }

  function pintarMicro() {
    var boton = $('micro-boton');
    var texto;
    if (!audio) { texto = 'Apagado. La tele no sabe cuánto ruido hay.'; }
    else if (estado && estado.micro && estado.micro !== miId) { texto = 'Otro móvil ya hace de micrófono.'; }
    else { texto = 'Escuchando. Solo se envía el nivel de ruido, no el sonido.'; }
    $('micro-estado').textContent = texto;
    boton.textContent = audio ? 'Apagar micrófono' : 'Activar micrófono';
    boton.className = audio ? 'secundario' : 'principal';
    $('calibrar').disabled = !audio || !!calibracion;
    if (!audio) {
      $('medidor-nivel').style.width = '0';
      $('medidor').className = '';
    }
  }

  function pedirCerrojo() {
    if (!navigator.wakeLock || !audio) { return; }
    navigator.wakeLock.request('screen').then(function (c) { cerrojo = c; }, function () { /* sin permiso: da igual */ });
  }

  function activar() {
    ver($('micro-error'), false);
    var Contexto = window.AudioContext || window.webkitAudioContext;
    if (!Contexto || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      falloMicro('Este navegador no deja usar el micrófono. Abre la página en Chrome o Safari.');
      return;
    }
    // El contexto de audio se crea dentro de la pulsación: iOS no lo arranca si no.
    var ctx = new Contexto();
    var boton = $('micro-boton');
    boton.disabled = true;

    // Sin los "arreglos" del micro (control de ganancia, etc.): falsean el nivel.
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    }).then(function (flujo) {
      var analizador = ctx.createAnalyser();
      analizador.fftSize = 2048;
      analizador.smoothingTimeConstant = 0;
      ctx.createMediaStreamSource(flujo).connect(analizador);
      if (ctx.state === 'suspended') { ctx.resume(); }
      tramos = [];
      audio = {
        ctx: ctx,
        flujo: flujo,
        analizador: analizador,
        datos: new Float32Array(analizador.fftSize),
        reloj: setInterval(medir, 125)
      };
      pedirCerrojo();
    }, function (e) {
      ctx.close();
      falloMicro(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
        ? 'No hay permiso para usar el micrófono. Dáselo a esta página en los ajustes del navegador.'
        : 'No se ha podido abrir el micrófono.');
    }).then(function () {
      boton.disabled = false;
      pintarMicro();
    });
  }

  function apagar() {
    if (!audio) { return; }
    clearInterval(audio.reloj);
    audio.flujo.getTracks().forEach(function (pista) { pista.stop(); });
    audio.ctx.close();
    audio = null;
    calibracion = null;
    $('calibrar').textContent = TEXTO_CALIBRAR;
    if (cerrojo) { cerrojo.release(); cerrojo = null; }
    pintarMicro();
  }

  function medir() {
    var d = audio.datos, suma = 0, i;
    audio.analizador.getFloatTimeDomainData(d);
    for (i = 0; i < d.length; i++) { suma += d[i] * d[i]; }
    var potencia = suma / d.length;

    // Media de potencia del último medio segundo: una palmada pesa poco.
    tramos.push(potencia);
    if (tramos.length > 4) { tramos.shift(); }
    var media = 0;
    for (i = 0; i < tramos.length; i++) { media += tramos[i]; }
    nivelDb = C.dbDeCuadrado(media / tramos.length);

    var ahora = Date.now();
    if (ahora - ultimoEnvio >= 250) {
      ultimoEnvio = ahora;
      enlace.enviar('tv', { t: 'nivel', id: miId, db: Math.round(nivelDb * 10) / 10 });
    }

    if (calibracion) {
      calibracion.suma += potencia;
      calibracion.n += 1;
      if (ahora >= calibracion.hasta) {
        // El ruido medido queda justo donde el marco empieza a cambiar de
        // color; el límite, un poco por encima.
        ponerLimite(C.dbDeCuadrado(calibracion.suma / calibracion.n) + C.MARGEN_DB, true);
        calibracion = null;
        $('calibrar').textContent = TEXTO_CALIBRAR;
        pintarMicro();
      }
    }

    $('medidor-nivel').style.width = (fraccion(nivelDb) * 100).toFixed(1) + '%';
    $('medidor').className = nivelDb >= limite ? 'alto' : '';
  }

  $('micro-boton').onclick = function () { if (audio) { apagar(); } else { activar(); } };

  $('calibrar').onclick = function () {
    if (!audio || calibracion) { return; }
    calibracion = { suma: 0, n: 0, hasta: Date.now() + 3000 };
    this.textContent = 'Midiendo tres segundos…';
    pintarMicro();
  };

  // Al volver a la página, el navegador puede haber dormido el audio y soltado el cerrojo.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !audio) { return; }
    if (audio.ctx.state === 'suspended') { audio.ctx.resume(); }
    pedirCerrojo();
  });

  // ---------- música ----------

  var relojOk = null;

  function mandarEnlace(orden) {
    var campo = $('enlace');
    var error = $('musica-error');
    ver(error, false);
    ver($('musica-ok'), false);

    var e = C.interpretarEnlace(campo.value);
    var fallo = e.error ? MENSAJES[e.error]
      : !hayTele() ? 'No encuentro la tele. ¿Está abierta la página en ella?'
      : !enlace.enviar('tv', { t: orden, e: e }) ? 'No hay conexión. Prueba otra vez.'
      : null;
    if (fallo) {
      error.textContent = fallo;
      ver(error, true);
      return;
    }
    campo.value = '';
    ver($('musica-ok'), true);
    clearTimeout(relojOk);
    relojOk = setTimeout(function () { ver($('musica-ok'), false); }, 2500);
  }

  $('poner').onclick = function () { mandarEnlace('poner'); };
  $('encolar').onclick = function () { mandarEnlace('cola'); };
  $('alternar').onclick = function () { enlace.enviar('tv', { t: 'alternar' }); };
  $('siguiente').onclick = function () { enlace.enviar('tv', { t: 'siguiente' }); };

  if (navigator.clipboard && navigator.clipboard.readText) {
    $('pegar').onclick = function () {
      navigator.clipboard.readText().then(function (texto) {
        $('enlace').value = texto;
      }, function () {
        $('enlace').focus();     // sin permiso: que pegue a mano
      });
    };
  } else {
    ver($('pegar'), false);
  }

  ponerLimite(limite, false);
  $('alternar').disabled = true;
  $('siguiente').disabled = true;
  pintarMicro();
  pintarConexion();
})();
