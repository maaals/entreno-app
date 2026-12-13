// Pantalla Semana: los 7 días, media de peso y «Cerrar semana» con el resumen para el coach.
import * as D from '../datos.js';
import * as S from '../sync.js';
import { h, hoyISO, sumarDias, fmtFechaCorta, fmtRango, fmtNum, parseNum, escuchar } from '../util.js';
import { ids, sesionPorId, DIAS } from '../plan.js';
import { generarResumen } from '../resumen.js';
import { segmentado, toast, plegable, confirmar } from '../ui.js';
import { nombreTipo, lineaActividad } from '../strava.js';
import { sesionDeFecha, estadoDia, pesosSemana, irAFecha } from './hoy.js';
import { navegar } from '../app.js';

let semanaSel = null;
let elegidaAMano = false; // si no, sigue a la semana de hoy (p. ej. cuando llega un plan que faltaba)
let quitar = [];

export function vistaSemana(cont) {
  quitar.forEach((f) => f());
  quitar = [];
  const planes = D.listaPlanes();
  const actual = D.getPlanActual();
  if (!actual) {
    cont.replaceChildren(h('div', { class: 'vacio' }, h('h2', null, 'Aún no hay ningún plan'), h('button', { type: 'button', class: 'btn primario', onclick: () => navegar('ajustes') }, 'Ir a Ajustes')));
    return;
  }
  const deHoy = D.planDeFecha(hoyISO());
  if (!elegidaAMano || semanaSel == null || !D.plan(semanaSel)) semanaSel = (deHoy || actual).semana;
  const plan = D.plan(semanaSel);
  const idx = planes.findIndex((p) => p.semana === plan.semana);
  const ant = planes[idx - 1];
  const sig = planes[idx + 1];

  const cambiar = (n) => {
    semanaSel = n;
    elegidaAMano = true;
    vistaSemana(cont);
  };

  cont.replaceChildren(h('div', { class: 'semana-vista' },
    h('header', { class: 'semana-cab' },
      h('button', { type: 'button', class: 'btn-icono', disabled: !ant, 'aria-label': 'Semana anterior', onclick: () => ant && cambiar(ant.semana) }, '‹'),
      h('div', null,
        h('h1', null, `Semana ${plan.semana}`),
        h('p', { class: 'lbl' }, `${fmtRango(plan.inicio, plan.fin)} · ${plan.bloque}${plan.tipo !== 'normal' ? ' · ' + plan.tipo : ''}`)
      ),
      h('button', { type: 'button', class: 'btn-icono', disabled: !sig, 'aria-label': 'Semana siguiente', onclick: () => sig && cambiar(sig.semana) }, '›')
    ),
    h('div', { class: 'semana-rejilla' },
      h('div', null, listaDias(plan), mediaPeso(plan)),
      h('div', null, cierre(plan))
    )
  ));
}

const ETIQUETA = { hecha: 'Hecho', parcial: 'Parcial', en_curso: 'Empezado', no_hecha: 'No hecho', pendiente: 'Pendiente', descanso: 'Descanso' };

function listaDias(plan) {
  const hoy = hoyISO();
  return h('section', { class: 'tarjeta dias-semana' },
    DIAS.map((k, i) => {
      const f = sumarDias(plan.inicio, i);
      const planeada = plan.calendario[k];
      const sid = sesionDeFecha(plan, f);
      const ses = sid ? sesionPorId(plan, sid) : null;
      const est = estadoDia(plan, f);
      const dia = D.registro(ids.dia(f));
      // Sesiones hechas ese día aunque no tocaran (cambios de orden)
      const hechasEseDia = plan.sesiones.filter((s) => {
        const r = D.registro(ids.sesion(plan.semana, s.id));
        return r && r.fecha === f && r.estado && r.estado !== 'no_hecha' && s.id !== sid;
      });
      const peso = D.registro(ids.peso(f));
      const hab = (D.registro(ids.habitos(f)) || {}).marcados || {};
      const nHab = Object.values(hab).filter(Boolean).length;
      const r = sid ? D.registro(ids.sesion(plan.semana, sid)) : null;
      const motivo = (dia && dia.noEntreno && dia.motivo) || (r && r.estado === 'no_hecha' && r.motivo) || null;
      const reloj = D.stravaDeFecha(f);

      return h('button', {
        type: 'button', class: `dia-fila ${f === hoy ? 'hoy' : ''}`,
        onclick: () => { irAFecha(f); navegar('hoy'); },
      },
        h('div', { class: 'dia-fecha' }, h('strong', null, fmtFechaCorta(f).split(' ')[0]), h('span', null, fmtFechaCorta(f).split(' ')[1])),
        h('div', { class: 'dia-info' },
          h('p', { class: 'dia-sesion' }, ses ? `${ses.id} · ${ses.nombre}` : dia && dia.noEntreno ? 'Sin entrenar' : 'Descanso',
            sid !== (planeada || null) && !(dia && dia.noEntreno)
              ? h('small', null, dia && dia.sesionId != null ? (planeada ? ` (tocaba ${planeada})` : ' (elegida)') : ' (movida)')
              : null),
          hechasEseDia.length ? h('p', { class: 'dia-extra' }, `También: ${hechasEseDia.map((s) => s.id).join(', ')}`) : null,
          motivo ? h('p', { class: 'dia-extra' }, `Motivo: ${motivo}`) : null,
          reloj.length ? h('p', { class: 'dia-extra' }, h('span', { class: 'etq etq-reloj' }, 'Reloj'), ` ${reloj.map((a) => `${nombreTipo(a.tipo)} ${lineaActividad(a)}`).join(' · ')}`) : null,
          h('p', { class: 'dia-extra' }, [peso && peso.kg != null ? `${fmtNum(peso.kg)} kg` : null, nHab ? `${nHab} hábitos` : null].filter(Boolean).join(' · '))
        ),
        h('span', { class: `chip-estado est-${est}` }, ETIQUETA[est] || '')
      );
    })
  );
}

