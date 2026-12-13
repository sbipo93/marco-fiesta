# Marco Fiesta

Una página web para la tele del salón cuando hay fiesta. Lo que suena (YouTube
o SoundCloud) se ve dentro de un marco de color, y un móvil hace de micrófono:
cuando el ruido de la sala se acerca al límite el marco va girando hacia el
rojo, y si lo pasa durante un rato sale el aviso **«Volumen muy alto»**.

Es una web, no una aplicación de una marca concreta, para que valga en
cualquier tele con navegador (LG, Samsung, Android TV…) o en un portátil
conectado por HDMI.

## Cómo se usa

1. En la tele, abre la página en el navegador y pulsa **OK**.
2. Escanea con el móvil el código QR que sale en pantalla.
3. En el móvil:
   - **Activar micrófono**. Con la fiesta a un volumen normal, pulsa
     **Calibrar con el ruido de ahora**; el límite queda un poco por encima.
     También se puede mover a mano.
   - Pega un enlace de YouTube o de SoundCloud y pulsa **Poner ahora** o
     **A la cola**.

El móvil que hace de micro tiene que quedarse con la página abierta y la
pantalla encendida (la propia página intenta que no se apague). Mejor
enchufado y lejos de los altavoces. Pueden entrar más móviles para poner
música; solo uno hace de micro a la vez.

## Cómo funciona

```
 móvil (mando.html)                              tele (index.html)
 ─ mide el ruido con el micro      nivel ──▶     ─ pinta el marco y el aviso
 ─ manda enlaces y órdenes       órdenes ──▶     ─ reproduce YouTube / SoundCloud
                                 ◀── estado      ─ cuenta qué suena y el límite
                  (servidor público de mensajes)
```

- **El ruido** se mide en el móvil como la potencia media del último medio
  segundo, en decibelios respecto al máximo del micro. No es una medida
  calibrada en dB reales: por eso el límite se ajusta en cada sitio. A la tele
  solo viaja ese número, cuatro veces por segundo; el sonido no sale del móvil.
- **El marco** empieza a girar hacia el rojo 6 dB antes del límite. El aviso
  salta si el ruido aguanta por encima algo más de un segundo (una palmada no
  cuenta) y se quita cuando lleva tres segundos por debajo.
- **El color** del marco sale de la carátula de lo que suena. El rojo queda
  reservado para el aviso: un contenido rojizo se lleva al dorado o al morado.
- **Tele y móvil no se ven directamente.** Los dos se conectan a un servidor
  público y gratuito de mensajes (MQTT sobre WebSocket) y hablan en los canales
  de su sala, que es el código de seis letras de la pantalla.

## Límites que conviene conocer

- **Spotify no está.** Su reproductor incrustado no da canciones enteras sin
  iniciar sesión en la tele. Por ahora, YouTube y SoundCloud.
- **Mide el ruido total**, música incluida: no distingue voces de altavoces.
- **El servidor de mensajes es público y provisional.** Cualquiera que
  supiera el nombre de los canales podría leer los niveles o mandar un enlace
  a la tele. Para uso propio vale; antes de publicar la aplicación hay que
  cambiarlo por un servidor propio (todo ese trato está en `js/enlace.js`).
- **Vídeos que no dejan incrustarse** (algunos de música con derechos): la
  tele lo dice y pasa al siguiente.
- **Los enlaces cortos de SoundCloud** (`on.soundcloud.com/…`, los que da su
  aplicación al compartir) se aceptan pero están sin probar.
- **Hace falta https** para que el móvil deje usar el micrófono.

## Qué está probado y qué no

Probado en un navegador de escritorio con micrófono simulado: conexión entre
tele y móvil, medida y calibración, cambio de color, aviso, cola, pausa y
siguiente (`npm run e2e`), y SoundCloud real sonando dentro del marco.

Sin probar todavía, porque hace falta el aparato de verdad:

- el navegador de una tele LG (o de cualquier otra tele);
- YouTube real dentro del marco: en la prueba automática se usa un doble;
- los servidores públicos de mensajes desde una red doméstica;
- el micrófono de un móvil de verdad (Android y iPhone).

## Desarrollo

No hay paso de compilación: son archivos estáticos.

```
npm install       # solo para el servidor local y las pruebas
npm run dev       # web en :8080 y servidor de mensajes en :1884
npm test          # pruebas de la lógica (js/comun.js)
npm run e2e       # tele + móvil en Chromium; necesita Playwright
```

En local el micrófono del móvil solo funciona desde el mismo ordenador
(`localhost`); desde otro aparato hace falta https.

| Archivo | Qué hace |
| --- | --- |
| `index.html`, `css/tv.css`, `js/tv.js` | Pantalla de la tele: marco, reproductor, aviso |
| `mando.html`, `css/mando.css`, `js/mando.js` | Página del móvil: micrófono y mando |
| `js/comun.js` | Lógica sin navegador: enlaces, ruido, color |
| `js/enlace.js` | Conexión entre tele y móviles |
| `dev/` | Servidor local y prueba de punta a punta |

El código de la tele (`comun.js`, `enlace.js`, `tv.js` y `tv.css`) evita
sintaxis y CSS recientes a propósito: los navegadores de las teles suelen ir
años por detrás.

## Código de terceros

- `vendor/paho-mqtt-min.js`: Eclipse Paho JavaScript Client 1.1.0, con licencia
  EPL 1.0 / EDL 1.0 (texto de la EDL en `vendor/paho-mqtt.LICENSE`).
- `vendor/qrcode.js`: QR Code Generator de Kazuhiko Arase 2.0.4, licencia MIT
  (en la cabecera del archivo).
