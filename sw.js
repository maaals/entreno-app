// Service worker: guarda la app (no los datos) para que abra sin conexión.
// Al cambiar cualquier archivo de la app, sube VERSION: la app avisará «Nueva versión disponible».
// Los datos van aparte (IndexedDB + GitHub); las llamadas a api.github.com no pasan por aquí.
const VERSION = 'entreno-v17';

const ARCHIVOS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'iconos/favicon.svg',
  'iconos/favicon-32.png',
  'iconos/apple-touch-icon.png',
  'iconos/icono-192.png',
  'iconos/icono-512.png',
  'iconos/icono-maskable-512.png',
  'js/app.js',
  'js/datos.js',
  'js/db.js',
  'js/descanso.js',
  'js/fusion.js',
  'js/github.js',
  'js/graficas.js',
  'js/plan.js',
  'js/progresion.js',
  'js/records.js',
  'js/pwa.js',
  'js/resumen.js',
  'js/sonido.js',
  'js/strava.js',
  'js/salud.js',
  'js/sync.js',
  'js/ui.js',
  'js/util.js',
  'js/validador.js',
  'js/vistas/ajustes.js',
  'js/vistas/carrera.js',
  'js/vistas/comun.js',
  'js/vistas/dieta.js',
  'js/vistas/fuerza.js',
  'js/vistas/hoy.js',
  'js/vistas/hyrox.js',
  'js/vistas/modo.js',
  'js/vistas/tarjeta.js',
  'js/vistas/progreso.js',
  'js/vistas/reloj.js',
  'js/vistas/semana.js',
];

const RUTAS = new Set(ARCHIVOS.map((u) => new URL(u, self.registration.scope).pathname));

self.addEventListener('install', (ev) => {
  // cache: 'reload' evita copiar versiones viejas de la caché HTTP del navegador
  ev.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: 'reload' })))));
  // No se activa sola: espera a que el usuario pulse «Actualizar» (o a que se cierre la app).
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k.startsWith('entreno-')) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (ev) => {
  if (ev.data === 'activar') self.skipWaiting();
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // GitHub API y demás: directo a la red
  const navegacion = req.mode === 'navigate';
  // Solo respondo yo con los archivos de la app; cualquier otra cosa va directa a la red.
  if (!navegacion && !RUTAS.has(url.pathname)) return;

  ev.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // Navegación (abrir la app, con o sin #pantalla o ?parámetros): siempre la página de la app
    const guardada = navegacion ? await cache.match('index.html') : await cache.match(req, { ignoreSearch: true });
    return guardada || fetch(req);
  })());
});
