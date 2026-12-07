// Pitidos con Web Audio. En iOS el audio solo se desbloquea tras un toque del usuario.
import { cfg } from './datos.js';

let ctx = null;

function contexto() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    // "ambient": se mezcla con la música del móvil en vez de pararla.
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    } catch {
      /* sin soporte */
    }
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** Llamar en un gesto del usuario (toque) para desbloquear el audio en iOS. */
export function desbloquear() {
  const c = contexto();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  g.gain.value = 0;
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(c.currentTime + 0.01);
}

function tono(frec, inicio, dur, vol = 0.35, tipo = 'sine') {
  const c = contexto();
  if (!c) return;
  const t0 = c.currentTime + inicio;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = tipo;
  o.frequency.value = frec;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

const PATRONES = {
  // fin del descanso entre series
  descanso: () => [0, 0.22].forEach((t) => tono(880, t, 0.16)),
  // aviso de los últimos 3 segundos
  tic: () => tono(1200, 0, 0.07, 0.25, 'square'),
  // empieza fase de trabajo (trote): tres tonos subiendo
  trabajo: () => [660, 880, 1100].forEach((f, i) => tono(f, i * 0.14, 0.13)),
  // empieza fase de descanso (andar): dos tonos bajando
  andar: () => [700, 470].forEach((f, i) => tono(f, i * 0.2, 0.18)),
  // calentamiento o vuelta a la calma
  calma: () => tono(520, 0, 0.45),
  // fin del entrenamiento
  fin: () => [880, 880, 1320].forEach((f, i) => tono(f, i * 0.22, i === 2 ? 0.5 : 0.15)),
};

export function pitar(patron) {
  if (!cfg().sonido) return;
  try {
    PATRONES[patron]?.();
  } catch {
    /* audio no disponible */
  }
  if (navigator.vibrate) navigator.vibrate(patron === 'tic' ? 40 : [120, 60, 120]);
}

// Desbloqueo automático en el primer toque.
['pointerdown', 'touchend', 'keydown'].forEach((ev) =>
  window.addEventListener(ev, desbloquear, { once: true, capture: true })
);
