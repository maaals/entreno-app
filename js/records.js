// Récords personales y 1RM estimado. Sin DOM ni almacenamiento: recibe los datos como argumentos.

/** 1RM estimado (Epley). Con más de 15 repeticiones la fórmula exagera: se topa en 15. */
export function e1rm(peso, reps) {
  if (!(peso > 0) || !(reps > 0)) return null;
  const r = Math.min(reps, 15);
  return r === 1 ? peso : Math.round(peso * (1 + r / 30) * 10) / 10;
}

/**
 * Mejor marca de unas series hechas, según la medida del ejercicio:
 * peso_reps → 1RM estimado · reps → repeticiones de la mejor serie · segundos → la serie más larga.
 */
export function marca(medida, series) {
  const hechas = (series || []).filter((s) => s.hecho);
  let mejor = null;
  for (const s of hechas) {
    const v = medida === 'segundos' ? s.segundos : medida === 'reps' ? s.reps : e1rm(s.peso, s.reps);
    if (v != null && v > 0 && (mejor == null || v > mejor)) mejor = v;
  }
  return mejor;
}

/** Marca de una semana del historial inicial: [peso, series, reps o segundos]. */
function marcaHistorial(medida, v) {
  if (!v) return null;
  const [peso, , reps] = v;
  if (medida === 'peso_reps') return e1rm(peso, reps);
  return reps > 0 ? reps : null;
}

/**
 * Mejor marca anterior a una semana (historial inicial + registros de la app).
 * @returns {{valor: number, semana: number}|null}
 */
export function mejorAnterior({ id, medida, semana, regs, hist }) {
  let mejor = null;
  const prueba = (valor, n) => {
    if (valor != null && (!mejor || valor > mejor.valor)) mejor = { valor, semana: n };
  };
  for (const s of (hist && hist.semanas) || []) {
    if (s.semana < semana) prueba(marcaHistorial(medida, s.ejercicios && s.ejercicios[id]), s.semana);
  }
  for (const r of regs || []) {
    if (r.tipo !== 'ejercicio' || r.ejercicioId !== id || r.semana >= semana || r.cambio || r.saltado) continue;
    prueba(marca(medida, r.series), r.semana);
  }
  return mejor;
}

/**
 * ¿Las series de hoy baten la mejor marca anterior?
 * @returns {{valor, antes, semanaAntes}|null}  null si no hay récord (o no había marca previa con la que comparar).
 */
export function recordDe({ id, medida, semana, series, regs, hist }) {
  const hoy = marca(medida, series);
  if (hoy == null) return null;
  const antes = mejorAnterior({ id, medida, semana, regs, hist });
  if (!antes || hoy <= antes.valor) return null;
  return { valor: hoy, antes: antes.valor, semanaAntes: antes.semana };
}

/** «1RM est. 37,3 kg», «12 reps», «60 s» */
export function textoMarca(medida, valor, unidad = 'kg') {
  const n = String(Math.round(valor * 10) / 10).replace('.', ',');
  if (medida === 'segundos') return `${n} s`;
  if (medida === 'reps') return `${n} reps`;
  return `1RM est. ${n} ${unidad.split(' ')[0]}`;
}

/** 1RM estimado por semana de un ejercicio con peso: [{x: semana, y}] */
export function e1rmPorSemana({ id, regs, hist }) {
  const m = new Map();
  const pon = (n, v) => {
    if (v != null && v > (m.get(n) || 0)) m.set(n, v);
  };
  for (const s of (hist && hist.semanas) || []) pon(s.semana, marcaHistorial('peso_reps', s.ejercicios && s.ejercicios[id]));
  for (const r of regs || []) {
    if (r.tipo !== 'ejercicio' || r.ejercicioId !== id || r.cambio || r.saltado) continue;
    pon(r.semana, marca('peso_reps', r.series));
  }
  return [...m].sort((a, b) => a[0] - b[0]).map(([x, y]) => ({ x, y }));
}
