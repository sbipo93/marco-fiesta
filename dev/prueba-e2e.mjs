/* Prueba de punta a punta: una "tele" y un "móvil" de verdad (Chromium), con
   un micrófono simulado que primero suena flojo y luego fuerte.

   Necesita Playwright instalado (npm i -g playwright, o el que ya trae el
   entorno). YouTube se sustituye por un doble para no depender de internet.

     npm run e2e            deja capturas en dev/capturas/ */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { arrancar } from './servidor.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const CAPTURAS = fileURLToPath(new URL('./capturas/', import.meta.url));

/* Ruido blanco a un nivel dado (dB respecto al máximo), 48 kHz estéreo. */
function wavDeRuido(db, segundos = 4) {
  const muestras = 48000 * segundos;
  const amplitud = Math.pow(10, db / 20) * Math.sqrt(3);
  const datos = Buffer.alloc(muestras * 4);
  for (let i = 0; i < muestras; i++) {
    const v = Math.round((Math.random() * 2 - 1) * amplitud * 32767);
    datos.writeInt16LE(v, i * 4);
    datos.writeInt16LE(v, i * 4 + 2);
  }
  const cabecera = Buffer.alloc(44);
  cabecera.write('RIFF', 0); cabecera.writeUInt32LE(36 + datos.length, 4); cabecera.write('WAVEfmt ', 8);
  cabecera.writeUInt32LE(16, 16); cabecera.writeUInt16LE(1, 20); cabecera.writeUInt16LE(2, 22);
  cabecera.writeUInt32LE(48000, 24); cabecera.writeUInt32LE(48000 * 4, 28);
  cabecera.writeUInt16LE(4, 32); cabecera.writeUInt16LE(16, 34);
  cabecera.write('data', 36); cabecera.writeUInt32LE(datos.length, 40);
  return Buffer.concat([cabecera, datos]);
}

/* PNG liso de 32×18 para hacer de carátula. */
function pngLiso([r, g, b]) {
  const trozo = (tipo, cuerpo) => {
    const c = Buffer.concat([Buffer.from(tipo), cuerpo]);
    let crc = ~0;
    for (const byte of c) { crc ^= byte; for (let k = 0; k < 8; k++) { crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); } }
    const largo = Buffer.alloc(4); largo.writeUInt32BE(cuerpo.length);
    const suma = Buffer.alloc(4); suma.writeUInt32BE(~crc >>> 0);
    return Buffer.concat([largo, c, suma]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(32, 0); ihdr.writeUInt32BE(18, 4); ihdr[8] = 8; ihdr[9] = 2;
  const fila = Buffer.concat([Buffer.from([0]), Buffer.alloc(32 * 3, Buffer.from([r, g, b]))]);
  const filas = Buffer.concat(Array(18).fill(fila));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo('IHDR', ihdr), trozo('IDAT', deflateSync(filas)), trozo('IEND', Buffer.alloc(0))
  ]);
}

/* Doble de la API de YouTube: apunta qué se le pide y avisa como la real. */
const YOUTUBE_DE_PEGA = `
  window.YT = { Player: function (id, opciones) {
    var yo = this, hueco = document.getElementById(id), marco = document.createElement('iframe');
    marco.id = id; marco.srcdoc = '<body style="margin:0;background:#123;color:#9ab;font:6vw sans-serif;display:flex;align-items:center;justify-content:center;height:100vh">vídeo</body>';
    hueco.parentNode.replaceChild(marco, hueco);
    window.__yt = yo;
    yo.video = null; yo.estado = -1;
    function cambiar(e) { yo.estado = e; opciones.events.onStateChange({ data: e }); }
    yo.loadVideoById = function (v) { yo.video = v; setTimeout(function () { cambiar(1); }, 30); };
    yo.loadPlaylist = function (o) { yo.video = 'lista:' + o.list; setTimeout(function () { cambiar(1); }, 30); };
    yo.getVideoData = function () { return { title: 'Canción ' + yo.video, video_id: yo.video }; };
    yo.getPlayerState = function () { return yo.estado; };
    yo.pauseVideo = function () { cambiar(2); };
    yo.playVideo = function () { cambiar(1); };
    yo.stopVideo = function () { yo.estado = 5; };
    yo.getPlaylist = function () { return null; };
    yo.getPlaylistIndex = function () { return -1; };
    yo.terminar = function () { cambiar(0); };
    setTimeout(function () { opciones.events.onReady({}); }, 10);
  } };
  setTimeout(function () { window.onYouTubeIframeAPIReady(); }, 0);
`;

