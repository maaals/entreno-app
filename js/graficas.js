// Gráficas SVG ligeras, sin librerías (funcionan offline). Se redibujan al cambiar el ancho.
// Cada gráfica incluye: tooltip al tocar/pasar, leyenda si hay ≥ 2 series y tabla de datos.
import { h } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...hijos) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
  for (const c of hijos) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};

/** Escala "bonita" para el eje Y. */
function ticks(min, max, n = 4, pasos = [1, 2, 2.5, 5, 10], pasoMin = 0) {
  if (min === max) {
    // un solo valor: margen proporcional para que no salgan marcas repetidas
    const m = Math.max(1, Math.abs(min) * 0.1);
    min -= m;
    max += m;
  }
  const paso0 = Math.max(pasoMin, (max - min) / n);
  const mag = 10 ** Math.floor(Math.log10(paso0));
  const paso = pasos.map((m) => m * mag).find((p) => p >= paso0) || paso0;
  const ini = Math.floor(min / paso) * paso;
  const fin = Math.ceil(max / paso) * paso;
  const out = [];
  for (let v = ini; v <= fin + paso / 2; v += paso) out.push(Math.round(v * 1000) / 1000);
  return out;
}

/** Marcas con pasos absolutos (p. ej. tiempos: 5 s, 10 s, 30 s, 1 min…). */
function ticksAbs(min, max, pasos, n = 4) {
  if (min === max) {
    min -= pasos[0] * 2;
    max += pasos[0] * 2;
  }
  const paso = pasos.find((p) => p >= (max - min) / n) || pasos[pasos.length - 1];
  const out = [];
  for (let v = Math.floor(min / paso) * paso; v <= Math.ceil(max / paso) * paso + paso / 2; v += paso) out.push(v);
  return out;
}

/**
 * Gráfica de líneas/puntos o de barras.
 * opts = {
 *   tipo: 'linea' | 'barras',
 *   series: [{ nombre, clase, linea: bool, puntos: bool, datos: [{x, y, etiqueta?, info?, clase?}] }],
 *   fmtX(x), fmtY(y), titulo, desdeCero, pasoMin (paso mínimo del eje Y), pasosY (pasos absolutos permitidos), bandas: [{x0, x1, texto}], alto, invertida (menos es mejor)
 * }
 */
