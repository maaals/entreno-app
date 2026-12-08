// Datos del reloj que llegan por Strava (solo lectura).
import * as D from '../datos.js';
import { h, fmtNum, mmss } from '../util.js';
import { plegable } from '../ui.js';
import { nombreTipo, esCarrera, fmtRitmo, fmtDuracion, carreraDe } from '../strava.js';

/** La carrera del reloj que corresponde a un día (la más larga si hay varias). */
export const carreraDelDia = (fecha) => carreraDe(D.stravaDeFecha(fecha, { carreras: true }), fecha);

/** Tarjeta con una actividad del reloj. opciones.usar(a) añade un botón para copiar sus datos. */
export function tarjetaActividad(a, { usar } = {}) {
  const dato = (v, t) => h('div', { class: 'reloj-dato' }, h('strong', null, v), h('span', null, t));
  const datos = [
    a.distancia_km ? dato(`${fmtNum(a.distancia_km, 2)} km`, 'distancia') : null,
    dato(esCarrera(a) || a.tiempo_mov_s >= 3600 ? fmtDuracion(a.tiempo_mov_s) : `${Math.round(a.tiempo_mov_s / 60)} min`, esCarrera(a) ? 'en movimiento' : 'duración'),
    esCarrera(a) && a.ritmo_s_km ? dato(fmtRitmo(a.ritmo_s_km), 'ritmo medio') : null,
    a.fc_media ? dato(`${a.fc_media}`, 'FC media') : null,
    a.fc_max ? dato(`${a.fc_max}`, 'FC máx.') : null,
    a.calorias ? dato(`${a.calorias}`, 'kcal') : null,
  ].filter(Boolean);
  const filas = (a.parciales && a.parciales.length > 1 ? a.parciales.map((p, i) => [`km ${i + 1}${p.km < 0.95 ? ` (${fmtNum(p.km, 2)})` : ''}`, fmtRitmo(p.ritmo_s_km), p.fc ?? '—'])
    : a.vueltas && a.vueltas.length > 1 ? a.vueltas.map((v) => [`Vuelta ${v.n} · ${fmtNum(v.distancia_km, 2)} km`, esCarrera(a) ? fmtRitmo(v.ritmo_s_km) : mmss(v.tiempo_s), v.fc_media ?? '—']) : []);
  return h('div', { class: 'reloj' },
    h('p', { class: 'reloj-cab' }, h('span', { class: 'etq etq-reloj' }, 'Reloj'), ` ${nombreTipo(a.tipo)} · ${a.hora}`, a.nombre ? h('small', null, ` · ${a.nombre}`) : null),
    h('div', { class: 'reloj-datos' }, datos),
    filas.length ? plegable(a.parciales && a.parciales.length > 1 ? 'Parciales por km' : 'Vueltas',
      h('table', { class: 'tabla' },
        h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'num-col' }, esCarrera(a) ? 'Ritmo' : 'Tiempo'), h('th', { class: 'num-col' }, 'FC'))),
        h('tbody', null, filas.map((f) => h('tr', null, h('td', null, f[0]), h('td', { class: 'num-col' }, f[1]), h('td', { class: 'num-col' }, String(f[2]))))))) : null,
    usar ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => usar(a) }, 'Usar distancia y tiempo del reloj') : null
  );
}

/** Sección «Del reloj» para un día: todas las actividades de Strava de esa fecha. */
export function seccionReloj(fecha, { excluir = [] } = {}) {
  const lista = D.stravaDeFecha(fecha).filter((a) => !excluir.includes(a.id));
  if (!lista.length) return null;
  return h('section', { class: 'tarjeta' }, h('h3', null, 'Del reloj (Strava)'), lista.map((a) => tarjetaActividad(a)));
}
