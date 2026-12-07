// Ajustes: conexión con GitHub, sincronización, importar plan, sonido y tema.
import * as D from '../datos.js';
import * as S from '../sync.js';
import { h, fmtHora, fmtRango, escuchar } from '../util.js';
import { validarPlan, validarDieta, parsearJSON, detectarTipo } from '../validador.js';
import { fusionar } from '../fusion.js';
import { segmentado, toast, confirmar } from '../ui.js';
import { aplicarTema } from '../app.js';

let quitar = [];

export function vistaAjustes(cont) {
  quitar.forEach((f) => f());
  quitar = [];
  cont.replaceChildren(
    h('div', { class: 'ajustes' },
      h('h1', null, 'Ajustes'),
      seccionGitHub(),
      seccionImportar(),
      seccionCopia(),
      seccionPreferencias(),
      seccionAcerca()
    )
  );
}

function seccionGitHub() {
  const c = D.cfg();
  const owner = h('input', { class: 'input', type: 'text', value: c.owner, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const repo = h('input', { class: 'input', type: 'text', value: c.repo, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const token = h('input', { class: 'input', type: 'password', value: c.token, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'github_pat_…' });
  const ver = h('button', { type: 'button', class: 'btn btn-sec btn-peq', onclick: () => {
    token.type = token.type === 'password' ? 'text' : 'password';
    ver.textContent = token.type === 'password' ? 'Mostrar' : 'Ocultar';
  } }, 'Mostrar');
  const resultado = h('div', { class: 'resultado-prueba', 'aria-live': 'polite' });
  const estadoSync = h('p', { class: 'estado-sync' });

  const pintarEstado = (e) => {
    const t = {
      local: 'Solo en este dispositivo (sin token)',
      ok: 'Sincronizado',
      pendiente: 'Cambios pendientes de subir',
      sincronizando: 'Sincronizando…',
      offline: 'Sin conexión: se subirá al volver',
      token: 'Error de token',
      error: 'Error al sincronizar',
    }[e.estado];
    estadoSync.replaceChildren(
      h('strong', null, t),
      e.mensaje ? h('span', null, ` · ${e.mensaje}`) : '',
      h('br'),
      h('span', { class: 'lbl' }, e.ultima ? `Última sincronización: ${fmtHora(e.ultima)} (${new Date(e.ultima).toLocaleDateString('es-ES')})` : 'Aún no se ha sincronizado')
    );
  };
  pintarEstado(S.getEstado());
  quitar.push(escuchar('sync-estado', pintarEstado));

  const leer = () => {
    // Usuario: solo el nombre (si se pega «usuario/repo» o la URL de GitHub, me quedo con el usuario)
    const partes = owner.value.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '').split('/').filter(Boolean);
    if (partes.length > 1) {
      owner.value = partes[0];
      if (!repo.value.trim()) repo.value = partes[1];
    }
    return { owner: (partes[0] || '').trim(), repo: repo.value.trim().replace(/\.git$/, ''), token: token.value.trim(), apiBase: D.cfg().apiBase };
  };

  const probar = async () => {
    const c2 = leer();
    if (!c2.owner || !c2.repo || !c2.token) {
      resultado.replaceChildren(h('p', { class: 'error-campo' }, 'Rellena usuario, repositorio y token.'));
      return;
    }
    resultado.replaceChildren(h('p', null, 'Probando…'));
    try {
      const r = await S.probarConexion(c2);
      resultado.replaceChildren(h('p', { class: 'ok-campo' },
        `✓ Conexión correcta con ${r.nombre}${r.privado ? ' (privado)' : ' ⚠ ¡el repo es PÚBLICO!'}`,
        r.semana ? ` · plan actual: semana ${r.semana}` : ' · aún no hay planes/actual.json'));
    } catch (e) {
      resultado.replaceChildren(h('p', { class: 'error-campo' }, `✕ ${e.message}`));
    }
  };

  const guardar = async () => {
    const c2 = leer();
    if (c2.owner && c2.repo && c2.token) {
      // Compruebo antes de guardar: así nunca queda una configuración que «parece» sincronizar sin hacerlo.
      resultado.replaceChildren(h('p', null, 'Comprobando…'));
      try {
        const r = await S.probarConexion(c2);
        resultado.replaceChildren(h('p', { class: 'ok-campo' }, `✓ Conexión correcta con ${r.nombre}${r.privado ? ' (privado)' : ' ⚠ ¡el repo es PÚBLICO!'}`));
      } catch (e) {
        if (e.tipo !== 'red') {
          resultado.replaceChildren(h('p', { class: 'error-campo' }, `✕ ${e.message} No he guardado los cambios.`));
          return;
        }
        resultado.replaceChildren(h('p', null, 'Sin conexión: lo guardo y lo compruebo cuando vuelva la conexión.'));
      }
    }
    await D.guardarConfig(c2);
    S.olvidarVerificacion();
    toast('Configuración guardada', 'ok');
    if (D.hayToken()) {
      const ok = await S.sincronizar({ completo: true });
      if (ok) toast('Sincronizado con GitHub', 'ok');
    } else S.recalcularEstado();
  };

  const olvidar = async () => {
    if (!(await confirmar('Quitar token', 'La app dejará de sincronizar en este dispositivo. Tus datos locales se conservan.', { si: 'Quitar', peligro: true }))) return;
    token.value = '';
    await D.guardarConfig({ token: '' });
    S.recalcularEstado();
    toast('Token quitado de este dispositivo');
  };

  return h('section', { class: 'tarjeta' },
    h('h2', null, 'GitHub (sincronización)'),
    h('p', { class: 'ayuda' }, 'Tus datos se guardan en tu repositorio privado. El token se guarda solo en este navegador. ',
      h('a', { href: '#ajustes-token', onclick: (e) => { e.preventDefault(); guia.open = !guia.open; } }, '¿Cómo creo el token?')),
    guia,
    h('label', { class: 'campo' }, h('span', { class: 'lbl' }, 'Usuario de GitHub'), owner),
    h('label', { class: 'campo' }, h('span', { class: 'lbl' }, 'Repositorio de datos'), repo),
    h('label', { class: 'campo' }, h('span', { class: 'lbl' }, 'Token'), h('div', { class: 'con-boton' }, token, ver)),
    h('div', { class: 'fila-botones' },
      h('button', { type: 'button', class: 'btn btn-sec', onclick: probar }, 'Probar conexión'),
      h('button', { type: 'button', class: 'btn primario', onclick: guardar }, 'Guardar')
    ),
    resultado,
    h('hr'),
    estadoSync,
    h('div', { class: 'fila-botones' },
      h('button', { type: 'button', class: 'btn btn-sec', disabled: !D.hayToken(), onclick: async () => {
        const ok = await S.sincronizar({ completo: true });
        toast(ok ? 'Sincronizado' : `No se pudo sincronizar: ${S.getEstado().mensaje || S.getEstado().estado}`, ok ? 'ok' : 'error');
      } }, 'Sincronizar ahora'),
      D.cfg().token ? h('button', { type: 'button', class: 'btn btn-sec', onclick: olvidar }, 'Quitar token') : null
    )
  );
}

const guia = h('details', { class: 'guia-token', id: 'ajustes-token' },
  h('summary', null, 'Guía rápida para crear el token'),
  h('ol', null,
    h('li', null, 'En GitHub: foto de perfil → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.'),
    h('li', null, 'Nombre: «Entreno app». Expiration: 1 año (Custom → misma fecha del año que viene).'),
    h('li', null, 'Repository access: Only select repositories → elige solo entreno-datos.'),
    h('li', null, 'Permissions → Repository permissions → Contents: Read and write. (Metadata: Read-only se marca sola.) Nada más.'),
    h('li', null, 'Generate token, cópialo y pégalo aquí. GitHub no te lo volverá a enseñar.'),
    h('li', null, 'Haz lo mismo en cada dispositivo (puedes usar el mismo token).')
  )
);

function seccionImportar() {
  const ta = h('textarea', { class: 'input mono', rows: 5, placeholder: 'Pega aquí el contenido de semana-XX.json o dieta.json' });
  const archivo = h('input', { type: 'file', accept: '.json,application/json', class: 'visualmente-oculto', id: 'importar-archivo', onchange: async () => {
    const f = archivo.files[0];
    if (!f) return;
    ta.value = await f.text();
    comprobar();
  } });
  const salida = h('div', { class: 'resultado-import', 'aria-live': 'polite' });

  function comprobar() {
    salida.replaceChildren();
    const p = parsearJSON(ta.value);
    if (!p.ok) return salida.append(h('p', { class: 'error-campo' }, p.error));
    const tipo = detectarTipo(p.datos);
    if (!tipo) return salida.append(h('p', { class: 'error-campo' }, 'No parece un plan semanal (falta "sesiones") ni una dieta (falta "menus").'));
    const v = tipo === 'plan' ? validarPlan(p.datos, { catalogo: (D.getHistorial() || {}).catalogo }) : validarDieta(p.datos);
    if (!v.ok) {
      return salida.append(
        h('p', { class: 'error-campo' }, `El archivo tiene ${v.errores.length} error(es). No se carga:`),
        h('ul', { class: 'lista-errores' }, v.errores.map((e) => h('li', null, e)))
      );
    }
    const desc = tipo === 'plan'
      ? `Plan de la semana ${p.datos.semana} · ${fmtRango(p.datos.inicio, p.datos.fin)} · ${p.datos.sesiones.length} sesiones`
      : `Dieta · ${p.datos.fases.length} fases · menús ${p.datos.menus.lista.map((m) => m.id).join(', ')}`;
    salida.append(
      h('p', { class: 'ok-campo' }, `✓ Válido: ${desc}`),
      v.avisos.length ? h('ul', { class: 'lista-avisos' }, v.avisos.map((a) => h('li', null, a))) : null,
      h('button', { type: 'button', class: 'btn primario', onclick: () => cargar(tipo, p.datos) }, 'Cargar en la app')
    );
  }

  async function cargar(tipo, datos) {
    if (tipo === 'plan') {
      const actual = D.numPlanActual();
      if (actual && datos.semana < actual && !(await confirmar('Plan antiguo', `Ya tienes la semana ${actual}. ¿Cargar la semana ${datos.semana} como actual?`, { si: 'Cargar' }))) return;
      await D.guardarPlan(datos, { actual: true });
      toast(`Semana ${datos.semana} cargada`, 'ok');
    } else {
      await D.guardarDieta(datos);
      toast('Dieta cargada', 'ok');
    }
    if (D.hayToken() && (await confirmar('Subir a GitHub', 'Subirlo también al repositorio para que el otro dispositivo lo reciba?', { si: 'Subir', no: 'Solo aquí' }))) {
      try {
        const texto = JSON.stringify(datos, null, 2) + '\n';
        if (tipo === 'plan') {
          const ruta = `planes/semana-${datos.semana}.json`;
          await S.subirArchivo(ruta, texto, `Semana ${datos.semana} (importada desde la app)`);
          await S.subirArchivo('planes/actual.json', JSON.stringify({ semana: datos.semana, archivo: ruta }, null, 2) + '\n', `Semana ${datos.semana} activa`);
        } else {
          await S.subirArchivo('contenido/dieta.json', texto, 'Dieta (importada desde la app)');
        }
        toast('Subido a GitHub', 'ok');
      } catch (e) {
        toast(`No se pudo subir: ${e.message}`, 'error', 6000);
      }
    }
    ta.value = '';
    salida.replaceChildren();
  }

  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Importar plan o dieta'),
    h('p', { class: 'ayuda' }, 'Plan B si Claude no puede subir la semana: carga el JSON del coach a mano. Se valida antes de cargarlo.'),
    h('div', { class: 'fila-botones' },
      h('label', { for: 'importar-archivo', class: 'btn btn-sec' }, 'Elegir archivo .json'),
      archivo
    ),
    ta,
    h('button', { type: 'button', class: 'btn btn-sec', onclick: comprobar }, 'Comprobar texto pegado'),
    salida
  );
}

function seccionCopia() {
  const archivo = h('input', { type: 'file', accept: '.json,application/json', class: 'visualmente-oculto', id: 'copia-archivo', onchange: async () => {
    const f = archivo.files[0];
    archivo.value = '';
    if (f) await importarCopia(await f.text());
  } });

  const exportar = async () => {
    const datos = await D.exportarTodo();
    const texto = JSON.stringify(datos, null, 1);
    const nombre = `entreno-copia-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([texto], { type: 'application/json' });
    const fichero = typeof File === 'function' ? new File([blob], nombre, { type: 'application/json' }) : null;
    // En iPhone, compartir el archivo permite guardarlo en Archivos.
    if (fichero && navigator.canShare && navigator.canShare({ files: [fichero] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
      try {
        await navigator.share({ files: [fichero], title: nombre });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: nombre });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`Copia exportada: ${datos.registros.length} registros`, 'ok');
  };

  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Copia de seguridad'),
    h('p', { class: 'ayuda' }, 'Exporta todos tus datos (planes, dieta, historial y registros) a un archivo JSON. Al importar se fusiona con lo que ya hay: no se borra nada.'),
    h('div', { class: 'fila-botones' },
      h('button', { type: 'button', class: 'btn btn-sec', onclick: exportar }, 'Exportar mis datos'),
      h('label', { for: 'copia-archivo', class: 'btn btn-sec' }, 'Importar copia'),
      archivo
    )
  );
}

async function importarCopia(texto) {
  const p = parsearJSON(texto);
  if (!p.ok) return toast(p.error, 'error', 6000);
  const c = p.datos;
  if (!c || c.app !== 'entreno' || !Array.isArray(c.registros)) return toast('Ese archivo no es una copia de Entreno.', 'error');
  const planesOk = (c.planes || []).filter((pl) => pl && validarPlan(pl).ok);
  const { ganaRemoto } = fusionar(D.todosRegistros(), c.registros);
  const ok = await confirmar('Importar copia',
    `La copia es del ${new Date(c.exportado).toLocaleString('es-ES')}: ${c.registros.length} registros y ${planesOk.length} planes. Se añadirán o actualizarán ${ganaRemoto.length} registros (gana siempre la versión más reciente). ¿Continuar?`,
    { si: 'Importar' });
  if (!ok) return;
  for (const pl of planesOk) if (!D.plan(pl.semana)) await D.guardarPlan(pl, { actual: false });
  if (c.planActual && (!D.numPlanActual() || c.planActual > D.numPlanActual()) && D.plan(c.planActual)) await D.ponerPlanActual(c.planActual);
  if (c.dieta && !D.getDieta()) await D.guardarDieta(c.dieta);
  if (c.historial && !D.getHistorial()) await D.guardarHistorial(c.historial);
  await D.aplicarRemotos(ganaRemoto);
  for (const n of new Set(ganaRemoto.map((r) => r.semana))) await D.marcarSucia(n);
  if (D.hayToken()) S.programar();
  toast(`Copia importada: ${ganaRemoto.length} registros`, 'ok');
}

function seccionPreferencias() {
  const c = D.cfg();
  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Preferencias'),
    h('div', { class: 'campo' }, h('span', { class: 'lbl' }, 'Sonido (pitidos de descanso y temporizador)'),
      segmentado([{ valor: true, texto: 'Sí' }, { valor: false, texto: 'No' }], c.sonido, (v) => D.guardarConfig({ sonido: v }))),
    h('div', { class: 'campo' }, h('span', { class: 'lbl' }, 'Tema'),
      segmentado([{ valor: 'sistema', texto: 'Sistema' }, { valor: 'claro', texto: 'Claro' }, { valor: 'oscuro', texto: 'Oscuro' }], c.tema, async (v) => {
        await D.guardarConfig({ tema: v });
        aplicarTema(v);
      })),
    h('p', { class: 'ayuda' }, 'En iPhone los pitidos no suenan con el modo silencio activado, y el móvil no vibra desde una web.')
  );
}

function seccionAcerca() {
  return h('section', { class: 'tarjeta' },
    h('h2', null, 'Acerca de'),
    h('p', { class: 'ayuda' }, `Entreno · versión ${window.VERSION_APP || 'dev'}`)
  );
}
