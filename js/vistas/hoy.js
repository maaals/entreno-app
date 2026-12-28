// Pantalla Hoy: cabecera, cuenta atrás, mensajes del coach, peso, hábitos y sesión del día.
import * as D from '../datos.js';
import {
  h, hoyISO, fmtFechaLarga, fmtFechaCorta, claveDia, sumarDias, diasEntre, fmtNum, parseNum, aFecha, fmtDiaMes,
} from '../util.js';
import { ids, sesionPorId, semanaDeFecha, DIAS, calendarioEfectivo } from '../plan.js';
import { plegable, pedirMotivo, dialogo, confirmar, toast, alertaSalud } from '../ui.js';
import { bloqueEjercicios } from './fuerza.js';
import { bloqueCarrera, hayTemporizadorEnMarcha } from './carrera.js';
import { bloqueTexto, bloqueEstaciones, bloqueCircuito } from './hyrox.js';
import { seccionReloj, carreraDelDia, seccionSaludDia } from './reloj.js';
import { navegar } from '../app.js';
import { abrirModoEntreno } from './modo.js';
import { mostrarTarjetaSesion } from './tarjeta.js';

let fechaSel = null;
let contenedor = null;

export function vistaHoy(cont) {
  contenedor = cont;
  render();
}

export function refrescarHoy() {
  if (contenedor && contenedor.isConnected) render();
}

/** Fecha que se muestra (hoy salvo que se elija otro día en la tira). */
export const fechaVista = () => fechaSel || hoyISO();
export function irAFecha(f) {
  fechaSel = f === hoyISO() ? null : f;
}

function render() {
  const scrollY = window.scrollY;
  const fecha = fechaVista();
  const actual = D.getPlanActual();
  contenedor.replaceChildren();

  if (!actual) {
    contenedor.append(h('div', { class: 'vacio' },
      h('h2', null, 'Aún no hay ningún plan'),
      h('p', null, 'Configura la conexión con GitHub en Ajustes para cargar el plan de la semana, o importa el archivo del plan a mano.'),
      h('button', { type: 'button', class: 'btn primario grande', onclick: () => navegar('ajustes') }, 'Ir a Ajustes')
    ));
    return;
  }

  const plan = D.planDeFecha(fecha);
  const semana = plan ? plan.semana : semanaDeFecha(actual, fecha);
  const ref = plan || actual;

  const lateral = h('div', { class: 'hoy-lateral' },
    cabecera(fecha, plan, semana),
    tiraDias(fecha, plan, semana, actual),
    !plan ? sinPlan(fecha, semana, actual) : null,
    hayTemporizadorEnMarcha() ? h('div', { class: 'aviso-info' }, '⏱ Tienes un temporizador de carrera en marcha. Baja hasta la carrera para volver a él.') : null,
    cuentaAtras(ref, fecha),
    plan ? mensajes(plan) : null,
    plan ? avisosPlan(plan) : null,
    pesoYHabitos(fecha, semana, ref),
    seccionSaludDia(fecha)
  );
  const principal = h('div', { class: 'hoy-principal' }, plan ? sesionDelDia(plan, fecha) : null, relojDelDia(plan, fecha));
  contenedor.append(h('div', { class: 'hoy-rejilla' }, lateral, principal));
  window.scrollTo(0, scrollY);
}

// ---------------- cabecera ----------------

function cabecera(fecha, plan, semana) {
  const esHoy = fecha === hoyISO();
  return h('header', { class: 'hoy-cab' },
    h('p', { class: 'hoy-fecha' }, esHoy ? `Hoy · ${fmtFechaLarga(fecha)}` : fmtFechaLarga(fecha).replace(/^./, (c) => c.toUpperCase())),
    h('h1', null, `Semana ${semana}`, plan ? h('span', { class: 'hoy-bloque' }, ` · ${plan.bloque}`) : null),
    plan && plan.titulo ? h('p', { class: 'hoy-titulo' }, plan.titulo) : null,
    plan && plan.tipo === 'descarga' ? h('div', { class: 'banner-descarga' }, h('strong', null, 'Semana de descarga'), ' · Menos volumen y peso: se trata de recuperar, no de apretar.') : null,
    plan && plan.tipo === 'competicion' ? h('div', { class: 'banner-competicion' }, h('strong', null, 'Semana de competición'), ' · Descansa, come bien y llega fresco.') : null
  );
}

