// Prueba del arrastre de una poda en el Gantt editable (gantt.js): ganttEditShowGhost (mientras se arrastra) y el cierre del gesto (finish, aquí con Escape).
// Los dos mandan datos a las series zona y ghost con chart.setOption({ series: [...] }), que ECharts mezcla POR POSICIÓN. El orden de ganttSeriesList es
// encabezado, filas, grupos, poda, zona, ghost; un hueco de menos hacía que la zona verde pisara la serie «poda» (las barras de poda se apagaban al arrastrar).
// La prueba arma un gráfico real fuera de pantalla, llama a las funciones reales y mira los datos de cada serie POR NOMBRE.
// Uso (consola de la página, servidor en marcha, pantalla ancha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_gantt_arrastre.js', { cache: 'no-store' })).text()); await probarGanttArrastre()
// Límites: no simula el ratón (mousedown/mousemove); ganttEditSet y renderGanttEdit se anulan solo durante la prueba (se restauran).
async function probarGanttArrastre() {
  const rs = rows.filter(r => r.campaign === '27/28' && r.base_prune != null);
  const model = ganttBuildModel(rs, { edit: true, canEdit: true, pad: 4 });
  const N = model.items.length, nCols = model.posList.length;
  if (!N || nCols < 6) throw new Error(`FALLA: el modelo no sirve para la prueba (${N} filas, ${nCols} columnas)`);
  const it = model.items.find(i => i.editable) || model.items[0];
  const row = model.items.indexOf(it);
  const ctx = { ...GANTT_CTX_EDIT, ui: { model, drag: null } };
  const opt = ganttChartOption(model, { start: 0, end: 100 }, GANTT_CTX_EDIT);
  const nombres = opt.series.map(s => s.name);
  const esperado = ['encabezado', 'filas', 'grupos', 'poda', 'zona', 'ghost'];
  if (nombres.join() !== esperado.join()) throw new Error(`FALLA: cambió el orden de las series (${nombres.join()}); hay que revisar ganttEditShowGhost y finish`);

  const caja = document.createElement('div');
  caja.style.cssText = 'position:fixed;left:-20000px;top:0;width:1100px;height:900px';
  document.body.appendChild(caja);
  const ch = echarts.init(caja, null, { renderer: 'canvas', width: 1100, height: 900 });
  const largo = () => Object.fromEntries(ch.getOption().series.map(s => [s.name, s.data.length]));
  const guardado = { set: window.ganttEditSet, render: window.renderGanttEdit };
  const errores = [];
  const igual = (que, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) errores.push(`${que}: ${JSON.stringify(a)} ≠ esperado ${JSON.stringify(b)}`); };
  try {
    ch.setOption(opt, true);
    const antes = largo();
    if (!(antes.poda > 0)) throw new Error('FALLA: el gráfico de prueba no trae celdas de poda');
    igual('antes de arrastrar', [antes.zona, antes.ghost], [0, 0]);

    // 1) Mientras se arrastra: zona = 3 columnas, ghost = 1, poda intacta
    const d = { it, row, col: 5, zone: [1, 2, 5], started: true };
    ganttEditShowGhost(ch, ctx, d);
    const durante = largo();
    igual('poda durante el arrastre', durante.poda, antes.poda);
    igual('zona durante el arrastre', durante.zona, 3);
    igual('ghost durante el arrastre', durante.ghost, 1);

    // 2) Se mueve a otra columna: lo mismo
    d.col = 2;
    ganttEditShowGhost(ch, ctx, d);
    const movido = largo();
    igual('poda tras mover', movido.poda, antes.poda);
    igual('ghost tras mover', movido.ghost, 1);

    // 3) Escape cancela: zona y ghost vuelven a 0 y la poda sigue
    window.ganttEditSet = () => {};
    window.renderGanttEdit = () => {};
    ctx.ui.drag = d;
    ganttBindEdit(ch, ctx);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    const despues = largo();
    igual('arrastre cerrado', ctx.ui.drag, null);
    igual('poda tras cerrar', despues.poda, antes.poda);
    igual('zona tras cerrar', despues.zona, 0);
    igual('ghost tras cerrar', despues.ghost, 0);
  } finally {
    window.ganttEditSet = guardado.set;
    window.renderGanttEdit = guardado.render;
    ch.dispose();
    caja.remove();
  }
  if (errores.length) throw new Error('FALLA:\n  ' + errores.join('\n  '));
  return `arrastre del Gantt: la serie poda conserva sus celdas y zona/ghost van a su serie (${nCols} columnas, ${N} filas)`;
}
