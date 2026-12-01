// Copia instrumentada del dashboard en <proyecto>/_cov (temporal): cada función de primer nivel con firma de una línea cuenta sus llamadas.
const fs = require('fs'), path = require('path');
const ROOT = process.argv[2], OUT = path.join(ROOT, '_cov');
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT);
const all = [], skipped = [];
for (const f of fs.readdirSync(ROOT)) {
  const p = path.join(ROOT, f);
  if (!fs.statSync(p).isFile()) continue;
  if (/\.(png|css|min\.js)$/.test(f)) { fs.copyFileSync(p, path.join(OUT, f)); continue; }
  if (f === 'index.html') continue;
  if (!/\.js$/.test(f)) continue;
  const raw = fs.readFileSync(p, 'utf8');
  const nl = raw.includes('\r\n') ? '\r\n' : '\n';
  const code = raw.split(/\r?\n/).map(ln => {
    let mm = /^(async\s+)?function\s*\*?\s*([\w$]+)\s*\([^)]*\)\s*\{\s*$/.exec(ln);
    if (mm) { all.push(f + ':' + mm[2]); return ln.replace(/\{\s*$/, `{ __c('${f}:${mm[2]}');`); }
    mm = /^const\s+([\w$]+)\s*=\s*(async\s+)?(\([^)]*\)|[\w$]+)\s*=>\s*\{\s*$/.exec(ln);
    if (mm) { all.push(f + ':' + mm[1]); return ln.replace(/\{\s*$/, `{ __c('${f}:${mm[1]}');`); }
    if (/^(async\s+)?function\s*\*?\s*[\w$]+\s*\(/.test(ln)) skipped.push(f + ':' + ln.slice(0, 60));
    return ln;
  }).join(nl);
  fs.writeFileSync(path.join(OUT, f), code);
}
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
html = html.replace('<head>', '<head><script>window.__cov={};window.__covAll=' + JSON.stringify(all) + ';window.__skipped=' + JSON.stringify(skipped) + ';window.__c=k=>{__cov[k]=(__cov[k]||0)+1};window.__errs=[];window.addEventListener("error",e=>__errs.push(e.message+" @"+(e.filename||"").split("/").pop()+":"+e.lineno));window.addEventListener("unhandledrejection",e=>__errs.push("rej:"+(e.reason&&e.reason.message)));</script>');
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log('instrumentadas', all.length, 'sin instrumentar', skipped.length);
