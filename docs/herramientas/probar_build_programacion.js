// Prueba de caracterización de buildFromProgramacion (app.js): arma los bloques del presupuesto (kg por semana, poda, tiempo de formación, avisos) a partir de la hoja «Programacion» (es el camino de la carga desde la base: datosBD.js → buildBudgetFromSheets).
// Calcula una huella (hash) de lo que devuelve y la compara con docs/herramientas/fotos_build_programacion.json:
// Casos SINTÉTICOS armados a mano que fuerzan cada rama: bloques partidos, poda en conflicto, poda fin válida y al revés, sectores mezclados, sin tiempo, semana sustituta y lejana
//     (tiempo y curva), sin curva, «Transición» e «Inicio Cosecha» propios (también en la escala 17-69), curvas en ejecución (usada, faltante en su campaña, sin bloque; Qali), bloques con 0 kg y filas inválidas.
// Se corre ANTES y DESPUÉS de tocar buildFromProgramacion. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_build_programacion.js')).text()); await probarBuildProgramacion()
//   await fotosBuildProgramacion()      // solo calcula (para guardar un archivo nuevo)
// Límites: no lee archivos Excel (la lectura .xlsx del navegador se retiró el 04/11, entrada 94); las que dependen del calendario no existen aquí (buildFromProgramacion no usa la fecha de hoy).
async function fotosBuildProgramacion() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const canon = o => JSON.stringify(o, (k, v) => (typeof v === 'function' ? '[fn]' : (typeof v === 'number' ? +v.toFixed(6) : (v instanceof Map ? { __map: [...v] } : (v instanceof Set ? { __set: [...v] } : v)))));
  const hash = o => { const s = canon(o) ?? 'undefined'; return fnv(s) + ':' + s.length; };
  const fotos = {};

  const fila = o => ({ Fundo: 'ACP', Variedad: 'Biloxi', 'Campaña': '27/28', 'Mód': 'M1', 'Condición': 'Convencional', ha: 10, Plantas: 1000, t: 5, Poda: 30, 'Licenciatario STD': 'SEKOYA', ...o });
  const curvaCorta = { 1: 0.2, 2: 0.3, 3: 0.3, 4: 0.2 };
  const tablaCurvas = { [fundoVariedadKey('ACP', 'Biloxi')]: { 30: curvaCorta, 31: curvaCorta, 45: curvaCorta }, [fundoVariedadKey('ACP', 'Duke')]: { 20: curvaCorta }, [fundoVariedadKey('QALI', 'Biloxi')]: { 30: curvaCorta }, [fundoVariedadKey('ACP', 'Lej26')]: { 30: curvaCorta } };
  const tiempos = { 'ACP|Biloxi|30': { tiempo_formacion: 12 }, 'ACP|Biloxi|45': { tiempo_formacion: 14 }, 'ACP|Biloxi|5': { tiempo_formacion: 9 }, 'ACP|Sinc|30': { tiempo_formacion: 8 }, 'ACP|Lej26|30': { tiempo_formacion: 7 }, 'ACP|Duke|20': { tiempo_formacion: 10 }, 'QALI|Biloxi|30': { tiempo_formacion: 11 } };
  const pctEj = Array(52).fill(0); pctEj[10] = 0.5; pctEj[11] = 0.5;
  const ejec = (campaign, module, variety) => ({ [execCurveKey(campaign, module, variety)]: { campaign, module, label: `${campaign} Mód ${module} ${variety}`, pct: pctEj } });

  const casos = {
    'un bloque': [fila({})],
    'dos filas del mismo bloque': [fila({}), fila({ ha: 4, Plantas: 400, t: 2 })],
    'poda en conflicto': [fila({ Poda: 30, t: 5 }), fila({ Poda: 31, t: 1 })],
    'poda en conflicto empatada': [fila({ Poda: 30, t: 3 }), fila({ Poda: 31, t: 3 })],
    'poda fin 42-44 dentro del eje': [fila({ Poda: 42, 'Poda fin': 44 })],
    'poda fin 42-40 da la vuelta al eje': [fila({ Poda: 42, 'Poda fin': 40 })],
    'poda fin 40-42 anterior al inicio del eje (se ignora)': [fila({ Poda: 40, 'Poda fin': 42 })],
    'poda fin 50-2 cruza el cambio de año': [fila({ Poda: 50, 'Poda fin': 2 })],
    'sin poda': [fila({ Poda: null })],
    'sector': [fila({ Sector: 'S1' })],
    'sectores mezclados': [fila({ Sector: 'S1', t: 5 }), fila({ Sector: 'S2', t: 1 })],
    'sin curva ni tiempo de formacion': [fila({ Variedad: 'Legacy', Poda: 30 })],
    'tiempo de una semana cercana': [fila({ Poda: 31 })],
    'tiempo de una semana lejana': [fila({ Poda: 20 })],
    'curva de una semana cercana': [fila({ Variedad: 'Duke', Poda: 21 })],
    'tiempo y curva a 26 semanas (el límite de lo lejano)': [fila({ Variedad: 'Lej26', Poda: 4 })],
    'tiempo y curva a 27 semanas (fuera del límite)': [fila({ Variedad: 'Lej26', Poda: 3 })],
    'curva de una semana lejana con tiempo exacto': [fila({ Poda: 5 })],
    'sin curva (con tiempo)': [fila({ Variedad: 'Sinc' })],
    'transicion propia': [fila({ 'Transición': 7 })],
    'inicio de cosecha propio': [fila({ 'Inicio Cosecha': 20 })],
    'inicio de cosecha en escala 53-69': [fila({ 'Inicio Cosecha': 60 })],
    'inicio de cosecha 0': [fila({ 'Inicio Cosecha': 0 })],
    'manual solo en la poda elegida': [fila({ Poda: 30, t: 5, 'Transición': 6 }), fila({ Poda: 31, t: 1, 'Transición': 9 })],
    'sin hectareas ni plantas': [fila({ ha: null, Plantas: null })],
    'bloque con 0 kg y curva': [fila({ t: 0 })],
    'bloque con 0 kg sin curva': [fila({ t: 0, Variedad: 'Legacy' })],
    'qali': [fila({ Fundo: 'QALI', 'Mód': 'Q1' })],
    'filas invalidas': [fila({ Fundo: '' }), fila({ Variedad: '' }), fila({ 'Campaña': '' }), fila({})],
    'campanas y condiciones distintas': [fila({}), fila({ 'Campaña': '28/29' }), fila({ 'Condición': 'Orgánico' }), fila({ 'Mód': 'M2' })],
    'licenciatario detallado': [fila({ 'Licenciatario STD': undefined, Licenciatario: 'Hortifrut' })]
  };
  for (const [nombre, filas] of Object.entries(casos)) fotos['sintetico ' + nombre] = hash(buildFromProgramacion(filas, tiempos, tablaCurvas, null));

  const conEjec = {
    'ejecucion usada': { filas: [fila({})], ej: ejec('27/28', 'M1', 'Biloxi') },
    'ejecucion de otro bloque (sin bloque)': { filas: [fila({})], ej: ejec('27/28', 'M9', 'Biloxi') },
    'ejecucion en la campana pero no en este bloque': { filas: [fila({}), fila({ 'Mód': 'M2' })], ej: ejec('27/28', 'M1', 'Biloxi') },
    'ejecucion solo de Qali, bloque ACP': { filas: [fila({})], ej: ejec('27/28', 'Q1', 'Biloxi') },
    'ejecucion con transicion propia': { filas: [fila({ 'Transición': 7 })], ej: ejec('27/28', 'M1', 'Biloxi') },
    'ejecucion con bloque de 0 kg': { filas: [fila({ t: 0 })], ej: ejec('27/28', 'M1', 'Biloxi') }
  };
  for (const [nombre, c] of Object.entries(conEjec)) fotos['sintetico ' + nombre] = hash(buildFromProgramacion(c.filas, tiempos, tablaCurvas, c.ej));
  return fotos;
}

async function probarBuildProgramacion() {
  const fotos = await fotosBuildProgramacion();
  const guardadas = await (await fetch('/docs/herramientas/fotos_build_programacion.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `buildFromProgramacion: ${Object.keys(fotos).length} huellas idénticas a las guardadas`;
}
