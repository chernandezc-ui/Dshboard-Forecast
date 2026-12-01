// Prueba de caracterización de renderScenarios / renderScenariosList (escenario.js): la lista de escenarios guardados del panel derecho de Escenarios.
// Con escenarios sintéticos (sobre bloques reales del presupuesto) y el reloj congelado, calcula una huella (hash) de:
//   · el HTML de la lista, la barra de búsqueda y el selector del presupuesto, en 13 estados (sin escenarios, búsqueda sin resultados, varios escenarios, escenarios que no aplican a la campaña
//     vista, resaltado, en edición, comparados, presupuesto elegido, escenario del Excel, sin ajustes, más de 5 para mostrar la barra de búsqueda…);
//   · lo que hace cada botón y casilla de la lista (comparar, límite de 12, color, modificar, duplicar, descargar, usar como presupuesto con y sin confirmar, eliminar con y sin confirmar,
//     eliminar el presupuesto, el resaltado y el que está en edición): qué funciones llama, con qué argumentos, y cómo queda el estado (escenarios, comparados, presupuesto, resaltado, edición).
// Las funciones que tocan el resto de la pantalla o guardan se sustituyen por registros; las que arman la lista se ejecutan de verdad.
// Se corre ANTES y DESPUÉS de tocar renderScenarios. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_lista_escenarios.js')).text()); await probarListaEscenarios()
//   fotosListaEscenarios()      // solo calcula (para guardar un archivo nuevo)
// IMPORTANTE: las huellas guardadas se tomaron con la ventana de 1100 px o MÁS de ancho (con menos, 28 de 30 salen distintas aunque el código no cambie).
// Calcula con todas las campañas en año neutral (PODA_YEAR_BY_CAMPAIGN vacío: lo pone y lo restaura sola, en memoria) y con la matriz y la siembra de la base.
// Límites: depende del presupuesto estándar de archivos/ (los impactos salen de él); sin precios cargados (el ingreso del globo no se ejercita); se prueba con el selector «Tipo de año» en «Según el Editor».
function fotosListaEscenarios() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const hash = o => { const s = JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(6) : v)); return fnv(s) + ':' + s.length; };
  const DateReal = Date, FECHA = new DateReal(2026, 9, 28, 12, 0, 0).getTime();
  const DateFija = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };
  const T1 = new DateReal(2026, 9, 20, 9, 30).getTime(), T2 = new DateReal(2026, 9, 25, 16, 45).getTime();

  const ovDe = (camp, n) => Object.fromEntries(rows.filter(r => r.campaign === camp && r.base_prune != null).slice(0, n).map(r => [rowKey(r), { targetPrune: r.base_prune + 2, targetYield: null }]));
  const base = () => ([
    { id: 'tA', name: 'Alfa <b>&"x"', description: 'Con "comillas" & más', color: '#2f6fed', createdAt: T1, updatedAt: T1, overrides: ovDe('27/28', 5) },
    { id: 'tB', name: 'Beta', createdAt: T1, updatedAt: T2, overrides: ovDe('26/27', 3) },
    { id: 'tC', name: 'Gamma vacío', color: '#e83737', overrides: {} },
    { id: 'excel_ppto', name: 'Presupuesto del Excel', system: 'excel', description: 'El presupuesto original del archivo de Excel, sin ajustes.', color: '#FFC000', createdAt: T1, updatedAt: T1, overrides: {} }
  ]);
  const muchos = () => Array.from({ length: 13 }, (_, i) => ({ id: `m${i + 1}`, name: `Muchos ${i + 1}`, color: '#0f6a57', createdAt: T1, updatedAt: T1, overrides: ovDe('27/28', 2) }));

  const reg = [];
  const pisar = {};
  const sustituir = (n, f) => { pisar[n] = window[n]; window[n] = f; };
  const registra = n => sustituir(n, (...a) => { reg.push([n, ...a.map(x => (typeof x === 'object' ? JSON.stringify(x) : x))]); });
  const g = { scen: state.scenarios, compare: state.compare, hl: state.highlightScenario, edit: state.editingScenarioId, base: state.baseScenarioId, busca: _scenarioSearch, camps: [...getFilterValue('campaign')], date: window.Date, yr: _simYear, confirm: window.confirm, anio: { ...PODA_YEAR_BY_CAMPAIGN } };
  const poneAnio = o => { Object.keys(PODA_YEAR_BY_CAMPAIGN).forEach(k => delete PODA_YEAR_BY_CAMPAIGN[k]); Object.assign(PODA_YEAR_BY_CAMPAIGN, o); }; // solo en memoria (no podaYearSet: escribe en el navegador y la base)
  const fc = getFilterValue('campaign');

  const sembrar = o => {
    state.scenarios = o.scen ?? base(); state.compare = new Set(o.compare ?? []); state.highlightScenario = o.hl ?? null; state.editingScenarioId = o.edit ?? null; state.baseScenarioId = o.base ?? null;
    _scenarioSearch = o.busca ?? ''; fc.clear(); (o.camps ?? ['27/28']).forEach(c => fc.add(c)); reg.length = 0;
  };
  const estado = () => ({ escenarios: state.scenarios.map(s => [s.id, s.name, s.color ?? null, s.updatedAt ?? null]), comparados: [...state.compare].sort(), base: state.baseScenarioId, resaltado: state.highlightScenario, edicion: state.editingScenarioId });
  const foto = () => ({
    lista: document.getElementById('scenarioList').innerHTML, barra: document.getElementById('scenarioToolbar')?.style.display ?? null,
    selector: document.getElementById('baseScenarioSelect')?.innerHTML ?? null, nombreBase: document.getElementById('scenBaseName')?.textContent ?? null
  });
  const lista = () => document.getElementById('scenarioList');
  const fotos = {};
  try {
    window.Date = DateFija; _simYear = 'editor'; poneAnio({}); // todas las campañas en año neutral
    // El HTML de la lista, con todo lo que toca el resto de la pantalla sustituido por un registro
    ['renderSim', 'renderGanttEdit', 'persistScenarios', 'persistBaseScenario', 'showToast', 'editScenarioInPlace', 'duplicateScenario', 'downloadScenario', 'setBaseScenario', 'editGridSyncView', 'gridRefreshAll',
      'refreshEditGridVisuals', 'cancelEditingScenario', 'markScenarioDirty', 'syncExcelScenario'].forEach(registra);
    const estados = {
      'sin escenarios': { scen: [] },
      'busqueda sin resultados': { busca: 'zzz' },
      'busqueda con resultados': { busca: 'alf' },
      'varios en 27/28': { compare: ['tA'] },
      'varios en 26/27 (A no aplica)': { camps: ['26/27'] },
      'dos campanas': { camps: ['26/27', '27/28'], compare: ['tA', 'tB'] },
      'resaltado': { hl: 'tA', compare: ['tA'] },
      'en edicion': { edit: 'tA', compare: ['tA'] },
      'presupuesto es A': { base: 'tA', compare: ['tB', 'excel_ppto'], camps: ['26/27', '27/28'] },
      'sin ajustes propios': { compare: ['tC'] },
      'mas de cinco (barra de busqueda)': { scen: [...base(), ...muchos()].slice(0, 9) },
      'sin campana en el filtro': { camps: [] },
      'campana sin escenarios': { camps: ['29/30'] }
    };
    for (const [n, o] of Object.entries(estados)) { sembrar(o); renderScenarios(); fotos['html ' + n] = hash({ ...foto(), registro: reg.slice() }); }

    // Lo que hace cada botón (en un estado con todo a la vista)
    const dos = { camps: ['26/27', '27/28'] };
    const accion = (nombre, o, hacer, confirma) => {
      sembrar({ ...dos, ...o }); renderScenarios(); reg.length = 0;
      window.confirm = msg => { reg.push(['confirm', msg]); return confirma !== false; };
      hacer();
      fotos['accion ' + nombre] = hash({ registro: reg.slice(), estado: estado(), lista: lista().innerHTML });
    };
    const el = sel => lista().querySelector(sel);
    const marca = (id, on) => { const c = el(`[data-scen="${id}"]`); c.checked = on; c.dispatchEvent(new Event('change', { bubbles: true })); };
    accion('marcar comparar', { compare: [] }, () => marca('tA', true));
    accion('desmarcar comparar', { compare: ['tA', 'tB'] }, () => marca('tA', false));
    accion('limite de 12 al marcar', { scen: muchos(), compare: Array.from({ length: 12 }, (_, i) => `m${i + 1}`) }, () => marca('m13', true));
    accion('cambiar color', { compare: ['tA'] }, () => { const c = el('[data-color="tA"]'); c.value = '#112233'; c.dispatchEvent(new Event('change', { bubbles: true })); });
    accion('modificar', {}, () => el('[data-edit="tA"]').click());
    accion('duplicar', {}, () => el('[data-dup="tA"]').click());
    accion('descargar', {}, () => el('[data-dl="tA"]').click());
    accion('presupuesto: confirma', {}, () => el('[data-base="tA"]').click(), true);
    accion('presupuesto: no confirma', {}, () => el('[data-base="tA"]').click(), false);
    accion('presupuesto: quitar el que lo es', { base: 'tA' }, () => el('[data-base="tA"]').click());
    accion('presupuesto: estrella del Excel', { base: 'tA' }, () => el('[data-base="excel_ppto"]').click());
    accion('eliminar: no confirma', { compare: ['tA'] }, () => el('[data-del="tA"]').click(), false);
    accion('eliminar: confirma', { compare: ['tA', 'tB'] }, () => el('[data-del="tA"]').click(), true);
    accion('eliminar el presupuesto', { base: 'tA', compare: ['tB'] }, () => el('[data-del="tA"]').click(), true);
    accion('eliminar el resaltado', { hl: 'tA', compare: ['tA'] }, () => el('[data-del="tA"]').click(), true);
    accion('eliminar el que se edita', { edit: 'tA', compare: ['tA'] }, () => el('[data-del="tA"]').click(), true);
    accion('eliminar uno cualquiera con otro resaltado', { hl: 'tB', edit: 'tB', compare: ['tA', 'tB'] }, () => el('[data-del="tA"]').click(), true);
  } finally {
    Object.entries(pisar).forEach(([n, f]) => { window[n] = f; });
    window.confirm = g.confirm;
    state.scenarios = g.scen; state.compare = g.compare; state.highlightScenario = g.hl; state.editingScenarioId = g.edit; state.baseScenarioId = g.base; _scenarioSearch = g.busca; _simYear = g.yr;
    fc.clear(); g.camps.forEach(c => fc.add(c)); window.Date = g.date; poneAnio(g.anio);
    renderScenarios(); // repinta la lista con los rótulos de año restaurados
  }
  return fotos;
}

async function probarListaEscenarios() {
  if (innerWidth < 1100) throw new Error(`Ventana de ${innerWidth} px: la prueba exige 1100 px o más (ver el encabezado). Ensanchar la ventana y recargar la página.`);
  const fotos = fotosListaEscenarios();
  const guardadas = await (await fetch('/docs/herramientas/fotos_lista_escenarios.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `renderScenarios: ${Object.keys(guardadas).length} huellas idénticas a las guardadas`;
}
