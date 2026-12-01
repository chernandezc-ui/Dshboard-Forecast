// Prueba de que el texto que viene del Excel (empresa, módulo, variedad, mensajes de error, nombres de series) no se ejecuta como HTML (app.js: renderCurveLibrary, prodBodyRows, renderBudgetSummary,
// los globos de renderDynamicChart; yieldFallback.js: yieldEstimateTooltip), de que el color de un escenario guardado solo puede ser «#rrggbb» (escenario.js: loadPersistedScenarios) y de que parseSheetGridXml conserva como texto el resultado de fórmulas de texto (t="str"), p. ej. «012».
// Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_escape_html.js', { cache: 'no-store' })).text()); await probarEscapeHtml()
// No cambia datos: guarda y restaura state.curves y el resumen del presupuesto.

// El color de un escenario guardado va a atributos style sin escapar: loadPersistedScenarios solo deja pasar «#rrggbb». No escribe nada: se sustituye la lectura un instante.
function fallasColorEscenario() {
  const fallas = [];
  const ok = (cond, msg) => { if (!cond) fallas.push(msg); };
  const leer = BigStore.getItem;
  BigStore.getItem = () => JSON.stringify([{ id: 'zzA', color: 'red" onmouseover="window.__xss=11' }, { id: 'zzB', color: '#FFC000' }, { id: 'zzC', color: '#8497b0' }, { id: 'zzD' }, { id: 'zzE', color: 'url(javascript:1)' }, null]);
  try {
    const lista = loadPersistedScenarios();
    ok(lista.length === 6, `escenarios guardados: se esperaban 6 elementos y hay ${lista.length}`);
    ok(lista[0] && !('color' in lista[0]) && lista[4] && !('color' in lista[4]), 'escenarios guardados: un color que no es #rrggbb no se quitó');
    ok(lista[1]?.color === '#FFC000' && lista[2]?.color === '#8497b0', 'escenarios guardados: un color #rrggbb válido se alteró');
    ok(lista[3] && !('color' in lista[3]) && lista[5] === null, 'escenarios guardados: un escenario sin color o un elemento nulo cambió');
  } finally {
    BigStore.getItem = leer;
  }
  return fallas;
}

