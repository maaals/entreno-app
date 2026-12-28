// Pantalla Progreso: peso corporal, fuerza por ejercicio, carrera, Hyrox y constancia.
// Datos: historial-inicial.json (semanas 1-11) + registros de la app.
import * as D from '../datos.js';
import * as S from '../sync.js';
import { h, fmtNum, mmss, fmtDiaMes } from '../util.js';
import { pesoTrabajo, kmCarreraSemana } from '../resumen.js';
import { grafica } from '../graficas.js';
import { segmentado } from '../ui.js';
import { esCarrera, fmtRitmo } from '../strava.js';
import { e1rmPorSemana } from '../records.js';

let ejSel = null;
let estSel = null;
let conDescargas = false;
let pestaña = 'peso';

const diaN = (f) => Math.round(Date.UTC(...f.split('-').map((n, i) => (i === 1 ? n - 1 : +n))) / 86400000);
const deDiaN = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

export function vistaProgreso(cont) {
  pintar(cont);
  S.sincronizarHistorico().then((cambios) => {
    if (cambios && cont.isConnected) pintar(cont);
  });
}

function pintar(cont) {
  const hist = D.getHistorial() || { semanas: [], pesos: [], carreras: [], catalogo: {} };
  const ctx = contexto(hist);
  const secciones = {
    peso: () => seccionPeso(ctx),
    fuerza: () => seccionFuerza(ctx, cont),
    carrera: () => seccionCarrera(ctx),
    hyrox: () => seccionHyrox(ctx, cont),
    constancia: () => seccionConstancia(ctx),
  };
  cont.replaceChildren(h('div', { class: 'progreso' },
    h('h1', null, 'Progreso'),
    segmentado(
      [{ valor: 'peso', texto: 'Peso' }, { valor: 'fuerza', texto: 'Fuerza' }, { valor: 'carrera', texto: 'Carrera' }, { valor: 'hyrox', texto: 'Hyrox' }, { valor: 'constancia', texto: 'Constancia' }],
      pestaña, (v) => { pestaña = v; pintar(cont); }, { clase: 'pestañas-progreso', etiqueta: 'Sección de progreso' }),
    secciones[pestaña]()
  ));
}

/** Reúne semanas (historial + planes), descargas y registros. */
function contexto(hist) {
  const semanas = new Map(); // n → {n, inicio, tipo}
  for (const s of hist.semanas || []) semanas.set(s.semana, { n: s.semana, inicio: s.inicio, tipo: s.tipo });
  for (const p of D.listaPlanes()) semanas.set(p.semana, { n: p.semana, inicio: p.inicio, tipo: p.tipo });
  const descargas = [...semanas.values()].filter((s) => s.tipo === 'descarga').map((s) => s.n);
  const regs = D.todosRegistros();
  const semanaDeFecha = (f) => {
    let mejor = null;
    for (const s of semanas.values()) if (s.inicio <= f && (!mejor || s.inicio > mejor.inicio)) mejor = s;
    return mejor ? mejor.n : null;
  };
  return { hist, semanas, descargas, regs, semanaDeFecha };
}

const fmtSemana = (n) => `S${n}`;
const bandasDescarga = (ctx) => ctx.descargas.map((n) => ({ x0: n - 0.5, x1: n + 0.5, texto: 'desc.' }));

