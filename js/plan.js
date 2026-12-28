// Ayudas sobre el plan semanal (formato v1). Sin dependencias del DOM.

const DEF_EJERCICIO = {
  medida: 'peso_reps',
  por_lado: false,
  unidad: 'kg',
  incremento: 2.5,
  descanso_s: 90,
  opcional: false,
  etiqueta: null,
  nota: '',
  ultimo: null,
  sustitutos: [],
};

/** Copia del plan con los valores por defecto aplicados. */
export function normalizarPlan(crudo) {
  const p = JSON.parse(JSON.stringify(crudo));
  p.objetivos ||= [];
  p.eventos ||= [];
  p.habitos ||= [];
  p.avisos ||= [];
  for (const s of p.sesiones) {
    s.notas ||= [];
    for (const b of s.bloques) {
      if (b.tipo === 'ejercicios') {
        b.ejercicios = b.ejercicios.map((e) => ({ ...DEF_EJERCICIO, ...e }));
        for (const e of b.ejercicios) {
          if (e.etiqueta === undefined) e.etiqueta = null;
          if (e.ultimo === undefined) e.ultimo = null;
          if (!e.progresion) e.progresion = e.id === 'dominadas' ? 'lastre' : 'reps';
        }
      }
      if (b.tipo === 'carrera') {
        if (typeof b.notas === 'string') b.notas = [b.notas];
        b.notas ||= [];
      }
    }
  }
  return p;
}

export const DIAS = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];

export const sesionPorId = (plan, id) => (plan && plan.sesiones.find((s) => s.id === id)) || null;

/** Ejercicios de una sesión (de todos sus bloques de ejercicios). */
export const ejerciciosDeSesion = (s) => s.bloques.filter((b) => b.tipo === 'ejercicios').flatMap((b) => b.ejercicios);

/** Semana del plan a la que pertenece una fecha, tomando un plan de referencia. */
export function semanaDeFecha(planRef, fecha) {
  const [y1, m1, d1] = planRef.inicio.split('-').map(Number);
  const [y2, m2, d2] = fecha.split('-').map(Number);
  const dias = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  return planRef.semana + Math.floor(dias / 7);
}

// ---------- ids de registro (únicos entre semanas) ----------
export const ids = {
  peso: (fecha) => `peso-${fecha}`,
  habitos: (fecha) => `habitos-${fecha}`,
  dia: (fecha) => `dia-${fecha}`,
  sesion: (sem, sid) => `sesion-${sem}-${sid}`,
  ejercicio: (sem, sid, eid) => `ej-${sem}-${sid}-${eid}`,
  carrera: (sem, sid, cid) => `car-${sem}-${sid}-${cid}`,
  estacion: (sem, sid, eid) => `est-${sem}-${sid}-${eid}`,
  circuito: (sem, sid, cid) => `cir-${sem}-${sid}-${cid}`,
  cierre: (sem) => `cierre-${sem}`,
};

// ---------- calendario real de la semana ----------
const DIAS_CLAVE = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];
const masDias = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * Qué sesión toca cada día, teniendo en cuenta lo que ha pasado en la semana (día a día, en orden):
 * - «Hoy no entreno» (o elegir «Descanso») en un día con sesión: esa sesión y las siguientes se mueven
 *   un día, ocupando el siguiente día de descanso. Si ya no queda ninguno, la última sesión no cabe.
 * - «Cambiar sesión» a mano: la elegida se pone ese día y la que tocaba ocupa su sitio (se intercambian).
 * reg(id) devuelve el registro con ese id (o null).
 * Devuelve { porFecha: Map(fecha → id de sesión | null), movidas: [fechas sin entrenar que movieron sesiones], noCaben: [ids] }
 */
export function calendarioEfectivo(plan, reg) {
  const fechas = DIAS_CLAVE.map((_, i) => masDias(plan.inicio, i));
  const arr = DIAS_CLAVE.map((k) => plan.calendario[k] || null);
  const movidas = [];
  let noCaben = [];
  fechas.forEach((f, i) => {
    const d = reg(ids.dia(f));
    if (!d) return;
    const descanso = d.noEntreno || d.sesionId === '';
    if (descanso) {
      if (!arr[i]) return;
      movidas.push(f);
      const j = arr.findIndex((x, k) => k > i && x === null);
      if (j >= 0) arr.splice(j, 1);
      else {
        const sobra = arr.pop();
        if (sobra) noCaben.push(sobra);
      }
      arr.splice(i, 0, null);
    } else if (d.sesionId) {
      const elegida = d.sesionId;
      if (arr[i] === elegida) return;
      const desplazada = arr[i];
      const k = arr.findIndex((x, n) => n !== i && x === elegida);
      arr[i] = elegida;
      noCaben = noCaben.filter((x) => x !== elegida);
      if (k > i) arr[k] = desplazada; // se intercambian
      else {
        if (k >= 0) arr[k] = null; // estaba en un día ya pasado: ese día queda sin sesión
        if (desplazada) {
          // la que tocaba hoy pasa al siguiente día de descanso
          const j = arr.findIndex((x, n) => n > i && x === null);
          if (j >= 0) arr[j] = desplazada;
          else noCaben.push(desplazada);
        }
      }
    }
  });
  const porFecha = new Map(fechas.map((f, i) => [f, arr[i]]));
  return { porFecha, movidas, noCaben };
}

