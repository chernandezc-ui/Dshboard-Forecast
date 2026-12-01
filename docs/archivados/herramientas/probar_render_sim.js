// Prueba de caracterización de renderSim (escenario.js): dibuja la curva semanal en 68 combinaciones (vistas, modos, una o varias campañas, escenario actual con ajustes,
// guardados marcados, escenario resaltado o en edición, presupuesto elegido, precios, vista no disponible, selección vacía) y, de cada una, guarda una «foto» (hash) de:
//   · lo que renderSim le pasa a cada función que dibuja (gráfico, Wish List, tarjetas, consolidado…), en orden;
//   · las series que de verdad quedan en el gráfico (nombre, tipo, datos, color, trazo, opacidad);
//   · el HTML de la pantalla de Escenarios sin los gráficos (avisos, tarjetas, botones, barras, cuadros);
//   · las variables propias del módulo (_simCtl, _simSeriesIds, _simViewShown, _weekDetailCamp).
// Se corre ANTES y DESPUÉS de cada cambio a renderSim: las fotos deben ser iguales a las de docs/herramientas/fotos_render_sim.json.
// Uso (consola de la página, servidor en marcha, ventana de 1100 px o más; con la emulación de 1600 px, lanzar antes un evento «resize»):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_render_sim.js')).text()); await probarRenderSim()      // compara con el archivo
//   await fotosRenderSim()                                                                                          // solo calcula (para guardar un archivo nuevo)
// Límites: las fotos dependen de la fecha (la campaña «de hoy» cambia con el calendario; el archivo la guarda en «_hoy» y la prueba avisa si ya no coincide) y del presupuesto estándar de
// archivos/; si cambian, hay que volver a calcular el archivo con el código ANTERIOR al refactor. La prueba se niega a correr con otra corrida en marcha o con la pantalla apilada. Las ramas de los avisos que dependen de datos (curva sustituta, curva lejana) salen solo si el presupuesto de prueba las trae.
// La pantalla guarda restos del dibujo anterior (por ejemplo, avisos que no se vuelven a apagar), así que se dibuja todo una vez de calentamiento y se fotografía la segunda pasada.

const RS_BASE = { camps: ['26/27'], view: 'line', diff: 'kg', month: 'kg', stackMode: 'kg', stack: 'licenciatario', peak: true, hl: null, cmp: ['rsA', 'rsB'], pend: true, editing: null, ref: 'base', prices: false, baseScn: null, week: null, showPrice: false };

