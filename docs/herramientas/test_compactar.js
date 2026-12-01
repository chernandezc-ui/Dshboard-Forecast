// Prueba de Compactar.fila (compactar.js) sin navegador: node docs/herramientas/test_compactar.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let guardado = {};
global.window = { innerHeight: 1080, scrollY: 0 };
global.localStorage = { getItem: () => JSON.stringify(guardado), setItem: () => {} };
global.document = { querySelector: () => null };
global.getComputedStyle = () => ({ overflowY: 'auto' });
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'compactar.js'), 'utf8');
const Compactar = new Function(src + '; return Compactar;')();

// contenedor con scroll (alto 600, arriba en y = 300) y un elemento 270 px más abajo
const caja = { top: 300, clientHeight: 600, scrollTop: 0, matches: () => true, getBoundingClientRect() { return { top: this.top }; } };
const el = { parentElement: caja, getBoundingClientRect: () => ({ top: 570 }) };
const base = { id: 'x', el, cont: '#c', fijo: 66, min: 13, max: 24 };

assert.strictEqual(Compactar.fila({ ...base, n: 20 }), null, 'apagado: no hace nada');
guardado = { x: true };
assert.strictEqual(Compactar.fila({ ...base, n: 20 }), 13, 'cabe sin desplazar: (600-270-66)/20 = 13');
assert.strictEqual(Compactar.fila({ ...base, n: 12 }), 22, 'pocas filas: más altas que el mínimo');
assert.strictEqual(Compactar.fila({ ...base, n: 5 }), 24, 'nunca más del alto normal');
assert.strictEqual(Compactar.fila({ ...base, n: 40 }), 13, 'si así no llega al mínimo, usa todo el contenedor: (600-66)/40 = 13');
assert.strictEqual(Compactar.fila({ ...base, n: 200 }), 13, 'muchísimas filas: el mínimo legible');
assert.strictEqual(Compactar.fila({ ...base, n: 0 }), null, 'sin filas: nada');
console.log('Compactar.fila: ok');