function tiraDias(fecha, plan, semana, actual) {
  // Lunes de la semana que se ve
  const lunes = plan ? plan.inicio : sumarDias(actual.inicio, (semana - actual.semana) * 7);
  const hoy = hoyISO();
  return h('nav', { class: 'tira-dias', 'aria-label': 'Días de la semana' },
    h('button', { type: 'button', class: 'tira-flecha', 'aria-label': 'Semana anterior', onclick: () => { irAFecha(sumarDias(lunes, -7)); render(); } }, '‹'),
    DIAS.map((k, i) => {
      const f = sumarDias(lunes, i);
      const p = plan || D.planDeFecha(f);
      const est = p ? estadoDia(p, f) : null;
      return h('button', {
        type: 'button',
        class: `tira-dia ${f === fecha ? 'sel' : ''} ${f === hoy ? 'hoy' : ''} ${est ? 'est-' + est : ''}`,
        'aria-current': f === fecha ? 'date' : undefined,
        'aria-label': `${fmtFechaLarga(f)}${est ? ', ' + est.replace('_', ' ') : ''}`,
        onclick: () => { irAFecha(f); render(); },
      }, h('span', null, fmtFechaCorta(f).split(' ')[0]), h('strong', null, aFecha(f).getDate()), h('i', { class: 'punto' }));
    }),
    h('button', { type: 'button', class: 'tira-flecha', 'aria-label': 'Semana siguiente', onclick: () => { irAFecha(sumarDias(lunes, 7)); render(); } }, '›')
  );
}

/** Sesión asignada a una fecha: la elegida a mano, o la del calendario con los días sin entrenar ya movidos. */
export function sesionDeFecha(plan, fecha) {
  const cal = calendarioEfectivo(plan, D.registro).porFecha;
  if (cal.has(fecha)) return cal.get(fecha);
  const dia = D.registro(ids.dia(fecha));
  if (dia && dia.sesionId !== undefined && dia.sesionId !== null) return dia.sesionId || null;
  return plan.calendario[claveDia(fecha)] || null;
}

/** 'hecha' | 'parcial' | 'no_hecha' | 'en_curso' | 'descanso' | 'pendiente' | null */
export function estadoDia(plan, fecha) {
  const dia = D.registro(ids.dia(fecha));
  if (dia && dia.noEntreno) return 'no_hecha';
  const sid = sesionDeFecha(plan, fecha);
  if (!sid) return 'descanso';
  const r = D.registro(ids.sesion(plan.semana, sid));
  if (r && r.estado) {
    if (r.estado === 'no_hecha') return 'no_hecha';
    if (r.fecha === fecha || !r.fecha) return r.estado;
  }
  return fecha < hoyISO() ? 'no_hecha' : 'pendiente';
}

function sinPlan(fecha, semana, actual) {
  const futuro = semana > actual.semana;
  return h('div', { class: 'aviso-info' },
    futuro
      ? `Todavía no ha llegado el plan de la semana ${semana}. Puedes apuntar el peso y los hábitos; las sesiones aparecerán cuando se cargue el plan.`
      : `No hay plan guardado para la semana ${semana}.`,
    h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => { irAFecha(actual.fin < hoyISO() ? actual.fin : actual.inicio); render(); } }, `Ver la semana ${actual.semana}`)
  );
}

function cuentaAtras(plan, fecha) {
  const evs = (plan.eventos || []).map((e) => ({ ...e, dias: diasEntre(hoyISO(), e.fecha) })).filter((e) => e.dias >= 0);
  if (!evs.length) return null;
  return h('div', { class: 'cuenta-atras' }, evs.map((e) =>
    h('div', { class: 'evento' },
      h('strong', null, e.dias === 0 ? '¡Hoy!' : e.dias),
      h('span', null, e.dias === 0 ? '' : e.dias === 1 ? 'día' : 'días'),
      h('p', null, e.nombre, h('small', null, fmtDiaMes(e.fecha)))
    )
  ));
}

