// Auditoría estática (sin dependencias): declaraciones de primer nivel, referencias, duplicados, ids del DOM, clases CSS, restos de depuración.
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2];
const JS = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f) && !/\.min\.js$/.test(f)).sort(); // todos los .js del proyecto (sin las bibliotecas .min.js)
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const src = Object.fromEntries(JS.map(f => [f, read(f)]));
const html = read('index.html'), css = read('styles.css');
const all = JS.map(f => src[f]).join('\n') + '\n' + html;

// ---------- 1) declaraciones de primer nivel
const decls = []; // {name, file, line, kind}
JS.forEach(f => {
  src[f].split('\n').forEach((ln, i) => {
    let m;
    if ((m = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/.exec(ln))) decls.push({ name: m[1], file: f, line: i + 1, kind: 'function' });
    else if ((m = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/.exec(ln))) decls.push({ name: m[1], file: f, line: i + 1, kind: 'var' });
    else if ((m = /^(?:const|let|var)\s+\{([^}]+)\}\s*=/.exec(ln))) m[1].split(',').forEach(n => decls.push({ name: n.trim().split(':').pop().trim(), file: f, line: i + 1, kind: 'destructure' }));
    else if ((m = /^class\s+([A-Za-z_$][\w$]*)/.exec(ln))) decls.push({ name: m[1], file: f, line: i + 1, kind: 'class' });
  });
});
const count = (name) => { const re = new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])', 'g'); return (all.match(re) || []).length; };
const countAny = (name) => { const re = new RegExp('(?<![\\w$])' + name.replace(/\$/g, '\\$') + '(?![\\w$])', 'g'); return (all.match(re) || []).length; };
const dead = [], once = [];
decls.forEach(d => {
  const n = countAny(d.name);
  d.refs = n - 1;
  if (n <= 1) dead.push(d);
});
console.log('=== 1) DECLARADAS Y NUNCA USADAS (solo aparece su definición) ===');
dead.forEach(d => console.log(`${d.file}:${d.line}  ${d.kind} ${d.name}`));
console.log('total', dead.length, 'de', decls.length, 'declaraciones');

// ---------- 2) nombres duplicados entre archivos
const by = {};
decls.forEach(d => (by[d.name] ||= []).push(d));
console.log('\n=== 2) NOMBRES DECLARADOS MÁS DE UNA VEZ (colisión en el espacio global) ===');
Object.entries(by).filter(([, v]) => v.length > 1).forEach(([k, v]) => console.log(k, '->', v.map(d => `${d.file}:${d.line}`).join(', ')));

