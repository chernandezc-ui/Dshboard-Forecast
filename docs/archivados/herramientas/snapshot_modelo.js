// Prueba de caracterización del dashboard: toma una «foto» (hash por tema) de lo que calculan el Gantt de Escenarios, el Editor de Ajustes, la curva semanal
// y el libro de Excel de Escenarios, con el presupuesto cargado y dos escenarios de prueba. Se corre ANTES y DESPUÉS de cada refactor y las fotos deben ser iguales.
// Uso: con el servidor en marcha y la página abierta, en la consola: (0, eval)(await (await fetch('/docs/herramientas/snapshot_modelo.js')).text()); await snapshotModelo()
// Carga solo el presupuesto estándar de archivos/ (el mismo de las pruebas). No guarda nada fuera del navegador.
async function snapshotModelo() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const hash = o => { let s; try { s = JSON.stringify(o, (k, v) => (typeof v === 'function' || k === 'book' ? undefined : (v instanceof Map ? [...v] : (typeof v === 'number' ? +v.toFixed(6) : v)))); } catch (e) { s = 'ERR ' + e.message; } return fnv(s) + ':' + s.length; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 80 && typeof rows === 'undefined'; i++) await wait(250);
  if (!rows.length) {
    const b = await (await fetch('/archivos/Presupuesto_Estandar_2026-10-16.xlsx')).blob();
    const dt = new DataTransfer(); dt.items.add(new File([b], 'Presupuesto_Estandar_2026-10-16.xlsx'));
    const inp = document.getElementById('combinedFile'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 80 && !rows.length; i++) await wait(250);
    await wait(2000);
  }
  [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Entendido')?.click();
  // escenarios de prueba: uno mueve la poda de 3 bloques de 26/27, otro solo cambia kg/planta de uno
  const r26 = rows.filter(r => r.campaign === '26/27' && r.company === 'ACP' && r.base_prune != null);
  if (!state.scenarios.some(s => s.id === 'snapA')) {
    state.scenarios.push({ id: 'snapA', name: 'Snap A', color: '#e91e63', overrides: Object.fromEntries(r26.slice(0, 3).map((r, i) => [rowKey(r), { targetPrune: ((r.base_prune + 1 + i) % 52) + 1, targetYield: null }])) });
    state.scenarios.push({ id: 'snapB', name: 'Snap B', color: '#2f6fed', overrides: { [rowKey(r26[3])]: { targetPrune: null, targetYield: 2.5 } } });
  }
  state.compare.add('snapA'); state.compare.add('snapB');
  state.currentColor = '#0f6a57'; // el color del «Escenario actual» cambia en cada sesión de la página: se fija para que la foto sea comparable
  state.overrides = {}; state.overrides[rowKey(r26[4])] = { targetPrune: ((r26[4].base_prune + 2) % 52) + 1, targetYield: null };
  const out = {};
  // Gantt de Escenarios: por módulo y por bloque, con y sin «ver todo» y «poda real»
  const ui = GANTT_EDIT_UI;
  const keep = { showVariety: ui.showVariety, showAll: ui.showAll, showReal: ui.showReal, scen: ui.scen };
  ui.scen = new Set(['snapA', 'snapB']);
  for (const variety of [false, true]) for (const all of [false, true]) for (const real of [false, true]) {
    ui.showVariety = variety; ui.showAll = all; ui.showReal = real;
    const m = ganttEditModel().model;
    out[`gantt v${+variety} t${+all} r${+real}`] = hash({ posList: m.posList, camps: m.camps, movedBy: m.movedBy, sinPoda: m.sinPoda, nBlocks: m.nBlocks,
      items: m.items.map(i => [i.kind, i.key, i.col, i.colEnd, i.text, i.color, i.tip, i.editable, i.locked, i.baseWeek, i.week, i.sid, i.name, (i.segs || []).map(s => [s.col, s.colEnd, s.tip])]) });
  }
  Object.assign(ui, keep);
  ui.scen = keep.scen;
  // Editor de Ajustes: una fila por módulo y variedad, con sus semanas entre campañas
  out.editor = hash([..._gridGroups.keys()].map(gridRowData).map(d => { const { _c, ...resto } = d; return [resto, _c.map(c => c && [c.prune, c.rest, c.sowWeeks, c.restPodas, c.kg, c.yieldCalc])]; }));
  // Curva semanal (la vista que esté dibujada) y cuadros de apoyo
  renderSim();
  out.curva = hash(CHART_INSTANCES.mainChart.getOption().series.map(s => [s.name, s.type, s.data]));
  const gm = ganttEditModel();
  out.calendario = hash(ganttCalendarData(gm.rowsView || filteredRows(), gm.model).data);
  // Libro de Excel de Escenarios completo
  // solo las hojas: el libro lleva además datos propios de cada sesión
  try { out.excel = hash(buildEscenariosBook().book.sheets); } catch (e) { out.excel = 'ERR ' + e.message; }
  return out;
}
