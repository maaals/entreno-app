#!/usr/bin/env node
// Servidor de desarrollo sin dependencias: sirve la app y, opcionalmente, una imitación
// de la API de contents de GitHub para probar la sincronización sin tocar el repo real.
//
//   node scripts/servidor-dev.mjs [--puerto 8080] [--mock <carpeta-de-datos>] [--token <token-de-prueba>] [--usuario prueba] [--retraso <ms>]
//
// Con --mock, la API falsa queda en http://localhost:<puerto>/mock-github y guarda los
// archivos en <carpeta-de-datos>. En la app: Ajustes → apiBase se configura desde la consola:
//   (await import('./js/datos.js')).guardarConfig({apiBase: location.origin + '/mock-github'})

import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (n, def) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : def;
};
const PUERTO = Number(arg('--puerto', 8080));
const MOCK = arg('--mock', null) ? resolve(arg('--mock')) : null;
const TOKEN = arg('--token', 'token-de-prueba');
const DUENO = arg('--usuario', 'prueba'); // como en GitHub: otro usuario o repo → 404
const RETRASO = Number(arg('--retraso', 0)); // ms antes de procesar cada PUT (para provocar conflictos)

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

const shaDe = (buf) => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

function json(res, status, cuerpo, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extra });
  res.end(JSON.stringify(cuerpo));
}

async function mockGitHub(req, res, ruta) {
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(res, 401, { message: 'Bad credentials' });
  const m = /^\/repos\/([^/]+)\/([^/]+)(?:\/contents\/(.*))?$/.exec(ruta);
  if (!m) return json(res, 404, { message: 'Not Found' });
  const [, owner, repo, rel] = m;
  if (owner !== DUENO || repo !== 'entreno-datos') return json(res, 404, { message: 'Not Found' });
  if (rel === undefined) return json(res, 200, { full_name: `${owner}/${repo}`, private: true });
  const relDec = decodeURIComponent(rel);
  const archivo = resolve(MOCK, relDec);
  if (!archivo.startsWith(MOCK + sep) && archivo !== MOCK) return json(res, 400, { message: 'ruta no válida' });

  if (req.method === 'GET') {
    try {
      const st = await stat(archivo);
      if (st.isDirectory()) {
        const nombres = await readdir(archivo);
        const lista = [];
        for (const n of nombres) {
          const p = join(archivo, n);
          const s = await stat(p);
          lista.push({ name: n, path: `${relDec}/${n}`.replace(/^\//, ''), sha: s.isFile() ? shaDe(await readFile(p)) : '0', type: s.isFile() ? 'file' : 'dir' });
        }
        return json(res, 200, lista);
      }
      const buf = await readFile(archivo);
      return json(res, 200, { type: 'file', path: relDec, size: buf.length, sha: shaDe(buf), encoding: 'base64', content: buf.toString('base64').replace(/(.{60})/g, '$1\n') });
    } catch {
      return json(res, 404, { message: 'Not Found' });
    }
  }

  if (req.method === 'PUT') {
    let cuerpo = '';
    for await (const c of req) cuerpo += c;
    const b = JSON.parse(cuerpo);
    if (RETRASO) await new Promise((r) => setTimeout(r, RETRASO));
    let actual = null;
    try {
      actual = await readFile(archivo);
    } catch {
      /* no existe */
    }
    if (actual && !b.sha) return json(res, 422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
    if (actual && b.sha !== shaDe(actual)) return json(res, 409, { message: `${relDec} does not match ${b.sha}` });
    if (!actual && b.sha) return json(res, 404, { message: 'Not Found' });
    const buf = Buffer.from(b.content, 'base64');
    await mkdir(dirname(archivo), { recursive: true });
    await writeFile(archivo, buf);
    console.log(`  mock PUT ${relDec} (${buf.length} bytes) · ${b.message}`);
    return json(res, actual ? 200 : 201, { content: { path: relDec, sha: shaDe(buf) } });
  }
  if (req.method === 'DELETE') {
    let cuerpo = '';
    for await (const c of req) cuerpo += c;
    const b = JSON.parse(cuerpo || '{}');
    let actual;
    try {
      actual = await readFile(archivo);
    } catch {
      return json(res, 404, { message: 'Not Found' });
    }
    if (b.sha !== shaDe(actual)) return json(res, 409, { message: `${relDec} does not match ${b.sha}` });
    await unlink(archivo);
    console.log(`  mock DELETE ${relDec} · ${b.message}`);
    return json(res, 200, { content: null });
  }
  return json(res, 405, { message: 'Method not allowed' });
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let ruta = decodeURIComponent(url.pathname);
  if (MOCK && ruta.startsWith('/mock-github')) return mockGitHub(req, res, ruta.slice('/mock-github'.length));
  if (ruta.endsWith('/')) ruta += 'index.html';
  const archivo = resolve(raiz, '.' + ruta);
  if (!archivo.startsWith(raiz)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const buf = await readFile(archivo);
    res.writeHead(200, { 'Content-Type': TIPOS[extname(archivo)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado');
  }
}).listen(PUERTO, () => {
  console.log(`Entreno en http://localhost:${PUERTO}/`);
  if (MOCK) console.log(`API GitHub de prueba en http://localhost:${PUERTO}/mock-github (datos en ${MOCK}, token "${TOKEN}")`);
});
