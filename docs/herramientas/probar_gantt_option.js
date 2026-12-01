// Prueba de caracterización de ganttChartOption (gantt.js): las opciones de ECharts del Gantt de poda (la editable de Escenarios, GANTT_CTX_EDIT, y la de solo lectura, GANTT_CTX_VIEW).
// Para ~40 casos calcula una huella (hash) de:
//   · la opción completa (ejes, zoom, rejilla, tooltip, series; las funciones cuentan como «[fn]»), los datos de cada serie (encabezado, filas, grupos, poda, zona, ghost) y lo que responde el tooltip;
//   · LO QUE SE DIBUJA: la opción se aplica a un gráfico de verdad (fuera de pantalla, 1100 px de ancho) y se lee su lista de elementos (rectángulos, textos, círculos, líneas: forma, estilo,
//     fuente, color, posición), en varias posiciones de desplazamiento de las filas y, en el editable, con la zona verde y la barra fantasma de un arrastre.
// Casos: Comprimir / Ver variedad / Poda real / «Ver todo» (filas en gris) / varias campañas; con y sin escenarios guardados marcados, escenario actual, escenario en modificación, presupuesto
// elegido y escenario del Excel; con la casilla «Presupuesto» de «Comparar» desmarcada; con semana resaltada y con la fila elegida; muchas filas (zoom y desplazamiento) y pocas; letra grande.
// Se fija todo lo que cambia con el entorno (reloj, alto de la ventana, tamaño de letra, «Comprimir», año neutral en todas las campañas, con la matriz y la siembra de la base) y se restaura al terminar. Los escenarios son sintéticos sobre bloques reales del presupuesto.
// Se corre ANTES y DESPUÉS de tocar ganttChartOption. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_gantt_option.js')).text()); await probarGanttOption()
//   await fotosGanttOption()      // solo calcula (para guardar un archivo nuevo)
// Límites: depende del presupuesto estándar de archivos/ y del histórico de podas de datos/ (los bloques salen de ahí); la ventana grande («zoom-fluido») no se ejercita (es ganttVisibleRows, que no se toca).
async function fotosGanttOption() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const canon = o => JSON.stringify(o, (k, v) => (typeof v === 'function' ? '[fn]' : (typeof v === 'number' ? +v.toFixed(5) : (v instanceof Map ? { __map: [...v] } : (v instanceof Set ? { __set: [...v] } : v)))));
  const hash = o => { const s = canon(o) ?? 'undefined'; return fnv(s) + ':' + s.length; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const fotos = {};

  // Entorno fijo
  const DateReal = Date, FECHA = new DateReal(2026, 9, 28, 12, 0, 0).getTime();
  const DateFija = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };
  const descAlto = Object.getOwnPropertyDescriptor(window, 'innerHeight');
  const guardado = {
    scen: state.scenarios, compare: state.compare, ov: state.overrides, ed: state.editingScenarioId, base: state.baseScenarioId, hide: WISH_UI.cmpHide, date: window.Date,
    fs: document.documentElement.style.getPropertyValue('--fs'), cOn: Compactar.on, cFila: Compactar.fila,
    eu: ['showVariety', 'scen', 'sel', 'weekPos', 'headY', 'showReal'].map(k => [k, k in GANTT_EDIT_UI, GANTT_EDIT_UI[k]]), vu: ['weekPos', 'headY'].map(k => [k, k in GANTT_UI, GANTT_UI[k]]),
    anio: { ...PODA_YEAR_BY_CAMPAIGN }
  };
  const poneAnio = o => { Object.keys(PODA_YEAR_BY_CAMPAIGN).forEach(k => delete PODA_YEAR_BY_CAMPAIGN[k]); Object.assign(PODA_YEAR_BY_CAMPAIGN, o); }; // solo en memoria (no podaYearSet: escribe en el navegador y la base)
  const restaurar = () => {
    poneAnio(guardado.anio);
    state.scenarios = guardado.scen; state.compare = guardado.compare; state.overrides = guardado.ov; state.editingScenarioId = guardado.ed; state.baseScenarioId = guardado.base; WISH_UI.cmpHide = guardado.hide;
    window.Date = guardado.date; Compactar.on = guardado.cOn; Compactar.fila = guardado.cFila;
    if (guardado.fs) document.documentElement.style.setProperty('--fs', guardado.fs); else document.documentElement.style.removeProperty('--fs');
    if (descAlto) Object.defineProperty(window, 'innerHeight', descAlto); else delete window.innerHeight;
    guardado.eu.forEach(([k, had, v]) => { if (had) GANTT_EDIT_UI[k] = v; else delete GANTT_EDIT_UI[k]; });
    guardado.vu.forEach(([k, had, v]) => { if (had) GANTT_UI[k] = v; else delete GANTT_UI[k]; });
  };

  // Escenarios sintéticos sobre bloques reales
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

  // Cada caso: edit (editable o de solo lectura), campañas, y lo que se cambia del estado; `def` lo deja todo en blanco antes.
  const def = () => {
    state.scenarios = ESC(); state.compare = new Set(); state.overrides = {}; state.editingScenarioId = null; state.baseScenarioId = null; WISH_UI.cmpHide = new Set();
    Object.assign(GANTT_EDIT_UI, { showVariety: false, scen: null, sel: null, weekPos: null, headY: 0, showReal: false }); GANTT_UI.weekPos = null; GANTT_UI.headY = 0;
    document.documentElement.style.setProperty('--fs', '1');
  };
  let COMPRIMIR = 0;
  const campRows = (...cs) => rows.filter(r => cs.includes(r.campaign));
  const realDe = (...cs) => PodasReal.filas().filter(r => cs.includes(r.campaign));
  const casos = {
    'edit modulos 27/28': { edit: 1, rs: () => campRows('27/28') },
    'edit modulos 27/28 con A y B marcados en el Gantt': { edit: 1, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); } },
    'edit modulos 27/28 con los del grafico (compare) A y C': { edit: 1, rs: () => campRows('27/28'), set: () => { state.compare = new Set(['tA', 'tC']); } },
    'edit modulos 26/27 y 27/28 con A B C': { edit: 1, rs: () => campRows('26/27', '27/28'), set: () => { GANTT_EDIT_UI.scen = new Set(['tA', 'tB', 'tC']); } },
    'edit con escenario actual': { edit: 1, rs: () => campRows('27/28'), set: () => { state.overrides = actual(); } },
    'edit modificando A': { edit: 1, rs: () => campRows('27/28'), set: () => { state.editingScenarioId = 'tA'; state.overrides = { ...ESC()[0].overrides, ...actual() }; GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); } },
    'edit presupuesto elegido A y escenario del Excel': { edit: 1, rs: () => campRows('27/28'), set: () => { state.baseScenarioId = 'tA'; GANTT_EDIT_UI.scen = new Set(['tB', 'excel_ppto']); } },
    'edit ver variedad 27/28': { edit: 1, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.showVariety = true; } },
    'edit ver variedad con A y B': { edit: 1, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); state.overrides = actual(); } },
    'edit poda real 26/27 y 27/28': { edit: 1, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27', '27/28')], set: () => { GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit poda real con ver variedad': { edit: 1, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27', '27/28')], set: () => { GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.showVariety = true; } },
    'edit ver todo con filas en gris': { edit: 1, rs: () => campRows('27/28'), hi: () => new Set(campRows('27/28').filter((r, i) => i % 3 === 0).map(rowKey)), set: () => { GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit ver todo gris con poda real': { edit: 1, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27')], hi: () => new Set(campRows('26/27').map(rowKey)), set: () => { GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.showVariety = true; } },
    'edit sin presupuesto (casilla desmarcada)': { edit: 1, rs: () => campRows('27/28'), set: () => { WISH_UI.cmpHide.add('base'); GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); } },
    'edit sin presupuesto pero con poda real': { edit: 1, rs: () => [...campRows('26/27', '27/28'), ...realDe('26/27')], set: () => { WISH_UI.cmpHide.add('base'); GANTT_EDIT_UI.showReal = true; GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit con semana resaltada': { edit: 1, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); GANTT_EDIT_UI.weekPos = 12; } },
    'edit con semana resaltada y variedad': { edit: 1, rs: () => campRows('26/27', '27/28'), set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.weekPos = 15; GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit con fila elegida (poda del presupuesto)': { edit: 1, rs: () => campRows('27/28'), set: m => { GANTT_EDIT_UI.sel = m.items.find(i => i.kind === 'base' && i.key).key; } },
    'edit con fila elegida (de escenario)': { edit: 1, rs: () => campRows('27/28'), set: m => { GANTT_EDIT_UI.scen = new Set(['tA']); GANTT_EDIT_UI.sel = (m.items.find(i => i.kind === 'scen' && i.key) || {}).key; }, antes: m => { GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit pocas filas': { edit: 1, rs: () => campRows('27/28').slice(0, 3), set: () => { GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit pocas filas con variedad y poda real': { edit: 1, rs: () => [...campRows('26/27').slice(0, 3), ...realDe('26/27').slice(0, 3)], set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.showReal = true; } },
    'edit muchas filas (todo el presupuesto)': { edit: 1, rs: () => rows, set: () => { GANTT_EDIT_UI.scen = new Set(['tA', 'tB', 'tC']); state.overrides = actual(); } },
    'edit muchas filas con variedad y semana': { edit: 1, rs: () => rows, set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.weekPos = 20; GANTT_EDIT_UI.headY = 37; } },
    'edit comprimir muchas': { edit: 1, rs: () => rows, set: () => { GANTT_EDIT_UI.scen = new Set(['tA', 'tB']); COMPRIMIR = 1; } },
    'edit comprimir con variedad': { edit: 1, rs: () => campRows('26/27', '27/28'), set: () => { GANTT_EDIT_UI.showVariety = true; GANTT_EDIT_UI.scen = new Set(['tA']); COMPRIMIR = 1; } },
    'edit comprimir 27/28 (filas a media altura)': { edit: 1, rs: () => campRows('27/28'), set: () => { COMPRIMIR = 1; GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit comprimir pocas': { edit: 1, rs: () => campRows('27/28').slice(0, 4), set: () => { COMPRIMIR = 1; } },
    'edit letra grande': { edit: 1, rs: () => campRows('27/28'), set: () => { document.documentElement.style.setProperty('--fs', '1.3'); GANTT_EDIT_UI.scen = new Set(['tA']); } },
    'edit encabezado bajado': { edit: 1, rs: () => campRows('27/28'), set: () => { GANTT_EDIT_UI.headY = 55; GANTT_EDIT_UI.weekPos = 9; } },
    'view 27/28': { rs: () => campRows('27/28') },
    'view tres campanas con A B marcados': { rs: () => campRows('26/27', '27/28', '28/29'), set: () => { state.compare = new Set(['tA', 'tB']); } },
    'view con escenario actual y C': { rs: () => campRows('27/28', '28/29'), set: () => { state.overrides = actual(); state.compare = new Set(['tC']); } },
    'view presupuesto elegido A': { rs: () => campRows('27/28'), set: () => { state.baseScenarioId = 'tA'; state.compare = new Set(['tB', 'excel_ppto']); } },
    'view sin presupuesto': { rs: () => campRows('27/28'), set: () => { WISH_UI.cmpHide.add('base'); state.compare = new Set(['tA']); } },
    'view con semana resaltada': { rs: () => campRows('26/27', '27/28'), set: () => { GANTT_UI.weekPos = 14; state.compare = new Set(['tA']); } },
    'view encabezado bajado': { rs: () => campRows('27/28'), set: () => { GANTT_UI.headY = 41; } },
    'view pocas filas': { rs: () => campRows('27/28').slice(0, 5), set: () => { state.compare = new Set(['tA']); } },
    'view muchas filas (todo)': { rs: () => rows, set: () => { state.compare = new Set(['tA', 'tB', 'tC']); } },
    'view comprimir': { rs: () => rows, set: () => { COMPRIMIR = 1; state.compare = new Set(['tA']); } },
    'view comprimir pocas': { rs: () => campRows('27/28').slice(0, 22), set: () => { COMPRIMIR = 1; } },
    'view letra grande': { rs: () => campRows('27/28'), set: () => { document.documentElement.style.setProperty('--fs', '1.3'); state.compare = new Set(['tA']); } },
    'view sin filas': { rs: () => [] }
  };

  // Lo que se dibuja: los elementos del gráfico, en el orden en que ECharts los pinta
  const num = v => (typeof v === 'number' ? +v.toFixed(4) : v);
  const elem = e => ({ t: e.type, sh: e.shape, st: e.style, cu: e.cursor, si: e.silent, z: [e.zlevel, e.z, e.z2], tr: e.transform ? Array.from(e.transform, num) : null, ig: e.ignore });
  const dibujado = ch => { ch.getZr().refreshImmediately(); return ch.getZr().storage.getDisplayList(true).map(elem); };

  try {
    window.Date = DateFija; poneAnio({}); // todas las campañas en año neutral
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 900 });
    Compactar.on = () => !!COMPRIMIR;
    Compactar.fila = ({ n, min, max }) => (COMPRIMIR && n ? Math.max(min, Math.min(max, Math.floor(560 / n))) : null);
    const caja = document.createElement('div');
    caja.style.cssText = 'position:fixed;left:-20000px;top:0;width:1100px;height:900px';
    document.body.appendChild(caja);
    for (const [nombre, c] of Object.entries(casos)) {
      COMPRIMIR = 0; def();
      const ctx = c.edit ? GANTT_CTX_EDIT : GANTT_CTX_VIEW;
      if (c.antes) c.antes();
      const rs = c.rs();
      const crear = () => ganttBuildModel(rs, c.edit ? { edit: true, canEdit: true, pad: 4, hi: c.hi ? c.hi() : null } : {});
      let model = crear();
      if (c.set) { c.set(model); model = crear(); } // `set` puede necesitar el modelo (p. ej. elegir una fila) y cambia lo que lo arma: se arma de nuevo
      const N = model.items.length;
      const f = { filas: N, semanas: model.posList.length };
      if (!N) { f.opcion = hash(ganttChartOption(model, { start: 0, end: 100 }, ctx)); fotos[nombre] = f; continue; }
      const lay = ganttLayout(c.edit, N), visible = ganttVisibleRows(N, c.edit);
      const zoom = { start: 0, end: (visible / N) * 100 };
      const opt = ganttChartOption(model, zoom, ctx);
      f.opcion = hash(opt);
      opt.series.forEach(s => { f['datos ' + s.name] = hash(s.data); });
      f.ejes = hash([opt.grid, opt.xAxis, opt.yAxis, opt.dataZoom, opt.animation, opt.backgroundColor]);
      const celdas = opt.series.find(s => s.name === 'poda').data;
      f.tooltip = hash([...celdas.slice(0, 6), ...celdas.slice(-3)].map(d => opt.tooltip.formatter({ seriesName: 'poda', data: d })).concat(opt.tooltip.formatter({ seriesName: 'filas', data: [0, 0] }), opt.tooltip.trigger, opt.tooltip.confine));
      // Dibujo: en varias posiciones de desplazamiento
      caja.style.height = `${lay.headerH + visible * lay.rowH + 16}px`;
      const ch = echarts.init(caja, null, { renderer: 'canvas', width: 1100, height: Math.round(lay.headerH + visible * lay.rowH + 16) });
      try {
        const llamadas = []; // lo que devuelve cada renderItem tal cual (incluye los textos vacíos, que no salen en la lista de elementos)
        opt.series.forEach(sr => { const f0 = sr.renderItem; sr.renderItem = (p, api) => { const r = f0(p, api); llamadas.push([sr.name, p.dataIndexInside, r]); return r; }; });
        ch.setOption(opt, true);
        const offs = N > visible ? [...new Set([0, 1, 3, Math.floor((N - visible) / 2), N - visible])].filter(o => o <= N - visible) : [0];
        let k = 0;
        for (const off of offs) {
          if (N > visible) ch.dispatchAction({ type: 'dataZoom', start: 100 * off / N, end: 100 * (off + visible) / N });
          const d = dibujado(ch);
          f['llamadas ' + k] = hash(llamadas.splice(0));
          f['dibujo ' + k++] = hash(d);
          if (off === 0) f.elementos = d.length;
        }
        if (c.edit) { // arrastre: zona verde y barra fantasma
          const fila = Math.min(2, visible - 1), cols = [1, 2, 5].filter(x => x < model.posList.length);
          ch.dispatchAction({ type: 'dataZoom', start: 0, end: (visible / N) * 100 });
          ch.setOption({ series: [{}, {}, {}, { data: cols.map(col => [fila, col]) }, { data: [[fila, cols[cols.length - 1], EVERGREEN_PALETTE[0], '17']] }] });
          const d = dibujado(ch);
          f['llamadas arrastre'] = hash(llamadas.splice(0));
          f['dibujo arrastre'] = hash(d);
          f['elementos arrastre'] = d.length;
          // Lo mismo con cada serie por su sitio (zona y ghost son las 5.ª y 6.ª): ganttEditShowGhost las manda a las posiciones 4 y 5 (corregido el 09/11, entrada 103; lo prueba probar_gantt_arrastre.js)
          ch.setOption(opt, true);
          ch.setOption({ series: [{}, {}, {}, {}, { data: cols.map(col => [fila, col]) }, { data: [[fila, cols[cols.length - 1], EVERGREEN_PALETTE[0], '17']] }] });
          const d2 = dibujado(ch);
          f['llamadas arrastre por serie'] = hash(llamadas.splice(0));
          f['dibujo arrastre por serie'] = hash(d2);
        }
      } finally { ch.dispose(); }
      fotos[nombre] = f;
    }
    caja.remove();
  } finally { restaurar(); }
  return fotos;
}

async function probarGanttOption() {
  const fotos = await fotosGanttOption();
  const otra = await fotosGanttOption();
  const plano = o => Object.fromEntries(Object.entries(o).flatMap(([c, f]) => Object.entries(f).map(([k, v]) => [c + ' | ' + k, v])));
  const a = plano(fotos), b = plano(otra);
  const inestables = Object.keys(a).filter(k => a[k] !== b[k]);
  if (inestables.length) throw new Error(`FALLA: la prueba no es determinista (${inestables.length} huellas cambian entre dos corridas), p. ej. ${inestables.slice(0, 3).join('; ')}`);
  // Los casos deben ejercitar cosas distintas: ningún par de casos con el mismo dibujo (salvo el vacío, que no dibuja)
  const vistos = new Map(), repetidos = [];
  Object.entries(fotos).forEach(([c, f]) => { if (!f['dibujo 0']) return; const k = f['dibujo 0'] + '/' + (f['dibujo arrastre'] || ''); if (vistos.has(k)) repetidos.push(`${c} = ${vistos.get(k)}`); else vistos.set(k, c); });
  if (repetidos.length) throw new Error(`FALLA: casos que dibujan exactamente lo mismo (no aportan): ${repetidos.join('; ')}`);
  const vacios = Object.entries(fotos).filter(([, f]) => f.filas && !(f.elementos > 10)).map(([c]) => c);
  if (vacios.length) throw new Error(`FALLA: casos que casi no dibujan nada: ${vacios.join(', ')}`);
  const guardadas = await (await fetch('/docs/herramientas/fotos_gantt_option.json', { cache: 'no-store' })).json();
  const g = plano(guardadas);
  const dif = [...new Set([...Object.keys(a), ...Object.keys(g)])].filter(k => a[k] !== g[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(g).length} huellas cambiaron:\n  ${dif.slice(0, 40).join('\n  ')}`);
  return `ganttChartOption: ${Object.keys(g).length} huellas en ${Object.keys(guardadas).length} casos, idénticas a las guardadas (y estables entre dos corridas)`;
}
