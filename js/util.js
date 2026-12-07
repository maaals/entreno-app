// Utilidades generales: creación de elementos, formato español de números y fechas.

/** Crea un elemento: h('div', {class: 'x', onclick: fn}, 'texto', otroElemento) */
export function h(tag, props, ...hijos) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'disabled') el[k] = v;
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  anadir(el, hijos);
  return el;
}

function anadir(el, hijos) {
  for (const c of hijos) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) anadir(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

// ---------- números ----------

/** 37.5 → "37,5"; 28 → "28"; null → "" */
export function fmtNum(n, decimales = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return '';
  const r = Math.round(n * 10 ** decimales) / 10 ** decimales;
  return String(r).replace('.', ',');
}

/** "37,5" o "37.5" → 37.5; "" → null */
export function parseNum(s) {
  if (s === null || s === undefined) return null;
  const t = String(s).trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const redondear = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** 65 → "1:05"; 3600 → "60:00" */
export function mmss(seg) {
  if (seg === null || seg === undefined || Number.isNaN(seg)) return '';
  const s = Math.max(0, Math.round(seg));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "1:05" → 65; "65" → 65; "1'05" → 65 */
export function parseMmss(t) {
  if (t === null || t === undefined) return null;
  const s = String(t).trim().replace(/[’'´]/g, ':').replace(/"$/, '');
  if (s === '') return null;
  if (/^\d+$/.test(s)) return Number(s);
  const m = /^(\d+):(\d{1,2})$/.exec(s);
  if (m && Number(m[2]) < 60) return Number(m[1]) * 60 + Number(m[2]);
  const m3 = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(s);
  if (m3) return Number(m3[1]) * 3600 + Number(m3[2]) * 60 + Number(m3[3]);
  return null;
}

/** 300 → "5'"; 90 → "1'30\""; 45 → "45\"" */
export function fmtMin(seg) {
  const m = Math.floor(seg / 60);
  const s = seg % 60;
  if (m && s) return `${m}'${String(s).padStart(2, '0')}"`;
  if (m) return `${m}'`;
  return `${s}"`;
}

// ---------- fechas (siempre en hora local, formato AAAA-MM-DD) ----------

export const CLAVES_DIA = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'];
const DIAS_LARGO = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function aFecha(s) {
  const [a, m, d] = s.split('-').map(Number);
  return new Date(a, m - 1, d);
}
export const hoyISO = () => iso(new Date());
export function sumarDias(s, n) {
  const d = aFecha(s);
  d.setDate(d.getDate() + n);
  return iso(d);
}
/** Días de a hasta b (b − a), sin problemas de horario de verano. */
export function diasEntre(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
export const claveDia = (s) => CLAVES_DIA[aFecha(s).getDay()];
/** "lun" → "lun"; usado en el resumen: "mié", "sáb" */
export const diaCorto = (s) => DIAS_CORTO[aFecha(s).getDay()];
export const nombreDiaClave = (k) => DIAS_LARGO[CLAVES_DIA.indexOf(k)];
export const cortoDiaClave = (k) => DIAS_CORTO[CLAVES_DIA.indexOf(k)];

/** "lunes, 7 de diciembre" */
export function fmtFechaLarga(s) {
  const d = aFecha(s);
  return `${DIAS_LARGO[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]}`;
}
/** "lun 7 dic" */
export function fmtFechaCorta(s) {
  const d = aFecha(s);
  return `${DIAS_CORTO[d.getDay()]} ${d.getDate()} ${MESES_CORTO[d.getMonth()]}`;
}
/** "7 dic" */
export function fmtDiaMes(s) {
  const d = aFecha(s);
  return `${d.getDate()} ${MESES_CORTO[d.getMonth()]}`;
}
/** "7-13 dic 2026" o "28 dic 2026-3 ene 2027" */
export function fmtRango(a, b) {
  const da = aFecha(a);
  const db = aFecha(b);
  if (da.getFullYear() !== db.getFullYear()) return `${fmtDiaMes(a)} ${da.getFullYear()}-${fmtDiaMes(b)} ${db.getFullYear()}`;
  if (da.getMonth() !== db.getMonth()) return `${fmtDiaMes(a)}-${fmtDiaMes(b)} ${db.getFullYear()}`;
  return `${da.getDate()}-${db.getDate()} ${MESES_CORTO[db.getMonth()]} ${db.getFullYear()}`;
}
export function fmtHora(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const ahoraISO = () => new Date().toISOString();

export function debounce(fn, ms) {
  let t = null;
  const f = (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
  f.cancelar = () => clearTimeout(t);
  return f;
}

/** Bus de eventos sencillo. */
export const bus = new EventTarget();
export const emitir = (tipo, detalle) => bus.dispatchEvent(new CustomEvent(tipo, { detail: detalle }));
export const escuchar = (tipo, fn) => {
  const f = (e) => fn(e.detail);
  bus.addEventListener(tipo, f);
  return () => bus.removeEventListener(tipo, f);
};
