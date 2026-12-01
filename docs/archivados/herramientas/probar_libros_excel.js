// Prueba de caracterización de los tres libros de Excel que arma exportaciones.js (buildEscenariosBook, buildWishBook, buildHistoricoBook): en cada combinación guarda una «foto» (hash) del
// libro (el nombre del archivo y, por hoja: nombre, celdas, estilos, combinaciones, gráficos…). Cubre una o varias campañas, ajustes del escenario actual, escenarios guardados marcados,
// presupuesto elegido, avisos de datos, ejecución real, «Ver todo» y «Ver variedad» del Gantt, precios con y sin, semana elegida del Wish y los filtros de Histórico.
// Se corre ANTES y DESPUÉS de tocar esas funciones: las fotos deben ser iguales a las de docs/herramientas/fotos_libros_excel.json.
// Uso (consola de la página, servidor en marcha, ventana de 1100 px o más; con la emulación de 1600 px, lanzar antes un evento «resize»):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_libros_excel.js')).text()); await probarLibrosExcel()      // compara con el archivo
//   await fotosLibrosExcel()                                                                                          // solo calcula (para guardar un archivo nuevo)
// Límites: depende del presupuesto estándar de archivos/ (si cambia, hay que recalcular el archivo con el código ANTERIOR al cambio que se prueba). El reloj se congela en 28/10/2026 12:00
// mientras se arman los libros (el título lleva la hora y «hasta hoy» y la campaña de hoy dependen de la fecha), así que las fotos no cambian con el calendario. La ejecución real es
// inventada (3 bloques de 26/27) porque la página de prueba no trae el histórico de cosecha. No cubre: curvas propias activas, matriz de poda cargada (la prueba no la carga) ni los avisos
// de la pantalla que no salen con estos datos.

const LE_BASE = { camps: ['26/27'], cmp: ['rsA', 'rsB'], pend: true, hl: null, editing: null, baseScn: null, avisos: false, exec: false, all: false, variety: false, gscen: ['rsA', 'rsB'], prices: false, week: null, ref: 'base', view: 'line' };

function leConfigsEscenarios() {
  const out = [];
  const add = (n, o) => out.push([n, { ...LE_BASE, ...o }]);
  add('esc 26/27 sin nada', { cmp: [], pend: false, gscen: [] });
  add('esc 26/27 solo ajustes', { cmp: [], gscen: [] });
  add('esc 26/27 solo guardados', { pend: false });
  add('esc 26/27 todo', {});
  add('esc 26/27 con avisos de datos', { avisos: true });
  add('esc 26/27 con ejecucion real', { exec: true });
  add('esc 26/27 ver todo y variedad', { all: true, variety: true });
  add('esc 26/27 ver variedad', { variety: true });
  add('esc 26/27 un solo guardado en el gantt', { gscen: ['rsB'] });
  add('esc 26/27 base es un escenario', { baseScn: 'rsC', cmp: ['rsA'] });
  add('esc 27/28', { camps: ['27/28'] });
  add('esc 27/28 con avisos', { camps: ['27/28'], avisos: true, cmp: [] });
  add('esc 25/26', { camps: ['25/26'], cmp: ['rsC'], gscen: [] });
  add('esc 28/29', { camps: ['28/29'], cmp: [], pend: false, gscen: [] });
  add('esc varias campanas', { camps: ['26/27', '27/28'] });
  add('esc varias campanas sin ajustes', { camps: ['26/27', '27/28'], cmp: [], pend: false, gscen: [] });
  add('esc 5 campanas', { camps: ['26/27', '27/28', '28/29', '29/30', '30/31'] });
  add('esc seleccion vacia', { camps: ['99/99'] });
  return out;
}

function leConfigsWish() {
  const out = [];
  const add = (n, o) => out.push([n, { ...LE_BASE, camps: ['27/28'], ...o }]);
  add('wish 27/28', {});
  add('wish 27/28 sin ajustes ni guardados', { cmp: [], pend: false });
  add('wish 27/28 con precios', { prices: true });
  add('wish 27/28 con precios sin guardados', { prices: true, cmp: [] });
  add('wish 27/28 referencia guardado', { ref: 'rsA' });
  add('wish 26/27', { camps: ['26/27'] });
  add('wish 28/29', { camps: ['28/29'] });
  add('wish varias campanas', { camps: ['26/27', '27/28'] });
  add('wish varias campanas con precios y semana', { camps: ['26/27', '27/28', '28/29'], prices: true, week: '28/29' });
  add('wish base es un escenario', { baseScn: 'rsC' });
  add('wish seleccion vacia', { camps: ['99/99'] });
  return out;
}

