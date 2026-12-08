// Sincronización con el repo privado de datos en GitHub.
// Offline primero: todo se guarda antes en IndexedDB; aquí se sube y se baja.
import * as D from './datos.js';
import { crearCliente } from './github.js';
import { fusionar, serializarSemana } from './fusion.js';
import { validarPlan, validarDieta, parsearJSON } from './validador.js';
import { debounce, emitir, escuchar, hoyISO } from './util.js';
import { semanaDeFecha } from './plan.js';
import { parsearSalud, NOMBRE_ARCHIVO } from './salud.js';

const ESPERA_MS = 4000; // subir unos segundos después del último cambio
const REINTENTOS = 5;

// estado: 'local' | 'ok' | 'pendiente' | 'sincronizando' | 'offline' | 'token' | 'error'
let estado = 'local';
let mensaje = '';
let enCurso = null;
let repetir = false;
let repetirCompleto = false;

export const getEstado = () => ({ estado, mensaje, ultima: D.getMeta('ultimaSync') || null });

function ponerEstado(e, m = '') {
  estado = e;
  mensaje = m;
  emitir('sync-estado', getEstado());
}

function cliente() {
  const c = D.cfg();
  return crearCliente({ owner: c.owner, repo: c.repo, token: c.token, apiBase: c.apiBase || undefined });
}

export function recalcularEstado() {
  if (!D.hayToken()) return ponerEstado('local');
  if (!navigator.onLine) return ponerEstado('offline');
  if (estado === 'sincronizando' || estado === 'token') return;
  ponerEstado(D.hayPendientes() ? 'pendiente' : 'ok');
}

const programada = debounce(() => sincronizar(), ESPERA_MS);

/** Llamar tras cada cambio local. */
export function programar() {
  if (!D.hayToken()) return ponerEstado('local');
  if (estado !== 'sincronizando') ponerEstado(navigator.onLine ? 'pendiente' : 'offline');
  programada();
}

/** Sube ya lo pendiente (al pasar a segundo plano). */
export function vaciar() {
  programada.cancelar();
  if (D.hayToken() && D.hayPendientes()) sincronizar();
}

/**
 * Sincroniza. completo=true además comprueba plan, dieta e historial.
 * Devuelve true si todo fue bien.
 */
export async function sincronizar({ completo = false } = {}) {
  if (!D.hayToken()) {
    ponerEstado('local');
    return false;
  }
  if (!navigator.onLine) {
    ponerEstado('offline');
    return false;
  }
  if (enCurso) {
    // Ya hay una en marcha: repito al acabar (y si me pedían la completa, completa).
    repetir = true;
    if (completo) repetirCompleto = true;
    return enCurso;
  }
  enCurso = (async () => {
    ponerEstado('sincronizando');
    try {
      const gh = cliente();
      await verificarRepo(gh);
      if (completo) await comprobarContenido(gh);
      const semanas = new Set(D.semanasSucias());
      const ref = D.getPlanActual();
      if (ref) {
        const actual = semanaDeFecha(ref, hoyISO());
        semanas.add(actual);
        if (completo) semanas.add(actual - 1);
      }
      for (const n of [...semanas].sort((a, b) => a - b)) await sincronizarSemana(gh, n);
      // Actividades del reloj (Strava): semana actual siempre; la anterior en la completa
      if (ref) {
        const actual = semanaDeFecha(ref, hoyISO());
        for (const n of completo ? [actual - 1, actual] : [actual]) await sincronizarStrava(gh, n);
      }
      // Datos de Salud del iPhone (el atajo sube un archivo nuevo cada vez): solo en la completa
      if (completo) await sincronizarSalud(gh);
      await D.setMeta('ultimaSync', Date.now());
      ponerEstado(D.hayPendientes() ? 'pendiente' : 'ok');
      return true;
    } catch (e) {
      console.warn('Sincronización:', e);
      if (e.tipo === 'token') ponerEstado('token', e.message);
      else if (e.tipo === 'red' || !navigator.onLine) ponerEstado('offline', e.message);
      else ponerEstado('error', e.message);
      return false;
    }
  })();
  try {
    return await enCurso;
  } finally {
    enCurso = null;
    if (repetirCompleto) {
      repetir = false;
      repetirCompleto = false;
      sincronizar({ completo: true });
    } else if (repetir) {
      repetir = false;
      programada();
    }
  }
}

// Antes de la primera sincronización con una configuración, compruebo que el repo existe y el token llega:
// si no, un 404 de un archivo parecería «archivo aún no creado» y la app diría «Sincronizado» sin subir nada.
let verificado = null;
const claveConfig = () => { const c = D.cfg(); return `${c.apiBase}|${c.owner}|${c.repo}|${c.token}`; };
export function olvidarVerificacion() {
  verificado = null;
}
async function verificarRepo(gh) {
  if (verificado === claveConfig()) return;
  await gh.probar();
  verificado = claveConfig();
}

