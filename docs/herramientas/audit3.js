const fs = require('fs'), path = require('path');
const ROOT = process.argv[2];
const JS = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f) && !/\.min\.js$/.test(f)).sort(); // todos los .js del proyecto (sin las bibliotecas .min.js)
function strip(s) { // quita comentarios (respeta cadenas/plantillas)
  let out = '', i = 0, n = s.length, mode = null;
  while (i < n) {
    const c = s[i], d = s[i + 1];
    if (!mode) {
      if (c === '/' && d === '/') { while (i < n && s[i] !== '\n') i++; continue; }
      if (c === '/' && d === '*') { i += 2; while (i < n && !(s[i] === '*' && s[i + 1] === '/')) i++; i += 2; continue; }
      if (c === "'" || c === '"' || c === '`') { mode = c; out += c; i++; continue; }
      out += c; i++; continue;
    }
    if (c === '\\') { out += c + (d ?? ''); i += 2; continue; }
    if (c === mode) mode = null;
    out += c; i++;
  }
  return out;
}
const SRC = {};
JS.forEach(f => SRC[f] = strip(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')));

console.log('=== VARIABLES LOCALES DECLARADAS Y NUNCA LEÍDAS (dentro de cada función de primer nivel) ===');
let tot = 0;
JS.forEach(f => {
  const lines = SRC[f].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/.exec(lines[i]) || /^const\s+([\w$]+)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[\w$]+)\s*=>\s*\{/.exec(lines[i]);
    if (!m) continue;
    let j = i, depth = 0, started = false;
    for (; j < lines.length; j++) { for (const ch of lines[j]) { if (ch === '{') { depth++; started = true; } else if (ch === '}') depth--; } if (started && depth <= 0) break; }
    const body = lines.slice(i, j + 1).join('\n');
    const seen = new Set();
    for (const d of body.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?:=|;|\n)/g)) {
      const name = d[1]; if (seen.has(name)) continue; seen.add(name);
      const re = new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])', 'g');
      const cnt = (body.match(re) || []).length;
      if (cnt <= 1) { tot++; console.log(`${f}:${i + 1} ${m[1]}() -> ${name}`); }
    }
    // desestructuración
    for (const d of body.matchAll(/\b(?:const|let|var)\s+\{([^}]+)\}\s*=/g)) d[1].split(',').map(x => x.trim().split(':').pop().trim().split('=')[0].trim()).filter(Boolean).forEach(name => {
      const re = new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])', 'g');
      if ((body.match(re) || []).length <= 1) { tot++; console.log(`${f}:${i + 1} ${m[1]}() -> {${name}}`); }
    });
    for (const d of body.matchAll(/\b(?:const|let|var)\s+\[([^\]]+)\]\s*=/g)) d[1].split(',').map(x => x.trim()).filter(Boolean).forEach(name => {
      if (!/^[A-Za-z_$][\w$]*$/.test(name)) return;
      const re = new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])', 'g');
      if ((body.match(re) || []).length <= 1) { tot++; console.log(`${f}:${i + 1} ${m[1]}() -> [${name}]`); }
    });
  }
});
console.log('total', tot);

console.log('\n=== RAMAS IMPOSIBLES O CONSTANTES (if (false), || true, && false, if (0)) ===');
JS.forEach(f => SRC[f].split('\n').forEach((ln, i) => { if (/\bif\s*\(\s*(false|true|0|1)\s*\)|\|\|\s*true\b|&&\s*false\b|\?\s*true\s*:\s*false\b|\bwhile\s*\(\s*true\s*\)/.test(ln)) console.log(`${f}:${i + 1}  ${ln.trim().slice(0, 130)}`); }));

console.log('\n=== CATCH VACÍOS Y PROMESAS SIN MANEJO ===');
let empty = 0;
JS.forEach(f => SRC[f].split('\n').forEach((ln, i) => { if (/catch\s*\(\w*\)\s*\{\s*\}/.test(ln) || /\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\)/.test(ln)) { empty++; } }));
console.log('catch vacíos (con comentario aparte en el original se contarían igual):', empty);

console.log('\n=== PARÁMETROS DE FUNCIÓN NUNCA USADOS (funciones de primer nivel) ===');
let up = 0;
JS.forEach(f => {
  const lines = SRC[f].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(([^)]*)\)\s*\{?/.exec(lines[i]); if (!m || !m[2].trim()) continue;
    let j = i, depth = 0, started = false;
    for (; j < lines.length; j++) { for (const ch of lines[j]) { if (ch === '{') { depth++; started = true; } else if (ch === '}') depth--; } if (started && depth <= 0) break; }
    const body = lines.slice(i, j + 1).join('\n').replace(lines[i].slice(0, lines[i].indexOf(')') + 1), '');
    m[2].split(',').map(p => p.trim().replace(/=.*$/, '').replace(/^\.\.\./, '').trim()).filter(p => /^[A-Za-z_$][\w$]*$/.test(p)).forEach((p, idx, arr) => {
      const re = new RegExp('(?<![\\w$.])' + p.replace(/\$/g, '\\$') + '(?![\\w$])');
      if (!re.test(body) && idx === arr.length - 1) { up++; console.log(`${f}:${i + 1} ${m[1]}(…${p})`); }
    });
  }
});
console.log('total (solo último parámetro, que es seguro quitar):', up);
