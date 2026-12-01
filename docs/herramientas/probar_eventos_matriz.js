// Prueba de caracterización de initMatrizCurvas (matrizCurvas.js): los eventos de la pestaña «Matriz y curvas» (pestañas, transición, matriz de poda y editor de curvas propias).
// 1) Registro: se sustituye EventTarget.prototype.addEventListener por un anotador (no engancha nada) y se llama a initMatrizCurvas: se anota quién registra qué (destino, tipo, orden).
// 2) Comportamiento: cada listener anotado se dispara a mano con un evento sintético en varios estados (restablecer con y sin confirmar, semana inválida / repetida / válida, variedad nueva rechazada o aceptada,
//    curva real con y sin tiempo de formación, agregar y quitar filas con y sin selección, normalizar con suma 0 o positiva, selectores). Las funciones que tocan el resto de la pantalla se sustituyen por un
//    registro (nombre y argumentos); de cada caso se hace la huella de ese registro, del estado (MX_UI, OC_UI, TR_UI y los campos que toca) y de las confirmaciones pedidas.
// Se corre ANTES y DESPUÉS de tocar initMatrizCurvas. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_eventos_matriz.js', {cache:'no-store'})).text()); await probarEventosMatriz()
//   await fotosEventosMatriz()      // solo calcula (para guardar un archivo nuevo)
// Límites: no dispara eventos reales del navegador (llama a cada función anotada directamente); los renders y la matriz se sustituyen (no se prueba su interior).
async function fotosEventosMatriz() {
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
  const registra = (n, devuelve) => sustituir(n, (...a) => { reg.push([n, ...a.map(txt)]); return typeof devuelve === 'function' ? devuelve(...a) : devuelve; });

  let confirma = true;
  const confirmReal = window.confirm;
  let uso = { addWeek: null, addVariety: true, realPoints: null };
  const campos = ['mxAddWeek', 'mxNewVar', 'mxCopyFrom', 'ocRealPoda'].map(id => document.getElementById(id));
  const camposGuardados = campos.map(e => e && e.value);
  const useReal = document.getElementById('ocUseReal');
  const useRealDisabled = useReal.disabled;
  const g = { mx: { ...MX_UI }, oc: { ...OC_UI }, tr: { ...TR_UI }, add: EventTarget.prototype.addEventListener };
  const sembrar = (o = {}) => {
    Object.assign(MX_UI, { variety: o.variety ?? 'BILOXI' });
    Object.assign(TR_UI, { fundo: null, metric: 'tf', camp: null });
    OC_UI.w = { company: 'ACP', variety: 'BILOXI', module: 'M1', mode: o.mode ?? 'absolute', enabled: true, points: JSON.parse(JSON.stringify(o.points ?? [{ week: 20, pct: 30 }, { week: 21, pct: 70 }])) };
    OC_UI.realPoda = o.realPoda ?? '';
    OC_UI.table = o.sel ? { getSelectedRows: () => o.sel.map(p => ({ getPosition: () => p })) } : (o.tabla ? { getSelectedRows: () => [] } : null);
    OC_UI.built = !!(o.sel || o.tabla);
    uso = { addWeek: o.addWeek ?? null, addVariety: o.addVariety ?? true, realPoints: o.realPoints ?? null };
    confirma = o.confirma ?? true;
    reg.length = 0;
  };
  const estado = () => ({ mx: { variety: MX_UI.variety }, tr: { fundo: TR_UI.fundo, camp: TR_UI.camp, metric: TR_UI.metric }, w: OC_UI.w, realPoda: OC_UI.realPoda, useRealDisabled: useReal.disabled, campos: campos.map(e => e && e.value) });

  const capt = [];
  const vistos = {};
  const desc = t => {
    if (t === window) return 'window';
    if (t === document) return 'document';
    if (t.id) return '#' + t.id;
    const d = t.tagName.toLowerCase() + '[' + Object.entries(t.dataset).map(([k, v]) => k + '=' + v).join(',') + ']';
    const lista = vistos[d] || (vistos[d] = []);
    if (!lista.includes(t)) lista.push(t);
    return d + '~' + lista.indexOf(t);
  };
  const L = (d, type) => capt.find(x => x.d === d && x.type === type);
  const mk = (type, tgt) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'target', { value: tgt });
    return e;
  };
  const fotos = {};
  const caso = async (nombre, d, type, tgt, o = {}) => {
    sembrar(o);
    const it = L(d, type);
    if (!it) { fotos['evento ' + nombre] = 'AUSENTE'; return; }
    (o.pre || (() => {}))();
    const t = tgt === undefined ? it.target : tgt;
    const ev = mk(type, t);
    reg.length = 0;
    let error = null;
    try { await it.fn.call(it.target, ev); } catch (e) { error = e.message; }
    fotos['evento ' + nombre] = hash({ reg: reg.slice(), estado: estado(), previene: ev.defaultPrevented, error });
  };
  const val = (value, extra = {}) => ({ value, checked: !!extra.checked });

  try {
    EventTarget.prototype.addEventListener = function (type, fn, opts) { capt.push({ target: this, d: desc(this), type, fn, opts: opts === undefined ? null : opts }); };
    for (const n of ['renderTransitionTab', 'mcShowTab', 'renderMatrixEditor', 'podaMatrixResetVariety', 'podaMatrixCommit', 'podaMatrixResetAll', 'ocLoad', 'renderOwnEditor', 'ocRenderSum', 'ocRenderChart', 'ocRenderStatus', 'ocSyncTable', 'ocSave', 'ocDelete', 'showToast']) registra(n);
    registra('podaMatrixAddWeek', (v, w) => uso.addWeek);
    registra('podaMatrixAddVariety', () => uso.addVariety);
    registra('ocFundo', () => 'ACP');
    registra('ocRealPoints', () => uso.realPoints);
    window.confirm = m => { reg.push(['confirm', m]); return confirma; };
    initMatrizCurvas();
    EventTarget.prototype.addEventListener = g.add;
    fotos['registro de listeners'] = hash(capt.map(x => [x.d, x.type, x.opts, typeof x.fn]));
    fotos['cantidad de listeners'] = String(capt.length);

    for (const b of document.querySelectorAll('[data-mctab]')) await caso('pestana ' + b.dataset.mctab, desc(b), 'click', b);
    await caso('trFundo change', '#trFundo', 'change', val('QALI'));
    await caso('trCamp change', '#trCamp', 'change', val('26/27'));
    for (const b of document.querySelectorAll('[data-trmetric]')) await caso('metrica ' + b.dataset.trmetric, desc(b), 'click', b);

    await caso('mxVariety change', '#mxVariety', 'change', val('ATLAS'));
    await caso('mxResetVar sin variedad', '#mxResetVar', 'click', undefined, { variety: '' });
    await caso('mxResetVar sin confirmar', '#mxResetVar', 'click', undefined, { confirma: false });
    await caso('mxResetVar confirmado', '#mxResetVar', 'click', undefined, {});
    await caso('mxResetAll sin confirmar', '#mxResetAll', 'click', undefined, { confirma: false });
    await caso('mxResetAll confirmado', '#mxResetAll', 'click', undefined, {});
    for (const [n, v] of [['vacia', ''], ['cero', '0'], ['53', '53'], ['texto', 'abc'], ['1', '1'], ['52', '52'], ['decimal', '30.7']]) {
      await caso('mxAddWeekBtn ' + n, '#mxAddWeekBtn', 'click', undefined, { pre: () => { document.getElementById('mxAddWeek').value = v; }, addWeek: 25 });
    }
    await caso('mxAddWeekBtn repetida', '#mxAddWeekBtn', 'click', undefined, { pre: () => { document.getElementById('mxAddWeek').value = '30'; }, addWeek: null });
    await caso('mxAddWeekBtn valida', '#mxAddWeekBtn', 'click', undefined, { pre: () => { document.getElementById('mxAddWeek').value = '30'; }, addWeek: 28 });
    await caso('mxAddVarBtn rechazada', '#mxAddVarBtn', 'click', undefined, { pre: () => { document.getElementById('mxNewVar').value = 'NUEVA'; document.getElementById('mxCopyFrom').value = 'BILOXI'; }, addVariety: false });
    await caso('mxAddVarBtn aceptada', '#mxAddVarBtn', 'click', undefined, { pre: () => { document.getElementById('mxNewVar').value = 'NUEVA'; document.getElementById('mxCopyFrom').value = 'BILOXI'; }, addVariety: true });

    await caso('ocSel change', '#ocSel', 'change', val('3'));
    await caso('ocCompany change', '#ocCompany', 'change', val('QALI'));
    await caso('ocVariety change', '#ocVariety', 'change', val('ATLAS'), { realPoda: '30' });
    await caso('ocModule change', '#ocModule', 'change', val('M9'));
    await caso('ocMode change relativa', '#ocMode', 'change', val('relative'));
    await caso('ocEnabled marcado', '#ocEnabled', 'change', val('on', { checked: true }));
    await caso('ocEnabled desmarcado', '#ocEnabled', 'change', val('on', { checked: false }));
    await caso('ocRealPoda con valor', '#ocRealPoda', 'change', val('30'));
    await caso('ocRealPoda vacio', '#ocRealPoda', 'change', val(''));
    await caso('ocUseReal sin tiempo', '#ocUseReal', 'click', undefined, { realPoda: '30', realPoints: null });
    await caso('ocUseReal con puntos', '#ocUseReal', 'click', undefined, { realPoda: '30', mode: 'relative', realPoints: [{ week: 1, pct: 10 }, { week: 2, pct: 90 }] });
    await caso('ocAddRow con ultima semana', '#ocAddRow', 'click', undefined, {});
    await caso('ocAddRow sin filas absoluta', '#ocAddRow', 'click', undefined, { points: [] });
    await caso('ocAddRow sin filas relativa', '#ocAddRow', 'click', undefined, { points: [], mode: 'relative' });
    await caso('ocAddRow ultima sin semana', '#ocAddRow', 'click', undefined, { points: [{ week: null, pct: 5 }], mode: 'relative' });
    await caso('ocAddRow ultima semana cero', '#ocAddRow', 'click', undefined, { points: [{ week: 0, pct: 5 }] });
    await caso('ocDelRow sin tabla', '#ocDelRow', 'click', undefined, {});
    await caso('ocDelRow tabla sin seleccion', '#ocDelRow', 'click', undefined, { tabla: true });
    await caso('ocDelRow con seleccion', '#ocDelRow', 'click', undefined, { sel: [1, 3], points: [{ week: 1, pct: 10 }, { week: 2, pct: 20 }, { week: 3, pct: 30 }, { week: 4, pct: 40 }] });
    await caso('ocDelRow sin filas', '#ocDelRow', 'click', undefined, { points: [] });
    await caso('ocNormalize suma cero', '#ocNormalize', 'click', undefined, { points: [{ week: 1, pct: 0 }, { week: 2, pct: null }] });
    await caso('ocNormalize sin filas', '#ocNormalize', 'click', undefined, { points: [] });
    await caso('ocNormalize con nulos', '#ocNormalize', 'click', undefined, { points: [{ week: 1, pct: 12.3456 }, { week: 2, pct: null }, { week: 3, pct: '7.5' }, { week: 4, pct: 'x' }] });
    await caso('ocNormalize normal', '#ocNormalize', 'click', undefined, { points: [{ week: 1, pct: 1 }, { week: 2, pct: 2 }, { week: 3, pct: 4 }] });
    await caso('ocSave click', '#ocSave', 'click', undefined, {});
    await caso('ocDelete click', '#ocDelete', 'click', undefined, {});
  } finally {
    EventTarget.prototype.addEventListener = g.add;
    Object.entries(pisar).forEach(([n, f]) => { window[n] = f; });
    window.confirm = confirmReal;
    Object.assign(MX_UI, g.mx); Object.assign(TR_UI, g.tr);
    Object.keys(OC_UI).forEach(k => { if (!(k in g.oc)) delete OC_UI[k]; });
    Object.assign(OC_UI, g.oc);
    campos.forEach((e, i) => { if (e) e.value = camposGuardados[i]; });
    useReal.disabled = useRealDisabled;
  }
  return fotos;
}

async function probarEventosMatriz() {
  const base = await (await fetch('/docs/herramientas/fotos_eventos_matriz.json', { cache: 'no-store' })).json();
  const ahora = await fotosEventosMatriz();
  const claves = new Set([...Object.keys(base), ...Object.keys(ahora)]);
  const dif = [...claves].filter(k => base[k] !== ahora[k]);
  console.log(dif.length ? `FALLA: ${dif.length} de ${claves.size} huellas distintas` : `OK: ${claves.size} de ${claves.size} huellas idénticas`);
  if (dif.length) { console.log(dif.slice(0, 20).map(k => `${k}: ${base[k]} -> ${ahora[k]}`).join('\n')); throw new Error('initMatrizCurvas cambió'); }
  return `OK ${claves.size}`;
}
