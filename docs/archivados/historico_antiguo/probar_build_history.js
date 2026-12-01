// Prueba de caracterización de buildHistoryFromLedgerRows (app.js): convierte el archivo de «Histórico de cosecha» (plantilla simple o ficha real de campo) en filas semanales y productividad.
// Calcula una huella (hash) de lo que devuelve para casos armados a mano que fuerzan cada rama, más dos lotes grandes generados con una semilla fija, y la compara con
// docs/herramientas/fotos_build_history.json:
//   · PLANTILLA: vacío, una fila, alias de columnas (con y sin acento), ha/plantas por semana (gana la última semana, empate gana la última fila), sin ha ni plantas, ha y plantas en 0, grupos por
//     condición/breeder/sector, etiquetas de campaña distintas, filas inválidas (sin empresa, variedad, semana o kg) y el módulo con ingeniero asignado;
//   · FICHA: detección por «Kg Total», «SemCal» o «Válvula», varios días en una semana, semana 53 (se funde con la 52), válvulas repetidas (la última manda) y de varias válvulas (se suman),
//     válvulas sin ha o sin plantas, sin turno/válvula, empresa vacía (ACP) y Qali, campaña como 25, 2025 o 125, filas descartadas (se cuentan en `skipped`) y grupos por sector/breeder/condición.
// Se corre ANTES y DESPUÉS de tocar buildHistoryFromLedgerRows. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_build_history.js')).text()); await probarBuildHistory()
//   await fotosBuildHistory()      // solo calcula (para guardar un archivo nuevo)
// Límites: son casos sintéticos (no hay un BI_Cosecha2.xlsx en la carpeta); el orden de las filas devuelto cuenta (es el de inserción de los Map).
function fotosBuildHistory() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const canon = o => JSON.stringify(o, (k, v) => (typeof v === 'function' ? '[fn]' : (typeof v === 'number' ? +v.toFixed(6) : (v instanceof Map ? { __map: [...v] } : (v instanceof Set ? { __set: [...v] } : v)))));
  const hash = o => { const s = canon(o) ?? 'undefined'; return fnv(s) + ':' + s.length; };
  const fotos = {};

  const pl = o => ({ Empresa: 'ACP', 'Campaña': '25/26', Modulo: '1', Variedad: 'Biloxi', Semana: 30, Kg: 1000, ...o });
  const plantilla = {
    'vacio': [],
    'una fila': [pl({})],
    'con ha y plantas': [pl({ Ha_Productivas: 10, Plantas_Productivas: 5000 })],
    'alias sin acento': [{ Empresa: 'ACP', Campana: '25/26', Modulo: '2', Variedad: 'Duke', Semana: 20, Kg: 500, Condicion: 'Orgánico', 'Licenciatario STD': 'sekoya' }],
    'alias con acento': [{ Empresa: 'Qali', 'Campaña': '26/27', 'Módulo': '3', Variedad: 'Duke', Semana: 21, Kg: 700, 'Condición': 'Convencional', Licenciatario: 'hortifrut', Sector: 'S1', Ha: 4, Plantas: 800 }],
    'gana la ultima semana': [pl({ Semana: 30, Ha_Productivas: 10, Plantas_Productivas: 5000 }), pl({ Semana: 32, Ha_Productivas: 12, Plantas_Productivas: 6000 }), pl({ Semana: 31, Ha_Productivas: 99, Plantas_Productivas: 99 })],
    'misma semana gana la ultima fila': [pl({ Ha_Productivas: 10, Plantas_Productivas: 5000 }), pl({ Ha_Productivas: 11, Plantas_Productivas: 5500 })],
    'ha sin plantas y al reves': [pl({ Semana: 30, Ha_Productivas: 10 }), pl({ Modulo: '2', Semana: 30, Plantas_Productivas: 700 })],
    'sin ha ni plantas': [pl({ Semana: 30 }), pl({ Semana: 31, Kg: 250 })],
    'ha y plantas en cero': [pl({ Ha_Productivas: 0, Plantas_Productivas: 0 })],
    'grupos por condicion y breeder': [pl({ Condicion: 'Convencional' }), pl({ Condicion: 'Orgánico' }), pl({ 'Licenciatario STD': 'sekoya' }), pl({ Licenciatario: 'oz blue' })],
    'sector': [pl({ Sector: 'A' }), pl({ Sector: 'B' }), pl({})],
    'etiquetas de campana': [pl({ 'Campaña': '2025/26' }), pl({ 'Campaña': 'Camp. 26/27' }), pl({ 'Campaña': '27 / 28' }), pl({ 'Campaña': 'x' })],
    'modulo con ingeniero': [pl({ Modulo: '9.1' }), pl({ Modulo: '13.2' }), pl({ Modulo: 'Q1' })],
    'filas invalidas': [pl({ Empresa: '' }), pl({ Variedad: '' }), pl({ Semana: '' }), pl({ Kg: '' }), pl({})],
    'kg en cero y negativo': [pl({ Kg: 0 }), pl({ Semana: 31, Kg: -5 })]
  };
  for (const [n, d] of Object.entries(plantilla)) fotos['plantilla ' + n] = hash(buildHistoryFromLedgerRows(d));

  const fi = o => ({ 'Campaña': 25, Variedad: 'Biloxi', Semana: 30, 'Kg Total': 100, 'Módulo': '1', 'Turno': 1, 'Válvula': 'V1', 'Área': 2, Plantas: 400, ...o });
  const ficha = {
    'una fila': [fi({})],
    'deteccion por SemCal': [{ 'Campaña': 25, Variedad: 'Biloxi', Semana: 30, Kg: 50, SemCal: 45, Modulo: '1' }],
    'deteccion por Valvula y Kg': [{ 'Campaña': 25, Variedad: 'Biloxi', Semana: 30, Kg: 50, Valvula: 'A', Turno: 1, Area: 1, Plantas: 100, Modulo: '1' }],
    'dias de una misma semana': [fi({ 'Kg Total': 10 }), fi({ 'Kg Total': 20 }), fi({ 'Kg Total': 30, Semana: 31 })],
    'semana 53 se funde con la 52': [fi({ Semana: 52, 'Kg Total': 10 }), fi({ Semana: 53, 'Kg Total': 20 })],
    'valvula repetida manda la ultima': [fi({ 'Área': 2, Plantas: 400 }), fi({ 'Área': 3, Plantas: 500 })],
    'varias valvulas se suman': [fi({}), fi({ 'Válvula': 'V2', 'Área': 5, Plantas: 700 }), fi({ Turno: 2, 'Válvula': 'V1', 'Área': 1, Plantas: 100 })],
    'valvula sin ha': [fi({ 'Área': undefined }), fi({ 'Válvula': 'V2', 'Área': 5, Plantas: 700 })],
    'valvula sin plantas': [fi({ Plantas: undefined })],
    'sin turno ni valvula': [{ 'Campaña': 25, Variedad: 'Biloxi', Semana: 30, 'Kg Total': 100, 'Módulo': '1' }],
    'turno sin valvula': [fi({ 'Válvula': undefined, SemCal: 40 })],
    'empresa vacia es ACP y Qali': [fi({}), fi({ Empresa: 'Qali' }), fi({ Empresa: 'acp' })],
    'campana como 2025 y 125': [fi({ 'Campaña': 2025 }), fi({ 'Campaña': 125, Semana: 31 }), fi({ 'Campaña': 99, Semana: 32 }), fi({ 'Campaña': 0, Semana: 33 })],
    'campana negativa y decimal': [fi({ 'Campaña': -1 }), fi({ 'Campaña': 25.9, Semana: 31 })],
    'filas descartadas': [fi({ 'Campaña': '' }), fi({ Variedad: '' }), fi({ Semana: '' }), fi({ 'Kg Total': '' }), fi({})],
    'grupos por sector breeder condicion': [fi({ Sector: 'A' }), fi({ Sector: 'B' }), fi({ 'Licenciatario STD': 'sekoya' }), fi({ Licenciatario: 'oz blue' }), fi({ 'Condición': 'Orgánico' })],
    'sector vacio y nulo': [fi({ Sector: '' }), fi({ Sector: '  ', Semana: 31 })],
    'modulo con ingeniero': [fi({ 'Módulo': '9.1' }), fi({ 'Módulo': '13.2', Semana: 31 })],
    'kg cero y negativo': [fi({ 'Kg Total': 0 }), fi({ 'Kg Total': -3, Semana: 31 })]
  };
  for (const [n, d] of Object.entries(ficha)) fotos['ficha ' + n] = hash(buildHistoryFromLedgerRows(d));

  // lotes grandes con semilla fija
  let seed = 12345; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
  const pick1 = a => a[Math.floor(rnd() * a.length)];
  const lotePl = [], loteFi = [];
  for (let i = 0; i < 400; i++) {
    lotePl.push(pl({ Empresa: pick1(['ACP', 'Qali', '']), 'Campaña': pick1(['24/25', '25/26', '26/27']), Modulo: pick1(['1', '2', '9.1', '13.2', 'Q1']), Variedad: pick1(['Biloxi', 'Duke', 'Rocio', '']),
      Semana: pick1([20, 21, 22, 30, 31, 52, '']), Kg: pick1([0, 120, 350.5, 900, '']), Condicion: pick1(['', 'Convencional', 'Orgánico']), 'Licenciatario STD': pick1(['', 'sekoya', 'oz blue']),
      Sector: pick1(['', 'A', 'B']), Ha_Productivas: pick1([undefined, 0, 4, 10.5]), Plantas_Productivas: pick1([undefined, 0, 800, 5200]) }));
    loteFi.push(fi({ Empresa: pick1(['', 'Qali', 'ACP']), 'Campaña': pick1([24, 25, 26, 2026]), 'Módulo': pick1(['1', '2', '9.1', '13.2']), Variedad: pick1(['Biloxi', 'Duke', 'Rocio', '']),
      Semana: pick1([20, 21, 30, 52, 53, '']), 'Kg Total': pick1([0, 15, 80.25, 400, '']), Turno: pick1([1, 2, undefined]), 'Válvula': pick1(['V1', 'V2', 'V3', undefined]),
      'Área': pick1([undefined, 1.5, 2, 3]), Plantas: pick1([undefined, 200, 450]), Sector: pick1(['', 'A', 'B']), 'Licenciatario STD': pick1(['', 'sekoya']), 'Condición': pick1(['', 'Orgánico']) }));
  }
  fotos['plantilla lote 400'] = hash(buildHistoryFromLedgerRows(lotePl));
  fotos['ficha lote 400'] = hash(buildHistoryFromLedgerRows(loteFi));
  return fotos;
}

async function probarBuildHistory() {
  const fotos = fotosBuildHistory();
  const guardadas = await (await fetch('/docs/herramientas/fotos_build_history.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `buildHistoryFromLedgerRows: ${Object.keys(guardadas).length} huellas idénticas a las guardadas`;
}
