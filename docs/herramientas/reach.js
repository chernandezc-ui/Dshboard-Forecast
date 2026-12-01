const fs = require('fs'), path = require('path');
const ROOT = process.argv[2];
const JS = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f) && !/\.min\.js$/.test(f)).sort(); // todos los .js del proyecto (sin las bibliotecas .min.js)
function strip(s) { let out = '', i = 0, n = s.length, mode = null;
  while (i < n) { const c = s[i], d = s[i + 1];
    if (!mode) { if (c === '/' && d === '/') { while (i < n && s[i] !== '\n') i++; continue; } if (c === '/' && d === '*') { i += 2; while (i < n && !(s[i] === '*' && s[i + 1] === '/')) i++; i += 2; continue; } if (c === "'" || c === '"' || c === '`') { mode = c; out += c; i++; continue; } out += c; i++; continue; }
    if (c === String.fromCharCode(92)) { out += c + (d ?? ''); i += 2; continue; } if (c === mode) mode = null; out += c; i++; }
  return out; }
const nodes = []; // {name,file,start,end,text}
const residue = [];
JS.forEach(f => {
  const src = strip(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'));
  const lines = src.split('\n'); let i = 0, res = [];
  while (i < lines.length) {
    const m = /^(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/.exec(lines[i]) || /^(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[\w$]+)\s*=>\s*\{/.exec(lines[i]) || /^(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?function\b/.exec(lines[i]);
    if (!m) { res.push(lines[i]); i++; continue; }
    let j = i, depth = 0, started = false;
    for (; j < lines.length; j++) { for (const ch of lines[j]) { if (ch === '{') { depth++; started = true; } else if (ch === '}') depth--; } if (started && depth <= 0) break; }
    nodes.push({ name: m[1], file: f, line: i + 1, len: j - i + 1, text: lines.slice(i, j + 1).join('\n') });
    i = j + 1;
  }
  residue.push(res.join('\n'));
});
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const rootText = residue.join('\n') + '\n' + html;
const refRe = n => new RegExp('(?<![\w$.])' + n.replace(/\$/g, '\$') + '(?![\w$])');
const byName = new Map(nodes.map(n => [n.name, n]));
const reach = new Set(); const queue = [];
nodes.forEach(n => { if (refRe(n.name).test(rootText)) { reach.add(n.name); queue.push(n); } });
while (queue.length) { const cur = queue.pop(); nodes.forEach(o => { if (!reach.has(o.name) && o.name !== cur.name && refRe(o.name).test(cur.text)) { reach.add(o.name); queue.push(o); } }); }
const unreachable = nodes.filter(n => !reach.has(n.name));
console.log('nodos', nodes.length, 'alcanzables', reach.size, 'sin alcanzar', unreachable.length);
unreachable.forEach(n => console.log(`${n.file}:${n.line} ${n.name} (${n.len} líneas)`));
