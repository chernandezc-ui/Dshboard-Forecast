// Prueba de caracterización de renderDynamicChart (app.js): el constructor genérico de gráficos que usan casi todas las pantallas.
// Sustituye getChartInstance por un gráfico FALSO (Proxy) que guarda todo lo que se le pide (setOption, getOption, cualquier otra llamada) y calcula una huella (hash) de:
//   · cada llamada al gráfico (setOption con la estructura completa de opciones, getOption, resize/on/off/dispatchAction…), cuántas veces se pidió el ancho al dibujar (el paso del eje de semanas
//     se calcula perezosamente), el valor que devuelve la función (el gráfico o null), el error si lanza y la marca interna chart.__catKey tras cada paso;
//   · de cada función que traigan las opciones (formatters, intervalos de ejes, globos, rótulo del pico, `max` del eje), lo que devuelve con una batería fija de parámetros de muestra y con
//     DOS anchos distintos del gráfico (se cambia el ancho después de dibujar, para comprobar que se lee al evaluar y no al construir);
//   · la configuración recibida después de dibujar (por si la función la modificara).
// Casos (~100): línea y barras, horizontal, apilado, series con/sin color, dash/opacity/width/markers/smooth/area/noLine/z/label, markPeak, eje derecho, yAxisLabel/unit/decimals, leyenda arriba/abajo/derecha/
// oculta, xRotate/xBold/xLabelInterval/xLabelFormatter, zoom (con secuencias de renders: se conserva o se reinicia), breakAt/breakLabel, valores negativos («Diferencia»), deltaBase/tipExtra, emptyText (con zoom
// antes y después), sin series, sin categorías, un punto, 200 puntos, textos largos, nulos, eje de semanas real (weekAxis, una y varias campañas, con/sin año siguiente) y registrado a mano, mismas etiquetas sin
// registrar, pie/donut, colores propios, contenedor inexistente, entradas raras. Cada uno con --fs = 1, 1.25, 0.85 y «abc» (inválido). Al final, 6 casos con ECharts REAL (instancia verdadera sobre un div fuera
// de pantalla, su getOption() y CHART_INSTANCES).
// Se corre ANTES y DESPUÉS de tocar renderDynamicChart. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_dynamic_chart.js', {cache:'no-store'})).text()); await probarDynamicChart()
//   fotosDynamicChart()      // solo calcula (para guardar un archivo nuevo)
// Límites: el gráfico falso no dibuja (solo se ve lo que se le ordena); los casos con ECharts real dependen de su versión y del navegador; el ancho inicial es 800 px.
function fotosDynamicChart() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const P = (nombre, valor, extra = {}) => ({ seriesName: nombre, value: valor, marker: '•', ...extra });
  const baterias = [
    [0], [5], [-3], [1234567.891], [0.005], [null], [undefined], ['S22\nMay', 0], ['S22\nMay', 3], ['S23\nJun', 7], ['S40', 26], ['abc', 1], [12], [{ max: 100, min: 0 }],
    [{ name: '38', value: 2106903 }], [{ name: 'Pico semanal', value: 5.5 }], [{ name: 'x', value: null }], [{ name: 7, value: 12345.6789 }],
    [P('A', 10, { axisValueLabel: 'S1\nEne', name: 'S1' })], [P('Base', 100, { name: 'q' })], [P('Z', null)], [P('Z', 0)],
    [[P('A', 10, { axisValueLabel: 'S1\nEne', name: 'S1' }), P('B', 20)]],
    [[P('B', 0), P('A', null)]],
    [[P('Base', 100), P('Otra', 150, { axisValueLabel: 'S2\nFeb' }), P('Menor', 50.5, { name: 'q' })]],
    [[P('Base', 0), P('Z', 5)]],
    [[P('Base', null), P('Z', 5)]],
    [[P('Otra', -40, { name: 'Sem\nana' }), P('Base', 80)]],
    [[]]
  ];
  const llamar = f => baterias.map(a => { try { return String(f(...a)); } catch (e) { return 'ERR ' + e.message; } });
  const reemplazo = (k, v) => (typeof v === 'function' ? { __fn: llamar(v), len: v.length } : (typeof v === 'number' ? +v.toFixed(6) : (v === undefined ? '__undef' : v)));
  const canon = o => JSON.stringify(o, reemplazo);

  // ---- datos de muestra (deterministas)
  const cat = n => Array.from({ length: n }, (_, i) => `S${i + 1}`);
  const ds = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const S = (name, n, f, extra = {}) => ({ name, data: ds(n, f), ...extra });
  const C12 = cat(12), C52 = cat(52);
  const sA = () => S('Presupuesto', 12, i => 1000 + i * 137, { color: '#FFC000' });
  const sB = () => S('Wish List', 12, i => 800 + (i % 5) * 300, { color: '#203864' });
  const sC = () => S('Sin color', 12, i => 500 + i * 40);
  const sD = () => S('Otra', 12, i => (i === 4 ? null : 300 + i * 25), { color: '#8497B0' });
  const sPeak = () => S('Curva', 12, i => [0, 3, 10, 25, 60, 90, 70, 40, 20, 8, 2, 0][i] * 1000, { color: '#0f6a57', markPeak: true });
  const sNeg = (nm = 'Dif') => S(nm, 12, i => (i - 6) * 1500.5);
  const T = p => ` [${p.seriesName}|${p.value}]`;
  const winCompleta = { idx: ds(52, i => (i + 30) % 52), len: 52, empty: false, gap: true };
  const winCorta = { idx: ds(26, i => i), len: 26, empty: false, gap: true };
  const eje1 = weekAxis(winCompleta, ['26/27']), eje2 = weekAxis(winCompleta, ['25/26', '26/27']), eje3 = weekAxis(winCorta, ['27/28']), eje4 = weekAxis(winCorta, []);
  const manual = cat(10); WEEK_AXIS_BY_LABELS.set(manual, { groups: [{ s: 0, e: 4, text: '' }, { s: 5, e: 9, text: '2027' }] });
  const manualVacio = []; WEEK_AXIS_BY_LABELS.set(manualVacio, { groups: [] });
  const sinRegistrar = [...eje1.labels];
  const datos52 = (nm, color, extra) => S(nm, 52, i => 100000 + Math.round(60000 * Math.sin(i / 8)) * (i % 7 === 3 ? 0 : 1), { color, ...extra });
  const sw = (extra = {}) => ({ type: 'line', categories: eje1.labels, series: [datos52('Presupuesto', '#FFC000', { markPeak: true }), datos52('Escenario', '#2f6fed')], breakAt: eje1.breakAt, ...extra });

  // ---- casos: [nombre, pasos[{cfg, o}], ancho]
  const casos = [];
  const add = (nombre, cfg, ancho = 800) => casos.push([nombre, Array.isArray(cfg) ? cfg : [{ cfg }], ancho]);
  add('linea basica 3 series', { type: 'line', categories: C12, series: [sA(), sB(), sC()] });
  add('linea sin type', { categories: C12, series: [sA()] });
  add('linea estilos de serie', { type: 'line', categories: C12, series: [sA(), { ...sB(), dash: 'dot' }, { ...sC(), dash: 'dash', width: 4 }, { ...sD(), dash: 'solid', opacity: 0.4 }, { ...sA(), name: 'raro', dash: 'zzz', markers: false, smooth: true, symbolSize: 9, z: 5 }, { ...sB(), name: 'sin linea', noLine: true, z: 0, label: { show: true, position: 'top' } }] });
  add('linea area con y sin color y opacidad', { type: 'line', categories: C12, series: [{ ...sA(), area: true }, { ...sC(), area: true }, { ...sB(), area: true, opacity: 0.5 }, { ...sD(), area: true, opacity: 0 }] });
  add('linea stack', { type: 'line', categories: C12, series: [{ ...sA(), stack: 'x' }, { ...sB(), stack: 'x' }] });
  add('linea un color con opacidad sin color', { type: 'line', categories: C12, series: [{ ...sC(), opacity: 0.3 }, { ...sA(), opacity: 0 }] });
  add('barra basica', { type: 'bar', categories: C12, series: [sA(), sB(), sC()], yAxisLabel: 'kg/semana' });
  add('barra apilada con varios stack', { type: 'bar', categories: C12, series: [{ ...sA(), stack: 'a' }, { ...sB(), stack: 'a' }, { ...sC(), stack: 'b', barMaxWidth: 40 }, { ...sD(), opacity: 0.5 }], legendPos: 'bottom' });
  add('barra ignora markPeak area y smooth', { type: 'bar', categories: C12, series: [{ ...sPeak(), area: true, smooth: true, dash: 'dash', markers: false, noLine: true, width: 5 }] });
  add('barra horizontal', { type: 'bar', horizontal: true, categories: ['Módulo 1', 'Módulo 2', 'Módulo 3'], series: [S('kg', 3, i => (i + 1) * 90000, { color: '#0f6a57' })], legend: false });
  add('horizontal con negativos breakAt y eje derecho', { type: 'bar', horizontal: true, categories: C12, series: [{ ...sNeg(), axis: 'right', markPeak: true }], breakAt: 'S3', rightAxisLabel: 'USD', rightUnit: 'USD/kg' });
  add('horizontal linea', { type: 'line', horizontal: true, categories: C12, series: [sA(), { ...sB(), axis: 'right' }], zoom: true, xRotate: 30 });
  add('markPeak una serie color', { type: 'line', categories: C12, series: [sPeak()], legendPos: 'bottom' });
  add('markPeak sin color y con numericas', { type: 'line', categories: ds(12, i => String(i + 20)), series: [{ ...sPeak(), color: undefined }, sB()], breakAt: '25', yAxisLabel: 'kg' });
  add('markPeak con eje derecho y unidad', { type: 'line', categories: C12, series: [sPeak(), { ...sB(), axis: 'right' }], rightAxisLabel: 'USD/kg', rightUnit: 'USD/kg', unit: 'kg', decimals: 1 });
  add('eje derecho basico', { type: 'line', categories: C12, series: [sA(), { ...sB(), axis: 'right' }], rightAxisLabel: 'USD/kg', rightUnit: 'USD/kg' });
  add('eje derecho sin etiqueta ni unidad y con rightPad', { type: 'line', categories: C12, series: [sA(), { ...sB(), axis: 'right' }], rightPad: 30, legendPos: 'right' });
  add('eje derecho en barras (se ignora)', { type: 'bar', categories: C12, series: [sA(), { ...sB(), axis: 'right' }], rightAxisLabel: 'USD', rightUnit: 'USD' });
  add('rightPad sin eje derecho', { type: 'line', categories: C12, series: [sA()], rightPad: 44 });
  add('yAxisLabel unit decimals 0', { type: 'line', categories: C12, series: [sA()], yAxisLabel: 'kg/semana', unit: 'kg' });
  add('decimals 2 unit vacia', { type: 'line', categories: C12, series: [S('f', 12, i => 0.5 + i * 0.0731)], decimals: 2, unit: '' });
  add('decimals 3 unit USD', { type: 'bar', categories: C12, series: [S('f', 12, i => 0.5 + i * 0.0731)], decimals: 3, unit: 'USD', yAxisLabel: 'USD/semana' });
  add('leyenda abajo con mas de 4 series', { type: 'line', categories: C12, series: [sA(), sB(), sC(), sD(), { ...sA(), name: 'Q5' }], legendPos: 'bottom' });
  add('leyenda abajo con zoom', { type: 'line', categories: C12, series: [sA(), sB()], legendPos: 'bottom', zoom: true });
  add('leyenda derecha', { type: 'line', categories: C12, series: [sA(), sB()], legendPos: 'right' });
  add('leyenda oculta', { type: 'line', categories: C12, series: [sA()], legend: false });
  add('leyenda oculta abajo', { type: 'line', categories: C12, series: [sA()], legend: false, legendPos: 'bottom' });
  add('smallFont', { type: 'line', categories: C12, series: [sA(), sB()], smallFont: true });
  add('readable', { type: 'line', categories: C12, series: [sA(), sB()], readable: true, breakAt: 'S6', breakLabel: 'otro año' });
  add('readable con zoom y abajo', { type: 'bar', categories: C12, series: [sA()], readable: true, zoom: true, legendPos: 'bottom', smallFont: true });
  add('xRotate y xBold', { type: 'line', categories: C12, series: [sA()], xRotate: 45, xBold: true });
  add('xLabelInterval 0 y 3', [{ cfg: { type: 'line', categories: C12, series: [sA()], xLabelInterval: 0 } }, { cfg: { type: 'line', categories: C12, series: [sA()], xLabelInterval: 3 } }]);
  add('xLabelFormatter', { type: 'line', categories: C12, series: [sA()], xLabelFormatter: (v, i) => `L${v}-${i}`, xLabelInterval: 1, xBold: true });
  add('zoom un render', { type: 'line', categories: C52, series: [datos52('A', '#0f6a57')], zoom: true });
  add('zoom sin cambiar categorias conserva rango', [{ cfg: { type: 'line', categories: C52, series: [datos52('A')], zoom: true } }, { cfg: { type: 'line', categories: C52, series: [datos52('A')], zoom: true } }, { cfg: { type: 'line', categories: C52, series: [datos52('A')], zoom: true }, o: { zs: 5, ze: 15 } }]);
  add('zoom con categorias distintas reinicia', [{ cfg: { type: 'line', categories: C52, series: [datos52('A')], zoom: true } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }]);
  add('zoom sin zoom en el segundo no conserva', [{ cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }, { cfg: { type: 'line', categories: C12, series: [sA()] } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }]);
  add('zoom getOption lanza', [{ cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true }, o: { mode: 'throw' } }]);
  add('zoom getOption sin dataZoom', [{ cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true }, o: { mode: 'nodz' } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true }, o: { mode: 'emptydz' } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true }, o: { mode: 'undef' } }]);
  add('zoom con start end cero', [{ cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true }, o: { zs: 0, ze: 0 } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true }, o: { zs: undefined, ze: 80 } }]);
  add('zoom en pie', [{ cfg: { type: 'pie', series: [{ data: [{ name: 'a', value: 1 }] }], zoom: true } }, { cfg: { type: 'pie', series: [{ data: [{ name: 'a', value: 1 }] }], zoom: true } }]);
  add('zoom y emptyText intercalado', [{ cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }, { cfg: { type: 'line', categories: C52, series: [], emptyText: 'Vacío', zoom: true } }, { cfg: { type: 'line', categories: C12, series: [sA()], zoom: true } }]);
  add('breakAt con breakLabel', { type: 'line', categories: C12, series: [sA(), sB()], breakAt: 'S7' });
  add('breakAt custom label y readable', { type: 'bar', categories: C12, series: [sA()], breakAt: 'S7', breakLabel: 'siguiente', readable: true });
  add('breakAt cero (falsy)', { type: 'line', categories: C12, series: [sA()], breakAt: 0 });
  add('negativos sin breakAt', { type: 'bar', categories: C12, series: [sNeg('A'), sNeg('B')], yAxisLabel: 'Δ kg', unit: 'kg' });
  add('negativos con breakAt', { type: 'bar', categories: C12, series: [sNeg('A'), sNeg('B')], breakAt: 'S4', decimals: 1 });
  add('negativos solo en segunda serie', { type: 'line', categories: C12, series: [sA(), sNeg('B')], breakAt: 'S4' });
  add('negativos en datos no numericos', { type: 'line', categories: C12, series: [S('s', 12, i => (i % 2 ? '-5' : null))] });
  add('deltaBase', { type: 'bar', categories: C12, series: [sA(), sB(), sC()], deltaBase: 'Presupuesto', unit: 'kg', decimals: 0 });
  add('deltaBase decimals y sin base presente', { type: 'bar', categories: C12, series: [sB(), sC()], deltaBase: 'Presupuesto', unit: 'kg', decimals: 2 });
  add('tipExtra', { type: 'bar', categories: C12, series: [sA(), sB()], tipExtra: T, unit: 'kg' });
  add('tipExtra y deltaBase', { type: 'bar', categories: C12, series: [sA(), sB()], tipExtra: T, deltaBase: 'Presupuesto', unit: '' });
  add('tooltip readable', { type: 'line', categories: C12, series: [sA()], readable: true });
  add('emptyText sin series', { type: 'line', categories: C12, series: [], emptyText: 'Sin datos' });
  add('emptyText con series nulas', { type: 'line', categories: C12, series: [S('a', 12, () => null), S('b', 12, () => undefined)], emptyText: 'Todo nulo' });
  add('emptyText con data vacia o ausente', { type: 'bar', categories: C12, series: [{ name: 'a', data: [] }, { name: 'b' }], emptyText: 'Nada', zoom: true });
  add('emptyText con datos (no se usa)', { type: 'line', categories: C12, series: [sA()], emptyText: 'No debe verse' });
  add('emptyText null con series vacias', { type: 'line', categories: C12, series: [{ name: 'a', data: [] }], emptyText: null });
  add('sin series ni emptyText', { type: 'line', categories: C12, series: [] });
  add('sin series barra', { type: 'bar', categories: [], series: [] });
  add('sin categorias', { type: 'line', categories: [], series: [S('a', 0, i => i)] });
  add('config vacia', {});
  add('config omitida', undefined);
  add('un punto', { type: 'line', categories: ['S1'], series: [{ name: 'a', data: [5], markPeak: true }] });
  add('muchos puntos', { type: 'line', categories: cat(200), series: [S('a', 200, i => Math.round(1000 * Math.cos(i / 9))), S('b', 200, i => i * 11)], zoom: true });
  add('textos largos en categorias', { type: 'bar', horizontal: true, categories: ['Un nombre larguísimo de módulo con descripción extensa 1', 'Otro nombre larguísimo de módulo con descripción extensa 2'], series: [S('kg', 2, i => 1000 * (i + 1))] });
  add('datos con null y cero', { type: 'line', categories: C12, series: [S('a', 12, i => (i % 3 === 0 ? null : (i % 3 === 1 ? 0 : 7.25)), { markPeak: true })], decimals: 1 });
  add('serie sin nombre ni data', { type: 'line', categories: C12, series: [{ data: [1, 2, 3] }, { name: 'sin data' }] });
  add('semana real una campana ancho 800', sw());
  add('semana real ancho 300', sw(), 300);
  add('semana real ancho 100', sw(), 100);
  add('semana real ancho 3000', sw(), 3000);
  add('semana real con eje derecho y rightPad', sw({ series: [datos52('Presupuesto', '#FFC000'), { ...datos52('USD', '#2f6fed'), axis: 'right' }], rightAxisLabel: 'USD/kg', rightUnit: 'USD/kg', rightPad: 20 }));
  add('semana real barras xBold', sw({ type: 'bar', xBold: true, breakAt: null }));
  add('semana real dos campanas', { type: 'line', categories: eje2.labels, series: [datos52('A', '#0f6a57')], breakAt: eje2.breakAt, zoom: true });
  add('semana real sin quiebre 26 semanas', { type: 'line', categories: eje3.labels, series: [S('A', 26, i => i * 100)] });
  add('semana real sin campana', { type: 'bar', categories: eje4.labels, series: [S('A', 26, i => (i % 4 ? i * 50 : -i))], deltaBase: 'A' });
  add('semana real horizontal (no aplica)', { type: 'bar', horizontal: true, categories: eje1.labels, series: [datos52('A', '#0f6a57')] });
  add('semana real con xLabelFormatter e interval (ignorados)', sw({ xLabelFormatter: v => 'X' + v, xLabelInterval: 2, smallFont: true }));
  add('semana real readable y negativos', sw({ readable: true, series: [S('d', 52, i => (i - 26) * 100)] }));
  add('semana registrada a mano con grupos sin texto', { type: 'line', categories: manual, series: [S('A', 10, i => i * 10)] });
  add('semana registrada a mano sin grupos', { type: 'line', categories: manualVacio, series: [] });
  add('semana registrada vacia con emptyText', { type: 'line', categories: manualVacio, series: [], emptyText: 'sin semanas' });
  add('mismas etiquetas sin registrar', { type: 'line', categories: sinRegistrar, series: [datos52('A', '#0f6a57')] });
  add('pie basico', { type: 'pie', series: [{ data: [{ name: 'A', value: 10 }, { name: 'B', value: 30 }] }], unit: 'kg' });
  add('pie donut con centro', { type: 'pie', series: [{ data: [{ name: 'A', value: 10 }, { name: 'B', value: 30 }] }], donut: { centerText: '40', hole: 0.5 }, legendPos: 'right', decimals: 1 });
  add('pie donut sin hole ni centerText', { type: 'pie', series: [{ data: [{ name: 'A', value: 10 }] }], donut: {} });
  add('pie donut hole cero', { type: 'pie', series: [{ data: [{ name: 'A', value: 10 }] }], donut: { hole: 0, centerText: 'x' }, legend: false, colors: ['#111', '#222'], readable: true });
  add('pie sin datos', { type: 'pie', series: [] });
  add('pie sin datos con emptyText', { type: 'pie', series: [], emptyText: 'Sin pastel' });
  add('pie serie sin data', { type: 'pie', series: [{ name: 'x' }], smallFont: true, legendPos: 'bottom' });
  add('colores propios', { type: 'line', categories: C12, series: [sC(), sC()], colors: ['#111', '#222', '#333'] });
  add('entradas raras', { type: 'line', categories: C12, series: [sA()], decimals: null, unit: null, legendPos: undefined, rightPad: undefined, xRotate: undefined, breakLabel: undefined, xLabelInterval: undefined });
  add('serie nula se omite', { type: 'line', categories: C12, series: [null] });
  add('serie nula con emptyText se omite', { type: 'line', categories: C12, series: [null], emptyText: 'x' });
  add('series nulas entre dos reales', { type: 'line', categories: C12, series: [null, sA(), undefined, sB(), null], deltaBase: 'A' });
  add('series nula (la lista)', { type: 'line', categories: C12, series: null });
  add('todo junto', { type: 'line', categories: eje1.labels, series: [{ ...datos52('A', '#0f6a57'), markPeak: true, area: true, dash: 'dash' }, { ...datos52('B', '#2f6fed'), axis: 'right', smooth: true }, { ...sNeg('N'), data: ds(52, i => (i - 20) * 1000) }], breakAt: eje1.breakAt, breakLabel: 'sig', rightAxisLabel: 'USD', rightUnit: 'USD/kg', rightPad: 10, tipExtra: T, deltaBase: 'A', zoom: true, legendPos: 'bottom', unit: 'kg', decimals: 1, yAxisLabel: 'kg', readable: true, xBold: true });

  // ---- ejecución con gráfico falso
  const escalas = [['1', '1'], ['1.25', '1.25'], ['0.85', '0.85'], ['abc', 'abc']];
  const root = document.documentElement;
  const guardado = { chart: window.getChartInstance, fs: root.style.getPropertyValue('--fs') };
  const fotos = {};

  const correr = (pasos, ancho, nulo) => {
    const o = { w: ancho, mode: 'zoom', zs: 20, ze: 60 };
    const log = [], mem = {};
    let anchoLlamado = 0;
    const base = {
      getWidth: () => { anchoLlamado++; return o.w; },
      getHeight: () => 400,
      setOption: (opt, nm) => { log.push(['setOption', opt, nm]); },
      getOption: () => {
        log.push(['getOption']);
        if (o.mode === 'throw') throw new Error('sin option previo');
        if (o.mode === 'undef') return undefined;
        if (o.mode === 'nodz') return {};
        if (o.mode === 'emptydz') return { dataZoom: [] };
        return { dataZoom: [{ start: o.zs, end: o.ze }] };
      }
    };
    const chart = new Proxy(base, {
      get: (t, p) => (p in t ? t[p] : (typeof p === 'symbol' ? undefined : (p.startsWith('__') ? mem[p] : (...a) => { log.push([p, ...a]); }))),
      set: (t, p, v) => { mem[p] = v; return true; }
    });
    window.getChartInstance = () => (nulo ? null : chart);
    const pasosRes = [];
    for (const paso of pasos) {
      Object.assign(o, paso.o || {});
      let ret, err = null;
      try { ret = renderDynamicChart('zzChartPrueba', paso.cfg); } catch (e) { err = e.message; }
      pasosRes.push({ ret: ret === chart ? 'chart' : (ret === undefined ? 'undefined' : ret), err, catKey: mem.__catKey === undefined ? '__undef' : mem.__catKey, nLog: log.length, anchoPedido: anchoLlamado });
    }
    // las funciones de las opciones se evalúan con el ancho original y con otro (el paso del eje de semanas se calcula al evaluar)
    const evaluar = w => { o.w = w; return canon(log); };
    const a = evaluar(ancho), b = evaluar(ancho === 800 ? 300 : 800);
    const entradas = canon(pasos.map(p => p.cfg));
    const s = JSON.stringify(pasosRes) + a + '|' + b + '|' + entradas;
    return fnv(s) + ':' + s.length;
  };

  try {
    for (const [nombreEsc, valor] of escalas) {
      root.style.setProperty('--fs', valor);
      for (const [nombre, pasos, ancho] of casos) fotos[`fs=${nombreEsc} ${nombre}`] = correr(pasos, ancho, false);
      fotos[`fs=${nombreEsc} contenedor inexistente`] = correr([{ cfg: { type: 'line', categories: C12, series: [sA()] } }], 800, true);
    }

    // ---- ECharts real: instancia verdadera sobre un div fuera de pantalla; se hashea su getOption() y se comprueba CHART_INSTANCES
    window.getChartInstance = guardado.chart;
    root.style.setProperty('--fs', '1');
    const div = document.createElement('div');
    div.id = 'zzChartReal'; div.style.cssText = 'position:fixed;left:-3000px;top:0;width:800px;height:400px';
    document.body.appendChild(div);
    const reales = [
      ['linea con pico y eje derecho', { type: 'line', categories: C12, series: [sPeak(), { ...sB(), axis: 'right' }], rightAxisLabel: 'USD/kg', rightUnit: 'USD/kg', breakAt: 'S6' }],
      ['barras apiladas negativos', { type: 'bar', categories: C12, series: [{ ...sNeg('A'), stack: 'x' }, { ...sNeg('B'), stack: 'x' }], legendPos: 'bottom', unit: 'kg' }],
      ['semana real con zoom', { type: 'line', categories: eje1.labels, series: [datos52('A', '#0f6a57', { area: true })], zoom: true, breakAt: eje1.breakAt }],
      ['horizontal', { type: 'bar', horizontal: true, categories: ['M1', 'M2'], series: [S('kg', 2, i => 1000 * (i + 1), { color: '#0f6a57' })], legend: false }],
      ['pie donut', { type: 'pie', series: [{ data: [{ name: 'A', value: 10 }, { name: 'B', value: 30 }] }], donut: { centerText: '40' }, legendPos: 'right' }],
      ['vacio con texto', { type: 'line', categories: C12, series: [], emptyText: 'Sin datos' }]
    ];
    try {
      for (const [nombre, cfg] of reales) {
        const ret = renderDynamicChart('zzChartReal', cfg);
        const inst = CHART_INSTANCES.zzChartReal;
        const opt = inst.getOption();
        const s = JSON.stringify({ mismo: ret === inst, registrada: !!inst, esEcharts: echarts.getInstanceByDom(div) === inst, catKey: inst.__catKey === undefined ? '__undef' : inst.__catKey }) + canon(opt);
        fotos[`real ${nombre}`] = fnv(s) + ':' + s.length;
      }
    } finally {
      try { CHART_INSTANCES.zzChartReal && CHART_INSTANCES.zzChartReal.dispose(); } catch (e) { /* ya liberado */ }
      delete CHART_INSTANCES.zzChartReal;
      div.remove();
    }
  } finally {
    window.getChartInstance = guardado.chart;
    if (guardado.fs) root.style.setProperty('--fs', guardado.fs); else root.style.removeProperty('--fs');
  }
  return fotos;
}

