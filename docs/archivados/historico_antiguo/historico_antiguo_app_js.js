// Cadena del «Histórico de cosecha» antiguo, quitada de app.js el 09/11/2026 (entrada 100 de docs/CAMBIOS_2026-10-07.md).
// Leía el archivo de histórico que ya no se sube (plantilla simple o ficha real de campo, p. ej. BI_Cosecha2.xlsx); desde la base lo arma servidor.py (cosecha_bi.py).
// Para volver a usarla: pegar este texto en app.js (antes de `$("curvePreviewSelect")...`), devolver probar_build_history.js y fotos_build_history.json a docs/herramientas/
// y correr probarBuildHistory() (37 huellas). Usa pick, num, norm, breederLabel, normalizeCampaignLabel, engineerForModule y normalizeWeek.

// Ya no se sube un archivo de histórico (viene de la base, historicoBD.js); esto queda como referencia caracterizada por
// docs/herramientas/probar_build_history.js. Los dos formatos que entiende:
//  A) Plantilla simple ya agregada (Empresa, Campaña, Modulo, Variedad, Semana, Kg, y
//     opcionalmente Ha_Productivas/Plantas_Productivas): una fila = una Empresa+Módulo+Variedad
//     en una semana de campaña ya definida.
//  B) Ficha real de campo (ej. BI_Cosecha2.xlsx): una fila por día y válvula de cosecha, sin
//     columna Empresa (todo el archivo es de una sola empresa) y con su propia numeración de
//     semana (ver más abajo). Se detecta por la presencia de "Kg Total", "SemCal" o "Válvula".
// Ambos alimentan state.history (curvas + donut) y, cuando traen hectáreas/plantas, también
// state.historyProductivity ("Resumen de productividad" — ver renderProductivitySummary).
function buildHistoryFromLedgerRows(data) {
  if (!data.length) return { rows: [], productivity: [], format: "vacio" };
  const isLedger =
    pick(data[0], ["Kg Total"]) != null ||
    pick(data[0], ["SemCal"]) != null ||
    pick(data[0], ["Válvula", "Valvula"]) != null;
  return isLedger
    ? buildHistoryFromFieldLedger(data)
    : buildHistoryFromTemplate(data);
}

// Formato A (plantilla simple): una fila por Empresa+Módulo+Variedad en una semana de campaña ya definida.
function buildHistoryFromTemplate(data) {
  const rows = data
    .map((o) => ({
      company: norm(pick(o, ["Empresa", "Company"])),
      campaign: normalizeCampaignLabel(pick(o, ["Campaña", "Campana"])),
      module: norm(pick(o, ["Modulo", "Módulo"])),
      variety: norm(pick(o, ["Variedad"])),
      // Opcionales (ver nota en la ficha real de campo más abajo): si el archivo no las
      // trae, quedan vacías — el bloque sigue contando, solo no se puede filtrar por eso.
      licenciatario:
        breederLabel(pick(o, ["Licenciatario STD", "Licenciatario"])) || "",
      condition: norm(pick(o, ["Condición", "Condicion"])) || "",
      week: num(pick(o, ["Semana"])),
      kg: num(pick(o, ["Kg"])),
      sector: norm(pick(o, ["Sector"])) || null,
      ha: num(pick(o, ["Ha_Productivas", "Ha Productivas", "Ha"])),
      plants: num(
        pick(o, ["Plantas_Productivas", "Plantas Productivas", "Plantas"]),
      ),
    }))
    .filter((r) => r.company && r.variety && r.week != null && r.kg != null);
  rows.forEach((r) => {
    r.engineer = engineerForModule(r.module);
  });
  return {
    rows,
    productivity: historyTemplateProductivity(rows),
    format: "plantilla",
  };
}

