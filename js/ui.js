// Componentes de interfaz reutilizables: avisos, diálogos y botones segmentados.
import { h } from './util.js';

// ---------- avisos flotantes ----------
export function toast(texto, tipo = 'info', ms = 3500) {
  let cont = document.getElementById('toasts');
  if (!cont) {
    cont = h('div', { id: 'toasts', 'aria-live': 'polite' });
    document.body.append(cont);
  }
  const t = h('div', { class: `toast toast-${tipo}`, role: 'status' }, texto);
  cont.append(t);
  setTimeout(() => {
    t.classList.add('saliendo');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

// ---------- diálogo genérico ----------
/**
 * Abre un diálogo modal. contenido: Node. botones: [{texto, valor, clase}].
 * Devuelve una promesa con el valor del botón pulsado (null si se cierra).
 * Si un botón tiene `validar`, se llama antes de cerrar; si devuelve false no cierra.
 */
export function dialogo({ titulo, contenido, botones = [{ texto: 'Aceptar', valor: true, clase: 'primario' }], clase = '' }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: `dialogo ${clase}` });
    const pie = h('div', { class: 'dialogo-pie' });
    for (const b of botones) {
      pie.append(
        h('button', {
          type: 'button',
          class: `btn ${b.clase || ''}`,
          onclick: () => {
            if (b.validar && b.validar() === false) return;
            cerrar(typeof b.valor === 'function' ? b.valor() : b.valor);
          },
        }, b.texto)
      );
    }
    dlg.append(
      h('div', { class: 'dialogo-cab' },
        h('h2', null, titulo),
        h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Cerrar', onclick: () => cerrar(null) }, '✕')
      ),
      h('div', { class: 'dialogo-cuerpo' }, typeof contenido === 'function' ? contenido(cerrar) : contenido),
      pie
    );
    let hecho = false;
    function cerrar(v) {
      if (hecho) return;
      hecho = true;
      dlg.close();
      dlg.remove();
      resolve(v);
    }
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      cerrar(null);
    });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) cerrar(null);
    });
    document.body.append(dlg);
    dlg.showModal();
  });
}

export async function confirmar(titulo, texto, { si = 'Sí', no = 'Cancelar', peligro = false } = {}) {
  const r = await dialogo({
    titulo,
    contenido: h('p', null, texto),
    botones: [
      { texto: no, valor: false },
      { texto: si, valor: true, clase: peligro ? 'peligro' : 'primario' },
    ],
  });
  return r === true;
}

/** Pide un motivo: opciones rápidas + texto libre. Devuelve string o null. */
export async function pedirMotivo(titulo, opciones = [], { placeholder = 'Motivo', obligatorio = true } = {}) {
  const input = h('input', { type: 'text', class: 'input', placeholder, autocomplete: 'off' });
  let elegido = '';
  const chips = h('div', { class: 'chips' },
    opciones.map((o) =>
      h('button', {
        type: 'button',
        class: 'chip',
        onclick: (e) => {
          chips.querySelectorAll('.chip').forEach((c) => c.classList.remove('activo'));
          e.currentTarget.classList.add('activo');
          elegido = o;
        },
      }, o)
    )
  );
  const err = h('p', { class: 'error-campo', hidden: true }, 'Indica un motivo.');
  const motivo = () => [elegido, input.value.trim()].filter(Boolean).join(': ');
  const r = await dialogo({
    titulo,
    contenido: h('div', { class: 'pila' }, opciones.length ? chips : null, input, err),
    botones: [
      { texto: 'Cancelar', valor: null },
      {
        texto: 'Guardar',
        clase: 'primario',
        valor: () => motivo(),
        validar: () => {
          if (obligatorio && !motivo()) {
            err.hidden = false;
            return false;
          }
          return true;
        },
      },
    ],
  });
  return r;
}

// ---------- botones segmentados ----------
/** opciones: [{valor, texto}] ; al elegir llama onCambio(valor). */
export function segmentado(opciones, valor, onCambio, { clase = '', etiqueta = '' } = {}) {
  const cont = h('div', { class: `segmentado ${clase}`, role: 'radiogroup', 'aria-label': etiqueta });
  const pintar = (v) => {
    cont.querySelectorAll('button').forEach((b) => {
      const activo = b.dataset.valor === String(v);
      b.classList.toggle('activo', activo);
      b.setAttribute('aria-checked', activo ? 'true' : 'false');
    });
  };
  for (const o of opciones) {
    cont.append(
      h('button', {
        type: 'button',
        role: 'radio',
        dataset: { valor: String(o.valor) },
        class: o.clase || '',
        onclick: () => {
          pintar(o.valor);
          onCambio(o.valor);
        },
      }, o.texto)
    );
  }
  pintar(valor);
  return cont;
}

/** Bloque plegable con <details>. */
export function plegable(titulo, contenido, { abierto = false, clase = '' } = {}) {
  return h('details', { class: `plegable ${clase}`, open: abierto || undefined }, h('summary', null, titulo), h('div', { class: 'plegable-cuerpo' }, contenido));
}

/** Aviso de salud en rojo. */
export function alertaSalud(texto) {
  return h('div', { class: 'alerta-salud', role: 'alert' }, h('strong', null, '⚠ '), texto);
}
