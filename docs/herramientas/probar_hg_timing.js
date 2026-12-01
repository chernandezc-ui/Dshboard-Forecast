// Prueba de caracterización de hgRenderTiming y hgRenderPeak (historicoGraficos.js): las vistas «¿Cuándo se cosecha?» y «Pico de la cosecha» del Histórico.
// Para ~14 historiales sintéticos (hgHistoryModel sustituida) y un gráfico falso (getChartInstance sustituida) calcula una huella (hash) de TODO lo que cada función hace:
//   · las opciones que le pasa a setOption, con cada función de la opción (tooltip, rótulos, ejes) ejecutada con entradas de prueba (números y {dataIndex, value}); también resize y el ancho que pide;
//   · los avisos de «sin datos» (hgEmpty) y los textos (hgSetText) que escribe, el rango de meses (#histWeekRange) y la altura que le pone a la caja del pico;
//   · el caso sin gráfico (getChartInstance devuelve null): solo cambia el texto del rango.
// Casos: sin datos; una campaña completa; varias; completas + una en curso; solo en curso; con 0 kg; con kg pero sin semanas; cosecha que cruza el cambio de año; dos iguales; la última más temprana y más tarde
// que el promedio por 1 y por varias semanas; una sola semana; picos empatados; el mayor pico en la última campaña y no. El reloj se congela en 28/10/2026 (la campaña en curso es la 26/27).
// Se corre ANTES y DESPUÉS de tocar hgRenderTiming. Uso (consola de la página, servidor en marcha, con historicoGraficos.js cargado: abre antes «Histórico»):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_hg_timing.js', {cache:'no-store'})).text()); await probarHgTiming()
//   fotosHgTiming()      // solo calcula (para guardar un archivo nuevo)
// Límites: el gráfico es falso (no dibuja); las funciones de la opción se prueban con entradas fijas, no con todas las que ECharts podría mandar.
function fotosHgTiming() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const entradas = [0, 1, 5, 12, 20, 30, 40, 51, 52, 7.5, -1, ...[0, 1, 2, 3, 4, 5, 99].map(i => ({ dataIndex: i, value: i * 1000 + 7, name: 'x' })), ...[0, 1, 2, 99].map(i => [{ dataIndex: i, value: i * 1000 }])];
  const llamar = (f, e) => { try { return f(e); } catch (err) { return 'ERR:' + err.message; } };
  const probar = f => entradas.map(e => llamar(f, e));
  const canon = o => JSON.stringify(o, (k, v) => {
    if (typeof v === 'function') return { __fn: probar(v) };
    return typeof v === 'number' ? +v.toFixed(6) : (v === undefined ? '__undef' : v);
  });
  const hash = o => { const s = canon(o); return fnv(s) + ':' + s.length; };

  const DateReal = Date, FECHA = new DateReal(2026, 9, 28, 12, 0, 0).getTime();
  const DateFija = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };
  // Cosecha de un campaña: kg por semana del ciclo (52), a partir de pares [semana del ciclo (0-51), kg].
  const camp = (camp, pares, kg) => {
    const weekly = Array(52).fill(0);
    pares.forEach(([i, v]) => { weekly[i] += v; });
    return { camp, kg: kg ?? weekly.reduce((a, b) => a + b, 0), weekly, byVar: new Map() };
  };
  const campana = (c, desde, largo, pico = 1000, kg) => camp(c, Array.from({ length: largo }, (_, k) => [(desde + k) % 52, Math.round(pico * (1 + Math.sin(Math.PI * k / Math.max(largo - 1, 1))) )]), kg);
  const casos = {
    'sin datos': [],
    'una completa': [campana('25/26', 8, 30)],
    'tres completas': [campana('23/24', 6, 28), campana('24/25', 8, 30, 1400), campana('25/26', 12, 26, 900)],
    'completas y en curso': [campana('24/25', 8, 30), campana('25/26', 10, 30, 1200), campana('26/27', 14, 12, 300)],
    'solo en curso': [campana('26/27', 14, 12, 300)],
    'con cero kg': [campana('24/25', 8, 30), camp('25/26', [], 0)],
    'con kg sin semanas': [campana('24/25', 8, 30), camp('25/26', [], 5000)],
    'cruza el cambio de ano': [campana('22/23', 30, 40), campana('23/24', 34, 36, 800), campana('24/25', 28, 44, 1100)],
    'dos iguales': [campana('24/25', 8, 30), campana('25/26', 8, 30)],
    'ultima mas temprana por una': [campana('23/24', 10, 30), campana('24/25', 10, 30), campana('25/26', 9, 30)],
    'ultima mas tarde por varias': [campana('23/24', 8, 30), campana('24/25', 8, 30), campana('25/26', 14, 30)],
    'una sola semana': [camp('25/26', [[20, 8000]])],
    'picos empatados': [camp('24/25', [[10, 500], [14, 500], [18, 500], [22, 500], [26, 500]]), camp('25/26', [[11, 700], [12, 700], [30, 100]])],
    'fenomenos y mayor pico': [campana('15/16', 8, 30), campana('16/17', 8, 30, 700), campana('17/18', 8, 30, 600), campana('22/23', 8, 30, 2200), campana('23/24', 8, 30, 1600), campana('25/26', 9, 30, 4000)],
    'ultimo pico menor': [campana('24/25', 8, 30, 3000), campana('25/26', 8, 30, 500)],
    'muchas campanas': ['18/19', '19/20', '20/21', '21/22', '22/23', '23/24', '24/25', '25/26'].map((c, i) => campana(c, 6 + (i % 5), 24 + 2 * (i % 4), 500 + 80 * i))
  };

  const ids = ['histWeekRange', 'histPeakChart'];
  const dom = ids.map(id => { const e = document.getElementById(id); return e && [e, e.textContent, e.style.height]; });
  const guardado = { model: window.hgHistoryModel, chart: window.getChartInstance, empty: window.hgEmpty, text: window.hgSetText, date: window.Date };
  const fotos = {};
  try {
    window.Date = DateFija;
    for (const conGrafico of [true, false]) {
      for (const [fn, nombre] of [[hgRenderTiming, 'tiempo'], [hgRenderPeak, 'pico']]) {
        for (const [caso, camps] of Object.entries(casos)) {
          const reg = [];
          window.hgHistoryModel = () => ({ camps, byCamp: new Map(camps.map(p => [p.camp, p])) });
          window.getChartInstance = id => { reg.push(['getChartInstance', id]); return conGrafico ? { setOption: (o, nuevo) => reg.push(['setOption', o, nuevo]), resize: () => reg.push(['resize']), getWidth: () => { reg.push(['getWidth']); return 640; } } : null; };
          window.hgEmpty = (id, t) => reg.push(['hgEmpty', id, t]);
          window.hgSetText = (id, t) => reg.push(['hgSetText', id, t]);
          dom.forEach(d => { if (d) { d[0].textContent = '(antes)'; d[0].style.height = ''; } });
          fn();
          fotos[`${conGrafico ? 'con grafico' : 'sin grafico'} ${nombre} ${caso}`] = hash({ llamadas: reg, dom: dom.map(d => d && [d[0].textContent, d[0].style.height]) });
        }
      }
    }
  } finally {
    window.Date = guardado.date; window.hgHistoryModel = guardado.model; window.getChartInstance = guardado.chart; window.hgEmpty = guardado.empty; window.hgSetText = guardado.text;
    dom.forEach(d => { if (d) { d[0].textContent = d[1]; d[0].style.height = d[2]; } });
  }
  return fotos;
}

async function probarHgTiming() {
  const base = await (await fetch('/docs/herramientas/fotos_hg_timing.json', { cache: 'no-store' })).json();
  const ahora = fotosHgTiming();
  const claves = new Set([...Object.keys(base), ...Object.keys(ahora)]);
  const dif = [...claves].filter(k => base[k] !== ahora[k]);
  console.log(dif.length ? `FALLA: ${dif.length} de ${claves.size} huellas distintas` : `OK: ${claves.size} de ${claves.size} huellas idénticas`);
  if (dif.length) { console.log(dif.slice(0, 20).map(k => `${k}: ${base[k]} -> ${ahora[k]}`).join('\n')); throw new Error('hgRenderTiming/hgRenderPeak cambió'); }
  return `OK ${claves.size}`;
}