// ---------- carrera: fases del temporizador ----------

/**
 * Convierte un bloque de carrera en fases para el temporizador.
 * El último descanso antes de la vuelta a la calma se omite (se funde con ella).
 */
export function fasesCarrera(b) {
  const fases = [];
  if (b.calentamiento_s > 0) fases.push({ tipo: 'calentamiento', nombre: 'Calentamiento', dur: b.calentamiento_s });
  const totalReps = b.intervalos.reduce((a, iv) => a + iv.repeticiones, 0);
  let n = 0;
  b.intervalos.forEach((iv, gi) => {
    for (let r = 1; r <= iv.repeticiones; r++) {
      n++;
      fases.push({ tipo: 'trabajo', nombre: iv.trabajo_texto || 'Trote', dur: iv.trabajo_s, rep: n, de: totalReps });
      const ultimo = gi === b.intervalos.length - 1 && r === iv.repeticiones;
      if (iv.descanso_s > 0 && !(ultimo && b.vuelta_calma_s > 0)) {
        fases.push({ tipo: 'descanso', nombre: iv.descanso_texto || 'Andar', dur: iv.descanso_s, rep: n, de: totalReps });
      }
    }
  });
  // Objetivo por distancia: el último tramo de trote no acaba por tiempo, sino cuando el reloj marca los km
  // (se cierra con «Ya llevo X km», que es un salto de fase). `previsto` es la duración estimada.
  if (b.distancia_km > 0) {
    const ult = fases.filter((f) => f.tipo === 'trabajo').pop();
    if (ult) Object.assign(ult, { abierta: true, objetivo_km: b.distancia_km, previsto: ult.dur, dur: Math.max(ult.dur * 3, 4 * 3600) });
  }
  if (b.vuelta_calma_s > 0) fases.push({ tipo: 'calma', nombre: 'Vuelta a la calma', dur: b.vuelta_calma_s });
  return fases;
}

/** Minutos de carrera (trabajo) previstos en un bloque. */
export const minutosCarreraPlan = (b) => b.intervalos.reduce((a, iv) => a + iv.repeticiones * iv.trabajo_s, 0) / 60;

/** "4×(4' trote suave + 1' andar)" */
export function esquemaCarrera(b) {
  const fm = (s) => (s % 60 ? `${Math.floor(s / 60)}'${String(s % 60).padStart(2, '0')}"` : `${s / 60}'`);
  return b.intervalos
    .map((iv) => {
      const t = `${fm(iv.trabajo_s)} ${(iv.trabajo_texto || 'trote').toLowerCase()}`;
      const d = iv.descanso_s > 0 ? ` + ${fm(iv.descanso_s)} ${(iv.descanso_texto || 'andar').toLowerCase()}` : '';
      return iv.repeticiones > 1 ? `${iv.repeticiones}×(${t}${d})` : `${t}${d}`;
    })
    .join(' · ');
}

/**
 * Estado del temporizador de intervalos calculado con marcas de tiempo (no ticks).
 * est = {inicio, pausadoEn|null, pausaTotal, saltos: {idx: ms}}
 */
export function calcularTemporizador(fases, est, ahora) {
  const saltado = Object.values(est.saltos || {}).reduce((a, b) => a + b, 0);
  const pausaViva = est.pausadoEn ? ahora - est.pausadoEn : 0;
  const t = Math.max(0, ahora - est.inicio - est.pausaTotal - pausaViva + saltado); // ms efectivos
  let acum = 0;
  let idx = fases.length;
  for (let i = 0; i < fases.length; i++) {
    const fin = acum + fases[i].dur * 1000;
    if (t < fin) {
      idx = i;
      break;
    }
    acum = fin;
  }
  const total = fases.reduce((a, f) => a + f.dur * 1000, 0);
  // Tiempo realmente corrido: parte transcurrida de cada fase de trabajo menos lo saltado.
  let corrido = 0;
  let ini = 0;
  fases.forEach((f, i) => {
    const fin = ini + f.dur * 1000;
    if (f.tipo === 'trabajo') {
      const hecho = Math.max(0, Math.min(t, fin) - ini) - ((est.saltos || {})[i] || 0);
      corrido += Math.max(0, hecho);
    }
    ini = fin;
  });
  const terminado = idx >= fases.length;
  return {
    idx,
    fase: terminado ? null : fases[idx],
    siguiente: fases[idx + 1] || null,
    restanteMs: terminado ? 0 : acum + fases[idx].dur * 1000 - t,
    transcurridoMs: Math.min(t, total),
    totalMs: total,
    corridoMs: corrido,
    terminado,
    pausado: Boolean(est.pausadoEn),
  };
}