function rsConfigs() {
  const configs = [];
  const add = (n, o) => configs.push([n, { ...RS_BASE, ...o }]);
  add('linea sin nada', { cmp: [], pend: false });
  add('linea solo ajustes', { cmp: [] });
  add('linea solo guardados', { pend: false });
  add('linea todo', {});
  add('linea un solo ajuste', { cmp: [], pend: 1 });
  add('linea base de comparacion guardado', { ref: 'rsA' });
  add('linea sin pico', { peak: false });
  add('linea resalta guardado', { hl: 'rsA' });
  add('linea resalta actual', { hl: '__current__' });
  add('linea resalta guardado sin pico', { hl: 'rsB', peak: false });
  add('linea editando guardado', { editing: 'rsA' });
  add('linea editando guardado sin ajustes', { editing: 'rsA', pend: false });
  add('linea presupuesto es un escenario', { baseScn: 'rsC' });
  add('linea presupuesto es un escenario y compara', { baseScn: 'rsA', cmp: ['rsB', 'rsC'] });
  add('linea 27/28 con wish', { camps: ['27/28'] });
  add('linea 27/28 con wish y precios', { camps: ['27/28'], prices: true, showPrice: true });
  add('linea 28/29', { camps: ['28/29'] });
  add('linea 25/26 (anterior)', { camps: ['25/26'], cmp: ['rsC'] });
  add('linea con avisos de datos', { avisos: true });
  add('apilado con avisos de datos', { avisos: true, view: 'stack', pend: false });
  add('varias campanas con avisos de datos', { avisos: true, camps: ['26/27', '27/28'] });
  add('diferencia kilos', { view: 'diff' });
  add('diferencia kilos base guardado', { view: 'diff', ref: 'rsA' });
  add('diferencia kilos sin ajustes', { view: 'diff', pend: false });
  add('diferencia kilos sin nada', { view: 'diff', pend: false, cmp: [] });
  add('diferencia precio', { view: 'diff', diff: 'usd', prices: true, camps: ['27/28'] });
  add('diferencia precio sin precios', { view: 'diff', diff: 'usd' });
  for (const s of ['licenciatario', 'condition', 'licCond', 'variety', 'module']) add(`apilado ${s}`, { view: 'stack', stack: s });
  add('apilado resaltado', { view: 'stack', hl: 'rsA' });
  add('apilado sin ajustes', { view: 'stack', pend: false, cmp: [] });
  // «Diferencia vs Wish» del apilado: solo con una campaña que trae Wish (27/28) y agrupando por breeder, condición o ambos; en los demás casos cae a kilos.
  add('apilado kilos 27/28', { view: 'stack', camps: ['27/28'] });
  add('apilado vs wish breeder', { view: 'stack', camps: ['27/28'], stackMode: 'wish' });
  add('apilado vs wish condicion', { view: 'stack', camps: ['27/28'], stackMode: 'wish', stack: 'condition' });
  add('apilado vs wish breeder y condicion', { view: 'stack', camps: ['27/28'], stackMode: 'wish', stack: 'licCond' });
  add('apilado vs wish sin ajustes ni guardados', { view: 'stack', camps: ['27/28'], stackMode: 'wish', pend: false, cmp: [] });
  add('apilado vs wish escenario resaltado', { view: 'stack', camps: ['27/28'], stackMode: 'wish', hl: 'rsA' });
  add('apilado vs wish escenario actual resaltado', { view: 'stack', camps: ['27/28'], stackMode: 'wish', hl: '__current__' });
  add('apilado vs wish presupuesto es un escenario', { view: 'stack', camps: ['27/28'], stackMode: 'wish', baseScn: 'rsA', cmp: ['rsB'] });
  add('apilado vs wish variedad (cae a kilos)', { view: 'stack', camps: ['27/28'], stackMode: 'wish', stack: 'variety' });
  add('apilado vs wish modulo (cae a kilos)', { view: 'stack', camps: ['27/28'], stackMode: 'wish', stack: 'module' });
  add('apilado vs wish campana sin wish (cae a kilos)', { view: 'stack', stackMode: 'wish' });
  add('apilado vs wish varias campanas (cae a linea)', { view: 'stack', camps: ['26/27', '27/28'], stackMode: 'wish' });
  add('apilado vs wish seleccion vacia', { view: 'stack', camps: ['99/99'], stackMode: 'wish' });
  add('mes con apilado vs wish guardado (no cambia)', { view: 'month', camps: ['27/28'], stackMode: 'wish' });
  add('mes kilos', { view: 'month' });
  add('mes kilos 27/28 con wish', { view: 'month', camps: ['27/28'] });
  add('mes kilos resaltado', { view: 'month', hl: 'rsA' });
  add('mes diferencia', { view: 'month', month: 'diff' });
  add('mes diferencia base guardado', { view: 'month', month: 'diff', ref: 'rsB' });
  add('mes diferencia resaltado', { view: 'month', month: 'diff', hl: 'rsB' });
  add('mes diferencia sin nada', { view: 'month', month: 'diff', pend: false, cmp: [] });
  add('cubierto', { view: 'fill', camps: ['27/28'] });
  add('por grupo', { view: 'group', camps: ['27/28'] });
  add('por grupo variedad (cae a breeder)', { view: 'group', camps: ['27/28'], stack: 'variety' });
  add('comparar', { view: 'compare', camps: ['27/28'] });
  add('varias campanas linea', { camps: ['26/27', '27/28'] });
  add('varias campanas linea sin ajustes', { camps: ['26/27', '27/28'], pend: false, cmp: [] });
  add('varias campanas 5', { camps: ['26/27', '27/28', '28/29', '29/30', '30/31'] });
  add('varias campanas semana elegida', { camps: ['26/27', '27/28', '28/29'], week: '28/29' });
  add('varias campanas comparar', { view: 'compare', camps: ['26/27', '27/28'] });
  add('varias campanas diferencia (cae a linea)', { view: 'diff', camps: ['26/27', '27/28'] });
  add('varias campanas mes (cae a linea)', { view: 'month', camps: ['26/27', '27/28'] });
  add('seleccion vacia', { camps: ['99/99'] });
  add('seleccion vacia diferencia', { camps: ['99/99'], view: 'diff' });
  return configs;
}