function mensajes(plan) {
  return plegable('Mensaje del coach y objetivos', h('div', null,
    h('p', { class: 'mensaje-coach' }, plan.mensaje_coach),
    plan.objetivos.length ? h('ul', { class: 'objetivos' }, plan.objetivos.map((o) => h('li', null, o))) : null
  ), { clase: 'plegable-coach' });
}

function avisosPlan(plan) {
  if (!plan.avisos.length) return null;
  const alertas = plan.avisos.filter((a) => a.nivel === 'alerta');
  const info = plan.avisos.filter((a) => a.nivel !== 'alerta');
  return plegable(
    h('span', null, 'Avisos ', alertas.length ? h('span', { class: 'contador rojo' }, alertas.length) : null, info.length ? h('span', { class: 'contador' }, info.length) : null),
    h('div', { class: 'pila' },
      alertas.map((a) => h('div', { class: 'aviso-alerta' }, a.texto)),
      info.map((a) => h('div', { class: 'aviso-neutro' }, a.texto))
    ),
    { clase: 'plegable-avisos' }
  );
}

// ---------------- peso y hábitos ----------------

function pesoYHabitos(fecha, semana, plan) {
  const regPeso = D.registro(ids.peso(fecha));
  const inp = h('input', {
    class: 'input num grande', type: 'text', inputmode: 'decimal', placeholder: '—', value: regPeso ? fmtNum(regPeso.kg) : '',
    'aria-label': 'Peso corporal en kg',
    onchange: async () => {
      const kg = parseNum(inp.value);
      if (kg !== null && (kg < 30 || kg > 250)) {
        toast('Ese peso no parece correcto', 'aviso');
        return;
      }
      await D.actualizar(ids.peso(fecha), { tipo: 'peso', semana, fecha }, { kg });
      inp.value = fmtNum(kg);
      media.replaceWith((media = mediaSemana(semana)));
      toast(kg === null ? 'Peso borrado' : `Peso guardado: ${fmtNum(kg)} kg`, 'ok', 1500);
    },
    onkeydown: (e) => { if (e.key === 'Enter') inp.blur(); },
  });
  let media = mediaSemana(semana);

  const regHab = D.registro(ids.habitos(fecha));
  const marcados = (regHab && regHab.marcados) || {};
  const habitos = h('div', { class: 'habitos' }, (plan.habitos || []).map((hb) => {
    const b = h('button', {
      type: 'button', class: `habito ${marcados[hb.id] ? 'activo' : ''}`, 'aria-pressed': marcados[hb.id] ? 'true' : 'false',
      onclick: async () => {
        const actual = (D.registro(ids.habitos(fecha)) || {}).marcados || {};
        const nuevo = { ...actual, [hb.id]: !actual[hb.id] };
        await D.actualizar(ids.habitos(fecha), { tipo: 'habitos', semana, fecha }, { marcados: nuevo });
        b.classList.toggle('activo', nuevo[hb.id]);
        b.setAttribute('aria-pressed', nuevo[hb.id] ? 'true' : 'false');
      },
    }, h('span', { class: 'habito-check' }, '✓'), hb.texto);
    return b;
  }));

  return h('section', { class: 'tarjeta' },
    h('div', { class: 'peso-fila' },
      h('label', { class: 'campo' }, h('span', { class: 'lbl' }, 'Peso de hoy'), h('div', { class: 'con-sufijo' }, inp, h('span', null, 'kg'))),
      media
    ),
    (plan.habitos || []).length ? h('p', { class: 'lbl' }, 'Hábitos') : null,
    (plan.habitos || []).length ? habitos : null
  );
}

export function pesosSemana(semana) {
  return D.registrosSemana(semana).filter((r) => r.tipo === 'peso' && r.kg != null).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
}

function mediaSemana(semana) {
  const p = pesosSemana(semana);
  if (!p.length) return h('p', { class: 'media-peso' }, 'Sin registros esta semana');
  const m = p.reduce((a, r) => a + r.kg, 0) / p.length;
  return h('p', { class: 'media-peso' }, h('strong', null, `${fmtNum(m, 1)} kg`), ` media semana · ${p.length} ${p.length === 1 ? 'registro' : 'registros'}`);
}

