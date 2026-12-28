// Resumen semanal en texto plano (formato de la sección 8 del contrato con el coach).
// Función pura: recibe el plan normalizado y los registros de la semana.
import { fmtNum, fmtRango, fmtFechaCorta, diaCorto, mmss, sumarDias, hoyISO } from './util.js';
import { ids, esquemaCarrera, calendarioEfectivo } from './plan.js';
import { lineaActividad, nombreTipo, carreraDe, actividadDeSesion } from './strava.js';
import { sugerencia, pesoUsado } from './progresion.js';
import { mediasSalud, fmtHorasMin, fmtMiles } from './salud.js';

const sinParentesis = (s) => s.replace(/\s*\([^)]*\)\s*$/, '');
const minuscula = (s) => (s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);
const rango = (e) => (e.reps_min === e.reps_max ? `${e.reps_max}` : `${e.reps_min}-${e.reps_max}`);
const usaPeso = (e) => e.medida === 'peso_reps' || (e.medida === 'reps' && e.peso != null);

/** "28 kg × 12, 11 · 26 kg × 10" (agrupa series consecutivas con el mismo peso) */
function seriesConPeso(hechas) {
  const grupos = [];
  for (const s of hechas) {
    const g = grupos[grupos.length - 1];
    if (g && g.peso === s.peso) g.reps.push(s.reps ?? '?');
    else grupos.push({ peso: s.peso, reps: [s.reps ?? '?'] });
  }
  return grupos.map((g) => `${fmtNum(g.peso)} kg × ${g.reps.join(', ')}`).join(' · ');
}

function objetivo(e) {
  const lado = e.por_lado ? ' por lado' : '';
  if (e.medida === 'segundos') return `obj ${e.series}×${e.segundos} s${lado}`;
  const peso = usaPeso(e) && e.peso != null ? ` @${fmtNum(e.peso)}` : '';
  return `obj ${e.series}×${rango(e)}${lado}${peso}`;
}

/** Línea de un ejercicio y su sugerencia (o null si no hay series hechas). */
export function lineaEjercicio(e, reg, { sinSugerencia = false } = {}) {
  const hechas = ((reg && reg.series) || []).filter((s) => s.hecho);
  if (!hechas.length) return null;
  const lado = e.por_lado ? ' por lado' : '';
  let valores;
  if (e.medida === 'segundos') valores = `${hechas.map((s) => s.segundos ?? '?').join(', ')} s${lado}`;
  else if (usaPeso(e)) valores = seriesConPeso(hechas);
  else valores = `${hechas.map((s) => s.reps ?? '?').join(', ')}${lado}`;

  // Ejercicio cambiado: va con el nombre del sustituto y sin el objetivo (que es del original).
  const partes = [reg.cambio ? `${reg.cambio.nombre} (en lugar de ${e.nombre}): ${valores}` : `${e.nombre}: ${valores} (${objetivo(e)})`];
  if (hechas.length < e.series) partes.push(` · ${hechas.length}/${e.series} series`);
  let sug = null;
  if (!sinSugerencia && !reg.cambio && hechas.length >= e.series) {
    sug = sugerencia(e, reg.series);
    if (sug) {
      if (e.medida === 'segundos') {
        if (sug.tipo === 'SUBE') partes.push(' → SUBE (+5-10 s)');
        else sug = null;
      } else partes.push(` → ${sug.tipo}${sug.tipo === 'SUBE' && sug.corto ? ` (${sug.corto})` : ''}`);
    }
  }
  return { texto: partes.join(''), sug };
}

const rondasTxt = (n) => `${n} ${n === 1 ? 'ronda' : 'rondas'}`;

