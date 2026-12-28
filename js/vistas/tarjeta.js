// Tarjeta de fin de sesión: lo hecho en cifras, récords y comparación con la semana anterior.
// Se puede guardar como imagen (se genera en el propio móvil; no se sube a ningún sitio).
import * as D from '../datos.js';
import { h, fmtNum, mmss, fmtFechaLarga } from '../util.js';
import { ids, ejerciciosDeSesion } from '../plan.js';
import { dialogo, toast } from '../ui.js';
import { recordDe, textoMarca } from '../records.js';
import { actividadDeSesion, carreraDe } from '../strava.js';

const volumen = (series) => (series || []).filter((s) => s.hecho && s.peso > 0 && s.reps > 0).reduce((t, s) => t + s.peso * s.reps, 0);

/** Cifras de una sesión a partir de sus registros. */
export function datosSesion(ctx) {
  const { plan, sesion, semana } = ctx;
  const regSes = D.registro(ids.sesion(semana, sesion.id)) || {};
  const fecha = regSes.fecha || ctx.fecha;
  const regs = D.todosRegistros();
  const hist = D.getHistorial();
  const ejercicios = ejerciciosDeSesion(sesion);

  let ejHechos = 0;
  let series = 0;
  let vol = 0;
  const records = [];
  const hechosHoy = []; // para comparar el volumen solo con lo que se ha hecho hoy
  for (const ej of ejercicios) {
    const r = D.registro(ids.ejercicio(semana, sesion.id, ej.id));
    const hechas = ((r && r.series) || []).filter((s) => s.hecho);
    if (!hechas.length || (r && r.saltado)) continue;
    ejHechos++;
    series += hechas.length;
    vol += volumen(hechas);
    if (r.cambio) continue;
    hechosHoy.push(ej);
    const rec = recordDe({ id: ej.id, medida: ej.medida, semana, series: hechas, regs, hist });
    if (rec) records.push({ nombre: ej.nombre.replace(/\s*\([^)]*\)\s*$/, '').replace(/^Core · /, ''), texto: textoMarca(ej.medida, rec.valor, ej.unidad) });
  }

  // Mismo conjunto de ejercicios en la semana anterior más reciente que no fuera de descarga
  let volAntes = null;
  if (vol > 0 && plan.tipo !== 'descarga') {
    for (let n = semana - 1; n >= semana - 3 && volAntes == null; n--) {
      if ((D.plan(n) || {}).tipo === 'descarga') continue;
      const v = hechosHoy.reduce((t, ej) => {
        const r = regs.find((x) => x.tipo === 'ejercicio' && x.semana === n && x.ejercicioId === ej.id && !x.cambio && !x.saltado);
        return t + (r ? volumen(r.series) : 0);
      }, 0);
      if (v > 0) volAntes = v;
    }
  }

  // Duración: de la primera serie al «Terminar sesión»; si no se sabe, la actividad del reloj
  const strava = D.stravaDeFecha(fecha);
  let duracionMin = null;
  if (regSes.empezadaEn && regSes.terminadaEn) {
    const m = (new Date(regSes.terminadaEn) - new Date(regSes.empezadaEn)) / 60000;
    if (m >= 5 && m <= 300) duracionMin = Math.round(m);
  }
  if (duracionMin == null) {
    const clase = ejercicios.length ? 'fuerza' : sesion.bloques.some((b) => b.tipo === 'circuito' || b.tipo === 'estaciones') ? 'hyrox' : null;
    const a = actividadDeSesion(strava, { fecha, clase, terminadaEn: regSes.terminadaEn });
    if (a) duracionMin = Math.round(a.tiempo_mov_s / 60);
  }

  // Carrera y circuitos
  let km = 0;
  let minCarrera = 0;
  let circuitoS = 0;
  for (const b of sesion.bloques) {
    if (b.tipo === 'carrera') {
      const r = D.registro(ids.carrera(semana, sesion.id, b.id));
      if (!r || r.completado === 'no') continue;
      const a = carreraDe(strava, r.fecha || fecha);
      km += a ? a.distancia_km : r.distancia_km || 0;
      minCarrera += r.minutos || 0;
    } else if (b.tipo === 'circuito') {
      const r = D.registro(ids.circuito(semana, sesion.id, b.id)) || {};
      circuitoS += (r.rondas || []).length ? r.rondas.reduce((t, x) => t + x, 0) : r.total || 0;
    }
  }

  const cifras = [];
  if (duracionMin != null) cifras.push({ valor: duracionMin >= 60 ? `${Math.floor(duracionMin / 60)} h ${String(duracionMin % 60).padStart(2, '0')}` : `${duracionMin} min`, texto: 'duración' });
  if (ejercicios.length) cifras.push({ valor: `${ejHechos}/${ejercicios.length}`, texto: 'ejercicios' }, { valor: String(series), texto: 'series' });
  if (vol > 0) {
    const dif = volAntes ? Math.round(((vol - volAntes) / volAntes) * 100) : null;
    cifras.push({ valor: `${Math.round(vol).toLocaleString('es-ES')} kg`, texto: dif == null ? 'volumen movido' : `volumen · ${dif >= 0 ? '+' : ''}${dif} % vs. anterior` });
  }
  if (km > 0) cifras.push({ valor: `${fmtNum(km, 2)} km`, texto: 'corriendo' });
  else if (minCarrera > 0) cifras.push({ valor: `${minCarrera} min`, texto: 'corriendo' });
  if (circuitoS > 0) cifras.push({ valor: mmss(circuitoS), texto: 'circuitos' });
  if (regSes.espalda && regSes.espalda.nivel != null) cifras.push({ valor: `${regSes.espalda.nivel}/10`, texto: 'espalda' });

  return {
    id: sesion.id,
    titulo: sesion.nombre,
    sub: `Semana ${semana} · ${sesion.id} · ${fmtFechaLarga(fecha)}`,
    fecha,
    parcial: regSes.estado === 'parcial',
    cifras,
    records,
  };
}

