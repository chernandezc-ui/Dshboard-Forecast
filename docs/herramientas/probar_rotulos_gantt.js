// Prueba de los rótulos de Empresa y Módulo del Gantt de poda (gantt.js: renderGroupLabels). Desplaza el Gantt por todas sus posiciones, de tres en tres filas, y comprueba que en cada una haya
// tantas empresas como módulos y que dos módulos no queden uno encima del otro (el fallo que dejaba rótulos duplicados porque ECharts conservaba los textos de la pasada anterior).
// Uso (consola de la página, servidor en marcha, pestaña «Gantt de poda» de Escenarios a la vista y con varias filas; conviene marcar escenarios y «Poda real»):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_rotulos_gantt.js')).text()); await probarRotulosGantt()

async function probarRotulosGantt(id = 'gEditChart') {
  const ch = echarts.getInstanceByDom(document.getElementById(id));
  if (!ch) throw new Error('FALLA: no hay un Gantt a la vista (abre la pestaña «Gantt de poda»)');
  const n = ch.getOption().series.find(s => s.name === 'filas').data.length;
  const dz = ch.getOption().dataZoom && ch.getOption().dataZoom[0];
  const vis = dz ? Math.round((dz.end - dz.start) / 100 * n) : n;
  const fallas = [];
  let posiciones = 0;
  for (let off = 0; off + vis <= n; off += 3) {
    posiciones++;
    ch.dispatchAction({ type: 'dataZoom', start: 100 * off / n, end: 100 * (off + vis) / n });
    await new Promise(r => setTimeout(r, 60));
    const t = ch.getZr().storage.getDisplayList(true)
      .filter(e => e.style && e.style.text && /Inter/.test(e.style.font || '') && e.style.x < 100 && e.style.y > 40 && !['Empresa', 'Módulo', 'Variedad'].includes(e.style.text))
      .map(e => ({ t: e.style.text, y: e.style.y, px: parseInt(e.style.font.split(' ')[1]), x: e.style.x }));
    const emp = t.filter(e => e.x < 20), mod = t.filter(e => e.x >= 20).sort((a, b) => a.y - b.y);
    if (emp.length !== mod.length) fallas.push(`posición ${off}: ${emp.length} empresas y ${mod.length} módulos`);
    for (let k = 1; k < mod.length; k++) if (mod[k].y - mod[k - 1].y < (mod[k].px + mod[k - 1].px) / 2) fallas.push(`posición ${off}: módulos ${mod[k - 1].t} y ${mod[k].t} encimados`);
  }
  if (fallas.length) throw new Error(`FALLA: ${fallas.length} problemas, p. ej. ${fallas.slice(0, 3).join('; ')}`);
  return `rótulos del Gantt: ${posiciones} posiciones de desplazamiento, sin duplicados ni encimados`;
}