// ---------------- peso corporal ----------------
function seccionPeso(ctx) {
  const porFecha = new Map();
  for (const p of ctx.hist.pesos || []) porFecha.set(p.fecha, p.kg);
  for (const r of ctx.regs) if (r.tipo === 'peso' && r.kg != null) porFecha.set(r.fecha, r.kg);
  const puntos = [...porFecha.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([f, kg]) => ({ x: diaN(f), y: kg, f }));
  const media = puntos.map((p) => {
    const ventana = puntos.filter((q) => q.x <= p.x && q.x > p.x - 7);
    return { x: p.x, y: Math.round((ventana.reduce((a, q) => a + q.y, 0) / ventana.length) * 100) / 100, info: `${ventana.length} ${ventana.length === 1 ? 'dato' : 'datos'} en 7 días` };
  });
  const ult = puntos[puntos.length - 1];
  const ultMedia = media[media.length - 1];
  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Peso corporal'),
    ult ? h('div', { class: 'cifras' },
      h('div', null, h('strong', null, `${fmtNum(ult.y, 1)} kg`), h('span', null, `último · ${fmtDiaMes(ult.f)}`)),
      h('div', null, h('strong', null, `${fmtNum(ultMedia.y, 1)} kg`), h('span', null, 'media 7 días'))) : null,
    grafica({
      titulo: 'Peso corporal',
      nombreX: 'Fecha',
      series: [
        { nombre: 'Peso del día', clase: 'serie-suave', puntos: true, datos: puntos.map((p) => ({ x: p.x, y: p.y })) },
        { nombre: 'Media 7 días', clase: 'serie-principal', linea: true, puntos: false, datos: media },
      ],
      fmtX: (x) => fmtDiaMes(deDiaN(x)),
      // fechas: marcas repartidas por igual en el tiempo, no por número de datos
      marcasX: (x0, x1, n) => {
        const k = Math.min(n, 4);
        return Array.from({ length: k }, (_, i) => Math.round(x0 + ((x1 - x0) * (i + 0.5)) / k));
      },
      fmtY: (y, eje) => (eje ? fmtNum(y, 1) : `${fmtNum(y, 1)} kg`),
      vacio: 'Apunta tu peso en Hoy para ver la evolución.',
    })
  );
}

// ---------------- fuerza ----------------
// Ejercicios añadidos después del historial inicial (que no se modifica).
const CATALOGO_EXTRA = {
  'remo-unilateral-mancuerna': { nombre: 'Remo unilateral con mancuerna apoyado en banco', unidad: 'kg por mancuerna', por_lado: true, grupo: 'Espalda' },
};

function catalogo(ctx) {
  const cat = { ...CATALOGO_EXTRA, ...(ctx.hist.catalogo || {}) };
  // Los planes, del más antiguo al más reciente: la medida que manda es la del último plan que trae el ejercicio
  // (p. ej. dominadas pasó de «kg de lastre» a repeticiones).
  for (const p of [...D.listaPlanes()].sort((a, b) => a.semana - b.semana)) {
    for (const s of p.sesiones) for (const b of s.bloques) if (b.tipo === 'ejercicios') for (const e of b.ejercicios) {
      if (!cat[e.id]) cat[e.id] = { nombre: e.nombre, unidad: e.unidad, medida: e.medida, por_lado: e.por_lado, grupo: 'Otros' };
      else if (e.medida) cat[e.id] = { ...cat[e.id], medida: e.medida };
    }
  }
  return cat;
}

function datosEjercicio(ctx, id, info) {
  const medida = info.medida || 'peso_reps';
  const pts = [];
  for (const s of ctx.hist.semanas || []) {
    const v = s.ejercicios && s.ejercicios[id];
    if (!v) continue;
    const [peso, series, reps] = v;
    const y = medida === 'peso_reps' ? peso : reps;
    if (y == null) continue;
    // medida «reps» con historial de lastre: el eje son las repeticiones y el lastre va en la etiqueta
    const lastre = medida === 'reps' && peso > 0 ? `+${fmtNum(peso)}` : '';
    pts.push({ x: s.semana, y, etiqueta: medida === 'peso_reps' && reps != null ? `${reps}` : lastre, info: medida === 'peso_reps' ? `${series} × ${reps ?? '?'}` : `${series} series${lastre ? ` con ${lastre} kg de lastre` : ''}` });
  }
  const porSemana = new Map();
  for (const r of ctx.regs) {
    if (r.tipo !== 'ejercicio' || r.ejercicioId !== id || r.cambio || r.saltado) continue;
    const hechas = (r.series || []).filter((x) => x.hecho);
    if (!hechas.length) continue;
    (porSemana.get(r.semana) || porSemana.set(r.semana, []).get(r.semana)).push(...hechas);
  }
  for (const [n, hechas] of porSemana) {
    let y;
    let etiqueta;
    if (medida === 'segundos') {
      y = Math.max(...hechas.map((x) => x.segundos || 0));
      etiqueta = '';
    } else if (medida === 'reps') {
      // siempre repeticiones (la mejor serie); si alguna llevó lastre, se indica en la etiqueta
      y = Math.max(...hechas.map((x) => x.reps || 0));
      const lastre = Math.max(0, ...hechas.map((x) => x.peso || 0));
      etiqueta = lastre > 0 ? `+${fmtNum(lastre)}` : '';
    } else {
      y = pesoTrabajo({ series: hechas });
      const reps = hechas.filter((x) => x.peso === y).map((x) => x.reps);
      etiqueta = Math.min(...reps) === Math.max(...reps) ? `${reps[0]}` : `${Math.min(...reps)}-${Math.max(...reps)}`;
    }
    const i = pts.findIndex((p) => p.x === n);
    const p = { x: n, y, etiqueta, info: medida === 'segundos' ? hechas.map((x) => x.segundos).join(', ') + ' s' : hechas.map((x) => x.reps).join(', ') + ' reps' };
    if (i >= 0) pts[i] = p;
    else pts.push(p);
  }
  return pts.map((p) => ({ ...p, clase: ctx.descargas.includes(p.x) ? 'descarga' : '' }));
}