async function rsCargaPresupuesto() {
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
  document.querySelector('[data-page="sim"]')?.click();
}

// Todo lo que la prueba cambia en la página: se guarda para dejarla como estaba.
function rsEstado() {
  return {
    scenarios: state.scenarios, compare: state.compare, overrides: state.overrides, hl: state.highlightScenario, editing: state.editingScenarioId, base: state.baseScenarioId,
    color: state.currentColor, camps: [...getFilterValue('campaign')], view: _simView, diff: _simDiffMode, month: _simMonthMode, stackMode: _simStackMode, stack: _simStackBy, peak: _simPeak,
    ref: WISH_UI.cmpRef, hide: WISH_UI.cmpHide, gapVs: WISH_UI.gapVs, showPrice: WISH_UI.showPrice, prices: WISH_PRICES, week: _weekDetailCamp
  };
}

function rsPonEstado(e) {
  state.scenarios = e.scenarios; state.compare = e.compare; state.overrides = e.overrides; state.highlightScenario = e.hl; state.editingScenarioId = e.editing; state.baseScenarioId = e.base; state.currentColor = e.color;
  const f = getFilterValue('campaign'); f.clear(); e.camps.forEach(c => f.add(c));
  _simView = e.view; _simDiffMode = e.diff; _simMonthMode = e.month; _simStackMode = e.stackMode; _simStackBy = e.stack; _simPeak = e.peak;
  WISH_UI.cmpRef = e.ref; WISH_UI.cmpHide = e.hide; WISH_UI.gapVs = e.gapVs; WISH_UI.showPrice = e.showPrice; WISH_PRICES = e.prices; _weekDetailCamp = e.week;
}

// Una sola corrida a la vez: dos juntas se pisan y la segunda guarda como «original» el estado sucio de la primera.
async function fotosRenderSim() {
  if (window.__rsCorriendo) throw new Error('Ya hay una corrida de probar_render_sim en marcha: espera a que termine.');
  window.__rsCorriendo = true;
  try { return await rsFotos(); } finally { window.__rsCorriendo = false; }
}

