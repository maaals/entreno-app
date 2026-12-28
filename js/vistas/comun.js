// Ayudas compartidas por los bloques de una sesión.
import * as D from '../datos.js';
import { ids } from '../plan.js';

/**
 * ctx de sesión: {plan, sesion, semana, fecha, refrescar()}
 * Marca la sesión como empezada (con su fecha) la primera vez que se registra algo.
 */
export async function tocarSesion(ctx) {
  const id = ids.sesion(ctx.semana, ctx.sesion.id);
  const r = D.registro(id);
  if (r && r.estado && r.estado !== 'no_hecha') return;
  await D.actualizar(id, { tipo: 'sesion', semana: ctx.semana, sesionId: ctx.sesion.id }, { fecha: ctx.fecha, estado: 'en_curso', motivo: null, empezadaEn: (r && r.empezadaEn) || new Date().toISOString() });
}

/** Guarda un registro de un bloque de la sesión y marca la sesión como empezada. */
export async function guardarEnSesion(ctx, id, base, cambios) {
  await D.actualizar(id, { semana: ctx.semana, sesionId: ctx.sesion.id, fecha: ctx.fecha, ...base }, cambios);
  await tocarSesion(ctx);
}
