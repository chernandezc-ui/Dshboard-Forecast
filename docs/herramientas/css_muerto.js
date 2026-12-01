// Reglas de styles.css cuyas clases ningún HTML/JS puede generar (ni literal ni por prefijo dinámico). Sin argumento solo lista; con --aplicar las quita (haz copia antes). Uso: node css_muerto.js <carpeta del proyecto> [--aplicar]
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2], APPLY = process.argv[3] === '--aplicar';
const files = fs.readdirSync(ROOT).filter(f => /\.(js|html)$/.test(f) && !/min\.js$/.test(f));
const code = files.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const eol = css.includes('\r\n') ? '\r\n' : '\n';
const vivo = c => {
  if (code.includes(c)) return true;
  for (let i = c.indexOf('-'); i !== -1; i = c.indexOf('-', i + 1)) { // prefijo dinámico: 'k-' + x, `k-${x}`
    const pre = c.slice(0, i + 1);
    if (new RegExp('[\'"`\\s]' + pre.replace(/[-]/g, '\\-') + '(?:[\'"`]|\\$\\{)').test(code)) return true;
  }
  return false;
};
const reglas = [];
const re = /([^{}@]+)\{([^{}]*)\}/g;
let m;
// Lo que va dentro de :not(), :is(), :where() y :has() no hace falta para que la regla se aplique (y sus comas no separan selectores), así que no cuenta.
const sinFunciones = s => s.replace(/:(?:not|is|where|has)\((?:[^()]|\([^()]*\))*\)/g, '');
while ((m = re.exec(css))) {
  const sels = sinFunciones(m[1]).split(',').map(s => s.trim()).filter(Boolean);
  const todasMuertas = sels.every(s => {
    const cl = [...s.matchAll(/\.([A-Za-z_][\w-]*)/g)].map(x => x[1]).filter(c => !c.startsWith('tabulator') && !c.startsWith('ec-'));
    return cl.length > 0 && cl.some(c => !vivo(c));
  });
  if (todasMuertas) reglas.push({ ini: m.index, fin: m.index + m[0].length, txt: m[0].trim().slice(0, 100) });
}
console.log('reglas con alguna clase imposible de generar en cada selector:', reglas.length);
for (const r of reglas) console.log('  ' + r.txt.replace(/\s+/g, ' '));
if (APPLY) {
  let out = css;
  for (const r of reglas.slice().reverse()) {
    let fin = r.fin; while (out[fin] === '\n' || out[fin] === '\r' || out[fin] === ' ') fin++;
    out = out.slice(0, r.ini) + out.slice(fin);
  }
  out = out.replace(/@media[^{}]*\{\s*\}\s*/g, '');
  fs.writeFileSync(path.join(ROOT, 'styles.css'), out);
  console.log('aplicado:', css.length, '->', out.length, 'bytes');
}
