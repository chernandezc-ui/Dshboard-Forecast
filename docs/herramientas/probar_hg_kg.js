// Prueba de caracterización de hgRenderKg (historicoGraficos.js): el gráfico «Kilos por campaña» del Histórico, en sus dos formas (total y por variedad) y su frase de lectura.
// Para cada caso arma un historial sintético (con filteredHistory sustituida), dibuja con un gráfico falso que solo guarda lo que le pasan, y calcula una huella (hash) de:
//   · las opciones de ECharts (estructura completa) y, de cada función que traen (ejes, globos, etiquetas), lo que devuelve con una batería fija de parámetros;
//   · el texto de la frase de lectura (#campaignBarsNote) y si el gráfico quedó vacío (mensaje).
// Casos: vacío; una campaña; solo campañas completas; solo la campaña en curso; varias completas + una en curso; crecimiento y caída; campaña con 0 kg; 7+ variedades (agrupa «Otras variedades»); variedades con
// número; una sola variedad. Cada uno en las dos formas (HG_UI.kg = 'total' y 'variety'). El reloj se congela en 28/10/2026 (la campaña en curso es la 26/27).
// Se corre ANTES y DESPUÉS de tocar hgRenderKg. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_hg_kg.js')).text()); await probarHgKg()
//   fotosHgKg()      // solo calcula (para guardar un archivo nuevo)
// Límites: el gráfico es falso (no se ve el dibujo real, solo lo que se le ordena); el ancho se fija en 800 px.
function fotosHgKg() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const baterias = [['25/26'], [0], [1234567], [[{ dataIndex: 1, seriesName: 'BILOXI', value: 5000, marker: '•' }, { dataIndex: 1, seriesName: 'Total', value: 9, marker: '•' }, { dataIndex: 1, seriesName: 'DUKE', value: 0, marker: '•' }]], [{ dataIndex: 1, value: 1234567 }], [{ dataIndex: 0, value: 0 }]];
  const llamar = f => baterias.map(a => { try { return String(f(...a)); } catch (e) { return 'ERR ' + e.message; } });
  const canon = o => JSON.stringify(o, (k, v) => (typeof v === 'function' ? { __fn: llamar(v) } : (typeof v === 'number' ? +v.toFixed(6) : v)));
  const hash = o => { const s = canon(o); return fnv(s) + ':' + s.length; };

  const DateReal = Date, FECHA = new DateReal(2026, 9, 28, 12, 0, 0).getTime();
  const DateFija = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(FECHA); } static now() { return FECHA; } };
  const filaH = (camp, week, kg, variety) => ({ company: 'ACP', campaign: camp, module: '1', variety, week, kg });
  const campanas = (lista, vars) => lista.flatMap(([camp, kgBase]) => vars.flatMap((v, vi) => [20, 25, 30, 35].map((w, wi) => filaH(camp, w, Math.round(kgBase * 1000 * (vi + 1) * (wi + 1) / 10), v))));
  const V3 = ['BILOXI', 'DUKE', 'SEKOYA POP'];
  const casos = {
    'vacio': [],
    'una campana completa': campanas([['25/26', 1000]], V3),
    'solo completas': campanas([['23/24', 800], ['24/25', 1200], ['25/26', 1500]], V3),
    'solo la campana en curso': campanas([['26/27', 900]], V3),
    'completas y en curso': campanas([['22/23', 700], ['23/24', 800], ['24/25', 1200], ['25/26', 1500], ['26/27', 600]], V3),
    'crecimiento y caida': campanas([['22/23', 2000], ['23/24', 3000], ['24/25', 1000], ['25/26', 2500]], V3),
    'campana con cero kg': [...campanas([['23/24', 1000], ['25/26', 1500]], V3), filaH('24/25', 20, 0, 'BILOXI')],
    'siete variedades': campanas([['24/25', 900], ['25/26', 1100]], ['A1', 'B2', 'C3', 'D4', 'E5', 'F6', 'G7', 'H8']),
    'variedades con numero': campanas([['24/25', 900], ['25/26', 1100]], ['FCE18 - 015', 'M', 'SEKOYA POP']),
    'una sola variedad': campanas([['24/25', 900], ['25/26', 1100]], ['BILOXI']),
    'sin semana ni variedad': [{ company: 'ACP', campaign: '25/26', module: '1', variety: '', week: null, kg: 500 }, { company: 'ACP', campaign: '24/25', module: '1', variety: 'DUKE', week: 30, kg: 300 }]
  };

  const guardado = { ui: HG_UI.kg, hist: window.filteredHistory, chart: window.getChartInstance, date: window.Date };
  const fotos = {};
  try {
    window.Date = DateFija;
    for (const modo of ['total', 'variety']) {
      for (const [nombre, filas] of Object.entries(casos)) {
        const captura = [];
        window.getChartInstance = id => (id === 'campaignBars' ? { getWidth: () => 800, setOption: (o, nm) => captura.push([o, nm]), resize() {} } : guardado.chart(id));
        window.filteredHistory = () => filas;
        HG_UI.kg = modo;
        hgRenderKg();
        fotos[`${modo} ${nombre}`] = hash({ opciones: captura, nota: document.getElementById('campaignBarsNote')?.textContent ?? null, notaVisible: document.getElementById('campaignBarsNote')?.style.display ?? null });
      }
    }
  } finally {
    window.Date = guardado.date; window.getChartInstance = guardado.chart; window.filteredHistory = guardado.hist; HG_UI.kg = guardado.ui;
  }
  return fotos;
}

async function probarHgKg() {
  const fotos = fotosHgKg();
  const guardadas = await (await fetch('/docs/herramientas/fotos_hg_kg.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `hgRenderKg: ${Object.keys(guardadas).length} huellas idénticas a las guardadas`;
}
