#!/usr/bin/env node
// Valida planes semanales (semana-XX.json) y dieta.json con el mismo validador
// que usa la app.
//
// Uso:
//   node scripts/validar-plan.mjs <archivo.json> [más archivos…] [--catalogo historial.json]
//
// Sin --catalogo, busca ../entreno-datos/historial/historial-inicial.json (al lado
// de entreno-app) para avisar de ejercicios con id nuevo.
// Sale con código 0 si todo es válido y 1 si hay algún error.

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validarPlan, validarDieta, parsearJSON, detectarTipo } from '../js/validador.js';

const aqui = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
  console.log('Uso: node scripts/validar-plan.mjs <archivo.json> [más archivos…] [--catalogo historial.json]');
  process.exit(args.length === 0 ? 1 : 0);
}

let rutaCatalogo = null;
const archivos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--catalogo') rutaCatalogo = args[++i];
  else archivos.push(args[i]);
}

let catalogo = null;
const candidato = rutaCatalogo || resolve(aqui, '..', '..', 'entreno-datos', 'historial', 'historial-inicial.json');
if (existsSync(candidato)) {
  const r = parsearJSON(readFileSync(candidato, 'utf8'));
  if (r.ok && r.datos && r.datos.catalogo) catalogo = r.datos.catalogo;
} else if (rutaCatalogo) {
  console.error(`No encuentro el catálogo: ${rutaCatalogo}`);
  process.exit(1);
}

let fallos = 0;
for (const archivo of archivos) {
  const nombre = basename(archivo);
  console.log(`\n── ${nombre}`);
  if (!existsSync(archivo)) {
    console.log(`  ✖ No existe el archivo: ${archivo}`);
    fallos++;
    continue;
  }
  const p = parsearJSON(readFileSync(archivo, 'utf8'));
  if (!p.ok) {
    console.log(`  ✖ ${p.error}`);
    fallos++;
    continue;
  }
  const tipo = detectarTipo(p.datos);
  if (!tipo) {
    console.log('  ✖ No parece un plan semanal (falta "sesiones") ni una dieta (falta "menus").');
    fallos++;
    continue;
  }
  const r = tipo === 'plan' ? validarPlan(p.datos, { catalogo }) : validarDieta(p.datos);

  if (tipo === 'plan') {
    const m = /semana-(\d+)\.json$/i.exec(nombre);
    if (m && p.datos.semana !== undefined && Number(m[1]) !== p.datos.semana) {
      r.errores.push(`El nombre del archivo dice semana ${Number(m[1])} pero "semana" dentro del plan es ${p.datos.semana}`);
      r.ok = false;
    }
  }

  for (const e of r.errores) console.log(`  ✖ ${e}`);
  for (const a of r.avisos) console.log(`  ⚠ ${a}`);
  if (r.ok) {
    const desc = tipo === 'plan'
      ? `plan de la semana ${p.datos.semana} (${p.datos.inicio} → ${p.datos.fin}), ${p.datos.sesiones.length} sesiones`
      : `dieta con ${p.datos.fases.length} fases y ${p.datos.menus.lista.length} menús`;
    console.log(`  ✔ Válido: ${desc}${r.avisos.length ? ` · ${r.avisos.length} aviso(s)` : ''}`);
  } else {
    console.log(`  → ${r.errores.length} error(es). No se puede usar este archivo.`);
    fallos++;
  }
}

if (!catalogo) console.log('\n(Sin catálogo de ejercicios: no se comprueban ids nuevos.)');
process.exit(fallos ? 1 : 0);
