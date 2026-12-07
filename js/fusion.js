// Fusión de registros entre dispositivos: por id, gana el updatedAt más reciente.
// Un registro nunca se elimina en una fusión: si solo existe en un lado, se conserva.

const t = (r) => {
  const n = Date.parse(r && r.updatedAt);
  return Number.isFinite(n) ? n : 0;
};

/**
 * @returns {{fusion: object[], ganaRemoto: object[], ganaLocal: object[]}}
 *   fusion: lista final ordenada por id
 *   ganaRemoto: registros remotos que hay que guardar en local
 *   ganaLocal: registros locales más nuevos (o que faltan) en remoto
 */
export function fusionar(locales, remotos) {
  const mapa = new Map();
  const ganaRemoto = [];
  const ganaLocal = [];
  const rem = new Map(remotos.map((r) => [r.id, r]));

  for (const l of locales) mapa.set(l.id, l);
  for (const [id, r] of rem) {
    const l = mapa.get(id);
    if (!l) {
      mapa.set(id, r);
      ganaRemoto.push(r);
    } else if (t(r) > t(l)) {
      mapa.set(id, r);
      ganaRemoto.push(r);
    } else if (t(l) > t(r)) {
      ganaLocal.push(l);
    } else if (JSON.stringify(l) !== JSON.stringify(r)) {
      // Mismo instante y distinto contenido (muy raro): desempate determinista.
      const gana = JSON.stringify(l) > JSON.stringify(r) ? l : r;
      mapa.set(id, gana);
      (gana === r ? ganaRemoto : ganaLocal).push(gana);
    }
  }
  for (const l of locales) if (!rem.has(l.id)) ganaLocal.push(l);

  const fusion = [...mapa.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { fusion, ganaRemoto, ganaLocal };
}

/** Serializa el archivo de registros de una semana (estable y legible). */
export function serializarSemana(semana, registros) {
  const lista = [...registros].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return JSON.stringify({ version: 1, semana, registros: lista }, null, 1) + '\n';
}
