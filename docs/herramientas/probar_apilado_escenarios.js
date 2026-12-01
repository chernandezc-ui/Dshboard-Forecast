// Prueba del apilado «Diferencia vs escenario» y de la barra «Comparar» (consola de la página, con un presupuesto cargado, la pantalla de Escenarios abierta, un ancho de 1100 px o
// más y al menos dos escenarios guardados que cambien la campaña a la vista): la base de la comparación NO se ofrece en la línea semanal ni en el apilado de kilos, SÍ en el apilado
// en «Diferencia vs escenario»; la diferencia por grupo suma lo mismo que la del escenario entero contra su base; agrupando por breeder y condición salen los pares; contra otro
// escenario como base se mide contra él; y si el escenario en vista es la propia base se avisa en vez de dibujar ceros. También comprueba que la barra de zoom conserva sus tiradores verdes.
//   (0, eval)(await (await fetch('/docs/herramientas/probar_apilado_escenarios.js')).text()); await probarApiladoEscenarios()
async function probarApiladoEscenarios() {
  const ok = (c, m) => { if (!c) throw new Error('FALLA: ' + m); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const visible = sel => { const e = document.querySelector(sel); return !!e && !e.hidden && e.offsetParent !== null; };
  const chart = () => echarts.getInstanceByDom(document.getElementById('mainChart'));
  const saved = state.scenarios.filter(s => !isExcelScenario(s) && s.id !== state.baseScenarioId);
  ok(saved.length >= 2, 'hacen falta dos escenarios guardados');
  const [s1, s2] = saved;
  const antes = { vista: _simView, modo: _simStackMode, por: _simStackBy, hl: state.highlightScenario, cmp: [...state.compare], ref: WISH_UI.cmpRef };
  try {
    state.highlightScenario = null; WISH_UI.cmpRef = 'base';
    // 1) la línea semanal ya no ofrece la base de la comparación
    document.querySelector('[data-simview="line"]').click(); await wait(500);
    ok(visible('#simCmpBar [data-ctl="chips"]') && !visible('#simCmpBar [data-ctl="base"]'), 'la línea semanal no debe ofrecer la base de la comparación (sí el desplegable «Comparar»)');
    // 2) apilado de kilos: sin «Comparar» ni base (la barra solo trae «Escenario en vista»); el botón nuevo existe y está activo con escenarios
    document.querySelector('[data-simview="stack"]').click(); await wait(400);
    document.querySelector('[data-stackmode="kg"]').click(); await wait(400);
    ok(!visible('#simCmpBar [data-ctl="chips"]') && !visible('#simCmpBar [data-ctl="base"]'), 'el apilado en kilos no ofrece «Comparar» ni la base de la comparación (sí «Escenario en vista»)');
    const bscen = document.querySelector('[data-stackmode="scen"]');
    ok(bscen && !bscen.disabled && /escenario/i.test(bscen.textContent), 'debe haber un botón «Diferencia vs escenario» activo');
    // 3) apilado en diferencia vs escenario: la base SÍ se ofrece; sin escenario en vista avisa
    bscen.click(); await wait(500);
    ok(_simStackMode === 'scen' && visible('#simCmpBar [data-ctl="base"]') && !visible('#simCmpBar [data-ctl="chips"]'), 'en «Diferencia vs escenario» se ofrece la base de la comparación (y no «Comparar»)');
    ok(chart().getOption().series.length === 0 && /escenario en vista|ajustes/.test(JSON.stringify(chart().getOption().graphic || '')), 'sin escenario en vista debe avisar y no dibujar barras');
    // 4) con un escenario en vista: suma de las barras = escenario − presupuesto
    setScenarioInView(s1.id); await wait(800);
    let o = chart().getOption();
    ok(o.series.length > 0 && o.series.every(x => x.stack === 'tot'), 'con un escenario en vista deben salir barras apiladas por grupo');
    const filas = filteredRows(), a = aggregate(filas), tot = x => x.reduce((p, q) => p + q, 0);
    const esperado = tot(aggregate(filas, s1).cur) - tot(a.base), dibujado = o.series.reduce((p, x) => p + tot(x.data.map(v => v || 0)), 0);
    ok(Math.abs(esperado - dibujado) <= Math.max(5, Math.abs(esperado) * 1e-6), `la suma de las barras (${Math.round(dibujado)}) debe ser la diferencia del escenario contra su base (${Math.round(esperado)})`);
    ok(/vs/.test(o.yAxis[0].name || '') && (o.yAxis[0].name || '').includes(s1.name), 'el eje debe decir contra qué se mide');
    // 5) agrupando por breeder y condición salen los pares
    const por = document.getElementById('simStackBy'); por.value = 'licCond'; por.dispatchEvent(new Event('change', { bubbles: true })); await wait(600);
    o = chart().getOption();
    ok(o.series.length > 1 && o.series.every(x => / · /.test(x.name) || /^Otros/.test(x.name)), 'agrupando por breeder y condición deben salir pares «breeder · condición»');
    // 6) contra otro escenario como base
    state.compare.add(s2.id); renderScenarios(); renderSim(); await wait(500);
    const ref = document.querySelector('#simCmpBar .cmp-ref'); ok([...ref.options].some(op => op.value === s2.id), 'el otro escenario debe poder elegirse como base');
    ref.value = s2.id; ref.dispatchEvent(new Event('change', { bubbles: true })); await wait(700);
    o = chart().getOption();
    ok((o.yAxis[0].name || '').includes(s2.name) && o.series.length > 0, 'con otra base, el eje debe nombrarla y el gráfico dibujar la diferencia');
    const esp2 = tot(aggregate(filas, s1).cur) - tot(aggregate(filas, s2).cur), dib2 = o.series.reduce((p, x) => p + tot(x.data.map(v => v || 0)), 0);
    ok(Math.abs(esp2 - dib2) <= Math.max(5, Math.abs(esp2) * 1e-6), `la suma contra el otro escenario (${Math.round(dib2)}) debe ser ${Math.round(esp2)}`);
    // 7) el escenario en vista ES la base: aviso en vez de ceros
    state.highlightScenario = s2.id; renderSim(); await wait(500);
    ok(chart().getOption().series.length === 0 && /propia base/.test(JSON.stringify(chart().getOption().graphic || '')), 'si el escenario en vista es la base debe avisarlo');
    // 7b) la «Diferencia» en precio (la última vista) también se mide contra la base: la barra debe ofrecerla (si hay precios cargados)
    if (wishHasAnyPrice()) {
      const modoAntes = _simDiffMode; document.querySelector('[data-simview="diff"]').click(); await wait(400);
      document.querySelector('[data-diffmode="usd"]').click(); await wait(600);
      ok(visible('#simCmpBar [data-ctl="base"]'), 'la Diferencia en precio debe ofrecer la base de la comparación');
      document.querySelector(`[data-diffmode="${modoAntes}"]`)?.click(); await wait(300);
      document.querySelector('[data-simview="stack"]').click(); await wait(400);
    }
    // 8) la barra de zoom conserva sus tiradores verdes de siempre (se probaron negros el 29/10 y el usuario pidió volver al verde)
    document.querySelector('[data-stackmode="kg"]').click(); await wait(500);
    const sl = chart().getOption().dataZoom.find(d => d.type === 'slider');
    ok(sl && String(sl.handleStyle.color).toLowerCase() === '#0f6a57', 'los tiradores de la barra de zoom deben ser verdes (hoy: ' + (sl && sl.handleStyle.color) + ')');
  } finally {
    WISH_UI.cmpRef = antes.ref; state.compare = new Set(antes.cmp); state.highlightScenario = antes.hl; _simStackMode = antes.modo; _simStackBy = antes.por;
    const por = document.getElementById('simStackBy'); if (por) { por.value = antes.por; }
    document.querySelector(`[data-simview="${antes.vista}"]`)?.click(); renderScenarios(); renderSim();
  }
  return 'apilado entre escenarios: ok';
}