// ---------------- sesión ----------------

/** Actividades del reloj de ese día; la carrera que ya sale dentro de la sesión no se repite. */
function relojDelDia(plan, fecha) {
  const sid = plan ? sesionDeFecha(plan, fecha) : null;
  const ses = sid ? sesionPorId(plan, sid) : null;
  const tieneCarrera = ses && ses.bloques.some((b) => b.tipo === 'carrera');
  const c = tieneCarrera ? carreraDelDia(fecha) : null;
  return seccionReloj(fecha, { excluir: c ? [c.id] : [] });
}

function sesionDelDia(plan, fecha) {
  const dia = D.registro(ids.dia(fecha));
  const semana = plan.semana;

  if (dia && dia.noEntreno) {
    const cal = calendarioEfectivo(plan, D.registro);
    const movio = cal.movidas.includes(fecha);
    const siguiente = [...cal.porFecha].find(([f, sid]) => f > fecha && sid);
    const sig = siguiente && sesionPorId(plan, siguiente[1]);
    return h('section', { class: 'tarjeta sesion-estado' },
      h('h2', null, 'Hoy no entreno'),
      dia.motivo ? h('p', null, `Motivo: ${dia.motivo}`) : null,
      movio ? h('p', null, 'Las sesiones que quedan se mueven un día (se usa el siguiente día de descanso).') : null,
      sig ? h('p', null, h('strong', null, `Siguiente: ${sig.id} · ${sig.nombre}, ${fmtFechaLarga(siguiente[0])}`)) : null,
      cal.noCaben.length ? h('p', { class: 'aviso-atencion' }, `${cal.noCaben.join(', ')} ya no cabe esta semana. Si quieres hacerla, usa «Cambiar sesión» un día de descanso.`) : null,
      h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => { await D.actualizar(ids.dia(fecha), { tipo: 'dia', semana, fecha }, { noEntreno: false, motivo: null }); render(); } }, 'Deshacer')
    );
  }

  const sid = sesionDeFecha(plan, fecha);
  const sesion = sid ? sesionPorId(plan, sid) : null;
  if (!sesion) {
    return h('section', { class: 'tarjeta sesion-estado' },
      h('h2', null, 'Descanso'),
      h('p', null, 'Hoy no hay sesión en el plan. Recupera, camina y come bien.'),
      h('button', { type: 'button', class: 'btn btn-sec', onclick: () => elegirSesion(plan, fecha) }, 'Entrenar igualmente: elegir sesión')
    );
  }

  const regSes = D.registro(ids.sesion(semana, sesion.id));
  const ctx = { plan, sesion, semana, fecha, refrescar: render };

  if (regSes && regSes.estado === 'no_hecha') {
    return h('section', { class: 'tarjeta sesion-estado' },
      h('h2', null, `${sesion.id} · ${sesion.nombre}: no hecha`),
      regSes.motivo ? h('p', null, `Motivo: ${regSes.motivo}`) : null,
      h('div', { class: 'fila-botones' },
        h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => { await D.actualizar(regSes.id, {}, { estado: null, motivo: null }); render(); } }, 'Deshacer'),
        h('button', { type: 'button', class: 'btn btn-sec', onclick: () => elegirSesion(plan, fecha) }, 'Elegir otra sesión')
      )
    );
  }

  const terminada = regSes && (regSes.estado === 'hecha' || regSes.estado === 'parcial');
  const otraFecha = regSes && regSes.fecha && regSes.fecha !== fecha;
  const conRegistros = regSes || registrosDeSesion(semana, sesion.id).length > 0;

  return h('div', { class: 'sesion' },
    h('section', { class: 'tarjeta sesion-cab' },
      h('p', { class: 'lbl' }, `Sesión ${sesion.id} · ${sesion.duracion_min} min`),
      h('h2', null, sesion.nombre),
      h('p', { class: 'sesion-detalle' }, sesion.detalle),
      otraFecha ? h('p', { class: 'aviso-info' }, `Esta sesión la empezaste el ${fmtFechaLarga(regSes.fecha)}.`) : null,
      terminada ? h('p', { class: `sesion-terminada est-${regSes.estado}` }, regSes.estado === 'hecha' ? '✓ Sesión terminada' : '◐ Sesión terminada (parcial)') : null,
      sesion.notas.length ? h('ul', { class: 'notas' }, sesion.notas.map((n) => h('li', null, n))) : null,
      !terminada && sesion.bloques.some((b) => b.tipo === 'ejercicios')
        ? h('button', { type: 'button', class: 'btn primario grande btn-modo', onclick: () => abrirModoEntreno(ctx) }, conRegistros ? '▶ Seguir en modo entreno' : '▶ Modo entreno')
        : null,
      h('div', { class: 'fila-botones' },
        h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => elegirSesion(plan, fecha) }, 'Cambiar sesión'),
        h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => noEntreno(plan, fecha) }, 'Hoy no entreno'),
        h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => noPude(ctx) }, `No pude hacer ${sesion.id}`),
        conRegistros ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => cambiarFecha(ctx) }, 'Cambiar fecha') : null
      )
    ),
    sesion.bloques.map((b) => {
      switch (b.tipo) {
        case 'ejercicios': return bloqueEjercicios(ctx, b);
        case 'carrera': return bloqueCarrera(ctx, b);
        case 'texto': return bloqueTexto(b);
        case 'estaciones': return bloqueEstaciones(ctx, b);
        case 'circuito': return bloqueCircuito(ctx, b);
        default: return null;
      }
    }),
    finSesion(ctx, regSes)
  );
}