const pasos = [];
const errores = [];      // errores de JavaScript en cualquiera de las páginas
async function paso(nombre, fn) {
  await fn();
  assert.deepEqual(errores, [], 'errores en la página');
  pasos.push(nombre);
  console.log('  ok  ' + nombre);
}

const temporal = await mkdtemp(join(tmpdir(), 'marco-fiesta-'));
const flojo = join(temporal, 'flojo.wav');
const fuerte = join(temporal, 'fuerte.wav');
await writeFile(flojo, wavDeRuido(-45));
await writeFile(fuerte, wavDeRuido(-8));
await mkdir(CAPTURAS, { recursive: true });

const servidor = await arrancar({ puertoWeb: 8137, puertoMensajes: 1897 });
const navegadores = [];

async function abrirMovil(wav, destino) {
  const navegador = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--use-file-for-fake-audio-capture=' + wav
    ]
  });
  navegadores.push(navegador);
  const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const pagina = await contexto.newPage();
  pagina.on('pageerror', (e) => errores.push(e));
  await pagina.goto(destino);
  await pagina.getByText('tele conectada').waitFor();
  return { navegador, pagina };
}

const colorDelMarco = (tv) => tv.evaluate(() => getComputedStyle(document.getElementById('marco')).backgroundColor.match(/\d+/g).map(Number));
const clasesDelMarco = (tv) => tv.evaluate(() => document.getElementById('marco').className);