/** Con carrera del reloj, distancia y tiempo son los del reloj (línea aparte); los apuntados a mano solo salen si no hay reloj. */
function lineaCarrera(b, r, reloj = null) {
  const est = { si: 'completada', parcial: 'parcial', no: 'no hecha' }[r.completado] || 'sin marcar';
  const p = [`${b.titulo}: ${est}`, esquemaCarrera(b).replace(/ suave/g, '')];
  if (b.distancia_km) p.push(`objetivo ${fmtNum(b.distancia_km)} km`);
  if (r.minutos != null) p.push(`${r.minutos} min corriendo`);
  if (!reloj) {
    if (r.distancia_km != null) p.push(`${fmtNum(r.distancia_km)} km`);
    if (r.tiempo_s != null) p.push(`tiempo ${mmss(r.tiempo_s)}`);
  }
  if (r.sensacion != null) p.push(`sensación ${r.sensacion}/5`);
  if (r.hablar != null) p.push(`podía hablar: ${r.hablar ? 'sí' : 'no'}`);
  if (r.picor != null) p.push(`picor: ${r.picor ? 'sí' : 'no'}`);
  if (r.ronchas) p.push('RONCHAS/HINCHAZÓN/DIFICULTAD PARA RESPIRAR');
  let t = `- ${p.join(' · ')}`;
  if (r.notas) t += `\n- Nota (${b.titulo}): ${r.notas}`;
  return t;
}

const claseSesion = (s) => (s.bloques.some((b) => b.tipo === 'ejercicios') ? 'fuerza' : s.bloques.some((b) => b.tipo === 'circuito' || b.tipo === 'estaciones') ? 'hyrox' : null);

/** Metros de carrera de un elemento de circuito: «Trote · 600 m». */
function metrosTrote(it) {
  if (!/trote|carrera|correr/i.test(it.nombre || '')) return 0;
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(km|m)\b/i.exec(String(it.cantidad || ''));
  if (!m) return 0;
  const n = Number(m[1].replace(',', '.'));
  return m[2].toLowerCase() === 'km' ? n * 1000 : n;
}

/**
 * Kilómetros de carrera de una semana: los del plan (reloj si hay, si no lo apuntado), las carreras extra
 * y los tramos de trote del Hyrox hechos (según las distancias del plan). `ritmo_s_km` es el ritmo medio
 * de las carreras continuas (bloques sin paseos y carreras extra) medidas por el reloj.
 */
export function kmCarreraSemana(plan, regs, strava = []) {
  const usadas = new Set();
  const out = { plan: 0, extra: 0, hyrox: 0, total: 0, ritmo_s_km: null };
  let kmCont = 0;
  let sCont = 0;
  const continua = (a) => {
    if (a && a.distancia_km > 0 && a.tiempo_mov_s > 0) {
      kmCont += a.distancia_km;
      sCont += a.tiempo_mov_s;
    }
  };
  for (const r of regs) {
    if (r.tipo !== 'carrera' || r.completado === 'no') continue;
    const a = (r.strava_id && strava.find((x) => x.id === r.strava_id)) || (r.fecha ? carreraDe(strava.filter((x) => !usadas.has(x.id)), r.fecha) : null);
    const ses = plan && plan.sesiones.find((s) => s.id === r.sesionId);
    const b = ses && ses.bloques.find((x) => x.tipo === 'carrera' && x.id === r.bloqueId);
    const sinPaseos = Boolean(b) && b.intervalos.length === 1 && (b.intervalos[0].repeticiones === 1 || !b.intervalos[0].descanso_s);
    if (a) {
      usadas.add(a.id);
      out.plan += a.distancia_km || 0;
      if (sinPaseos) continua(a);
    } else if (r.distancia_km) out.plan += r.distancia_km;
  }
  for (const e of regs) {
    if (e.tipo !== 'carrera_extra' || e.quitada || usadas.has(e.strava_id)) continue;
    const a = strava.find((x) => x.id === e.strava_id) || { distancia_km: e.distancia_km, tiempo_mov_s: e.tiempo_s };
    usadas.add(e.strava_id);
    out.extra += a.distancia_km || 0;
    continua(a);
  }
  if (plan) {
    const R = new Map(regs.map((r) => [r.id, r]));
    for (const s of plan.sesiones) {
      for (const b of s.bloques) {
        if (b.tipo !== 'circuito') continue;
        const rc = R.get(ids.circuito(plan.semana, s.id, b.id));
        if (!rc) continue;
        const hechas = b.registro === 'tiempo_por_ronda' ? (rc.rondas || []).length : rc.total != null ? b.rondas : 0;
        out.hyrox += (hechas * (b.items || []).reduce((t, it) => t + metrosTrote(it), 0)) / 1000;
      }
    }
  }
  out.total = out.plan + out.extra + out.hyrox;
  if (kmCont > 0) out.ritmo_s_km = Math.round(sCont / kmCont);
  return out;
}

