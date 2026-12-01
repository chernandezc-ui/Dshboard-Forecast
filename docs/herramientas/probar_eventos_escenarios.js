// Prueba de caracterización de wireEscenarioEvents (escenario.js): el cableado de eventos de la pantalla de Escenarios.
// wireEscenarioEvents se ejecuta UNA vez al arrancar la página. Para medirla sin duplicar los listeners reales, esta prueba la ejecuta de nuevo con
// EventTarget.prototype.addEventListener sustituido por un registro (objetivo, tipo, opciones y función) que NO engancha nada, y con wireSimLayout
// sustituida por una marca (así también queda fijado en qué punto de la secuencia se llama). Luego calcula una huella (hash) de:
//   · la secuencia de listeners registrados, en orden (objetivo, tipo, opciones): detecta si falta, sobra o cambia de orden alguno;
//   · lo que hace cada listener al dispararlo (se llama a la función registrada con un evento real cuyo target se fija a mano): qué funciones llama y con qué
//     argumentos, y cómo queda el estado (state.*, variables _sim*/_scenario*, localStorage de las preferencias, campos de texto, pestañas y paneles, escenarios).
// Las funciones que tocan el resto de la pantalla o guardan se sustituyen por registros; el reloj se congela en 28/10/2026. Se cubren caminos con y sin condición
// (con y sin ajustes pendientes, confirmar o no, Escape u otra tecla, vista apilada o lado a lado, localStorage que falla, archivos válidos e inválidos…).
// Todo lo sustituido o tocado se restaura en un finally. Se corre ANTES y DESPUÉS de tocar wireEscenarioEvents. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_eventos_escenarios.js')).text()); await probarEventosEscenarios()
//   await fotosEventosEscenarios()      // solo calcula (para guardar un archivo nuevo)
// Límites: no dispara eventos reales del navegador (llama a cada función registrada directamente); el listener de wireSimLayout y sus hijos (divisor, etc.) no se ejercitan
// (solo se fija el punto de la llamada); depende del presupuesto estándar de archivos/ (se usan sus bloques para armar los ajustes).
// IMPORTANTE: las huellas guardadas se tomaron con la ventana de MENOS de 1100 px de ancho (el riel «#simRailScenTab» solo se engancha en la disposición ancha: con ≥1100 px salen 53 listeners en vez de 52).
async function fotosEventosEscenarios() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const hash = o => { const s = JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(6) : (v === undefined ? '__undef' : v))); return fnv(s) + ':' + s.length; };
  const DateReal = Date, FECHA = new DateReal(2026, 9, 28, 12, 0, 0).getTime();
  const DateFija = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };

  const reg = [];
  const pisar = {};
  const sustituir = (n, f) => {
    if (typeof window[n] !== 'function' || (0, eval)(n) !== window[n]) throw new Error(`${n} no es una función global sustituible`);
    if (!(n in pisar)) pisar[n] = window[n];
    window[n] = f;
    if ((0, eval)(n) !== f) throw new Error(`no se pudo sustituir ${n}`);
  };
  const txt = x => (typeof x === 'object' && x !== null ? JSON.stringify(x) : x);
  const registra = n => sustituir(n, (...a) => { reg.push([n, ...a.map(txt)]); });

  // Controles de lo que devuelven las funciones sustituidas que tienen valor de retorno
  const ctl = { pend: [], bs: null, filtroActivo: false, filas: [], baseOv: {} };

  const kLS = [SIM_PEAK_KEY, SIM_DIFF_MODE_KEY, SIM_MONTH_MODE_KEY, SIM_STACK_MODE_KEY, SIM_VIEW_KEY];
  const tabs = () => [...document.querySelectorAll('.sim-tab[data-simtab]')];
  const paneles = () => Object.values(SIM_TAB_PANELS).map(id => document.getElementById(id)).filter(Boolean);
  const pg = document.getElementById('page-sim');
  const botonesVista = () => [...document.querySelectorAll('[data-diffmode],[data-monthmode],[data-stackmode],[data-simview]')];
  const g = {
    scen: state.scenarios, compare: state.compare, hl: state.highlightScenario, edit: state.editingScenarioId, base: state.baseScenarioId, color: state.currentColor, ov: state.overrides,
    yr: _simYear, peak: _simPeak, diff: _simDiffMode, month: _simMonthMode, stack: _simStackMode, view: _simView, stackBy: _simStackBy, busca: _scenarioSearch, orden: _scenarioSort, camp: _weekDetailCamp,
    rail: _simRailKey, dirty: _scenarioDirty, date: window.Date, confirm: window.confirm, setTimeout: window.setTimeout,
    ls: kLS.map(k => { try { return localStorage.getItem(k); } catch (_) { return null; } }),
    nombre: document.getElementById('scenarioName').value, desc: document.getElementById('scenarioDescription')?.value ?? null,
    tabs: tabs().map(b => [b, b.className, b.getAttribute('aria-selected')]), paneles: paneles().map(p => [p, p.className]), sbs: pg.classList.contains('sbs'),
    pickHidden: document.getElementById('scenBasePick')?.hidden, desh: botonesVista().map(b => [b, b.disabled]), setItem: Storage.prototype.setItem
  };

  const sembrar = () => {
    state.scenarios = [
      { id: 'tA', name: 'Alfa', description: 'a', color: '#2f6fed', overrides: { k1: { targetPrune: 3 } }, updatedAt: 1 },
      { id: 'tB', name: 'Beta', color: '#e83737', overrides: {}, updatedAt: 2 }
    ];
    state.compare = new Set(['tA']); state.highlightScenario = null; state.editingScenarioId = null; state.baseScenarioId = null; state.currentColor = '#123456'; state.overrides = {};
    _simYear = 'editor'; _simPeak = true; _simDiffMode = 'kg'; _simMonthMode = 'kg'; _simStackMode = 'kg'; _simView = 'line'; _simStackBy = 'licenciatario'; _scenarioSearch = '';
    _scenarioSort = 'recent'; _weekDetailCamp = null; _simRailKey = 'scen'; _scenarioDirty = false;
    document.getElementById('scenarioName').value = 'Nombre X';
    if (document.getElementById('scenarioDescription')) document.getElementById('scenarioDescription').value = 'Desc X';
    kLS.forEach(k => { try { localStorage.removeItem(k); } catch (_) { /* nada */ } });
    tabs().forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    paneles().forEach(p => p.classList.remove('active'));
    pg.classList.remove('sbs');
    botonesVista().forEach(b => { b.disabled = false; });
    const pk = document.getElementById('scenBasePick'); if (pk) pk.hidden = true;
    Object.assign(ctl, { pend: [], bs: null, filtroActivo: false, filas: [], baseOv: {} });
    window.renderGanttEdit = pisar.renderGanttEdit;
    window.confirm = msg => { reg.push(['confirm', msg]); return true; };
    reg.length = 0;
  };
  const ls = () => kLS.map(k => { try { return localStorage.getItem(k); } catch (_) { return 'ERR'; } });
  const estado = () => ({
    escenarios: state.scenarios.map(s => [s.id, s.name, s.description ?? null, s.color ?? null, s.createdAt ?? null, s.updatedAt ?? null, Object.keys(s.overrides || {}).length]),
    comparados: [...state.compare].sort(), resaltado: state.highlightScenario, edicion: state.editingScenarioId, base: state.baseScenarioId, colorActual: state.currentColor, ajustes: state.overrides,
    sim: [_simYear, _simPeak, _simDiffMode, _simMonthMode, _simStackMode, _simView, _simStackBy, _scenarioSearch, _scenarioSort, _weekDetailCamp, _simRailKey, _scenarioDirty], ls: ls(),
    campos: [document.getElementById('scenarioName').value, document.getElementById('scenarioDescription')?.value ?? null],
    tabs: tabs().map(b => [b.dataset.simtab, b.className, b.getAttribute('aria-selected')]), paneles: paneles().map(p => p.classList.contains('active')),
    picker: document.getElementById('scenBasePick')?.hidden
  });

  // --- Captura de los listeners que registra wireEscenarioEvents ---
  const capt = [];
  const desc = t => (t === window ? 'window' : t === document ? 'document' : t.id ? '#' + t.id : t.tagName.toLowerCase() + (a => (a ? `[${a}=${t.getAttribute(a)}]` : ''))(t.getAttributeNames().find(n => n.startsWith('data-'))));
  const L = (d, type, n = 0) => capt.filter(x => x.t === 'on' && x.d === d && x.type === type)[n];
  const mk = (type, props, tgt) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'target', { value: tgt });
    Object.entries(props || {}).forEach(([k, v]) => Object.defineProperty(e, k, { value: v }));
    return e;
  };
  const el = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
  const fotos = {};

  // Dispara un listener registrado: sel = [objetivo, tipo, n]; tgt = target del evento (o función que lo arma); o = { prep, props, post }
  const caso = async (nombre, sel, tgt, o = {}) => {
    sembrar();
    o.prep?.();
    const it = L(...sel);
    if (!it) { fotos['evento ' + nombre] = 'AUSENTE'; return; }
    const t = typeof tgt === 'function' ? tgt() : (tgt === undefined ? it.target : tgt);
    const ev = mk(it.type, o.props, t);
    reg.length = 0;
    let error = null;
    try { await it.fn.call(it.target, ev); } catch (e) { error = e.message; }
    fotos['evento ' + nombre] = hash({ reg: reg.slice(), estado: estado(), previene: ev.defaultPrevented, error, extra: o.post?.() ?? null });
    o.fin?.();
  };

  try {
    window.Date = DateFija;
    ['renderSim', 'renderScenarios', 'renderGanttEdit', 'persistScenarios', 'updateSaveScenarioButtons', 'setScenarioInView', 'cancelEditingScenario', 'refreshFilters', 'refreshEditGridVisuals',
      'editGridUpdateCount', 'scheduleRenderSim', 'saveCurrentAsScenario', 'saveCurrentOverridesAsCopy', 'undoLast', 'setBaseScenario', 'baseScenarioPickerOpen', 'resetCurrentAdjustments', 'showToast',
      'markScenarioDirty', 'renderEditGrid', 'undoPush', 'addToCompareIfRoom', 'simRailGo', 'simTabRefresh'].forEach(registra);
    sustituir('pendingAdjustmentKeys', () => { reg.push(['pendingAdjustmentKeys']); return ctl.pend; });
    sustituir('baseScenario', () => ctl.bs);
    sustituir('baseOverrides', () => ctl.baseOv);
    sustituir('filteredRows', () => ctl.filas);
    sustituir('editGridIsFilterActive', () => ctl.filtroActivo);
    sustituir('undoBatch', (label, fn) => { reg.push(['undoBatch', label]); fn(); });
    sustituir('wireSimLayout', () => { capt.push({ t: 'layout' }); });

    // Captura: EventTarget.prototype.addEventListener no engancha nada, solo anota
    const addOrig = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, fn, opts) { capt.push({ t: 'on', target: this, d: desc(this), type, fn, opts: opts === undefined ? '-' : JSON.stringify(opts) }); };
    try { wireEscenarioEvents(); } finally { EventTarget.prototype.addEventListener = addOrig; }
    // La captura es también una huella: orden, objetivo, tipo y opciones de cada listener (y el punto donde se llama a wireSimLayout)
    fotos['registro de listeners'] = hash(capt.map(x => (x.t === 'on' ? [x.d, x.type, x.opts] : 'wireSimLayout')));
    fotos['cantidad de listeners'] = String(capt.length);

    const alias = { setItem: Storage.prototype.setItem };
    const conFallaLS = async f => { Storage.prototype.setItem = function () { throw new Error('sin cupo'); }; try { await f(); } finally { Storage.prototype.setItem = alias.setItem; } };

    // beforeunload
    await caso('beforeunload sin cambios', ['window', 'beforeunload'], window);
    await caso('beforeunload con cambios', ['window', 'beforeunload'], window, { prep: () => { _scenarioDirty = true; } });

    // clic en los avisos «sin guardar» (delegado en document)
    const nota = cls => () => el(`<div class="unsaved-note"><button class="${cls}"><b>x</b></button></div>`).querySelector('b');
    const clickFalso = id => { const e = document.getElementById(id); e.click = (...a) => reg.push(['click ' + id, ...a.map(txt)]); return e; };
    const sinClickFalso = id => { delete document.getElementById(id).click; };
    for (const [nombre, tgt] of [['guardar', nota('un-save')], ['descartar', nota('un-discard')], ['otro', nota('un-otro')], ['fuera de la nota', () => el('<button class="un-save"></button>')]]) {
      await caso('aviso: ' + nombre, ['document', 'click', 0], tgt, { prep: () => { clickFalso('saveScenario'); clickFalso('scenDiscard'); }, fin: () => { sinClickFalso('saveScenario'); sinClickFalso('scenDiscard'); } });
    }

    // «change» delegado en document: foco, tipo de año, casilla del pico
    const sel = (cls, val) => () => { const s = el(`<select class="${cls}"><option value="${val}">${val}</option></select>`); s.value = val; return s; };
    await caso('change: foco tB', ['document', 'change', 0], sel('sim-focus-sel', 'tB'));
    await caso('change: foco vacio', ['document', 'change', 0], sel('sim-focus-sel', ''));
    for (const v of ['editor', 'real', 'sequia']) await caso('change: tipo de anio ' + v, ['document', 'change', 0], () => { const s = el('<select id="simYearSel"></select>'); s.value = v; Object.defineProperty(s, 'value', { value: v }); return s; });
    for (const on of [true, false]) await caso('change: pico ' + on, ['document', 'change', 0], () => { const c = el('<input type="checkbox" class="sim-peak-box">'); c.checked = on; return c; }, { prep: () => { _simPeak = !on; } });
    await conFallaLS(() => caso('change: pico con localStorage que falla', ['document', 'change', 0], () => { const c = el('<input type="checkbox" class="sim-peak-box">'); c.checked = false; return c; }));
    await caso('change: otro control', ['document', 'change', 0], () => el('<select class="otra"></select>'));
    await caso('change: dentro de la casilla del pico', ['document', 'change', 0], () => el('<label class="sim-peak-box"><i>x</i></label>').querySelector('i'));

    // clic delegado en document: cancelar edición y resaltado
    await caso('clic: cancelar edicion (id)', ['document', 'click', 1], () => el('<button id="cancelEditScenario"><b>x</b></button>').querySelector('b'));
    await caso('clic: cancelar edicion (atributo)', ['document', 'click', 1], () => el('<button data-cancel-edit><b>x</b></button>').querySelector('b'));
    await caso('clic: resaltar tB', ['document', 'click', 1], () => el('<li data-hl="tB"><b>x</b></li>').querySelector('b'));
    await caso('clic: soltar el resaltado', ['document', 'click', 1], () => el('<li data-hl="tB"><b>x</b></li>').querySelector('b'), { prep: () => { state.highlightScenario = 'tB'; } });
    await caso('clic: resaltar otro distinto', ['document', 'click', 1], () => el('<li data-hl="tA"><b>x</b></li>').querySelector('b'), { prep: () => { state.highlightScenario = 'tB'; } });
    await caso('clic: sin objetivo', ['document', 'click', 1], () => el('<p><b>x</b></p>').querySelector('b'));

    // filtros del Simulador y campaña del detalle semanal
    const idsFiltro = ESCENARIO_FILTER_FIELDS.map(f => f.id);
    for (const id of idsFiltro) await caso('filtro ' + id, ['#' + id, 'change', 0], undefined);
    await caso('detalle semanal', ['#weekDetailCamp', 'change', 0], { value: '27/28' });
    await caso('detalle semanal vacio', ['#weekDetailCamp', 'change', 0], { value: '' });

    // guardar
    for (const id of ['saveScenario', 'saveAsCopyScenario']) {
      await caso(id, ['#' + id, 'click', 0], undefined);
      await caso(id + ' sin nombre', ['#' + id, 'click', 0], undefined, { prep: () => { document.getElementById('scenarioName').value = ''; } });
    }

    // color del escenario actual
    const cambio = (x, id) => caso(x, ['#scenNowColor', 'input', 0], { value: '#abcdef' }, { prep: () => { state.editingScenarioId = id; } });
    await cambio('color: editando tA', 'tA');
    await cambio('color: editando tB', 'tB');
    await cambio('color: editando uno que no existe', 'zz');
    await cambio('color: sin edicion', null);
    await caso('color: sin renderGanttEdit', ['#scenNowColor', 'input', 0], { value: '#abcdef' }, { prep: () => { state.editingScenarioId = 'tA'; window.renderGanttEdit = undefined; } });
    await caso('nombre input', ['#scenarioName', 'input', 0], { value: 'x' });
    await caso('descripcion input', ['#scenarioDescription', 'input', 0], { value: 'x' });

    // búsqueda y vistas del gráfico
    await caso('busqueda', ['#scenarioSearch', 'input', 0], { value: 'alf' });
    await caso('busqueda vacia', ['#scenarioSearch', 'input', 0], { value: '' }, { prep: () => { _scenarioSearch = 'zzz'; } });
    await caso('apilar por', ['#simStackBy', 'change', 0], { value: 'variety' });
    const botones = attr => [...document.querySelectorAll(`[data-${attr}]`)].map(b => b.dataset[attr]);
    const grupos = [['diffmode', v => { _simDiffMode = v; }], ['monthmode', v => { _simMonthMode = v; }], ['stackmode', v => { _simStackMode = v; }], ['simview', v => { _simView = v; }]];
    let estabaDes = false;
    for (const [attr, poner] of grupos) {
      const valores = botones(attr);
      for (const v of valores) {
        await caso(`${attr} ${v}`, [`button[data-${attr}=${v}]`, 'click', 0], undefined);
        await caso(`${attr} ${v} ya activo`, [`button[data-${attr}=${v}]`, 'click', 0], undefined, { prep: () => poner(v) });
        await caso(`${attr} ${v} con boton deshabilitado`, [`button[data-${attr}=${v}]`, 'click', 0], undefined, {
          prep: () => { const b = document.querySelector(`[data-${attr}="${v}"]`); estabaDes = b.disabled; b.disabled = true; },
          fin: () => { document.querySelector(`[data-${attr}="${v}"]`).disabled = estabaDes; }
        });
      }
      await conFallaLS(() => caso(`${attr} ${valores[valores.length - 1]} con localStorage que falla`, [`button[data-${attr}=${valores[valores.length - 1]}]`, 'click', 0], undefined));
    }

    // orden de la lista, deshacer, presupuesto elegido
    await caso('orden de la lista', ['#scenarioSort', 'change', 0], { value: 'name' });
    await caso('deshacer', ['#scenUndo', 'click', 0], undefined);
    await caso('deshacer del cuadro', ['#editGridUndo', 'click', 0], undefined);
    await caso('presupuesto: change', ['#baseScenarioSelect', 'change', 0], { value: 'tA' });
    const activo = x => { Object.defineProperty(document, 'activeElement', { configurable: true, get: () => x }); };
    const sinActivo = () => { delete document.activeElement; };
    const retardo = () => { window.setTimeout = (f, ms) => { reg.push(['setTimeout', ms]); f(); return 0; }; };
    const sinRetardo = () => { window.setTimeout = g.setTimeout; };
    await caso('presupuesto: blur con el foco en el selector', ['#baseScenarioSelect', 'blur', 0], undefined, { prep: () => { retardo(); activo(document.getElementById('baseScenarioSelect')); }, fin: () => { sinRetardo(); sinActivo(); } });
    await caso('presupuesto: blur con el foco en otro lado', ['#baseScenarioSelect', 'blur', 0], undefined, { prep: () => { retardo(); activo(document.body); }, fin: () => { sinRetardo(); sinActivo(); } });
    const foco = () => { const b = document.getElementById('scenBaseBtn'); b.focus = (...a) => reg.push(['focus scenBaseBtn', ...a]); };
    const sinFoco = () => { delete document.getElementById('scenBaseBtn').focus; };
    await caso('presupuesto: Escape', ['#baseScenarioSelect', 'keydown', 0], undefined, { props: { key: 'Escape' }, prep: foco, fin: sinFoco });
    await caso('presupuesto: otra tecla', ['#baseScenarioSelect', 'keydown', 0], undefined, { props: { key: 'Enter' }, prep: foco, fin: sinFoco });
    await caso('presupuesto: abrir', ['#scenBaseBtn', 'click', 0], undefined);
    const pick = (oculto) => { const pk = document.getElementById('scenBasePick'); if (pk) pk.hidden = oculto; };
    await caso('pointerdown: selector oculto', ['document', 'pointerdown', 0], () => el('<div></div>'));
    await caso('pointerdown: selector visible, clic fuera', ['document', 'pointerdown', 0], () => el('<div></div>'), { prep: () => pick(false), post: () => document.getElementById('scenBasePick')?.hidden ?? null });
    await caso('pointerdown: selector visible, clic dentro', ['document', 'pointerdown', 0], () => document.getElementById('scenBasePick'), { prep: () => pick(false) });

    // descartar ajustes
    await caso('descartar sin ajustes', ['#scenDiscard', 'click', 0], undefined);
    await caso('descartar 1 ajuste (confirma)', ['#scenDiscard', 'click', 0], undefined, { prep: () => { ctl.pend = ['k1']; } });
    await caso('descartar 3 ajustes (confirma, hay presupuesto)', ['#scenDiscard', 'click', 0], undefined, { prep: () => { ctl.pend = ['k1', 'k2', 'k3']; ctl.bs = { name: 'Alfa' }; } });
    await caso('descartar 2 ajustes (no confirma)', ['#scenDiscard', 'click', 0], undefined, { prep: () => { ctl.pend = ['k1', 'k2']; window.confirm = msg => { reg.push(['confirm', msg]); return false; }; } });

    // restablecer todo
    const filas = rows.slice(0, 3), [k0, k1, k2] = filas.map(rowKey);
    await caso('restablecer: sin filtro activo', ['#editGridResetAll', 'click', 0], undefined, { prep: () => { ctl.filas = filas; } });
    await caso('restablecer: con filtro', ['#editGridResetAll', 'click', 0], undefined, {
      prep: () => { ctl.filtroActivo = true; ctl.filas = filas; ctl.baseOv = { [k0]: { targetPrune: 9, targetYield: null }, [k2]: { targetPrune: 5, targetYield: null } }; state.overrides = { [k0]: { targetPrune: 4, targetYield: null }, [k1]: { targetPrune: 7, targetYield: null }, [k2]: { targetPrune: 5, targetYield: null } }; }
    });
    await caso('restablecer: filtro sin filas', ['#editGridResetAll', 'click', 0], undefined, { prep: () => { ctl.filtroActivo = true; state.overrides = { [k0]: { targetPrune: 4, targetYield: null } }; } });

    // importar un escenario
    await caso('importar: boton', ['#scenImportBtn', 'click', 0], undefined, { prep: () => { const f = document.getElementById('scenarioImportFile'); f.click = (...a) => reg.push(['click scenarioImportFile', ...a]); }, fin: () => { delete document.getElementById('scenarioImportFile').click; } });
    const archivo = txtJson => ({ files: [{ text: async () => txtJson }], value: 'C:\\x.json' });
    let ultimo = null;
    const importa = (nombre, contenido, prep) => caso('importar: ' + nombre, ['#scenarioImportFile', 'change', 0], () => { ultimo = archivo(contenido); return ultimo; }, { prep, post: () => ultimo.value });
    await caso('importar: sin archivo', ['#scenarioImportFile', 'change', 0], () => { ultimo = { files: [], value: 'C:\\x.json' }; return ultimo; }, { post: () => ultimo.value });
    const tipo = 'acp_dashboard_scenario';
    await importa('valido, todos coinciden', JSON.stringify({ type: tipo, name: 'Importado', description: 'desc', overrides: { [k0]: { targetPrune: 6 }, [k1]: { targetPrune: 7 } } }));
    await importa('valido, coinciden algunos', JSON.stringify({ type: tipo, name: 'Importado', overrides: { [k0]: { targetPrune: 6 }, 'no existe|1|1|1|1': { targetPrune: 7 } } }));
    await importa('valido, sin ajustes', JSON.stringify({ type: tipo, name: 'Vacío', overrides: {} }));
    await importa('valido, sin nombre ni descripcion', JSON.stringify({ type: tipo, overrides: { [k0]: { targetPrune: 6 } } }));
    await importa('valido, nombre repetido', JSON.stringify({ type: tipo, name: 'Alfa', overrides: { [k1]: { targetPrune: 2 } } }));
    await importa('valido, con la lista de comparados llena', JSON.stringify({ type: tipo, name: 'Lleno', overrides: { [k0]: { targetPrune: 6 } } }), () => { state.compare = new Set(Array.from({ length: SCENARIO_COMPARE_LIMIT }, (_, i) => 'c' + i)); });
    await importa('tipo equivocado', JSON.stringify({ type: 'otro', name: 'X', overrides: {} }));
    await importa('sin ajustes como objeto', JSON.stringify({ type: tipo, name: 'X', overrides: 'no' }));
    await importa('ajustes nulos', JSON.stringify({ type: tipo, name: 'X', overrides: null }));
    await importa('JSON roto', '{no es json');
    await importa('JSON nulo', 'null');

    // pestañas internas (las que están en la página al cablear)
    const botonesTab = capt.filter(x => x.t === 'on' && x.type === 'click' && x.target.matches?.('.sim-tab[data-simtab]'));
    fotos['pestanas cableadas'] = hash(botonesTab.map(x => x.d));
    const lado = on => () => { pg.classList.toggle('sbs', on); };
    for (const x of botonesTab) {
      const d = x.d, n = capt.filter(y => y.t === 'on' && y.type === 'click' && y.d === d).indexOf(x);
      await caso(`pestana ${d} apilada`, [d, 'click', n], undefined, { prep: lado(false) });
      await caso(`pestana ${d} lado a lado`, [d, 'click', n], undefined, { prep: lado(true) });
    }
  } finally {
    Object.entries(pisar).forEach(([n, f]) => { window[n] = f; });
    window.confirm = g.confirm; window.setTimeout = g.setTimeout; window.Date = g.date; Storage.prototype.setItem = g.setItem;
    try { delete document.activeElement; } catch (_) { /* nada */ }
    ['saveScenario', 'scenDiscard', 'scenarioImportFile'].forEach(id => { delete document.getElementById(id)?.click; });
    delete document.getElementById('scenBaseBtn')?.focus;
    state.scenarios = g.scen; state.compare = g.compare; state.highlightScenario = g.hl; state.editingScenarioId = g.edit; state.baseScenarioId = g.base; state.currentColor = g.color; state.overrides = g.ov;
    _simYear = g.yr; _simPeak = g.peak; _simDiffMode = g.diff; _simMonthMode = g.month; _simStackMode = g.stack; _simView = g.view; _simStackBy = g.stackBy; _scenarioSearch = g.busca;
    _scenarioSort = g.orden; _weekDetailCamp = g.camp; _simRailKey = g.rail; _scenarioDirty = g.dirty;
    document.getElementById('scenarioName').value = g.nombre; if (document.getElementById('scenarioDescription')) document.getElementById('scenarioDescription').value = g.desc;
    kLS.forEach((k, i) => { try { if (g.ls[i] == null) localStorage.removeItem(k); else localStorage.setItem(k, g.ls[i]); } catch (_) { /* nada */ } });
    g.tabs.forEach(([b, c, a]) => { b.className = c; if (a == null) b.removeAttribute('aria-selected'); else b.setAttribute('aria-selected', a); });
    g.paneles.forEach(([p, c]) => { p.className = c; });
    pg.classList.toggle('sbs', g.sbs);
    g.desh.forEach(([b, d]) => { b.disabled = d; });
    const pk = document.getElementById('scenBasePick'); if (pk) pk.hidden = g.pickHidden;
  }
  return fotos;
}

async function probarEventosEscenarios() {
  if (innerWidth >= 1100) throw new Error(`Ventana de ${innerWidth} px: la prueba exige menos de 1100 px (ver el encabezado). Reducir el ancho y recargar la página.`);
  const fotos = await fotosEventosEscenarios();
  const guardadas = await (await fetch('/docs/herramientas/fotos_eventos_escenarios.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `wireEscenarioEvents: ${Object.keys(guardadas).length} huellas idénticas a las guardadas`;
}
