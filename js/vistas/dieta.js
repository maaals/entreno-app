// Pantalla Dieta: fase y objetivos, menús con el de hoy resaltado, intercambios y reglas.
import * as D from '../datos.js';
import { h, hoyISO, claveDia, fmtNum, fmtFechaCorta, nombreDiaClave } from '../util.js';
import { plegable } from '../ui.js';
import { navegar } from '../app.js';

let menuSel = null;

export function vistaDieta(cont) {
  const dieta = D.getDieta();
  const plan = D.planDeFecha(hoyISO()) || D.getPlanActual();
  if (!dieta && !plan) {
    cont.replaceChildren(h('div', { class: 'vacio' }, h('h2', null, 'Aún no hay dieta'), h('p', null, 'Se carga desde GitHub con el plan, o impórtala en Ajustes.'),
      h('button', { type: 'button', class: 'btn primario', onclick: () => navegar('ajustes') }, 'Ir a Ajustes')));
    return;
  }
  cont.replaceChildren(h('div', { class: 'dieta' },
    h('h1', null, 'Dieta'),
    h('div', { class: 'dieta-rejilla' },
      h('div', null, fase(dieta, plan), dieta ? menus(dieta) : null),
      dieta ? h('div', null, intercambios(dieta), reglas(dieta)) : null
    )
  ));
}

function fase(dieta, plan) {
  const hoy = hoyISO();
  const f = dieta && (dieta.fases || []).find((x) => hoy >= x.desde && hoy <= x.hasta);
  const sig = dieta && (dieta.fases || []).find((x) => x.desde > hoy);
  const d = plan && plan.dieta;
  const macro = (n, u, t) => h('div', { class: 'macro' }, h('strong', null, n == null ? '—' : fmtNum(n, 0)), h('span', null, u), h('small', null, t));
  return h('section', { class: 'tarjeta' },
    h('p', { class: 'lbl' }, d ? `Semana ${plan.semana}` : 'Fase actual'),
    h('h2', null, d ? d.fase : f ? f.nombre : '—'),
    d ? h('div', { class: 'macros' },
      macro(d.kcal, 'kcal', 'Energía'),
      macro(d.proteina_g, 'g', 'Proteína'),
      macro(d.carbohidratos_g, 'g', 'Carbohidratos'),
      macro(d.grasas_g, 'g', 'Grasas')) : null,
    d && d.notas && d.notas.length ? h('ul', { class: 'notas' }, d.notas.map((n) => h('li', null, n))) : null,
    f && f.descripcion ? h('p', { class: 'ayuda' }, h('strong', null, `${f.nombre}: `), f.descripcion) : null,
    sig ? h('p', { class: 'ayuda' }, `Siguiente fase: ${sig.nombre}, desde el ${fmtFechaCorta(sig.desde)}.`) : null
  );
}

function menus(dieta) {
  const m = dieta.menus;
  if (!m || !m.lista) return null;
  const hoyId = m.rotacion ? m.rotacion[claveDia(hoyISO())] : null;
  if (!menuSel || !m.lista.find((x) => x.id === menuSel)) menuSel = hoyId || m.lista[0].id;
  const cuerpo = h('div');
  const pestañas = h('div', { class: 'segmentado', role: 'tablist', 'aria-label': 'Menús' });

  const pintar = () => {
    pestañas.querySelectorAll('button').forEach((b) => {
      const act = b.dataset.id === menuSel;
      b.classList.toggle('activo', act);
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    const menu = m.lista.find((x) => x.id === menuSel);
    const dias = Object.entries(m.rotacion || {}).filter(([, v]) => v === menu.id).map(([k]) => nombreDiaClave(k));
    cuerpo.replaceChildren(
      h('p', { class: 'menu-resumen' }, menu.resumen || '', dias.length ? h('span', { class: 'lbl' }, ` · ${dias.join(', ')}`) : null),
      h('ol', { class: 'tomas' }, menu.tomas.map((t) =>
        h('li', null,
          h('span', { class: 'toma-hora' }, t.hora || ''),
          h('div', null, h('strong', null, t.nombre), t.creatina ? h('span', { class: 'etq etq-lastre' }, '+ creatina') : null, h('p', null, t.texto))
        ))),
      m.nota_horarios ? h('p', { class: 'ayuda' }, m.nota_horarios) : null
    );
  };
  for (const x of m.lista) {
    pestañas.append(h('button', { type: 'button', role: 'tab', dataset: { id: x.id }, onclick: () => { menuSel = x.id; pintar(); } },
      `Menú ${x.id}`, x.id === hoyId ? h('small', { class: 'hoy-marca' }, ' · hoy') : null));
  }
  pintar();
  return h('section', { class: 'tarjeta' }, h('h2', null, 'Menús'), pestañas, cuerpo,
    m.verdura_alternativas && m.verdura_alternativas.length
      ? plegable('Si no te apetece verdura', h('ul', { class: 'notas' }, m.verdura_alternativas.map((v) => h('li', null, v))))
      : null);
}

const normal = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function intercambios(dieta) {
  if (!dieta.intercambios) return null;
  const lista = h('div');
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscar alimento (p. ej. pavo, arroz)', 'aria-label': 'Buscar en intercambios', oninput: () => pintar() });
  const pintar = () => {
    const q = normal(buscar.value.trim());
    const grupos = dieta.intercambios.map((g) => ({ ...g, items: g.items.filter((i) => !q || normal(i.alimento).includes(q) || normal(i.nota || '').includes(q)) })).filter((g) => g.items.length);
    lista.replaceChildren(...(grupos.length ? grupos.map((g) =>
      h('div', { class: 'grupo-intercambio' },
        h('h3', null, g.grupo, h('small', null, ` · ${g.racion}`)),
        h('table', { class: 'tabla' }, h('tbody', null, g.items.map((i) =>
          h('tr', null, h('td', null, i.alimento, i.nota ? h('small', null, i.nota) : null), h('td', { class: 'num-col' }, i.cantidad))))))
    ) : [h('p', { class: 'ayuda' }, 'No hay ningún alimento con ese nombre.')]));
  };
  pintar();
  return h('section', { class: 'tarjeta' }, h('h2', null, 'Intercambios'), h('p', { class: 'ayuda' }, 'Cambia un alimento por otro del mismo grupo en la cantidad indicada.'), buscar, lista);
}

function reglas(dieta) {
  return h('section', { class: 'tarjeta' },
    dieta.reglas ? plegable('Reglas', h('ul', { class: 'notas' }, dieta.reglas.map((r) => h('li', null, r))), { abierto: true }) : null,
    dieta.equivalencias ? plegable('Equivalencias', h('ul', { class: 'notas' }, dieta.equivalencias.map((e) => h('li', null, e.texto || e)))) : null,
    dieta.alimentos_habituales ? plegable('Alimentos habituales', h('table', { class: 'tabla' },
      h('thead', null, h('tr', null, h('th', null, 'Alimento'), h('th', { class: 'num-col' }, 'kcal'), h('th', { class: 'num-col' }, 'P'), h('th', { class: 'num-col' }, 'C'), h('th', { class: 'num-col' }, 'G'))),
      h('tbody', null, dieta.alimentos_habituales.map((a) => h('tr', null,
        h('td', null, a.alimento, a.nota ? h('small', null, a.nota) : null),
        h('td', { class: 'num-col' }, fmtNum(a.kcal)), h('td', { class: 'num-col' }, fmtNum(a.proteina_g)),
        h('td', { class: 'num-col' }, fmtNum(a.carbohidratos_g)), h('td', { class: 'num-col' }, fmtNum(a.grasas_g))))))) : null
  );
}
