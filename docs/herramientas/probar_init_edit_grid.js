// Prueba de caracterización de initEditGrid (escenario.js): el arranque de la tabla del Editor de Ajustes (Tabulator con selección de rango, doble clic, edición, pegado desde Excel y reajuste de tamaño).
// Se sustituyen Tabulator, ResizeObserver y addEventListener por anotadores y las funciones que tocan el resto de la pantalla por un registro (nombre y argumentos); luego:
//   · ARRANQUE: se llama a initEditGrid sin Tabulator, sin #editGridTable (id cambiado un momento) y con la tabla ya creada (no hace nada), y en el caso normal; de este último se hace la huella del registro,
//     de las opciones que se le pasan a Tabulator (selección de rango, portapapeles, altura, orden…, con las funciones reemplazadas por su nombre) y de los eventos que se enganchan;
//   · EVENTOS: cada manejador anotado se dispara a mano con datos sintéticos: doble clic (columna editable o no, celda editable o bloqueada), celda editada, pegado desde Excel (poda válida e inválida, poda ya hecha
//     con aviso en singular y plural, kg/planta válido, vacío, texto y negativo, sin cambios, celdas fuera del filtro, filas desconocidas), tabla construida, redibujado, resize y el observador del panel
//     (el ancho cambia o no).
// Se corre ANTES y DESPUÉS de tocar initEditGrid. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_init_edit_grid.js', {cache:'no-store'})).text()); await probarInitEditGrid()
//   await fotosInitEditGrid()      // solo calcula (para guardar un archivo nuevo)
// Límites: la tabla es falsa (no dibuja ni edita); gridApplyCell, gridRowData, undoBatch y las funciones de tamaño se sustituyen (no se prueba su interior).
async function fotosInitEditGrid() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const hash = o => { const s = JSON.stringify(o, (k, v) => (k === 'initialSort' && Array.isArray(v) ? v.map(x => ({ column: typeof x.column === 'string' ? x.column : '[componente]', dir: x.dir })) : typeof v === 'function' ? '[fn ' + (v.name || 'anon') + ']' : (typeof v === 'number' ? +v.toFixed(6) : (v === undefined ? '__undef' : v)))); return fnv(s) + ':' + s.length; };
  const global = (0, eval);

  const reg = [];
  const pisar = {};
  const sustituir = (n, f) => {
    if (typeof window[n] !== 'function' || global(n) !== window[n]) throw new Error(`${n} no es una función global sustituible`);
    if (!(n in pisar)) pisar[n] = window[n];
    window[n] = f;
    if (global(n) !== f) throw new Error(`no se pudo sustituir ${n}`);
  };
  const txt = x => (typeof x === 'object' && x !== null ? (x.nodeType ? '<' + x.tagName + '>' : JSON.stringify(x)) : x);
  const registra = (n, devuelve) => sustituir(n, (...a) => { reg.push([n, ...a.map(txt)]); return typeof devuelve === 'function' ? devuelve(...a) : devuelve; });

  let filtraBien = true, vista = null, fresca = null;
  const mundo = { tabulator: window.Tabulator, ro: window.ResizeObserver, tabla: global('editGridTable'), add: EventTarget.prototype.addEventListener };
  const el = document.getElementById('editGridTable');
  const idEl = el && el.id;
  const grupos = global('_gridGroups');
  const idsPropios = ['g1', 'g2', 'g3'];
  const fijaTabla = t => { window.__tablaPrueba = t; global('editGridTable = window.__tablaPrueba'); delete window.__tablaPrueba; };
  const instancias = [];
  const ons = {};
  class TabulatorFalso {
    constructor(sel, opts) { this.sel = sel; this.opts = opts; instancias.push(this); reg.push(['new Tabulator', sel, opts]); }
    on(n, fn) { ons[n] = fn; reg.push(['on', n, fn === window.editGridFillWidth ? 'es editGridFillWidth' : typeof fn]); }
  }
  const observadores = [];
  class ResizeObserverFalso {
    constructor(cb) { this.cb = cb; this.vistos = []; observadores.push(this); reg.push(['new ResizeObserver']); }
    observe(t) { this.vistos.push(t); reg.push(['observe', t && t.id ? '#' + t.id : (t && t.tagName)]); }
  }
  const capt = [];

  const fotos = {};
  const arrancar = (nombre, preparar) => {
    reg.length = 0; instancias.length = 0; capt.length = 0; observadores.length = 0;
    Object.keys(ons).forEach(k => delete ons[k]);
    fijaTabla(null);
    window.Tabulator = TabulatorFalso; window.ResizeObserver = ResizeObserverFalso;
    if (el) el.id = idEl;
    if (preparar) preparar();
    EventTarget.prototype.addEventListener = function (type, fn, opts) { capt.push({ target: this === window ? 'window' : (this === document ? 'document' : this.tagName), type, fn, opts: opts === undefined ? null : opts }); };
    let error = null;
    try { initEditGrid(); } catch (e) { error = e.message; }
    EventTarget.prototype.addEventListener = mundo.add;
    const tabla = global('editGridTable');
    fotos['arranque ' + nombre] = hash({ reg: reg.slice(), error, asignada: tabla === (instancias[0] || null) ? 'la nueva' : (tabla === null ? 'null' : 'otra'), oyentes: capt.map(c => [c.target, c.type, c.fn === window.editGridFitHeight ? 'fit' : typeof c.fn, c.opts]) });
  };

  try {
    registra('editGridBuildData', [{ _id: 'datos' }]);
    registra('editGridHeight', 321);
    registra('editGridColumns', ['columnas']);
    registra('editGridUpdateCount');
    registra('editGridScrollToCampaign');
    registra('editGridFillWidth');
    registra('editGridFitHeight');
    registra('gridApplyCell');
    registra('gridRowData', id => ({ _id: id, ...fresca, _c: fresca ? fresca._c : [] }));
    registra('editGridRowMatchesFilter', f => filtraBien && f !== 'fuera');
    registra('gridViewScenario', () => vista);
    registra('undoBatch', (label, fn) => fn());
    registra('showToast');

    arrancar('sin Tabulator', () => { window.Tabulator = undefined; });
    window.Tabulator = TabulatorFalso;
    arrancar('sin #editGridTable', () => { if (el) el.id = idEl + '_oculto'; });
    if (el) el.id = idEl;
    arrancar('con la tabla ya creada', () => { fijaTabla({ ya: true }); });
    fijaTabla(null);
    arrancar('sin ResizeObserver', () => { window.ResizeObserver = undefined; });
    window.ResizeObserver = ResizeObserverFalso;
    arrancar('normal');
    const tabla = instancias[0];
    fotos['opciones de Tabulator'] = hash({ ...tabla.opts, rowFormatter: tabla.opts.rowFormatter === window.editGridRowFormatter, columns: tabla.opts.columns });

    // --- eventos
    const celda = (campo, datos, fila) => ({ getColumn: () => ({ getField: () => campo }), getData: () => datos, getRow: () => fila, edit: v => reg.push(['edit', v]) });
    const filaFalsa = datos => ({ getData: () => datos, update: d => reg.push(['row.update', d]), reformat: () => reg.push(['row.reformat']) });
    const dispara = async (nombre, evento, args, o = {}) => {
      filtraBien = o.filtra ?? true; vista = o.vista ?? null; fresca = o.fresca ?? null;
      idsPropios.forEach(id => grupos.delete(id));
      (o.grupos ?? []).forEach(id => grupos.set(id, { company: 'ACP', module: 'M', variety: 'V', rs: [] }));
      reg.length = 0;
      let error = null;
      try { await ons[evento](...args()); } catch (e) { error = e.message; }
      fotos['evento ' + nombre] = hash({ reg: reg.slice(), error });
    };
    const c = (extra = {}) => ({ f: 'ok', prune: 30, hecha: false, yieldTyped: null, ...extra });
    const dato = (extra = {}) => ({ _id: 'g1', c0p: 30, c0y: null, c1p: 40, c1y: 2, ...extra });

    await dispara('doble clic poda', 'cellDblClick', () => [null, celda('c0p', dato({ _c: [c()] }))]);
    await dispara('doble clic kg/planta', 'cellDblClick', () => [null, celda('c1y', dato({ _c: [c(), c()] }))]);
    await dispara('doble clic columna calculada', 'cellDblClick', () => [null, celda('c0m', dato({ _c: [c()] }))]);
    await dispara('doble clic columna fija', 'cellDblClick', () => [null, celda('company', dato({ _c: [c()] }))]);
    await dispara('doble clic poda hecha', 'cellDblClick', () => [null, celda('c0p', dato({ _c: [c({ hecha: { w: 1 } })] }))]);
    await dispara('doble clic kg/planta de poda hecha', 'cellDblClick', () => [null, celda('c0y', dato({ _c: [c({ hecha: { w: 1 } })] }))]);
    await dispara('doble clic fuera del filtro', 'cellDblClick', () => [null, celda('c0p', dato({ _c: [c({ f: 'fuera' })] }))]);
    await dispara('doble clic sin bloque', 'cellDblClick', () => [null, celda('c0p', dato({ _c: [null] }))]);
    await dispara('doble clic viendo escenario', 'cellDblClick', () => [null, celda('c0p', dato({ _c: [c()] }))], { vista: { id: 'x' } });

    await dispara('celda editada poda', 'cellEdited', () => { const d = dato(); return [celda('c1p', d, filaFalsa(d))]; }, { grupos: ['g1'], fresca: { x: 1, _c: [] } });
    await dispara('celda editada kg/planta', 'cellEdited', () => { const d = dato(); return [celda('c0y', d, filaFalsa(d))]; }, { grupos: ['g1'], fresca: { x: 2, _c: [] } });
    await dispara('celda editada columna calculada', 'cellEdited', () => { const d = dato(); return [celda('c0m', d, filaFalsa(d))]; });
    await dispara('celda editada columna fija', 'cellEdited', () => { const d = dato(); return [celda('licenciatario', d, filaFalsa(d))]; });

    // pegado desde Excel: cada fila pegada trae los valores nuevos; gridRowData(id) devuelve los vigentes (_c)
    const f1 = (datos, comp = true) => (comp ? { getComponent: () => filaFalsa(datos) } : filaFalsa(datos));
    const vig = (...cs) => ({ _c: cs, marca: 1 });
    await dispara('pegado sin filas', 'clipboardPasted', () => ['t', [], undefined]);
    await dispara('pegado con lista vacia', 'clipboardPasted', () => ['t', [], []]);
    await dispara('pegado fila sin id', 'clipboardPasted', () => ['t', [], [f1({})]], { grupos: ['g1'] });
    await dispara('pegado fila desconocida', 'clipboardPasted', () => ['t', [], [f1({ _id: 'zz' })]], { grupos: ['g1'] });
    await dispara('pegado poda valida', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: '35', c0y: null })]], { grupos: ['g1'], fresca: vig(c()) });
    await dispara('pegado sin componente', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 35, c0y: null }, false)]], { grupos: ['g1'], fresca: vig(c()) });
    for (const [n, v] of [['cero', 0], ['53', 53], ['texto', 'abc'], ['vacia', ''], ['uno', 1], ['52', 52]]) {
      await dispara('pegado poda ' + n, 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: v, c0y: null })]], { grupos: ['g1'], fresca: vig(c()) });
    }
    await dispara('pegado kg/planta valido', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: '2.5' })]], { grupos: ['g1'], fresca: vig(c()) });
    await dispara('pegado kg/planta sobre el tope 5.00', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: 9 })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado kg/planta justo en el tope', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: 5 })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado kg/planta cero', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: 0 })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado kg/planta vacio quita el digitado', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: '' })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado kg/planta nulo quita el digitado', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30 })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado kg/planta texto deja el vigente', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: 'x' })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado kg/planta negativo deja el vigente', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: -3 })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado sin cambios', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: 1 })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado casi igual', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: 1 + 1e-13 })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado casi igual pero distinto', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: 1 + 1e-9 })]], { grupos: ['g1'], fresca: vig(c({ yieldTyped: 1 })) });
    await dispara('pegado poda hecha uno', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 36, c0y: null })]], { grupos: ['g1'], fresca: vig(c({ hecha: { w: 1 } })) });
    await dispara('pegado poda hecha igual', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 30, c0y: null })]], { grupos: ['g1'], fresca: vig(c({ hecha: { w: 1 } })) });
    await dispara('pegado poda hecha con kg/planta', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 36, c0y: 4 })]], { grupos: ['g1'], fresca: vig(c({ hecha: { w: 1 } })) });
    await dispara('pegado poda hecha dos', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 36, c0y: null, c1p: 41, c1y: null })]], { grupos: ['g1'], fresca: vig(c({ hecha: { w: 1 } }), c({ prune: 40, hecha: { w: 2 } })) });
    await dispara('pegado fuera del filtro', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 36, c0y: 3 })]], { grupos: ['g1'], fresca: vig(c({ f: 'fuera' })) });
    await dispara('pegado con el filtro apagado', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 36, c0y: 3 })]], { grupos: ['g1'], fresca: vig(c()), filtra: false });
    await dispara('pegado con bloque nulo', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 36, c0y: 3 })]], { grupos: ['g1'], fresca: vig(null) });
    await dispara('pegado de dos campanas y dos filas', 'clipboardPasted', () => ['t', [], [f1({ _id: 'g1', c0p: 31, c0y: 2, c1p: 41, c1y: null }), f1({ _id: 'g2', c0p: 33, c0y: 9, c1p: 44, c1y: 8 }, false)]], { grupos: ['g1', 'g2'], fresca: vig(c(), c({ prune: 40, yieldTyped: 2 })) });

    await dispara('tabla construida', 'tableBuilt', () => []);
    fotos['oyente resize es editGridFitHeight'] = String(capt.some(x => x.target === 'window' && x.type === 'resize' && x.fn === window.editGridFitHeight));

    // observador del panel: el ancho cambia o no
    const obs = observadores[observadores.length - 1];
    const medidas = [0, 500, 500, 700, 0, 0, 640];
    let k = -1;
    const real = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
    Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => medidas[k] });
    reg.length = 0;
    try { medidas.forEach((_, i) => { k = i; obs.cb(); }); } finally { delete el.clientWidth; }
    fotos['observador del panel'] = hash({ reg: reg.slice(), observados: obs.vistos.map(t => t && t.id), propiedadOriginal: !!real });
  } finally {
    EventTarget.prototype.addEventListener = mundo.add;
    Object.entries(pisar).forEach(([n, f]) => { window[n] = f; });
    window.Tabulator = mundo.tabulator; window.ResizeObserver = mundo.ro;
    if (el) el.id = idEl;
    idsPropios.forEach(id => grupos.delete(id));
    fijaTabla(mundo.tabla);
  }
  return fotos;
}

async function probarInitEditGrid() {
  const base = await (await fetch('/docs/herramientas/fotos_init_edit_grid.json', { cache: 'no-store' })).json();
  const ahora = await fotosInitEditGrid();
  const claves = new Set([...Object.keys(base), ...Object.keys(ahora)]);
  const dif = [...claves].filter(k => base[k] !== ahora[k]);
  console.log(dif.length ? `FALLA: ${dif.length} de ${claves.size} huellas distintas` : `OK: ${claves.size} de ${claves.size} huellas idénticas`);
  if (dif.length) { console.log(dif.slice(0, 20).map(k => `${k}: ${base[k]} -> ${ahora[k]}`).join('\n')); throw new Error('initEditGrid cambió'); }
  return `OK ${claves.size}`;
}
