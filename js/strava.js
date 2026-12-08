// Formato de las actividades del reloj (Strava). Sin DOM ni almacenamiento: lo usan la app y el resumen.
import { fmtNum, mmss } from './util.js';

const TIPOS = {
  Run: 'Carrera', TrailRun: 'Carrera por montaña', VirtualRun: 'Carrera en cinta', Walk: 'Caminata', Hike: 'Senderismo',
  WeightTraining: 'Fuerza', Workout: 'Entrenamiento', Crossfit: 'Crossfit', HighIntensityIntervalTraining: 'HIIT',
  Ride: 'Bici', VirtualRide: 'Bici estática', Rowing: 'Remo', Swim: 'Natación', Elliptical: 'Elíptica', StairStepper: 'Escaleras', Yoga: 'Yoga',
};
export const nombreTipo = (t) => TIPOS[t] || t;
export const esCarrera = (a) => /Run/.test(a.tipo);
export const fmtRitmo = (s) => (s ? `${mmss(s)} /km` : '—');
export function fmtDuracion(s) {
  if (s == null) return '—';
  const hh = Math.floor(s / 3600);
  return hh ? `${hh} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')} min` : mmss(s);
}

/** La carrera de un día (la más larga si hay varias). */
export const carreraDe = (lista, fecha) => lista.filter((a) => a.fecha === fecha && esCarrera(a)).sort((a, b) => b.distancia_km - a.distancia_km)[0] || null;

/** «3,95 km · 23:00 · 5:49 /km · FC 144/169» */
export function lineaActividad(a) {
  const p = [];
  if (a.distancia_km) p.push(`${fmtNum(a.distancia_km, 2)} km`);
  // carreras en mm:ss (es su tiempo); el resto en minutos
  p.push(esCarrera(a) || a.tiempo_mov_s >= 3600 ? fmtDuracion(a.tiempo_mov_s) : `${Math.round(a.tiempo_mov_s / 60)} min`);
  if (esCarrera(a) && a.ritmo_s_km) p.push(fmtRitmo(a.ritmo_s_km));
  if (a.fc_media) p.push(`FC ${a.fc_media}${a.fc_max ? `/${a.fc_max}` : ''}`);
  return p.join(' · ');
}