// Una serie nula (o undefined) en la lista no se dibuja: el gráfico real queda igual que sin ella.
function probarSeriesNulas() {
  const canon = o => JSON.stringify(o, (k, v) => (typeof v === 'function' ? '[fn]' : v));
  const C = ['a', 'b', 'c', 'd'], A = { name: 'A', data: [1, 2, 3, 4], color: '#0f6a57' }, B = { name: 'B', data: [4, 3, 2, 1], color: '#2f6fed' };
  const div = document.createElement('div');
  div.id = 'zzChartNulo'; div.style.cssText = 'position:fixed;left:-3000px;top:0;width:800px;height:400px';
  document.body.appendChild(div);
  try {
    const opcion = series => { renderDynamicChart('zzChartNulo', { type: 'line', categories: C, series, legend: true }); return canon(CHART_INSTANCES.zzChartNulo.getOption()); };
    const limpio = opcion([A, B]);
    const conNulas = opcion([null, A, undefined, B, null]);
    if (limpio !== conNulas) throw new Error('FALLA: con series nulas el gráfico no queda igual que sin ellas');
    renderDynamicChart('zzChartNulo', { type: 'line', categories: C, series: [null], emptyText: 'Sin datos' });
    if (CHART_INSTANCES.zzChartNulo.getOption().series.length) throw new Error('FALLA: una lista con solo series nulas debería mostrar el mensaje vacío');
  } finally {
    try { CHART_INSTANCES.zzChartNulo && CHART_INSTANCES.zzChartNulo.dispose(); } catch (e) { /* ya liberado */ }
    delete CHART_INSTANCES.zzChartNulo;
    div.remove();
  }
}

async function probarDynamicChart() {
  probarSeriesNulas();
  const fotos = fotosDynamicChart();
  const guardadas = await (await fetch('/docs/herramientas/fotos_dynamic_chart.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `renderDynamicChart: ${Object.keys(guardadas).length} huellas idénticas a las guardadas`;
}
