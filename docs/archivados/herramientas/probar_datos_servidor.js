// Prueba de datosBD.js: el presupuesto que arma la página con /api/datos/estandar tiene que ser el mismo que sale de leer el Excel de origen.
// Se pega en la consola con la página abierta desde servidor.py (python_portable\python.exe servidor.py --puerto 8799) y devuelve { total, fallos }.
(async () => {
  const fallos = [];
  let total = 0;
  const igual = (nombre, a, b) => {
    total++;
    const redondea = (k, v) => (typeof v === 'number' ? Math.round(v * 1e12) / 1e12 : v); // la base guarda los decimales del Excel; la suma de la curva Wish puede variar en el 17.º dígito
    const ja = JSON.stringify(a, redondea), jb = JSON.stringify(b, redondea);
    if (ja !== jb) {
      let i = 0; while (i < ja.length && ja[i] === jb[i]) i++;
      fallos.push(`${nombre}: difiere desde ${i}: «${ja.slice(Math.max(0, i - 40), i + 80)}» ≠ «${jb.slice(Math.max(0, i - 40), i + 80)}»`);
    }
  };
  const sinRuido = st => {
    const { fileName, origen, huella, wish, ejecucion, ...r } = st;
    const { sheet, curves, sinBloque, ...ej } = ejecucion || {};
    return { r, wish: wish && { ...wish, sheet: null, avisos: wish.avisos.map(a => a.replace(/Fila \d+ de la hoja/, 'Fila N de la hoja')) }, ejecucion: ejecucion && ej };
  };

  const d = await (await fetch('/api/datos/estandar', { cache: 'no-store' })).json();
  const ruta = '/archivos/' + encodeURIComponent(d.origen.archivo);
  const resp = await fetch(ruta, { cache: 'no-store' });
  if (!resp.ok) return { total: 0, fallos: [`No se pudo leer ${ruta}: ${resp.status}`] };
  const xlsx = new File([await resp.arrayBuffer()], d.origen.archivo);
  const excel = await readBudgetWorkbook(xlsx);
  const serv = DatosBD._armar(d);

  igual('filas del presupuesto', serv.data.rows, excel.data.rows);
  igual('histProductivity', serv.data.histProductivity, excel.data.histProductivity);
  igual('productivityBase', serv.data.productivityBase, excel.data.productivityBase);
  igual('wish', serv.data.wish, excel.data.wish);
  igual('curveTable', serv.curveTable, excel.curveTable);
  igual('podaMeta', serv.podaMeta, excel.podaMeta);
  igual('estadísticas', sinRuido(serv.stats), sinRuido(excel.stats));
  igual('kg totales', serv.stats.totalKg, excel.stats.totalKg);

  // Diferencia conocida: el cargador no guarda las curvas en ejecución sin bloque en Programacion (p. ej. «Test Block · Varios»); no se usan y el Excel las avisa como «sin bloque».
  const ex = excel.stats.ejecucion, sv = serv.stats.ejecucion;
  total++;
  if (!sv.sinBloque.every(x => ex.sinBloque.includes(x)) || ex.sinBloque.length - sv.sinBloque.length !== ex.curves - sv.curves) {
    fallos.push(`curvas en ejecución sin bloque: Excel ${ex.curves} curvas / ${ex.sinBloque.length} sin bloque, servidor ${sv.curves} / ${sv.sinBloque.length}`);
  }

  const sinWish = { ...d, wish_list: [] };
  const sinEj = { ...d, curvas_ejecucion: [] };
  total += 2;
  try { if (DatosBD._armar(sinWish).stats.wish !== null) fallos.push('sin Wish List: stats.wish debería ser null'); } catch (e) { fallos.push('sin Wish List: ' + e.message); }
  try { if (DatosBD._armar(sinEj).stats.ejecucion !== null) fallos.push('sin Curvas en ejecución: stats.ejecucion debería ser null'); } catch (e) { fallos.push('sin Curvas en ejecución: ' + e.message); }
  return { total, fallos };
})()