// Ha/Plantas de este formato ya vienen "por semana" (no por día/válvula) — se toma la
// última semana con dato de cada grupo (nunca se suma la misma hectárea dos veces) y se
// suma el Kg de TODAS las semanas de ese grupo para el total de la campaña.
function historyTemplateProductivity(rows) {
  const lastHaPlants = new Map();
  const kgByGroup = new Map();
  rows.forEach((r) => {
    const k = [
      r.company,
      r.campaign,
      r.module,
      r.variety,
      r.licenciatario,
      r.condition,
    ].join("|");
    kgByGroup.set(k, (kgByGroup.get(k) || 0) + r.kg);
    if (r.ha == null && r.plants == null) return;
    const prev = lastHaPlants.get(k);
    if (!prev || (r.week ?? 0) >= prev.week)
      lastHaPlants.set(k, { ha: r.ha, plants: r.plants, week: r.week });
  });
  return [...kgByGroup.entries()].map(([k, kg]) => {
    const [company, campaign, module, variety, licenciatario, condition] =
      k.split("|");
    const meta = lastHaPlants.get(k) || {};
    return {
      company,
      campaign,
      module,
      variety,
      licenciatario,
      condition,
      sector: null,
      kg,
      t_ha: meta.ha ? kg / 1000 / meta.ha : null,
      kg_plant: meta.plants ? kg / meta.plants : null,
    };
  });
}

// Formato B (ficha real de campo): colapsa cada fila diaria-por-válvula a nivel semanal (para las curvas)
// y a nivel válvula (para productividad, sin duplicar su Área/Plantas por cada día que cosechó).
function buildHistoryFromFieldLedger(data) {
  const { weekly, valveMeta, skipped } = collapseFieldLedger(data);
  const rows = fieldLedgerWeeklyRows(weekly);
  return {
    rows,
    productivity: fieldLedgerProductivity(rows, valveMeta),
    format: "ficha",
    skipped,
  };
}

// Empresa/Licenciatario/Condición son OPCIONALES — si el archivo no las trae (como
// el BI_Cosecha2.xlsx original), Empresa cae a 'ACP' (todo el dashboard históricamente es de
// Agrícola Cerro Prieto) y Licenciatario/Condición quedan vacías: el bloque se sigue sumando
// igual, solo no se puede filtrar/comparar por eso — nunca se inventa un valor. Si el archivo
// SÍ las trae (estandarizado para la carga combinada), se separan como bloques distintos, para
// no mezclar por ejemplo Convencional y Orgánico del mismo Módulo+Variedad en una sola curva.
//   - "Semana": semana ISO real del calendario (1-52/53) — se usa TAL CUAL (normalizeWeek de
//     calendario.js funde la semana 53 con la 52 en los años ISO largos, ej. 2020, 2026), la
//     misma convención "semana 1 = enero" que usa el resto del dashboard (Programación,
//     Tiempos, Curva_Proyectada). "SemCal" (que sigue sumando más allá de 52 al cruzar el año
//     calendario, ej. 53..67) ya no se usa acá — antes se rebajaba con un offset de 15 que
//     no coincidía con esa convención real, corriendo los meses ~3 meses.
//   - "Semana Cosecha": semana relativa a la PROPIA poda de esa válvula (siempre arranca en
//     1) — no sirve para alinear semanas de campaña entre bloques distintos, así que no se usa
//     para las curvas (solo "Semana" sirve para eso).
// Devuelve los kg por semana (`weekly`), los ha/plantas por válvula (`valveMeta`) y cuántas filas se descartaron.
function collapseFieldLedger(data) {
  const weekly = new Map();
  const valveMeta = new Map();
  let skipped = 0;

  data.forEach((o) => {
    const campRaw = num(pick(o, ["Campaña", "Campana"]));
    const variedad = norm(pick(o, ["Variedad"]));
    const semanaIso = num(pick(o, ["Semana"]));
    const kg = num(pick(o, ["Kg Total", "Kg"]));
    if (campRaw == null || !variedad || semanaIso == null || kg == null) {
      skipped++;
      return;
    }

    const yy = ((Math.trunc(campRaw) % 100) + 100) % 100;
    const campaign = `${String(yy).padStart(2, "0")}/${String((yy + 1) % 100).padStart(2, "0")}`;
    const empresa = norm(pick(o, ["Empresa", "Company"])) || "ACP";
    const modulo = norm(pick(o, ["Módulo", "Modulo"]));
    const sector = norm(pick(o, ["Sector"])) || null;
    const licenciatario =
      breederLabel(pick(o, ["Licenciatario STD", "Licenciatario"])) || "";
    const condicion = norm(pick(o, ["Condición", "Condicion"])) || "";
    const turno = pick(o, ["Turno"]);
    const valvula = pick(o, ["Válvula", "Valvula"]);
    const week = normalizeWeek(semanaIso);

    const wKey = [
      empresa,
      campaign,
      modulo,
      variedad,
      licenciatario,
      condicion,
      sector ?? "",
      week,
    ].join("|");
    weekly.set(wKey, (weekly.get(wKey) || 0) + kg);

    if (turno != null && valvula != null) {
      const vKey = [
        empresa,
        campaign,
        modulo,
        variedad,
        licenciatario,
        condicion,
        sector ?? "",
        turno,
        valvula,
      ].join("|");
      const ha = num(pick(o, ["Área", "Area"]));
      const plants = num(pick(o, ["Plantas"]));
      const v = valveMeta.get(vKey) || { ha: null, plants: null };
      if (ha != null) v.ha = ha;
      if (plants != null) v.plants = plants;
      valveMeta.set(vKey, v);
    }
  });
  return { weekly, valveMeta, skipped };
}

