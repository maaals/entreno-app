// Bloque de carrera: esquema, temporizador de intervalos a pantalla completa y registro.
import * as D from '../datos.js';
import { h, mmss, fmtNum, parseNum, parseMmss, fmtMin } from '../util.js';
import { ids, fasesCarrera, calcularTemporizador, esquemaCarrera, minutosCarreraPlan } from '../plan.js';
import { pitar, desbloquear } from '../sonido.js';
import { segmentado, confirmar, alertaSalud } from '../ui.js';
import { guardarEnSesion } from './comun.js';
import { carreraDelDia, tarjetaActividad } from './reloj.js';

const claveTimer = (id) => `timer:${id}`;

export function bloqueCarrera(ctx, b) {
  const id = ids.carrera(ctx.semana, ctx.sesion.id, b.id);
  let verAMano = false;
  let el = construir();
  return el;

  function rehacer() {
    const n = construir();
    el.replaceWith(n);
    el = n;
  }

  async function guardar(cambios) {
    await guardarEnSesion(ctx, id, { tipo: 'carrera', bloqueId: b.id, titulo: b.titulo }, cambios);
  }

  function construir() {
    const reg = D.registro(id);
    const timer = D.localGet(claveTimer(id));
    const fases = fasesCarrera(b);
    const totalS = fases.reduce((a, f) => a + f.dur, 0);
    const minCorrer = minutosCarreraPlan(b);
    const partes = [];
    if (b.calentamiento_s) partes.push(`Calentamiento ${fmtMin(b.calentamiento_s)}`);
    partes.push(esquemaCarrera(b));
    if (b.vuelta_calma_s) partes.push(`Vuelta a la calma ${fmtMin(b.vuelta_calma_s)}`);

    const abrir = () => {
      desbloquear();
      abrirTemporizador({
        id, b, fases,
        alTerminar: async (corridoMs) => {
          const min = Math.round(corridoMs / 60000);
          const completo = corridoMs >= minCorrer * 60000 * 0.95;
          const prev = D.registro(id) || {};
          await guardar({ minutos: min, completado: prev.completado || (completo ? 'si' : 'parcial'), conTemporizador: true });
          rehacer();
        },
        alCerrar: () => rehacer(),
      });
    };

    const boton = timer && !timer.terminado
      ? h('button', { type: 'button', class: 'btn primario grande', onclick: abrir }, '⏱ Volver al temporizador (en marcha)')
      : h('button', { type: 'button', class: 'btn primario grande', onclick: abrir }, reg && reg.conTemporizador ? '▶ Repetir temporizador' : '▶ Empezar temporizador');

    return h('section', { class: 'bloque carrera' },
      h('h3', { class: 'bloque-titulo' }, b.titulo),
      h('p', { class: 'carrera-esquema' }, partes.join(' · ')),
      h('p', { class: 'carrera-total' }, `${fmtNum(minCorrer)} min corriendo · ${Math.round(totalS / 60)} min en total${b.distancia_km ? ` · ${fmtNum(b.distancia_km)} km` : ''}`),
      b.ritmo ? h('p', { class: 'carrera-ritmo' }, b.ritmo) : null,
      b.notas && b.notas.length ? h('ul', { class: 'notas' }, b.notas.map((n) => h('li', null, n))) : null,
      boton,
      formulario(reg)
    );
  }

  function formulario(reg) {
    reg = reg || {};
    const campoNum = (lbl, campo, { decimal = false, sufijo = '', extra = null } = {}) => {
      const inp = h('input', {
        class: 'input num', type: 'text', autocomplete: 'off', inputmode: decimal ? 'decimal' : 'numeric', value: decimal ? fmtNum(reg[campo]) : reg[campo] ?? '',
        onchange: () => guardar({ [campo]: parseNum(inp.value), ...(extra ? extra() : {}) }),
      });
      return h('label', { class: 'campo' }, h('span', { class: 'lbl' }, lbl), h('div', { class: 'con-sufijo' }, inp, sufijo ? h('span', null, sufijo) : null));
    };
    const tiempo = h('input', {
      class: 'input num', type: 'text', autocomplete: 'off', inputmode: 'numeric', placeholder: 'mm:ss', value: reg.tiempo_s != null ? mmss(reg.tiempo_s) : '',
      onchange: () => guardar({ tiempo_s: parseMmss(tiempo.value), manual: Boolean(delReloj) }),
    });
    const sino = (campo, lbl) => h('div', { class: 'campo' }, h('span', { class: 'lbl' }, lbl),
      segmentado([{ valor: true, texto: 'Sí' }, { valor: false, texto: 'No' }], reg[campo], (v) => guardar({ [campo]: v })));

    const alerta = h('div', null, reg.ronchas ? alertaRonchas() : null);
    const ronchas = h('label', { class: 'check-salud' },
      h('input', { type: 'checkbox', checked: Boolean(reg.ronchas), onchange: async (e) => {
        await guardar({ ronchas: e.target.checked });
        alerta.replaceChildren(e.target.checked ? alertaRonchas() : '');
      } }),
      h('span', null, 'Ronchas, hinchazón o dificultad para respirar')
    );
    const notas = h('textarea', { class: 'input', rows: 2, placeholder: 'Notas', onchange: () => guardar({ notas: notas.value.trim() }) }, reg.notas || '');

    // La carrera del reloj de ese día (llega por Strava unas horas después)
    const delReloj = carreraDelDia(reg.fecha || ctx.fecha);
    const usar = async (a) => {
      const cambios = { distancia_km: a.distancia_km, tiempo_s: a.tiempo_total_s, strava_id: a.id, manual: false };
      if (reg.minutos == null) cambios.minutos = Math.round(a.tiempo_mov_s / 60);
      await guardar(cambios);
      rehacer();
    };

    // Con carrera del reloj no se piden distancia ni tiempo (salvo que quiera corregirlos a mano).
    const aMano = !delReloj || verAMano || reg.manual === true;
    const campoDistancia = campoNum('Distancia', 'distancia_km', { decimal: true, sufijo: 'km', extra: () => ({ manual: Boolean(delReloj) }) });

    return h('div', { class: 'carrera-form' },
      h('h4', null, 'Registro'),
      delReloj ? tarjetaActividad(delReloj, { usar: aMano && reg.strava_id !== delReloj.id ? usar : null }) : null,
      h('div', { class: 'campo' }, h('span', { class: 'lbl' }, '¿Completada?'),
        segmentado([{ valor: 'si', texto: 'Sí' }, { valor: 'parcial', texto: 'Parcial' }, { valor: 'no', texto: 'No' }], reg.completado, (v) => guardar({ completado: v }))),
      h('div', { class: 'rejilla-2' },
        campoNum('Minutos corriendo', 'minutos', { sufijo: 'min' }),
        aMano ? campoDistancia : null,
        aMano ? h('label', { class: 'campo' }, h('span', { class: 'lbl' }, 'Tiempo total'), tiempo) : null
      ),
      !aMano ? h('p', { class: 'lbl-ayuda' }, 'Distancia y tiempo: los del reloj. ',
        h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => { verAMano = true; rehacer(); } }, 'Apuntar a mano')) : null,
      h('div', { class: 'campo' }, h('span', { class: 'lbl' }, 'Sensación (1 = muy dura · 5 = muy cómoda)'),
        segmentado([1, 2, 3, 4, 5].map((n) => ({ valor: n, texto: String(n) })), reg.sensacion, (v) => guardar({ sensacion: v }))),
      h('div', { class: 'rejilla-2' }, sino('hablar', '¿Podías hablar?'), sino('picor', '¿Picor?')),
      ronchas,
      alerta,
      notas
    );
  }
}