export function grafica(opts) {
  const alto = opts.alto || 220;
  const lienzo = h('div', { class: 'grafica-lienzo', style: { height: `${alto}px` } });
  const tip = h('div', { class: 'grafica-tip', hidden: true, role: 'status' });
  lienzo.append(tip);
  const todos = opts.series.flatMap((se) => se.datos.map((d) => ({ ...d, serie: se })));
  const leyenda = opts.series.length >= 2
    ? h('div', { class: 'leyenda' }, opts.series.map((se) => h('span', { class: `ley ${se.clase || ''}` }, h('i', { class: se.linea ? 'ley-linea' : 'ley-punto' }), se.nombre)))
    : null;
  const tabla = h('details', { class: 'grafica-tabla' }, h('summary', null, 'Ver datos en tabla'),
    h('table', { class: 'tabla' },
      h('thead', null, h('tr', null, h('th', null, opts.nombreX || ''), opts.series.map((se) => h('th', { class: 'num-col' }, se.nombre)))),
      h('tbody', null, [...new Set(todos.map((d) => d.x))].sort((a, b) => a - b).map((x) =>
        h('tr', null, h('td', null, opts.fmtX(x)), opts.series.map((se) => {
          const d = se.datos.find((q) => q.x === x);
          return h('td', { class: 'num-col' }, d ? opts.fmtY(d.y) + (d.etiqueta ? ` (${d.etiqueta})` : '') : '');
        }))))));

  const fig = h('figure', { class: 'grafica' }, leyenda, lienzo, tabla);
  if (!todos.length) {
    lienzo.replaceChildren(h('p', { class: 'grafica-vacia' }, opts.vacio || 'Aún no hay datos.'));
    tabla.hidden = true;
    return fig;
  }

  let ancho = 0;
  const dibujar = () => {
    const w = lienzo.clientWidth;
    if (!w || w === ancho) return;
    ancho = w;
    const m = { l: 44, r: 12, t: 16, b: 26 };
    const iw = w - m.l - m.r;
    const ih = alto - m.t - m.b;
    const xs = todos.map((d) => d.x);
    const ys = todos.map((d) => d.y);
    let xmin = Math.min(...xs);
    let xmax = Math.max(...xs);
    const barras = opts.tipo === 'barras';
    if (barras) {
      xmin -= 0.5;
      xmax += 0.5;
    } else if (xmin === xmax) {
      xmin -= 1;
      xmax += 1;
    }
    // recuentos y minutos (desde cero): pasos redondos, sin 2,5
    const yt = opts.pasosY ? ticksAbs(opts.desdeCero ? 0 : Math.min(...ys), Math.max(...ys), opts.pasosY) : opts.desdeCero ? ticks(0, Math.max(...ys), 4, [1, 2, 5, 10], opts.pasoMin) : ticks(Math.min(...ys), Math.max(...ys), 4, undefined, opts.pasoMin);
    const ymin = yt[0];
    const ymax = yt[yt.length - 1];
    const X = (x) => m.l + ((x - xmin) / (xmax - xmin)) * iw;
    const Y = (y) => m.t + ih - ((y - ymin) / (ymax - ymin)) * ih;

    const svg = s('svg', { width: w, height: alto, viewBox: `0 0 ${w} ${alto}`, role: 'img', 'aria-label': opts.titulo || 'Gráfica' });
    // bandas (p. ej. semanas de descarga)
    for (const b of opts.bandas || []) {
      if (b.x1 <= xmin || b.x0 >= xmax) continue;
      const x0 = X(Math.max(b.x0, xmin));
      const x1 = X(Math.min(b.x1, xmax));
      svg.append(s('rect', { class: 'banda', x: x0, y: m.t, width: Math.max(2, x1 - x0), height: ih }),
        s('text', { class: 'banda-txt', x: (x0 + x1) / 2, y: m.t + 10, 'text-anchor': 'middle' }, b.texto));
    }
    // rejilla y eje Y
    for (const v of yt) {
      svg.append(s('line', { class: 'rejilla', x1: m.l, x2: w - m.r, y1: Y(v), y2: Y(v) }),
        s('text', { class: 'eje', x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, opts.fmtY(v, true)));
    }
    // eje X: como mucho ~6 marcas
    const unicos = [...new Set(xs)].sort((a, b) => a - b);
    const nMax = Math.max(2, Math.floor(iw / 70));
    const pasoX = Math.ceil(unicos.length / nMax);
    const marcasX = opts.marcasX ? opts.marcasX(xmin, xmax, nMax) : unicos.filter((_, i) => i % pasoX === 0);
    for (const x of marcasX) svg.append(s('text', { class: 'eje', x: X(x), y: alto - 8, 'text-anchor': 'middle' }, opts.fmtX(x, true)));

    // series
    const anchoBarra = barras ? Math.max(4, Math.min(28, (iw / (xmax - xmin)) * 0.6 / opts.series.length)) : 0;
    opts.series.forEach((se, si) => {
      const g = s('g', { class: `serie ${se.clase || ''}` });
      const datos = [...se.datos].sort((a, b) => a.x - b.x);
      if (barras) {
        for (const d of datos) {
          const cx = X(d.x) + (si - (opts.series.length - 1) / 2) * (anchoBarra + 2);
          const y0 = Y(Math.max(0, ymin));
          const hgt = Math.max(1, y0 - Y(d.y));
          const r = Math.min(4, anchoBarra / 2, hgt);
          // barra con las esquinas de arriba redondeadas (4 px)
          const x0 = cx - anchoBarra / 2;
          const yTop = y0 - hgt;
          g.append(s('path', { class: `barra ${d.clase || ''}`, d: `M${x0},${y0}V${yTop + r}Q${x0},${yTop} ${x0 + r},${yTop}H${x0 + anchoBarra - r}Q${x0 + anchoBarra},${yTop} ${x0 + anchoBarra},${yTop + r}V${y0}Z` }));
        }
      } else {
        if (se.linea && datos.length > 1) g.append(s('path', { class: 'linea', d: datos.map((d, i) => `${i ? 'L' : 'M'}${X(d.x)},${Y(d.y)}`).join('') }));
        if (se.puntos !== false) for (const d of datos) g.append(s('circle', { class: `punto ${d.clase || ''}`, cx: X(d.x), cy: Y(d.y), r: se.linea ? 4 : 3.5 }));
        if (se.etiquetas) {
          const cada = Math.max(1, Math.ceil(datos.length / Math.max(2, Math.floor(iw / 34))));
          datos.forEach((d, i) => {
            if (d.etiqueta && (i % cada === 0 || i === datos.length - 1)) g.append(s('text', { class: 'etiqueta', x: X(d.x), y: Y(d.y) - 9, 'text-anchor': 'middle' }, d.etiqueta));
          });
        }
      }
      svg.append(g);
    });
    // capa de interacción
    const guia = s('line', { class: 'guia', y1: m.t, y2: m.t + ih, visibility: 'hidden' });
    svg.append(guia);
    const zona = s('rect', { x: m.l, y: 0, width: iw, height: alto, fill: 'transparent' });
    svg.append(zona);
    const mover = (ev) => {
      const rect = svg.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      let mejor = null;
      for (const d of todos) {
        const dist = Math.abs(X(d.x) - px);
        if (!mejor || dist < mejor.dist) mejor = { d, dist };
      }
      if (!mejor) return;
      const x = mejor.d.x;
      const enX = todos.filter((d) => d.x === x);
      guia.setAttribute('x1', X(x));
      guia.setAttribute('x2', X(x));
      guia.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.replaceChildren(h('strong', null, opts.fmtX(x)), ...enX.map((d) => h('span', null, `${opts.series.length > 1 ? d.serie.nombre + ': ' : ''}${opts.fmtY(d.y)}${d.info ? ' · ' + d.info : d.etiqueta ? ' · ' + d.etiqueta : ''}`)));
      const izq = Math.min(Math.max(0, X(x) - tip.offsetWidth / 2), w - tip.offsetWidth);
      tip.style.left = `${izq}px`;
    };
    zona.addEventListener('pointermove', mover);
    zona.addEventListener('pointerdown', mover);
    zona.addEventListener('pointerleave', () => {
      guia.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    });
    lienzo.replaceChildren(svg, tip);
  };
  new ResizeObserver(dibujar).observe(lienzo);
  requestAnimationFrame(dibujar);
  return fig;
}
