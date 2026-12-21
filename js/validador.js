// Validador del plan semanal (contrato con el coach, versión 1) y de dieta.json.
// Sin dependencias: lo usan la app (Ajustes → Importar plan) y la línea de
// comandos (scripts/validar-plan.mjs).
//
// Devuelve { ok, errores: [...], avisos: [...] }. Los errores impiden cargar el
// plan; los avisos solo informan (campos desconocidos, ids nuevos...).

export const VERSIONES_PLAN = [1];
export const DIAS = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];
const TIPOS_SEMANA = ['normal', 'descarga', 'competicion'];
const TIPOS_SESION = ['fuerza', 'hyrox', 'carrera'];
const TIPOS_BLOQUE = ['ejercicios', 'carrera', 'texto', 'estaciones', 'circuito'];
const MEDIDAS = ['peso_reps', 'reps', 'segundos'];
const ETIQUETAS = ['SUBE', 'AJUSTE', 'LASTRE', 'NUEVO'];
const NIVELES_AVISO = ['alerta', 'info'];

const CAMPOS = {
  plan: ['version', 'semana', 'inicio', 'fin', 'bloque', 'tipo', 'titulo', 'mensaje_coach', 'objetivos', 'eventos', 'calendario', 'dieta', 'habitos', 'avisos', 'sesiones'],
  sesion: ['id', 'nombre', 'detalle', 'tipo', 'duracion_min', 'notas', 'bloques'],
  ejercicio: ['id', 'nombre', 'medida', 'por_lado', 'unidad', 'series', 'reps_min', 'reps_max', 'segundos', 'peso', 'incremento', 'descanso_s', 'opcional', 'etiqueta', 'nota', 'ultimo', 'sustitutos', 'progresion'],
  ejercicios: ['tipo', 'titulo', 'ejercicios'],
  carrera: ['tipo', 'id', 'titulo', 'calentamiento_s', 'intervalos', 'vuelta_calma_s', 'ritmo', 'notas', 'distancia_km'],
  intervalo: ['repeticiones', 'trabajo_s', 'trabajo_texto', 'descanso_s', 'descanso_texto'],
  texto: ['tipo', 'titulo', 'texto'],
  estaciones: ['tipo', 'titulo', 'estaciones'],
  estacion: ['id', 'nombre', 'prescripcion', 'claves', 'sustituto', 'registro'],
  circuito: ['tipo', 'id', 'titulo', 'rondas', 'items', 'descanso_entre_rondas_s', 'registro', 'nota'],
  item: ['nombre', 'cantidad'],
  dieta: ['fase', 'kcal', 'proteina_g', 'carbohidratos_g', 'grasas_g', 'notas'],
  evento: ['id', 'nombre', 'fecha'],
  habito: ['id', 'texto'],
  aviso: ['nivel', 'texto'],
};

// ---------- utilidades ----------

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const esNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const esEntero = (v) => Number.isInteger(v);
const esTexto = (v) => typeof v === 'string' && v.trim() !== '';

function mostrar(v) {
  if (v === undefined) return 'nada';
  if (v === null) return 'null';
  if (typeof v === 'string') return `"${v.length > 40 ? v.slice(0, 40) + '…' : v}"`;
  if (Array.isArray(v)) return 'una lista';
  if (typeof v === 'object') return 'un objeto';
  return String(v);
}

/** Convierte "AAAA-MM-DD" en Date UTC, o null si no es una fecha válida. */
export function parseFecha(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [a, m, d] = s.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return f;
}

function crearContexto() {
  const errores = [];
  const avisos = [];
  return {
    errores,
    avisos,
    error: (donde, msg) => errores.push(donde ? `${donde}: ${msg}` : msg),
    aviso: (donde, msg) => avisos.push(donde ? `${donde}: ${msg}` : msg),
  };
}