/** Baja, fusiona y sube los registros de una semana. Nunca pierde un registro. */
async function sincronizarSemana(gh, n) {
  const ruta = `registros/semana-${n}.json`;
  for (let intento = 1; intento <= REINTENTOS; intento++) {
    const contador = D.contadorSucia(n);
    const remoto = await gh.leer(ruta);
    let remotos = [];
    if (remoto) {
      const p = parsearJSON(remoto.texto);
      if (!p.ok || !Array.isArray(p.datos.registros)) throw new Error(`${ruta} en GitHub está dañado; no lo sobrescribo`);
      remotos = p.datos.registros;
    }
    const locales = D.registrosSemana(n);
    const { fusion, ganaRemoto, ganaLocal } = fusionar(locales, remotos);
    await D.aplicarRemotos(ganaRemoto);
    if (!ganaLocal.length) {
      await D.limpiarSucia(n, contador);
      if (remoto) await D.setMeta(`sha:${ruta}`, remoto.sha);
      return;
    }
    try {
      const sha = await gh.escribir(ruta, serializarSemana(n, fusion), remoto ? remoto.sha : null, `App: registros semana ${n}`);
      await D.limpiarSucia(n, contador);
      await D.setMeta(`sha:${ruta}`, sha);
      return;
    } catch (e) {
      if (e.tipo !== 'conflicto' || intento === REINTENTOS) throw e;
      // Otro dispositivo escribió a la vez: esperamos un poco, volvemos a bajar y fusionamos.
      await new Promise((r) => setTimeout(r, 400 * intento + Math.random() * 400));
    }
  }
}

/** Baja strava/semana-N.json si ha cambiado. Si falla, no estropea el resto de la sincronización. */
async function sincronizarStrava(gh, n, sha = null) {
  const ruta = `strava/semana-${n}.json`;
  if (sha && D.getMeta(`sha:${ruta}`) === sha) return false;
  try {
    const r = await gh.leer(ruta);
    if (!r || D.getMeta(`sha:${ruta}`) === r.sha) return false;
    const p = parsearJSON(r.texto);
    if (!p.ok || !Array.isArray(p.datos.actividades)) return false;
    await D.guardarStrava({ semana: n, actividades: p.datos.actividades });
    await D.setMeta(`sha:${ruta}`, r.sha);
    return true;
  } catch (e) {
    if (e.tipo === 'token' || e.tipo === 'red') throw e;
    console.warn('Strava:', e);
    return false;
  }
}

/** Baja los archivos nuevos de salud/ (cada uno se lee una sola vez: el atajo nunca los modifica). */
async function sincronizarSalud(gh) {
  try {
    const vistos = new Set(D.getMeta('salud:vistos') || []);
    const nuevos = (await gh.listar('salud')).filter((f) => NOMBRE_ARCHIVO.test(f.name) && !vistos.has(f.name))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    if (!nuevos.length) return false;
    for (const f of nuevos) {
      const r = await gh.leer(f.path);
      const lectura = r && parsearSalud(r.texto, f.name);
      if (lectura) await D.guardarSalud(lectura);
      else if (r) console.warn('Salud: no entiendo', f.name);
      vistos.add(f.name);
    }
    await D.setMeta('salud:vistos', [...vistos]);
    return true;
  } catch (e) {
    if (e.tipo === 'token' || e.tipo === 'red') throw e;
    console.warn('Salud:', e);
    return false;
  }
}

/** Comprueba planes/actual.json, la dieta y el historial. */
async function comprobarContenido(gh) {
  const act = await gh.leer('planes/actual.json');
  if (act) {
    const p = parsearJSON(act.texto);
    if (p.ok && Number.isInteger(p.datos.semana)) {
      const { semana, archivo } = p.datos;
      const yaLoTengo = D.plan(semana) && D.getMeta(`sha:${archivo}`);
      const r = await gh.leer(archivo);
      if (r && (!yaLoTengo || D.getMeta(`sha:${archivo}`) !== r.sha)) {
        const pp = parsearJSON(r.texto);
        const v = pp.ok ? validarPlan(pp.datos) : { ok: false, errores: [pp.error] };
        if (v.ok) {
          const anterior = D.numPlanActual();
          await D.guardarPlan(pp.datos, { actual: true });
          await D.setMeta(`sha:${archivo}`, r.sha);
          if (anterior !== semana) emitir('aviso', { texto: `Semana ${semana} cargada`, tipo: 'ok' });
          else if (yaLoTengo) emitir('aviso', { texto: `Plan de la semana ${semana} actualizado`, tipo: 'ok' });
        } else {
          emitir('aviso', { texto: `El plan de la semana ${semana} en GitHub no es válido: ${v.errores[0]}`, tipo: 'error' });
        }
      } else if (D.numPlanActual() !== semana && D.plan(semana)) {
        await D.ponerPlanActual(semana);
      }
    }
  }

  const dieta = await gh.leer('contenido/dieta.json');
  if (dieta && D.getMeta('sha:dieta') !== dieta.sha) {
    const p = parsearJSON(dieta.texto);
    if (p.ok && validarDieta(p.datos).ok) {
      await D.guardarDieta(p.datos);
      await D.setMeta('sha:dieta', dieta.sha);
    }
  }

  if (!D.getHistorial() || !D.getMeta('sha:historial')) {
    const hist = await gh.leer('historial/historial-inicial.json');
    if (hist) {
      const p = parsearJSON(hist.texto);
      if (p.ok) {
        await D.guardarHistorial(p.datos);
        await D.setMeta('sha:historial', hist.sha);
      }
    }
  }
}

