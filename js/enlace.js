/* Enlace entre la tele y los móviles.

   No se ven directamente: los dos se conectan a un servidor público de
   mensajes (MQTT sobre WebSocket) y hablan en los canales de su sala.
   Canales: "tv" (lo que los móviles mandan a la tele) y "estado" (lo que la
   tele cuenta a los móviles). Por ahí solo viajan números de volumen y
   enlaces de música; el sonido del micro no sale del móvil. */
var Enlace = (function () {
  'use strict';

  var SERVIDORES = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt'
  ];
  var PREFIJO = 'marcofiesta/v1/';

  /* Solo al desarrollar en local: ?enlace=ws://localhost:1884/mqtt */
  function servidorLocal() {
    var h = location.hostname;
    if (h !== 'localhost' && h !== '127.0.0.1') { return null; }
    var m = /[?&]enlace=([^&#]+)/.exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }

  /* opciones:
       sala       código de sala
       escucha    canal que se quiere recibir: 'tv' o 'estado'
       indice     servidor a usar; sin él se prueban en orden hasta que uno conecta
       alMensaje  function (objeto)
       alCambiar  function (conectado, indice) */
  function crear(opciones) {
    var local = servidorLocal();
    var lista = local ? [local] : SERVIDORES;
    var fijo = typeof opciones.indice === 'number' && opciones.indice >= 0 && opciones.indice < lista.length;
    var indice = fijo ? opciones.indice : 0;
    var base = PREFIJO + opciones.sala + '/';
    var cliente = null;
    var conectado = false;
    var conectoAlgunaVez = false;
    var cerrado = false;
    var espera = null;

    function intentar() {
      if (cerrado) { return; }
      var c = new Paho.Client(lista[indice], 'mf-' + Math.random().toString(36).slice(2, 12));
      cliente = c;

      c.onMessageArrived = function (m) {
        if (c !== cliente) { return; }
        var obj;
        try { obj = JSON.parse(m.payloadString); } catch (e) { return; }
        if (obj && typeof obj === 'object') { opciones.alMensaje(obj); }
      };

      c.onConnectionLost = function () {
        if (c !== cliente || cerrado) { return; }
        conectado = false;
        opciones.alCambiar(false, indice);
        reintentar();
      };

      c.connect({
        timeout: 8,
        keepAliveInterval: 30,
        cleanSession: true,
        onSuccess: function () {
          if (c !== cliente || cerrado) { return; }
          conectado = true;
          conectoAlgunaVez = true;
          c.subscribe(base + opciones.escucha);
          opciones.alCambiar(true, indice);
        },
        onFailure: function () {
          if (c !== cliente || cerrado) { return; }
          // Los móviles van al servidor que eligió la tele, así que solo se
          // cambia de servidor mientras nadie haya llegado a conectarse.
          if (!fijo && !conectoAlgunaVez) { indice = (indice + 1) % lista.length; }
          reintentar();
        }
      });
    }

    function reintentar() {
      clearTimeout(espera);
      espera = setTimeout(intentar, 2000);
    }

    function enviar(canal, objeto) {
      if (!conectado) { return false; }
      try {
        cliente.send(base + canal, JSON.stringify(objeto), 0, false);
        return true;
      } catch (e) {
        return false;
      }
    }

    function cerrar() {
      cerrado = true;
      clearTimeout(espera);
      try { cliente.disconnect(); } catch (e) { /* ya estaba cerrado */ }
    }

    intentar();
    return { enviar: enviar, cerrar: cerrar };
  }

  return { crear: crear, servidorLocal: servidorLocal };
})();
