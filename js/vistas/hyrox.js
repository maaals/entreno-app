// Bloques de Hyrox: texto, estaciones con cronómetro y circuitos por rondas.
import * as D from '../datos.js';
import { h, mmss, parseMmss } from '../util.js';
import { ids } from '../plan.js';
import { iniciarDescanso } from '../descanso.js';
import { dialogo } from '../ui.js';
import { guardarEnSesion } from './comun.js';

export function bloqueTexto(b) {
  return h('section', { class: 'bloque bloque-texto' }, h('h3', { class: 'bloque-titulo' }, b.titulo), h('p', null, b.texto));
}

/**
 * Cronómetro con marcas de tiempo (sobrevive a la suspensión).
 * clave: identificador local; alParar(segundos) se llama al detenerlo.
 */
function cronometro(clave, textoIniciar, alParar, textoParar = 'Parar y guardar') {
  const k = `crono:${clave}`;
  const pantalla = h('span', { class: 'crono-tiempo' });
  const btn = h('button', { type: 'button', class: 'btn primario crono-btn' });
  const cont = h('div', { class: 'crono' }, btn, pantalla);
  let int = null;

  const pintar = () => {
    const inicio = D.localGet(k);
    cont.classList.toggle('activo', Boolean(inicio));
    btn.textContent = inicio ? `■ ${textoParar}` : `▶ ${textoIniciar}`;
    pantalla.textContent = inicio ? mmss((Date.now() - inicio) / 1000) : '';
    if (inicio && !int) int = setInterval(() => {
      if (!cont.isConnected) return clearInterval(int);
      pantalla.textContent = mmss((Date.now() - D.localGet(k)) / 1000);
    }, 250);
    if (!inicio && int) {
      clearInterval(int);
      int = null;
    }
  };
  btn.addEventListener('click', async () => {
    const inicio = D.localGet(k);
    if (inicio) {
      const s = Math.round((Date.now() - inicio) / 1000);
      await D.localDel(k);
      pintar();
      await alParar(s);
    } else {
      await D.localSet(k, Date.now());
      pintar();
    }
  });
  pintar();
  return cont;
}

/** Lista editable de tiempos [s, s, ...] */
function listaTiempos(tiempos, alCambiar, etiqueta = (i) => `${i + 1}ª`) {
  return h('ol', { class: 'tiempos' }, tiempos.map((t, i) =>
    h('li', null,
      h('span', { class: 'lbl' }, etiqueta(i)),
      h('button', { type: 'button', class: 'tiempo', 'aria-label': `Editar tiempo ${etiqueta(i)}: ${mmss(t)}`, onclick: async () => {
        const r = await editarTiempo(t);
        if (r === undefined) return;
        const nuevos = [...tiempos];
        if (r === null) nuevos.splice(i, 1);
        else nuevos[i] = r;
        alCambiar(nuevos);
      } }, mmss(t))
    )
  ));
}

/** Diálogo para editar un tiempo. Devuelve segundos, null (borrar) o undefined (cancelar). */
async function editarTiempo(actual) {
  const inp = h('input', { class: 'input num', type: 'text', inputmode: 'numeric', value: actual != null ? mmss(actual) : '', placeholder: 'mm:ss' });
  const err = h('p', { class: 'error-campo', hidden: true }, 'Escribe el tiempo como mm:ss, por ejemplo 1:05.');
  const r = await dialogo({
    titulo: actual != null ? 'Editar tiempo' : 'Añadir tiempo',
    contenido: h('div', { class: 'pila' }, inp, err),
    botones: [
      ...(actual != null ? [{ texto: 'Borrar', clase: 'peligro', valor: 'borrar' }] : []),
      { texto: 'Cancelar', valor: 'cancelar' },
      { texto: 'Guardar', clase: 'primario', valor: () => parseMmss(inp.value), validar: () => { const ok = parseMmss(inp.value) != null; err.hidden = ok; return ok; } },
    ],
  });
  if (r === 'cancelar' || r === null) return undefined;
  if (r === 'borrar') return null;
  return r;
}

export function bloqueEstaciones(ctx, b) {
  return h('section', { class: 'bloque' },
    h('h3', { class: 'bloque-titulo' }, b.titulo),
    b.estaciones.map((e) => tarjetaEstacion(ctx, e))
  );
}

