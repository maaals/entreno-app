// Datos del reloj que llegan por Strava (solo lectura).
import * as D from '../datos.js';
import * as S from '../sync.js';
import { h, fmtNum, mmss, fmtFechaCorta, fmtRango, sumarDias, hoyISO, fmtDiaMes } from '../util.js';
import { plegable, segmentado } from '../ui.js';
import { grafica } from '../graficas.js';
import { fmtHorasMin, fmtHoraISO, fmtMiles, mediasSalud } from '../salud.js';
import { nombreTipo, esCarrera, fmtRitmo, fmtDuracion, carreraDe, lineaActividad } from '../strava.js';

/** La carrera del reloj que corresponde a un día (la más larga si hay varias). */
export const carreraDelDia = (fecha) => carreraDe(D.stravaDeFecha(fecha, { carreras: true }), fecha);

/** Tarjeta con una actividad del reloj. opciones.usar(a) añade un botón para copiar sus datos. */
export function tarjetaActividad(a, { usar, extra = true } = {}) {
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
    usar ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => usar(a) }, 'Usar distancia y tiempo del reloj') : null,
    extra ? bloqueExtra(a) : null
  );
}

// ---------------- Carrera extra: una carrera del reloj que no es del plan ----------------

const semanaDeActividad = (a) => {
  const e = D.stravaPorSemana().find(([, l]) => l.some((x) => x.id === a.id));
  return e ? e[0] : (D.planDeFecha(a.fecha) || {}).semana ?? null;
};

/** ¿Es la carrera de un bloque del plan ya registrado ese día? */
const esDelPlan = (a) => D.todosRegistros().some((r) => r.tipo === 'carrera' && r.completado !== 'no'
  && (r.strava_id === a.id || (r.fecha === a.fecha && (carreraDelDia(a.fecha) || {}).id === a.id)));

/** Botón «Marcar como carrera extra» y, una vez marcada, sensación y notas. Cuenta en los km de la semana. */
function bloqueExtra(a) {
  if (!esCarrera(a) || esDelPlan(a)) return null;
  const semana = semanaDeActividad(a);
  if (semana == null) return null;
  const id = `extra-${a.id}`;
  const guardar = (cambios) => D.actualizar(id, {
    tipo: 'carrera_extra', semana, fecha: a.fecha, strava_id: a.id, nombre: a.nombre || '', distancia_km: a.distancia_km, tiempo_s: a.tiempo_mov_s,
  }, cambios);
  let el = pintar();
  return el;

  function rehacer() {
    const n = pintar();
    el.replaceWith(n);
    el = n;
  }
  function pintar() {
    const r = D.registro(id);
    if (!r || r.quitada) {
      return h('div', { class: 'extra' },
        h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: async () => { await guardar({ quitada: false }); rehacer(); } }, 'Marcar como carrera extra'),
        h('p', { class: 'lbl-ayuda' }, 'Para carreras fuera del plan: cuenta en los kilómetros de la semana y sale en el resumen.'));
    }
    const notas = h('textarea', { class: 'input', rows: 2, placeholder: 'Notas de la carrera', onchange: () => guardar({ notas: notas.value.trim() }) }, r.notas || '');
    return h('div', { class: 'extra' },
      h('p', { class: 'extra-cab' }, h('span', { class: 'etq etq-nuevo' }, 'Carrera extra'), ' Cuenta en los kilómetros de la semana.'),
      h('div', { class: 'campo' }, h('span', { class: 'lbl' }, 'Sensación (1 = muy dura · 5 = muy cómoda)'),
        segmentado([1, 2, 3, 4, 5].map((n) => ({ valor: n, texto: String(n) })), r.sensacion, (v) => guardar({ sensacion: v }))),
      notas,
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: async () => { await guardar({ quitada: true }); rehacer(); } }, 'Quitar de carreras extra'));
  }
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

let parte = 'actividades';