async function rsFotos() {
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
  // Con la pantalla apilada (menos de 1100 px, o ventana recién cambiada de tamaño sin que la página lo note) la lista de escenarios va dentro del gráfico y todas las huellas de pantalla cambian.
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
  const precios = { convencional: Array(52).fill(5), organico: Array(52).fill(7) };
  // Marcas de aviso que el presupuesto deja en las filas (sin curva propia, curva de otra semana, curva lejana): se ponen en 5 bloques para que salgan los avisos de datos.
  const CLAVES = ['_sinCurvaPropia', '_podaSustituta', '_podaSustitutaLejana', '_tiempoWeekUsada', '_curvaWeekUsada'];
  const conAviso = r26.slice(0, 5);
  const original = conAviso.map(r => Object.fromEntries(CLAVES.map(k => [k, r[k]])));
  const marcas = conAviso.map((r, i) => (i < 2 ? { _sinCurvaPropia: true } : { [i < 4 ? '_podaSustituta' : '_podaSustitutaLejana']: true, _tiempoWeekUsada: r.base_prune + 1, _curvaWeekUsada: r.base_prune + 2 }));
  const ponAvisos = on => conAviso.forEach((r, i) => Object.assign(r, original[i], on ? marcas[i] : {}));

  const espias = ['renderDynamicChart', 'wishRenderView', 'wishRenderCompareChart', 'renderMultiCampaign', 'renderSimSource', 'renderWeekDetail', 'wishRenderSections', 'renderAporte', 'wishRenderKpis', 'wishRenderNotes', 'renderDiffKpis'];
  let llamadas = [];
  const originales = {};
  const quitaGraficos = () => {
    const c = document.getElementById('page-sim').cloneNode(true);
    c.querySelectorAll('.chart, [id$="Chart"], #editGridTable, #ganttEditChart, canvas, .tabulator, [_echarts_instance_]').forEach(e => { e.innerHTML = ''; e.removeAttribute('_echarts_instance_'); }); // el id de cada gráfico lleva la hora
    return c.innerHTML;
  };
  const dibuja = nombre => {
    llamadas = [];
    try { renderSim(); } catch (e) { return 'ERROR ' + e.message; }
    const ch = CHART_INSTANCES.mainChart && CHART_INSTANCES.mainChart.getOption();
    const series = ch ? (ch.series || []).map(s => [s.name, s.type, s.data, s.lineStyle && [s.lineStyle.color, s.lineStyle.width, s.lineStyle.opacity, s.lineStyle.type], s.itemStyle && [s.itemStyle.color, s.itemStyle.opacity], s.stack]) : null;
    return {
      llamadas: llamadas.map(l => l[0] + '=' + l[1]).join(' '),
      grafico: hash([series, ch && ch.xAxis && ch.xAxis.map(x => x.data), ch && ch.legend && ch.legend.map(l => l.data)]),
      pantalla: hash(quitaGraficos()),
      modulo: hash([_simCtl, [..._simSeriesIds], _simViewShown, _weekDetailCamp])
    };
  };
  const ponConfig = o => {
    const f = getFilterValue('campaign'); f.clear(); o.camps.forEach(c => f.add(c));
    state.compare = new Set(o.cmp); state.highlightScenario = o.hl; state.overrides = Object.fromEntries(Object.entries(pend).slice(0, o.pend === 1 ? 1 : (o.pend ? undefined : 0))); state.editingScenarioId = o.editing; state.baseScenarioId = o.baseScn;
    _simView = o.view; _simDiffMode = o.diff; _simMonthMode = o.month; _simStackMode = o.stackMode; _simStackBy = o.stack; _simPeak = o.peak;
    WISH_UI.cmpRef = o.ref; WISH_UI.cmpHide = new Set(); WISH_UI.gapVs = null; WISH_UI.showPrice = o.showPrice; WISH_PRICES = o.prices ? precios : null; _weekDetailCamp = o.week;
  };

  const antes = rsEstado();
  state.scenarios = [...state.scenarios, ...nuevos];
  state.currentColor = '#0f6a57'; // el color del «Escenario actual» cambia en cada sesión: se fija para que las fotos sean comparables
  espias.forEach(nombre => { originales[nombre] = window[nombre]; window[nombre] = function (...args) { llamadas.push([nombre, hash(args)]); return originales[nombre].apply(this, args); }; });
  const fotos = {};
  try {
    for (const pasada of [0, 1]) {
      for (const [nombre, o] of rsConfigs()) {
        ponConfig(o);
        ponAvisos(!!o.avisos);
        const foto = dibuja(nombre);
        ponAvisos(false);
        if (pasada === 1) fotos[nombre] = foto;
      }
    }
  } finally {
    espias.forEach(nombre => { window[nombre] = originales[nombre]; });
    rsPonEstado(antes);
    renderSim();
  }
  return fotos;
}

async function probarRenderSim() {
  const { _hoy, ...guardadas } = await (await fetch('/docs/herramientas/fotos_render_sim.json', { cache: 'no-store' })).json();
  if (_hoy !== currentCampaignLabel()) throw new Error(`Las huellas se guardaron cuando la campaña de hoy era ${_hoy} y ahora es ${currentCampaignLabel()}: hay que recalcular fotos_render_sim.json con el código anterior al cambio que se prueba (ver la cabecera).`);
  const fotos = await fotosRenderSim();
  const dif = [];
  for (const k of new Set([...Object.keys(fotos), ...Object.keys(guardadas)])) {
    const a = fotos[k], b = guardadas[k];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const campos = a && b && typeof a === 'object' && typeof b === 'object' ? Object.keys(a).filter(c => a[c] !== b[c]) : ['(falta o error)'];
    dif.push(`${k}: ${campos.join(', ')}`);
  }
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} combinaciones cambiaron:\n  ${dif.join('\n  ')}`);
  return `renderSim: ${Object.keys(guardadas).length} combinaciones idénticas a las guardadas`;
}