/** Todo lo registrado de una sesión (ejercicios, carreras, estaciones… y la propia sesión). */
function registrosDeSesion(semana, sesionId) {
  return D.registrosSemana(semana).filter((r) => r.sesionId === sesionId && r.tipo !== 'dia');
}

/** Cambia el día en que se hizo una sesión ya registrada (si se apuntó en el día equivocado). */
async function cambiarFecha(ctx) {
  const { plan, sesion, semana } = ctx;
  const regs = registrosDeSesion(semana, sesion.id);
  const regSes = D.registro(ids.sesion(semana, sesion.id));
  const actual = (regSes && regSes.fecha) || (regs.find((r) => r.fecha) || {}).fecha || ctx.fecha;
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(plan.inicio, i));
  const nueva = await dialogo({
    titulo: `¿Qué día hiciste ${sesion.id} · ${sesion.nombre}?`,
    contenido: (cerrar) => h('div', { class: 'pila' },
      h('p', { class: 'ayuda' }, 'Cambia la fecha de todo lo registrado en esta sesión. Los pesos, repeticiones y tiempos no se tocan.'),
      dias.map((f) => h('button', { type: 'button', class: `opcion-sesion ${f === actual ? 'actual' : ''}`, disabled: f > hoyISO(), onclick: () => cerrar(f) },
        h('strong', null, fmtFechaLarga(f).replace(/^./, (c) => c.toUpperCase())), f === actual ? h('em', null, 'fecha actual') : null))),
    botones: [{ texto: 'Cancelar', valor: null }],
  });
  if (!nueva || nueva === actual) return;
  for (const r of regs) if (r.fecha !== nueva) await D.actualizar(r.id, {}, { fecha: nueva });
  if (!regSes) await D.actualizar(ids.sesion(semana, sesion.id), { tipo: 'sesion', semana, sesionId: sesion.id }, { fecha: nueva });
  // Que ese día muestre esta sesión (igual que «Cambiar sesión»), salvo que esté marcado como «no entreno».
  const diaNuevo = D.registro(ids.dia(nueva));
  if (!(diaNuevo && diaNuevo.noEntreno) && sesionDeFecha(plan, nueva) !== sesion.id) {
    await D.actualizar(ids.dia(nueva), { tipo: 'dia', semana, fecha: nueva }, { sesionId: sesion.id });
  }
  toast(`${sesion.id} pasa al ${fmtFechaLarga(nueva)}`, 'ok');
  irAFecha(nueva);
  render();
}

