// Estado de la app en memoria, respaldado en IndexedDB.
import * as db from './db.js';
import { ahoraISO, emitir } from './util.js';
import { normalizarPlan } from './plan.js';
import { combinarSalud } from './salud.js';

const CONFIG_DEF = { owner: '', repo: 'entreno-datos', token: '', apiBase: '', sonido: true, tema: 'sistema' };

let config = { ...CONFIG_DEF };
const registros = new Map();
const planes = new Map(); // semana → plan normalizado
let planActual = null; // número de semana
let dieta = null;
let historial = null;
let sucias = {}; // semana → contador de cambios pendientes de subir
let meta = {}; // shas remotos, última sincronización…
let locales = {}; // temporizadores y cronómetros en marcha
const strava = new Map(); // semana → [actividades] (las trae la tarea automática a strava/semana-N.json)
const salud = new Map(); // fecha → datos de Salud del iPhone (los sube el atajo a salud/)

export async function iniciar() {
  const [cfg, regs, act, d, hist, suc, met, claves, loc] = await Promise.all([
    db.kvGet('config'),
    db.regTodos(),
    db.kvGet('planActual'),
    db.kvGet('dieta'),
    db.kvGet('historial'),
    db.kvGet('sucias'),
    db.kvGet('meta'),
    db.kvClaves(),
    db.kvGet('locales'),
  ]);
  locales = loc || {};
  config = { ...CONFIG_DEF, ...(cfg || {}) };
  if (!config.owner && /\.github\.io$/.test(location.hostname)) config.owner = location.hostname.split('.')[0];
  for (const r of regs) registros.set(r.id, r);
  planActual = act ?? null;
  dieta = d || null;
  historial = hist || null;
  sucias = suc || {};
  meta = met || {};
  const clavesPlan = claves.filter((k) => typeof k === 'string' && k.startsWith('plan:'));
  const crudos = await Promise.all(clavesPlan.map((k) => db.kvGet(k)));
  for (const p of crudos) if (p) planes.set(p.semana, normalizarPlan(p));
  const clavesStrava = claves.filter((k) => typeof k === 'string' && k.startsWith('strava:'));
  const sv = await Promise.all(clavesStrava.map((k) => db.kvGet(k)));
  for (const x of sv) if (x) strava.set(x.semana, x.actividades || []);
  const clavesSalud = claves.filter((k) => typeof k === 'string' && k.startsWith('salud:'));
  const sl = await Promise.all(clavesSalud.map((k) => db.kvGet(k)));
  for (const x of sl) if (x && x.fecha) salud.set(x.fecha, x);
}

// ---------- Salud del iPhone (solo lectura: lo escribe el atajo «Entreno Salud») ----------
export const saludDe = (fecha) => salud.get(fecha) || null;
/** Días con datos, del más antiguo al más reciente. */
export const saludTodas = () => [...salud.values()].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
export const haySalud = () => salud.size > 0;
/** Añade una lectura del atajo (se combina con la que ya hubiera de ese día). */
export async function guardarSalud(lectura) {
  const r = combinarSalud(salud.get(lectura.fecha), lectura);
  salud.set(r.fecha, r);
  await db.kvSet(`salud:${r.fecha}`, r);
  emitir('salud', r.fecha);
}

// ---------- Strava (solo lectura: lo escribe la tarea automática del repo de datos) ----------
export const stravaSemana = (n) => strava.get(n) || [];
export const stravaTodas = () => [...strava.values()].flat();
export const hayStrava = () => strava.size > 0;
/** [[semana, actividades]] de la más reciente a la más antigua. */
export const stravaPorSemana = () => [...strava].filter(([, l]) => l.length).sort((a, b) => b[0] - a[0]);
/** Actividades de un día (opcionalmente solo carreras). */
export const stravaDeFecha = (fecha, { carreras = false } = {}) =>
  stravaTodas().filter((a) => a.fecha === fecha && (!carreras || /Run/.test(a.tipo)));
export async function guardarStrava(datos) {
  strava.set(datos.semana, datos.actividades || []);
  await db.kvSet(`strava:${datos.semana}`, { semana: datos.semana, actividades: datos.actividades || [] });
  emitir('strava', datos.semana);
}

// ---------- configuración ----------
export const cfg = () => config;
export async function guardarConfig(cambios) {
  config = { ...config, ...cambios };
  await db.kvSet('config', config);
  emitir('config', config);
}
export const hayToken = () => Boolean(config.token && config.owner && config.repo);

