// Comparación del dashboard con el archivo final F-PYA.001 (se pega en la consola / javascript_tool con el presupuesto ya cargado).
// Requisitos: 1) python extraer_final.py  (deja _cmp/final.json en la carpeta del proyecto)   2) servir la carpeta del proyecto (servidor.py).
// Uso:  window.__fin = await (await fetch('/_cmp/final.json')).json();  y luego compararKg('27/28') / compararCurva() / compararParametros().
// Es solo lectura sobre DATA.rows: no modifica ningún archivo.
const nz = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const cond = s => (nz(s).startsWith('conv') ? 'conv' : (nz(s).startsWith('org') ? 'org' : nz(s)));
const modn = m => { const s = String(m).trim(); return /^\d+\.\d+$/.test(s) ? String(parseFloat(s)) : s.toUpperCase(); };
const fundo = c => (nz(c) === 'qali' ? 'QALI' : 'ACP');
// Los «Test Block / viveros varios» se juntan en un grupo (el final los reparte por variedad; el dashboard los agrupa como «Test Block»).
const gD = r => (nz(r.variety) === 'test block' ? fundo(r.company) + '|VARIOS' : [fundo(r.company), modn(r.module), nz(r.variety)].join('|'));
const gF = (fu, m, v, c) => (/viveros varios/i.test(c || '') ? fu + '|VARIOS' : [fu, modn(m), nz(v)].join('|'));

// kg por grupo (fundo + módulo + variedad) del dashboard contra «Distribución Semanal» (27/28, V4) del final.
function compararKg(campaign = '27/28') {
  const f = window.__fin, D = {}, F = {};
  DATA.rows.filter(r => r.campaign === campaign).forEach(r => { const x = D[gD(r)] = D[gD(r)] || { kg: 0, label: `${fundo(r.company)} M${r.module} ${r.variety}` }; x.kg += +r.kg || 0; });
  f.dist.forEach(r => { const k = gF(r.fundo, r.module, r.variety, r.cond); const x = F[k] = F[k] || { kg: 0, label: `${r.fundo} M${r.module} ${r.variety}` }; x.kg += r.kg; });
  return [...new Set([...Object.keys(D), ...Object.keys(F)])].map(k => ({ grupo: (D[k] || F[k]).label, dashboard: D[k] ? Math.round(D[k].kg) : null, final: F[k] ? Math.round(F[k].kg) : null }));
}

// Curva semanal (52 semanas) por grupo: diferencia total en kg entre semanas (L1) y mejor desplazamiento en semanas.
function compararCurva() {
  const f = window.__fin, D = {}, F = {};
  DATA.rows.filter(r => r.campaign === '27/28').forEach(r => { const x = D[gD(r)] = D[gD(r)] || { w: Array(52).fill(0), kg: 0, label: `${fundo(r.company)} M${r.module} ${r.variety}` }; x.kg += +r.kg || 0; (r.weekly || []).forEach((v, i) => { x.w[i] += +v || 0; }); });
  f.dist.forEach(r => { const k = gF(r.fundo, r.module, r.variety, r.cond); const x = F[k] = F[k] || { w: Array(52).fill(0) }; Object.entries(r.weekly).forEach(([w, v]) => { x.w[(+w) - 1] += v; }); });
  const rot = (a, s) => a.map((_, i) => a[((i - s) % 52 + 52) % 52]);
  return Object.keys(D).filter(k => F[k]).map(k => {
    const l1 = D[k].w.reduce((s, v, i) => s + Math.abs(v - F[k].w[i]), 0); let best = 0, bl = l1;
    for (let s = -12; s <= 12; s++) { const l = rot(D[k].w, s).reduce((t, v, i) => t + Math.abs(v - F[k].w[i]), 0); if (l < bl) { bl = l; best = s; } }
    return { grupo: D[k].label, kg: Math.round(D[k].kg), difPct: +(100 * l1 / Math.max(D[k].kg, 1) / 2).toFixed(2), mejorDesplazamientoSem: best, residuoPct: +(100 * bl / Math.max(D[k].kg, 1) / 2).toFixed(2) };
  });
}

// Poda y semanas de formación por bloque (hoja «Curvas y Matrices» del final) contra los del dashboard.
function compararParametros() {
  const f = window.__fin, D = {};
  DATA.rows.filter(r => r.campaign === '27/28' && nz(r.company) !== 'qali').forEach(r => { D[[modn(r.module), nz(r.variety)].join('|')] = r; });
  return f.cm.map(c => { const r = D[[modn(c.module), nz(c.variety)].join('|')]; return r ? { bloque: `M${c.module} ${c.variety}`, podaDash: r.base_prune, podaFinal: c.poda, formacionDash: r.tiempo_formacion, formacionFinal: c.tf } : null; }).filter(Boolean);
}
