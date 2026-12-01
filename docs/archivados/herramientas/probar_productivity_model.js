// Prueba de caracterización de productivityModel (app.js): el modelo de la matriz «Histórico de productividad por módulo y variedad» (filas por bloque con sus celdas por campaña, tramos de
// condición, ha, edades, promedios por columna, ACUMULADO, «Otros bloques del histórico», TOTAL, kg que dejan fuera los filtros de Condición y Breeder, vigentes). Guarda una «foto» (hash) de
// todo lo que devuelve en 27 combinaciones y la compara con docs/herramientas/fotos_productivity_model.json:
//   · filtros de Histórico (campañas, empresa, sector, módulo, variedad, condición, breeder, combinados y sin resultados);
//   · con y sin histórico de cosecha inventado (campañas 15/16 y 16/17, que el presupuesto no trae): un bloque del presupuesto con dos filas del archivo (se suman) y otro con t/ha y kg/planta
//     en cero, un bloque que solo existe en el histórico y filas de vivero y test (van a «Otros bloques»);
//   · con y sin fechas de siembra inventadas (una sembrada antes, otra después de la campaña).
// Se corre ANTES y DESPUÉS de tocar productivityModel. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_productivity_model.js')).text()); await probarProductivityModel()      // compara con el archivo
//   await fotosProductivityModel()                                                                                                  // solo calcula (para guardar un archivo nuevo)
//
// La misma preparación sirve para probar renderProductivity (lo que se dibuja de la matriz: encabezado, cuerpo, columnas, notas y globo): fotosRenderProductivity() / probarRenderProductivity()
// con docs/herramientas/fotos_render_productivity.json. Cada combinación se dibuja contraída y, en las más variadas, también con campañas abiertas («+»), con un Excel de detalle inventado
// (kg que cuadran y que no, bloque solo en el Excel, submódulos 13.1 y 13.2, condición distinta) y en la ventana ampliada (columnas de ancho fijo: depende del ancho de la ventana, usar 1600 px).
// Límites: depende del presupuesto estándar de archivos/ (si cambia, hay que recalcular con el código ANTERIOR al cambio). El reloj se congela en 28/10/2026 12:00 (la campaña «de hoy» sale de ahí).
// Los datos de histórico y de siembra son inventados: no prueban cómo se leen los archivos reales, solo lo que hace el modelo con ellos.
async function fotosProductivityModel() {
  if (window.__pmCorriendo) throw new Error('Ya hay una corrida de probar_productivity_model en marcha: espera a que termine.');
  window.__pmCorriendo = true;
  try { return await pmFotos('modelo'); } finally { window.__pmCorriendo = false; }
}

async function fotosRenderProductivity() {
  if (window.__pmCorriendo) throw new Error('Ya hay una corrida de probar_productivity_model en marcha: espera a que termine.');
  window.__pmCorriendo = true;
  try { return await pmFotos('pantalla'); } finally { window.__pmCorriendo = false; }
}

