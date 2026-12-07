// Comprueba que sw.js guarda todos los archivos de la app (para que funcione sin conexión).
// Uso: node scripts/comprobar-sw.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const sw = readFileSync(join(RAIZ, 'sw.js'), 'utf8');
const lista = new Set([...sw.matchAll(/^\s*'([^']+)',$/gm)].map((m) => m[1]));
const recorrer = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? recorrer(join(d, f)) : [join(d, f)]));
const archivos = ['js', 'css', 'iconos'].flatMap((d) => recorrer(join(RAIZ, d))).map((f) => relative(RAIZ, f).split(sep).join('/'));
archivos.push('index.html', 'manifest.webmanifest');
const faltan = archivos.filter((f) => !lista.has(f));
const sobran = [...lista].filter((f) => f !== './' && !archivos.includes(f));
if (faltan.length || sobran.length) {
  if (faltan.length) console.error('Faltan en sw.js:', faltan.join(', '));
  if (sobran.length) console.error('Sobran en sw.js (no existen):', sobran.join(', '));
  process.exit(1);
}
console.log(`sw.js OK: ${lista.size} archivos (${/VERSION = '([^']+)'/.exec(sw)[1]})`);
