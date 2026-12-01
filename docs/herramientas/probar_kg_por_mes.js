// Prueba de «Kg por mes» en modo Diferencia (consola de la página, con un presupuesto cargado y una sola campaña a la vista): la suma de las diferencias de los meses de un
// escenario es su diferencia total contra la base (la misma cifra de las pastillas de «Diferencia»), y volver a «Kilos» deja el gráfico como estaba.
//   (0, eval)(await (await fetch('/docs/herramientas/probar_kg_por_mes.js')).text()); await probarKgPorMes()
async function probarKgPorMes() {
  const ok = (c, m) => { if (!c) throw new Error('FALLA: ' + m); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const click = sel => { document.querySelector(sel).click(); return wait(500); };
  const r26 = filteredRows().filter(r => r.base_prune != null);
  ok(r26.length > 4, 'hace falta una campaña con bloques con poda');
  const id = 'prueba_mes';
  // 4 bloques con la poda movida (cambia en qué mes caen los kg, no el total) y uno con kg/planta digitado (cambia el total: la prueba no puede quedar en 0)
  const ov = Object.fromEntries(r26.slice(0, 4).map((r, i) => [rowKey(r), { targetPrune: ((r.base_prune + 3 + i) % 52) + 1, targetYield: null }]));
  ov[rowKey(r26[4])] = { targetPrune: null, targetYield: 3.5 };
  state.scenarios.push({ id, name: 'Prueba mes', color: '#e91e63', overrides: ov });
  state.compare.add(id);
  try {
    renderScenarios();
    await click('[data-simview="month"]'); await click('[data-monthmode="kg"]');
    renderSim(); await wait(500); // un escenario recién agregado a mano entra en el gráfico a partir del segundo dibujo
    const serie = () => CHART_INSTANCES.mainChart.getOption().series.map(s => [s.name, s.data]);
    const kilos = JSON.stringify(serie());
    await click('[data-monthmode="diff"]');
    const s = CHART_INSTANCES.mainChart.getOption().series.find(x => x.name === 'Prueba mes');
    ok(s, 'el escenario debe salir en la diferencia por mes');
    const suma = s.data.reduce((a, v) => a + (v || 0), 0);
    const pastilla = document.getElementById('simMonthKpis').innerText.replace(/,/g, '').match(/Prueba mes\s*([+−-]?[\d]+)\s*kg/);
    ok(pastilla, 'la pastilla del escenario debe estar arriba');
    const total = +(pastilla[1].replace('−', '-'));
    ok(Math.abs(suma - total) <= 12, `la suma de los meses (${Math.round(suma)}) debe ser la diferencia total (${total})`);
    ok(!document.getElementById('simMonthBar').hidden, 'la barra del modo debe verse en «Kg por mes»');
    await click('[data-monthmode="kg"]');
    ok(JSON.stringify(serie()) === kilos, 'volver a «Kilos» debe dejar el gráfico igual');
    return `kg por mes (diferencia): ok · suma de los meses ${Math.round(suma)} kg = pastilla ${total} kg`;
  } finally {
    state.scenarios = state.scenarios.filter(x => x.id !== id); state.compare.delete(id); renderScenarios(); renderSim();
  }
}