try {
  const navegadorTv = await chromium.launch();
  navegadores.push(navegadorTv);
  const contextoTv = await navegadorTv.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  await contextoTv.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: YOUTUBE_DE_PEGA }));
  await contextoTv.route('https://i.ytimg.com/**', (r) => r.fulfill({
    contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: pngLiso([20, 70, 235])
  }));
  const tv = await contextoTv.newPage();
  tv.on('pageerror', (e) => errores.push(e));
  await tv.goto(servidor.direccion);

  let destino;
  await paso('la tele arranca con OK y enseña el QR', async () => {
    assert.match(await clasesDelMarco(tv), /\binicio\b/);
    await tv.keyboard.press('Enter');
    await tv.locator('#marco.espera').waitFor();
    await tv.locator('#qr[data-destino]').waitFor();
    destino = await tv.locator('#qr').getAttribute('data-destino');
    const sala = await tv.locator('#espera-sala').textContent();
    assert.match(destino, new RegExp('/mando\\.html\\?sala=' + sala + '&b=0'));
    await tv.getByText('Esperando al móvil').waitFor();
    await tv.screenshot({ path: join(CAPTURAS, 'tv-espera.png') });
  });

  let movil = await abrirMovil(flojo, destino);

  await paso('el móvil sin código pide la sala y entra con ella', async () => {
    const otra = await movil.pagina.context().newPage();
    const u = new URL(destino);
    const sala = u.searchParams.get('sala');
    u.searchParams.delete('sala');
    await otra.goto(u.href);
    await otra.locator('#entrar-sala').fill('nope');
    await otra.getByRole('button', { name: 'Entrar' }).click();
    await otra.locator('#entrar-error').waitFor();
    await otra.locator('#entrar-sala').fill(sala.toLowerCase());
    await otra.getByRole('button', { name: 'Entrar' }).click();
    await otra.getByText('tele conectada').waitFor();
    await otra.close();
  });

  await paso('la tele se entera de que hay un móvil', async () => {
    await tv.getByText('Móvil conectado').waitFor();
  });

  await paso('con ruido flojo el micro mide y el marco no se pone rojo', async () => {
    await movil.pagina.getByRole('button', { name: 'Activar micrófono' }).click();
    await movil.pagina.getByText('Escuchando').waitFor();
    await tv.locator('#marco:not(.sin-micro)').waitFor();
    await movil.pagina.getByRole('button', { name: 'Calibrar con el ruido de ahora' }).click();
    await movil.pagina.getByText('Midiendo').waitFor();
    await movil.pagina.getByRole('button', { name: 'Calibrar con el ruido de ahora' }).waitFor({ timeout: 8000 });
    const limite = Number(await movil.pagina.locator('#limite').inputValue());
    assert.ok(limite >= -41 && limite <= -37, 'límite calibrado con ruido de -45 dB: ' + limite);
    await tv.waitForTimeout(2500);
    assert.doesNotMatch(await clasesDelMarco(tv), /\balto\b/);
  });

  await paso('un enlace malo se explica en el móvil', async () => {
    await movil.pagina.locator('#enlace').fill('https://open.spotify.com/track/abc');
    await movil.pagina.getByRole('button', { name: 'Poner ahora' }).click();
    await movil.pagina.getByText('Spotify todavía no está').waitFor();
  });

  await paso('poner un vídeo: suena en la tele y el marco coge el color de la carátula', async () => {
    await movil.pagina.locator('#enlace').fill('https://youtu.be/AAAAAAAAAAA');
    await movil.pagina.getByRole('button', { name: 'Poner ahora' }).click();
    await tv.locator('#marco.suena.youtube').waitFor();
    await tv.waitForFunction(() => window.__yt && window.__yt.video === 'AAAAAAAAAAA');
    await tv.locator('#titulo', { hasText: 'Canción AAAAAAAAAAA' }).waitFor();
    await movil.pagina.locator('#sonando', { hasText: 'Canción AAAAAAAAAAA' }).waitFor();
    await tv.waitForTimeout(1500);
    const [r, g, b] = await colorDelMarco(tv);
    assert.ok(b > 150 && b > r + 60 && b > g + 60, `marco azulado, sale rgb(${r},${g},${b})`);
    await tv.screenshot({ path: join(CAPTURAS, 'tv-suena.png') });
    await movil.pagina.screenshot({ path: join(CAPTURAS, 'mando.png'), fullPage: true });
  });

  await paso('cola, siguiente y pausa', async () => {
    await movil.pagina.locator('#enlace').fill('https://www.youtube.com/watch?v=BBBBBBBBBBB');
    await movil.pagina.getByRole('button', { name: 'A la cola' }).click();
    await movil.pagina.getByText('En cola: 1').waitFor();
    assert.equal(await tv.evaluate(() => window.__yt.video), 'AAAAAAAAAAA');
    await movil.pagina.getByRole('button', { name: 'Siguiente' }).click();
    await tv.waitForFunction(() => window.__yt.video === 'BBBBBBBBBBB');
    await movil.pagina.locator('#sonando', { hasText: 'Canción BBBBBBBBBBB' }).waitFor();
    await movil.pagina.getByRole('button', { name: 'Pausa' }).click();
    await movil.pagina.getByRole('button', { name: 'Seguir' }).waitFor();
    assert.equal(await tv.evaluate(() => window.__yt.estado), 2);
    await movil.pagina.getByRole('button', { name: 'Seguir' }).click();
    await movil.pagina.getByRole('button', { name: 'Pausa' }).waitFor();
  });

  let alturaNormal;
  await paso('al irse el móvil, la tele marca que no hay micro', async () => {
    alturaNormal = (await tv.locator('#pantalla').boundingBox()).height;
    await movil.navegador.close();
    await tv.locator('#marco.sin-micro').waitFor({ timeout: 8000 });
  });

  movil = await abrirMovil(fuerte, destino);

  await paso('con ruido fuerte salta el aviso: marco rojo, texto y vídeo más pequeño', async () => {
    const recordado = Number(await movil.pagina.locator('#limite').inputValue());
    assert.ok(recordado >= -41 && recordado <= -37, 'el límite lo recuerda la tele: ' + recordado);
    await movil.pagina.getByRole('button', { name: 'Activar micrófono' }).click();
    await tv.locator('#marco.alto').waitFor({ timeout: 8000 });
    await tv.getByText('Volumen muy alto').waitFor();
    await tv.waitForTimeout(1200);
    const [r, g, b] = await colorDelMarco(tv);
    assert.ok(r > 230 && g < 60 && b < 80, `marco rojo, sale rgb(${r},${g},${b})`);
    const altura = (await tv.locator('#pantalla').boundingBox()).height;
    assert.ok(altura < alturaNormal - 20, `el vídeo encoge: ${alturaNormal} -> ${altura}`);
    await tv.screenshot({ path: join(CAPTURAS, 'tv-alto.png') });
  });

  await paso('al apagar el micro se quita el aviso', async () => {
    await movil.pagina.getByRole('button', { name: 'Apagar micrófono' }).click();
    await tv.locator('#marco.sin-micro:not(.alto)').waitFor({ timeout: 8000 });
  });

  await paso('al acabar la última canción vuelve la pantalla de espera', async () => {
    await tv.evaluate(() => window.__yt.terminar());
    await tv.locator('#marco.espera').waitFor();
    await movil.pagina.getByText('Nada sonando').waitFor();
  });

  console.log(`\n${pasos.length} pasos bien. Capturas en dev/capturas/`);
} finally {
  for (const n of navegadores) { await n.close().catch(() => {}); }
  await servidor.parar();
  await rm(temporal, { recursive: true, force: true });
}