// Comprobadores de campo. Devuelven true si el valor es válido.
function campo(ctx, obj, nombre, donde, tipo, { opcional = false, min, enumerado } = {}) {
  const v = obj[nombre];
  if (v === undefined) {
    if (!opcional) ctx.error(donde, `falta "${nombre}"`);
    return false;
  }
  let ok = true;
  let esperado = '';
  switch (tipo) {
    case 'texto':
      ok = esTexto(v);
      esperado = 'un texto no vacío';
      break;
    case 'numero':
      ok = esNumero(v) && (min === undefined || v >= min);
      esperado = min === undefined ? 'un número' : min === 0 ? 'un número mayor o igual que 0' : `un número mayor o igual que ${min}`;
      break;
    case 'entero':
      ok = esEntero(v) && (min === undefined || v >= min);
      esperado = min === undefined ? 'un número entero' : min === 1 ? 'un número entero mayor que 0' : `un número entero mayor o igual que ${min}`;
      break;
    case 'positivo':
      ok = esNumero(v) && v > 0;
      esperado = 'un número mayor que 0';
      break;
    case 'bool':
      ok = typeof v === 'boolean';
      esperado = 'true o false';
      break;
    case 'fecha':
      ok = parseFecha(v) !== null;
      esperado = 'una fecha válida con formato AAAA-MM-DD';
      break;
    case 'enum':
      ok = enumerado.includes(v);
      esperado = 'uno de: ' + enumerado.map((e) => (e === null ? 'null' : `"${e}"`)).join(', ');
      break;
    case 'lista':
      ok = Array.isArray(v) && (min === undefined || v.length >= min);
      esperado = min ? 'una lista con al menos un elemento' : 'una lista';
      break;
    case 'listaTextos':
      ok = Array.isArray(v) && v.every(esTexto);
      esperado = 'una lista de textos';
      break;
    case 'objeto':
      ok = esObjeto(v);
      esperado = 'un objeto { … }';
      break;
  }
  if (!ok) ctx.error(donde, `"${nombre}" debe ser ${esperado} (tiene ${mostrar(v)})`);
  return ok;
}

function camposDesconocidos(ctx, obj, permitidos, donde) {
  for (const k of Object.keys(obj)) {
    if (!permitidos.includes(k)) ctx.aviso(donde, `campo desconocido "${k}" (la app lo ignorará)`);
  }
}

// ---------- plan semanal ----------

/**
 * Valida un plan semanal ya parseado.
 * @param {any} plan
 * @param {{catalogo?: Record<string, any>}} [opciones] catálogo de ejercicios
 *        conocido, para avisar de ids nuevos.
 */
