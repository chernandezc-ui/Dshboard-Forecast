// Quita, en styles.css, las declaraciones que otra regla POSTERIOR con el mismo selector (y el mismo @media) ya pisa.
// Equivalente por cascada: igual especificidad y la posterior gana (se respeta !important). Verifica por demostración estática.
const fs = require('fs'), path = require('path');
const file = process.argv[2], apply = process.argv[3] === '--apply';
let src = fs.readFileSync(file, 'utf8');
const crlf = src.includes('\r\n'); if (crlf) src = src.replace(/\r\n/g, '\n');

// ---- tokenizador de reglas con posiciones
function skipComment(s, i) { return s[i] === '/' && s[i + 1] === '*' ? s.indexOf('*/', i + 2) + 2 : i; }
function parseBlock(s, from, to, media, out) {
  let i = from;
  while (i < to) {
    // espacios y comentarios
    while (i < to && /\s/.test(s[i])) i++;
    const c2 = skipComment(s, i); if (c2 !== i) { i = c2; continue; }
    if (i >= to) break;
    const selStart = i;
    // selector hasta '{' (puede haber comillas/paréntesis)
    let j = i, par = 0, q = null;
    while (j < to) { const ch = s[j]; if (q) { if (ch === '\\') j++; else if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '(') par++; else if (ch === ')') par--; else if (ch === '{' && par === 0) break; else if (ch === '/' && s[j + 1] === '*') { j = s.indexOf('*/', j + 2) + 1; } j++; }
    const open = j;
    // cierre balanceado
    let depth = 1, k = open + 1; q = null;
    while (k < to && depth > 0) { const ch = s[k]; if (q) { if (ch === '\\') k++; else if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '/' && s[k + 1] === '*') { k = s.indexOf('*/', k + 2) + 1; } else if (ch === '{') depth++; else if (ch === '}') depth--; k++; }
    const close = k - 1;
    const selector = s.slice(selStart, open).replace(/\/\*[\s\S]*?\*\//g, '').trim().replace(/\s+/g, ' ');
    if (/^@(media|supports)/.test(selector)) parseBlock(s, open + 1, close, selector, out);
    else if (!selector.startsWith('@')) out.push({ selector, media, selStart, open, close });
    i = close + 1;
  }
}
function declarations(s, rule) {
  const body = s.slice(rule.open + 1, rule.close); const base = rule.open + 1; const decls = [];
  let i = 0, start = 0, par = 0, q = null;
  const push = (a, b) => { const text = body.slice(a, b); if (!text.trim()) return; const clean = text.replace(/\/\*[\s\S]*?\*\//g, ''); const m = /^\s*([-\w]+)\s*:\s*([\s\S]*?)\s*$/.exec(clean); if (!m) return; const imp = /!\s*important\s*$/i.test(m[2]); decls.push({ prop: m[1].toLowerCase(), value: m[2].replace(/\s*!\s*important\s*$/i, '').trim().replace(/\s+/g, ' '), imp, start: base + a, end: base + b }); };
  for (; i < body.length; i++) { const ch = body[i]; if (q) { if (ch === '\\') i++; else if (ch === q) q = null; continue; } if (ch === '"' || ch === "'") q = ch; else if (ch === '(') par++; else if (ch === ')') par--; else if (ch === '/' && body[i + 1] === '*') { i = body.indexOf('*/', i + 2) + 1; } else if (ch === ';' && par === 0) { push(start, i); start = i + 1; } }
  push(start, body.length);
  return decls;
}
function analyze(s) {
  const rules = []; parseBlock(s, 0, s.length, '', rules);
  rules.forEach(r => r.decls = declarations(s, r));
  return rules;
}
// mapa efectivo por (contexto, selector): propiedad -> valor!important (la última gana, importante gana a no importante)
function effective(rules) {
  const m = new Map();
  rules.forEach(r => { const key = r.media + ' ⟂ ' + r.selector; if (!m.has(key)) m.set(key, new Map()); const e = m.get(key);
    r.decls.forEach(d => { const cur = e.get(d.prop); if (!cur || d.imp || !cur.imp) e.set(d.prop, { v: d.value, imp: d.imp }); }); });
  return m;
}
const rules = analyze(src);
const groups = new Map();
rules.forEach(r => { const key = r.media + ' ⟂ ' + r.selector; (groups.get(key) || groups.set(key, []).get(key)).push(r); });

// ---- qué se puede quitar
const removals = []; // {start,end}
let removedDecls = 0; const removedRules = [];
groups.forEach(list => {
  const later = new Map(); // prop -> {imp}
  for (let idx = list.length - 1; idx >= 0; idx--) {
    const r = list[idx];
    for (let d = r.decls.length - 1; d >= 0; d--) {
      const dc = r.decls[d]; const L = later.get(dc.prop);
      if (L && (L.imp || !dc.imp)) { removals.push({ start: dc.start, end: dc.end, rule: r, dc }); removedDecls++; r.removed = (r.removed || 0) + 1; }
      else later.set(dc.prop, { imp: dc.imp });
    }
  }
});

// ---- aplicar de atrás hacia adelante (la coma final ';' se lleva el borrado)
let out = src;
removals.sort((a, b) => b.start - a.start).forEach(rm => {
  let s = rm.start, e = rm.end;
  // incluye el ';' que sigue al final de la declaración
  while (out[e] === ' ') e++;
  if (out[e] === ';') e++;
  else { // era la última (sin ';'): quita el ';' anterior para no dejar dos
    let p = s - 1; while (p >= 0 && /\s/.test(out[p])) p--; if (out[p] === ';') s = p; }
  out = out.slice(0, s) + out.slice(e);
});
// reglas que quedaron vacías
let cleaned = analyze(out); let emptyCount = 0;
cleaned.sort((a, b) => b.open - a.open).forEach(r => { if (!out.slice(r.open + 1, r.close).replace(/\/\*[\s\S]*?\*\//g, '').trim()) { let s = r.selStart, e = r.close + 1; while (out[e] === '\n') e++; out = out.slice(0, s) + out.slice(e); emptyCount++; } });
out = out.replace(/;\s*;/g, ';').replace(/\{\s*;/g, '{');

// ---- demostración: mismo mapa efectivo antes y después
const A = effective(analyze(src)), B = effective(analyze(out));
let mismatches = 0; const detail = [];
A.forEach((ea, key) => { const eb = B.get(key); if (!eb) { mismatches++; detail.push('falta regla ' + key); return; } ea.forEach((va, p) => { const vb = eb.get(p); if (!vb || vb.v !== va.v || vb.imp !== va.imp) { mismatches++; detail.push(key + ' :: ' + p); } }); eb.forEach((vb, p) => { if (!ea.has(p)) { mismatches++; detail.push('sobra ' + key + ' :: ' + p); } }); });
B.forEach((_, key) => { if (!A.has(key)) { mismatches++; detail.push('regla nueva ' + key); } });
console.log(JSON.stringify({ reglas: rules.length, gruposRepetidos: [...groups.values()].filter(l => l.length > 1).length, declaracionesQuitadas: removedDecls, reglasVaciasQuitadas: emptyCount, bytesAntes: src.length, bytesDespues: out.length, diferenciasDeEfectoEnCascada: mismatches, detalle: detail.slice(0, 10) }, null, 1));
if (apply && mismatches === 0) { fs.writeFileSync(file, crlf ? out.replace(/\n/g, '\r\n') : out); console.log('APLICADO'); }
else if (apply) console.log('NO se aplicó: hay diferencias');