function tarjetaEstacion(ctx, est) {
  const id = ids.estacion(ctx.semana, ctx.sesion.id, est.id);
  let el = construir();
  return el;

  function rehacer() {
    const n = construir();
    el.replaceWith(n);
    el = n;
  }
  async function guardarTiempos(tiempos) {
    await guardarEnSesion(ctx, id, { tipo: 'estacion', estacionId: est.id, nombre: est.nombre }, { tiempos });
    rehacer();
  }

  function construir() {
    const reg = D.registro(id);
    const tiempos = (reg && reg.tiempos) || [];
    return h('article', { class: `estacion ${tiempos.length ? 'con-tiempos' : ''}` },
      h('header', { class: 'ej-cab' },
        h('div', { class: 'ej-titulo' }, h('h4', null, est.nombre), tiempos.length ? h('span', { class: 'ej-ok' }, '✓') : null),
        h('div', { class: 'unidad' }, est.prescripcion)
      ),
      h('p', { class: 'ej-nota' }, est.claves),
      est.sustituto ? h('p', { class: 'est-sustituto' }, h('span', { class: 'lbl' }, 'Sustituto '), est.sustituto) : null,
      est.registro === 'tiempo'
        ? h('div', { class: 'est-registro' },
            listaTiempos(tiempos, guardarTiempos),
            h('div', { class: 'fila-botones' },
              cronometro(`${id}`, tiempos.length ? 'Otra vez' : 'Cronometrar', (s) => guardarTiempos([...tiempos, s])),
              h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => {
                const r = await editarTiempo(null);
                if (r != null) guardarTiempos([...tiempos, r]);
              } }, '+ A mano')
            ))
        : null
    );
  }
}

export function bloqueCircuito(ctx, b) {
  const id = ids.circuito(ctx.semana, ctx.sesion.id, b.id);
  let el = construir();
  return el;

  function rehacer() {
    const n = construir();
    el.replaceWith(n);
    el = n;
  }
  async function guardar(cambios) {
    await guardarEnSesion(ctx, id, { tipo: 'circuito', circuitoId: b.id, titulo: b.titulo }, cambios);
    rehacer();
  }

  function construir() {
    const reg = D.registro(id) || {};
    const porRonda = b.registro === 'tiempo_por_ronda';
    const rondas = reg.rondas || [];
    const total = porRonda ? rondas.reduce((a, s) => a + s, 0) : reg.total;
    const hechas = porRonda ? rondas.length : reg.total != null ? b.rondas : 0;
    const completo = hechas >= b.rondas;

    let registro;
    if (porRonda) {
      registro = h('div', { class: 'est-registro' },
        listaTiempos(rondas, (r) => guardar({ rondas: r }), (i) => `Ronda ${i + 1}`),
        rondas.length ? h('p', { class: 'circ-total' }, `Total: ${mmss(total)}`) : null,
        h('div', { class: 'fila-botones' },
          !completo
            ? cronometro(id, `Empezar ronda ${rondas.length + 1}`, async (s) => {
                const nuevas = [...rondas, s];
                await guardar({ rondas: nuevas });
                if (nuevas.length < b.rondas && b.descanso_entre_rondas_s) iniciarDescanso(b.descanso_entre_rondas_s, `Descanso antes de la ronda ${nuevas.length + 1}`);
              }, `Terminar ronda ${rondas.length + 1}`)
            : null,
          h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => {
            const r = await editarTiempo(null);
            if (r != null) guardar({ rondas: [...rondas, r] });
          } }, '+ A mano')
        )
      );
    } else {
      registro = h('div', { class: 'est-registro' },
        reg.total != null
          ? h('p', { class: 'circ-total' }, 'Tiempo total: ',
              h('button', { type: 'button', class: 'tiempo', onclick: async () => {
                const r = await editarTiempo(reg.total);
                if (r !== undefined) guardar({ total: r });
              } }, mmss(reg.total)))
          : h('div', { class: 'fila-botones' },
              cronometro(id, 'Empezar circuito', (s) => guardar({ total: s }), 'Terminar circuito'),
              h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => {
                const r = await editarTiempo(null);
                if (r != null) guardar({ total: r });
              } }, '+ A mano'))
      );
    }

    return h('section', { class: 'bloque circuito' },
      h('h3', { class: 'bloque-titulo' }, b.titulo, completo ? h('span', { class: 'ej-ok' }, ' ✓') : null),
      h('p', { class: 'unidad' }, `${b.rondas} ${b.rondas === 1 ? 'ronda' : 'rondas'}${b.descanso_entre_rondas_s ? ` · descanso ${mmss(b.descanso_entre_rondas_s)} entre rondas` : ''}`),
      h('ul', { class: 'circ-items' }, b.items.map((it) => h('li', null, h('strong', null, it.nombre), ` · ${it.cantidad}`))),
      b.nota ? h('p', { class: 'ej-nota' }, b.nota) : null,
      registro
    );
  }
}