export function validarPlan(plan, opciones = {}) {
  const ctx = crearContexto();
  const catalogo = opciones.catalogo || null;

  if (!esObjeto(plan)) {
    ctx.error('', 'el plan debe ser un objeto JSON { … }');
    return resultado(ctx);
  }

  // Versión
  if (plan.version === undefined) ctx.error('Plan', 'falta "version"');
  else if (!VERSIONES_PLAN.includes(plan.version)) {
    ctx.error('Plan', `"version" ${mostrar(plan.version)} no está soportada por esta app (admite: ${VERSIONES_PLAN.join(', ')}). Actualiza la app.`);
    return resultado(ctx);
  }

  const P = 'Plan';
  camposDesconocidos(ctx, plan, CAMPOS.plan, P);
  campo(ctx, plan, 'semana', P, 'entero', { min: 1 });
  const okInicio = campo(ctx, plan, 'inicio', P, 'fecha');
  const okFin = campo(ctx, plan, 'fin', P, 'fecha');
  if (okInicio) {
    const ini = parseFecha(plan.inicio);
    if (ini.getUTCDay() !== 1) ctx.error(P, `"inicio" (${plan.inicio}) debe ser un lunes`);
    if (okFin) {
      const fin = parseFecha(plan.fin);
      const dias = Math.round((fin - ini) / 86400000);
      if (dias !== 6) ctx.error(P, `"fin" (${plan.fin}) debe ser el domingo de esa semana, 6 días después de "inicio" (${plan.inicio})`);
    }
  }
  campo(ctx, plan, 'bloque', P, 'texto');
  campo(ctx, plan, 'tipo', P, 'enum', { enumerado: TIPOS_SEMANA });
  campo(ctx, plan, 'titulo', P, 'texto');
  campo(ctx, plan, 'mensaje_coach', P, 'texto');
  campo(ctx, plan, 'objetivos', P, 'listaTextos');

  // Eventos
  if (campo(ctx, plan, 'eventos', P, 'lista')) {
    plan.eventos.forEach((ev, i) => {
      const D = `Evento ${i + 1}`;
      if (!esObjeto(ev)) return ctx.error(D, 'debe ser un objeto {id, nombre, fecha}');
      camposDesconocidos(ctx, ev, CAMPOS.evento, D);
      campo(ctx, ev, 'id', D, 'texto');
      campo(ctx, ev, 'nombre', D, 'texto');
      campo(ctx, ev, 'fecha', D, 'fecha');
    });
  }

  // Dieta
  if (campo(ctx, plan, 'dieta', P, 'objeto')) {
    const D = 'Dieta';
    camposDesconocidos(ctx, plan.dieta, CAMPOS.dieta, D);
    campo(ctx, plan.dieta, 'fase', D, 'texto');
    for (const k of ['kcal', 'proteina_g', 'carbohidratos_g', 'grasas_g']) campo(ctx, plan.dieta, k, D, 'numero', { min: 0 });
    campo(ctx, plan.dieta, 'notas', D, 'listaTextos', { opcional: true });
  }

  // Hábitos
  if (campo(ctx, plan, 'habitos', P, 'lista')) {
    const vistos = new Set();
    plan.habitos.forEach((h, i) => {
      const D = `Hábito ${i + 1}`;
      if (!esObjeto(h)) return ctx.error(D, 'debe ser un objeto {id, texto}');
      camposDesconocidos(ctx, h, CAMPOS.habito, D);
      if (campo(ctx, h, 'id', D, 'texto')) {
        if (vistos.has(h.id)) ctx.error(D, `el id "${h.id}" está repetido`);
        vistos.add(h.id);
      }
      campo(ctx, h, 'texto', D, 'texto');
    });
  }

  // Avisos
  if (campo(ctx, plan, 'avisos', P, 'lista')) {
    plan.avisos.forEach((a, i) => {
      const D = `Aviso ${i + 1}`;
      if (!esObjeto(a)) return ctx.error(D, 'debe ser un objeto {nivel, texto}');
      camposDesconocidos(ctx, a, CAMPOS.aviso, D);
      campo(ctx, a, 'nivel', D, 'enum', { enumerado: NIVELES_AVISO });
      campo(ctx, a, 'texto', D, 'texto');
    });
  }

  // Sesiones
  const idsSesion = new Set();
  const idsRegistro = new Map(); // ids de carrera / estación / circuito → dónde
  if (campo(ctx, plan, 'sesiones', P, 'lista', { min: 1 })) {
    plan.sesiones.forEach((s, i) => validarSesion(ctx, s, i, idsSesion, idsRegistro, catalogo));
  }

  // Calendario
  if (campo(ctx, plan, 'calendario', P, 'objeto')) {
    const C = 'Calendario';
    for (const k of Object.keys(plan.calendario)) {
      if (!DIAS.includes(k)) ctx.error(C, `clave "${k}" no válida (usa: ${DIAS.join(', ')})`);
    }
    const usadas = new Set();
    for (const dia of DIAS) {
      const v = plan.calendario[dia];
      if (v === undefined) ctx.error(C, `falta el día "${dia}" (pon null si es descanso)`);
      else if (v !== null && typeof v !== 'string') ctx.error(C, `"${dia}" debe ser el id de una sesión o null (tiene ${mostrar(v)})`);
      else if (v !== null) {
        if (idsSesion.size && !idsSesion.has(v)) ctx.error(C, `"${dia}" apunta a la sesión "${v}", que no existe en "sesiones"`);
        usadas.add(v);
      }
    }
    for (const id of idsSesion) {
      if (!usadas.has(id)) ctx.aviso(C, `la sesión "${id}" no está asignada a ningún día`);
    }
  }

  return resultado(ctx);
}