async function pmFotos(modo) {
  if (typeof rsCargaPresupuesto === 'undefined') (0, eval)(await (await fetch('/docs/herramientas/probar_render_sim.js', { cache: 'no-store' })).text());
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const canon = o => {
    const vistos = new WeakSet();
    return JSON.stringify(o, (k, v) => {
      if (typeof v === 'function') return '[fn]';
      if (typeof v === 'number') return +v.toFixed(6);
      if (v instanceof Map) return { __map: [...v] };
      if (v instanceof Set) return { __set: [...v] };
      if (v && typeof v === 'object') { if (vistos.has(v)) return '[ref]'; vistos.add(v); }
      return v;
    });
  };
  const hash = o => { const s = canon(o) ?? 'undefined'; return fnv(s) + ':' + s.length; };
  await rsCargaPresupuesto();

  const bud = DATA.histProductivity;
  const budCamps = new Set(bud.map(r => r.campaign));
  for (const c of ['15/16', '16/17']) if (budCamps.has(c)) throw new Error(`El presupuesto de prueba ya trae la campaña ${c}: cambia las campañas inventadas del histórico.`);
  const b0 = bud[0], b1 = bud.find(r => `${r.empresa}|${r.module}|${clean(r.variety)}` !== `${b0.empresa}|${b0.module}|${clean(b0.variety)}`);
  const cond = b0.condition, otraCond = bud.find(r => r.condition && r.condition !== cond).condition, lic = b0.licenciatario; // los de un bloque con histórico inventado: con esos filtros el histórico sigue entrando
  const sector = [...(sectorMap().get(vigentBlockKey(b0.empresa, b0.module, b0.variety)) || [])][0];
  if (!sector) throw new Error('El primer bloque del presupuesto de prueba no trae sector: cambia el bloque de la prueba.');
  const up = s => String(s).toUpperCase();
  const hist = [
    { company: up(b0.empresa), campaign: '16/17', module: b0.module, variety: up(b0.variety), sector, kg: 50000, t_ha: 10, kg_plant: 2 },
    { company: up(b0.empresa), campaign: '16/17', module: b0.module, variety: up(b0.variety), sector, kg: 30000, t_ha: 12, kg_plant: 3 },
    { company: up(b1.empresa), campaign: '16/17', module: b1.module, variety: up(b1.variety), sector, kg: 20000, t_ha: 0, kg_plant: 1.5 },
    { company: up(b1.empresa), campaign: '15/16', module: b1.module, variety: up(b1.variety), sector, kg: 1000, t_ha: 8, kg_plant: 0 },
    { company: 'ACP', campaign: '16/17', module: 'M99', variety: 'KESTRELL', sector: 'S3', kg: 7000, t_ha: 5, kg_plant: 1 },
    { company: 'ACP', campaign: '16/17', module: 'Vivero', variety: 'BILOXI', sector: null, kg: 900, t_ha: 0, kg_plant: 0 },
    { company: 'ACP', campaign: '15/16', module: 'Test Block', variety: 'BILOXI', sector, kg: 400, t_ha: 4, kg_plant: 2 },
    { company: 'ACP', campaign: '16/17', module: 'Incubadora', variety: 'BILOXI', sector: 'Z9', kg: 300, t_ha: 0, kg_plant: 1 }
  ];
  const dupRow = { ...b0, condition: otraCond, kg: 1000 }; // el mismo bloque y campaña con otra condición: va en filas separadas por condición
  const bloqueDe = (excluir, distinto) => bud.find(r => !excluir.some(e => `${e.empresa}|${e.module}|${clean(e.variety)}` === `${r.empresa}|${r.module}|${clean(r.variety)}`) && distinto(r));
  const b2 = bloqueDe([b0, b1], r => r.campaign === b0.campaign && r.kg > 0);
  // Excel de detalle inventado (hoja «Histórico Cosecha»): un bloque con otra condición y 5,000 kg de diferencia, otro con los mismos kg, un bloque solo en el Excel y un módulo que el Excel separa en 1 y 2.
  const xRows = [
    { empresa: b0.empresa, module: b0.module, variety: b0.variety, campaign: b0.campaign, poda: 20, semCamp: 30, cond: otraCond, kg: b0.kg + 5000, tha: 1, kpl: 1 },
    { empresa: b1.empresa, module: b1.module, variety: b1.variety, campaign: b1.campaign, poda: 21, semCamp: 31, cond: b1.condition, kg: b1.kg, tha: 1, kpl: 1 },
    { empresa: 'ACP', module: 'M98', variety: 'Zzz', campaign: b0.campaign, poda: null, semCamp: null, cond: null, kg: 777, tha: null, kpl: null },
    { empresa: b2.empresa, module: b2.module + '.1', variety: b2.variety, campaign: b2.campaign, poda: 22, semCamp: 32, cond: null, kg: 100, tha: null, kpl: null },
    { empresa: b2.empresa, module: b2.module + '.2', variety: b2.variety, campaign: b2.campaign, poda: 23, semCamp: 33, cond: null, kg: 100, tha: null, kpl: null }
  ];
  const abiertas = [...new Set([b0.campaign, b1.campaign, b2.campaign, '16/17', '26/27'])];
  const completas = new Set(['sin filtros', 'una campana', 'con siembra', 'con histórico', 'con histórico y siembra', 'con histórico y condicion (kg fuera)', 'con histórico y bloque solo histórico', 'con dos condiciones en la misma campana', 'con histórico y dos condiciones en la misma campana', 'sin resultados']);
  const siembra = [[b0, '2019-03-15'], [b1, '2030-01-10']].map(([r, iso]) => [sowingKey(r.empresa, r.module, r.variety), { iso, fundo: r.empresa, module: r.module, variety: r.variety }]);

  const campsB = uniq(bud.map(r => r.campaign)).sort((x, y) => campaignOrder(x) - campaignOrder(y));
  const base = { hCampaign: [], hCompany: [], hSector: [], hModule: [], hVariety: [], hCondition: [], hLicenciatario: [] };
  const configs = [];
  const add = (n, filtros, hi = false, sow = false, dup = false) => configs.push([n, { ...base, ...filtros }, hi, sow, dup]);
  add('sin filtros', {});
  add('una campana', { hCampaign: [campsB[campsB.length - 1]] });
  add('dos campanas', { hCampaign: campsB.slice(-2) });
  add('empresa', { hCompany: [b0.empresa] });
  add('condicion', { hCondition: [cond] });
  add('breeder', { hLicenciatario: [lic] });
  add('variedad', { hVariety: [b0.variety] });
  add('modulo', { hModule: [b0.module] });
  add('condicion y breeder', { hCondition: [cond], hLicenciatario: [lic] });
  add('sin resultados', { hVariety: ['__no_existe__'] });
  add('con siembra', {}, false, true);
  add('con histórico', {}, true);
  add('con histórico y siembra', {}, true, true);
  add('con histórico, una campana de presupuesto', { hCampaign: [campsB[0]] }, true);
  add('con histórico, campana solo del histórico', { hCampaign: ['16/17'] }, true);
  add('con histórico, dos campanas del histórico', { hCampaign: ['15/16', '16/17'] }, true);
  add('con histórico y condicion (kg fuera)', { hCondition: [cond] }, true);
  add('con histórico y breeder (kg fuera)', { hLicenciatario: [lic] }, true);
  add('con histórico y sector', { hSector: [sector] }, true);
  add('con histórico, sector y otra condicion', { hSector: [sector], hCondition: [otraCond] }, true);
  add('con histórico y bloque solo histórico', { hModule: ['M99'] }, true);
  add('con histórico y variedad del bloque solo histórico', { hVariety: ['Kestrell'] }, true);
  add('con histórico y empresa', { hCompany: [b0.empresa] }, true, true);
  add('con histórico, sector y condicion', { hSector: [sector], hCondition: [cond] }, true);
  add('con dos condiciones en la misma campana', {}, false, false, true);
  add('con histórico y dos condiciones en la misma campana', {}, true, false, true);
  add('con histórico y sin resultados', { hVariety: ['__no_existe__'] }, true);

  const antes = { filtros: Object.fromEntries(Object.keys(base).map(f => [f, [...getFilterValue(f)]])), hist: state.historyProductivity, siembra: SOWING.items, bud: DATA.histProductivity, expand: PROD_EXPAND, xdet: [XDET.rows, XDET.fileName, XDET.savedAt] };
  const FECHA = new Date(2026, 9, 28, 12, 0, 0).getTime();
  const DateReal = Date;
  window.Date = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const vistas = window.__pmVistas = {}; // lo que se ve en cada variación (no entra en las huellas): sirve para comprobar que cada rama se ejerció
  let variante = '';
  const pantalla = () => (vistas[variante] = { excel: $('prodExcelNote').hidden ? '' : $('prodExcelNote').textContent.slice(0, 160), kgDiff: $('prodBody').querySelectorAll('.kg-diff').length, condDiff: $('prodBody').querySelectorAll('.det-diff').length, abiertas: $('prodHead').querySelectorAll('.prod-exp[aria-expanded=true]').length, cols: $('prodCols').children.length, otros: !$('prodOtrosNote').hidden, leyenda: !$('prodCondLegend').hidden, sinPoda: ($('prodBody').innerHTML.match(/<td>—<\/td>/g) || []).length }, hash({ cols: $('prodCols').innerHTML, ancho: $('prodMatrix').style.width, head: $('prodHead').innerHTML, body: $('prodBody').innerHTML, otros: [$('prodOtrosNote').hidden, $('prodOtrosNote').textContent],
    leyenda: $('prodCondLegend').hidden, excel: [$('prodExcelNote').hidden, $('prodExcelNote').hidden ? '' : $('prodExcelNote').className, $('prodExcelNote').textContent] /* oculta, conserva la clase de la vez anterior */, titulo: $('prodTitle').title }));
  const dibuja = async nombre => {
    const out = {};
    const v = n => { variante = nombre + ' / ' + n; return n; };
    PROD_EXPAND = new Set(); xdetSet([], null, null);
    renderProductivity(); out[v('contraida')] = pantalla();
    if (!completas.has(nombre)) return out;
    PROD_EXPAND = new Set(abiertas); renderProductivity(); out[v('abiertaSinExcel')] = pantalla();
    xdetSet(xRows, 'Prueba.xlsx', 0); renderProductivity(); out[v('abiertaConExcel')] = pantalla();
    PROD_EXPAND = new Set(); xdetSet([], null, null);
    openZoom('matrix'); await wait(700); out[v('ventana')] = pantalla();
    PROD_EXPAND = new Set(abiertas); xdetSet(xRows, 'Prueba.xlsx', 0); renderProductivity(); out[v('ventanaAbiertaConExcel')] = pantalla();
    closeZoom(); await wait(400);
    return out;
  };
  const fotos = {}, resumen = {};
  window.__pmResumen = resumen; // para ver qué ramas ejerció cada combinación (no entra en las huellas)
  try {
    // Un bloque que cambia de condición entre campañas (fila «mixta») y su campaña, con 7,000 kg de diferencia en el Excel: el kg que no cuadra cae en una celda que ya lleva el color de su condición.
    Object.keys(base).forEach(f => getFilterValue(f).clear());
    state.historyProductivity = []; SOWING.items = new Map(); DATA.histProductivity = bud;
    const mm = productivityModel(), mix = mm.rows.find(r => r.mixed), ci = mix.cells.findIndex(Boolean);
    xRows.push({ empresa: mix.x.empresa, module: mix.x.module, variety: mix.x.variety, campaign: mm.campsCols[ci], poda: 24, semCamp: 34, cond: null, kg: mix.cells[ci].kg + 7000, tha: null, kpl: null });
    if (!abiertas.includes(mm.campsCols[ci])) abiertas.push(mm.campsCols[ci]);
    for (const [nombre, filtros, hi, sow, dup] of configs) {
      Object.keys(base).forEach(f => { const s = getFilterValue(f); s.clear(); filtros[f].forEach(v => s.add(v)); });
      state.historyProductivity = hi ? hist : [];
      SOWING.items = new Map(sow ? siembra : []);
      DATA.histProductivity = dup ? [...bud, dupRow] : bud;
      if (modo === 'pantalla') { try { fotos[nombre] = await dibuja(nombre); } catch (e) { closeZoom(); fotos[nombre] = 'ERROR ' + e.message; } continue; }
      let m; try { const modelo = productivityModel(); m = hash(modelo); resumen[nombre] = { filas: modelo.rows.length, celdasHist: modelo.rows.reduce((n, r) => n + r.cells.filter(c => c && c.fromHistory).length, 0), soloHist: modelo.rows.filter(r => r.x.histOnly).length, otros: modelo.others.filter(Boolean).length, kgFuera: modelo.othersExcludedKg, mixtas: modelo.rows.filter(r => r.mixed).length, sinDatos: modelo.rows.filter(r => r.noData).length, edades: modelo.rows.filter(r => r.ages.some(a => a && a.text !== '—')).length }; } catch (e) { m = 'ERROR ' + e.message; }
      fotos[nombre] = m;
    }
  } finally {
    window.Date = DateReal;
    Object.keys(base).forEach(f => { const s = getFilterValue(f); s.clear(); antes.filtros[f].forEach(v => s.add(v)); });
    state.historyProductivity = antes.hist;
    SOWING.items = antes.siembra;
    DATA.histProductivity = antes.bud;
    PROD_EXPAND = antes.expand; xdetSet(...antes.xdet);
    if (modo === 'pantalla') { closeZoom(); renderProductivity(); }
  }
  return fotos;
}

