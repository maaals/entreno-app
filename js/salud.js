// Datos de Salud del iPhone (sueño, pulso, VFC, pasos) que sube el atajo «Entreno Salud»
// a salud/AAAA-MM-DD-NNNN.json. Sin DOM ni almacenamiento: lo usan la app y el resumen.
//
// El atajo escribe todos los valores como texto tal cual los da Atajos (p. ej. "71,8", "8.432", vacío si no hay):
// {"version":1,"momento":"2026-12-08T22:30:05+01:00","fc_reposo":"58","fc_media":"71,8","fc_min":"49","fc_max":"143",
//  "vfc":"42","pasos":"8.432","sueno":"2026-12-07T23:41:00+01:00|2026-12-08T01:10:00+01:00|Básico|Mi Fitness;…"}
// «momento» es la Fecha actual en ISO 8601 (de ahí salen fecha y hora). También vale el formato anterior: "fecha" + "hora" (HHmm).
// Nombre del archivo: salud/AAAA-MM-DD-<número aleatorio o HHmm>.json (solo tiene que ser único).

export const NOMBRE_ARCHIVO = /^(\d{4}-\d{2}-\d{2})-([0-9A-Za-z]{1,12})\.json$/;

/** Número de un texto de Atajos: «71,8», «71.8», «58 lpm», «8.432» (si entero=true, los puntos son de miles). */
export function numero(v, { entero = false } = {}) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/\s/g, '');
  if (!s) return null;
  if (entero) s = s.replace(/[.,'](?=\d{3}(\D|$))/g, '');
  const m = /-?\d+(?:[.,]\d+)?/.exec(s);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const FASES = [
  ['profundo', /profund|deep/i],
  ['rem', /\brem\b/i],
  ['ligero', /b[aá]sic|core|liger|light/i],
  ['despierto', /despiert|awake|vigilia/i],
  ['cama', /en cama|in ?bed|acostad/i],
  ['dormido', /dormid|asleep|sin especificar|unspecified|sue[nñ]o/i],
];
const faseDe = (v) => (FASES.find(([, re]) => re.test(v || '')) || [null])[0];

/** Resume las muestras de sueño de una noche: fases en segundos, hora de dormirse y de despertarse. */
export function resumirSueno(texto) {
  if (!texto || typeof texto !== 'string') return null;
  const muestras = texto.split(/[;\n]+/).map((l) => l.split('|').map((x) => x.trim())).filter((p) => p.length >= 3)
    .map(([ini, fin, valor, origen]) => ({ ini: Date.parse(ini), fin: Date.parse(fin), fase: faseDe(valor), origen: origen || '' }))
    .filter((m) => Number.isFinite(m.ini) && Number.isFinite(m.fin) && m.fin > m.ini && m.fase);
  if (!muestras.length) return null;
  // Si hay varias fuentes (reloj e iPhone), me quedo con la que más sueño registra.
  const porOrigen = new Map();
  for (const m of muestras) {
    if (!porOrigen.has(m.origen)) porOrigen.set(m.origen, []);
    porOrigen.get(m.origen).push(m);
  }
  const dormidoDe = (l) => l.filter((m) => m.fase !== 'despierto' && m.fase !== 'cama').reduce((t, m) => t + (m.fin - m.ini), 0);
  const [origen, lista] = [...porOrigen].sort((a, b) => dormidoDe(b[1]) - dormidoDe(a[1]))[0];
  const seg = (fase) => Math.round(lista.filter((m) => m.fase === fase).reduce((t, m) => t + (m.fin - m.ini), 0) / 1000);
  const dormidas = lista.filter((m) => m.fase !== 'despierto' && m.fase !== 'cama');
  const base = dormidas.length ? dormidas : lista;
  const r = {
    profundo_s: seg('profundo'), rem_s: seg('rem'), ligero_s: seg('ligero'), sin_fase_s: seg('dormido'),
    despierto_s: seg('despierto'), cama_s: seg('cama'),
    inicio: new Date(Math.min(...base.map((m) => m.ini))).toISOString(),
    fin: new Date(Math.max(...base.map((m) => m.fin))).toISOString(),
    origen,
  };
  r.dormido_s = r.profundo_s + r.rem_s + r.ligero_s + r.sin_fase_s;
  if (!r.dormido_s && r.cama_s) r.dormido_s = r.cama_s; // solo «en cama»: es lo único que hay
  return r.dormido_s ? r : null;
}

/** Convierte un archivo del atajo en un registro del día. Devuelve null si no es válido. */
export function parsearSalud(texto, nombre = '') {
  let d;
  try {
    d = JSON.parse(texto);
  } catch {
    return null;
  }
  if (!d || typeof d !== 'object') return null;
  const m = NOMBRE_ARCHIVO.exec(nombre) || [];
  // «momento» = Fecha actual en ISO 8601 (hora local del iPhone): 2026-12-08T22:30:05+01:00
  const mo = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(d.momento || '').trim()) || [];
  const fecha = mo[1] || (/^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? d.fecha : m[1]);
  if (!fecha) return null;
  const hora = mo[2] ? `${mo[2]}${mo[3]}${mo[4] || '00'}`
    : `${String(d.hora || (/^\d{4}$/.test(m[2] || '') ? m[2] : '') || '').replace(/\D/g, '').padStart(4, '0').slice(0, 4)}00`;
  const redondo = (x) => (x == null ? null : Math.round(x));
  return {
    fecha,
    hora,
    fc_reposo: redondo(numero(d.fc_reposo)),
    fc_media: redondo(numero(d.fc_media)),
    fc_min: redondo(numero(d.fc_min)),
    fc_max: redondo(numero(d.fc_max)),
    vfc: redondo(numero(d.vfc)),
    pasos: redondo(numero(d.pasos, { entero: true })),
    sueno: resumirSueno(d.sueno),
  };
}

/** Junta dos lecturas del mismo día: la más tardía manda, pero no borra lo que la otra sí tenía. */
export function combinarSalud(a, b) {
  if (!a) return b;
  if (!b) return a;
  const [vieja, nueva] = a.hora <= b.hora ? [a, b] : [b, a];
  const out = { ...vieja };
  for (const [k, v] of Object.entries(nueva)) if (v != null) out[k] = v;
  return out;
}

/** «7 h 05 min» */
export function fmtHorasMin(s) {
  if (s == null) return '—';
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}
/** «23:41» en la hora local del dispositivo */
export const fmtHoraISO = (iso) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export const fmtMiles = (n) => (n == null ? '—' : Math.round(n).toLocaleString('es-ES', { useGrouping: true }));

/** «sueño 7 h 05 min · FC reposo 58 · VFC 42 ms · 8.432 pasos» */
export function lineaSalud(s) {
  const p = [];
  if (s.sueno) p.push(`sueño ${fmtHorasMin(s.sueno.dormido_s)}`);
  if (s.fc_reposo) p.push(`FC reposo ${s.fc_reposo}`);
  if (s.vfc) p.push(`VFC ${s.vfc} ms`);
  if (s.pasos) p.push(`${fmtMiles(s.pasos)} pasos`);
  return p.join(' · ');
}

/** Medias de una lista de días. hoy: sus pasos no cuentan (el día aún no ha acabado). */
export function mediasSalud(lista, { hoy = null } = {}) {
  const media = (vals) => (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
  const de = (f) => lista.map(f).filter((x) => x != null && x > 0);
  const conPasos = lista.filter((s) => s.fecha !== hoy);
  return {
    noches: de((s) => s.sueno && s.sueno.dormido_s).length,
    sueno_s: media(de((s) => s.sueno && s.sueno.dormido_s)),
    fc_reposo: media(de((s) => s.fc_reposo)),
    vfc: media(de((s) => s.vfc)),
    pasos: media(conPasos.map((s) => s.pasos).filter((x) => x > 0)),
    dias_pasos: conPasos.filter((s) => s.pasos > 0).length,
  };
}
