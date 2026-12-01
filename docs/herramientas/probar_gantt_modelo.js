// Prueba de caracterización de ganttBuildModel / ganttBuildModuleModel (gantt.js): el modelo que comparten la tabla y el gráfico del Gantt de poda.
// Para ~40 casos (editable por módulo, editable por variedad, solo lectura; con y sin escenarios, escenario actual, poda real, «Ver todo» con filas en gris, sin permiso de editar, sin presupuesto…)
// calcula una huella (hash) de TODO el modelo: posList, camps, color, series, movedBy, sinPoda, nBlocks, nRows y cada fila (tramos, textos de los globos, colores, claves, candados, semanas).
// Las filas del Excel (r, rs) se reducen a su clave y a si son de poda real (son referencias al presupuesto, no datos del modelo).
// Se corre ANTES y DESPUÉS de tocar ganttBuildModel. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_gantt_modelo.js')).text()); await probarGanttModelo()
//   fotosGanttModelo()      // solo calcula (para guardar un archivo nuevo)
// Calcula con todas las campañas en año neutral (PODA_YEAR_BY_CAMPAIGN vacío: lo pone y lo restaura sola, en memoria) y con la matriz y la siembra de la base.
// Límites: depende del presupuesto estándar de archivos/ y del histórico de podas de datos/ (los bloques salen de ahí); los escenarios son sintéticos sobre bloques reales.
function fotosGanttModelo() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const canon = o => JSON.stringify(o, (k, v) => {
    if (k === 'r' && v && typeof v === 'object') return { __r: rowKey(v), real: !!v._real };
    if (k === 'rs' && Array.isArray(v)) return { __rs: v.map(x => rowKey(x) + (x._real ? '*' : '')) };
    return typeof v === 'function' ? '[fn]' : (typeof v === 'number' ? +v.toFixed(5) : (v === undefined ? '__undef' : (v instanceof Map ? { __map: [...v] } : (v instanceof Set ? { __set: [...v] } : v))));
  });
  const hash = o => { const s = canon(o) ?? 'undefined'; return fnv(s) + ':' + s.length; };
  const fotos = {};

  const DateReal = Date, FECHA = new DateReal(2026, 9, 28, 12, 0, 0).getTime();
  const DateFija = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };
  const guardado = {
    scen: state.scenarios, compare: state.compare, ov: state.overrides, ed: state.editingScenarioId, base: state.baseScenarioId, hide: WISH_UI.cmpHide, date: window.Date,
    eu: ['showVariety', 'scen', 'sel', 'weekPos', 'headY', 'showReal'].map(k => [k, k in GANTT_EDIT_UI, GANTT_EDIT_UI[k]]), vu: ['weekPos', 'headY'].map(k => [k, k in GANTT_UI, GANTT_UI[k]]),
    anio: { ...PODA_YEAR_BY_CAMPAIGN }
  };
  const poneAnio = o => { Object.keys(PODA_YEAR_BY_CAMPAIGN).forEach(k => delete PODA_YEAR_BY_CAMPAIGN[k]); Object.assign(PODA_YEAR_BY_CAMPAIGN, o); }; // solo en memoria (no podaYearSet: escribe en el navegador y la base)
  const restaurar = () => {
    poneAnio(guardado.anio);
    state.scenarios = guardado.scen; state.compare = guardado.compare; state.overrides = guardado.ov; state.editingScenarioId = guardado.ed; state.baseScenarioId = guardado.base; WISH_UI.cmpHide = guardado.hide;
    window.Date = guardado.date;
    guardado.eu.forEach(([k, had, v]) => { if (had) GANTT_EDIT_UI[k] = v; else delete GANTT_EDIT_UI[k]; });
    guardado.vu.forEach(([k, had, v]) => { if (had) GANTT_UI[k] = v; else delete GANTT_UI[k]; });
  };

  const filasDe = camp => rows.filter(r => r.campaign === camp && r.base_prune != null);
  const ovDe = (camp, desde, n, d, extra = {}) => Object.fromEntries(filasDe(camp).slice(desde, desde + n).map(r => [rowKey(r), { targetPrune: ganttCyc(r.base_prune + d), targetYield: null, ...extra }]));
  const amplia = (camp, desde, n, d, largo) => Object.fromEntries(filasDe(camp).slice(desde, desde + n).map(r => [rowKey(r), { targetPrune: ganttCyc(r.base_prune + d), targetPruneEnd: ganttCyc(r.base_prune + d + largo) }]));
  const soloKg = (camp, n) => Object.fromEntries(filasDe(camp).slice(0, n).map(r => [rowKey(r), { targetYield: 1234 }]));
  const ESC = () => ([
    { id: 'tA', name: 'Alfa', color: '#2f6fed', overrides: { ...ovDe('27/28', 0, 10, 2), ...ovDe('26/27', 0, 4, -3) } },
    { id: 'tB', name: 'Beta <b>&"x"', color: '#e83737', overrides: { ...ovDe('27/28', 5, 8, 4), ...amplia('27/28', 14, 3, 1, 2) } },
    { id: 'tC', name: 'Gamma solo kg', overrides: { ...soloKg('27/28', 6), ...ovDe('28/29', 0, 2, 1) } },
    { id: 'excel_ppto', name: 'Presupuesto del Excel', system: 'excel', color: '#FFC000', overrides: {} }
  ]);
  const actual = () => ovDe('27/28', 2, 3, 1);
  const def = () => {
    state.scenarios = ESC(); state.compare = new Set(); state.overrides = {}; state.editingScenarioId = null; state.baseScenarioId = null; WISH_UI.cmpHide = new Set();
    Object.assign(GANTT_EDIT_UI, { showVariety: false, scen: null, sel: null, weekPos: null, headY: 0, showReal: false }); GANTT_UI.weekPos = null; GANTT_UI.headY = 0;
  };
  const campRows = (...cs) => rows.filter(r => cs.includes(r.campaign));
  const realDe = (...cs) => PodasReal.filas().filter(r => cs.includes(r.campaign));
  const dosTramos = () => { const r = filasDe('27/28')[0]; return r; };
  const E = { edit: true, canEdit: true, pad: 4 };
  const casos = {
    'edit modulos 27/28': { o: E, rs: () => campRows('27/28') },
    'edit modulos 27/28 A y B': { o: E, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); } },
    'edit modulos con los del grafico A y C': { o: E, rs: () => campRows('27/28'), set: () => { state.compare = new Set(['tA', 'tC']); } },
    'edit modulos 26/27 y 27/28 con A B C': { o: E, rs: () => campRows('26/27', '27/28'), set: () => { GANTT_EDIT_UI.scen = new Set(['tA', 'tB', 'tC']); } },
    'edit con escenario actual': { o: E, rs: () => campRows('27/28'), set: () => { state.overrides = actual(); } },
    'edit modificando A': { o: E, rs: () => campRows('27/28'), set: () => { state.editingScenarioId = 'tA'; state.overrides = { ...ESC()[0].overrides, ...actual() }; GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); } },
    'edit presupuesto elegido A y Excel': { o: E, rs: () => campRows('27/28'), set: () => { state.baseScenarioId = 'tA'; GANTT_EDIT_UI.scen = new Set(['tB', 'excel_ppto']); } },
    'edit ver variedad 27/28': { o: E, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.showVariety = true; } },
    'edit ver variedad con A y B y actual': { o: E, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); state.overrides = actual(); } },
    'edit poda real 26/27 y 27/28': { o: E, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27', '27/28')], set: () => { GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit poda real sin escenarios': { o: E, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27', '27/28')], set: () => { GANTT_EDIT_UI.showReal = true; } },
    'edit poda real con ver variedad': { o: E, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27', '27/28')], set: () => { GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.showVariety = true; } },
    'edit poda real con variedad y escenarios': { o: E, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27', '27/28')], set: () => { GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); state.overrides = actual(); } },
    'edit ver todo gris': { o: m => ({ ...E, hi: new Set(campRows('27/28').filter((r, i) => i % 3 === 0).map(rowKey)) }), rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit ver todo gris con variedad y real': { o: m => ({ ...E, hi: new Set(campRows('26/27').map(rowKey)) }), rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27')], set: () => { GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.showVariety = true; } },
    'edit ver todo gris por modulo y real': { o: m => ({ ...E, hi: new Set(campRows('26/27').map(rowKey)) }), rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27')], set: () => { GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); } },
    'edit sin presupuesto (casilla)': { o: E, rs: () => campRows('27/28'), set: () => { WISH_UI.cmpHide.add('base'); GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); } },
    'edit sin permiso de editar': { o: { edit: true, canEdit: false, pad: 4 }, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit sin permiso de editar y variedad': { o: { edit: true, canEdit: false, pad: 4 }, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.scen = new Set(['tA']); state.overrides = actual(); } },
    'edit sin pad': { o: { edit: true, canEdit: true }, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit pad 0': { o: { edit: true, canEdit: true, pad: 0 }, rs: () => campRows('27/28') },
    'edit pocas filas': { o: E, rs: () => campRows('27/28').slice(0, 3), set: () => { GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit pocas filas con variedad y real': { o: E, rs: () => [...campRows('26/27').slice(0, 3), ...realDe('26/27').slice(0, 3)], set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.showReal = true; } },
    'edit todo el presupuesto': { o: E, rs: () => rows, set: () => { GANTT_EDIT_UI.scen = new Set(['tA', 'tB', 'tC']); state.overrides = actual(); } },
    'edit todo el presupuesto con variedad': { o: E, rs: () => rows, set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.scen = new Set(['tA', 'tB', 'tC']); state.overrides = actual(); } },
    'edit todo con real y variedad': { o: E, rs: () => [...rows, ...realDe('26/27', '27/28')], set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit sin filas': { o: E, rs: () => [] },
    'edit sin filas con variedad': { o: E, rs: () => [], set: () => { GANTT_EDIT_UI.showVariety = true; } },
    'view 27/28': { o: {}, rs: () => campRows('27/28') },
    'view tres campanas con A y B': { o: {}, rs: () => campRows('26/27', '27/28', '28/29'), set: () => { state.compare = new Set(['tA', 'tB']); } },
    'view con escenario actual y C': { o: {}, rs: () => campRows('27/28', '28/29'), set: () => { state.overrides = actual(); state.compare = new Set(['tC']); } },
    'view presupuesto elegido A': { o: {}, rs: () => campRows('27/28'), set: () => { state.baseScenarioId = 'tA'; state.compare = new Set(['tB', 'excel_ppto']); } },
    'view sin presupuesto': { o: {}, rs: () => campRows('27/28'), set: () => { WISH_UI.cmpHide.add('base'); state.compare = new Set(['tA']); } },
    'view con poda real': { o: {}, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27')], set: () => { state.compare = new Set(['tA']); } },
    'view todo': { o: {}, rs: () => rows, set: () => { state.compare = new Set(['tA', 'tB', 'tC']); } },
    'view con hi': { o: m => ({ hi: new Set(campRows('27/28').filter((r, i) => i % 2).map(rowKey)) }), rs: () => campRows('27/28'), set: () => { state.compare = new Set(['tA']); } },
    'view con pad 3': { o: { pad: 3 }, rs: () => campRows('27/28') },
    'view sin filas': { o: {}, rs: () => [] },
    'edit explicito edit false con variedad': { o: { edit: false }, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.showVariety = true; } }
  };

  try {
    window.Date = DateFija; poneAnio({}); // todas las campañas en año neutral
    for (const [nombre, c] of Object.entries(casos)) {
      def();
      const rs = c.rs();
      const o = typeof c.o === 'function' ? c.o() : c.o;
      if (c.set) c.set();
      const m = ganttBuildModel(rs, { ...o });
      const f = { todo: hash(m), filas: m.items.length, posList: hash(m.posList), series: hash(m.series), meta: hash([m.camps, m.color, m.movedBy, m.sinPoda, m.nBlocks, m.nRows]) };
      f.base = hash(m.items.filter(i => i.kind === 'base'));
      f.escenarios = hash(m.items.filter(i => i.kind === 'scen'));
      fotos[nombre] = f;
    }
  } finally { restaurar(); }
  return fotos;
}

async function probarGanttModelo() {
  const fotos = fotosGanttModelo();
  const guardadas = await (await fetch('/docs/herramientas/fotos_gantt_modelo.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => JSON.stringify(fotos[k]) !== JSON.stringify(guardadas[k]));
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} casos cambiaron:\n  ${dif.join('\n  ')}`);
  return `ganttBuildModel: ${Object.keys(guardadas).length} casos (${Object.keys(guardadas).length * 6} huellas) idénticos a los guardados`;
}
