// Prueba de la subida de curvas propias: el lector de CSV (app.js: parseCsvText) y la biblioteca sin curvas repetidas (app.js: addCurves, matrizCurvas.js: ocSave).
//  1. CSV sin comillas: el lector nuevo da lo mismo que el anterior (se repite aquí tal cual como referencia).
//  2. CSV con comillas: "Sweet, Blue" es una celda, "" es una comilla, el salto de línea entre comillas no parte la fila, 5" pot es texto normal.
//  3. addCurves: una curva con la misma empresa + módulo + variedad reemplaza a la que hay (misma posición); las demás se agregan.
//  4. ocSave: guardar en «Curvas propias» una curva igual a otra de la biblioteca se rechaza; editar la propia curva no.
// Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_curvas_csv.js', { cache: 'no-store' })).text()); await probarCurvasCsv()
// No deja nada: guarda y restaura state.curves, OC_UI y showToast.

async function probarCurvasCsv() {
  const fallas = [];
  const igual = (nombre, a, b) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) fallas.push(`${nombre}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  };

  // 1. Referencia: el lector de CSV anterior (sin comillas).
  const viejo = (text) => {
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    if (!lines.length) return [];
    const sep = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
    const header = lines[0].split(sep).map((h) => h.trim());
    return lines.slice(1).map((line) => {
      const cells = line.split(sep);
      const o = {};
      header.forEach((h, i) => { o[h] = (cells[i] ?? '').trim(); });
      return o;
    });
  };
  const sinComillas = {
    plantilla: 'Empresa,Modulo,Variedad,Semana_Relativa,Porcentaje\nACP,13.1,Rocio,12,0.02\nACP,13.1,Rocio,13,0.05\n',
    crlf: 'Variedad,Semana,Porcentaje\r\nRocio,1,0.5\r\nRocio,2,0.5\r\n',
    puntoYComa: 'Variedad;Semana;Porcentaje\nRocio;1;0,5\nRocio;2;0,5',
    lineasEnBlanco: '\n\nVariedad,Semana\n\nRocio,1\n   \nRocio,2\n\n',
    celdasQueFaltan: 'A,B,C\n1,2\n1\n,,\n',
    espacios: ' Variedad , Semana \n  Rocio  ,  3  \n',
    ambosSeparadores: 'A;B,C\n1;2,3\n',
    soloEncabezado: 'A,B,C\n',
    vacio: '',
    soloBlancos: '\n  \n\n',
    sinSaltoFinal: 'A,B\n1,2',
  };
  Object.entries(sinComillas).forEach(([n, t]) => igual(`sin comillas «${n}»`, parseCsvText(t), viejo(t)));

  // 2. Con comillas.
  igual('coma entre comillas', parseCsvText('Variedad,Semana,Porcentaje\n"Sweet, Blue",1,0.5\n'), [{ Variedad: 'Sweet, Blue', Semana: '1', Porcentaje: '0.5' }]);
  igual('comilla doble escapada', parseCsvText('V,S\n"Say ""hi""",1\n'), [{ V: 'Say "hi"', S: '1' }]);
  igual('salto de línea entre comillas', parseCsvText('V,S\n"a\nb",1\nc,2\n'), [{ V: 'a\nb', S: '1' }, { V: 'c', S: '2' }]);
  igual('comilla en medio de la celda', parseCsvText('V,S\n5" pot,2\n'), [{ V: '5" pot', S: '2' }]);
  igual('punto y coma entre comillas', parseCsvText('V;S\n"A;B";1\n'), [{ V: 'A;B', S: '1' }]);
  igual('encabezado entre comillas', parseCsvText('"Variedad","Semana"\nRocio,1\n'), [{ Variedad: 'Rocio', Semana: '1' }]);
  igual('celda vacía entre comillas', parseCsvText('V,S\n"",1\n'), [{ V: '', S: '1' }]);
  igual('comilla sin cerrar no rompe', parseCsvText('V,S\n"abc,1\n').length, 1);

  // De punta a punta: del CSV a las curvas.
  const cs = parseCurveRows(parseCsvText('Empresa,Modulo,Variedad,Semana_Relativa,Porcentaje\nACP,,"Sweet, Blue",1,0.25\nACP,,"Sweet, Blue",2,0.75\n'), 'relative');
  igual('curva de punta a punta', cs.map((c) => [c.company, c.variety, c.points.length]), [['ACP', 'Sweet, Blue', 2]]);

  // 3 y 4 tocan la biblioteca: se restaura al terminar.
  const guardadas = state.curves;
  const oc = { idx: OC_UI.idx, w: OC_UI.w, built: OC_UI.built };
  const toastOriginal = showToast;
  const toasts = [];
  try {
    const curva = (company, module, variety, extra = {}) => ({ company, module, variety, mode: 'absolute', points: [{ week: 1, value: 1 }], ...extra });

    // 3. addCurves
    state.curves = [curva('ACP', '', 'Zeta', { marca: 'vieja' }), curva('ACP', '9', 'Zeta'), curva('', '', 'Otra')];
    const n = addCurves([curva('ACP', '', 'Zeta', { marca: 'nueva' }), curva('ACP', '7', 'Zeta'), curva('QALI', '', 'Zeta')]);
    igual('addCurves: cuántas reemplazaron', n, 1);
    igual('addCurves: la igual se reemplaza en su sitio', state.curves.map((c) => [c.company, c.module, c.variety, c.marca ?? null]), [['ACP', '', 'Zeta', 'nueva'], ['ACP', '9', 'Zeta', null], ['', '', 'Otra', null], ['ACP', '7', 'Zeta', null], ['QALI', '', 'Zeta', null]]);
    igual('addCurves: subir lo mismo otra vez no agrega', [addCurves([curva('ACP', '7', 'Zeta')]), state.curves.length], [1, 5]);
    igual('addCurves: empresa y módulo vacíos son la misma identidad', [addCurves([curva(undefined, undefined, 'Otra')]), state.curves.length], [1, 5]);

    // 4. ocSave
    showToast = (t) => { toasts.push(t); };
    OC_UI.built = false; // que lea los puntos de OC_UI.w y no de la tabla de la pantalla
    state.curves = [curva('ACP', '', 'Zeta'), curva('ACP', '9', 'Zeta')];
    const intenta = (idx, company, module) => {
      toasts.length = 0;
      OC_UI.idx = idx;
      OC_UI.w = { company, module, variety: 'Zeta', mode: 'absolute', enabled: true, points: [{ week: 1, pct: 100 }] }; // 1 punto: si llega a esa validación, falla por eso
      const r = ocSave();
      const motivo = /^Ya hay una curva/.test(toasts[0] || '') ? 'repetida' : /^La curva necesita/.test(toasts[0] || '') ? 'pocos puntos' : toasts[0];
      return { r, motivo, curvas: state.curves.length };
    };
    igual('ocSave: nueva igual a otra se rechaza', intenta(-1, 'ACP', ''), { r: false, motivo: 'repetida', curvas: 2 });
    igual('ocSave: editar la 2.ª para que sea igual a la 1.ª se rechaza', intenta(1, 'ACP', ''), { r: false, motivo: 'repetida', curvas: 2 });
    igual('ocSave: editar la propia curva no se rechaza por repetida', intenta(0, 'ACP', ''), { r: false, motivo: 'pocos puntos', curvas: 2 });
    igual('ocSave: nueva con otro módulo no se rechaza por repetida', intenta(-1, 'ACP', '7'), { r: false, motivo: 'pocos puntos', curvas: 2 });
  } finally {
    showToast = toastOriginal;
    state.curves = guardadas;
    OC_UI.idx = oc.idx; OC_UI.w = oc.w; OC_UI.built = oc.built;
  }

  if (fallas.length) throw new Error(`FALLA: ${fallas.length} problemas:\n  ${fallas.join('\n  ')}`);
  return `curvas y CSV: ${Object.keys(sinComillas).length} CSV sin comillas idénticos al lector anterior, 8 con comillas, 4 de addCurves y 4 de ocSave`;
}