function leConfigsHistorico(v) {
  const out = [['hist sin filtros', {}], ['hist una campana', { hCampaign: [v.camp] }], ['hist dos campanas', { hCampaign: [v.camp, v.camp2] }], ['hist empresa', { hCompany: [v.company] }], ['hist condicion', { hCondition: [v.cond] }],
    ['hist breeder', { hLicenciatario: [v.lic] }], ['hist variedad', { hVariety: [v.variety] }], ['hist modulo', { hModule: [v.module] }], ['hist condicion y breeder', { hCondition: [v.cond], hLicenciatario: [v.lic] }],
    ['hist sin resultados', { hVariety: ['__no_existe__'] }]];
  return out;
}

async function fotosLibrosExcel() {
  if (window.__leCorriendo) throw new Error('Ya hay una corrida de probar_libros_excel en marcha: espera a que termine.');
  window.__leCorriendo = true;
  try { return await leFotos(); } finally { window.__leCorriendo = false; }
}

async function leFotos() {
  if (typeof rsCargaPresupuesto === 'undefined') (0, eval)(await (await fetch('/docs/herramientas/probar_render_sim.js')).text());
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const canon = o => {
    const vistos = new WeakSet();
    return JSON.stringify(o, (k, v) => {
      if (typeof v === 'function' || k === 'book') return undefined; // cada hoja apunta a su libro: sin esto el hash de una hoja incluiría a todas las demás
      if (typeof v === 'number') return +v.toFixed(6);
      if (v instanceof Map) return { __map: [...v] };
      if (v instanceof Set) return { __set: [...v] };
      if (v && typeof v === 'object') { if (vistos.has(v)) return '[ref]'; vistos.add(v); }
      return v;
    });
  };
  const hash = o => { const s = canon(o) ?? 'undefined'; return fnv(s) + ':' + s.length; };
  await rsCargaPresupuesto();
  if (document.getElementById('scenPanel')?.parentElement.id !== 'simRight') throw new Error('La pantalla de Escenarios está apilada: usa una ventana de 1100 px o más y lanza antes un evento resize (window.dispatchEvent(new Event("resize"))).');

  const mueve = (r, i) => [rowKey(r), { targetPrune: ((r.base_prune + 1 + i) % 52) + 1, targetYield: null }];
  const de = camp => rows.filter(r => r.campaign === camp && r.company === 'ACP' && r.base_prune != null);
  const r26 = de('26/27'), r27 = de('27/28');
  const sc = (id, name, color, entries) => ({ id, name, color, overrides: Object.fromEntries(entries) });
  const nuevos = [
    sc('rsA', 'Prueba A', '#e91e63', [...r26.slice(0, 3).map(mueve), ...r27.slice(0, 2).map(mueve)]),
    sc('rsB', 'Prueba B', '#2f6fed', [[rowKey(r26[3]), { targetPrune: null, targetYield: 2.5 }], [rowKey(r27[2]), { targetPrune: null, targetYield: 2.5 }]]),
    sc('rsC', 'Prueba C', '#ff922e', r26.slice(5, 7).map(mueve))
  ];
  const pend = Object.fromEntries([mueve(r26[4], 1), mueve(r27[3], 2)]);
  const precios = { convencional: Array(52).fill(5).map((v, i) => (i % 9 === 4 ? null : v + (i % 3) / 10)), organico: Array(52).fill(7) };
  const CLAVES = ['_sinCurvaPropia', '_podaSustituta', '_podaSustitutaLejana', '_tiempoWeekUsada', '_curvaWeekUsada'];
  const conAviso = [...r26.slice(0, 5), ...r27.slice(0, 5)];
  const original = conAviso.map(r => Object.fromEntries(CLAVES.map(k => [k, r[k]])));
  const marcas = conAviso.map((r, i) => (i % 5 < 2 ? { _sinCurvaPropia: true } : { [i % 5 < 4 ? '_podaSustituta' : '_podaSustitutaLejana']: true, _tiempoWeekUsada: r.base_prune + 1, _curvaWeekUsada: r.base_prune + 2 }));
  const ponAvisos = on => conAviso.forEach((r, i) => Object.assign(r, original[i], on ? marcas[i] : {}));
  const historia = r26.slice(0, 3).flatMap((r, i) => Array.from({ length: 8 }, (_, k) => ({ company: r.company, campaign: '26/27', module: r.module, variety: r.variety, licenciatario: '', condition: '', week: 20 + k + i, kg: 1500 + 100 * k + 50 * i, sector: null, ha: null, plants: null, engineer: '' })));

  const ui = GANTT_EDIT_UI;
  const hFiltros = ['hCampaign', 'hCompany', 'hSector', 'hModule', 'hVariety', 'hCondition', 'hLicenciatario'];
  const vals = f => uniq(rows.map(r => r[f]).filter(Boolean));
  const vHist = { camp: '26/27', camp2: '27/28', company: r26[0].company, cond: vals('condition')[0], lic: vals('licenciatario')[0], variety: r26[0].variety, module: r26[0].module };

  const antes = { ...rsEstado(), history: state.history, gantt: { showVariety: ui.showVariety, showAll: ui.showAll, showReal: ui.showReal, scen: ui.scen }, hist: Object.fromEntries(hFiltros.map(f => [f, [...getFilterValue(f)]])) };
  const FECHA = new Date(2026, 9, 28, 12, 0, 0).getTime();
  const DateReal = Date;
  const DateFija = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };
  const foto = built => (built ? { nombre: built.name, hojas: built.book.sheets.map(s => [s.name, hash(s)]) } : null);
  const ponConfig = o => {
    const f = getFilterValue('campaign'); f.clear(); o.camps.forEach(c => f.add(c));
    state.compare = new Set(o.cmp); state.highlightScenario = o.hl; state.overrides = Object.fromEntries(Object.entries(pend).slice(0, o.pend ? undefined : 0)); state.editingScenarioId = o.editing; state.baseScenarioId = o.baseScn;
    _simView = o.view; _simDiffMode = 'kg'; _simMonthMode = 'kg'; _simStackBy = 'licenciatario'; _simPeak = true;
    WISH_UI.cmpRef = o.ref; WISH_UI.cmpHide = new Set(); WISH_UI.gapVs = null; WISH_UI.showPrice = false; WISH_PRICES = o.prices ? precios : wishEmptyPrices(); _weekDetailCamp = o.week;
    ui.showAll = o.all; ui.showVariety = o.variety; ui.showReal = false; ui.scen = new Set(o.gscen);
    state.history = o.exec ? historia : [];
  };
  const dibuja = (o, construye) => {
    try { renderSim(); return foto(construye()); } catch (e) { return 'ERROR ' + e.message; }
  };

  const fotos = {};
  state.scenarios = [...state.scenarios, ...nuevos];
  state.currentColor = '#0f6a57';
  window.Date = DateFija;
  try {
    for (const pasada of [0, 1]) {
      for (const [nombre, o] of leConfigsEscenarios()) {
        ponConfig(o); ponAvisos(o.avisos);
        const f = dibuja(o, buildEscenariosBook);
        ponAvisos(false);
        if (pasada === 1) fotos[nombre] = f;
      }
      for (const [nombre, o] of leConfigsWish()) {
        ponConfig(o);
        const f = dibuja(o, buildWishBook);
        if (pasada === 1) fotos[nombre] = f;
      }
      ponConfig({ ...LE_BASE, cmp: [], pend: false, gscen: [] });
      for (const [nombre, filtros] of leConfigsHistorico(vHist)) {
        hFiltros.forEach(f => { const s = getFilterValue(f); s.clear(); (filtros[f] || []).forEach(v => s.add(v)); });
        let f; try { f = foto(buildHistoricoBook()); } catch (e) { f = 'ERROR ' + e.message; }
        if (pasada === 1) fotos[nombre] = f;
      }
    }
  } finally {
    window.Date = DateReal;
    state.history = antes.history;
    Object.assign(ui, antes.gantt);
    hFiltros.forEach(f => { const s = getFilterValue(f); s.clear(); antes.hist[f].forEach(v => s.add(v)); });
    rsPonEstado(antes);
    renderSim();
  }
  return fotos;
}

async function probarLibrosExcel() {
  const guardadas = await (await fetch('/docs/herramientas/fotos_libros_excel.json', { cache: 'no-store' })).json();
  const fotos = await fotosLibrosExcel();
  const dif = [];
  for (const k of new Set([...Object.keys(fotos), ...Object.keys(guardadas)])) {
    const a = fotos[k], b = guardadas[k];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const hojas = a && b && typeof a === 'object' && typeof b === 'object' ? (a.nombre !== b.nombre ? ['nombre'] : []).concat((a.hojas || []).filter((h, i) => JSON.stringify(h) !== JSON.stringify((b.hojas || [])[i])).map(h => h[0])) : ['(falta o error)'];
    dif.push(`${k}: ${hojas.join(', ')}`);
  }
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} combinaciones cambiaron:\n  ${dif.join('\n  ')}`);
  return `libros de Excel: ${Object.keys(guardadas).length} combinaciones idénticas a las guardadas`;
}