function validarSesion(ctx, s, i, idsSesion, idsRegistro, catalogo) {
  let D = `Sesión ${i + 1}`;
  if (!esObjeto(s)) return ctx.error(D, 'debe ser un objeto');
  if (esTexto(s.id)) {
    D = `Sesión ${s.id}`;
    if (idsSesion.has(s.id)) ctx.error(D, `el id "${s.id}" está repetido`);
    idsSesion.add(s.id);
  }
  camposDesconocidos(ctx, s, CAMPOS.sesion, D);
  campo(ctx, s, 'id', D, 'texto');
  campo(ctx, s, 'nombre', D, 'texto');
  campo(ctx, s, 'detalle', D, 'texto');
  campo(ctx, s, 'tipo', D, 'enum', { enumerado: TIPOS_SESION });
  campo(ctx, s, 'duracion_min', D, 'positivo');
  campo(ctx, s, 'notas', D, 'listaTextos', { opcional: true });
  if (!campo(ctx, s, 'bloques', D, 'lista', { min: 1 })) return;

  let nEj = 0;
  const idsEj = new Set();
  s.bloques.forEach((b, j) => {
    const B = `${D}, bloque ${j + 1}` + (esObjeto(b) && esTexto(b.titulo) ? ` (${b.titulo})` : '');
    if (!esObjeto(b)) return ctx.error(B, 'debe ser un objeto');
    if (!campo(ctx, b, 'tipo', B, 'enum', { enumerado: TIPOS_BLOQUE })) return;
    camposDesconocidos(ctx, b, CAMPOS[b.tipo], B);
    campo(ctx, b, 'titulo', B, 'texto');

    const idUnico = (obj, Dx) => {
      if (!esTexto(obj.id)) return;
      if (idsRegistro.has(obj.id)) ctx.error(Dx, `el id "${obj.id}" ya se usa en ${idsRegistro.get(obj.id)}; los ids de carrera, estación y circuito deben ser únicos en la semana`);
      else idsRegistro.set(obj.id, Dx);
    };

    switch (b.tipo) {
      case 'ejercicios':
        if (campo(ctx, b, 'ejercicios', B, 'lista', { min: 1 })) {
          b.ejercicios.forEach((e) => {
            nEj++;
            validarEjercicio(ctx, e, `${D}, ejercicio ${nEj}`, idsEj, catalogo);
          });
        }
        break;

      case 'carrera':
        campo(ctx, b, 'id', B, 'texto');
        idUnico(b, B);
        campo(ctx, b, 'calentamiento_s', B, 'numero', { min: 0 });
        campo(ctx, b, 'vuelta_calma_s', B, 'numero', { min: 0 });
        campo(ctx, b, 'ritmo', B, 'texto');
        campo(ctx, b, 'distancia_km', B, 'positivo', { opcional: true });
        if (b.notas !== undefined && !esTexto(b.notas) && !(Array.isArray(b.notas) && b.notas.every(esTexto))) {
          ctx.error(B, `"notas" debe ser un texto o una lista de textos (tiene ${mostrar(b.notas)})`);
        }
        if (campo(ctx, b, 'intervalos', B, 'lista', { min: 1 })) {
          b.intervalos.forEach((iv, k) => {
            const I = `${B}, intervalo ${k + 1}`;
            if (!esObjeto(iv)) return ctx.error(I, 'debe ser un objeto');
            camposDesconocidos(ctx, iv, CAMPOS.intervalo, I);
            campo(ctx, iv, 'repeticiones', I, 'entero', { min: 1 });
            campo(ctx, iv, 'trabajo_s', I, 'positivo');
            campo(ctx, iv, 'trabajo_texto', I, 'texto');
            const okDesc = campo(ctx, iv, 'descanso_s', I, 'numero', { min: 0 });
            campo(ctx, iv, 'descanso_texto', I, 'texto', { opcional: !(okDesc && iv.descanso_s > 0) });
          });
        }
        break;

      case 'texto':
        campo(ctx, b, 'texto', B, 'texto');
        break;

      case 'estaciones':
        if (campo(ctx, b, 'estaciones', B, 'lista', { min: 1 })) {
          b.estaciones.forEach((est, k) => {
            const E = `${B}, estación ${k + 1}` + (esObjeto(est) && esTexto(est.id) ? ` (${est.id})` : '');
            if (!esObjeto(est)) return ctx.error(E, 'debe ser un objeto');
            camposDesconocidos(ctx, est, CAMPOS.estacion, E);
            campo(ctx, est, 'id', E, 'texto');
            idUnico(est, E);
            campo(ctx, est, 'nombre', E, 'texto');
            campo(ctx, est, 'prescripcion', E, 'texto');
            campo(ctx, est, 'claves', E, 'texto');
            campo(ctx, est, 'sustituto', E, 'texto', { opcional: true });
            campo(ctx, est, 'registro', E, 'enum', { enumerado: ['tiempo', 'ninguno'] });
          });
        }
        break;

      case 'circuito':
        campo(ctx, b, 'id', B, 'texto');
        idUnico(b, B);
        campo(ctx, b, 'rondas', B, 'entero', { min: 1 });
        campo(ctx, b, 'descanso_entre_rondas_s', B, 'numero', { min: 0 });
        campo(ctx, b, 'registro', B, 'enum', { enumerado: ['tiempo_por_ronda', 'tiempo_total'] });
        campo(ctx, b, 'nota', B, 'texto', { opcional: true });
        if (campo(ctx, b, 'items', B, 'lista', { min: 1 })) {
          b.items.forEach((it, k) => {
            const I = `${B}, item ${k + 1}`;
            if (!esObjeto(it)) return ctx.error(I, 'debe ser un objeto {nombre, cantidad}');
            camposDesconocidos(ctx, it, CAMPOS.item, I);
            campo(ctx, it, 'nombre', I, 'texto');
            campo(ctx, it, 'cantidad', I, 'texto');
          });
        }
        break;
    }
  });
}