function alertaRonchas() {
  return alertaSalud('Para de correr ahora. Si tienes dificultad para respirar o se te hinchan la cara, los labios o la garganta, busca atención médica urgente (llama al 112). Coméntalo con tu médico aunque se pase.');
}

// ---------------- temporizador a pantalla completa ----------------

let abierto = null;

/** ¿Hay algún temporizador de carrera en marcha en este dispositivo? */
export function hayTemporizadorEnMarcha() {
  return D.localClaves().some((k) => k.startsWith('timer:') && !D.localGet(k).terminado);
}

function abrirTemporizador({ id, b, fases, alTerminar, alCerrar }) {
  if (abierto) abierto.cerrar();
  const clave = claveTimer(id);
  let est = D.localGet(clave);
  if (!est || est.terminado) {
    est = { inicio: Date.now(), pausadoEn: null, pausaTotal: 0, saltos: {}, terminado: false };
    D.localSet(clave, est);
    pitar(fases[0].tipo === 'trabajo' ? 'trabajo' : 'calma');
  }

  let lock = null;
  let ultimoIdx = null;
  let ultimoSeg = null;
  let int = null;

  const el = {
    fase: h('div', { class: 'tm-fase' }),
    rep: h('div', { class: 'tm-rep' }),
    cuenta: h('div', { class: 'tm-cuenta', role: 'timer' }),
    sig: h('div', { class: 'tm-sig' }),
    barra: h('div', { class: 'tm-barra-relleno' }),
    total: h('div', { class: 'tm-total' }),
    pausa: h('button', { type: 'button', class: 'btn tm-btn', onclick: () => pausar() }),
    aviso: h('p', { class: 'tm-aviso', hidden: true }),
  };
  const capa = h('div', { class: 'temporizador', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Temporizador ${b.titulo}` },
    h('div', { class: 'tm-cab' },
      h('span', null, b.titulo),
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => cerrar() }, 'Minimizar')
    ),
    h('div', { class: 'tm-centro' }, el.fase, el.rep, el.cuenta, el.sig),
    h('div', { class: 'tm-pie' },
      h('div', { class: 'tm-barra' }, el.barra),
      el.total,
      h('div', { class: 'tm-botones' },
        el.pausa,
        h('button', { type: 'button', class: 'btn tm-btn', onclick: () => saltar() }, 'Saltar fase ⏭'),
        h('button', { type: 'button', class: 'btn tm-btn tm-fin', onclick: () => terminar(true) }, 'Terminar')
      ),
      el.aviso
    )
  );
  document.body.append(capa);
  document.body.classList.add('sin-scroll');

  async function pedirWakeLock() {
    if (!('wakeLock' in navigator)) {
      el.aviso.hidden = false;
      el.aviso.textContent = 'Este navegador no puede mantener la pantalla encendida: deja el móvil desbloqueado o súbele el tiempo de bloqueo.';
      return;
    }
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {
      el.aviso.hidden = false;
      el.aviso.textContent = 'No se pudo mantener la pantalla encendida: deja el móvil desbloqueado.';
    }
  }
  const alVolver = () => {
    if (document.visibilityState === 'visible') {
      pedirWakeLock();
      ultimoIdx = null; // al volver no pitamos por fases que pasaron en segundo plano
      tic(true);
    }
  };
  document.addEventListener('visibilitychange', alVolver);
  pedirWakeLock();

  function tic(silencio = false) {
    const c = calcularTemporizador(fases, est, Date.now());
    if (c.terminado) {
      if (!est.terminado) terminar(false, c, silencio);
      return;
    }
    const f = c.fase;
    capa.dataset.tipo = f.tipo;
    capa.classList.toggle('pausado', c.pausado);
    el.fase.textContent = c.pausado ? `${f.nombre} · en pausa` : f.nombre;
    el.rep.textContent = f.rep ? `Repetición ${f.rep} de ${f.de}` : '';
    const seg = Math.ceil(c.restanteMs / 1000);
    el.cuenta.textContent = mmss(seg);
    el.sig.textContent = c.siguiente ? `Después: ${c.siguiente.nombre} ${mmss(c.siguiente.dur)}` : 'Después: fin';
    el.barra.style.transform = `scaleX(${c.transcurridoMs / c.totalMs})`;
    el.total.textContent = `${mmss(c.transcurridoMs / 1000)} / ${mmss(c.totalMs / 1000)} · corriendo ${mmss(c.corridoMs / 1000)}`;
    el.pausa.textContent = c.pausado ? '▶ Reanudar' : '⏸ Pausa';

    if (!silencio && !c.pausado) {
      if (ultimoIdx !== null && c.idx !== ultimoIdx) {
        pitar(f.tipo === 'trabajo' ? 'trabajo' : f.tipo === 'descanso' ? 'andar' : 'calma');
      } else if (seg <= 3 && seg >= 1 && seg !== ultimoSeg && ultimoIdx === c.idx) {
        pitar('tic');
      }
    }
    ultimoIdx = c.idx;
    ultimoSeg = seg;
  }

  function guardarEst() {
    D.localSet(clave, est);
  }
  function pausar() {
    if (est.pausadoEn) {
      est.pausaTotal += Date.now() - est.pausadoEn;
      est.pausadoEn = null;
    } else est.pausadoEn = Date.now();
    guardarEst();
    tic(true);
  }
  function saltar() {
    const c = calcularTemporizador(fases, est, Date.now());
    if (c.terminado) return;
    est.saltos = { ...est.saltos, [c.idx]: ((est.saltos || {})[c.idx] || 0) + c.restanteMs };
    guardarEst();
    ultimoIdx = null;
    tic(true);
    const n = calcularTemporizador(fases, est, Date.now());
    if (!n.terminado) pitar(n.fase.tipo === 'trabajo' ? 'trabajo' : n.fase.tipo === 'descanso' ? 'andar' : 'calma');
  }
  async function terminar(preguntar, c = null, silencio = false) {
    if (preguntar && !(await confirmar('Terminar carrera', '¿Terminar ahora? Se guardarán los minutos corridos hasta este momento.', { si: 'Terminar' }))) return;
    c = c || calcularTemporizador(fases, est, Date.now());
    est.terminado = true;
    guardarEst();
    if (!silencio && !preguntar) pitar('fin');
    cerrar(false);
    await alTerminar(c.corridoMs);
    D.localDel(clave);
  }
  function cerrar(avisar = true) {
    clearInterval(int);
    document.removeEventListener('visibilitychange', alVolver);
    if (lock) lock.release().catch(() => {});
    capa.remove();
    document.body.classList.remove('sin-scroll');
    abierto = null;
    if (avisar && alCerrar) alCerrar();
  }

  abierto = { cerrar };
  int = setInterval(() => tic(), 200);
  tic(true);
}