async function elegirSesion(plan, fecha) {
  const semana = plan.semana;
  const valor = await dialogo({
    titulo: 'Elegir sesión para este día',
    contenido: (cerrar) => h('div', { class: 'pila' }, plan.sesiones.map((s) => {
      const r = D.registro(ids.sesion(semana, s.id));
      const est = r && r.estado ? { hecha: '✓ hecha', parcial: '◐ parcial', en_curso: 'empezada', no_hecha: 'no hecha' }[r.estado] : '';
      return h('button', { type: 'button', class: 'opcion-sesion', onclick: () => cerrar(s.id) },
        h('strong', null, `${s.id} · ${s.nombre}`), h('span', null, s.detalle), est ? h('em', null, est) : null);
    })),
    botones: [
      { texto: 'Descanso', valor: '__descanso' },
      { texto: 'Como en el plan', valor: '__plan' },
    ],
  });
  if (!valor) return;
  const sesionId = valor === '__plan' ? null : valor === '__descanso' ? '' : valor;
  await D.actualizar(ids.dia(fecha), { tipo: 'dia', semana, fecha }, { sesionId, noEntreno: false });
  render();
}

async function noEntreno(plan, fecha) {
  const motivo = await pedirMotivo('Hoy no entreno', ['Cansancio', 'Trabajo / estudios', 'Molestia', 'Enfermo'], { obligatorio: true });
  if (!motivo) return;
  await D.actualizar(ids.dia(fecha), { tipo: 'dia', semana: plan.semana, fecha }, { noEntreno: true, motivo });
  render();
}

async function noPude(ctx) {
  const motivo = await pedirMotivo(`No pude hacer ${ctx.sesion.id} · ${ctx.sesion.nombre}`, ['Falta de tiempo', 'Molestia', 'Enfermo', 'Exámenes'], { obligatorio: true });
  if (!motivo) return;
  await D.actualizar(ids.sesion(ctx.semana, ctx.sesion.id), { tipo: 'sesion', semana: ctx.semana, sesionId: ctx.sesion.id }, { fecha: ctx.fecha, estado: 'no_hecha', motivo });
  render();
}

// ---------------- fin de sesión: espalda y terminar ----------------

/** Lo que falta para dar la sesión por completa (sin contar opcionales). */
export function pendientesSesion(semana, sesion) {
  const falta = [];
  for (const b of sesion.bloques) {
    if (b.tipo === 'ejercicios') {
      for (const ej of b.ejercicios) {
        const r = D.registro(ids.ejercicio(semana, sesion.id, ej.id));
        if (ej.opcional) continue;
        const hechas = r && r.series ? r.series.filter((s) => s.hecho).length : 0;
        if (!r || r.saltado || hechas < ej.series) falta.push(ej.nombre);
      }
    } else if (b.tipo === 'carrera') {
      const r = D.registro(ids.carrera(semana, sesion.id, b.id));
      if (!r || r.completado !== 'si') falta.push(b.titulo);
    } else if (b.tipo === 'estaciones') {
      const sin = b.estaciones.filter((e) => e.registro === 'tiempo' && !((D.registro(ids.estacion(semana, sesion.id, e.id)) || {}).tiempos || []).length);
      if (sin.length) falta.push(`${sin.length} estación(es) sin tiempo`);
    } else if (b.tipo === 'circuito') {
      const r = D.registro(ids.circuito(semana, sesion.id, b.id)) || {};
      const n = b.registro === 'tiempo_por_ronda' ? (r.rondas || []).length : r.total != null ? b.rondas : 0;
      if (n < b.rondas) falta.push(b.titulo);
    }
  }
  return falta;
}

export function hayAlertaEspalda(e) {
  return Boolean(e && ((e.nivel ?? 0) >= 5 || e.pierna || e.hormigueo));
}