function mediaPeso(plan) {
  const p = pesosSemana(plan.semana);
  const media = p.length ? p.reduce((a, r) => a + r.kg, 0) / p.length : null;
  return h('section', { class: 'tarjeta media-semana' },
    h('p', { class: 'lbl' }, 'Peso medio de la semana'),
    h('p', { class: 'cifra' }, media == null ? '—' : `${media.toFixed(1).replace(".", ",")} kg`),
    h('p', { class: 'lbl' }, `${p.length} ${p.length === 1 ? 'registro' : 'registros'}${p.length ? ': ' + p.map((r) => `${fmtFechaCorta(r.fecha).split(' ')[0]} ${r.kg.toFixed(1).replace('.', ',')}`).join(' · ') : ''}`)
  );
}

// ---------------- Cerrar semana ----------------

function cierre(plan) {
  const id = ids.cierre(plan.semana);
  const base = { tipo: 'cierre', semana: plan.semana };
  const c = D.registro(id) || {};
  const guardar = (cambios) => D.actualizar(id, base, cambios);

  const escala = (campo, etiqueta, ayuda) => h('div', { class: 'campo' },
    h('span', { class: 'lbl' }, etiqueta, h('small', { class: 'lbl-ayuda' }, ` · ${ayuda}`)),
    h('div', { class: 'escala escala-10' }, Array.from({ length: 10 }, (_, i) => i + 1).map((n) =>
      h('button', {
        type: 'button', class: `escala-n neutra ${c[campo] === n ? 'activo' : ''}`, 'aria-pressed': c[campo] === n ? 'true' : 'false',
        onclick: (e) => {
          e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => { b.classList.remove('activo'); b.setAttribute('aria-pressed', 'false'); });
          e.currentTarget.classList.add('activo');
          e.currentTarget.setAttribute('aria-pressed', 'true');
          guardar({ [campo]: n });
        },
      }, n)))
  );
  const num = (campo, etiqueta, sufijo) => {
    const inp = h('input', { class: 'input num', type: 'text', inputmode: 'numeric', value: c[campo] ?? '', onchange: () => guardar({ [campo]: parseNum(inp.value) }) });
    return h('label', { class: 'campo' }, h('span', { class: 'lbl' }, etiqueta), h('div', { class: 'con-sufijo' }, inp, sufijo ? h('span', null, sufijo) : null));
  };
  const texto = (campo, etiqueta, ph) => {
    const ta = h('textarea', { class: 'input', rows: 3, placeholder: ph, onchange: () => guardar({ [campo]: ta.value.trim() }) }, c[campo] || '');
    return h('label', { class: 'campo' }, h('span', { class: 'lbl' }, etiqueta), ta);
  };

  const salida = h('div', { class: 'resumen-salida' });
  const pintarResumen = (texto) => {
    const pre = h('textarea', { class: 'input mono resumen-texto', readonly: true, rows: 18, 'aria-label': 'Resumen de la semana' }, texto);
    salida.replaceChildren(
      h('h3', null, 'Resumen para el coach'),
      pre,
      h('div', { class: 'fila-botones' },
        h('button', { type: 'button', class: 'btn primario', onclick: () => copiar(texto, pre) }, 'Copiar'),
        navigator.share ? h('button', { type: 'button', class: 'btn btn-sec', onclick: () => navigator.share({ title: `Cierre semana ${plan.semana}`, text: texto }).catch(() => {}) }, 'Compartir') : null,
        h('button', { type: 'button', class: 'btn btn-sec', onclick: () => generar() }, 'Regenerar'),
        h('button', { type: 'button', class: 'btn btn-sec texto-peligro', onclick: borrarResumen }, 'Borrar resumen')
      ),
      h('p', { class: 'ayuda' }, 'Si corriges algún registro, pulsa «Regenerar». Si lo generaste sin querer, «Borrar resumen» (tus respuestas del check-in se quedan).')
    );
  };

  async function generar() {
    // Antes de generar, intento traer lo último del otro dispositivo.
    if (D.hayToken()) await S.sincronizar();
    const texto = generarResumen(plan, D.registrosSemana(plan.semana), D.stravaSemana(plan.semana), D.saludTodas());
    pintarResumen(texto);
    await guardar({ generado: new Date().toISOString() });
    if (D.hayToken()) {
      try {
        await S.subirArchivo(`resumenes/semana-${plan.semana}.txt`, texto, `Resumen semana ${plan.semana}`);
        toast(`Resumen guardado en resumenes/semana-${plan.semana}.txt`, 'ok');
      } catch (e) {
        toast(`Resumen generado, pero no se pudo guardar en GitHub: ${e.message}`, 'aviso', 6000);
      }
    }
    salida.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function borrarResumen() {
    const ok = await confirmar(`¿Borrar el resumen de la semana ${plan.semana}?`,
      `Se quita de la app${D.hayToken() ? ` y de GitHub (resumenes/semana-${plan.semana}.txt)` : ''}. Tus respuestas del check-in y tus registros no se tocan; puedes volver a generarlo cuando quieras.`,
      { si: 'Borrar', peligro: true });
    if (!ok) return;
    await guardar({ generado: null });
    if (D.hayToken()) {
      try {
        await S.borrarArchivo(`resumenes/semana-${plan.semana}.txt`, `Borrar resumen semana ${plan.semana}`);
        toast('Resumen borrado', 'ok');
      } catch (e) {
        toast(`Borrado en la app, pero no en GitHub: ${e.message}`, 'aviso', 6000);
      }
    } else toast('Resumen borrado', 'ok');
    const cont = salida.closest('main');
    if (cont) vistaSemana(cont);
  }

  if (c.generado) pintarResumen(generarResumen(plan, D.registrosSemana(plan.semana), D.stravaSemana(plan.semana), D.saludTodas()));
  quitar.push(escuchar('strava', () => {
    if (c.generado && salida.isConnected) pintarResumen(generarResumen(plan, D.registrosSemana(plan.semana), D.stravaSemana(plan.semana), D.saludTodas()));
  }));
  quitar.push(escuchar('salud', () => {
    if (c.generado && salida.isConnected) pintarResumen(generarResumen(plan, D.registrosSemana(plan.semana), D.stravaSemana(plan.semana), D.saludTodas()));
  }));
  quitar.push(escuchar('registros-remotos', () => {
    if (c.generado && salida.isConnected) pintarResumen(generarResumen(plan, D.registrosSemana(plan.semana), D.stravaSemana(plan.semana), D.saludTodas()));
  }));

  const form = h('div', null,
    escala('energia', 'Energía (1-10)', '1 = fatal · 10 = genial'),
    escala('sueno', 'Sueño (1-10)', '1 = fatal · 10 = genial'),
    escala('hambre', 'Hambre (1-10)', '1 = nada de hambre · 10 = muchísima hambre'),
    h('div', { class: 'rejilla-2' }, num('dieta_pct', 'Adherencia a la dieta', '%'), num('comidas_libres', 'Comidas libres', '')),
    h('div', { class: 'aviso-info' }, '📸 Hazte las fotos (frente, perfil y espalda) con la misma luz y a la misma hora.'),
    h('div', { class: 'campo' }, h('span', { class: 'lbl' }, 'Fotos hechas'),
      segmentado([{ valor: true, texto: 'Sí' }, { valor: false, texto: 'No' }], c.fotos, (v) => guardar({ fotos: v }))),
    texto('como_fue', 'Cómo fue la semana', 'Sensaciones, cansancio, lo que haya pasado…'),
    texto('dudas', 'Dudas para el coach', 'Preguntas, molestias, cambios que quieras…'),
    h('button', { type: 'button', class: 'btn primario grande', onclick: generar }, c.generado ? 'Regenerar resumen' : 'Generar resumen')
  );

  return h('section', { class: 'tarjeta cierre' },
    h('h2', null, 'Cerrar semana'),
    plegable('Check-in de la semana', form, { abierto: !c.generado }),
    salida
  );
}

async function copiar(texto, area) {
  try {
    await navigator.clipboard.writeText(texto);
    toast('Copiado. Pégalo en la conversación del coach.', 'ok');
  } catch {
    area.focus();
    area.select();
    area.setSelectionRange(0, texto.length);
    const ok = document.execCommand && document.execCommand('copy');
    toast(ok ? 'Copiado' : 'Selecciona el texto y cópialo a mano', ok ? 'ok' : 'aviso');
  }
}