function pintarReloj(cont) {
  const cab = [
    h('h1', null, 'Reloj'),
    segmentado([{ valor: 'actividades', texto: 'Actividades' }, { valor: 'salud', texto: 'Sueño y pulso' }], parte,
      (v) => { parte = v; pintarReloj(cont); }, { clase: 'pestañas-progreso', etiqueta: 'Qué ver' }),
  ];
  if (parte === 'salud') {
    cont.replaceChildren(h('div', { class: 'reloj-vista' }, cab, seccionSalud()));
    return;
  }
  cab.push(h('p', { class: 'lbl reloj-intro' }, 'Lo que tu reloj sube a Strava (Mi Fitness → Strava → aquí). Se actualiza cada 2 horas.'));
  const semanas = D.stravaPorSemana();
  const todas = semanas.flatMap(([, l]) => l);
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
    sinPulso ? h('div', { class: 'aviso-info' }, 'Ninguna actividad trae pulso: Mi Fitness no lo envía a Strava. El pulso del día y el sueño llegan desde Salud del iPhone, en «Sueño y pulso».') : null,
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

// ---------------- Sueño y pulso (Salud del iPhone) ----------------

const diaN = (f) => Math.round(Date.UTC(...f.split('-').map((n, i) => (i === 1 ? n - 1 : +n))) / 86400000);
const deDiaN = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const nombreNoche = (f) => `noche del ${fmtFechaCorta(sumarDias(f, -1)).split(' ')[0]} al ${fmtFechaCorta(f)}`;

/** Tarjeta de un día: sueño de la noche anterior, pulso en reposo, VFC y pasos. */
export function tarjetaSalud(s, { titulo = true } = {}) {
  if (!s) return null;
  const dato = (v, t) => h('div', { class: 'reloj-dato' }, h('strong', null, v), h('span', null, t));
  const z = s.sueno;
  const datos = [
    z ? dato(fmtHorasMin(z.dormido_s), 'dormido') : null,
    z && z.profundo_s ? dato(fmtHorasMin(z.profundo_s), 'profundo') : null,
    z && z.rem_s ? dato(fmtHorasMin(z.rem_s), 'REM') : null,
    z && z.despierto_s ? dato(fmtHorasMin(z.despierto_s), 'despierto') : null,
    s.fc_reposo ? dato(String(s.fc_reposo), 'FC en reposo') : null,
    s.fc_media ? dato(String(s.fc_media), `FC media${s.fc_min && s.fc_max ? ` (${s.fc_min}-${s.fc_max})` : ''}`) : null,
    s.vfc ? dato(`${s.vfc} ms`, 'VFC') : null,
    s.pasos ? dato(fmtMiles(s.pasos), 'pasos') : null,
  ].filter(Boolean);
  if (!datos.length) return null;
  return h('div', { class: 'reloj' },
    titulo ? h('p', { class: 'reloj-cab' }, h('span', { class: 'etq etq-salud' }, 'Salud'), ` ${fmtFechaCorta(s.fecha)}`,
      h('small', null, ` · leído a las ${s.hora.slice(0, 2)}:${s.hora.slice(2, 4)}`)) : null,
    z ? h('p', { class: 'salud-noche' }, `${nombreNoche(s.fecha).replace(/^./, (c) => c.toUpperCase())}: ${fmtHoraISO(z.inicio)} → ${fmtHoraISO(z.fin)}`) : null,
    h('div', { class: 'reloj-datos' }, datos));
}

/** Para la pantalla Hoy: los datos de Salud de ese día (si los hay). */
export function seccionSaludDia(fecha) {
  const t = tarjetaSalud(D.saludDe(fecha), { titulo: false });
  if (!t) return null;
  const s = D.saludDe(fecha);
  return h('section', { class: 'tarjeta' }, h('h3', null, 'Sueño y pulso (Salud)'), t,
    fecha === hoyISO() ? h('p', { class: 'ayuda' }, `Leído a las ${s.hora.slice(0, 2)}:${s.hora.slice(2, 4)}; los pasos y el pulso del día se completan en la siguiente lectura.`) : null);
}

function seccionSalud() {
  const todas = D.saludTodas();
  if (!todas.length) {
    return h('div', { class: 'vacio' }, h('h2', null, 'Aún no hay datos de Salud'),
      h('p', null, 'Llegan con el atajo «Entreno Salud» del iPhone. Cómo crearlo: Ajustes → Salud del iPhone.'),
      h('a', { class: 'btn btn-sec', href: '#ajustes' }, 'Ir a Ajustes'));
  }
  const ult = todas[todas.length - 1];
  const ultimos = todas.filter((s) => diaN(s.fecha) > diaN(ult.fecha) - 30);
  const m7 = mediasSalud(todas.filter((s) => diaN(s.fecha) > diaN(ult.fecha) - 7), { hoy: hoyISO() });
  const stat = (v, t) => h('div', { class: 'reloj-dato' }, h('strong', null, v), h('span', null, t));
  const marcas = (x0, x1, n) => {
    const k = Math.min(n, 4);
    return Array.from({ length: k }, (_, i) => Math.round(x0 + ((x1 - x0) * (i + 0.5)) / k));
  };
  const conSueno = ultimos.filter((s) => s.sueno);
  const conReposo = ultimos.filter((s) => s.fc_reposo);
  const conPasos = ultimos.filter((s) => s.pasos);
  return h('div', null,
    h('p', { class: 'lbl reloj-intro' }, 'De la app Salud del iPhone (lo que Mi Fitness guarda ahí), con el atajo «Entreno Salud».'),
    h('section', { class: 'tarjeta' }, h('h2', { class: 'reloj-sub' }, 'Último día'), tarjetaSalud(ult)),
    h('section', { class: 'tarjeta' },
      h('h2', { class: 'reloj-sub' }, 'Media de los últimos 7 días'),
      h('div', { class: 'reloj-datos' },
        m7.sueno_s ? stat(fmtHorasMin(m7.sueno_s), `sueño (${m7.noches} ${m7.noches === 1 ? 'noche' : 'noches'})`) : null,
        m7.fc_reposo ? stat(fmtNum(m7.fc_reposo, 0), 'FC en reposo') : null,
        m7.vfc ? stat(`${fmtNum(m7.vfc, 0)} ms`, 'VFC') : null,
        m7.pasos ? stat(fmtMiles(m7.pasos), 'pasos al día') : null)),
    conSueno.length ? h('section', { class: 'tarjeta' }, h('h2', { class: 'reloj-sub' }, 'Horas de sueño'),
      grafica({ tipo: 'barras', titulo: 'Horas de sueño (últimos 30 días)', nombreX: 'Noche', desdeCero: true, pasoMin: 1,
        series: [{ nombre: 'Sueño', clase: 'serie-principal', datos: conSueno.map((s) => ({ x: diaN(s.fecha), y: Math.round(s.sueno.dormido_s / 360) / 10, info: `${fmtHoraISO(s.sueno.inicio)} → ${fmtHoraISO(s.sueno.fin)}` })) }],
        fmtX: (x, e) => (e ? fmtDiaMes(deDiaN(x)) : nombreNoche(deDiaN(x))), fmtY: (y, e) => (e ? `${fmtNum(y, 0)} h` : fmtHorasMin(y * 3600)), marcasX: marcas, alto: 170 })) : null,
    conReposo.length > 1 ? h('section', { class: 'tarjeta' }, h('h2', { class: 'reloj-sub' }, 'Pulso en reposo'),
      grafica({ titulo: 'FC en reposo (últimos 30 días)', nombreX: 'Fecha', pasoMin: 1,
        series: [{ nombre: 'FC en reposo', clase: 'serie-principal', linea: true, datos: conReposo.map((s) => ({ x: diaN(s.fecha), y: s.fc_reposo })) }],
        fmtX: (x) => fmtDiaMes(deDiaN(x)), fmtY: (y) => `${fmtNum(y, 0)}`, marcasX: marcas, alto: 160 }),
      h('p', { class: 'ayuda' }, 'Si sube varios días seguidos sin motivo, suele ser cansancio acumulado o que estás incubando algo.')) : null,
    conPasos.length ? h('section', { class: 'tarjeta' }, h('h2', { class: 'reloj-sub' }, 'Pasos'),
      grafica({ tipo: 'barras', titulo: 'Pasos (últimos 30 días)', nombreX: 'Día', desdeCero: true,
        series: [{ nombre: 'Pasos', clase: 'serie-principal', datos: conPasos.map((s) => ({ x: diaN(s.fecha), y: s.pasos })) }],
        fmtX: (x) => fmtDiaMes(deDiaN(x)), fmtY: (y) => fmtMiles(y), marcasX: marcas, alto: 160 })) : null,
    h('section', { class: 'tarjeta' },
      h('h2', { class: 'reloj-sub' }, 'Día a día'),
      h('table', { class: 'tabla' },
        h('thead', null, h('tr', null, h('th', null, 'Día'), h('th', { class: 'num-col' }, 'Sueño'), h('th', { class: 'num-col' }, 'Reposo'), h('th', { class: 'num-col' }, 'VFC'), h('th', { class: 'num-col' }, 'Pasos'))),
        h('tbody', null, [...todas].reverse().slice(0, 21).map((s) => h('tr', null,
          h('td', { class: 'col-fecha' }, fmtDiaMes(s.fecha)),
          h('td', { class: 'num-col' }, s.sueno ? fmtHorasMin(s.sueno.dormido_s) : '—'),
          h('td', { class: 'num-col' }, s.fc_reposo ?? '—'),
          h('td', { class: 'num-col' }, s.vfc ? `${s.vfc}` : '—'),
          h('td', { class: 'num-col' }, s.pasos ? fmtMiles(s.pasos) : '—')))))));
}