/**
 * @param plan plan normalizado
 * @param regs registros de la semana (array)
 * @param strava actividades del reloj de la semana (array, opcional)
 * @returns texto del resumen
 */
export function generarResumen(plan, regs, strava = [], salud = []) {
  const usadas = new Set(); // actividades del reloj ya colocadas en una sesión
  const R = new Map(regs.map((r) => [r.id, r]));
  const g = (id) => R.get(id) || null;
  const sem = plan.semana;
  const descarga = plan.tipo === 'descarga';
  const L = [];

  // Cabecera
  L.push(`CIERRE SEMANA ${sem} · ${fmtRango(plan.inicio, plan.fin)} · ${plan.bloque} (${plan.tipo})`);

  // Peso
  const pesos = regs.filter((r) => r.tipo === 'peso' && r.kg != null).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  if (pesos.length) {
    const media = pesos.reduce((a, r) => a + r.kg, 0) / pesos.length;
    L.push(`Peso: media ${media.toFixed(1).replace(".", ",")} kg (${pesos.length} ${pesos.length === 1 ? 'registro' : 'registros'}: ${pesos.map((r) => `${diaCorto(r.fecha)} ${r.kg.toFixed(1).replace('.', ',')}`).join(' · ')})`);
  } else L.push('Peso: sin registros');

  // Salud del iPhone (sueño, pulso en reposo, VFC, pasos) de los días de la semana
  const sal = mediasSalud(salud.filter((s) => s.fecha >= plan.inicio && s.fecha <= plan.fin), { hoy: hoyISO() });
  const ps = [];
  if (sal.sueno_s) ps.push(`sueño medio ${fmtHorasMin(sal.sueno_s)} (${sal.noches} ${sal.noches === 1 ? 'noche' : 'noches'})`);
  if (sal.fc_reposo) ps.push(`FC reposo media ${Math.round(sal.fc_reposo)}`);
  if (sal.vfc) ps.push(`VFC media ${Math.round(sal.vfc)} ms`);
  if (sal.pasos) ps.push(`pasos ${fmtMiles(sal.pasos)}/día (${sal.dias_pasos} ${sal.dias_pasos === 1 ? "día" : "días"})`);
  if (ps.length) L.push(`Salud (reloj): ${ps.join(' · ')}`);

  // Estado de cada sesión
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(plan.inicio, i));
  const diaDe = (f) => g(ids.dia(f));
  const cal = calendarioEfectivo(plan, g);
  const planificada = (sid) => dias.find((f) => cal.porFecha.get(f) === sid) || null;

  const info = plan.sesiones.map((s) => {
    const r = g(ids.sesion(sem, s.id));
    const regsSesion = regs.filter((x) => x.sesionId === s.id && x.tipo !== 'sesion');
    const algo = regsSesion.length > 0 || (r && r.espalda);
    let estado = r && r.estado ? r.estado : algo ? 'en_curso' : 'pendiente';
    const fecha = (r && r.fecha) || (regsSesion[0] && regsSesion[0].fecha) || planificada(s.id);
    let motivo = r && r.motivo;
    const fp0 = planificada(s.id);
    // Si se cierra la semana antes del domingo, lo que aún no ha llegado sigue pendiente (no «no hecho»).
    if (estado === 'pendiente' && fp0 && fp0 > hoyISO()) {
      return { s, r, estado, fecha: fp0, motivo: null, regsSesion };
    }
    if (estado === 'pendiente' || estado === 'no_hecha') {
      if (!motivo && cal.noCaben.includes(s.id)) motivo = 'no cupo en la semana tras los días sin entrenar';
      estado = 'no_hecha';
    }
    return { s, r, estado, fecha, motivo, regsSesion };
  });
  const hechas = info.filter((i) => i.estado === 'hecha' || i.estado === 'parcial' || i.estado === 'en_curso');
  const marca = { hecha: '✔', parcial: '◐', en_curso: '◐', no_hecha: '✘', pendiente: '(pendiente)' };
  L.push(`Sesiones: ${hechas.length}/${plan.sesiones.length} · ${info.map((i) => `${i.s.id}${i.fecha && i.estado !== 'no_hecha' ? ' ' + diaCorto(i.fecha) : ''} ${marca[i.estado]}`).join(' · ')}`);

  // Detalle de cada sesión hecha
  const noHecho = [];
  const sesionesNoHechas = [];
  const alertas = [];
  const sugs = { SUBE: [], AJUSTE: [], 'EN RANGO': [] };
  let espMax = null;
  let pierna = false;
  let hormigueo = false;

  for (const i of info) {
    if (i.estado === 'no_hecha') {
      sesionesNoHechas.push(`${i.s.id} (motivo: ${i.motivo ? minuscula(i.motivo) : 'sin indicar'})`);
      continue;
    }
    if (i.estado === 'pendiente') continue;
    const { s, r } = i;
    L.push('');
    L.push(`${s.id} · ${s.nombre} · ${i.fecha ? fmtFechaCorta(i.fecha) : 'sin fecha'}${i.estado === 'parcial' ? ' (parcial)' : i.estado === 'en_curso' ? ' (sin terminar)' : ''}`);
    const extra = [];
    for (const b of s.bloques) {
      if (b.tipo === 'ejercicios') {
        for (const e of b.ejercicios) {
          const reg = g(ids.ejercicio(sem, s.id, e.id));
          if (reg && reg.saltado) {
            noHecho.push(`${e.nombre} (${e.opcional ? 'opcional' : 'saltado: ' + minuscula(reg.motivoSalto || 'sin motivo')})`);
            continue;
          }
          const l = reg && lineaEjercicio(e, reg, { sinSugerencia: descarga });
          if (!l) {
            noHecho.push(`${e.nombre}${e.opcional ? ' (opcional)' : ' (sin registrar)'}`);
            continue;
          }
          L.push(`- ${l.texto}`);
          if (reg.cambio) extra.push(`- Cambio: ${e.nombre} → ${reg.cambio.nombre} (${reg.cambio.motivo})`);
          if (reg.nota) extra.push(`- Nota (${sinParentesis(e.nombre)}): ${reg.nota}`);
          if (l.sug && sugs[l.sug.tipo]) {
            const corto = sinParentesis(e.nombre).replace(/^Core · /, '');
            sugs[l.sug.tipo].push(l.sug.tipo === 'SUBE' && l.sug.corto ? `${corto} (${l.sug.corto})` : corto);
          }
        }
      } else if (b.tipo === 'carrera') {
        const rc = g(ids.carrera(sem, s.id, b.id));
        const fechaC = (rc && rc.fecha) || i.fecha;
        const delReloj = (rc && rc.strava_id && strava.find((a) => a.id === rc.strava_id)) || (fechaC ? carreraDe(strava.filter((a) => !usadas.has(a.id)), fechaC) : null);
        if (rc) {
          L.push(lineaCarrera(b, rc, delReloj));
          if (delReloj) {
            usadas.add(delReloj.id);
            L.push(`- Reloj (${b.titulo}): ${lineaActividad(delReloj)}`);
          }
          if (rc.ronchas) alertas.push(`${fmtFechaCorta(rc.fecha || i.fecha)} ${s.id} (${b.titulo}): ronchas, hinchazón o dificultad para respirar`);
        } else if (delReloj) {
          // no lo apuntó en la app, pero el reloj registró una carrera ese día
          usadas.add(delReloj.id);
          L.push(`- ${b.titulo}: sin registrar en la app · reloj: ${lineaActividad(delReloj)}`);
        } else noHecho.push(b.titulo);
      } else if (b.tipo === 'estaciones') {
        const tiempos = b.estaciones
          .map((e) => ({ e, t: (g(ids.estacion(sem, s.id, e.id)) || {}).tiempos || [] }))
          .filter((x) => x.t.length)
          .map((x) => `${x.e.nombre} ${x.t.map(mmss).join(', ')}`);
        const sin = b.estaciones.filter((e) => e.registro === 'tiempo' && !((g(ids.estacion(sem, s.id, e.id)) || {}).tiempos || []).length);
        if (tiempos.length) L.push(`- Estaciones: ${tiempos.join(' · ')}`);
        if (sin.length) L.push(`- Sin tiempo: ${sin.map((e) => e.nombre).join(', ')}`);
      } else if (b.tipo === 'circuito') {
        const rc = g(ids.circuito(sem, s.id, b.id)) || {};
        const nombre = sinParentesis(b.titulo);
        if (b.registro === 'tiempo_por_ronda' && (rc.rondas || []).length) {
          const tot = rc.rondas.reduce((a, x) => a + x, 0);
          L.push(`- ${nombre}: ${rc.rondas.length}/${rondasTxt(b.rondas)} · ${rc.rondas.map(mmss).join(', ')} · total ${mmss(tot)}`);
        } else if (rc.total != null) L.push(`- ${nombre}: ${rondasTxt(b.rondas)} · total ${mmss(rc.total)}`);
        else noHecho.push(nombre);
      }
    }
    L.push(...extra);
    // Solo la actividad del reloj que corresponde a la sesión; el resto va a «Otras actividades».
    const suya = actividadDeSesion(strava.filter((x) => !usadas.has(x.id)), { fecha: i.fecha, clase: claseSesion(s), terminadaEn: r && r.terminadaEn });
    if (suya) {
      usadas.add(suya.id);
      L.push(`- Reloj (${nombreTipo(suya.tipo).toLowerCase()}): ${lineaActividad(suya)}`);
    }
    if (r && r.masDura) L.push(`- Más dura: ${minuscula(r.masDura)}`);
    const esp = r && r.espalda;
    if (esp && esp.nivel != null) {
      const flags = [esp.pierna ? 'baja a la pierna' : null, esp.hormigueo ? 'hormigueo' : null].filter(Boolean);
      L.push(`- Espalda: ${esp.nivel}/10${flags.length ? ' · ' + flags.join(' · ') : ''}`);
      espMax = Math.max(espMax ?? 0, esp.nivel);
      pierna ||= Boolean(esp.pierna);
      hormigueo ||= Boolean(esp.hormigueo);
      if (esp.nivel >= 5 || esp.pierna || esp.hormigueo) {
        const q = [esp.nivel >= 5 ? `espalda ${esp.nivel}/10` : null, esp.pierna ? 'baja a la pierna' : null, esp.hormigueo ? 'hormigueo o adormecimiento' : null].filter(Boolean);
        alertas.push(`${fmtFechaCorta(i.fecha)} ${s.id}: ${q.join(', ')}`);
      }
    } else L.push('- Espalda: sin chequeo');
  }

  // Carreras fuera del plan que Jorge marcó como «carrera extra»
  const extras = regs.filter((x) => x.tipo === 'carrera_extra' && !x.quitada && !usadas.has(x.strava_id)).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  if (extras.length) {
    L.push('');
    L.push('Carreras extra (fuera del plan):');
    for (const e of extras) {
      const a = strava.find((x) => x.id === e.strava_id);
      if (a) usadas.add(a.id);
      const datos = a ? lineaActividad(a) : [e.distancia_km ? `${fmtNum(e.distancia_km, 2)} km` : null, e.tiempo_s ? mmss(e.tiempo_s) : null].filter(Boolean).join(' · ');
      L.push(`- ${fmtFechaCorta(e.fecha)}: ${datos}${e.sensacion != null ? ` · sensación ${e.sensacion}/5` : ''}`);
      if (e.notas) L.push(`- Nota (carrera extra): ${e.notas}`);
    }
  }

  // Actividades del reloj fuera de las sesiones (carreras sueltas, caminatas…)
  const sueltas = strava.filter((a) => !usadas.has(a.id)).sort((a, b) => (a.fecha + a.hora < b.fecha + b.hora ? -1 : 1));
  if (sueltas.length) {
    L.push('');
    L.push(`Otras actividades (reloj): ${sueltas.map((a) => `${diaCorto(a.fecha)} ${nombreTipo(a.tipo).toLowerCase()} ${lineaActividad(a)}`).join('; ')}`);
  }

  const km = kmCarreraSemana(plan, regs, strava);
  if (km.total > 0) {
    const partes = [km.plan ? `plan ${fmtNum(km.plan, 1)}` : null, km.extra ? `extra ${fmtNum(km.extra, 1)}` : null, km.hyrox ? `Hyrox ${fmtNum(km.hyrox, 1)} según el plan` : null].filter(Boolean);
    L.push('');
    L.push(`Kilómetros de carrera: ${fmtNum(km.total, 1)} km (${partes.join(' · ')})${km.ritmo_s_km ? ` · ritmo medio en continuo ${mmss(km.ritmo_s_km)} /km` : ''}`);
  }

  // Pie
  L.push('');
  // Días sin entrenar que movieron las sesiones (la sesión no se pierde: se hace otro día)
  const diasSinEntrenar = cal.movidas.map((f) => {
    const m = (diaDe(f) || {}).motivo;
    return `${diaCorto(f)} sin entrenar${m ? ` (${minuscula(m)})` : ''}, sesiones movidas un día`;
  });
  const todoNoHecho = [...diasSinEntrenar, ...sesionesNoHechas, ...noHecho];
  L.push(`No hecho: ${todoNoHecho.length ? todoNoHecho.join(' · ') : 'nada'}`);

  const habitos = (plan.habitos || []).map((hb) => {
    const n = dias.filter((f) => ((g(ids.habitos(f)) || {}).marcados || {})[hb.id]).length;
    const nombre = /^[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(hb.texto) ? hb.texto.split(/\s/)[0].toLowerCase() : hb.id;
    return `${nombre} ${n}/7`;
  });
  if (habitos.length) L.push(`Hábitos: ${habitos.join(' · ')}`);

  const c = g(ids.cierre(sem)) || {};
  const v = (x, suf = '') => (x == null || x === '' ? '—' : `${x}${suf}`);
  L.push(`Check-in: energía ${v(c.energia)} · sueño ${v(c.sueno)} · hambre ${v(c.hambre)} · dieta ${v(c.dieta_pct, ' %')} · comidas libres ${v(c.comidas_libres ?? 0)}`);
  L.push(`Espalda: máx ${espMax == null ? '—' : espMax + '/10'} · baja a la pierna: ${pierna ? 'sí' : 'no'} · hormigueo: ${hormigueo ? 'sí' : 'no'}`);
  L.push(`Alertas de salud: ${alertas.length ? alertas.join(' · ') : 'ninguna'}`);
  L.push(`Fotos: ${c.fotos === true ? 'hechas' : c.fotos === false ? 'no hechas' : '—'}`);
  L.push(`Cómo fue: ${c.como_fue || '—'}`);
  L.push(`Dudas para el coach: ${c.dudas || '—'}`);

  const s = [];
  if (sugs.SUBE.length) s.push(`SUBE: ${sugs.SUBE.join(', ')}`);
  if (sugs.AJUSTE.length) s.push(`AJUSTE: ${sugs.AJUSTE.join(', ')}`);
  if (sugs['EN RANGO'].length) s.push(sugs.SUBE.length || sugs.AJUSTE.length ? 'EN RANGO: resto' : `EN RANGO: ${sugs['EN RANGO'].join(', ')}`);
  // En semana de descarga no hay sugerencias: los pesos van rebajados a propósito.
  if (!descarga) L.push(`Sugerencias automáticas → ${s.length ? s.join(' · ') : 'ninguna'}`);

  return L.join('\n') + '\n';
}

/** Para Progreso: peso de trabajo de un registro de ejercicio. */
export const pesoTrabajo = (reg) => pesoUsado(((reg && reg.series) || []).filter((s) => s.hecho));
