// Datos del reloj que llegan por Strava (solo lectura).
import * as D from '../datos.js';
import * as S from '../sync.js';
import { h, fmtNum, mmss, fmtFechaCorta, fmtRango, sumarDias } from '../util.js';
import { plegable } from '../ui.js';
import { nombreTipo, esCarrera, fmtRitmo, fmtDuracion, carreraDe, lineaActividad } from '../strava.js';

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

// ---------------- Pestaña «Reloj»: todo lo que ha llegado de Strava ----------------

export function vistaReloj(cont) {
  pintarReloj(cont);
  S.sincronizarHistorico().then((cambios) => {
    if (cambios && cont.isConnected) pintarReloj(cont);
  });
}

/** «7-13 dic 2026» con el plan o el historial; si no, con las fechas de las actividades. */
function rangoSemana(n, lista) {
  const p = D.plan(n);
  if (p) return fmtRango(p.inicio, p.fin);
  const hs = ((D.getHistorial() || {}).semanas || []);
  const i = hs.findIndex((s) => s.semana === n);
  if (i >= 0 && hs[i].inicio) {
    const sig = hs[i + 1] && hs[i + 1].inicio;
    return fmtRango(hs[i].inicio, sig ? sumarDias(sig, -1) : sumarDias(hs[i].inicio, 6));
  }
  const f = lista.map((a) => a.fecha).sort();
  return fmtRango(f[0], f[f.length - 1]);
}

const horasMin = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')} min` : `${Math.round(s / 60)} min`);

function totales(lista) {
  const km = lista.filter(esCarrera).reduce((t, a) => t + (a.distancia_km || 0), 0);
  const seg = lista.reduce((t, a) => t + (a.tiempo_mov_s || 0), 0);
  const kcal = lista.reduce((t, a) => t + (a.calorias || 0), 0);
  return { n: lista.length, km, seg, kcal };
}

function pintarReloj(cont) {
  const semanas = D.stravaPorSemana();
  const todas = semanas.flatMap(([, l]) => l);
  const cab = [
    h('h1', null, 'Reloj'),
    h('p', { class: 'lbl reloj-intro' }, 'Lo que tu reloj sube a Strava (Mi Fitness → Strava → aquí). Se actualiza cada 2 horas.'),
  ];
  if (!todas.length) {
    cont.replaceChildren(h('div', { class: 'reloj-vista' }, cab,
      h('div', { class: 'vacio' }, h('h2', null, 'Aún no ha llegado nada'),
        h('p', null, D.hayToken() ? 'Comprueba que tus entrenos están en Strava. Si acabas de conectarlo, espera un par de minutos y toca «Sincronizado» arriba.' : 'Pega el token en Ajustes para traer las actividades del reloj.'))));
    return;
  }
  const t = totales(todas);
  const fechas = todas.map((a) => a.fecha).sort();
  const sinPulso = !todas.some((a) => a.fc_media);
  const stat = (v, txt) => h('div', { class: 'reloj-dato' }, h('strong', null, v), h('span', null, txt));

  cont.replaceChildren(h('div', { class: 'reloj-vista' }, cab,
    h('section', { class: 'tarjeta' },
      h('p', { class: 'lbl' }, `Desde el ${fmtFechaCorta(fechas[0])}`),
      h('div', { class: 'reloj-datos' },
        stat(String(t.n), 'actividades'),
        stat(t.seg >= 36000 ? `${Math.round(t.seg / 3600)} h` : horasMin(t.seg), 'en movimiento'),
        t.km ? stat(`${fmtNum(t.km, 1)} km`, 'corriendo') : null,
        t.kcal ? stat(Math.round(t.kcal).toLocaleString('es-ES'), 'kcal') : null)),
    sinPulso ? h('div', { class: 'aviso-info' }, 'Ninguna actividad trae pulso: Mi Fitness no lo está enviando a Strava, así que la app no puede mostrar la frecuencia cardiaca.') : null,
    semanas.map(([n, lista]) => {
      const ts = totales(lista);
      const ord = [...lista].sort((a, b) => (a.fecha + a.hora < b.fecha + b.hora ? 1 : -1));
      return h('section', { class: 'tarjeta reloj-semana' },
        h('header', { class: 'reloj-semana-cab' },
          h('h2', null, `Semana ${n}`),
          h('p', { class: 'lbl' }, `${rangoSemana(n, lista)} · ${ts.n} ${ts.n === 1 ? 'actividad' : 'actividades'} · ${horasMin(ts.seg)}${ts.km ? ` · ${fmtNum(ts.km, 1)} km` : ''}`)),
        ord.map((a) => h('details', { class: 'reloj-fila' },
          h('summary', null,
            h('span', { class: 'reloj-fila-fecha' }, fmtFechaCorta(a.fecha)),
            h('span', { class: 'reloj-fila-tipo' }, nombreTipo(a.tipo)),
            h('span', { class: 'reloj-fila-datos' }, lineaActividad(a))),
          tarjetaActividad(a))));
    })
  ));
}