/** Dibuja la tarjeta en un lienzo de 1080 × 1350 (formato vertical para compartir). */
export function dibujar(d) {
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  const F = '-apple-system, "SF Pro Display", "Segoe UI", Roboto, Arial, sans-serif';
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0f1216');
  g.addColorStop(1, '#16233a');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.fillStyle = '#4c9bff';
  x.fillRect(80, 96, 96, 10);

  x.fillStyle = '#9aa4b1';
  x.font = `700 34px ${F}`;
  x.fillText('ENTRENO', 80, 170);
  x.fillStyle = '#eef1f5';
  x.font = `900 96px ${F}`;
  // título en una o dos líneas
  const palabras = d.titulo.split(' ');
  const lineas = [''];
  for (const p of palabras) {
    const prueba = `${lineas[lineas.length - 1]} ${p}`.trim();
    if (x.measureText(prueba).width > W - 160 && lineas[lineas.length - 1]) lineas.push(p);
    else lineas[lineas.length - 1] = prueba;
  }
  let y = 290;
  for (const l of lineas.slice(0, 2)) {
    x.fillText(l, 80, y);
    y += 104;
  }
  x.fillStyle = '#9aa4b1';
  x.font = `600 38px ${F}`;
  x.fillText(d.sub + (d.parcial ? ' · parcial' : ''), 80, y - 30);

  // cifras en rejilla de 2 columnas
  y += 40;
  const col = (W - 160 - 40) / 2;
  d.cifras.slice(0, 6).forEach((cf, i) => {
    const cx = 80 + (i % 2) * (col + 40);
    const cy = y + Math.floor(i / 2) * 210;
    x.fillStyle = 'rgba(255,255,255,0.06)';
    x.beginPath();
    x.roundRect(cx, cy, col, 180, 28);
    x.fill();
    x.fillStyle = '#eef1f5';
    x.font = `800 72px ${F}`;
    x.fillText(cf.valor, cx + 32, cy + 96);
    x.fillStyle = '#9aa4b1';
    x.font = `600 30px ${F}`;
    x.fillText(cf.texto, cx + 32, cy + 146);
  });
  y += Math.ceil(Math.min(6, d.cifras.length) / 2) * 210 + 30;

  if (d.records.length) {
    x.fillStyle = '#f2b33d';
    x.font = `800 40px ${F}`;
    x.fillText(`🏆 ${d.records.length === 1 ? 'Récord' : `${d.records.length} récords`}`, 80, y + 20);
    x.font = `600 36px ${F}`;
    d.records.slice(0, 4).forEach((r, i) => {
      x.fillStyle = '#eef1f5';
      let nombre = r.nombre;
      while (x.measureText(`${nombre} · ${r.texto}`).width > W - 160 && nombre.length > 8) nombre = `${nombre.slice(0, -2).trimEnd()}…`;
      x.fillText(`${nombre} · ${r.texto}`, 80, y + 80 + i * 54);
    });
  }
  return c;
}

async function guardarImagen(d) {
  try {
    const lienzo = dibujar(d);
    const blob = await new Promise((ok) => lienzo.toBlob(ok, 'image/png'));
    const archivo = new File([blob], `entreno-${d.id}-${d.fecha}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
      await navigator.share({ files: [archivo] });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: archivo.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) {
    if (e && e.name !== 'AbortError') toast('No se pudo crear la imagen', 'aviso');
  }
}

export function mostrarTarjetaSesion(ctx) {
  const d = datosSesion(ctx);
  const tarjeta = h('div', { class: 'tarjeta-sesion' },
    h('p', { class: 'ts-sub' }, d.sub + (d.parcial ? ' · parcial' : '')),
    h('h3', null, d.titulo),
    h('div', { class: 'ts-cifras' }, d.cifras.map((c) => h('div', { class: 'ts-cifra' }, h('strong', null, c.valor), h('span', null, c.texto)))),
    d.records.length
      ? h('div', { class: 'ts-records' },
          h('p', { class: 'ts-records-cab' }, `🏆 ${d.records.length === 1 ? 'Récord' : `${d.records.length} récords`}`),
          h('ul', null, d.records.map((r) => h('li', null, h('strong', null, r.nombre), ` · ${r.texto}`))))
      : null
  );
  return dialogo({
    titulo: d.parcial ? 'Sesión guardada' : '¡Sesión terminada!',
    contenido: tarjeta,
    clase: 'dialogo-tarjeta',
    botones: [
      { texto: 'Guardar imagen', validar: () => { guardarImagen(d); return false; } },
      { texto: 'Cerrar', clase: 'primario', valor: true },
    ],
  });
}