// ---------- 3) ids del DOM
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
const jsIdRefs = new Map();
const addRef = (id, f) => { if (!jsIdRefs.has(id)) jsIdRefs.set(id, new Set()); jsIdRefs.get(id).add(f); };
JS.forEach(f => {
  for (const m of src[f].matchAll(/\$\(\s*['"`]([^'"`$]+)['"`]\s*\)/g)) addRef(m[1], f);
  for (const m of src[f].matchAll(/getElementById\(\s*['"`]([^'"`$]+)['"`]\s*\)/g)) addRef(m[1], f);
  for (const m of src[f].matchAll(/querySelector(?:All)?\(\s*['"`]#([\w-]+)/g)) addRef(m[1], f);
});
// ids creados dinámicamente en plantillas JS (id="...")
const dynIds = new Set();
JS.forEach(f => { for (const m of src[f].matchAll(/\bid=["']?([\w-]+)/g)) dynIds.add(m[1]); for (const m of src[f].matchAll(/\.id\s*=\s*['"]([\w-]+)['"]/g)) dynIds.add(m[1]); });
console.log('\n=== 3a) IDs que el JS busca y NO existen en index.html ni se crean en JS ===');
[...jsIdRefs.keys()].filter(id => !htmlIds.has(id) && !dynIds.has(id)).forEach(id => console.log(id, '<-', [...jsIdRefs.get(id)].join(', ')));
const cssIds = new Set([...css.matchAll(/#([A-Za-z][\w-]*)/g)].map(m => m[1]));
console.log('\n=== 3b) IDs de index.html que ni el JS ni el CSS usan ===');
[...htmlIds].filter(id => !jsIdRefs.has(id) && !cssIds.has(id) && countAny(id) <= 1).forEach(id => console.log(id));

// ---------- 4) clases CSS sin uso
const cssClasses = new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map(m => m[1]).filter(c => !/^\d/.test(c)));
const cssNoAbs = css.replace(/\/\*[\s\S]*?\*\//g, '');
const unusedCss = [];
const universe = html + '\n' + JS.map(f => src[f]).join('\n');
[...cssClasses].forEach(c => {
  const re = new RegExp('(?<![\\w-])' + c.replace(/[-]/g, '\\-') + '(?![\\w-])');
  // se busca como palabra en HTML/JS (clases dinámicas con prefijos se detectan aparte)
  if (!re.test(universe)) unusedCss.push(c);
});
console.log('\n=== 4) CLASES CSS que no aparecen en index.html ni en ningún JS ===');
console.log(unusedCss.join(' '));
console.log('total', unusedCss.length, 'de', cssClasses.size);

// ---------- 5) restos de depuración y pendientes
console.log('\n=== 5) console.log / debugger / TODO / FIXME / XXX / HACK ===');
JS.forEach(f => src[f].split('\n').forEach((ln, i) => { if (/\bconsole\.log\(|\bdebugger\b|\bTODO\b|\bFIXME\b|\bXXX\b|\bHACK\b/.test(ln)) console.log(`${f}:${i + 1}  ${ln.trim().slice(0, 140)}`); }));

// ---------- 6) código comentado
console.log('\n=== 6) POSIBLE CÓDIGO COMENTADO (líneas // con ; { } () típicas) ===');
JS.forEach(f => src[f].split('\n').forEach((ln, i) => { const t = ln.trim(); if (/^\/\/\s*(const|let|var|if|for|return|function|[\w.$]+\(.*\);|[\w.$]+\s*=\s*.+;)/.test(t) && /[;{}]\s*$/.test(t)) console.log(`${f}:${i + 1}  ${t.slice(0, 140)}`); }));

// ---------- 7) funciones idénticas (por cuerpo normalizado)
function funcs(f) {
  const lines = src[f].split('\n'); const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:async\s+)?function\s+([\w$]+)\s*\(/.exec(lines[i]); if (!m) continue;
    let j = i, depth = 0, started = false;
    for (; j < lines.length; j++) { for (const ch of lines[j]) { if (ch === '{') { depth++; started = true; } else if (ch === '}') depth--; } if (started && depth <= 0) break; }
    out.push({ name: m[1], file: f, line: i + 1, len: j - i + 1, body: lines.slice(i, j + 1).join('\n').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ').replace(m[1], 'FN') });
  }
  return out;
}
const allF = JS.flatMap(funcs);
const hash = {};
allF.filter(x => x.len >= 4).forEach(x => (hash[x.body] ||= []).push(x));
console.log('\n=== 7) FUNCIONES CON CUERPO IDÉNTICO (≥4 líneas) ===');
Object.values(hash).filter(v => v.length > 1).forEach(v => console.log(v.map(x => `${x.name} (${x.file}:${x.line}, ${x.len} l)`).join('  ==  ')));

// ---------- 8) funciones muy largas
console.log('\n=== 8) FUNCIONES MÁS LARGAS (≥120 líneas) ===');
allF.filter(x => x.len >= 120).sort((a, b) => b.len - a.len).forEach(x => console.log(`${x.file}:${x.line}  ${x.name}  ${x.len} líneas`));

fs.writeFileSync(path.join(__dirname, 'audit_decls.json'), JSON.stringify(decls.map(d => ({ ...d })), null, 0));
