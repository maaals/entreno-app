// Bloque de ejercicios de fuerza: series, pesos, descanso y doble progresión.
import * as D from '../datos.js';
import { h, fmtNum, parseNum, redondear } from '../util.js';
import { ids } from '../plan.js';
import { sugerencia } from '../progresion.js';
import { recordDe, textoMarca } from '../records.js';
import { iniciarDescanso } from '../descanso.js';
import { dialogo, pedirMotivo, segmentado, toast } from '../ui.js';
import { guardarEnSesion } from './comun.js';

export function bloqueEjercicios(ctx, b) {
  return h('section', { class: 'bloque' },
    h('h3', { class: 'bloque-titulo' }, b.titulo),
    b.ejercicios.map((ej) => tarjetaEjercicio(ctx, ej))
  );
}

const ETQ_CLASE = { SUBE: 'etq-sube', AJUSTE: 'etq-ajuste', LASTRE: 'etq-lastre', NUEVO: 'etq-nuevo' };

/** Texto del objetivo: "4 × 10-12 @ 28 kg por mancuerna" */
export function textoObjetivo(ej) {
  const lado = ej.por_lado ? ' por lado' : '';
  if (ej.medida === 'segundos') return `${ej.series} × ${ej.segundos} s${lado}`;
  const reps = ej.reps_min === ej.reps_max ? `${ej.reps_max}` : `${ej.reps_min}-${ej.reps_max}`;
  const peso = ej.peso !== undefined && ej.peso !== null && (ej.medida === 'peso_reps' || ej.peso > 0) ? ` @ ${fmtNum(ej.peso)} ${ej.unidad}` : '';
  return `${ej.series} × ${reps}${lado}${peso}`;
}

/** Lo registrado la última vez en la app (semana anterior más reciente) o el campo `ultimo` del plan. */
export function semanaPasada(ej, semana) {
  const descarga = (n) => (D.plan(n) || {}).tipo === 'descarga';
  // Tras una descarga manda lo que diga el coach (`ultimo`), no los pesos rebajados de esa semana.
  if (descarga(semana - 1) && ej.ultimo) return ej.ultimo;
  let mejor = null;
  for (const r of D.todosRegistros()) {
    if (r.tipo !== 'ejercicio' || r.ejercicioId !== ej.id || r.semana >= semana || r.cambio || descarga(r.semana)) continue;
    const hechas = (r.series || []).filter((s) => s.hecho);
    if (!hechas.length) continue;
    if (!mejor || r.semana > mejor.semana) mejor = { semana: r.semana, hechas };
  }
  if (mejor) {
    if (ej.medida === 'segundos') return { segundos: mejor.hechas.map((s) => s.segundos), app: true };
    return { peso: mejor.hechas[0].peso, reps: mejor.hechas.map((s) => s.reps), app: true };
  }
  return ej.ultimo;
}

export function fmtUltimo(u, ej) {
  if (!u) return null;
  if (u.segundos) return `${u.segundos.join(', ')} s`;
  if (!u.reps) return null;
  const tienePeso = u.peso !== undefined && u.peso !== null && (ej.medida === 'peso_reps' || u.peso > 0);
  return `${tienePeso ? fmtNum(u.peso) + ' × ' : ''}${u.reps.map((r) => (r ?? '—')).join(', ')}`;
}

const usaPeso = (ej) => ej.medida === 'peso_reps' || (ej.medida === 'reps' && ej.peso !== undefined && ej.peso !== null);

/** ¿Las series de hoy baten la mejor marca anterior del ejercicio? (null si no) */
export const recordEjercicio = (ej, semana, series) => recordDe({
  id: ej.id, medida: ej.medida, semana, series, regs: D.todosRegistros(), hist: D.getHistorial(),
});

export function seriesIniciales(ej, reg) {
  const guardadas = (reg && reg.series) || [];
  const pesoPlan = reg && reg.cambio ? null : ej.peso ?? null; // el peso del plan es del ejercicio original
  const n = Math.max(ej.series, guardadas.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    const g = guardadas[i];
    out.push(g ? { ...g } : {
      peso: usaPeso(ej) ? (i > 0 && out[i - 1].peso != null ? out[i - 1].peso : pesoPlan) : null,
      reps: null,
      segundos: ej.medida === 'segundos' ? ej.segundos : null,
      hecho: false,
    });
  }
  return out;
}

