// Prueba del bloqueo de las podas ya hechas (histórico de podas): con el presupuesto y el histórico cargados y un filtro de campaña, un bloque ya podado no se puede
// mover ni en el Gantt ni en el Editor, y uno no podado sí. Uso (consola de la página, con el servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_bloqueo_poda_hecha.js')).text()); await probarBloqueoPodaHecha()
async function probarBloqueoPodaHecha() {
  const ok = (cond, msg) => { if (!cond) throw new Error('FALLA: ' + msg); };
  const antes = state.overrides; state.overrides = {};
  try {
    const fr = filteredRows();
    const hecha = fr.find(r => podaHecha(rowKey(r))), libre = fr.find(r => !podaHecha(rowKey(r)) && r.base_prune != null);
    ok(hecha && libre, 'hace falta un bloque podado y uno libre en el filtro actual (elige una campaña con histórico de podas)');
    const kh = rowKey(hecha), kl = rowKey(libre);
    // Gantt
    GANTT_EDIT_UI.showVariety = true;
    const it = ganttEditModel().model.items.find(i => i.kind === 'base' && i.key === kh);
    ok(it && !it.editable && /Ya podado/.test(it.locked), 'el Gantt debe bloquear el bloque podado');
    ok(!setPruneOverride(kh, (hecha.base_prune % 52) + 3) && !state.overrides[kh], 'setPruneOverride no debe mover un bloque podado');
    ok(setPruneOverride(kl, (libre.base_prune % 52) + 3) && state.overrides[kl], 'setPruneOverride sí mueve uno libre');
    setPruneOverride(kl, null);
    // Editor
    const ix = _gridKeyIndex.get(kh), data = gridRowData(ix.gid), cell = { getData: () => data };
    ok(!gridCellEditable(cell, ix.i, 'p') && gridCellEditable(cell, ix.i, 'y'), 'la poda del bloque podado no se edita, su kg/planta sí');
    editGridApplyRow({ _key: kh, _basePrune: data._c[ix.i].basePrune, prune: (data._c[ix.i].basePrune % 52) + 5, yieldVal: null, company: '', module: '', variety: '', campaign: '' });
    ok(!state.overrides[kh], 'escribir desde el Editor no debe mover un bloque podado');
    // Podas de varias semanas (lotes con semanas distintas): rango de la primera a la última, en orden cronológico, y el mismo dato en el candado y en el ajuste
    const aj = PodasReal.ajustes(), conRango = Object.keys(aj).filter(k => aj[k].targetPruneEnd != null);
    conRango.forEach(k => {
      const h = PodasReal.hecha(k);
      ok(h.week === aj[k].targetPrune && h.weekEnd === aj[k].targetPruneEnd && h.year * 100 + h.week < h.yearEnd * 100 + h.weekEnd, `rango de poda real incoherente en ${k}`);
    });
    return `bloqueo de podas hechas: ok (${conRango.length} bloque${conRango.length === 1 ? '' : 's'} con poda de varias semanas)`;
  } finally { state.overrides = antes; gridRefreshAll(); }
}