/**
 * Descarga lo que falte de semanas anteriores (planes y registros) para Semana y Progreso.
 * Solo baja los archivos que han cambiado desde la última vez.
 */
let historicoHecho = false;
let historicoEnCurso = null;
export function sincronizarHistorico({ forzar = false } = {}) {
  if (!D.hayToken() || !navigator.onLine || (historicoHecho && !forzar)) return Promise.resolve(false);
  // Una sola a la vez: las vistas la piden al pintarse y cada dato que llega las vuelve a pintar.
  if (!historicoEnCurso) historicoEnCurso = historico().finally(() => { historicoEnCurso = null; });
  return historicoEnCurso;
}
async function historico() {
  try {
    const gh = cliente();
    await verificarRepo(gh);
    const [planes, registros, strava] = await Promise.all([gh.listar('planes'), gh.listar('registros'), gh.listar('strava')]);
    let cambios = false;
    for (const f of planes) {
      const m = /^semana-(\d+)\.json$/.exec(f.name);
      if (!m || (D.plan(Number(m[1])) && D.getMeta(`sha:${f.path}`) === f.sha)) continue;
      const r = await gh.leer(f.path);
      const p = r && parsearJSON(r.texto);
      if (p && p.ok && validarPlan(p.datos).ok) {
        await D.guardarPlan(p.datos, { actual: false });
        await D.setMeta(`sha:${f.path}`, r.sha);
        cambios = true;
      }
    }
    for (const f of registros) {
      const m = /^semana-(\d+)\.json$/.exec(f.name);
      if (!m || D.getMeta(`sha:${f.path}`) === f.sha) continue;
      await sincronizarSemana(gh, Number(m[1]));
      cambios = true;
    }
    for (const f of strava) {
      const m = /^semana-(\d+)\.json$/.exec(f.name);
      if (m && (await sincronizarStrava(gh, Number(m[1]), f.sha))) cambios = true;
    }
    if (await sincronizarSalud(gh)) cambios = true;
    historicoHecho = true;
    return cambios;
  } catch (e) {
    console.warn('Histórico:', e);
    return false;
  }
}

/** Prueba la conexión con la configuración dada (sin guardarla). */
export async function probarConexion(c) {
  const gh = crearCliente({ owner: c.owner, repo: c.repo, token: c.token, apiBase: c.apiBase || undefined });
  const info = await gh.probar();
  const act = await gh.leer('planes/actual.json');
  let semana = null;
  if (act) {
    const p = parsearJSON(act.texto);
    if (p.ok) semana = p.datos.semana;
  }
  return { privado: info.private, nombre: info.full_name, semana };
}

/** Escribe un archivo de texto en el repo de datos (resúmenes, planes importados…). */
export async function subirArchivo(ruta, texto, mensajeCommit) {
  const gh = cliente();
  await verificarRepo(gh);
  for (let intento = 1; intento <= REINTENTOS; intento++) {
    const actual = await gh.leer(ruta);
    if (actual && actual.texto === texto) return;
    try {
      await gh.escribir(ruta, texto, actual ? actual.sha : null, mensajeCommit);
      return;
    } catch (e) {
      if (e.tipo !== 'conflicto' || intento === REINTENTOS) throw e;
    }
  }
}

/** Borra un archivo del repo de datos si existe (p. ej. un resumen generado por error). */
export async function borrarArchivo(ruta, mensajeCommit) {
  const gh = cliente();
  await verificarRepo(gh);
  for (let intento = 1; intento <= REINTENTOS; intento++) {
    const actual = await gh.leer(ruta);
    if (!actual) return;
    try {
      await gh.borrar(ruta, actual.sha, mensajeCommit);
      return;
    } catch (e) {
      if (e.tipo === 'noencontrado') return;
      if (e.tipo !== 'conflicto' || intento === REINTENTOS) throw e;
    }
  }
}

export function iniciarSync() {
  escuchar('registro-local', () => programar());
  window.addEventListener('online', () => sincronizar({ completo: true }));
  window.addEventListener('offline', () => ponerEstado(D.hayToken() ? 'offline' : 'local'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') vaciar();
    else {
      const ult = D.getMeta('ultimaSync') || 0;
      sincronizar({ completo: Date.now() - ult > 60_000 });
    }
  });
  window.addEventListener('pagehide', vaciar);
  // Comprobación periódica mientras la app está abierta (cambios del otro dispositivo).
  setInterval(() => {
    if (document.visibilityState === 'visible') sincronizar();
  }, 90_000);
  recalcularEstado();
}