function seccionFuerza(ctx, cont) {
  const cat = catalogo(ctx);
  const grupos = {};
  for (const [id, e] of Object.entries(cat)) (grupos[e.grupo || 'Otros'] ||= []).push([id, e]);
  const conDatos = (id) => datosEjercicio(ctx, id, cat[id]).length > 0;
  if (!ejSel || !cat[ejSel]) ejSel = Object.keys(cat).find(conDatos) || Object.keys(cat)[0];
  if (!ejSel) return h('section', { class: 'tarjeta' }, h('p', null, 'Aún no hay ejercicios.'));

  const sel = h('select', { class: 'input', 'aria-label': 'Ejercicio', onchange: (e) => { ejSel = e.target.value; pintar(cont); } },
    Object.entries(grupos).map(([g, lista]) => h('optgroup', { label: g },
      lista.sort((a, b) => (a[1].retirado ? 1 : 0) - (b[1].retirado ? 1 : 0) || a[1].nombre.localeCompare(b[1].nombre, 'es'))
        .map(([id, e]) => h('option', { value: id, selected: id === ejSel }, `${e.nombre}${e.retirado ? ' (retirado)' : ''}`)))));

  const info = cat[ejSel];
  const medida = info.medida || 'peso_reps';
  let datos = datosEjercicio(ctx, ejSel, info);
  const hayDescarga = datos.some((d) => d.clase === 'descarga');
  if (!conDescargas) datos = datos.filter((d) => d.clase !== 'descarga');
  const unidad = medida === 'segundos' ? 's' : medida === 'reps' ? 'reps' : info.unidad || 'kg';
  const primero = datos[0];
  const ultimo = datos[datos.length - 1];

  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Fuerza'),
    h('label', { class: 'campo' }, h('span', { class: 'lbl' }, 'Ejercicio'), sel),
    info.nota ? h('p', { class: 'ayuda' }, info.nota) : null,
    primero && ultimo && datos.length > 1 ? h('div', { class: 'cifras' },
      h('div', null, h('strong', null, `${fmtNum(ultimo.y)} ${unidad}`), h('span', null, `semana ${ultimo.x}`)),
      h('div', null, h('strong', null, `${ultimo.y - primero.y >= 0 ? '+' : ''}${fmtNum(ultimo.y - primero.y)} ${unidad.split(' ')[0]}`), h('span', null, `desde la semana ${primero.x}`))) : null,
    grafica({
      titulo: `Evolución de ${info.nombre}`,
      nombreX: 'Semana',
      series: [{ nombre: info.nombre, clase: 'serie-principal', linea: true, etiquetas: medida !== 'segundos', datos }],
      fmtX: (x, eje) => (eje ? fmtSemana(x) : `Semana ${x}`),
      fmtY: (y, eje) => (eje ? fmtNum(y) : `${fmtNum(y)} ${unidad}`),
      bandas: conDescargas ? [] : bandasDescarga(ctx),
      vacio: 'Sin datos de este ejercicio todavía.',
    }),
    h('p', { class: 'ayuda' }, medida === 'peso_reps' ? `Peso de trabajo por semana (${unidad}); la etiqueta son las repeticiones.` : medida === 'segundos' ? 'Segundos por serie (el mejor de la semana).' : 'Repeticiones de la mejor serie de cada semana; si hubo lastre, la etiqueta dice cuántos kg.'),
    medida === 'peso_reps' ? bloqueE1rm(ctx, ejSel, info) : null,
    hayDescarga || ctx.descargas.length
      ? h('label', { class: 'check-salud' }, h('input', { type: 'checkbox', checked: conDescargas, onchange: (e) => { conDescargas = e.target.checked; pintar(cont); } }), h('span', null, 'Incluir semanas de descarga'))
      : null
  );
}

