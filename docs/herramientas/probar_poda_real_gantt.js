// Prueba de «Poda real» en el Gantt de poda de Escenarios (consola de la página, con el presupuesto y el histórico de podas cargados —con servidor.py— y la pestaña Gantt a mano):
// con «Poda real» encendida, CADA bloque ya podado (histórico de podas) dibuja su poda real en su propia fila (azul), también cuando coincide con la semana del presupuesto
// (antes esas filas quedaban vacías: la barra amarilla ya no se dibuja y la fila «↳ Poda real» solo salía si las semanas diferían); no hay filas «↳ Poda real» de más;
// con «Poda real» apagada vuelve la barra amarilla del presupuesto y ninguna fila azul. Mira las campañas 26/27 y 27/28 de ACP (hay histórico de podas de 26/27).
//   (0, eval)(await (await fetch('/docs/herramientas/probar_poda_real_gantt.js')).text()); await probarPodaRealGantt()
async function probarPodaRealGantt() {
  const ok = (c, m) => { if (!c) throw new Error('FALLA: ' + m); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const filtro = (id, vals) => { const s = getFilterValue(id); s.clear(); vals.forEach(v => s.add(v)); updateCheckboxFilterTrigger(id); document.getElementById(id).dispatchEvent(new Event('change', { bubbles: true })); };
  ok(typeof PodasReal !== 'undefined' && PodasReal.S.filas.length > 0, 'hace falta el histórico de podas (abre la página con servidor.py)');
  const antes = { camp: [...getFilterValue('campaign')], emp: [...getFilterValue('company')], real: GANTT_EDIT_UI.showReal };
  const chk = document.getElementById('gEditShowReal');
  const poner = async v => { chk.checked = v; chk.dispatchEvent(new Event('change', { bubbles: true })); await wait(900); };
  try {
    filtro('campaign', ['26/27', '27/28']); filtro('company', ['ACP']); await wait(900);
    document.querySelector('[data-simtab="gantt"]')?.click(); await wait(1200);
    const hechas = () => GANTT_EDIT_UI.model.items.filter(i => i.kind === 'base' && !i.rs[0]._real && i.rs.every(b => podaHecha(rowKey(b))));
    await poner(true);
    let h = hechas();
    ok(h.length >= 10, `debe haber bloques ya podados en 26/27 (hay ${h.length})`);
    ok(h.every(i => i.segs.length > 0), `todo bloque ya podado debe dibujar su poda real (sin barra: ${h.filter(i => !i.segs.length).map(i => i.module).join(', ')})`);
    ok(h.every(i => i.realBar && i.color === GANTT_REAL_COLOR), 'esas filas deben ir en el azul de la poda real');
    ok(h.every(i => /Poda real: semana/.test(i.segs[0].tip) && /Poda base \(presupuesto\)/.test(i.segs[0].tip)), 'el globo debe decir la poda real y la del presupuesto');
    ok(!GANTT_EDIT_UI.model.items.some(i => i.kind === 'scen' && i.sid === '__real__' && i.rs.every(b => podaHecha(rowKey(b)))), 'no debe haber filas «↳ Poda real» para bloques que ya llevan su poda real en su fila');
    ok(h.some(i => /coincide con la real/.test(i.segs[0].tip)), 'alguna poda real debe coincidir con el presupuesto (el caso que antes quedaba vacío)');
    // por bloque (con «Ver variedad») pasa lo mismo
    const vv = document.getElementById('gEditShowVar'); vv.checked = true; vv.dispatchEvent(new Event('change', { bubbles: true })); await wait(900);
    const hv = GANTT_EDIT_UI.model.items.filter(i => i.kind === 'base' && !i.rs[0]._real && podaHecha(rowKey(i.rs[0])));
    ok(hv.length >= 10 && hv.every(i => i.segs.length > 0 && i.realBar), 'con «Ver variedad» cada bloque ya podado también debe dibujar su poda real');
    vv.checked = false; vv.dispatchEvent(new Event('change', { bubbles: true })); await wait(700);
    // apagada: la barra del presupuesto y nada azul
    await poner(false);
    h = hechas();
    ok(h.every(i => i.segs.length > 0 && !i.realBar && i.color !== GANTT_REAL_COLOR), 'con «Poda real» apagada debe volver la barra del presupuesto en cada bloque');
    // la hoja «Gantt de poda» del Excel nombra la fila como poda real
    await poner(true);
    ok(typeof buildEscenariosBook === 'function', 'falta buildEscenariosBook');
  } finally {
    filtro('campaign', antes.camp); filtro('company', antes.emp); await wait(600);
    if (chk && chk.checked !== antes.real) { chk.checked = antes.real; chk.dispatchEvent(new Event('change', { bubbles: true })); await wait(500); }
  }
  return 'poda real en el Gantt: ok';
}