function finSesion(ctx, regSes) {
  const id = ids.sesion(ctx.semana, ctx.sesion.id);
  const esp = (regSes && regSes.espalda) || {};
  const base = { tipo: 'sesion', semana: ctx.semana, sesionId: ctx.sesion.id };
  const alerta = h('div');
  const pintarAlerta = (e) => alerta.replaceChildren(hayAlertaEspalda(e)
    ? alertaSalud('Para y no fuerces. No sigas con ejercicios que carguen la espalda. Si la molestia persiste o baja a la pierna, consulta con tu médico o fisio.')
    : '');
  pintarAlerta(esp);

  const guardarEsp = async (cambios) => {
    const actual = (D.registro(id) || {}).espalda || {};
    const nueva = { ...actual, ...cambios };
    await D.actualizar(id, base, { espalda: nueva, ...(D.registro(id) && D.registro(id).fecha ? {} : { fecha: ctx.fecha, estado: 'en_curso' }) });
    pintarAlerta(nueva);
  };

  const escala = h('div', { class: 'escala', role: 'radiogroup', 'aria-label': 'Molestia lumbar de 0 a 10' },
    Array.from({ length: 11 }, (_, n) => h('button', {
      type: 'button', role: 'radio', class: `escala-n n${n} ${esp.nivel === n ? 'activo' : ''}`, 'aria-checked': esp.nivel === n ? 'true' : 'false',
      onclick: (e) => {
        escala.querySelectorAll('button').forEach((b) => { b.classList.remove('activo'); b.setAttribute('aria-checked', 'false'); });
        e.currentTarget.classList.add('activo');
        e.currentTarget.setAttribute('aria-checked', 'true');
        guardarEsp({ nivel: n });
      },
    }, n))
  );
  const casilla = (campo, texto) => h('label', { class: 'check-salud' },
    h('input', { type: 'checkbox', checked: Boolean(esp[campo]), onchange: (e) => guardarEsp({ [campo]: e.target.checked }) }),
    h('span', null, texto));

  // Estación más dura (sesiones con estaciones)
  const estaciones = ctx.sesion.bloques.filter((b) => b.tipo === 'estaciones').flatMap((b) => b.estaciones);
  const masDura = estaciones.length
    ? h('label', { class: 'campo' }, h('span', { class: 'lbl' }, 'Estación más dura'),
        h('select', { class: 'input', onchange: (e) => D.actualizar(id, base, { masDura: e.target.value || null }) },
          h('option', { value: '' }, '—'),
          estaciones.map((s) => h('option', { value: s.nombre, selected: regSes && regSes.masDura === s.nombre }, s.nombre))))
    : null;

  const terminar = async () => {
    const r = D.registro(id) || {};
    if (!r.espalda || r.espalda.nivel === undefined) {
      toast('Antes de terminar, marca la molestia lumbar (0 si no hay ninguna).', 'aviso', 3500);
      escala.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const falta = pendientesSesion(ctx.semana, ctx.sesion);
    let estado = 'hecha';
    if (falta.length) {
      const ok = await confirmar('Terminar como parcial', `Falta: ${falta.join(', ')}. ¿Terminar la sesión como parcial?`, { si: 'Terminar (parcial)' });
      if (!ok) return;
      estado = 'parcial';
    }
    await D.actualizar(id, base, { estado, fecha: r.fecha || ctx.fecha, terminadaEn: new Date().toISOString() });
    render();
    mostrarTarjetaSesion(ctx);
  };

  const terminada = regSes && (regSes.estado === 'hecha' || regSes.estado === 'parcial');
  return h('section', { class: 'tarjeta fin-sesion' },
    h('h3', null, 'Chequeo de espalda'),
    h('p', { class: 'lbl' }, 'Molestia lumbar ahora (0 = nada · 10 = máxima)'),
    escala,
    casilla('pierna', 'Baja a la pierna'),
    casilla('hormigueo', 'Hormigueo o adormecimiento'),
    alerta,
    masDura,
    h('button', { type: 'button', class: 'btn primario grande', onclick: terminar }, terminada ? 'Actualizar fin de sesión' : 'Terminar sesión'),
    terminada ? h('div', { class: 'fila-botones' },
      h('button', { type: 'button', class: 'btn btn-sec', onclick: () => mostrarTarjetaSesion(ctx) }, 'Ver tarjeta de la sesión'),
      h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => { await D.actualizar(id, base, { estado: 'en_curso' }); render(); } }, 'Reabrir sesión')) : null
  );
}