function fieldLedgerWeeklyRows(weekly) {
  return [...weekly.entries()].map(([k, kg]) => {
    const [
      company,
      campaign,
      module,
      variety,
      licenciatario,
      condition,
      sector,
      week,
    ] = k.split("|");
    return {
      company,
      campaign,
      module,
      variety,
      licenciatario,
      condition,
      sector: sector || null,
      week: Number(week),
      kg,
      engineer: engineerForModule(module),
    };
  });
}

// Productividad por Empresa+Campaña+Módulo+Variedad+Licenciatario+Condición+Sector: ha/plantas
// = suma de las válvulas de ese grupo (cada una ya deduplicada arriba a un solo valor); kg = el
// mismo total semanal ya calculado en `rows`, sumado sobre todas sus semanas.
function fieldLedgerProductivity(rows, valveMeta) {
  const prodHaPlants = new Map();
  valveMeta.forEach((v, vKey) => {
    const parts = vKey.split("|");
    const gKey = parts.slice(0, 7).join("|");
    const g = prodHaPlants.get(gKey) || { ha: 0, plants: 0 };
    if (v.ha != null) g.ha += v.ha;
    if (v.plants != null) g.plants += v.plants;
    prodHaPlants.set(gKey, g);
  });
  const kgByProdGroup = new Map();
  rows.forEach((r) => {
    const gKey = [
      r.company,
      r.campaign,
      r.module,
      r.variety,
      r.licenciatario,
      r.condition,
      r.sector ?? "",
    ].join("|");
    kgByProdGroup.set(gKey, (kgByProdGroup.get(gKey) || 0) + r.kg);
  });
  return [...kgByProdGroup.entries()].map(([gKey, kg]) => {
    const [
      company,
      campaign,
      module,
      variety,
      licenciatario,
      condition,
      sector,
    ] = gKey.split("|");
    const g = prodHaPlants.get(gKey) || { ha: 0, plants: 0 };
    return {
      company,
      campaign,
      module,
      variety,
      licenciatario,
      condition,
      sector: sector || null,
      kg,
      t_ha: g.ha ? kg / 1000 / g.ha : null,
      kg_plant: g.plants ? kg / g.plants : null,
    };
  });
}

