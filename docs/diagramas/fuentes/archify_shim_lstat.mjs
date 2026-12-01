// En Node 22 sobre Windows, lstatSync(..., { bigint: true }) devuelve dev = 0n (y statSync también) mientras fstatSync da el número real del volumen:
// la comprobación de identidad de archify ve siempre «distinto». Se completa dev abriendo el archivo (mismo dato que fstat).
import fs from 'node:fs';
const lstat = fs.lstatSync;
fs.lstatSync = function (p, o) {
  const r = lstat.call(fs, p, o);
  if (r && typeof r.dev === 'bigint' && r.dev === 0n && r.isFile && r.isFile()) {
    let d;
    try { d = fs.openSync(p, fs.constants.O_RDONLY); r.dev = fs.fstatSync(d, { bigint: true }).dev; } catch { /* queda como estaba */ } finally { if (d !== undefined) try { fs.closeSync(d); } catch { /* nada */ } }
  }
  return r;
};