async function probarEscapeHtml() {
  const fallas = [];
  const ok = (cond, msg) => { if (!cond) fallas.push(msg); };
  const veneno = (n) => `<img src=x onerror="window.__xss=${n}">`;
  window.__xss = 0;
  const espera = () => new Promise(r => setTimeout(r, 50)); // un <img> roto tarda un instante en disparar onerror

  // 1. Lector de hojas: el texto de una fórmula (t="str") no se vuelve número; el resto sigue igual.
  const xml = '<worksheet><sheetData><row r="1">'
    + '<c r="A1" t="str"><f>TEXT(12,"000")</f><v>012</v></c>'
    + '<c r="B1"><v>12</v></c>'
    + '<c r="C1" t="s"><v>0</v></c>'
    + '<c r="D1" t="b"><v>1</v></c>'
    + '<c r="E1" t="str"><v>Sekoya Pop</v></c>'
    + '</row></sheetData></worksheet>';
  const g = parseSheetGridXml(new TextEncoder().encode(xml), ['compartido'])[0];
  ok(g[0] === '012', `t="str" 012 -> ${JSON.stringify(g[0])}`);
  ok(g[1] === 12, `número sin t -> ${JSON.stringify(g[1])}`);
  ok(g[2] === 'compartido', `texto compartido -> ${JSON.stringify(g[2])}`);
  ok(g[3] === true, `booleano -> ${JSON.stringify(g[3])}`);
  ok(g[4] === 'Sekoya Pop', `t="str" texto -> ${JSON.stringify(g[4])}`);

  // 2. Tooltip del kg/planta heredado: una comilla en la variedad no cierra el atributo title.
  const tip = yieldEstimateTooltip({ campaign: '27/28', variety: 'X" onmouseover="alert(1)<b>' }, { sourceCampaign: '26/27', averagedOver: 2 });
  ok(!/["<>]/.test(tip), `tooltip con " < > sin escapar: ${tip}`);
  ok(tip.includes('X&quot; onmouseover=&quot;alert(1)&lt;b&gt;'), 'tooltip no conserva el texto de la variedad');
  const cont = document.createElement('div');
  cont.innerHTML = `<span title="${tip}">x</span>`;
  ok(cont.firstChild.attributes.length === 1 && cont.firstChild.title.includes('onmouseover'), 'el atributo title se partió en varios atributos');

  // 3. Biblioteca de curvas.
  const guardadas = state.curves;
  try {
    state.curves = [{ variety: veneno(1), company: veneno(2), module: veneno(3), mode: 'relative', points: [{ week: 1, value: 1 }] }];
    renderCurveLibrary();
    const lib = document.getElementById('curveLibrary');
    ok(!lib.querySelector('img'), 'curveLibrary: se creó un <img> desde el texto de la curva');
    ok(lib.querySelector('b').textContent === veneno(1), 'curveLibrary: la variedad no se muestra como texto literal');
    const opcion = [...document.querySelectorAll('#curvePreviewSelect option')].find(o => o.textContent.includes('subida'));
    ok(opcion && opcion.textContent.startsWith(veneno(1)), 'curvePreviewSelect: la curva subida no se muestra como texto literal');
    state.curves = [{ variety: 'Ventura', company: '', module: '', mode: 'week', points: [{ week: 1, value: 1 }] }];
    renderCurveLibrary();
    ok(/Todas empresas · Todos módulos/.test(document.getElementById('curveLibrary').textContent), 'curveLibrary: sin empresa ni módulo ya no dice «Todas empresas · Todos módulos»');
  } finally {
    state.curves = guardadas;
    renderCurveLibrary();
  }

  // 4. Filas de la tabla de productividad (sin campañas: solo las celdas de bloque).
  const tb = document.createElement('table');
  tb.innerHTML = prodBodyRows({
    campsCols: [], vig: { on: false },
    rows: [{ x: { empresa: veneno(4), module: veneno(5), variety: veneno(6) }, cells: [], ages: [], mixed: false, condText: 'Convencional', ha: 1, runs: [] }],
  });
  ok(!tb.querySelector('img'), 'prodBodyRows: se creó un <img> desde empresa, módulo o variedad');
  ok(tb.querySelector('.sticky3').textContent === veneno(6), 'prodBodyRows: la variedad no se muestra como texto literal');
  const normal = document.createElement('table');
  normal.innerHTML = prodBodyRows({
    campsCols: [], vig: { on: false },
    rows: [{ x: { empresa: 'ACP', module: '12', variety: 'Sweet & Co' }, cells: [], ages: [], mixed: false, condText: 'Orgánico', ha: 1, runs: [] }],
  });
  ok(normal.querySelector('.sticky3').textContent === 'Sweet & Co', 'prodBodyRows: un nombre normal con & se altera');

  // 5. Resumen del presupuesto: el error de la hoja Wish List.
  const el = document.getElementById('budgetSummary');
  const antes = el ? { html: el.innerHTML, display: el.style.display } : null;
  if (el) {
    try {
      renderBudgetSummary({ blocks: 1, totalKg: 1, wish: { error: veneno(7) } });
      ok(!el.querySelector('img'), 'renderBudgetSummary: se creó un <img> desde el error de Wish List');
      ok(el.textContent.includes(veneno(7)), 'renderBudgetSummary: el error no se muestra como texto literal');
    } finally {
      el.innerHTML = antes.html;
      el.style.display = antes.display;
    }
  }

  // 6. Globos (tooltips) de los gráficos: nombre de la serie y rótulo del eje (globo a medida con deltaBase) y nombre de la porción del donut.
  const cajas = [];
  const grafico = (id, left, config, dataIndex) => {
    const caja = document.createElement('div');
    caja.id = id;
    caja.style.cssText = `position:fixed;left:${left}px;top:0;width:480px;height:300px;background:#fff;z-index:99999`;
    document.body.appendChild(caja);
    const chart = renderDynamicChart(id, config);
    cajas.push({ id, caja, chart });
    chart.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex });
    return caja;
  };
  try {
    const linea = grafico('tmpEscapeLinea', 0, { type: 'line', unit: 'kg', deltaBase: veneno(8), categories: ['S1', veneno(9), 'S3'], series: [{ name: veneno(8), data: [10, 20, 30] }, { name: 'Otro', data: [12, 18, 33] }] }, 1); // 1 = la semana con el rótulo malicioso
    const dona = grafico('tmpEscapePie', 500, { type: 'pie', unit: 'kg', series: [{ data: [{ name: veneno(10), value: 5 }, { name: 'B', value: 7 }] }] }, 0);
    await espera();
    ok(!linea.querySelector('img'), 'globo del gráfico de líneas: se creó un <img> desde el nombre de la serie o del eje');
    ok(linea.textContent.includes(veneno(8)) && linea.textContent.includes(veneno(9)), 'globo del gráfico de líneas: el nombre no se muestra como texto literal');
    ok(!dona.querySelector('img'), 'globo del donut: se creó un <img> desde el nombre de la porción');
    ok(dona.textContent.includes(veneno(10)), 'globo del donut: el nombre no se muestra como texto literal');
  } finally {
    cajas.forEach(({ id, caja, chart }) => { chart.dispose(); delete CHART_INSTANCES[id]; caja.remove(); });
  }

  fallas.push(...fallasColorEscenario()); // 7. Color de un escenario guardado

  await espera();
  ok(window.__xss === 0, `se ejecutó código del texto (window.__xss = ${window.__xss})`);
  delete window.__xss;
  if (fallas.length) throw new Error(`FALLA: ${fallas.length} problemas: ${fallas.join('; ')}`);
  return `escape de HTML: 7 grupos de comprobaciones, sin código ejecutado${el ? '' : ' (no había #budgetSummary: se omitió el grupo 5)'}`;
}