/** Fuerza estimada (1RM) por semana: junta peso y repeticiones en una sola cifra comparable. */
function bloqueE1rm(ctx, id, info) {
  let datos = e1rmPorSemana({ id, regs: ctx.regs, hist: ctx.hist }).map((p) => ({ ...p, clase: ctx.descargas.includes(p.x) ? 'descarga' : '' }));
  if (!conDescargas) datos = datos.filter((d) => d.clase !== 'descarga');
  if (datos.length < 2) return null;
  const u = (info.unidad || 'kg').split(' ')[0];
  const mejor = datos.reduce((m, d) => (d.y > m.y ? d : m));
  const ultimo = datos[datos.length - 1];
  return h('div', null,
    h('h3', { class: 'subtitulo' }, 'Fuerza estimada (1RM)'),
    h('div', { class: 'cifras' },
      h('div', null, h('strong', null, `${fmtNum(mejor.y, 1)} ${u}`), h('span', null, `🏆 récord · semana ${mejor.x}`)),
      h('div', null, h('strong', null, `${fmtNum(ultimo.y, 1)} ${u}`), h('span', null, `semana ${ultimo.x}`))),
    grafica({ titulo: `1RM estimado de ${info.nombre}`, nombreX: 'Semana',
      series: [{ nombre: '1RM estimado', clase: 'serie-principal', linea: true, datos }],
      fmtX: (x, eje) => (eje ? fmtSemana(x) : `Semana ${x}`), fmtY: (y, eje) => (eje ? fmtNum(y, 0) : `${fmtNum(y, 1)} ${u}`),
      bandas: conDescargas ? [] : bandasDescarga(ctx), alto: 180 }),
    h('p', { class: 'ayuda' }, 'Lo que podrías levantar una sola vez, calculado con el peso y las repeticiones de tu mejor serie (fórmula de Epley). Sirve para comparar semanas aunque cambien las repeticiones; no es para probarlo.'));
}

// ---------------- carrera ----------------
function seccionCarrera(ctx) {
  const min = new Map();
  const larga = new Map();
  const suma = (m, n, v) => m.set(n, (m.get(n) || 0) + v);
  const max = (m, n, v) => m.set(n, Math.max(m.get(n) || 0, v));
  for (const c of ctx.hist.carreras || []) {
    const n = ctx.semanaDeFecha(c.fecha);
    const [mm, ss] = String(c.tiempo || '0:00').split(':').map(Number);
    const m = mm + (ss || 0) / 60;
    if (n != null) {
      suma(min, n, m);
      max(larga, n, m);
    }
  }
  for (const r of ctx.regs) {
    if (r.tipo !== 'carrera' || r.minutos == null || r.completado === 'no') continue;
    suma(min, r.semana, r.minutos);
    const plan = D.plan(r.semana);
    const ses = plan && plan.sesiones.find((s) => s.id === r.sesionId);
    const b = ses && ses.bloques.find((x) => x.tipo === 'carrera' && x.id === r.bloqueId);
    if (b) {
      const tramo = Math.max(...b.intervalos.map((iv) => (iv.descanso_s === 0 ? iv.repeticiones * iv.trabajo_s : iv.trabajo_s))) / 60;
      max(larga, r.semana, r.completado === 'si' ? tramo : Math.min(tramo, r.minutos));
    }
  }
  const a = (m) => [...m.entries()].map(([x, y]) => ({ x, y: Math.round(y * 10) / 10 }));
  const record = Math.max(0, ...larga.values());
  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Carrera'),
    h('div', { class: 'cifras' },
      h('div', null, h('strong', null, `${fmtNum(record, 1)} min`), h('span', null, 'carrera continua más larga')),
      h('div', null, h('strong', null, `${fmtNum([...min.values()].reduce((x, y) => x + y, 0), 0)} min`), h('span', null, 'corridos en total'))),
    h('h3', { class: 'subtitulo' }, 'Minutos corridos por semana'),
    grafica({ tipo: 'barras', titulo: 'Minutos corridos por semana', nombreX: 'Semana', desdeCero: true,
      series: [{ nombre: 'Minutos corriendo', clase: 'serie-principal', datos: a(min) }],
      fmtX: (x, e) => (e ? fmtSemana(x) : `Semana ${x}`), fmtY: (y, e) => (e ? fmtNum(y, 0) : `${fmtNum(y, 1)} min`), alto: 180 }),
    h('h3', { class: 'subtitulo' }, 'Carrera continua más larga'),
    grafica({ tipo: 'barras', titulo: 'Carrera continua más larga por semana', nombreX: 'Semana', desdeCero: true,
      series: [{ nombre: 'Tramo continuo', clase: 'serie-principal', datos: a(larga) }],
      fmtX: (x, e) => (e ? fmtSemana(x) : `Semana ${x}`), fmtY: (y, e) => (e ? fmtNum(y, 0) : `${fmtNum(y, 1)} min`), alto: 180 }),
    seccionKm(ctx),
    seccionCarrerasReloj(ctx)
  );
}