async function probarProductivityModel() {
  const guardadas = await (await fetch('/docs/herramientas/fotos_productivity_model.json', { cache: 'no-store' })).json();
  const fotos = await fotosProductivityModel();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} combinaciones cambiaron:\n  ${dif.join('\n  ')}`);
  return `productivityModel: ${Object.keys(guardadas).length} combinaciones idénticas a las guardadas`;
}

async function probarRenderProductivity() {
  const guardadas = await (await fetch('/docs/herramientas/fotos_render_productivity.json', { cache: 'no-store' })).json();
  const fotos = await fotosRenderProductivity();
  const dif = [];
  for (const k of new Set([...Object.keys(fotos), ...Object.keys(guardadas)])) {
    const a = fotos[k], g = guardadas[k];
    if (JSON.stringify(a) === JSON.stringify(g)) continue;
    const campos = a && g && typeof a === 'object' && typeof g === 'object' ? [...new Set([...Object.keys(a), ...Object.keys(g)])].filter(c => a[c] !== g[c]) : ['(falta o error)'];
    dif.push(`${k}: ${campos.join(', ')}`);
  }
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} combinaciones cambiaron:\n  ${dif.join('\n  ')}`);
  return `renderProductivity: ${Object.keys(guardadas).length} combinaciones idénticas a las guardadas`;
}
