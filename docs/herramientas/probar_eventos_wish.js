// Prueba de caracterización de initWishModule (wishlist.js): los eventos del arranque del Wish List (casilla de precios, desplegable «Comparar», selectores de referencia y brecha, botones de precios).
// 1) Registro: se sustituye EventTarget.prototype.addEventListener por un anotador (no engancha nada) y se llama a initWishModule: se anota quién registra qué (destino, tipo, opciones, en orden).
// 2) Comportamiento: cada listener anotado se dispara a mano con un evento sintético en varios estados (marcar/desmarcar presupuesto, actual y escenarios; límite de comparación; «solo»; quitar todos; marcar
//    todos con y sin cupo; buscar; clic fuera; Escape con el desplegable abierto o cerrado; resize; scroll de la página, de un contenedor y de otro; selectores; botones de precios; importar archivo). Las funciones
//    que tocan el resto de la pantalla se sustituyen por un registro (nombre y argumentos); de cada caso se hace la huella de ese registro, del estado (comparados, resaltado, WISH_UI) y de si previno el evento.
// Se corre ANTES y DESPUÉS de tocar initWishModule. Uso (consola de la página, servidor en marcha, ventana de menos de 1100 px por si cambian los controles):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_eventos_wish.js')).text()); await probarEventosWish()
//   await fotosEventosWish()      // solo calcula (para guardar un archivo nuevo)
// Límites: no dispara eventos reales del navegador (llama a cada función anotada directamente); initWishPriceTable y loadWishPrices se sustituyen (no se prueba su interior).
async function fotosEventosWish() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const hash = o => { const s = JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(6) : (v === undefined ? '__undef' : v))); return fnv(s) + ':' + s.length; };

  const reg = [];
  const pisar = {};
  const sustituir = (n, f) => {
    if (typeof window[n] !== 'function' || (0, eval)(n) !== window[n]) throw new Error(`${n} no es una función global sustituible`);
    if (!(n in pisar)) pisar[n] = window[n];
    window[n] = f;
    if ((0, eval)(n) !== f) throw new Error(`no se pudo sustituir ${n}`);
  };
  const txt = x => (typeof x === 'object' && x !== null ? (x.nodeType ? '<' + x.tagName + '>' : JSON.stringify(x)) : x);
  const registra = n => sustituir(n, (...a) => { reg.push([n, ...a.map(txt)]); });

  // Cajas del desplegable (las de la página): se abren o cierran a mano; cmpDdSetOpen está sustituida, así que solo cambia la clase «open».
  const cajasReales = () => [...document.querySelectorAll('.cmp-chips')];
  const clasesCajas = cajasReales().map(b => [b, b.className]);
  const abrir = idx => cajasReales().forEach((b, i) => b.classList.toggle('open', idx.includes(i)));
  cajasReales().forEach(b => { const t = b.querySelector('[data-cmp-toggle]'); if (t) t.focus = () => reg.push(['focus toggle']); });

  const g = {
    compare: state.compare, scen: state.scenarios, hl: state.highlightScenario, base: state.baseScenarioId, ui: { ...WISH_UI }, hide: WISH_UI.cmpHide, prices: window.WISH_PRICES, add: EventTarget.prototype.addEventListener
  };
  const sembrar = (o = {}) => {
    state.scenarios = [{ id: 'tA', name: 'A', overrides: {} }, { id: 'tB', name: 'B', overrides: {} }, { id: 'tC', name: 'C', overrides: {} }, { id: 'tD', name: 'D', overrides: {} }];
    state.compare = new Set(o.compare ?? []); state.highlightScenario = o.hl ?? null; state.baseScenarioId = o.base ?? null;
    Object.assign(WISH_UI, { showPrice: false, cmpHide: new Set(o.hide ?? []), cmpRef: o.ref ?? 'base', gapVs: null, cmpQuery: '' });
    abrir(o.abiertas ?? []);
    reg.length = 0;
  };
  const estado = () => ({ comparados: [...state.compare].sort(), resaltado: state.highlightScenario, escenarios: state.scenarios.map(s => s.id), base: state.baseScenarioId, ui: { ...WISH_UI, cmpHide: [...WISH_UI.cmpHide].sort() } });

  const capt = [];
  const vistos = {};
  const desc = t => {
    if (t === window) return 'window';
    if (t === document) return 'document';
    const d = t.id ? '#' + t.id : t.tagName.toLowerCase() + '.' + String(t.className).split(' ')[0];
    const lista = vistos[d] || (vistos[d] = []);
    if (!lista.includes(t)) lista.push(t);
    return d + '~' + lista.indexOf(t);
  };
  const L = (d, type) => capt.find(x => x.d === d && x.type === type);
  const mk = (type, props, tgt) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'target', { value: tgt });
    Object.entries(props || {}).forEach(([k, v]) => Object.defineProperty(e, k, { value: v }));
    return e;
  };
  const el = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
  const sinData = () => el('<span></span>');
  const fotos = {};
  const caso = async (nombre, d, type, tgt, o = {}) => {
    sembrar(o);
    const it = L(d, type);
    if (!it) { fotos['evento ' + nombre] = 'AUSENTE'; return; }
    const t = typeof tgt === 'function' ? tgt() : (tgt === undefined ? it.target : tgt);
    const ev = mk(type, o.props, t);
    reg.length = 0;
    let error = null;
    try { await it.fn.call(it.target, ev); } catch (e) { error = e.message; }
    fotos['evento ' + nombre] = hash({ reg: reg.slice(), estado: estado(), previene: ev.defaultPrevented, error, checked: t && 'checked' in t ? t.checked : null, extra: o.post?.() ?? null });
  };

  try {
    ['renderSim', 'renderScenarios', 'showToast', 'editGridSyncView', 'gridRefreshAll', 'cmpDdSetOpen', 'cmpDdApplyQuery', 'cmpDdCloseAll', 'wishApplyFill', 'wishClearPrices', 'wishDownloadPrices',
      'wishImportPrices', 'initWishPriceTable'].forEach(registra);
    sustituir('loadWishPrices', () => { reg.push(['loadWishPrices']); return { convencional: [], organico: [] }; });
    EventTarget.prototype.addEventListener = function (type, fn, opts) { capt.push({ d: desc(this), type, fn, target: this, opts: opts ?? null }); };
    reg.length = 0;
    sembrar();
    initWishModule();
    EventTarget.prototype.addEventListener = g.add;
    fotos['registro de listeners'] = hash(capt.map(x => [x.d, x.type, x.opts, x.fn === pisar.wishApplyFill || x.fn === window.wishApplyFill ? 'wishApplyFill' : x.fn === window.wishClearPrices ? 'wishClearPrices' : x.fn === window.wishDownloadPrices ? 'wishDownloadPrices' : x.fn === window.cmpDdCloseAll ? 'cmpDdCloseAll' : 'closure']));
    fotos['llamadas al arrancar'] = hash(reg.slice());
    fotos['cantidad de listeners'] = String(capt.length);
    fotos['listeners por destino'] = hash(capt.map(x => x.d + ':' + x.type));

    const cajasIds = capt.filter(x => x.d.startsWith('div.cmp-chips') && x.type === 'change').map(x => x.d);
    const ultima = cajasIds[cajasIds.length - 1];
    for (const d of [...new Set([cajasIds[0], ultima])].filter(Boolean)) {
      const p = d === cajasIds[0] ? 'primera caja' : 'ultima caja';
      const chk = (id, checked) => () => { const e = el(`<input type="checkbox" data-cmp="${id}">`); e.checked = checked; return e; };
      await caso(`${p} change fuera de un control`, d, 'change', sinData);
      await caso(`${p} change presupuesto marcado`, d, 'change', chk('base', true), { hide: ['base'] });
      await caso(`${p} change presupuesto desmarcado`, d, 'change', chk('base', false));
      await caso(`${p} change actual marcado`, d, 'change', chk('cur', true), { hide: ['cur'] });
      await caso(`${p} change actual desmarcado`, d, 'change', chk('cur', false));
      await caso(`${p} change escenario marcado`, d, 'change', chk('tA', true), { compare: ['tB'] });
      await caso(`${p} change escenario desmarcado`, d, 'change', chk('tB', false), { compare: ['tA', 'tB'] });
      await caso(`${p} change escenario al limite`, d, 'change', chk('tD', true), { compare: Array.from({ length: SCENARIO_COMPARE_LIMIT }, (_, i) => 'x' + i) });
      await caso(`${p} click solo`, d, 'click', () => el('<button data-cmp-only="tA"></button>'), { compare: ['tB', 'tC'], hide: ['base'], ref: 'tC', hl: 'tB' });
      await caso(`${p} click solo (hl vale __current__)`, d, 'click', () => el('<button data-cmp-only="tA"></button>'), { compare: ['tB'], ref: 'tA', hl: '__current__' });
      await caso(`${p} click solo (hl sigue comparandose)`, d, 'click', () => el('<button data-cmp-only="tA"></button>'), { compare: ['tA'], hl: 'tA' });
      await caso(`${p} click solo base`, d, 'click', () => el('<button data-cmp-only="base"></button>'), { compare: ['tA', 'tB'], ref: 'tA', hl: 'tA' });
      await caso(`${p} click abrir`, d, 'click', () => el('<button data-cmp-toggle></button>'));
      await caso(`${p} click quitar todos`, d, 'click', () => el('<button data-cmp-none></button>'), { compare: ['tA', 'tB'], ref: 'tB', hl: 'tB' });
      await caso(`${p} click marcar todos con cupo`, d, 'click', () => el('<button data-cmp-all></button>'), { compare: ['tA'] });
      await caso(`${p} click marcar todos con presupuesto elegido`, d, 'click', () => el('<button data-cmp-all></button>'), { compare: ['tA'], base: 'tB' });
      await caso(`${p} click marcar todos sin cupo suficiente`, d, 'click', () => el('<button data-cmp-all></button>'), { compare: Array.from({ length: SCENARIO_COMPARE_LIMIT - 2 }, (_, i) => 'x' + i) });
      await caso(`${p} click marcar todos sin cupo`, d, 'click', () => el('<button data-cmp-all></button>'), { compare: Array.from({ length: SCENARIO_COMPARE_LIMIT }, (_, i) => 'x' + i) });
      await caso(`${p} click en otra parte`, d, 'click', sinData);
      await caso(`${p} input buscador`, d, 'input', () => { const e = el('<input data-cmp-q>'); e.value = 'alfa'; return e; });
      await caso(`${p} input otro campo`, d, 'input', () => { const e = el('<input>'); e.value = 'zzz'; return e; });
    }
    // Documento y ventana
    await caso('document click fuera de las cajas', 'document', 'click', sinData);
    await caso('document click dentro de una caja', 'document', 'click', () => el('<div class="cmp-chips"><span></span></div>').firstElementChild);
    for (const k of ['Escape', 'Enter']) {
      await caso(`document tecla ${k} con caja abierta`, 'document', 'keydown', undefined, { props: { key: k }, abiertas: [1] });
      await caso(`document tecla ${k} sin caja abierta`, 'document', 'keydown', undefined, { props: { key: k } });
    }
    await caso('window resize', 'window', 'resize', undefined);
    await caso('window scroll de la pagina', 'window', 'scroll', () => document, { abiertas: [0] });
    await caso('window scroll de un contenedor que la lleva', 'window', 'scroll', () => cajasReales()[0].parentElement, { abiertas: [0] });
    await caso('window scroll de otro contenedor', 'window', 'scroll', () => document.createElement('div'), { abiertas: [0] });
    await caso('window scroll de la propia caja', 'window', 'scroll', () => cajasReales()[0], { abiertas: [0, 1] });
    await caso('window scroll con las cajas cerradas', 'window', 'scroll', () => document);
    // Selectores y botones
    const refs = capt.filter(x => x.target.classList?.contains('cmp-ref')).map(x => x.d);
    for (const d of refs) await caso(`${d} change`, d, 'change', () => ({ value: 'tB' }));
    await caso('wishShowPrice marcado', '#wishShowPrice~0', 'change', () => ({ checked: true }));
    await caso('wishShowPrice desmarcado', '#wishShowPrice~0', 'change', () => ({ checked: false }));
    await caso('wishGapVs change', '#wishGapVs~0', 'change', () => ({ value: 'tC' }));
    await caso('wishFillApply click', '#wishFillApply~0', 'click', undefined);
    await caso('wishPricesClear click', '#wishPricesClear~0', 'click', undefined);
    await caso('wishPricesDownload click', '#wishPricesDownload~0', 'click', undefined);
    const arch = { name: 'p.xlsx' };
    await caso('wishPricesImport con archivo', '#wishPricesImport~0', 'change', () => ({ files: [arch], value: 'C:\\p.xlsx' }), { post: () => null });
    await caso('wishPricesImport sin archivo', '#wishPricesImport~0', 'change', () => ({ files: [], value: 'x' }));
  } finally {
    EventTarget.prototype.addEventListener = g.add;
    Object.entries(pisar).forEach(([n, f]) => { window[n] = f; });
    state.compare = g.compare; state.scenarios = g.scen; state.highlightScenario = g.hl; state.baseScenarioId = g.base;
    Object.assign(WISH_UI, g.ui); WISH_UI.cmpHide = g.hide; window.WISH_PRICES = g.prices;
    clasesCajas.forEach(([b, c]) => { b.className = c; const t = b.querySelector('[data-cmp-toggle]'); if (t) delete t.focus; });
  }
  return fotos;
}

async function probarEventosWish() {
  if (innerWidth >= 1100) throw new Error(`Ventana de ${innerWidth} px: la prueba exige menos de 1100 px (ver el encabezado). Reducir el ancho y recargar la página.`);
  const fotos = await fotosEventosWish();
  const guardadas = await (await fetch('/docs/herramientas/fotos_eventos_wish.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `initWishModule: ${Object.keys(guardadas).length} huellas idénticas a las guardadas`;
}
