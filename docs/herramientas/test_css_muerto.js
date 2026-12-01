// Prueba de css_muerto.js con un proyecto de juguete: solo debe listar las reglas que de verdad no se pueden aplicar.
// Uso: node docs/herramientas/test_css_muerto.js
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'css_muerto_'));
fs.writeFileSync(path.join(dir, 'index.html'), '<div class="activo vivo k-ok"></div><script>x.className = "k-" + y;</script>');
fs.writeFileSync(path.join(dir, 'styles.css'), [
  '.activo:not(.viejo){a:b}',
  '.activo:not(.viejo,.otro){a:b}',
  '.muerta{c:d}',
  '.vivo .muerta2{e:f}',
  '.vivo:is(.muerta3,.vivo){g:h}',
  '.k-dinamica{i:j}',
  '.muerta4:hover,.vivo{k:l}'
].join('\n'));
const salida = execFileSync('node', [path.join(__dirname, 'css_muerto.js'), dir], { encoding: 'utf8' });
fs.rmSync(dir, { recursive: true, force: true });
const listadas = salida.split('\n').slice(1).map(l => l.trim()).filter(Boolean);
const esperadas = ['.muerta{c:d}', '.vivo .muerta2{e:f}'];
if (JSON.stringify(listadas) !== JSON.stringify(esperadas)) throw new Error('FALLA: se esperaba ' + JSON.stringify(esperadas) + ' y salió ' + JSON.stringify(listadas));
console.log('css_muerto.js: ok');
