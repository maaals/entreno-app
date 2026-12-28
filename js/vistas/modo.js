// Modo entreno: un ejercicio por pantalla, números grandes y descanso a pantalla completa.
// Guarda en los mismos registros que la lista de la pantalla Hoy.
import * as D from '../datos.js';
import { h, fmtNum, mmss, redondear } from '../util.js';
import { ids, ejerciciosDeSesion } from '../plan.js';
import { iniciarDescanso, descansoActual, ajustarDescanso, parar as pararDescanso } from '../descanso.js';
import { desbloquear } from '../sonido.js';
import { toast, pedirMotivo } from '../ui.js';
import { guardarEnSesion } from './comun.js';
import { textoObjetivo, semanaPasada, fmtUltimo, seriesIniciales, recordEjercicio } from './fuerza.js';
import { textoMarca } from '../records.js';

let abierto = null;

export function abrirModoEntreno(ctx) {
  if (abierto) abierto.cerrar();
  desbloquear();
  const ejercicios = ejerciciosDeSesion(ctx.sesion);
  if (!ejercicios.length) return;

  const idDe = (ej) => ids.ejercicio(ctx.semana, ctx.sesion.id, ej.id);
  const regDe = (ej) => D.registro(idDe(ej));
  const hechasDe = (ej) => ((regDe(ej) || {}).series || []).filter((s) => s.hecho).length;
  const totalDe = (ej) => Math.max(ej.series, ((regDe(ej) || {}).series || []).length); // cuenta las series añadidas
  const cerrado = (ej) => Boolean((regDe(ej) || {}).saltado) || hechasDe(ej) >= totalDe(ej);

  let idx = Math.max(0, ejercicios.findIndex((e) => !cerrado(e)));
  let borrador = null; // valores de la serie en curso, aún sin marcar
  let lock = null;
  let intervalo = null;

  const cuerpo = h('div', { class: 'modo-cuerpo' });
  const pos = h('span', { class: 'modo-pos' });
  const capa = h('div', { class: 'modo', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Modo entreno' },
    h('div', { class: 'modo-cab' },
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ir(-1), 'aria-label': 'Ejercicio anterior' }, '‹'),
      pos,
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => ir(1), 'aria-label': 'Ejercicio siguiente' }, '›'),
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => cerrar() }, 'Salir')
    ),
    cuerpo
  );
  document.body.append(capa);
  document.body.classList.add('sin-scroll', 'modo-abierto');

  // Deslizar a izquierda o derecha cambia de ejercicio.
  let x0 = null;
  let y0 = null;
  capa.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  capa.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2 && !e.target.closest('button, input')) ir(dx < 0 ? 1 : -1);
  }, { passive: true });

  async function pedirWakeLock() {
    try {
      if ('wakeLock' in navigator) lock = await navigator.wakeLock.request('screen');
    } catch { /* sin permiso: no pasa nada */ }
  }
  const alVolver = () => {
    if (document.visibilityState === 'visible') {
      pedirWakeLock();
      pintar();
    }
  };
  document.addEventListener('visibilitychange', alVolver);
  pedirWakeLock();

  function ir(d) {
    const n = idx + d;
    if (n < 0 || n >= ejercicios.length) return;
    idx = n;
    borrador = null;
    pintar();
  }

  /** Valores con los que arranca la serie i: lo ya escrito, la serie anterior o lo de la semana pasada. */
  function valoresIniciales(ej, series, i) {
    const s = series[i];
    const previa = i > 0 ? series[i - 1] : null;
    const pasada = regDe(ej) && regDe(ej).cambio ? null : semanaPasada(ej, ctx.semana);
    const repsPasada = pasada && pasada.reps ? pasada.reps[Math.min(i, pasada.reps.length - 1)] : null;
    const segPasada = pasada && pasada.segundos ? pasada.segundos[Math.min(i, pasada.segundos.length - 1)] : null;
    return {
      peso: s.peso ?? (previa ? previa.peso : null) ?? null,
      reps: s.reps ?? (previa && previa.hecho ? previa.reps : null) ?? repsPasada ?? ej.reps_min ?? null,
      segundos: s.segundos ?? segPasada ?? ej.segundos ?? null,
    };
  }

  function pintar() {
    clearInterval(intervalo);
    intervalo = null;
    const ej = ejercicios[idx];
    const reg = regDe(ej);
    const cambio = reg && reg.cambio;
    const nombre = cambio ? cambio.nombre : ej.nombre;
    const series = seriesIniciales(ej, reg);
    const hechas = series.filter((s) => s.hecho).length;
    const conPeso = ej.medida === 'peso_reps' || (ej.medida === 'reps' && ej.peso != null && !cambio) || (cambio && ej.medida !== 'segundos' && ej.medida !== 'reps');
    const total = ejercicios.length;
    pos.textContent = `${idx + 1} / ${total} · ${ctx.sesion.nombre}`;

    const pasada = cambio ? null : fmtUltimo(semanaPasada(ej, ctx.semana), ej);
    const rec = cambio ? null : recordEjercicio(ej, ctx.semana, series);
    const cab = h('div', { class: 'modo-ej' },
      h('h2', null, nombre),
      cambio ? h('p', { class: 'modo-sub' }, `En lugar de ${ej.nombre}`) : null,
      h('p', { class: 'modo-obj' }, textoObjetivo(ej), pasada ? h('span', null, ` · semana pasada ${pasada}`) : null),
      rec ? h('p', { class: 'modo-record' }, `🏆 Récord: ${textoMarca(ej.medida, rec.valor, ej.unidad)} (antes ${textoMarca(ej.medida, rec.antes, ej.unidad).replace('1RM est. ', '')})`) : null,
      h('div', { class: 'modo-puntos', 'aria-label': `${hechas} de ${series.length} series hechas` },
        series.map((s, i) => h('span', { class: `modo-punto ${s.hecho ? 'hecho' : i === hechas ? 'actual' : ''}` })))
    );

    const d = descansoActual();
    const enDescanso = d && d.fin > Date.now();
    const todoHecho = ejercicios.every(cerrado);
    const sig = ejercicios.slice(idx + 1).find((e) => !cerrado(e)) || ejercicios.find((e) => !cerrado(e));

    // ----- descanso a pantalla completa -----
    if (enDescanso) {
      const cuenta = h('div', { class: 'modo-cuenta', role: 'timer' });
      const barra = h('div', { class: 'tm-barra-relleno' });
      const proximo = hechas < series.length && !(reg && reg.saltado)
        ? `Después: serie ${hechas + 1} de ${series.length}`
        : sig ? `Después: ${(regDe(sig) || {}).cambio ? regDe(sig).cambio.nombre : sig.nombre}` : 'Después: chequeo de espalda';
      const tic = () => {
        const e = descansoActual();
        const resta = e ? Math.ceil((e.fin - Date.now()) / 1000) : 0;
        if (resta <= 0) return finDescanso();
        cuenta.textContent = mmss(resta);
        barra.style.transform = `scaleX(${Math.min(1, 1 - resta / e.total)})`;
      };
      cuerpo.replaceChildren(cab,
        h('div', { class: 'modo-centro' },
          h('p', { class: 'modo-fase' }, 'Descanso'),
          cuenta,
          h('p', { class: 'modo-sig' }, proximo)),
        h('div', { class: 'modo-pie' },
          h('div', { class: 'tm-barra' }, barra),
          h('div', { class: 'modo-botones' },
            h('button', { type: 'button', class: 'btn tm-btn', onclick: () => { ajustarDescanso(-15); tic(); } }, '−15 s'),
            h('button', { type: 'button', class: 'btn tm-btn', onclick: () => { ajustarDescanso(15); tic(); } }, '+15 s'),
            h('button', { type: 'button', class: 'btn tm-btn primario', onclick: () => { pararDescanso(); finDescanso(); } }, 'Saltar descanso'))));
      intervalo = setInterval(tic, 250);
      tic();
      return;
    }

    // ----- todo hecho -----
    if (todoHecho) {
      cuerpo.replaceChildren(
        h('div', { class: 'modo-centro' },
          h('p', { class: 'modo-fase ok' }, '✓ Pesas terminadas'),
          h('p', { class: 'modo-sig' }, 'Sal del modo entreno para el resto de la sesión y el chequeo de espalda.')),
        h('div', { class: 'modo-pie' }, h('button', { type: 'button', class: 'btn primario grande', onclick: () => cerrar() }, 'Salir')));
      return;
    }

    // ----- ejercicio saltado o completo -----
    if ((reg && reg.saltado) || hechas >= series.length) {
      const resumen = reg && reg.saltado ? `Saltado${reg.motivoSalto ? ` · ${reg.motivoSalto}` : ''}`
        : series.filter((s) => s.hecho).map((s) => (ej.medida === 'segundos' ? `${s.segundos} s` : `${conPeso && s.peso != null ? `${fmtNum(s.peso)} × ` : ''}${s.reps}`)).join(' · ');
      cuerpo.replaceChildren(cab,
        h('div', { class: 'modo-centro' },
          h('p', { class: `modo-fase ${reg && reg.saltado ? '' : 'ok'}` }, reg && reg.saltado ? 'Saltado' : '✓ Completo'),
          h('p', { class: 'modo-sig' }, resumen)),
        h('div', { class: 'modo-pie' },
          reg && reg.saltado ? null : h('button', { type: 'button', class: 'btn btn-sec', onclick: () => extra(ej, series) }, '+ Otra serie'),
          sig ? h('button', { type: 'button', class: 'btn primario grande', onclick: () => { idx = ejercicios.indexOf(sig); borrador = null; pintar(); } }, `Siguiente: ${sig.nombre}`) : null));
      return;
    }

    // ----- serie en curso -----
    const i = hechas;
    if (!borrador) borrador = valoresIniciales(ej, series, i);
    const campo = (etq, clave, paso, { decimal = false, sufijo = '' } = {}) => {
      const inp = h('input', {
        class: 'modo-num', type: 'text', inputmode: decimal ? 'decimal' : 'numeric', autocomplete: 'off', 'aria-label': etq,
        value: borrador[clave] == null ? '' : decimal ? fmtNum(borrador[clave]) : String(borrador[clave]),
        onchange: () => {
          const v = Number(String(inp.value).replace(',', '.'));
          borrador[clave] = inp.value.trim() === '' || !Number.isFinite(v) ? null : Math.max(0, v);
        },
      });
      const mover = (dd) => () => {
        borrador[clave] = redondear(Math.max(0, (borrador[clave] ?? 0) + dd));
        inp.value = decimal ? fmtNum(borrador[clave]) : String(borrador[clave]);
      };
      return h('div', { class: 'modo-campo' },
        h('span', { class: 'lbl' }, `${etq}${sufijo ? ` (${sufijo})` : ''}`),
        h('div', { class: 'modo-stepper' },
          h('button', { type: 'button', class: 'btn-paso modo-paso', onclick: mover(-paso), 'aria-label': `Menos ${etq.toLowerCase()}` }, '−'),
          inp,
          h('button', { type: 'button', class: 'btn-paso modo-paso', onclick: mover(paso), 'aria-label': `Más ${etq.toLowerCase()}` }, '+')));
    };
    const lado = ej.por_lado ? ' por lado' : '';
    cuerpo.replaceChildren(cab,
      h('div', { class: 'modo-centro' },
        h('p', { class: 'modo-serie' }, `Serie ${i + 1} de ${series.length}`),
        conPeso ? campo('Peso', 'peso', ej.incremento || 2.5, { decimal: true, sufijo: ej.unidad }) : null,
        ej.medida === 'segundos' ? campo(`Segundos${lado}`, 'segundos', 5) : campo(`Repeticiones${lado}`, 'reps', 1),
        ej.nota ? h('p', { class: 'modo-nota' }, ej.nota) : null),
      h('div', { class: 'modo-pie' },
        h('button', { type: 'button', class: 'btn primario modo-hecho', onclick: () => marcar(ej, series, i, conPeso) }, '✓ Serie hecha'),
        h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => saltar(ej) }, ej.opcional ? 'Saltar (opcional)' : 'Saltar ejercicio')));
  }

  function finDescanso() {
    clearInterval(intervalo);
    intervalo = null;
    // Si el ejercicio quedó completo, tras el descanso se pasa solo al siguiente.
    const ej = ejercicios[idx];
    if (cerrado(ej)) {
      const sig = ejercicios.slice(idx + 1).find((e) => !cerrado(e)) || ejercicios.find((e) => !cerrado(e));
      if (sig) {
        idx = ejercicios.indexOf(sig);
        borrador = null;
      }
    }
    pintar();
  }

  async function guardar(ej, cambios) {
    await guardarEnSesion(ctx, idDe(ej), { tipo: 'ejercicio', ejercicioId: ej.id }, cambios);
  }

  async function marcar(ej, series, i, conPeso) {
    const b = borrador;
    if (ej.medida === 'segundos' ? b.segundos == null : b.reps == null) return toast(ej.medida === 'segundos' ? 'Apunta los segundos' : 'Apunta las repeticiones', 'aviso', 2000);
    if (conPeso && b.peso == null) return toast('Apunta el peso', 'aviso', 2000);
    const antes = recordEjercicio(ej, ctx.semana, series);
    const pesoAnterior = series[i].peso;
    series[i] = { ...series[i], peso: conPeso ? b.peso : null, reps: ej.medida === 'segundos' ? null : b.reps, segundos: ej.medida === 'segundos' ? b.segundos : null, hecho: true };
    // el peso elegido pasa a las series que quedan (si seguían con el anterior)
    for (let j = i + 1; j < series.length; j++) if (!series[j].hecho && series[j].peso === pesoAnterior) series[j].peso = series[i].peso;
    await guardar(ej, { series });
    borrador = null;
    const rec = (regDe(ej) || {}).cambio ? null : recordEjercicio(ej, ctx.semana, series);
    if (rec && (!antes || rec.valor > antes.valor)) toast(`🏆 ¡Récord! ${textoMarca(ej.medida, rec.valor, ej.unidad)}`, 'ok', 4000);
    const nombre = (regDe(ej) || {}).cambio ? regDe(ej).cambio.nombre : ej.nombre;
    const quedan = !ejercicios.every(cerrado);
    if (quedan) await iniciarDescanso(ej.descanso_s, `Descanso · ${nombre}`);
    pintar();
  }

  async function extra(ej, series) {
    const ult = series[series.length - 1];
    series.push({ peso: ult ? ult.peso : null, reps: null, segundos: ej.medida === 'segundos' ? ej.segundos : null, hecho: false });
    await guardar(ej, { series });
    borrador = null;
    pintar(); // la serie añadida queda pendiente y el ejercicio vuelve a estar en curso
  }

  async function saltar(ej) {
    let motivo = 'opcional';
    if (!ej.opcional) {
      motivo = await pedirMotivo(`Saltar ${ej.nombre}`, ['Falta de tiempo', 'Máquina ocupada', 'Molestia'], { obligatorio: true });
      if (!motivo) return;
    }
    await guardar(ej, { saltado: true, motivoSalto: motivo });
    if (/molestia/i.test(motivo)) toast('Si la molestia es lumbar o baja a la pierna, para y no fuerces.', 'aviso', 6000);
    borrador = null;
    pintar();
  }

  function cerrar() {
    clearInterval(intervalo);
    document.removeEventListener('visibilitychange', alVolver);
    if (lock) lock.release().catch(() => {});
    capa.remove();
    document.body.classList.remove('sin-scroll', 'modo-abierto');
    abierto = null;
    ctx.refrescar();
  }

  abierto = { cerrar };
  pintar();
}
