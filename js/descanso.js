// Temporizador de descanso entre series: barra flotante encima de la barra de pestañas.
// Se calcula con marcas de tiempo, así que sobrevive a que el iPhone suspenda la app.
import { h, mmss } from './util.js';
import { pitar } from './sonido.js';
import { localGet, localSet, localDel } from './datos.js';

let estado = null; // {fin, total, etiqueta}
let barra = null;
let intervalo = null;
let avisado = false;

function asegurarBarra() {
  if (barra) return barra;
  barra = h('div', { id: 'barra-descanso', class: 'barra-descanso', hidden: true, role: 'timer', 'aria-live': 'off' },
    h('div', { class: 'bd-progreso' }),
    h('div', { class: 'bd-fila' },
      h('div', { class: 'bd-info' },
        h('span', { class: 'bd-etiqueta' }, 'Descanso'),
        h('span', { class: 'bd-tiempo' }, '0:00')
      ),
      h('button', { type: 'button', class: 'btn-bd', onclick: () => ajustar(-15), 'aria-label': 'Quitar 15 segundos' }, '−15'),
      h('button', { type: 'button', class: 'btn-bd', onclick: () => ajustar(15), 'aria-label': 'Añadir 15 segundos' }, '+15'),
      h('button', { type: 'button', class: 'btn-bd', onclick: () => parar(), 'aria-label': 'Terminar descanso' }, '✕')
    )
  );
  document.body.append(barra);
  return barra;
}

export async function iniciarDescanso(segundos, etiqueta = 'Descanso') {
  if (!segundos || segundos <= 0) return;
  estado = { fin: Date.now() + segundos * 1000, total: segundos, etiqueta };
  avisado = false;
  await localSet('descanso', estado);
  mostrar();
}

/** Descanso en marcha ({fin, total, etiqueta}) o null. */
export const descansoActual = () => estado;
export const ajustarDescanso = (s) => ajustar(s);

function ajustar(s) {
  if (!estado) return;
  estado.fin += s * 1000;
  estado.total = Math.max(1, estado.total + s);
  localSet('descanso', estado);
  tic();
}

export function parar() {
  estado = null;
  localDel('descanso');
  clearInterval(intervalo);
  intervalo = null;
  if (barra) barra.hidden = true;
  document.body.classList.remove('con-descanso');
}

function mostrar() {
  asegurarBarra().hidden = false;
  document.body.classList.add('con-descanso');
  clearInterval(intervalo);
  intervalo = setInterval(tic, 250);
  tic();
}

function tic() {
  if (!estado || !barra) return;
  const resta = Math.ceil((estado.fin - Date.now()) / 1000);
  barra.querySelector('.bd-etiqueta').textContent = resta > 0 ? estado.etiqueta : '¡A por la siguiente serie!';
  barra.querySelector('.bd-tiempo').textContent = resta > 0 ? mmss(resta) : '0:00';
  const frac = Math.min(1, Math.max(0, 1 - resta / estado.total));
  barra.querySelector('.bd-progreso').style.transform = `scaleX(${frac})`;
  barra.classList.toggle('terminado', resta <= 0);
  if (resta <= 0 && !avisado) {
    avisado = true;
    // Solo pitamos si acaba de terminar (no al volver de segundo plano mucho después).
    if (Date.now() - estado.fin < 2000 && document.visibilityState === 'visible') pitar('descanso');
    setTimeout(() => {
      if (estado && Date.now() >= estado.fin) parar();
    }, 4000);
  }
}

/** Recupera un descanso en marcha tras recargar la app. */
export function restaurarDescanso() {
  const e = localGet('descanso');
  if (e && e.fin > Date.now() - 3000) {
    estado = e;
    avisado = false;
    mostrar();
  } else if (e) localDel('descanso');
}