function validarEjercicio(ctx, e, base, idsEj, catalogo) {
  let D = base;
  if (!esObjeto(e)) return ctx.error(D, 'debe ser un objeto');
  if (esTexto(e.id)) {
    D = `${base} (${e.id})`;
    if (idsEj.has(e.id)) ctx.aviso(D, 'el mismo ejercicio aparece dos veces en la sesión');
    idsEj.add(e.id);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.id)) ctx.error(D, `el id "${e.id}" solo puede tener minúsculas sin tildes, números y guiones`);
    if (catalogo && !catalogo[e.id]) ctx.aviso(D, 'id nuevo: no está en el catálogo, se añadirá al catálogo de la app');
  }
  camposDesconocidos(ctx, e, CAMPOS.ejercicio, D);
  campo(ctx, e, 'id', D, 'texto');
  campo(ctx, e, 'nombre', D, 'texto');
  const medida = e.medida === undefined ? 'peso_reps' : e.medida;
  campo(ctx, e, 'medida', D, 'enum', { opcional: true, enumerado: MEDIDAS });
  campo(ctx, e, 'por_lado', D, 'bool', { opcional: true });
  campo(ctx, e, 'unidad', D, 'texto', { opcional: true });
  campo(ctx, e, 'series', D, 'entero', { min: 1 });
  campo(ctx, e, 'incremento', D, 'positivo', { opcional: true });
  campo(ctx, e, 'descanso_s', D, 'numero', { opcional: true, min: 0 });
  campo(ctx, e, 'opcional', D, 'bool', { opcional: true });
  if (e.etiqueta !== undefined && e.etiqueta !== null) campo(ctx, e, 'etiqueta', D, 'enum', { enumerado: ETIQUETAS });
  campo(ctx, e, 'progresion', D, 'enum', { opcional: true, enumerado: ['lastre', 'reps'] });
  campo(ctx, e, 'nota', D, 'texto', { opcional: true });
  campo(ctx, e, 'sustitutos', D, 'listaTextos', { opcional: true });

  if (medida === 'peso_reps' || medida === 'reps') {
    const a = campo(ctx, e, 'reps_min', D, 'entero', { min: 1 });
    const b = campo(ctx, e, 'reps_max', D, 'entero', { min: 1 });
    if (a && b && e.reps_min > e.reps_max) ctx.error(D, `"reps_min" (${e.reps_min}) no puede ser mayor que "reps_max" (${e.reps_max})`);
    campo(ctx, e, 'peso', D, 'numero', { min: 0, opcional: medida === 'reps' });
    if (e.segundos !== undefined) ctx.aviso(D, `"segundos" se ignora con medida "${medida}"`);
  } else if (medida === 'segundos') {
    campo(ctx, e, 'segundos', D, 'positivo');
    if (e.reps_min !== undefined || e.reps_max !== undefined) ctx.aviso(D, '"reps_min"/"reps_max" se ignoran con medida "segundos"');
  }

  // ultimo
  if (e.ultimo !== undefined && e.ultimo !== null) {
    const u = e.ultimo;
    const U = `${D}, "ultimo"`;
    const listaNums = (v) => Array.isArray(v) && v.every((x) => x === null || esNumero(x));
    if (!esObjeto(u)) ctx.error(D, `"ultimo" debe ser null o un objeto como {peso, reps: [..]} (tiene ${mostrar(u)})`);
    else {
      for (const k of Object.keys(u)) if (!['peso', 'reps', 'segundos'].includes(k)) ctx.aviso(U, `campo desconocido "${k}"`);
      if (u.peso !== undefined && u.peso !== null && !esNumero(u.peso)) ctx.error(U, `"peso" debe ser un número (tiene ${mostrar(u.peso)})`);
      if (u.reps !== undefined && !listaNums(u.reps)) ctx.error(U, '"reps" debe ser una lista de números, p. ej. [12, 11, 10]');
      if (u.segundos !== undefined && !listaNums(u.segundos)) ctx.error(U, '"segundos" debe ser una lista de números, p. ej. [60, 60, 55]');
      if (u.reps === undefined && u.segundos === undefined) ctx.error(U, 'debe llevar "reps" o "segundos"');
    }
  }
}