/** Kilómetros totales por semana (plan + extras + trote del Hyrox) y ritmo medio de las carreras continuas. */
function seccionKm(ctx) {
  const km = new Map(); // semana → {total, info}
  const ritmo = [];
  const conPlan = new Set();
  for (const p of D.listaPlanes()) {
    conPlan.add(p.semana);
    const k = kmCarreraSemana(p, D.registrosSemana(p.semana), D.stravaSemana(p.semana));
    if (k.total > 0) {
      const partes = [k.plan ? `plan ${fmtNum(k.plan, 1)}` : null, k.extra ? `extra ${fmtNum(k.extra, 1)}` : null, k.hyrox ? `Hyrox ${fmtNum(k.hyrox, 1)}` : null].filter(Boolean);
      km.set(p.semana, { total: k.total, info: partes.join(' · ') });
    }
    if (k.ritmo_s_km) ritmo.push({ x: p.semana, y: k.ritmo_s_km });
  }
  // Semanas anteriores a la app: lo que haya del reloj o, si no, del historial.
  const antes = new Map();
  for (const a of D.stravaTodas()) {
    const n = ctx.semanaDeFecha(a.fecha);
    if (esCarrera(a) && a.distancia_km > 0 && n != null && !conPlan.has(n)) antes.set(n, (antes.get(n) || 0) + a.distancia_km);
  }
  for (const c of ctx.hist.carreras || []) {
    const n = ctx.semanaDeFecha(c.fecha);
    if (c.distancia_km > 0 && n != null && !conPlan.has(n) && !antes.has(n)) km.set(n, { total: (km.get(n)?.total || 0) + c.distancia_km, info: 'historial' });
  }
  for (const [n, v] of antes) km.set(n, { total: v, info: 'reloj' });
  if (!km.size) return null;
  const datos = [...km].sort((a, b) => a[0] - b[0]).map(([x, v]) => ({ x, y: Math.round(v.total * 10) / 10, info: v.info }));
  const total = datos.reduce((t, d) => t + d.y, 0);
  const mejor = datos.reduce((m, d) => (d.y > m.y ? d : m));
  return h('div', null,
    h('h3', { class: 'subtitulo' }, 'Kilómetros totales por semana'),
    h('div', { class: 'cifras' },
      h('div', null, h('strong', null, `${fmtNum(total, 1)} km`), h('span', null, 'corridos en total')),
      h('div', null, h('strong', null, `${fmtNum(mejor.y, 1)} km`), h('span', null, `mejor semana · S${mejor.x}`))),
    grafica({ tipo: 'barras', titulo: 'Kilómetros totales por semana', nombreX: 'Semana', desdeCero: true,
      series: [{ nombre: 'Kilómetros', clase: 'serie-principal', datos }],
      bandas: bandasDescarga(ctx),
      fmtX: (x, e) => (e ? fmtSemana(x) : `Semana ${x}`), fmtY: (y, e) => (e ? fmtNum(y, 0) : `${fmtNum(y, 1)} km`), alto: 180 }),
    h('p', { class: 'ayuda' }, 'Carreras del plan, carreras extra y los tramos de trote del Hyrox (según las distancias del plan).'),
    ritmo.length ? h('h3', { class: 'subtitulo' }, 'Ritmo medio de las carreras continuas') : null,
    ritmo.length ? grafica({ titulo: 'Ritmo medio de las carreras continuas por semana', nombreX: 'Semana', pasosY: [5, 10, 15, 20, 30, 60, 120, 300],
      series: [{ nombre: 'Ritmo', clase: 'serie-principal', linea: true, datos: ritmo }],
      fmtX: (x, e) => (e ? fmtSemana(x) : `Semana ${x}`), fmtY: (y, e) => (e ? mmss(y) : fmtRitmo(y)), alto: 180 }) : null,
    ritmo.length ? h('p', { class: 'ayuda' }, 'Solo carreras sin paseos (bloques continuos y carreras extra) medidas por el reloj. Más abajo = más rápido.') : null
  );
}

