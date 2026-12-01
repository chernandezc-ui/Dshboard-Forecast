// Prueba de la ventana grande (⛶) de «Escenarios y Wish List» (consola de la página, con un presupuesto cargado, la pantalla de Escenarios abierta, un ancho de 1100 px o más
// y al menos dos escenarios guardados; si ninguno aplica a la campaña a la vista, la prueba pone sola una campaña donde aplique alguno y la restaura al terminar): tres pestañas, la lista de escenarios junto a la curva (marcar y desmarcar sin salir), sin botones ⛶ adentro, Consolidado sin las
// franjas «Curvas … Δ contra», el encabezado del Gantt fijo al desplazar y todo de vuelta en su sitio al cerrar.
//   (0, eval)(await (await fetch('/docs/herramientas/probar_ventana_grande.js')).text()); await probarVentanaGrande()
async function probarVentanaGrande() {
  const ok = (c, m) => { if (!c) throw new Error('FALLA: ' + m); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const donde = id => { const e = document.getElementById(id); return e && (e.parentElement.id || e.parentElement.className); };
  const bloques = ['zoomSim', 'scenPanel', 'simTabGantt', 'simTabWeek', 'simGroupBy'];
  const antes = bloques.map(donde);
  const saved = state.scenarios.filter(s => s.id !== state.baseScenarioId);
  ok(saved.length >= 2, 'hacen falta dos escenarios guardados');
  // Las casillas de un escenario que no aplica a la campaña a la vista salen deshabilitadas: si ninguno aplica, se pone una campaña donde sí (y se restaura al final)
  const fc = getFilterValue('campaign'), campsAntes = [...fc];
  try {
    if (fc.size && !saved.some(s => [...scenarioCampaigns(s)].some(c => fc.has(c)))) {
      const camp = [...new Set(saved.flatMap(s => [...scenarioCampaigns(s)]))].sort()[0];
      ok(camp, 'precondición: algún escenario guardado debe modificar alguna campaña');
      fc.clear(); fc.add(camp); refreshEscenarioModule(); await wait(900);
    }
    document.querySelector('[data-zoom="sim"]').click(); await wait(900);
    ok([...document.querySelectorAll('#zoomTabs [data-ztab]')].map(b => b.textContent.trim()).join('|') === 'Curva semanal y escenarios|Editor de Ajustes|Gantt de poda|Consolidado', 'las pestañas deben ser Curva, Editor, Gantt y Consolidado');
    ok(document.getElementById('zoomSim').contains(document.getElementById('scenPanel')), 'la lista de escenarios debe ir junto a la curva');
    ok(![...document.querySelectorAll('#zoomBody [data-zoom]')].some(e => e.offsetParent !== null), 'no debe haber botones ⛶ dentro de la ventana');
    const cb = [...document.querySelectorAll('#zoomBody [data-scen]')].find(c => !c.checked && !c.disabled);
    ok(cb, 'debe haber un escenario sin marcar');
    const n = state.compare.size;
    cb.click(); await wait(600); ok(state.compare.size === n + 1, 'marcar un escenario en la ventana debe sumarlo a la comparación');
    cb.click(); await wait(600); ok(state.compare.size === n, 'desmarcarlo debe quitarlo');
    ok(!document.getElementById('zoomModal').hidden, 'la ventana debe seguir abierta');
    // Editor de Ajustes: la tabla se ve (con filas) y cabe en la ventana
    document.querySelector('[data-ztab="edit"]').click(); await wait(1200);
    const tabla = document.getElementById('editGridTable'), cuerpo = document.getElementById('zoomBody');
    ok(tabla.getBoundingClientRect().width > 300 && document.querySelectorAll('#zoomBody .tabulator-row').length > 0, 'la tabla del Editor debe verse con filas');
    ok(tabla.getBoundingClientRect().bottom <= cuerpo.getBoundingClientRect().bottom + 2, 'la tabla del Editor debe caber en la ventana');
    // Gantt de poda: al desplazar la ventana el encabezado baja con el scroll (headY > 0) y tiene que seguir dibujado (antes el zoom de filas lo descartaba)
    document.querySelector('[data-ztab="gantt"]').click(); await wait(1200);
    // Gantt y Editor son pestañas «fluidas» (desde el 29/10): la cabecera de la ventana (título y pestañas) no está fija, sube al bajar, y el que se desplaza es la caja entera
    const caja = document.querySelector('#zoomModal .zoom-modal'), cab = caja.querySelector('.zoom-head');
    ok(caja.classList.contains('zoom-fluido') && getComputedStyle(caja).overflowY === 'auto' && getComputedStyle(cab).position !== 'sticky', 'el Gantt debe ir en una ventana fluida (la cabecera no queda fija)');
    ok(caja.scrollHeight > caja.clientHeight, 'la ventana fluida debe poder desplazarse');
    ok(GANTT_EDIT_UI.model.items.length <= ganttVisibleRows(GANTT_EDIT_UI.model.items.length, true) || ganttVisibleRows(GANTT_EDIT_UI.model.items.length, true) > 24, 'el Gantt debe usar más filas que las 24 de antes cuando hay espacio');
    const scroller = caja; // con la ventana fluida, el que se desplaza es la caja, no #zoomBody
    // el gráfico empieza ~190 px bajo la caja: hay que pasarlo para que el encabezado baje; con el panel del navegador oculto no hay cuadros de pantalla y el navegador no dispara el «scroll» solo
    scroller.scrollTop = Math.min(320, scroller.scrollHeight - scroller.clientHeight); scroller.dispatchEvent(new Event('scroll')); await wait(900);
    const zr = CHART_INSTANCES.gEditChart.getZr(); zr.refreshImmediately();
    ok(GANTT_EDIT_UI.headY > 0 && zr.storage.getDisplayList(true).some(e => e.style && e.style.text === 'Empresa'), `el encabezado del Gantt debe seguir dibujado al desplazar la ventana (headY ${GANTT_EDIT_UI.headY}, scrollTop ${scroller.scrollTop}, alto ${scroller.scrollHeight}/${scroller.clientHeight})`);
    document.querySelector('[data-ztab="consol"]').click(); await wait(900);
    ok(!caja.classList.contains('zoom-fluido') && caja.scrollTop === 0, 'el Consolidado vuelve a la ventana de siempre (cabecera fija)');
    ok(![...document.querySelectorAll('#zoomBody .sim-source')].some(e => !e.hidden), 'el Consolidado no debe traer la franja «Curvas … Δ contra»');
    ok(!document.getElementById('zoomSim').contains(document.getElementById('scenPanel')), 'al cambiar de pestaña, la lista de escenarios vuelve a su panel');
    document.getElementById('zoomClose').click(); await wait(500);
    ok(JSON.stringify(bloques.map(donde)) === JSON.stringify(antes), 'al cerrar, cada bloque debe volver a donde estaba');
    return 'ventana grande: ok';
  } finally {
    if (campsAntes.join() !== [...fc].join()) { fc.clear(); campsAntes.forEach(c => fc.add(c)); refreshEscenarioModule(); }
  }
}