function resultado(ctx) {
  return { ok: ctx.errores.length === 0, errores: ctx.errores, avisos: ctx.avisos };
}

// ---------- dieta.json ----------

export function validarDieta(d) {
  const ctx = crearContexto();
  if (!esObjeto(d)) {
    ctx.error('', 'dieta.json debe ser un objeto JSON { … }');
    return resultado(ctx);
  }
  const P = 'Dieta';
  campo(ctx, d, 'version', P, 'entero', { min: 1 });
  if (campo(ctx, d, 'fases', P, 'lista', { min: 1 })) {
    d.fases.forEach((f, i) => {
      const F = `Fase ${i + 1}` + (esObjeto(f) && esTexto(f.id) ? ` (${f.id})` : '');
      if (!esObjeto(f)) return ctx.error(F, 'debe ser un objeto');
      campo(ctx, f, 'id', F, 'texto');
      campo(ctx, f, 'nombre', F, 'texto');
      campo(ctx, f, 'desde', F, 'fecha');
      campo(ctx, f, 'hasta', F, 'fecha');
      campo(ctx, f, 'descripcion', F, 'texto', { opcional: true });
    });
  }
  if (campo(ctx, d, 'menus', P, 'objeto')) {
    const M = 'Menús';
    const ids = new Set();
    if (campo(ctx, d.menus, 'lista', M, 'lista', { min: 1 })) {
      d.menus.lista.forEach((m, i) => {
        const D = `Menú ${i + 1}` + (esObjeto(m) && esTexto(m.id) ? ` (${m.id})` : '');
        if (!esObjeto(m)) return ctx.error(D, 'debe ser un objeto');
        if (campo(ctx, m, 'id', D, 'texto')) ids.add(m.id);
        if (campo(ctx, m, 'tomas', D, 'lista', { min: 1 })) {
          m.tomas.forEach((t, k) => {
            const T = `${D}, toma ${k + 1}`;
            if (!esObjeto(t)) return ctx.error(T, 'debe ser un objeto');
            campo(ctx, t, 'nombre', T, 'texto');
            campo(ctx, t, 'texto', T, 'texto');
          });
        }
      });
    }
    if (campo(ctx, d.menus, 'rotacion', M, 'objeto')) {
      for (const dia of DIAS) {
        const v = d.menus.rotacion[dia];
        if (v === undefined) ctx.error('Rotación', `falta el día "${dia}"`);
        else if (ids.size && !ids.has(v)) ctx.error('Rotación', `"${dia}" apunta al menú "${v}", que no existe`);
      }
    }
    campo(ctx, d.menus, 'verdura_alternativas', M, 'listaTextos', { opcional: true });
  }
  if (campo(ctx, d, 'intercambios', P, 'lista', { opcional: true })) {
    d.intercambios.forEach((g, i) => {
      const G = `Intercambios, grupo ${i + 1}`;
      if (!esObjeto(g)) return ctx.error(G, 'debe ser un objeto');
      campo(ctx, g, 'grupo', G, 'texto');
      campo(ctx, g, 'items', G, 'lista');
    });
  }
  campo(ctx, d, 'reglas', P, 'listaTextos', { opcional: true });
  return resultado(ctx);
}

