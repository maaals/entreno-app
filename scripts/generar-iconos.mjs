// Genera los iconos PNG de la app (sin dependencias): node scripts/generar-iconos.mjs
// Dibujo: mancuerna blanca sobre fondo azul. Se dibuja con formas (SDF) y suavizado 4×4.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const AZUL = [10, 102, 209];
const BLANCO = [255, 255, 255];

// Rectángulo redondeado centrado en (cx, cy) con semiejes (hx, hy) y radio r. <0 dentro.
function rrect(x, y, cx, cy, hx, hy, r) {
  const qx = Math.abs(x - cx) - hx + r;
  const qy = Math.abs(y - cy) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Coordenadas en un lienzo de 512 × 512.
function mancuerna(x, y) {
  const c = 256;
  return Math.min(
    rrect(x, y, c, c, 150, 17, 8), // barra
    rrect(x, y, c - 100, c, 24, 98, 14), // discos grandes
    rrect(x, y, c + 100, c, 24, 98, 14),
    rrect(x, y, c - 152, c, 18, 70, 12), // discos pequeños
    rrect(x, y, c + 152, c, 18, 70, 12)
  );
}

/** redondeo: radio de las esquinas del fondo (0 = cuadrado completo); escala: tamaño del dibujo. */
function pintar(tam, { redondeo = 0, escala = 1 } = {}) {
  const px = Buffer.alloc(tam * tam * 4);
  const N = 4;
  for (let j = 0; j < tam; j++) {
    for (let i = 0; i < tam; i++) {
      let fondo = 0;
      let figura = 0;
      for (let sj = 0; sj < N; sj++) {
        for (let si = 0; si < N; si++) {
          const x = ((i + (si + 0.5) / N) / tam) * 512;
          const y = ((j + (sj + 0.5) / N) / tam) * 512;
          const dentro = redondeo ? rrect(x, y, 256, 256, 256, 256, redondeo) <= 0 : true;
          if (!dentro) continue;
          fondo++;
          const fx = 256 + (x - 256) / escala;
          const fy = 256 + (y - 256) / escala;
          if (mancuerna(fx, fy) <= 0) figura++;
        }
      }
      const a = fondo / (N * N);
      const t = fondo ? figura / fondo : 0;
      const o = (j * tam + i) * 4;
      for (let k = 0; k < 3; k++) px[o + k] = Math.round(AZUL[k] * (1 - t) + BLANCO[k] * t);
      px[o + 3] = Math.round(a * 255);
    }
  }
  return png(tam, px);
}

// ---- PNG mínimo (RGBA 8 bits) ----
const TABLA = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABLA[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function trozo(tipo, datos) {
  const t = Buffer.from(tipo, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(datos.length);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(Buffer.concat([t, datos])));
  return Buffer.concat([len, t, datos, c]);
}
function png(tam, px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tam, 0);
  ihdr.writeUInt32BE(tam, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const filas = Buffer.alloc(tam * (tam * 4 + 1));
  for (let j = 0; j < tam; j++) px.copy(filas, j * (tam * 4 + 1) + 1, j * tam * 4, (j + 1) * tam * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo('IHDR', ihdr),
    trozo('IDAT', deflateSync(filas, { level: 9 })),
    trozo('IEND', Buffer.alloc(0)),
  ]);
}

const dir = join(RAIZ, 'iconos');
mkdirSync(dir, { recursive: true });
const salidas = {
  'icono-192.png': pintar(192, { redondeo: 112 }),
  'icono-512.png': pintar(512, { redondeo: 112 }),
  'icono-maskable-512.png': pintar(512, { escala: 0.82 }), // Android recorta: dibujo dentro de la zona segura
  'apple-touch-icon.png': pintar(180, { escala: 0.9 }), // iOS: sin transparencia, iOS redondea las esquinas
  'favicon-32.png': pintar(32, { redondeo: 80, escala: 1.15 }),
};
for (const [nombre, buf] of Object.entries(salidas)) {
  writeFileSync(join(dir, nombre), buf);
  console.log(`${nombre}: ${buf.length} bytes`);
}
