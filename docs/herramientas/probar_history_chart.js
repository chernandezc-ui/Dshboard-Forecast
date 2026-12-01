// Prueba de caracterización de renderHistoryChart (historicoGraficos.js): el gráfico de curvas por semana del Histórico (kg por semana, acumulado % y «¿Cuándo se cosecha?»).
// Para cada caso arma un historial sintético (con filteredHistory sustituida) y calcula una huella (hash) de:
//   · lo que se le pasa a renderDynamicChart (que se sustituye por un registro): categorías, series (nombre, datos, color, trazo), unidad, decimales, corte de año, textos vacíos y lo que
//     devuelve la etiqueta del eje X para cada categoría;
//   · el texto de «Meses que se muestran» (#histWeekRange), el título del eje (#histUnitLabel) y la frase de lectura (#histReading: texto y si se ve);
//   · en la vista «¿Cuándo se cosecha?» solo que llama a hgRenderTiming y no dibuja nada más.
// Casos: sin datos; una campaña; varias completas; completas + una en curso; cosecha que cruza el cambio de año; semanas fuera de rango o sin semana; campañas activas que no están en el histórico;
// 0 kg; una sola campaña completa (sin promedio); dos completas. Cada uno en las tres vistas (HG_UI.time = 'week', 'accum', 'timing'). El reloj se congela en 28/10/2026 (la campaña en curso es la 26/27).
// Se corre ANTES y DESPUÉS de tocar renderHistoryChart. Uso (consola de la página, servidor en marcha, con historicoGraficos.js cargado: abre antes «Histórico»):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_history_chart.js')).text()); await probarHistoryChart()
//   fotosHistoryChart()      // solo calcula (para guardar un archivo nuevo)
// Límites: el gráfico es falso (renderDynamicChart no dibuja); depende de los meses y semanas del año agrícola de la aplicación.
function fotosHistoryChart() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const canon = o => JSON.stringify(o, (k, v) => (typeof v === 'function' ? '[fn]' : (typeof v === 'number' ? +v.toFixed(6) : (v === undefined ? '__undef' : v))));
  const hash = o => { const s = canon(o); return fnv(s) + ':' + s.length; };

  const DateReal = Date, FECHA = new DateReal(2026, 9, 28, 12, 0, 0).getTime();
  const DateFija = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };
  const fila = (camp, week, kg) => ({ company: 'ACP', campaign: camp, module: '1', variety: 'BILOXI', week, kg });
  const ciclo = (camp, base, semanas = [20, 24, 28, 32, 36, 40, 44, 48, 52, 3, 6]) => semanas.map((w, i) => fila(camp, w, Math.round(base * 1000 * (1 + (i % 4)) / 3)));
  const todas = (...cs) => cs.flatMap(([c, b, s]) => ciclo(c, b, s));
  const casos = {
    'sin datos': { h: [], act: ['25/26'] },
    'una campana': { h: todas(['25/26', 900]), act: ['25/26'] },
    'tres completas': { h: todas(['22/23', 700], ['23/24', 900], ['24/25', 1200]), act: ['22/23', '23/24', '24/25'] },
    'completas y en curso': { h: todas(['23/24', 900], ['24/25', 1200], ['25/26', 1500], ['26/27', 400, [28, 32, 36, 40]]), act: ['24/25', '25/26', '26/27'] },
    'solo en curso': { h: todas(['26/27', 400, [28, 32, 36, 40]]), act: ['26/27'] },
    'cruza el ano': { h: todas(['24/25', 900, [44, 48, 52, 1, 4, 8, 12]], ['25/26', 1100, [40, 46, 50, 2, 5, 9]]), act: ['24/25', '25/26'] },
    'semanas raras': { h: [...todas(['24/25', 900]), fila('24/25', null, 500), fila('24/25', 60, 100), fila('24/25', 0, 50), fila('24/25', 30, null)], act: ['24/25'] },
    'activas fuera del historial': { h: todas(['24/25', 900]), act: ['24/25', '20/21'] },
    'sin activas': { h: todas(['24/25', 900]), act: [] },
    'con cero kg': { h: [...todas(['23/24', 900]), ...[20, 28, 36].map(w => fila('24/25', w, 0))], act: ['23/24', '24/25'] },
    'dos completas': { h: todas(['24/25', 1200], ['25/26', 1500]), act: ['24/25', '25/26'] },
    'cuatro con en curso': { h: todas(['22/23', 700], ['23/24', 900], ['25/26', 1500], ['26/27', 300, [30, 34]]), act: ['22/23', '23/24', '25/26', '26/27'] },
    'una semana': { h: [fila('25/26', 30, 5000)], act: ['25/26'] },
    'una semana en curso': { h: [fila('26/27', 30, 5000)], act: ['26/27'] }
  };

  const guardado = { time: HG_UI.time, hist: window.filteredHistory, dyn: window.renderDynamicChart, timing: window.hgRenderTiming, date: window.Date, act: state.activeCampaigns };
  const ids = ['histWeekRange', 'histUnitLabel', 'histReading'];
  const dom = ids.map(id => { const e = document.getElementById(id); return e && [e, e.textContent, e.style.display]; });
  const fotos = {};
  try {
    window.Date = DateFija;
    for (const modo of ['week', 'accum', 'timing']) {
      for (const [nombre, c] of Object.entries(casos)) {
        const reg = [];
        window.renderDynamicChart = (id, o) => reg.push([id, o, typeof o.xLabelFormatter === 'function' ? (o.categories || []).map((v, k) => o.xLabelFormatter(v, k)) : null]);
        window.hgRenderTiming = () => reg.push(['timing']);
        window.filteredHistory = () => c.h;
        state.activeCampaigns = new Set(c.act);
        HG_UI.time = modo;
        dom.forEach(d => { if (d) { d[0].textContent = '(antes)'; d[0].style.display = 'none'; } });
        renderHistoryChart();
        fotos[`${modo} ${nombre}`] = hash({ llamadas: reg, dom: dom.map(d => d && [d[0].textContent, d[0].style.display]) });
      }
    }
  } finally {
    window.Date = guardado.date; window.renderDynamicChart = guardado.dyn; window.hgRenderTiming = guardado.timing; window.filteredHistory = guardado.hist; HG_UI.time = guardado.time; state.activeCampaigns = guardado.act;
    dom.forEach(d => { if (d) { d[0].textContent = d[1]; d[0].style.display = d[2]; } });
  }
  return fotos;
}

async function probarHistoryChart() {
  const fotos = fotosHistoryChart();
  const guardadas = await (await fetch('/docs/herramientas/fotos_history_chart.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `renderHistoryChart: ${Object.keys(guardadas).length} huellas idénticas a las guardadas`;
}
