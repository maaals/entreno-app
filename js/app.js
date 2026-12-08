// Arranque de la app: navegación por pestañas, indicador de sincronización y avisos.
import * as D from './datos.js';
import * as S from './sync.js';
import { pedirPersistencia } from './db.js';
import { h, escuchar, debounce } from './util.js';
import { toast } from './ui.js';
import { restaurarDescanso } from './descanso.js';
import { iniciarPWA } from './pwa.js';
import { vistaHoy, refrescarHoy } from './vistas/hoy.js';
import { vistaAjustes } from './vistas/ajustes.js';
import { vistaSemana } from './vistas/semana.js';
import { vistaDieta } from './vistas/dieta.js';
import { vistaProgreso } from './vistas/progreso.js';
import { vistaReloj } from './vistas/reloj.js';

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const VISTAS = {
  hoy: { titulo: 'Hoy', icono: svg('<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>'), render: vistaHoy },
  semana: { titulo: 'Semana', icono: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'), render: vistaSemana },
  progreso: { titulo: 'Progreso', icono: svg('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'), render: vistaProgreso },
  reloj: { titulo: 'Reloj', icono: svg('<rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 6l.8-3h4.4l.8 3M9 18l.8 3h4.4l.8-3M12 9.5V12l1.5 1.5"/>'), render: vistaReloj },
  dieta: { titulo: 'Dieta', icono: svg('<path d="M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M17 21V3c-2.5 1.5-3.5 5-3.5 8h3.5"/>'), render: vistaDieta },
  ajustes: { titulo: 'Ajustes', icono: svg('<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'), render: vistaAjustes },
};

let vistaActual = null;
const main = () => document.getElementById('vista');

export function navegar(nombre) {
  if (location.hash !== `#${nombre}`) location.hash = nombre;
  else mostrar(nombre);
}

function mostrar(nombre) {
  if (!VISTAS[nombre]) nombre = 'hoy';
  const cambia = vistaActual !== nombre;
  vistaActual = nombre;
  document.querySelectorAll('.tab').forEach((t) => {
    const activo = t.dataset.vista === nombre;
    t.classList.toggle('activo', activo);
    if (activo) t.setAttribute('aria-current', 'page');
    else t.removeAttribute('aria-current');
  });
  document.title = `${VISTAS[nombre].titulo} · Entreno`;
  VISTAS[nombre].render(main());
  if (cambia) window.scrollTo(0, 0);
}

/** Vuelve a pintar la vista actual (si no estoy escribiendo en un campo). */
function refrescar() {
  const activo = document.activeElement;
  if (activo && main().contains(activo) && /INPUT|TEXTAREA|SELECT/.test(activo.tagName)) {
    activo.addEventListener('blur', () => setTimeout(refrescar, 50), { once: true });
    return;
  }
  if (document.querySelector('dialog[open]')) return;
  if (vistaActual === 'hoy') refrescarHoy();
  else if (vistaActual) VISTAS[vistaActual].render(main());
}

export function aplicarTema(tema) {
  const raiz = document.documentElement;
  if (tema === 'claro') raiz.dataset.theme = 'light';
  else if (tema === 'oscuro') raiz.dataset.theme = 'dark';
  else delete raiz.dataset.theme;
}

function indicadorSync() {
  const el = document.getElementById('estado-sync');
  const textos = {
    local: ['Solo local', 'Sin token: los datos solo están en este dispositivo'],
    ok: ['Sincronizado', 'Todo subido a GitHub'],
    pendiente: ['Pendiente', 'Hay cambios por subir'],
    sincronizando: ['Sincronizando', 'Sincronizando con GitHub…'],
    offline: ['Sin conexión', 'Se subirá al recuperar la conexión'],
    token: ['Error de token', 'Revisa el token en Ajustes'],
    error: ['Error', 'Error al sincronizar'],
  };
  const pintar = (e) => {
    const [corto, largo] = textos[e.estado] || ['', ''];
    el.dataset.estado = e.estado;
    el.querySelector('.estado-texto').textContent = corto;
    el.title = e.mensaje ? `${largo}: ${e.mensaje}` : largo;
    el.setAttribute('aria-label', `Sincronización: ${el.title}`);
  };
  escuchar('sync-estado', pintar);
  el.addEventListener('click', () => {
    const e = S.getEstado();
    if (e.estado === 'local' || e.estado === 'token') navegar('ajustes');
    else S.sincronizar({ completo: true });
  });
  pintar(S.getEstado());
}

async function arrancar() {
  try {
    await D.iniciar();
  } catch (e) {
    main().replaceChildren(h('div', { class: 'vacio' }, h('h2', null, 'No se puede abrir el almacenamiento'),
      h('p', null, 'El navegador no permite guardar datos (¿modo privado?). La app necesita IndexedDB para funcionar.'), h('pre', null, String(e))));
    return;
  }
  aplicarTema(D.cfg().tema);
  pedirPersistencia();
  indicadorSync();
  S.iniciarSync();
  restaurarDescanso();

  escuchar('aviso', ({ texto, tipo }) => toast(texto, tipo, 5000));
  escuchar('planes', () => refrescar());
  escuchar('dieta', () => refrescar());
  escuchar('registros-remotos', () => refrescar());
  // Llegan muchos de golpe (un archivo por semana o por día): repinto una vez al acabar
  const refrescarLuego = debounce(() => refrescar(), 200);
  escuchar('strava', refrescarLuego);
  escuchar('salud', refrescarLuego);

  window.addEventListener('hashchange', () => mostrar(location.hash.slice(1)));
  mostrar(location.hash.slice(1) || 'hoy');

  // Al abrir: trae plan nuevo, dieta y registros del otro dispositivo.
  // Después, lo que falte de semanas anteriores (planes, registros y actividades del reloj).
  if (D.hayToken()) S.sincronizar({ completo: true }).then(() => S.sincronizarHistorico());

  // Cambio de día con la app abierta (p. ej. pasada la medianoche)
  let dia = new Date().toDateString();
  setInterval(() => {
    if (new Date().toDateString() !== dia) {
      dia = new Date().toDateString();
      refrescar();
    }
  }, 60_000);
}

// Barra de pestañas
document.getElementById('tabs').append(
  ...Object.entries(VISTAS).map(([k, v]) =>
    h('a', { href: `#${k}`, class: 'tab', dataset: { vista: k } }, h('span', { class: 'tab-icono', html: v.icono }), h('span', null, v.titulo))
  )
);

arrancar();
iniciarPWA();
