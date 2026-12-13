/* Servidor para desarrollar en local: sirve la web y hace de servidor de
   mensajes, para no depender de internet. No se usa en producción.

     npm run dev
     tele:  http://localhost:8080/?enlace=ws://localhost:1884/mqtt
     móvil: el QR de la tele ya lleva el mismo parámetro */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Aedes } from 'aedes';
import { WebSocketServer, createWebSocketStream } from 'ws';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

export async function arrancar({ puertoWeb = 8080, puertoMensajes = 1884 } = {}) {
  const web = createServer(async (peticion, respuesta) => {
    let ruta = decodeURIComponent(new URL(peticion.url, 'http://x').pathname);
    if (ruta.endsWith('/')) { ruta += 'index.html'; }
    const archivo = normalize(join(RAIZ, ruta));
    if (!archivo.startsWith(RAIZ)) { respuesta.writeHead(403).end(); return; }
    try {
      const contenido = await readFile(archivo);
      respuesta.writeHead(200, {
        'content-type': TIPOS[extname(archivo)] || 'application/octet-stream',
        'cache-control': 'no-store'
      }).end(contenido);
    } catch {
      respuesta.writeHead(404).end('No existe');
    }
  });

  const mensajes = await Aedes.createBroker();
  const enchufes = new WebSocketServer({ port: puertoMensajes });
  enchufes.on('connection', (enchufe, peticion) => {
    mensajes.handle(createWebSocketStream(enchufe), peticion);
  });

  await new Promise((listo) => web.listen(puertoWeb, listo));

  return {
    direccion: `http://localhost:${puertoWeb}/?enlace=${encodeURIComponent(`ws://localhost:${puertoMensajes}/mqtt`)}`,
    async parar() {
      for (const cliente of enchufes.clients) { cliente.terminate(); }
      await new Promise((listo) => enchufes.close(listo));
      await new Promise((listo) => mensajes.close(listo));
      web.closeAllConnections();
      await new Promise((listo) => web.close(listo));
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const servidor = await arrancar();
  console.log('Tele:', servidor.direccion);
}
