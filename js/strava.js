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

const minutosDia = (hhmm) => {
  const [hh, mm] = String(hhmm || '').split(':').map(Number);
  return Number.isFinite(hh) ? hh * 60 + (mm || 0) : null;
};
const ORDEN_TIPOS = {
  fuerza: [/WeightTraining/, /Workout|Crossfit|HighIntensity/],
  hyrox: [/Workout|Crossfit|HighIntensity/, /WeightTraining/],
};

/**
 * La actividad del reloj (no carrera ni caminata) que corresponde a una sesión: la del tipo que toca
 * (pesas → fuerza; Hyrox → entrenamiento) y, si hay varias, la que acabó más cerca de cuando se terminó
 * la sesión en la app (o la más larga). Las demás quedan para «Otras actividades».
 */
export function actividadDeSesion(lista, { fecha, clase, terminadaEn }) {
  const orden = ORDEN_TIPOS[clase];
  if (!orden || !fecha) return null;
  const delDia = lista.filter((a) => a.fecha === fecha && !esCarrera(a));
  let fin = null;
  if (terminadaEn) {
    const d = new Date(terminadaEn);
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (local === fecha) fin = d.getHours() * 60 + d.getMinutes();
  }
  for (const re of orden) {
    let c = delDia.filter((a) => re.test(a.tipo));
    if (c.some((a) => a.tiempo_mov_s >= 300)) c = c.filter((a) => a.tiempo_mov_s >= 300); // fuera arranques en falso
    if (!c.length) continue;
    if (fin != null) {
      const lejos = (a) => {
        const ini = minutosDia(a.hora);
        return ini == null ? Infinity : Math.abs(ini + (a.tiempo_total_s || a.tiempo_mov_s) / 60 - fin);
      };
      return [...c].sort((x, y) => lejos(x) - lejos(y))[0];
    }
    return [...c].sort((x, y) => y.tiempo_mov_s - x.tiempo_mov_s)[0];
  }
  return null;
}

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
