// Doble progresión (sección 7 del contrato con el coach). Sin dependencias del DOM.

const fmt = (n) => String(Math.round(n * 100) / 100).replace('.', ',');

/** Peso usado: el más repetido entre las series hechas (empate → el mayor). */
export function pesoUsado(series) {
  const cuenta = new Map();
  for (const s of series) if (s.peso !== null && s.peso !== undefined) cuenta.set(s.peso, (cuenta.get(s.peso) || 0) + 1);
  let mejor = null;
  let n = 0;
  for (const [p, c] of cuenta) if (c > n || (c === n && p > mejor)) [mejor, n] = [p, c];
  return mejor;
}

/** Cómo progresa un ejercicio sin peso: "lastre" o "reps" (campo opcional `progresion` del plan). */
export const progresionDe = (ej) => ej.progresion || (ej.id === 'dominadas' ? 'lastre' : 'reps');

/**
 * @param ej ejercicio normalizado del plan
 * @param series [{peso, reps, segundos, hecho}]
 * @returns {{tipo: 'SUBE'|'AJUSTE'|'EN RANGO', texto: string, siguiente?: number}|null}
 *          null si no hay series hechas.
 */
export function sugerencia(ej, series) {
  const hechas = (series || []).filter((s) => s.hecho);
  if (!hechas.length) return null;

  if (ej.medida === 'segundos') {
    const obj = ej.segundos;
    if (hechas.every((s) => (s.segundos ?? 0) >= obj)) return { tipo: 'SUBE', texto: 'Sube 5-10 s', corto: '+5-10 s' };
    return { tipo: 'EN RANGO', texto: `Mantén ${obj} s y completa todas las series` };
  }

  const reps = hechas.map((s) => s.reps ?? 0);
  const conPeso = ej.medida === 'peso_reps' || (ej.peso !== undefined && ej.peso !== null && ej.peso > 0);
  const peso = conPeso ? pesoUsado(hechas) ?? ej.peso ?? 0 : null;
  const inc = ej.incremento ?? 2.5;
  const u = ej.unidad || 'kg';

  if (reps.every((r) => r >= ej.reps_max)) {
    if (!conPeso || peso === null) {
      // Sin peso: solo las dominadas (o lo que el coach marque con progresion: "lastre") pasan a lastre.
      if (progresionDe(ej) === 'lastre') return { tipo: 'SUBE', texto: 'Llegaste al tope. Añade lastre (2,5 kg)', corto: 'lastre 2,5' };
      return { tipo: 'SUBE', texto: 'Llegaste al tope. Próxima semana: +2 repeticiones', corto: '+2 reps' };
    }
    const sig = Math.round((peso + inc) * 100) / 100;
    return { tipo: 'SUBE', texto: `Llegaste al tope. Próxima semana: ${fmt(sig)} ${u}`, siguiente: sig, corto: fmt(sig) };
  }
  if (reps.some((r) => r < ej.reps_min)) {
    if (!conPeso || peso === null) {
      return { tipo: 'AJUSTE', texto: `Por debajo del rango. Busca ${ej.reps_min} repeticiones en todas las series` };
    }
    const baja = Math.max(0, Math.round((peso - inc) * 100) / 100);
    return { tipo: 'AJUSTE', texto: `Por debajo del rango. Mantén ${fmt(peso)} ${u} y busca ${ej.reps_min}, o baja a ${fmt(baja)} ${u}` };
  }
  return { tipo: 'EN RANGO', texto: 'Mismo peso; intenta sumar repeticiones' };
}