function tarjetaEjercicio(ctx, ej) {
  const id = ids.ejercicio(ctx.semana, ctx.sesion.id, ej.id);
  let el = construir();
  return el;

  function rehacer() {
    const nuevo = construir();
    el.replaceWith(nuevo);
    el = nuevo;
  }

  async function guardar(cambios) {
    await guardarEnSesion(ctx, id, { tipo: 'ejercicio', ejercicioId: ej.id }, cambios);
  }

  function construir() {
    const reg = D.registro(id);
    const series = seriesIniciales(ej, reg);
    const hechas = series.filter((s) => s.hecho).length;
    const completo = hechas >= ej.series;
    const saltado = reg && reg.saltado;
    const cambio = reg && reg.cambio;
    // Sin sugerencia en semana de descarga ni con el ejercicio cambiado (el objetivo es del original).
    const sug = completo && !cambio && ctx.plan.tipo !== 'descarga' ? sugerencia(ej, series) : null;
    const pasada = cambio ? null : fmtUltimo(semanaPasada(ej, ctx.semana), ej);
    const rec = cambio ? null : recordEjercicio(ej, ctx.semana, series);

    const cab = h('header', { class: 'ej-cab' },
      h('div', { class: 'ej-titulo' },
        h('h4', null, cambio ? cambio.nombre : ej.nombre),
        ej.etiqueta ? h('span', { class: `etq ${ETQ_CLASE[ej.etiqueta] || ''}` }, ej.etiqueta) : null,
        ej.opcional ? h('span', { class: 'etq etq-opcional' }, 'OPCIONAL') : null,
        completo ? h('span', { class: 'ej-ok', 'aria-label': 'Completado' }, '✓') : null
      ),
      cambio ? h('p', { class: 'ej-cambio' }, `En lugar de ${ej.nombre} · ${cambio.motivo}`) : null,
      usaPeso(ej) ? h('div', { class: 'unidad' }, ej.unidad) : null
    );

    if (saltado) {
      return h('article', { class: 'ejercicio saltado' }, cab,
        h('p', { class: 'ej-saltado' }, `Saltado${reg.motivoSalto ? ' · ' + reg.motivoSalto : ''}`),
        h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => { await guardar({ saltado: false, motivoSalto: null }); rehacer(); } }, 'Deshacer')
      );
    }

    const info = h('div', { class: 'ej-info' },
      h('p', { class: 'ej-objetivo' }, h('span', { class: 'lbl' }, cambio ? `Objetivo de ${ej.nombre} ` : 'Objetivo '), textoObjetivo(ej)),
      pasada ? h('p', { class: 'ej-pasada' }, h('span', { class: 'lbl' }, 'Semana pasada '), pasada) : null,
      ej.nota ? h('p', { class: 'ej-nota' }, ej.nota) : null
    );

    // ----- filas de series -----
    const conPeso = usaPeso(ej);
    const filas = series.map((s, i) => filaSerie(s, i));
    function filaSerie(s, i) {
      const fila = h('div', { class: `serie ${s.hecho ? 'hecha' : ''}` });
      fila.append(h('span', { class: 'serie-n' }, i + 1));

      if (conPeso) {
        const inp = h('input', {
          class: 'input num', type: 'text', inputmode: 'decimal', value: fmtNum(s.peso), 'aria-label': `Peso serie ${i + 1} (${ej.unidad})`,
          onchange: () => cambiarPeso(i, parseNum(inp.value)),
        });
        const paso = (d) => () => {
          const v = redondear(Math.max(0, (parseNum(inp.value) ?? 0) + d));
          inp.value = fmtNum(v);
          cambiarPeso(i, v);
        };
        fila.append(h('div', { class: 'stepper' },
          h('button', { type: 'button', class: 'btn-paso', onclick: paso(-ej.incremento), 'aria-label': 'Menos peso' }, '−'),
          inp,
          h('button', { type: 'button', class: 'btn-paso', onclick: paso(ej.incremento), 'aria-label': 'Más peso' }, '+')
        ));
      }

      if (ej.medida === 'segundos') {
        const inp = h('input', {
          class: 'input num', type: 'text', inputmode: 'numeric', value: s.segundos ?? '', 'aria-label': `Segundos serie ${i + 1}`,
          onchange: () => cambiarCampo(i, 'segundos', parseNum(inp.value)),
        });
        const paso = (d) => () => {
          const v = Math.max(0, (parseNum(inp.value) ?? 0) + d);
          inp.value = v;
          cambiarCampo(i, 'segundos', v);
        };
        fila.append(h('div', { class: 'stepper' },
          h('button', { type: 'button', class: 'btn-paso', onclick: paso(-5), 'aria-label': 'Menos 5 segundos' }, '−'),
          inp,
          h('button', { type: 'button', class: 'btn-paso', onclick: paso(5), 'aria-label': 'Más 5 segundos' }, '+')
        ));
      } else {
        const rango = ej.reps_min === ej.reps_max ? `${ej.reps_max}` : `${ej.reps_min}-${ej.reps_max}`;
        const inp = h('input', {
          class: 'input num reps', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', value: s.reps ?? '', placeholder: rango,
          'aria-label': `Repeticiones serie ${i + 1}`,
          onchange: () => cambiarCampo(i, 'reps', parseNum(inp.value)),
        });
        fila.append(inp);
      }

      fila.append(h('button', {
        type: 'button', class: `btn-check ${s.hecho ? 'activo' : ''}`, 'aria-pressed': s.hecho ? 'true' : 'false',
        'aria-label': s.hecho ? `Desmarcar serie ${i + 1}` : `Marcar serie ${i + 1} como hecha`,
        onclick: () => marcar(i, fila),
      }, '✓'));
      return fila;
    }

    function leerFila(i) {
      const fila = filas[i];
      const nums = fila.querySelectorAll('input');
      let k = 0;
      if (conPeso) series[i].peso = parseNum(nums[k++].value);
      if (ej.medida === 'segundos') series[i].segundos = parseNum(nums[k].value);
      else series[i].reps = parseNum(nums[k].value);
    }

    async function cambiarPeso(i, v) {
      const anterior = series[i].peso;
      series[i].peso = v;
      // Propaga el peso a las series siguientes aún sin hacer que tenían el mismo peso.
      for (let j = i + 1; j < series.length; j++) {
        if (!series[j].hecho && series[j].peso === anterior) {
          series[j].peso = v;
          const inp = filas[j].querySelector('input');
          if (inp) inp.value = fmtNum(v);
        }
      }
      await guardar({ series });
    }
    async function cambiarCampo(i, campo, v) {
      series[i][campo] = v;
      await guardar({ series });
    }

    async function marcar(i, fila) {
      leerFila(i);
      const s = series[i];
      if (!s.hecho) {
        const falta = ej.medida === 'segundos' ? s.segundos == null : s.reps == null;
        if (falta) {
          const todos = fila.querySelectorAll('input');
          const inp = todos[todos.length - 1];
          inp.classList.add('error');
          inp.focus();
          toast(ej.medida === 'segundos' ? 'Apunta los segundos de la serie' : 'Apunta las repeticiones de la serie', 'aviso', 2000);
          return;
        }
        if (conPeso && s.peso == null) {
          toast('Apunta el peso de la serie', 'aviso', 2000);
          return;
        }
      }
      s.hecho = !s.hecho;
      await guardar({ series });
      if (s.hecho) {
        iniciarDescanso(ej.descanso_s, `Descanso · ${cambio ? cambio.nombre : ej.nombre}`);
        const ahora = cambio ? null : recordEjercicio(ej, ctx.semana, series);
        if (ahora && (!rec || ahora.valor > rec.valor)) toast(`🏆 ¡Récord! ${textoMarca(ej.medida, ahora.valor, ej.unidad)}`, 'ok', 4000);
      }
      rehacer();
    }

    const tabla = h('div', { class: 'series' },
      h('div', { class: 'serie serie-cab' },
        h('span', null, '#'),
        conPeso ? h('span', null, `Peso`) : null,
        h('span', null, ej.medida === 'segundos' ? `Segundos${ej.por_lado ? ' por lado' : ''}` : `Reps${ej.por_lado ? ' por lado' : ''}`),
        h('span', null, 'Hecho')
      ),
      filas
    );

    const sugEl = sug
      ? h('div', { class: `sugerencia sug-${sug.tipo.replace(' ', '-').toLowerCase()}` },
          h('strong', null, sug.tipo), ' · ', sug.texto,
          h('small', null, 'Sugerencia automática: el coach decide el plan.'))
      : null;

    const acciones = h('div', { class: 'ej-acciones' },
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => anadirSerie() }, '+ Serie'),
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => cambiarEjercicio() }, cambio ? 'Deshacer cambio' : 'Cambiar'),
      h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => editarNota() }, reg && reg.nota ? 'Editar nota' : 'Nota'),
      !completo ? h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => saltar() }, 'Saltar') : null
    );

    async function anadirSerie() {
      const ult = series[series.length - 1];
      series.push({ peso: ult ? ult.peso : ej.peso ?? null, reps: null, segundos: ej.medida === 'segundos' ? ej.segundos : null, hecho: false });
      await guardar({ series });
      rehacer();
    }

    async function cambiarEjercicio() {
      if (cambio) {
        await guardar({ cambio: null });
        return rehacer();
      }
      const r = await dialogoCambio(ej);
      if (r) {
        await guardar({ cambio: r });
        if (/molestia/i.test(r.motivo)) toast('Si la molestia es lumbar o baja a la pierna, para y no fuerces.', 'aviso', 6000);
        rehacer();
      }
    }

    async function editarNota() {
      const ta = h('textarea', { class: 'input', rows: 4, placeholder: 'Sensaciones, técnica, máquina…' }, (reg && reg.nota) || '');
      const r = await dialogo({ titulo: `Nota · ${cambio ? cambio.nombre : ej.nombre}`, contenido: ta, botones: [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', clase: 'primario', valor: () => ta.value.trim() }] });
      if (r !== null) {
        await guardar({ nota: r });
        rehacer();
      }
    }

    async function saltar() {
      let motivo = 'opcional';
      if (!ej.opcional) {
        motivo = await pedirMotivo(`Saltar ${ej.nombre}`, ['Falta de tiempo', 'Máquina ocupada', 'Molestia'], { obligatorio: true });
        if (!motivo) return;
      }
      await guardar({ saltado: true, motivoSalto: motivo });
      rehacer();
    }

    const recEl = rec
      ? h('p', { class: 'ej-record' }, h('strong', null, '🏆 Récord'), ` · ${textoMarca(ej.medida, rec.valor, ej.unidad)} (antes ${textoMarca(ej.medida, rec.antes, ej.unidad).replace('1RM est. ', '')}, semana ${rec.semanaAntes})`)
      : null;

    return h('article', { class: `ejercicio ${completo ? 'completo' : ''}`, 'data-ej': ej.id },
      cab, info, tabla, recEl, sugEl,
      reg && reg.nota ? h('p', { class: 'ej-minota' }, h('span', { class: 'lbl' }, 'Mi nota '), reg.nota) : null,
      acciones
    );
  }
}

async function dialogoCambio(ej) {
  let nombre = '';
  let motivo = 'Máquina ocupada';
  const libre = h('input', { class: 'input', type: 'text', placeholder: 'Otro ejercicio (escribe el nombre)', oninput: () => {
    nombre = libre.value.trim();
    cont.querySelectorAll('.chip').forEach((c) => c.classList.remove('activo'));
  } });
  const chips = h('div', { class: 'chips' }, (ej.sustitutos || []).map((s) =>
    h('button', { type: 'button', class: 'chip', onclick: (e) => {
      cont.querySelectorAll('.chip').forEach((c) => c.classList.remove('activo'));
      e.currentTarget.classList.add('activo');
      nombre = s;
      libre.value = '';
    } }, s)));
  const detalle = h('input', { class: 'input', type: 'text', placeholder: 'Detalle (opcional)' });
  const err = h('p', { class: 'error-campo', hidden: true }, 'Elige o escribe el ejercicio nuevo.');
  const cont = h('div', { class: 'pila' },
    ej.sustitutos && ej.sustitutos.length ? h('p', { class: 'lbl' }, 'Sustitutos del coach') : null,
    ej.sustitutos && ej.sustitutos.length ? chips : null,
    libre,
    h('p', { class: 'lbl' }, 'Motivo'),
    segmentado([{ valor: 'Máquina ocupada', texto: 'Máquina ocupada' }, { valor: 'Molestia', texto: 'Molestia' }, { valor: 'Otro', texto: 'Otro' }], motivo, (v) => (motivo = v)),
    detalle,
    err
  );
  return dialogo({
    titulo: `Cambiar ${ej.nombre}`,
    contenido: cont,
    botones: [
      { texto: 'Cancelar', valor: null },
      {
        texto: 'Cambiar', clase: 'primario',
        validar: () => { if (!nombre) { err.hidden = false; return false; } return true; },
        valor: () => {
          const m = motivo === 'Otro' ? detalle.value.trim() || 'otro' : motivo.toLowerCase() + (detalle.value.trim() ? `, ${detalle.value.trim()}` : '');
          return { nombre, motivo: m };
        },
      },
    ],
  });
}
