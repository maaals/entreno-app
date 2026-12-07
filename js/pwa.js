// Registro del service worker y aviso «Nueva versión disponible».
import { h } from './util.js';

let aviso = null;

function mostrarAviso(reg) {
  if (aviso || !reg.waiting) return;
  aviso = h('div', { class: 'aviso-version', role: 'status' },
    h('span', null, 'Nueva versión disponible'),
    h('button', {
      type: 'button', class: 'btn primario',
      onclick: () => {
        // Tus datos no se tocan: solo se recarga el código de la app.
        aviso.querySelector('button').disabled = true;
        let hecho = false;
        const recargar = () => {
          if (hecho) return;
          hecho = true;
          location.reload();
        };
        const w = reg.waiting;
        if (!w) return recargar(); // ya se activó: basta con recargar
        w.addEventListener('statechange', () => { if (w.state === 'activated') recargar(); });
        w.postMessage('activar');
        setTimeout(recargar, 4000); // por si el navegador no avisa
      },
    }, 'Actualizar'),
    h('button', { type: 'button', class: 'btn-icono', 'aria-label': 'Más tarde', onclick: () => { aviso.remove(); } }, '✕')
  );
  document.body.append(aviso);
}

export function iniciarPWA() {
  if (!('serviceWorker' in navigator)) return;
  if (new URLSearchParams(location.search).has('nosw')) return; // para desarrollo
  let recargando = false;
  const hayControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Solo recargo si ya había una versión antes (no en la primera instalación)
    if (recargando || !hayControlador) return;
    recargando = true;
    location.reload();
  });

  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) mostrarAviso(reg);
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      if (!nuevo) return;
      nuevo.addEventListener('statechange', () => {
        if (nuevo.state === 'installed' && navigator.serviceWorker.controller) mostrarAviso(reg);
      });
    });
    // Busca versiones nuevas al volver a la app y cada hora si sigue abierta.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch((e) => console.warn('Service worker:', e));
}
