// Prueba de la columna «Semana campaña» (gridCycleWeeks, gridYearWeeks, escenario.js) sin navegador: node docs/herramientas/test_semanas_entre_campanas.js
// Carga el código REAL de escenario.js, gantt.js y calendario.js (no una copia).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..', '..');
const leer = f => fs.readFileSync(path.join(raiz, f), 'utf8').replace(/\r\n/g, '\n');
const funcion = (src, nombre) => { const i = src.indexOf(`function ${nombre}(`); return src.slice(i, src.indexOf('\n}\n', i) + 2); };

const escenario = leer('escenario.js');
const codigo = [
  leer('calendario.js'),
  'const GANTT_AXIS_START = 41;',
  funcion(leer('gantt.js'), 'ganttYear'),
  ...['isoMonday', 'isoWeeksBetween', 'gridCycleWeeks', 'gridYearWeeks'].map(f => funcion(escenario, f)),
  'return { gridCycleWeeks, gridYearWeeks, isoWeeksBetween };'
].join('\n');
const { gridCycleWeeks, gridYearWeeks, isoWeeksBetween } = new Function(codigo)();

// años ISO: 2026 y 2032 tienen 53 semanas; 2025, 2027 y 2033 tienen 52
assert.strictEqual(isoWeeksBetween(2025, 1, 2026, 1), 52);
assert.strictEqual(isoWeeksBetween(2026, 1, 2027, 1), 53);
assert.strictEqual(isoWeeksBetween(2032, 1, 2033, 1), 53);
assert.strictEqual(isoWeeksBetween(2027, 1, 2028, 1), 52);

// misma semana de poda un año después
assert.strictEqual(gridCycleWeeks(2, '25/26', 2, '26/27'), 52, 'de enero de 2025 a enero de 2026');
assert.strictEqual(gridCycleWeeks(2, '26/27', 2, '27/28'), 53, '2026 tiene 53 semanas: de la 2 de 2026 a la 2 de 2027 son 53');
assert.strictEqual(gridCycleWeeks(2, '32/33', 2, '33/34'), 53);
assert.strictEqual(gridYearWeeks(2, '26/27'), 53);
assert.strictEqual(gridYearWeeks(2, '25/26'), 52);

// la poda se corre
assert.strictEqual(gridCycleWeeks(2, '25/26', 5, '26/27'), 55, '3 semanas más tarde');
assert.strictEqual(gridCycleWeeks(10, '25/26', 8, '26/27'), 50, '2 semanas antes');
assert.strictEqual(gridCycleWeeks(50, '25/26', 15, '26/27'), 69, 'ACP M10: de la 50 de 2024 (09/12/2024) a la 15 de 2026 (06/04/2026) = 52 + 17');

// semanas 41 a 52: año anterior al de la campaña (regla del Gantt)
assert.strictEqual(gridCycleWeeks(49, '25/26', 49, '26/27'), 52, 'diciembre de 2024 a diciembre de 2025');
assert.strictEqual(gridCycleWeeks(49, '26/27', 2, '27/28'), 58, 'de la 49 de 2025 a la 2 de 2027: 52 + 6, porque 2026 tiene 53 semanas (con 52 fijas daría 57)');
assert.strictEqual(gridCycleWeeks(4, '25/26', 49, '26/27'), 45, 'ACP M3: de la 4 de 2025 a la 49 de 2025');

// sin datos no se inventa
assert.strictEqual(gridCycleWeeks(null, '25/26', 2, '26/27'), null);
assert.strictEqual(gridCycleWeeks(2, '25/26', null, '26/27'), null);
assert.strictEqual(gridCycleWeeks(2, 'x', 2, '26/27'), null);
console.log('Columna «Semana campaña»: ok');
