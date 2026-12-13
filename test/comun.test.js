const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/comun.js');

test('los códigos de sala nuevos son válidos y no usan letras confusas', () => {
  for (let i = 0; i < 200; i++) {
    const sala = C.nuevaSala();
    assert.ok(C.salaValida(sala), sala);
    assert.doesNotMatch(sala, /[01ILO]/);
  }
  assert.equal(C.salaValida('ABC23'), false);
  assert.equal(C.salaValida('ABCDEO'), false);
  assert.equal(C.salaValida('abcdef'), false);
  assert.equal(C.salaValida(null), false);
});

test('entiende las formas habituales de enlace de YouTube', () => {
  const video = { tipo: 'youtube', id: 'dQw4w9WgXcQ', lista: null };
  assert.deepEqual(C.interpretarEnlace('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), video);
  assert.deepEqual(C.interpretarEnlace('https://youtu.be/dQw4w9WgXcQ?si=abc123'), video);
  assert.deepEqual(C.interpretarEnlace('https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), video);
  assert.deepEqual(C.interpretarEnlace('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), video);
  assert.deepEqual(C.interpretarEnlace('https://www.youtube.com/shorts/dQw4w9WgXcQ'), video);
  assert.deepEqual(C.interpretarEnlace('youtube.com/watch?v=dQw4w9WgXcQ'), video);
  // Al compartir desde la app a veces se pega el título delante.
  assert.deepEqual(C.interpretarEnlace('Temazo  https://youtu.be/dQw4w9WgXcQ'), video);
});

test('entiende listas de YouTube y descarta las mezclas automáticas', () => {
  assert.deepEqual(
    C.interpretarEnlace('https://www.youtube.com/playlist?list=PLabcdefghijklmnop'),
    { tipo: 'youtube', id: null, lista: 'PLabcdefghijklmnop' });
  assert.deepEqual(
    C.interpretarEnlace('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijklmnop&index=3'),
    { tipo: 'youtube', id: 'dQw4w9WgXcQ', lista: 'PLabcdefghijklmnop', indice: 2 });
  // Mezcla con vídeo: se queda solo con el vídeo.
  assert.deepEqual(
    C.interpretarEnlace('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ'),
    { tipo: 'youtube', id: 'dQw4w9WgXcQ', lista: null });
  assert.deepEqual(C.interpretarEnlace('https://www.youtube.com/playlist?list=RDdQw4w9WgXcQ'), { error: 'mezcla' });
});

test('entiende SoundCloud y explica lo que no vale', () => {
  assert.deepEqual(
    C.interpretarEnlace('https://soundcloud.com/artista/cancion?si=xyz&utm_source=clipboard'),
    { tipo: 'soundcloud', url: 'https://soundcloud.com/artista/cancion' });
  assert.deepEqual(
    C.interpretarEnlace('https://m.soundcloud.com/artista/sets/lista/'),
    { tipo: 'soundcloud', url: 'https://soundcloud.com/artista/sets/lista' });
  assert.deepEqual(C.interpretarEnlace('https://open.spotify.com/track/abc'), { error: 'spotify' });
  assert.deepEqual(C.interpretarEnlace('https://vimeo.com/123'), { error: 'no-soportado' });
  assert.deepEqual(C.interpretarEnlace('https://www.youtube.com/'), { error: 'youtube-raro' });
  assert.deepEqual(C.interpretarEnlace('   '), { error: 'vacio' });
  assert.deepEqual(C.interpretarEnlace('pon algo de reguetón'), { error: 'no-enlace' });
});

test('la tele solo acepta elementos con buena pinta', () => {
  assert.deepEqual(
    C.elementoValido({ tipo: 'youtube', id: 'dQw4w9WgXcQ', lista: null, extra: 'x' }),
    { tipo: 'youtube', id: 'dQw4w9WgXcQ', lista: null });
  assert.equal(C.elementoValido({ tipo: 'youtube', id: '"><script>' }), null);
  assert.equal(C.elementoValido({ tipo: 'youtube', id: 42 }), null);
  assert.equal(C.elementoValido({ tipo: 'soundcloud', url: 'https://malo.example/soundcloud.com/x' }), null);
  assert.equal(C.elementoValido({ tipo: 'soundcloud', url: 'https://soundcloud.com/a"onload="x' }), null);
  assert.equal(C.elementoValido({ tipo: 'otro' }), null);
  assert.equal(C.elementoValido('hola'), null);
  // Todo lo que interpreta el móvil lo acepta la tele.
  for (const enlace of ['https://youtu.be/dQw4w9WgXcQ', 'https://soundcloud.com/artista/cancion']) {
    assert.ok(C.elementoValido(C.interpretarEnlace(enlace)), enlace);
  }
});

test('la cercanía al límite va de 0 a 1 en el margen', () => {
  assert.equal(C.cercania(-60, -20), 0);
  assert.equal(C.cercania(-20 - C.MARGEN_DB, -20), 0);
  assert.equal(C.cercania(-20 - C.MARGEN_DB / 2, -20), 0.5);
  assert.equal(C.cercania(-20, -20), 1);
  assert.equal(C.cercania(-5, -20), 1);
});

test('una onda a tope son 0 dB y el silencio no da infinito', () => {
  assert.equal(C.dbDeCuadrado(1), 0);
  assert.ok(Math.abs(C.dbDeCuadrado(0.01) + 20) < 1e-9);
  assert.equal(C.dbDeCuadrado(0), -100);
});

test('el aviso no salta con un golpe suelto y no parpadea al bajar', () => {
  const paso = C.crearDetector({ subirMs: 1000, bajarMs: 3000, holguraDb: 2 });
  const limite = -20;
  assert.equal(paso(-10, limite, 0), false);       // empieza el ruido
  assert.equal(paso(-10, limite, 900), false);     // aún no ha aguantado bastante
  assert.equal(paso(-40, limite, 950), false);     // se corta: era un golpe
  assert.equal(paso(-10, limite, 1000), false);    // vuelve a empezar la cuenta
  assert.equal(paso(-10, limite, 2000), true);     // un segundo seguido: aviso
  assert.equal(paso(-21, limite, 2100), true);     // justo por debajo: dentro de la holgura
  assert.equal(paso(-30, limite, 3000), true);     // baja, pero aún no tres segundos
  assert.equal(paso(-10, limite, 4000), true);     // vuelve a subir: se reinicia la cuenta
  assert.equal(paso(-30, limite, 5000), true);
  assert.equal(paso(-30, limite, 8000), false);    // tres segundos tranquilos
  paso(-10, limite, 9000);
  paso(-10, limite, 10000);
  assert.equal(paso(-10, limite, 10001), true);
  paso.reiniciar();
  assert.equal(paso(-10, limite, 10002), false);
});

test('el rojo queda reservado para el aviso', () => {
  for (let h = 0; h < 360; h++) {
    const seguro = C.tonoSeguro(h);
    assert.ok(seguro > 40 && seguro < 320, `tono ${h} -> ${seguro}`);
  }
  for (const texto of ['dQw4w9WgXcQ', 'a', 'https://soundcloud.com/artista/cancion', '']) {
    const t = C.tonoDeTexto(texto);
    assert.ok(t > 40 && t < 320, `${texto} -> ${t}`);
    assert.equal(t, C.tonoDeTexto(texto));
  }
});

test('saca el tono dominante de una imagen', () => {
  const imagen = (colores) => {
    const datos = [];
    for (const [r, g, b, veces] of colores) {
      for (let i = 0; i < veces; i++) { datos.push(r, g, b, 255); }
    }
    return Uint8ClampedArray.from(datos);
  };
  const cerca = (a, b) => Math.abs(a - b) < 8;

  assert.ok(cerca(C.tonoDominante(imagen([[20, 60, 230, 100]])), 229), 'azul');
  assert.ok(cerca(C.tonoDominante(imagen([[20, 200, 60, 80], [128, 128, 128, 200]])), 133), 'verde entre grises');
  assert.equal(C.tonoDominante(imagen([[230, 20, 20, 100]])), C.tonoSeguro(0), 'el rojo se desvía');
  assert.equal(C.tonoDominante(imagen([[10, 10, 10, 50], [200, 200, 200, 50]])), null, 'sin color');
  assert.equal(C.tonoDominante(imagen([[255, 0, 0, 50], [0, 255, 255, 50]])), null, 'opuestos a partes iguales');
});

test('la conversión de color da los primarios', () => {
  assert.deepEqual(C.hslARgb(0, 1, 0.5), [255, 0, 0]);
  assert.deepEqual(C.hslARgb(120, 1, 0.5), [0, 255, 0]);
  assert.deepEqual(C.hslARgb(240, 1, 0.5), [0, 0, 255]);
  assert.deepEqual(C.hslARgb(360, 1, 0.5), [255, 0, 0]);
});

test('el marco va al rojo por colores vivos, sin pasar por grises', () => {
  const tonoDe = ([r, g, b]) => {
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
    return ((h * 60) + 360) % 360;
  };
  const cerca = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < 3;

  assert.ok(cerca(tonoDe(C.colorDeMarco(120, 0)), 120), 'tranquilo: el tono del contenido');
  assert.ok(cerca(tonoDe(C.colorDeMarco(120, 0.5)), 60), 'verde a medio camino: amarillo');
  assert.ok(cerca(tonoDe(C.colorDeMarco(240, 0.5)), 300), 'azul a medio camino: magenta');
  for (let tono = 41; tono < 320; tono += 7) {
    const [r, g, b] = C.colorDeMarco(tono, 1);
    assert.ok(r > 240 && g < 30 && b < 30, `aviso desde ${tono}: rgb(${r},${g},${b})`);
    for (let rojez = 0; rojez <= 1; rojez += 0.1) {
      const c = C.colorDeMarco(tono, rojez);
      const viveza = (Math.max(...c) - Math.min(...c)) / Math.max(...c);
      assert.ok(viveza > 0.7, `tono ${tono}, rojez ${rojez.toFixed(1)}: rgb(${c})`);
    }
  }
});