/** Carreras del reloj (Strava): kilómetros por semana y ritmo de cada carrera. */
function seccionCarrerasReloj(ctx) {
  const carreras = D.stravaTodas().filter((a) => esCarrera(a) && a.distancia_km > 0).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  if (!carreras.length) {
    return D.hayStrava() ? null : h('p', { class: 'ayuda' }, 'Cuando conectes Strava, aquí verás los kilómetros y el ritmo que registra tu reloj.');
  }
  const km = new Map();
  for (const a of carreras) {
    const n = ctx.semanaDeFecha(a.fecha);
    if (n != null) km.set(n, (km.get(n) || 0) + a.distancia_km);
  }
  const total = carreras.reduce((x, a) => x + a.distancia_km, 0);
  const masLarga = carreras.reduce((m, a) => (a.distancia_km > m.distancia_km ? a : m));
  return h('div', null,
    h('h3', { class: 'subtitulo' }, 'Del reloj (Strava)'),
    h('div', { class: 'cifras' },
      h('div', null, h('strong', null, `${fmtNum(total, 1)} km`), h('span', null, `en ${carreras.length} ${carreras.length === 1 ? 'carrera' : 'carreras'}`)),
      h('div', null, h('strong', null, `${fmtNum(masLarga.distancia_km, 2)} km`), h('span', null, `la más larga · ${fmtDiaMes(masLarga.fecha)}`))),
    h('h3', { class: 'subtitulo' }, 'Ritmo medio de cada carrera'),
    grafica({ titulo: 'Ritmo medio de cada carrera (reloj)', nombreX: 'Fecha', pasosY: [5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800, 3600],
      series: [{ nombre: 'Ritmo', clase: 'serie-principal', linea: true, datos: carreras.filter((a) => a.ritmo_s_km).map((a) => ({
        x: diaN(a.fecha), y: a.ritmo_s_km, info: `${fmtNum(a.distancia_km, 2)} km${a.fc_media ? ` · FC ${a.fc_media}` : ''}`,
      })) }],
      fmtX: (x) => fmtDiaMes(deDiaN(x)), fmtY: (y, e) => (e ? mmss(y) : fmtRitmo(y)),
      marcasX: (x0, x1, n) => {
        const k = Math.min(n, 4);
        return Array.from({ length: k }, (_, i) => Math.round(x0 + ((x1 - x0) * (i + 0.5)) / k));
      },
      alto: 180 }),
    h('p', { class: 'ayuda' }, 'Ritmo en minutos por km: más abajo = más rápido. Las carreras con paseos incluyen los tramos andando.')
  );
}

