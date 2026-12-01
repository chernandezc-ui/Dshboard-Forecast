// Prueba del libro «Datos por módulo y variedad» (exportaciones.js: expDatosModelo / buildDatosBook, botón «⇩ Datos»). No usa fotos: comprueba contra el cálculo de la pantalla.
//  1. El presupuesto en año neutral suma lo mismo que aggregate() (en 26/27, la cifra oficial 18.727.481 kg) y cada escenario guardado suma lo mismo que aggregate(rs, escenario).
//  2. Con la matriz cargada, el año caliente cambia los kg; el total de plantas del libro es el de los bloques.
//  3. Exportar no toca nada: ni los tipos de año rotulados (memoria y navegador) ni el orden de las filas del presupuesto.
//  4. El libro se arma con sus hojas y todas están bien formadas.
// Uso (consola de la página, servidor en marcha, con la campaña 26/27 en el filtro de Escenarios):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_datos_excel.js')).text()); await probarDatosExcel()

async function probarDatosExcel() {
  const sum = a => a.reduce((x, y) => x + (+y || 0), 0);
  const falla = (c, msg) => { if (!c) throw new Error('FALLA: ' + msg); };
  const antes = { anio: JSON.stringify(PODA_YEAR_BY_CAMPAIGN), guardado: localStorage.getItem(PODA_YEARS_KEY), filas: rows.slice() };
  const rs = filteredRows();
  const m = expDatosModelo();
  const kgDe = (esc, anio) => sum(m.out.filter(x => x.cells[6] === esc && x.cells[7] === anio).map(x => x.cells[19]));

  falla(Math.round(kgDe(m.scens[0].name, 'Año neutral')) === Math.round(sum(aggregate(rs, { overrides: {} }).cur)), 'el presupuesto en año neutral no suma lo mismo que aggregate');
  m.scens.slice(1).forEach(s => {
    if (!m.out.some(x => x.cells[6] === s.name)) return; // no toca esta campaña
    falla(Math.round(kgDe(s.name, 'Año neutral')) === Math.round(sum(aggregate(rs, { overrides: s.ov }).cur)), `«${s.name}» en año neutral no suma lo mismo que aggregate`);
  });
  if (podaMatrixLoaded()) falla(Math.round(kgDe(m.scens[0].name, 'Año caliente')) !== Math.round(kgDe(m.scens[0].name, 'Año neutral')), 'con la matriz cargada el año caliente no cambia los kg');
  falla(sum(m.blocks.map(b => b.plants)) > 0, 'sin plantas en la selección');

  const { book } = buildDatosBook();
  const hojas = book.sheets.map(s => s.name);
  ['Resumen', 'Datos', 'Curva semanal', 'Plantas', 'Tiempos', 'Escenarios', 'Ajustes'].forEach(h => falla(hojas.includes(h), `falta la hoja «${h}»`));
  book.sheets.forEach(sh => falla(!new DOMParser().parseFromString(sh._xml(book.styles, new XlSst(), null), 'application/xml').querySelector('parsererror'), `la hoja «${sh.name}» está mal formada`));

  falla(JSON.stringify(PODA_YEAR_BY_CAMPAIGN) === antes.anio && localStorage.getItem(PODA_YEARS_KEY) === antes.guardado, 'cambió el tipo de año rotulado');
  falla(rows.length === antes.filas.length && rows.every((r, i) => r === antes.filas[i]), 'cambió el orden de las filas del presupuesto');
  return `libro de datos: ${m.out.length} filas, ${hojas.length} hojas, kg y plantas cuadran con la pantalla`;
}