// ---------- texto JSON ----------

/** Parsea texto JSON y da un error en español con línea y columna si falla. */
export function parsearJSON(texto) {
  const limpio = String(texto).replace(/^﻿/, '');
  try {
    return { ok: true, datos: JSON.parse(limpio) };
  } catch (err) {
    const pos = posicionErrorJSON(limpio);
    let donde = '';
    if (pos >= 0) {
      const antes = limpio.slice(0, pos);
      const linea = antes.split('\n').length;
      const col = pos - antes.lastIndexOf('\n');
      const textoLinea = limpio.split('\n')[linea - 1].trim();
      donde = ` en la línea ${linea}, columna ${col}: «${textoLinea.length > 60 ? textoLinea.slice(0, 60) + '…' : textoLinea}»`;
      const previo = antes.trimEnd().slice(-1);
      if ('"{['.includes(limpio[pos]) && previo && !',{[:'.includes(previo)) donde += ' (¿falta una coma antes?)';
      else if ('}]'.includes(limpio[pos]) && previo === ',') donde += ' (¿sobra una coma antes?)';
    }
    return { ok: false, error: `El texto no es JSON válido${donde}. Revisa comas, comillas y llaves.` };
  }
}

// Recorre el texto como un parser JSON mínimo y devuelve la posición del primer
// error de sintaxis (los mensajes de JSON.parse varían entre navegadores).
function posicionErrorJSON(s) {
  let i = 0;
  const ws = () => { while (i < s.length && ' \t\n\r'.includes(s[i])) i++; };
  const fallo = () => { throw i; };
  const lit = (w) => { if (s.startsWith(w, i)) i += w.length; else fallo(); };
  const cadena = () => {
    i++;
    while (i < s.length && s[i] !== '"') {
      if (s[i] === '\\') i++;
      else if (s[i] < ' ') fallo();
      i++;
    }
    if (s[i] !== '"') fallo();
    i++;
  };
  const numero = () => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(s.slice(i));
    if (!m) fallo();
    i += m[0].length;
  };
  const valor = () => {
    ws();
    const c = s[i];
    if (c === '{') {
      i++; ws();
      if (s[i] === '}') { i++; return; }
      for (;;) {
        ws(); if (s[i] !== '"') fallo(); cadena(); ws();
        if (s[i] !== ':') fallo(); i++; valor(); ws();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === '}') { i++; return; }
        fallo();
      }
    } else if (c === '[') {
      i++; ws();
      if (s[i] === ']') { i++; return; }
      for (;;) {
        valor(); ws();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === ']') { i++; return; }
        fallo();
      }
    } else if (c === '"') cadena();
    else if (c === 't') lit('true');
    else if (c === 'f') lit('false');
    else if (c === 'n') lit('null');
    else numero();
  };
  try {
    valor(); ws();
    if (i < s.length) fallo();
    return -1;
  } catch (pos) {
    return typeof pos === 'number' ? Math.min(pos, s.length) : -1;
  }
}

/** Detecta si un objeto parece un plan semanal o una dieta. */
export function detectarTipo(datos) {
  if (esObjeto(datos) && 'sesiones' in datos) return 'plan';
  if (esObjeto(datos) && 'menus' in datos) return 'dieta';
  return null;
}