// ---------------- Hyrox ----------------
function seccionHyrox(ctx, cont) {
  const estaciones = new Map(); // id → nombre
  const circuitos = new Map();
  for (const p of D.listaPlanes()) for (const s of p.sesiones) for (const b of s.bloques) {
    if (b.tipo === 'estaciones') for (const e of b.estaciones) if (e.registro === 'tiempo') estaciones.set(e.id, e.nombre);
    if (b.tipo === 'circuito') circuitos.set(b.id, b.titulo.replace(/\s*\(.*\)$/, ''));
  }
  for (const r of ctx.regs) if (r.tipo === 'estacion' && !estaciones.has(r.estacionId)) estaciones.set(r.estacionId, r.nombre || r.estacionId);
  if (!estSel || !estaciones.has(estSel)) estSel = [...estaciones.keys()][0];

  const mejorPorSemana = (filtro, valor) => {
    const m = new Map();
    for (const r of ctx.regs.filter(filtro)) {
      const v = valor(r);
      if (v == null) continue;
      m.set(r.semana, Math.min(m.get(r.semana) ?? Infinity, v));
    }
    return [...m.entries()].map(([x, y]) => ({ x, y }));
  };
  const datosEst = estSel ? mejorPorSemana((r) => r.tipo === 'estacion' && r.estacionId === estSel, (r) => ((r.tiempos || []).length ? Math.min(...r.tiempos) : null)) : [];
  const fmtT = (y) => mmss(y);

  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Hyrox'),
    estaciones.size
      ? h('label', { class: 'campo' }, h('span', { class: 'lbl' }, 'Estación'),
          h('select', { class: 'input', onchange: (e) => { estSel = e.target.value; pintar(cont); } },
            [...estaciones].map(([id, n]) => h('option', { value: id, selected: id === estSel }, n))))
      : null,
    grafica({ titulo: 'Mejor tiempo por semana', nombreX: 'Semana',
      series: [{ nombre: estaciones.get(estSel) || 'Estación', clase: 'serie-principal', linea: true, datos: datosEst }],
      fmtX: (x, e) => (e ? fmtSemana(x) : `Semana ${x}`), fmtY: fmtT, pasosY: [5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800, 3600], alto: 180, vacio: 'Cronometra esta estación en una sesión de Hyrox para ver su evolución.' }),
    h('p', { class: 'ayuda' }, 'Mejor tiempo de la semana. Más abajo = más rápido.'),
    [...circuitos].map(([id, nombre]) => h('div', null,
      h('h3', { class: 'subtitulo' }, `${nombre}: tiempo total`),
      grafica({ titulo: `${nombre}: tiempo total`, nombreX: 'Semana',
        series: [{ nombre, clase: 'serie-principal', linea: true, datos: mejorPorSemana((r) => r.tipo === 'circuito' && r.circuitoId === id, (r) => ((r.rondas || []).length ? r.rondas.reduce((a, b) => a + b, 0) : r.total ?? null)) }],
        fmtX: (x, e) => (e ? fmtSemana(x) : `Semana ${x}`), fmtY: fmtT, pasosY: [5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800, 3600], alto: 160, vacio: 'Aún no hay tiempos de este circuito.' })))
  );
}

// ---------------- constancia ----------------
function seccionConstancia(ctx) {
  const datos = new Map();
  for (const s of ctx.hist.semanas || []) if (s.sesiones_hechas != null) datos.set(s.semana, s.sesiones_hechas);
  // Las semanas registradas en la app sustituyen al historial
  const app = new Map();
  for (const r of ctx.regs) if (r.tipo === 'sesion' && (r.estado === 'hecha' || r.estado === 'parcial')) app.set(r.semana, (app.get(r.semana) || 0) + 1);
  for (const [n, v] of app) datos.set(n, v);
  const puntos = [...datos.entries()].map(([x, y]) => {
    const p = D.plan(x);
    return { x, y, clase: ctx.descargas.includes(x) ? 'descarga' : '', info: p ? `de ${p.sesiones.length} sesiones` : ctx.descargas.includes(x) ? 'descarga' : '' };
  });
  const media = puntos.length ? puntos.reduce((a, p) => a + p.y, 0) / puntos.length : 0;
  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Constancia'),
    h('div', { class: 'cifras' },
      h('div', null, h('strong', null, fmtNum(media, 1)), h('span', null, 'sesiones por semana de media')),
      h('div', null, h('strong', null, puntos.reduce((a, p) => a + p.y, 0)), h('span', null, 'sesiones en total'))),
    grafica({ tipo: 'barras', titulo: 'Sesiones hechas por semana', nombreX: 'Semana', desdeCero: true,
      series: [{ nombre: 'Sesiones', clase: 'serie-principal', datos: puntos }],
      bandas: bandasDescarga(ctx),
      fmtX: (x, e) => (e ? fmtSemana(x) : `Semana ${x}`), fmtY: (y, e) => (e ? String(y) : `${y} sesiones`), alto: 200 }),
    h('p', { class: 'ayuda' }, 'Las semanas de descarga van marcadas. Cuentan las sesiones hechas y las parciales.')
  );
}