// ---------- meta (sincronización) ----------
export const getMeta = (k) => meta[k];
export async function setMeta(k, v) {
  meta[k] = v;
  await db.kvSet('meta', meta);
}

// ---------- planes ----------
export const plan = (n) => planes.get(n) || null;
export const numPlanActual = () => planActual;
export const getPlanActual = () => (planActual != null ? planes.get(planActual) || null : null);
export const listaPlanes = () => [...planes.values()].sort((a, b) => a.semana - b.semana);

/** Guarda un plan (ya validado). Si es más nuevo que el actual, pasa a ser el actual. */
export async function guardarPlan(crudo, { actual = true } = {}) {
  await db.kvSet(`plan:${crudo.semana}`, crudo);
  planes.set(crudo.semana, normalizarPlan(crudo));
  if (actual) {
    planActual = crudo.semana;
    await db.kvSet('planActual', planActual);
  }
  emitir('planes', { semana: crudo.semana });
}

export async function ponerPlanActual(n) {
  planActual = n;
  await db.kvSet('planActual', n);
  emitir('planes', { semana: n });
}

/** Plan cuya semana contiene la fecha, o null. */
export function planDeFecha(f) {
  for (const p of planes.values()) if (f >= p.inicio && f <= p.fin) return p;
  return null;
}

// ---------- dieta e historial ----------
export const getDieta = () => dieta;
export async function guardarDieta(d) {
  dieta = d;
  await db.kvSet('dieta', d);
  emitir('dieta', d);
}
export const getHistorial = () => historial;
export async function guardarHistorial(h) {
  historial = h;
  await db.kvSet('historial', h);
}

// ---------- registros ----------
export const registro = (id) => registros.get(id) || null;
export const todosRegistros = () => [...registros.values()];
export const registrosSemana = (n) => todosRegistros().filter((r) => r.semana === n);

/** Guarda un cambio hecho en este dispositivo y lo marca para subir. */
export async function guardarRegistro(r) {
  if (!r.id || r.semana == null) throw new Error('Registro sin id o semana');
  const nuevo = { ...r, updatedAt: ahoraISO() };
  registros.set(nuevo.id, nuevo);
  await db.regPut(nuevo);
  sucias[nuevo.semana] = (sucias[nuevo.semana] || 0) + 1;
  await db.kvSet('sucias', sucias);
  emitir('registro-local', nuevo);
  return nuevo;
}

/** Crea o modifica un registro: actualizar(id, base, cambios) */
export function actualizar(id, base, cambios) {
  const actual = registros.get(id) || { id, ...base };
  return guardarRegistro({ ...actual, ...cambios });
}

/** Guarda registros que vienen de GitHub (ya ganadores de la fusión). */
export async function aplicarRemotos(lista) {
  if (!lista.length) return;
  for (const r of lista) registros.set(r.id, r);
  await db.regPutMuchos(lista);
  emitir('registros-remotos', lista);
}

export const semanasSucias = () => Object.keys(sucias).map(Number);
export const contadorSucia = (n) => sucias[n] || 0;
export const hayPendientes = () => Object.keys(sucias).length > 0;
export async function marcarSucia(n) {
  sucias[n] = (sucias[n] || 0) + 1;
  await db.kvSet('sucias', sucias);
}
/** Quita la marca si no ha habido cambios nuevos desde que empezó la subida. */
export async function limpiarSucia(n, contadorAlEmpezar) {
  if ((sucias[n] || 0) === contadorAlEmpezar) {
    delete sucias[n];
    await db.kvSet('sucias', sucias);
  }
}

// ---------- estado local de temporizadores (solo este dispositivo, no se sincroniza) ----------
export const localGet = (k) => locales[k];
export const localClaves = () => Object.keys(locales);
export function localSet(k, v) {
  locales[k] = v;
  return db.kvSet('locales', locales);
}
export function localDel(k) {
  delete locales[k];
  return db.kvSet('locales', locales);
}

// ---------- copia completa (exportar) ----------
export async function exportarTodo() {
  // copia profunda: quien la use no puede tocar el estado en memoria
  return structuredClone({
    app: 'entreno',
    exportado: ahoraISO(),
    planes: await Promise.all(listaPlanes().map((p) => db.kvGet(`plan:${p.semana}`))),
    planActual,
    dieta,
    historial,
    registros: todosRegistros(),
  });
}
