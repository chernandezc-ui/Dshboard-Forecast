// SIMULADOR DE ESCENARIOS — toda la lógica de la página "Escenarios y Wish List": filtros (en una barra
// fija arriba de la página), motor de curva/poda, gráfico principal (con las vistas del Wish List y la comparación
// de escenarios, que dibuja wishlist.js), panel de escenarios (guardar, modificar, comparar) y el Editor de
// Ajustes por campaña (Tabulator). Separado de app.js para que este módulo sea reutilizable y fácil de ubicar de una.
//
// Depende de globals ya definidos en calendario.js/app.js/yieldFallback.js/filtros.js (no se
// redefinen acá):
// circularDiff, calcularInicioCosecha, calcularSemanaRelativa, campaignWeekToIndex,
// closestRegisteredWeek (calendario.js — semana de campaña, ciclo de 52 con años ISO de 53),
// $, fmt, f1, uniq, norm, clean, num, pick, rows, weeks, months, state, CURVE_TABLE, DATA,
// EVERGREEN_PALETTE, renderDynamicChart, resizeAllCharts, fundoVariedadKey,
// campaignOrder, currentCampaignLabel, closestAvailableCampaign, hexToRgba,
// compute3TierYieldFallback, yieldEstimateTooltip (yieldFallback.js),
// anyFilterActive, rowMatchesFilters, filterRows, fillCheckboxFilter, getFilterValue,
// isFilterEmpty, ESCENARIO_FILTER_FIELDS (filtros.js).
// (baseCurve y curveKey viven en este archivo — solo los usa el Simulador.)
//
// Puntos de entrada que llama app.js:
// - initEscenarioModule(): una sola vez al arrancar la app — engancha los eventos y hace
//   el primer render.
// - refreshEscenarioModule(): cada vez que se carga un presupuesto nuevo (applyDataset) —
//   NO vuelve a enganchar eventos, solo re-renderiza con los datos nuevos.

// A. MOTOR DE CURVA Y PODA DEL SIMULADOR
// Variación % con signo y un decimal; un cambio que redondea a cero se ve "0.0%" (nunca "-0.0%").
function fmtDeltaPct(d) {
  const r = Math.round(d * 10) / 10 || 0;
  return `${r >= 0 ? "+" : ""}${r.toFixed(1)}%`;
}

function baseCurve(r) {
  return (r.weekly || []).slice(0, 52).map(Number);
}

// % por semana del reparto base del bloque (suma ~1): weekly ÷ kg, o los % que buildFromProgramacion (app.js) guarda cuando el
// presupuesto trae el bloque en 0 kg. null si el bloque no tiene curva.
function basePct(r) {
  if (r.base_pct) return r.base_pct.slice(0, 52).map(Number);
  const kg = +r.kg || 0;
  return kg > 0 ? baseCurve(r).map((v) => v / kg) : null;
}

// Semana de inicio de cosecha si la poda del bloque cae en `poda`: con «Inicio Cosecha» propio (columna opcional de Programacion), ese
// inicio corrido lo mismo que se movió la poda; si no, poda + tiempo de formación (calcularInicioCosecha, calendario.js).
function inicioCosechaFila(r, poda) {
  if (r.inicio_cosecha != null && r.base_prune != null)
    return cycleWeek(r.inicio_cosecha + circularDiff(poda, r.base_prune));
  return calcularInicioCosecha(poda, r.tiempo_formacion);
}

function obtenerPorcentajeCurva(curveKey, semanaPoda, semanaRelativa) {
  const v = CURVE_TABLE[curveKey];
  if (!v) return 0;
  const t = v[String(semanaPoda)];
  if (!t) return 0;
  const p = t[String(semanaRelativa)];
  return p == null ? 0 : p;
}

function podaEfectiva(r, o) {
  if (o.targetPrune && r.base_prune) return o.targetPrune;
  return r.base_prune ?? null;
}

// ¿Este bloque tiene un kg/planta DIGITADO que se aplica? (sin plantas curveForRow no puede usarlo y lo ignora). El digitado manda tal
// cual: kg = kg/planta digitado × plantas, y NO se le aplica el factor de la matriz de poda aunque se mueva la semana (la semana solo
// corre la curva en el tiempo). Sin digitado, mover la poda sí cambia los kg por la matriz (podaKgRatio).
function yieldTyped(r, o) {
  return o.targetYield != null && !!r.plants;
}

// Tope del kg/planta digitado: 5.00 es el máximo posible. Se aplica al escribirlo (Editor, pegado, Gantt) y al usarlo, así un escenario
// guardado o importado con un valor mayor también queda en 5.00.
const YIELD_MAX = 5;
const capYield = (v) => (v == null ? null : Math.min(v, YIELD_MAX));

// Multiplicador climático ENOS (Hoja4 Q:AB) por campaña en Escenarios / Editor de Ajustes / Gantt:
// · Matriz de poda: desactivada permanentemente en TODAS las campañas (mover poda solo desplaza fechas).
// · Campañas <= 27/28: base fija (NO se modifica su factor ENOS porque sus datos ya vienen ajustados).
// · Campañas >= 28/29: cambiar la fase ENOS en el encabezado del Editor multiplica cada bloque por (factorNuevo / factorBase).
const ESC_ENOS_FASES = [
  "Neutro",
  "Niño Moderado",
  "Niño Fuerte",
  "Niño Muy Fuerte",
  "Niña Fuerte",
];
const ESC_ENOS_OVERRIDE = {}; // campania (>= 28/29) -> fase ENOS elegida en el Editor

function clearEscEnosOverrides() {
  Object.keys(ESC_ENOS_OVERRIDE).forEach((k) => delete ESC_ENOS_OVERRIDE[k]);
}

function escCampPermiteEnos(camp) {
  const m = /^(\d{2})\//.exec(String(camp || ""));
  return !!m && +m[1] >= 28;
}

function escFaseEnosBase(camp) {
  const r = rows.find((x) => x.campaign === camp && x._faseEnos);
  return r ? r._faseEnos : "Neutro";
}

function escFactorEnosHoja4(r, faseNueva) {
  const cached =
    typeof ForecastBD !== "undefined" && typeof ForecastBD.ultimo === "function"
      ? ForecastBD.ultimo()
      : null;
  const params =
    (typeof DATA !== "undefined" && Array.isArray(DATA?.paramEnos) && DATA.paramEnos.length
      ? DATA.paramEnos
      : cached?.paramEnos) || [];
  if (!params.length) return null;
  const nk = (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  const edad = Math.min(Math.max(Number(r._edadCampania) || 3, 1), 3);
  const vn = nk(r.variety);
  const fn = nk(r.company);
  const findP = (vKey) =>
    params.find((p) => nk(p.variedad) === vKey && Number(p.edad_campania) === edad);
  const pRow =
    findP(`${vn} / ${fn}`) ||
    findP(vn) ||
    findP("mix de variedades") ||
    findP("nueva variedad");
  if (!pRow) return null;
  const colMap = {
    Neutro: "f_neutro",
    "Niño Moderado": "f_nino_mod",
    "Niño Fuerte": "f_nino_fuerte",
    "Niño Muy Fuerte": "f_nino_muy_fuerte",
    "Niña Fuerte": "f_nina_fuerte",
    "Niña Muy Fuerte": "f_nina_fuerte",
  };
  const col = colMap[faseNueva] || "f_neutro";
  return pRow[col] != null ? Number(pRow[col]) : null;
}

function podaKgRatioIn(r, enosMap = ESC_ENOS_OVERRIDE) {
  // Matriz de poda apagada en todas las campañas; solo aplica factor ENOS en >= 28/29 si el escenario/usuario cambió la fase ENOS de la campaña.
  if (!r || !escCampPermiteEnos(r.campaign)) return { ratio: 1, kind: "igual" };
  const map = enosMap || {};
  const faseOv = map[r.campaign];
  if (!faseOv || faseOv === (r._faseEnos || "Neutro")) {
    return { ratio: 1, kind: "igual" };
  }
  const fNuevo = escFactorEnosHoja4(r, faseOv);
  const fBase = r._impactoEnos != null && r._impactoEnos > 0 ? Number(r._impactoEnos) : 1.0;
  if (fNuevo == null || !(fBase > 0)) return { ratio: 1, kind: "igual" };
  const ratio = fNuevo / fBase;
  return Math.abs(ratio - 1) < 1e-6
    ? { ratio: 1, kind: "igual" }
    : { ratio, kind: "ok", fn: fNuevo, enos: true };
}
function podaKgRatio(r, o, enosMap = ESC_ENOS_OVERRIDE) {
  return podaKgRatioIn(r, enosMap);
}

// Cuántos kg de un conjunto de bloques vienen del efecto de la poda con los ajustes actuales (scenario = null) o los de
// un escenario guardado: { dKg, moved (bloques con efecto), sin: variedad -> kg (poda movida sin factor en la matriz) }.
// Solo cuentan los bloques cuya curva se movió de verdad (si la semana elegida no tiene curva en el Excel, el bloque
// conserva su curva y no hay efecto). curveForRow deja marcas de aviso en la fila: se restauran.
function podaKgDelta(rs, scenario = null) {
  const overrides = scenario ? scenario.overrides || {} : state.overrides;
  const enosMap = scenario ? scenario.enosPorCampania || {} : ESC_ENOS_OVERRIDE;
  const out = { dKg: 0, moved: 0, sin: new Map() };
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  rs.forEach((r) => {
    const o = overrides[rowKey(r)];
    if (!o || !o.targetPrune || yieldTyped(r, o)) return; // con kg/planta digitado la matriz no se aplica: no hay efecto que medir
    const q = podaKgRatio(r, o, enosMap);
    if (q.kind === "igual" || q.kind === "sinMatriz") return;
    const keep = [
      r._sinCurvaParaPoda,
      r._edicionPodaSustituta,
      r._edicionPodaLejana,
    ];
    delete r._sinCurvaParaPoda;
    const withEffect = sum(curveForRow(r, o, true, enosMap));
    const moved = !r._sinCurvaParaPoda;
    const raw = sum(curveForRow(r, o, false, enosMap));
    [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana] = keep;
    if (!moved) return;
    if (q.kind === "sinFactor")
      out.sin.set(r.variety, (out.sin.get(r.variety) || 0) + raw);
    else if (q.ratio !== 1) {
      out.moved++;
      out.dKg += withEffect - raw;
    }
  });
  return out;
}

// Cuántos kg de un conjunto de bloques cambian por el TIPO DE AÑO de su campaña (no neutral): la curva del escenario actual con el factor del tipo de año
// contra la misma curva con el factor neutral (misma poda elegida). { n: bloques con efecto, dKg }.
function podaYearKg(rs) {
  const out = { n: 0, dKg: 0 };
  if (!podaMatrixLoaded()) return out;
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  rs.forEach((r) => {
    const yi = podaYearIdx(r.campaign);
    const o = state.overrides[rowKey(r)] || {};
    if (yi === PODA_YEAR_TYPE || yieldTyped(r, o) || r.base_prune == null)
      return;
    const q = podaKgRatioIn(r, o, yi),
      q0 = podaKgRatioIn(r, o, PODA_YEAR_TYPE);
    if (q.kind !== "ok" || !(q.ratio > 0) || q0.kind === "sinFactor") return;
    const keep = [
      r._sinCurvaParaPoda,
      r._edicionPodaSustituta,
      r._edicionPodaLejana,
    ];
    delete r._sinCurvaParaPoda;
    const cur = sum(curveForRow(r, o));
    const sinCurva = !!r._sinCurvaParaPoda; // la semana elegida no tiene curva: la curva se conserva y la matriz no se aplica
    [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana] = keep;
    if (sinCurva) return;
    const d = cur - (cur * q0.ratio) / q.ratio; // lo mismo con el factor del año neutral
    if (Math.abs(d) >= 0.5) {
      out.n++;
      out.dKg += d;
    }
  });
  return out;
}

// La semana de poda que el usuario elige en el Editor de Ajustes puede no tener curva
// registrada en el Excel para esta variedad (igual que puede pasarle a la semana de poda
// ORIGINAL del bloque — ver buildFromProgramacion, app.js). Antes esto simplemente fallaba
// en silencio (curveForRow conservaba la curva vieja sin avisar bien qué pasó): ahora se
// aplica la MISMA regla de sustitución ya usada ahí — semana registrada más cercana (≤3
// semanas) y, si no hay ninguna tan cerca, cualquier otra semana registrada de esta misma
// variedad+fundo (más lejos, se marca aparte para revisar con cuidado).
function curvaReal(r, podaEditada, kgTotal = +r.kg || 0) {
  const inicio = inicioCosechaFila(r, podaEditada);
  if (inicio == null) return null;
  const key = fundoVariedadKey(r.company, r.variety);

  delete r._edicionPodaSustituta;
  delete r._edicionPodaLejana;
  let podaParaCurva = podaEditada;
  const tabla = CURVE_TABLE[key];
  if (tabla && tabla[String(podaEditada)] == null) {
    const disponibles = Object.keys(tabla).map(Number);
    const cercana = closestRegisteredWeek(disponibles, podaEditada, 3);
    if (cercana != null) {
      podaParaCurva = cercana;
      r._edicionPodaSustituta = cercana;
    } else {
      const lejana = closestRegisteredWeek(disponibles, podaEditada, 26);
      if (lejana != null) {
        podaParaCurva = lejana;
        r._edicionPodaLejana = lejana;
      }
    }
  }

  return weeks.map((w) => {
    const semRel = calcularSemanaRelativa(w, inicio);
    const pct = obtenerPorcentajeCurva(key, podaParaCurva, semRel);
    return pct * kgTotal;
  });
}

// Qué curva usaría el simulador si la poda de este bloque cayera en esa semana, según la MISMA regla de curvaReal:
// 'base' (es la poda del presupuesto: se usa la curva del Excel), 'exacta' (hay curva registrada para esa semana),
// 'cercana' (se usa la semana registrada más próxima, hasta 3 de distancia), 'lejana' (la más próxima, hasta 26) o
// 'sin' (no hay con qué: el bloque conserva su curva original). No modifica la fila (curvaReal sí deja marcas en ella).
function pruneWeekStatus(r, week) {
  if (week === (r.base_prune ?? null)) return { kind: "base", used: week };
  // Curva real («Curvas en ejecución»): mover la poda la corre esas semanas, sirve en cualquier semana.
  if (r.curva_base === "ejecucion" && r.base_prune != null)
    return { kind: "exacta", used: week };
  if (r._sinCurvaPropia || inicioCosechaFila(r, week) == null)
    return { kind: "sin" };
  const tabla = CURVE_TABLE[fundoVariedadKey(r.company, r.variety)];
  if (!tabla) return { kind: "sin" };
  if (tabla[String(week)] != null) return { kind: "exacta", used: week };
  const disponibles = Object.keys(tabla).map(Number);
  const cercana = closestRegisteredWeek(disponibles, week, 3);
  if (cercana != null) return { kind: "cercana", used: cercana };
  const lejana = closestRegisteredWeek(disponibles, week, 26);
  if (lejana != null) return { kind: "lejana", used: lejana };
  return { kind: "sin" };
}

function curveCoverageWeeks(fundo, variety) {
  const v = CURVE_TABLE[fundoVariedadKey(fundo, variety)];
  return v ? Object.keys(v).length : 0;
}

function matchingCurve(r) {
  const enabled = state.curves.filter(
    (c) => c.enabled !== false && c.variety === r.variety,
  );
  return (
    enabled.find((c) => c.company === r.company && c.module === r.module) ||
    enabled.find((c) => c.company === r.company && !c.module) ||
    enabled.find((c) => !c.company && !c.module) ||
    null
  );
}

// circularDiff() vive en calendario.js (compartido con app.js) — ya cargado antes que este
// archivo, ver index.html.

// conPoda = false devuelve la curva SIN el efecto de la semana de poda de la matriz (para mostrar el kg del cuadro y
// para medir ese efecto). El efecto solo se aplica cuando la curva del bloque se recalcula con su poda nueva.
function curveForRow(r, o, conPoda = true, enosMap = ESC_ENOS_OVERRIDE) {
  // Rendimiento objetivo (kg/planta): reemplaza el Kg Total real del bloque, igual que
  // en el Excel (Kg Total = kg/Planta × Plantas). Sin dato de plantas no se puede aplicar.
  // kgObj = kg del bloque en el escenario. Un bloque que el presupuesto trae en 0 kg también recibe el digitado: se reparte con los %
  // de su curva (basePct); antes salía 0 porque se escalaba un reparto de ceros.
  const kgBase = +r.kg || 0;
  const typed = yieldTyped(r, o);
  const kgObj = typed ? capYield(o.targetYield) * r.plants : kgBase;
  const factor = kgBase > 0 ? kgObj / kgBase : 1;
  const pk = conPoda && !typed ? podaKgRatio(r, o, enosMap).ratio : 1;
  const c = matchingCurve(r);
  const sinMover = () => curveSinMover(r, kgBase, kgObj, factor);

  if (c) {
    // Curva propia cargada por el usuario (hoja "Curvas de Producción")
    const total =
      (kgBase > 0
        ? r.weekly.reduce((a, b) => a + (+b || 0), 0) * factor
        : kgObj) * pk;
    return ownCurveWeekly(r, o, c, total);
  }

  // Sin curva propia: usar el valor real del Excel mientras no se edite la poda de este bloque
  const poda = podaEfectiva(r, o);
  if (poda == null || poda === r.base_prune) {
    return pk === 1 ? sinMover() : sinMover().map((v) => v * pk); // con otro tipo de año (no neutral) la cantidad cambia aunque la poda no se mueva
  }

  const ejecucion =
    r.curva_base === "ejecucion"
      ? executionShiftedCurve(r, poda, kgObj, pk)
      : null;
  if (ejecucion) return ejecucion;

  const recalculada = r._sinCurvaPropia
    ? null
    : recalculatedCurve(r, poda, kgObj, pk);
  if (recalculada) return recalculada;

  // El Excel no tiene una curva registrada para esta variedad en la semana de poda elegida:
  // no se inventa un valor, se conserva la curva original y se avisa en la interfaz.
  r._sinCurvaParaPoda = poda;
  return sinMover();
}

// Curva del presupuesto sin mover la poda, con los kg del escenario.
function curveSinMover(r, kgBase, kgObj, factor) {
  if (kgBase > 0 || !kgObj) return baseCurve(r).map((v) => v * factor);
  const pct = basePct(r);
  return pct ? pct.map((p) => p * kgObj) : baseCurve(r);
}

// Curva propia del usuario repartida en las 52 semanas del bloque (`total` kg), corrida lo mismo que se movió la poda.
function ownCurveWeekly(r, o, c, total) {
  const shift =
    o.targetPrune && r.base_prune
      ? circularDiff(o.targetPrune, r.base_prune)
      : 0;
  const out = Array(52).fill(0);
  // El ciclo de 52 semanas se repite cada campaña (mismo motivo que calcularSemanaRelativa
  // en calendario.js): un punto de la curva subida a mano que cae antes de la semana 1 o
  // después de la 52 (poda tardía + puntos "relativos" que suman más de 52, o un desplazamiento
  // de poda grande) sigue siendo una semana real del ciclo, solo que del año siguiente/anterior
  // — se envuelve en vez de descartarse (antes ese kg se perdía en silencio).
  const wrapIdx = (i) => ((i % 52) + 52) % 52;
  if (c.mode === "relative") {
    const prune = r.base_prune || 1;
    const anchor = campaignWeekToIndex(prune);
    c.points.forEach((p) => {
      const i = wrapIdx(anchor + Math.round(p.week) + shift);
      out[i] += total * p.value;
    });
  } else {
    c.points.forEach((p) => {
      let i = campaignWeekToIndex(p.week);
      if (i !== null) {
        out[wrapIdx(i + shift)] += total * p.value;
      }
    });
  }
  return out;
}

// Curva real («Curvas en ejecución»): es la cosecha que de verdad pasó con la poda del presupuesto; mover la poda la corre las
// mismas semanas (como una curva propia) y aplica el efecto de la matriz de poda en los kg. null si el bloque no trae sus %.
function executionShiftedCurve(r, poda, kgObj, pk) {
  const pct = basePct(r);
  if (!pct) return null;
  const shift = circularDiff(poda, r.base_prune);
  const out = Array(52).fill(0);
  pct.forEach((p, i) => {
    out[(((i + shift) % 52) + 52) % 52] += p * kgObj * pk;
  });
  return out;
}

// Se editó la semana de poda: recalcular con la fórmula real (inicio de cosecha + curva por variedad+semana de poda)
// (bloques importados por CSV plano no traen curva propia, así que no se recalculan). null si el Excel no tiene curva para esa semana.
function recalculatedCurve(r, poda, kgObj, pk) {
  const real = curvaReal(r, poda, 1);
  const sumReal = real ? real.reduce((a, b) => a + b, 0) : 0;
  return sumReal > 0 ? real.map((v) => v * kgObj * pk) : null;
}

// B. FILTROS Y AGREGACIÓN
function rowKey(r) {
  return [r.company, r.campaign, r.module, r.variety, r.condition].join("|");
}

function refreshFilters(forceDefaultCampaign = false) {
  // El default NO es la última campaña de la lista: esa es la de etiqueta más alta, que en el
  // Excel suele ser una proyección a futuro, no la campaña real de hoy (mismo criterio ya usado
  // en Histórico y Productividad). Es la campaña real de hoy, o la más cercana anterior
  // disponible, y solo se aplica al cargar datos nuevos o al iniciar el dashboard: si el usuario
  // borra la selección a propósito ("Todos"), se respeta y no se le fuerza de vuelta.
  if (forceDefaultCampaign && isFilterEmpty("campaign")) {
    const campaigns = uniq(rows.map((r) => r.campaign)).sort(
      (x, y) => campaignOrder(x) - campaignOrder(y),
    );
    const def = campaigns.length
      ? closestAvailableCampaign(campaigns, currentCampaignLabel())
      : null;
    if (def) getFilterValue("campaign").add(def);
  }
  // Campaña/Empresa/Sector/Módulo/Variedad/Breeder/Condición/Ingeniero, en cascada CRUZADA: cada
  // filtro muestra solo lo que existe con lo elegido en los demás (ver cascadeFilters en
  // filtros.js). Con varios valores marcados en un mismo filtro, cualquiera de ellos cuenta ("O").
  cascadeFilters(ESCENARIO_FILTER_FIELDS, escenarioFacetRecords());
}

// Registros contra los que se arman las opciones de los filtros de Escenarios: el presupuesto y también los bloques del histórico de podas (podasReal.js) que el presupuesto
// no tiene (campañas anteriores): así se pueden elegir esas campañas, esté o no encendido «Poda real» (ese interruptor solo decide si el Gantt las dibuja). Lo filtrado
// (filteredRows) sigue siendo solo el presupuesto.
const escenarioFacetRecords = () =>
  typeof PodasReal !== "undefined" ? [...rows, ...PodasReal.filas()] : rows;

function filteredRows() {
  return filterRows(rows, ESCENARIO_FILTER_FIELDS);
}

// Ejecución real (state.history, del archivo de "Histórico de cosecha") con el MISMO filtro activo de arriba (Campaña/Empresa/Sector/Módulo/
// Variedad/Condición/Breeder/Ingeniero) que usa el presupuesto: mismo motor de filtros (ESCENARIO_FILTER_FIELDS). DATO PRIMERO: lo que el
// histórico trae en cada fila se usa tal cual. Dos ajustes para que el filtro no pierda la ejecución real:
//  - Variedad: el histórico la trae en mayúsculas («VENTURA») y el presupuesto «Ventura»; se toma la escritura del presupuesto (sin distinguir
//    mayúsculas), si no, elegir una variedad dejaba la ejecución real en cero.
//  - Condición y Breeder: si el histórico los trae vacíos, se toman del bloque del presupuesto de ESA misma campaña (empresa + campaña + módulo +
//    variedad) solo cuando ese bloque tiene una sola condición/breeder; si el bloque no está en esa campaña, los de todo el presupuesto cuando tiene
//    UNA sola (sin duda); si tiene varias, la de su fila más antigua solo en campañas anteriores a esa fila; si no, vacíos (no se adivina).
// Se recalcula solo cuando cambian el presupuesto o el histórico.
let _execCache = { hist: null, rows: null, out: [] };
function executionBaseRows() {
  if (_execCache.hist === state.history && _execCache.rows === rows)
    return _execCache.out;
  const display = new Map();
  const byBlock = new Map();
  const blockAll = new Map(); // bloque (sin campaña) -> { conds, lics } de todo el presupuesto
  rows.forEach((r) => {
    const v = clean(r.variety);
    if (!display.has(v)) display.set(v, r.variety);
    const bk = [norm(r.company).toUpperCase(), norm(r.module), v].join("|");
    if (!blockAll.has(bk))
      blockAll.set(bk, { conds: new Set(), lics: new Set(), oldest: null });
    const ba = blockAll.get(bk);
    if (r.condition) ba.conds.add(r.condition);
    if (r.licenciatario) ba.lics.add(r.licenciatario);
    if (
      !ba.oldest ||
      campaignOrder(r.campaign) < campaignOrder(ba.oldest.campaign)
    )
      ba.oldest = r;
    const k = [
      norm(r.company).toUpperCase(),
      norm(r.campaign),
      norm(r.module),
      v,
    ].join("|");
    if (!byBlock.has(k)) byBlock.set(k, []);
    byBlock.get(k).push(r);
  });
  const out = state.history.map((h) => {
    const mine = byBlock.get(
      [
        norm(h.company).toUpperCase(),
        norm(h.campaign),
        norm(h.module),
        clean(h.variety),
      ].join("|"),
    );
    let condition = h.condition,
      licenciatario = h.licenciatario;
    if (mine) {
      const conds = uniq(mine.map((r) => r.condition).filter(Boolean)),
        lics = uniq(mine.map((r) => r.licenciatario).filter(Boolean));
      if (!condition && conds.length === 1) condition = conds[0];
      if (!licenciatario && lics.length === 1) licenciatario = lics[0];
    } else {
      const all = blockAll.get(
        [norm(h.company).toUpperCase(), norm(h.module), clean(h.variety)].join(
          "|",
        ),
      );
      if (all) {
        const antes =
          campaignOrder(h.campaign) < campaignOrder(all.oldest.campaign); // anterior a la primera fila del bloque: se toma la de esa fila (supuesto de la matriz)
        if (!condition)
          condition =
            all.conds.size === 1
              ? [...all.conds][0]
              : antes
                ? all.oldest.condition || ""
                : "";
        if (!licenciatario)
          licenciatario =
            all.lics.size === 1
              ? [...all.lics][0]
              : antes
                ? all.oldest.licenciatario || ""
                : "";
      }
    }
    return {
      ...h,
      variety: display.get(clean(h.variety)) || h.variety,
      condition,
      licenciatario,
    };
  });
  _execCache = { hist: state.history, rows, out };
  return out;
}

function executionCurveRows() {
  return filterRows(executionBaseRows(), ESCENARIO_FILTER_FIELDS);
}

// ESCENARIO BASE — el «Base» con que se compara todo (tarjeta Base, Δ %, línea gris, diferencia contra el presupuesto, Wish List,
// impacto de los guardados, cuadro) es el presupuesto del Excel o, si se elige uno en «Escenario base» (panel de escenarios),
// ese escenario guardado. Además es el PUNTO DE PARTIDA: el escenario actual arranca con sus ajustes y lo que se cambie se suma
// encima; «Descartar» y «Restablecer» vuelven a él, no al Excel. Se recuerda en este navegador; si se elimina ese escenario, el
// base vuelve al presupuesto. El efecto de la matriz de poda se sigue midiendo contra la poda del presupuesto (es lo que dice la
// matriz), por eso las columnas «Δ kg poda» no cambian de referencia.
const BASE_SCENARIO_KEY = "acp_dashboard_basescen_v1";

function baseScenario() {
  return state.baseScenarioId
    ? state.scenarios.find((s) => s.id === state.baseScenarioId) || null
    : null;
}

function baseOverrides() {
  const b = baseScenario();
  return b ? b.overrides || {} : {};
}

// Nombre del base para leyendas, tarjetas y tooltips.
// La campaña 26/27 se muestra como «Ajuste Nov. 26/27» (su base es la proyección de noviembre) con su propio color; las demás, «Presupuesto 27/28»,
// «Presupuesto 28/29»… en el amarillo del Presupuesto. Con una sola campaña a la vista el nombre lleva esa campaña; con varias, «Presupuesto».
const ADJ_CAMP = "26/27",
  ADJ_COLOR = "#8497B0";
function baseLabelFor(camp) {
  const b = baseScenario();
  if (b) return `Presupuesto: ${b.name}`;
  return camp === ADJ_CAMP ? `Ajuste Nov. ${ADJ_CAMP}` : `Presupuesto ${camp}`;
}
const excelLabelFor = (camp) =>
  camp === ADJ_CAMP ? `Ajuste Nov. ${ADJ_CAMP}` : `Presupuesto ${camp}`;
// Con un escenario elegido como presupuesto (estrella), todo lo que es «el presupuesto» (leyendas, columnas, chips y el Gantt) lleva el color de ese escenario.
function baseColorFor(camp) {
  const b = baseScenario();
  return b ? b.color || PPTO_COLOR : camp === ADJ_CAMP ? ADJ_COLOR : PPTO_COLOR;
}
function viewCamps() {
  return typeof rows !== "undefined" && rows.length
    ? uniq(filteredRows().map((r) => r.campaign))
    : [];
}
function baseLabel() {
  const cs = viewCamps();
  return cs.length === 1
    ? baseLabelFor(cs[0])
    : baseScenario()
      ? `Presupuesto: ${baseScenario().name}`
      : "Presupuesto";
}
function baseColor() {
  const cs = viewCamps();
  return cs.length === 1
    ? baseColorFor(cs[0])
    : baseScenario()
      ? baseScenario().color || PPTO_COLOR
      : PPTO_COLOR;
}

// Curva base de un bloque: la del presupuesto o la del escenario elegido como base (con o sin el efecto de la matriz de poda,
// como el escenario actual). No deja marcas de aviso en la fila (son del escenario actual).
function baseCurveFor(r, conPoda = true) {
  const b = baseScenario();
  if (!b)
    return conPoda && PODA_YEAR_FORCED ? excelCurveInYear(r) : baseCurve(r); // con un tipo de año elegido (podaConTipoDeAnio), el presupuesto del Excel se lleva a ese año
  const keep = [
    r._sinCurvaParaPoda,
    r._edicionPodaSustituta,
    r._edicionPodaLejana,
  ];
  const out = curveForRow(
    r,
    (b.overrides || {})[rowKey(r)] || {},
    conPoda,
    b.enosPorCampania || {},
  );
  [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana] = keep;
  return out;
}

function pendingEnosCount() {
  const ed = state.editingScenarioId
    ? state.scenarios.find((s) => s.id === state.editingScenarioId)
    : null;
  const ref = ed
    ? ed.enosPorCampania || {}
    : baseScenario()?.enosPorCampania || {};
  const keys = uniq([...Object.keys(ESC_ENOS_OVERRIDE), ...Object.keys(ref)]);
  return keys.filter((k) => (ESC_ENOS_OVERRIDE[k] || "") !== (ref[k] || "")).length;
}

function sameOverride(a, b) {
  const k = (o) => (o ? `${o.targetPrune ?? ""}|${o.targetYield ?? ""}` : "|");
  return k(a) === k(b);
}

// Bloques con ajustes SIN GUARDAR: los que difieren de donde se partió. Si se está modificando un escenario guardado, el punto de partida es ese
// escenario (abrirlo no es un cambio); si no, el base. Antes siempre se comparaba contra el presupuesto y un escenario recién abierto salía «con ajustes
// sin guardar» aunque no se hubiera tocado nada.
function pendingAdjustmentKeys() {
  const ed = state.editingScenarioId
    ? state.scenarios.find((s) => s.id === state.editingScenarioId)
    : null;
  const ref = ed ? ed.overrides || {} : baseOverrides();
  return uniq([...Object.keys(state.overrides), ...Object.keys(ref)]).filter(
    (k) => !sameOverride(state.overrides[k], ref[k]),
  );
}

function persistBaseScenario() {
  try {
    if (state.baseScenarioId)
      localStorage.setItem(BASE_SCENARIO_KEY, state.baseScenarioId);
    else localStorage.removeItem(BASE_SCENARIO_KEY);
  } catch {
    /* noop */
  }
  if (typeof TrabajoBD !== "undefined")
    TrabajoBD.guardarEscenarioBase(state.baseScenarioId); // con servidor, también a datos/dashboard.db (trabajoBD.js)
}

function loadBaseScenario() {
  let id = null;
  try {
    id = localStorage.getItem(BASE_SCENARIO_KEY);
  } catch {
    /* noop */
  }
  state.baseScenarioId =
    id && state.scenarios.some((s) => s.id === id) ? id : null;
  syncExcelScenario();
}

// El presupuesto del Excel como ESCENARIO. Mientras otro escenario es el presupuesto (estrella), el del Excel deja de ser «el presupuesto» y pasa a ser un escenario
// más, con su propio nombre, color y tarjeta: se marca en «Comparar» como cualquier otro y todo se mide contra el nuevo presupuesto. Es un escenario real
// (guardado, sin ajustes: overrides vacío = las curvas del Excel tal cual) con la marca system:'excel'. Se crea al elegir el presupuesto y se quita al volver al
// del Excel; no se edita, duplica ni descarga (no tiene nada propio) y su estrella es la que devuelve el Excel como presupuesto.
const EXCEL_SCEN_ID = "excel_ppto";
const isExcelScenario = (s) => !!s && s.system === "excel";
function syncExcelScenario() {
  const has = state.scenarios.find(isExcelScenario);
  if (state.baseScenarioId) {
    if (has) return has;
    const sc = {
      id: EXCEL_SCEN_ID,
      name: "Presupuesto del Excel",
      description: "El presupuesto original del archivo de Excel, sin ajustes.",
      overrides: {},
      color: PPTO_COLOR,
      system: "excel",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.scenarios.push(sc);
    addToCompareIfRoom(sc.id, true);
    persistScenarios();
    return sc;
  }
  if (has) {
    state.scenarios = state.scenarios.filter((x) => x !== has);
    state.compare.delete(has.id);
    if (state.highlightScenario === has.id) state.highlightScenario = null;
    persistScenarios();
  }
  return null;
}

// Selector «Presupuesto» del panel de escenarios.
function renderBaseScenarioPicker() {
  const sel = $("baseScenarioSelect");
  if (!sel) return;
  const opts = [`<option value="">Presupuesto</option>`].concat(
    state.scenarios
      .filter((s) => !isExcelScenario(s) && !ForecastEscenario.es(s))
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`,
      ),
  ); // el del Excel es la opción «Presupuesto»; el Forecast no tiene ajustes de los que partir
  sel.innerHTML = opts.join("");
  sel.value = state.baseScenarioId || "";
  const b = baseScenario();
  sel.title = b
    ? `Todo se compara contra «${b.name}» y el escenario actual parte de sus ajustes`
    : "Todo se compara contra el presupuesto del Excel";
  if ($("scenBaseName"))
    $("scenBaseName").textContent = b ? b.name : "Presupuesto";
  if ($("scenBaseDot"))
    $("scenBaseDot").style.background = b ? b.color || PPTO_COLOR : PPTO_COLOR; // el color del presupuesto: amarillo, o el del escenario elegido
  baseScenarioPickerOpen(false);
}

// El selector de base arranca plegado (una línea «Base: … · Cambiar»): se despliega al pedirlo y se esconde al elegir o al salir de él.
function baseScenarioPickerOpen(open) {
  const btn = $("scenBaseBtn"),
    pick = $("scenBasePick");
  if (!btn || !pick) return;
  btn.hidden = !!open;
  pick.hidden = !open;
  if (open) {
    const s = $("baseScenarioSelect");
    s?.focus();
  }
}

function setBaseScenario(id) {
  id = id || null;
  if (id === state.baseScenarioId) return;
  if (
    _scenarioDirty &&
    !confirm(
      "Tienes ajustes sin guardar. Al cambiar el presupuesto, el escenario actual vuelve a arrancar desde el nuevo presupuesto y esos ajustes se pierden.\n\n¿Continuar?",
    )
  ) {
    renderBaseScenarioPicker();
    return;
  }
  state.baseScenarioId = id;
  persistBaseScenario();
  if (id) {
    state.compare.delete(id);
    if (state.highlightScenario === id) state.highlightScenario = null;
  } // el presupuesto no se compara contra sí mismo
  const excelSc = syncExcelScenario(); // el Excel pasa a ser un escenario más (o, al volver a él, deja de serlo)
  if (gridViewScenario()) state.highlightScenario = null;
  resetCurrentAdjustments();
  editGridSyncView();
  gridRefreshAll();
  const b = baseScenario();
  showToast(
    b
      ? `Presupuesto: «${b.name}». Todo se compara contra él y el escenario actual parte de sus ajustes. El del Excel pasó a ser el escenario «${excelSc ? excelSc.name : "Presupuesto del Excel"}»${excelSc && state.compare.has(excelSc.id) ? " y ya se dibuja en el gráfico" : " (márcalo en «Comparar» para verlo)"}.`
      : "Presupuesto: el del Excel.",
    "ok",
  );
}

// conPoda = false: sin el efecto de la semana de poda de la matriz (el kg/planta tal cual), para compararlo en el gráfico.
// `base` es la curva del escenario base (presupuesto o escenario elegido, ver baseCurveFor), con el mismo `conPoda`.
// El escenario «Forecast» no tiene ajustes: su curva, ha y kg/planta son los del corte activo del Forecast (forecastEscenario.js).
function aggregate(rs, scenario = null, conPoda = true) {
  if (ForecastEscenario.es(scenario)) {
    const b = aggregate(rs, null, conPoda);
    return { ...ForecastEscenario.agregado(rs, scenario), base: b.base, kgPb: b.kgPb };
  }
  const base = Array(52).fill(0);
  const cur = Array(52).fill(0);
  let ha = 0;
  let pl = 0,
    kgPb = 0,
    kgPc = 0; // plantas y kg (base / escenario) de los bloques que traen plantas: el kg/planta se mide solo sobre ellos

  rs.forEach((r) => {
    const bcv = baseCurveFor(r, conPoda);
    bcv.forEach((v, i) => {
      base[i] += +v || 0;
    });
    // Las marcas que deja curvaReal() en la fila se limpian ANTES de calcular: si no, un aviso de una
    // edición anterior (o de un escenario guardado) seguía saliendo aunque ya no hubiera ajuste.
    delete r._sinCurvaParaPoda;
    delete r._edicionPodaSustituta;
    delete r._edicionPodaLejana;

    const overrides = scenario ? scenario.overrides || {} : state.overrides;
    const enosMap = scenario ? scenario.enosPorCampania || {} : ESC_ENOS_OVERRIDE;
    const o = overrides[rowKey(r)] || {};
    ha += +r.ha_prod || 0;

    const ccv = curveForRow(r, o, conPoda, enosMap);
    ccv.forEach((v, i) => {
      cur[i] += v;
    });
    if (+r.plants > 0) {
      pl += +r.plants;
      kgPb += bcv.reduce((x, y) => x + (+y || 0), 0);
      kgPc += ccv.reduce((x, y) => x + (+y || 0), 0);
    }
  });

  return { base, cur, ha, pl, kgPb, kgPc };
}

// C. RENDER PRINCIPAL (gráfico, KPIs, escenarios guardados)
// Identidad de una curva subida a mano (state.curves) — para agrupar en el aviso "Curva
// externa aplicada" de renderSim() sin repetir la curva por cada bloque que la usa.
function curveKey(c) {
  return [c.company || "*", c.module || "*", c.variety || "*"].join(" · ");
}

// Vistas del gráfico principal: los MISMOS datos, cada una para una pregunta distinta (ver SIM_VIEW_HELP, que es también el
// texto que se muestra debajo de los iconos). Kilos: 'line' semanal (con la línea del Wish List) · 'diff' diferencia contra el presupuesto
// (separando el cambio de semana del efecto de la matriz) · 'stack' apilado por breeder/condición/variedad/módulo · 'month' kg por mes.
// Wish List y precio (las dibuja wishlist.js): 'fill' cubierto/faltante/exceso · 'group' cobertura por breeder o condición · 'diff' (con el modo «Precio»: ingreso
// semanal · 'compare' escenario contra escenario (kilos, precio medio e ingreso). Con varias campañas a la vista solo sirven la línea
// y 'compare' (los demás comparan semanas de UNA temporada). La elegida se recuerda en este navegador; es solo una comodidad de la
// persona, no un dato.
const SIM_VIEW_KEY = "acp_dashboard_simview_v1";
const SIM_VIEWS_ONE_CAMP = ["diff", "stack", "month", "fill", "group"];
// Se suma a la ayuda de cada vista cuando hay matriz de poda (el selector «Tipo de año» solo aparece con ella).
const SIM_YEAR_HELP =
  " «Tipo de año»: «Según el Editor» es lo de siempre (cada campaña con el año que tenga rotulado en el Editor; el presupuesto es el Excel, hecho con año neutral); «Neutral» o «Caliente» calculan todo el panel (gráfico, tarjetas, consolidado y aporte) en ese año, presupuesto incluido, sin cambiar lo rotulado; «Neutral y caliente» dibuja los dos a la vez (el caliente, punteado) solo en la línea semanal de una campaña. El Gantt de poda y el Editor no cambian. Desde 28/29 no aplica: esas campañas no usan matriz de poda.";
const SIM_VIEW_HELP = {
  line: "Kg que se cosechan cada semana. Compara el presupuesto, el escenario actual (si tiene ajustes sin guardar) y los guardados que marques en «Comparar»; en la campaña 27/28 también lo que pide el Wish List (línea azul oscura punteada). Con «Precio (USD/kg)» suma los precios sobre un eje a la derecha.",
  diff: "Diferencia contra el presupuesto (o contra el escenario que elijas en «Base de la comparación»); cada escenario es una barra de su color. «Escenarios · kilos»: kg de más (arriba) o de menos (abajo) cada semana. «Precio · ingreso»: lo mismo en dólares por semana (kilos de cada semana × su precio de la tabla «Precios»); las semanas con kilos y sin precio quedan vacías. Arriba, una pastilla por escenario guardado con su diferencia total de kilos (e ingreso) contra el presupuesto.",
  stack:
    "De qué está hecha cada semana: cuánto aporta cada grupo al escenario en vista (el que elijas en «Escenario en vista»; sin ninguno, el actual si tiene ajustes sin guardar y, si no, el presupuesto). Salen los 8 grupos con más kg y el resto en «Otros»; la suma de las barras es la curva semanal. Sirve para ver quién forma el pico.",
  month:
    "Kg por mes, en barras agrupadas: el presupuesto, el escenario actual (si tiene ajustes sin guardar), los guardados que marques en «Comparar» y, en la campaña 27/28, el Wish List. Con «Diferencia» se ve cuánto cambia cada escenario contra la base, mes a mes.",
  fill: "Cada barra es lo mayor entre lo que pide el wish y lo que cosechas: verde = pedido y cubierto; rojo = pedido y sin fruta (faltante); naranja = fruta que nadie pidió esa semana (exceso). Se calcula sobre el escenario en vista (el que eliges en «Escenario en vista» o con un clic en su nombre); sin ninguno, sobre el actual si tiene cambios sin guardar y, si no, sobre el presupuesto.",
  group:
    "Quién cumple y quién no: lo mismo que «Cubierto, faltante y exceso», pero sumando todas las semanas y con una barra por breeder o condición. Verde = lo que pide el wish y se cubre; rojo = lo que pide y falta (verde + rojo = el pedido); naranja = fruta que nadie pidió. Al final de cada barra, el % del pedido que se cubre y cuánto falta. El % se calcula semana a semana: lo que sobra una semana no tapa lo que falta en otra. Arriba, el grupo al que más fruta le falta. Es del escenario en vista (cámbialo en «Escenario en vista»).",
  compare:
    "Escenario contra escenario: kilos (Q), precio medio (ingreso ÷ kilos) e ingreso (P × Q, kilos de cada semana por su precio de la tabla «Precios»). A la derecha de cada barra, su diferencia contra la «Base de la comparación» (por defecto el presupuesto). Marca los escenarios guardados que quieras sumar en «Comparar» o en la lista de la derecha.",
};
const SIM_MONTH_DIFF_HELP =
  "Diferencia por mes: kg de más (arriba) o de menos (abajo) de cada escenario contra el presupuesto (o contra el escenario que elijas en «Base» de la barra Comparar), mes a mes. Arriba, la diferencia total de cada escenario contra el presupuesto; en el globo, los kilos del mes y su %. El Wish List no se dibuja aquí (no es un escenario): vuelve a «Kilos» para verlo.";
const SIM_STACK_SCEN_HELP =
  "Diferencia entre escenarios de cada grupo, semana a semana: kg de más (arriba) o de menos (abajo) del escenario en vista (el que eliges en «Escenario en vista» o resaltas con un clic en su nombre, o el escenario actual con ajustes sin guardar) contra la base de la comparación (el presupuesto, o el escenario que elijas en «Base de la comparación»). Cada grupo se mide contra sí mismo, sin compensar con los demás. En el globo, lo que cosecha el grupo en cada uno. Agrupa por breeder, condición o ambos en «Agrupar por».";
const SIM_STACK_WISH_HELP =
  "Diferencia contra el Wish List de cada grupo, semana a semana: kg de más (arriba) o de menos (abajo) de lo que pide el wish. Cada grupo se mide contra su propio wish, sin compensar con los demás (la brecha total, que sí compensa, está en «Cubierto, faltante y exceso»). Un grupo sin curva de Wish se mide contra su presupuesto. En el globo, lo que cosecha el grupo y lo que pide.";
const SIM_STACK_LABEL = {
  licenciatario: "breeder",
  condition: "condición",
  licCond: "breeder y condición",
  variety: "variedad",
  module: "módulo",
};
// «Breeder · Condición»: el grano exacto en que está definido el Wish List (campaña × breeder × condición).
const licCondOf = (r) =>
  `${r.licenciatario || "Sin breeder"} · ${norm(r.condition) || "Sin condición"}`;
// «Agrupar por» solo tiene efecto en el apilado, en la cobertura por grupo y en el «Aporte por…» del Consolidado: en las demás vistas se oculta.
let _simViewShown = "line";
function simGroupByRefresh() {
  const el = $("simGroupBy");
  if (!el || el.closest(".zoom-extras")) return; // en la ventana ampliada lo decide cada pestaña de la ventana (app.js)
  const aporteVisible = !!$("simTabWeek")?.classList.contains("active"); // el Consolidado trae el «Aporte por…»
  el.style.display =
    _simViewShown === "stack" || _simViewShown === "group" || aporteVisible
      ? ""
      : "none";
}

// Cómo se agrupa: UN solo selector («Agrupar por», #simStackBy) para el apilado, la cobertura por grupo y el «Aporte por…» de abajo.
const SIM_GROUP_KEY = {
  licenciatario: (r) => r.licenciatario || "Sin breeder",
  condition: (r) => r.condition || "Sin condición",
  licCond: licCondOf,
  variety: (r) => r.variety,
  module: (r) => `Mód ${r.module}`,
};
let _simStackBy = "licenciatario";
// Todas las vistas del gráfico viven juntas (ya no hay pestañas «Escenarios | Wish List»): las de kilos (línea, diferencia, apilado, mes)
// y las que miden contra el Wish List y el precio (cubierto/faltante, por grupo, ingreso, comparar). El Wish List se calcula siempre
// sobre las MISMAS filas filtradas; las tarjetas, columnas y avisos del Wish aparecen solos cuando el presupuesto trae esa hoja o hay precios.
// La vista elegida se recuerda en este navegador (SIM_VIEW_KEY). Antes se recordaba una por pestaña (SIM_MODE_KEY y WISH_VIEW_KEY): si la
// persona había dejado abierta la pestaña Wish List, se recupera esa vista y se borran las llaves viejas (migración de una sola vez).
const SIM_VIEWS = [
  "line",
  "diff",
  "stack",
  "month",
  "fill",
  "group",
  "compare",
];
// «Diferencia» tiene dos modos: kilos de los escenarios o precio (ingreso). Antes eran dos vistas (la de ingreso semanal se llamaba 'usd').
const SIM_DIFF_MODE_KEY = "acp_dashboard_simdiffmode_v1";
const simLoadPref = (key, valid, def) => {
  try {
    const v = localStorage.getItem(key);
    return valid.includes(v) ? v : def;
  } catch {
    return def;
  }
};
let _simView = simLoadPref(SIM_VIEW_KEY, [...SIM_VIEWS, "usd"], "line");
let _simDiffMode = simLoadPref(SIM_DIFF_MODE_KEY, ["kg", "usd"], "kg");
// «Kg por mes» también tiene dos modos: los kilos de cada mes o su diferencia contra la base (como el gráfico «Diferencia», pero por mes).
const SIM_MONTH_MODE_KEY = "acp_dashboard_simmonthmode_v1";
let _simMonthMode = simLoadPref(SIM_MONTH_MODE_KEY, ["kg", "diff"], "kg");
// Y el apilado: los kilos de cada grupo o su diferencia contra lo que pide el Wish List, semana a semana.
const SIM_STACK_MODE_KEY = "acp_dashboard_simstackmode_v1";
let _simStackMode = simLoadPref(
  SIM_STACK_MODE_KEY,
  ["kg", "wish", "scen"],
  "kg",
); // kg = los kilos por grupo · wish = diferencia contra el Wish List · scen = diferencia entre escenarios
if (_simView === "usd") {
  _simView = "diff";
  _simDiffMode = "usd";
} // preferencia guardada con la vista anterior de ingreso
try {
  if (localStorage.getItem("acp_dashboard_simmode_v1") === "wish")
    _simView = simLoadPref("acp_dashboard_wishview_v1", SIM_VIEWS, _simView); // (el ingreso semanal viejo, 'usd', ya no existe como vista: cae a la línea)
  localStorage.removeItem("acp_dashboard_simmode_v1");
  localStorage.removeItem("acp_dashboard_wishview_v1");
} catch {
  /* sin migrar: solo se pierde la comodidad */
}

// Indicadores de la barra del gráfico «Diferencia» (antes eran tarjetas aparte arriba): kilos contra el presupuesto, faltante frente al wish e ingreso
// del escenario actual, y una pastilla por cada escenario guardado a la vista con su diferencia de kilos e ingreso contra el presupuesto.
// Cada tarjeta: etiqueta, cifra grande, una pastilla con la variación (▲ verde sube, ▼ rojo baja, = igual) y un detalle.
function renderDiffKpis(wm, savedAgg, boxId = "simDiffKpis") {
  const box = $(boxId);
  if (!box) return;
  if (!wm) {
    box.innerHTML = "";
    return;
  }
  // Sin nada que comparar (ningún escenario guardado elegido y el escenario actual sin ajustes) los indicadores serían ceros: se pide elegir.
  if (!savedAgg.length) {
    box.innerHTML =
      '<div class="diff-empty">Elige uno o más escenarios guardados (casilla de la lista de la derecha) para ver aquí sus kilos y su ingreso contra el presupuesto.</div>';
    return;
  }
  const sgn = (n) =>
    (Math.round(n) || 0) > 0 ? 1 : (Math.round(n) || 0) < 0 ? -1 : 0;
  const sg = (n) =>
    `${sgn(n) > 0 ? "+" : sgn(n) < 0 ? "−" : ""}${fmt(Math.abs(n))}`;
  const { mBase, revBase, hasPrice, c } = wm;
  const kind = (n) => (sgn(n) > 0 ? "up" : sgn(n) < 0 ? "down" : "eq");
  // Una pastilla por escenario guardado a la vista con su diferencia de kilos (e ingreso) contra el presupuesto.
  box.innerHTML = `<div class="diff-scens">${savedAgg
    .map(({ s }) => {
      const dk = c.metricFor(s.id).total - mBase.total;
      const du = hasPrice ? c.revenueFor(s.id).usd - revBase.usd : null;
      const part = (txt, k) => `<span class="ds-v ${k}">${txt}</span>`;
      return `<span class="diff-scen"><span class="wish-dot" style="background:${s.color || EVERGREEN_PALETTE[1]}"></span><b>${escapeHtml(s.name)}</b>${part(`${sg(dk)} kg`, kind(dk))}${du == null ? "" : part(`${sgn(du) > 0 ? "+" : sgn(du) < 0 ? "−" : ""}${wishUSD(Math.abs(du))}`, kind(du))}</span>`;
    })
    .join("")}</div>`;
}

// Hasta cuántas campañas a la vista llevan, además de su línea, la del Presupuesto y la del Wish List en la curva semanal.
const SIM_MULTI_REF_MAX = 4;

// Campaña de la que se dibuja la línea del Wish List en la curva semanal (las demás campañas no la llevan).
const SIM_WISH_LINE_CAMP = "27/28";

// Curva semanal del presupuesto del Excel de unos bloques (sin ningún escenario, ni siquiera el elegido como presupuesto); con un tipo de año elegido, en ese año.
function excelCurveOf(list) {
  const arr = Array(52).fill(0);
  list.forEach((r) =>
    (PODA_YEAR_FORCED ? excelCurveInYear(r) : baseCurve(r)).forEach((v, i) => {
      arr[i] += v;
    }),
  );
  return arr;
}

// Curva del presupuesto del Excel de un bloque con el tipo de año vigente de su campaña: la del Excel × el factor de ese tipo de año (año neutral = el Excel tal cual, ya que el
// presupuesto está hecho con año neutral). Sin matriz o sin factor, el factor es 1 y no se inventa nada.
function excelCurveInYear(r) {
  const k = podaKgRatio(r, {}).ratio;
  return baseCurve(r).map((v) => v * k);
}

// Suma las curvas de unos bloques (curveOf(bloque) -> 52 semanas). curveForRow deja avisos en la fila: son de la pantalla, se restauran.
function simCurveSum(rs, curveOf) {
  const out = Array(52).fill(0);
  rs.forEach((r) => {
    const marks = [
      r._sinCurvaParaPoda,
      r._edicionPodaSustituta,
      r._edicionPodaLejana,
    ];
    curveOf(r).forEach((v, i) => {
      out[i] += +v || 0;
    });
    [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana] =
      marks;
  });
  return out;
}

// Avisos que acompañan a la curva: con texto se muestran (y toman la clase si se da una); sin texto se apagan.
function simNote(id, text, cls) {
  const el = $(id);
  if (!el) return;
  if (!text) {
    el.style.display = "none";
    el.textContent = "";
    return;
  }
  if (cls) el.className = cls;
  el.style.display = "";
  el.textContent = text;
}

// Frase de los avisos de «semana de poda más cercana»: hasta 3 bloques, de la semana del presupuesto a la que se usó.
const simSemanaUsada = (list) =>
  list
    .slice(0, 3)
    .map(
      (r) =>
        `${r.variety} (${r.company}): sem. ${r.base_prune} → sem. ${r._tiempoWeekUsada !== r.base_prune ? r._tiempoWeekUsada : r._curvaWeekUsada}`,
    )
    .join(" · ");

// Estado de la curva: qué curva externa se aplicó, qué bloques no la tienen para su semana de poda y cuántos tienen ajustes.
function renderCurveStatus(rs) {
  const un = uniq(rs.map(matchingCurve).filter(Boolean).map(curveKey));
  const sinCurva = rs.filter((r) => r._sinCurvaParaPoda);
  const overridden = rs.filter((r) => state.overrides[rowKey(r)]);
  const el = $("curveApplied");
  el.className = "status " + (!un.length && sinCurva.length ? "warn" : "ok");
  if (un.length) {
    el.textContent = `Curva externa aplicada: ${un.slice(0, 3).join(" | ")}${un.length > 3 ? " …" : ""}`;
  } else if (sinCurva.length) {
    const variedades = uniq(sinCurva.map((r) => r.variety))
      .slice(0, 3)
      .join(", ");
    el.textContent = `El Excel no tiene curva registrada para la semana de poda elegida en: ${variedades}${sinCurva.length > 3 ? "…" : ""}. Esos bloques mantienen su valor original.`;
  } else if (overridden.length) {
    el.textContent = `${overridden.length} de ${rs.length} bloques en esta vista tienen ajustes personalizados (Editor de Ajustes o Gantt de poda).`;
  } else if (!rows.length) {
    el.textContent =
      'Sin presupuesto cargado. Se lee del servidor: pulsa «Recargar» en "Carga de Datos" para ver la curva de cosecha.';
  } else {
    el.textContent = "Curva del presupuesto (Excel), sin cambios.";
  }
}

// Solo variedades con poda real editable (bloques de prueba/genéricos sin base_prune nunca disparan curvaReal(), así que no tiene sentido advertir sobre ellos).
function renderCoverageNote(rs) {
  const kgByVariety = new Map();
  rs.filter((r) => r.base_prune != null).forEach((r) => {
    const k = fundoVariedadKey(r.company, r.variety);
    if (!kgByVariety.has(k))
      kgByVariety.set(k, {
        label: `${r.variety} (${r.company})`,
        fundo: r.company,
        variety: r.variety,
        kg: 0,
      });
    kgByVariety.get(k).kg += +r.kg || 0;
  });
  const coverage = [...kgByVariety.values()]
    .map((x) => ({ ...x, n: curveCoverageWeeks(x.fundo, x.variety) }))
    .filter((x) => x.n < 52)
    .sort((a, b) => a.n - b.n || b.kg - a.kg);
  const shown = coverage
    .slice(0, 3)
    .map((x) => `${x.label} (${x.n}/52 sem.)`)
    .join(", ");
  simNote(
    "podaCoverageNote",
    coverage.length &&
      `El Excel solo tiene curva de cosecha registrada para algunas semanas de poda en: ${shown}${coverage.length > 3 ? "…" : ""}. Si eliges una semana de poda fuera de esas, se conserva el valor original y se avisa arriba.`,
  );
}

// Avisos de datos de los bloques a la vista. Se leen aquí porque aggregate() deja en cada fila las marcas de aviso y los guardados (simScenarioModel) las vuelven a escribir.
function renderSimDataNotes(rs) {
  renderCurveStatus(rs);
  renderCoverageNote(rs);

  // Bloques sin Tiempo de Formación o sin curva registrada en el Excel para su semana de poda: su semanal queda en 0 (ver buildFromProgramacion, app.js), así que no aportan al total
  // de arriba aunque tengan kg reales. Se avisa aquí mismo (no solo en «Carga de Datos») para que no se pierda de vista.
  const sinDato = rs.filter((r) => r._sinCurvaPropia);
  const kgFuera = sinDato.reduce((sum, r) => sum + (+r.kg || 0), 0);
  const variedades = uniq(sinDato.map((r) => `${r.variety} (${r.company})`))
    .slice(0, 3)
    .join(", ");
  simNote(
    "missingDataNote",
    sinDato.length &&
      `${sinDato.length} de ${rs.length} bloques en esta vista (${fmt(kgFuera)} kg) no tienen Tiempo de Formación o curva registrada en el Excel: ${variedades}${sinDato.length > 3 ? "…" : ""}. Esos kg NO están incluidos en el total de arriba.`,
    "note warn",
  );

  // Bloques con curva y tiempo de formación, pero no para su semana de poda exacta: se usó la semana registrada más cercana (hasta 3 semanas).
  const sustitutos = rs.filter((r) => r._podaSustituta);
  simNote(
    "sustitutoDataNote",
    sustitutos.length &&
      `${sustitutos.length} de ${rs.length} bloques usan la semana de poda registrada más cercana (no exacta) para su curva o tiempo de formación: ${simSemanaUsada(sustitutos)}${sustitutos.length > 3 ? "…" : ""}.`,
    "note info",
  );

  // Aproximación más gruesa: nada registrado dentro de 3 semanas para esa variedad y fundo, así que se usó CUALQUIER otra semana registrada de esa variedad (en el mismo fundo,
  // nunca de otro), quizá a muchas semanas. Se marca aparte (naranja) porque merece revisarse con más cuidado.
  const lejanas = rs.filter((r) => r._podaSustitutaLejana);
  simNote(
    "lejanaDataNote",
    lejanas.length &&
      `${lejanas.length} de ${rs.length} bloques no tienen nada registrado dentro de 3 semanas: usan una referencia LEJANA de la misma variedad (mismo fundo): ${simSemanaUsada(lejanas)}${lejanas.length > 3 ? "…" : ""}. Revísalos con más cuidado.`,
    "note warn",
  );

  // La misma sustitución, pero disparada por una semana de poda que EDITASTE (no la del Excel; ver curvaReal()): la generaste tú al mover una poda (celda o Gantt).
  const sustEdit = rs.filter((r) => r._edicionPodaSustituta != null);
  const lejEdit = rs.filter((r) => r._edicionPodaLejana != null);
  const nEdit = sustEdit.length + lejEdit.length;
  const detalleEdit = [...sustEdit, ...lejEdit]
    .slice(0, 3)
    .map(
      (r) =>
        `${r.variety} (${r.company}): sem. ${r._edicionPodaSustituta ?? r._edicionPodaLejana} usada`,
    )
    .join(" · ");
  simNote(
    "edicionPodaDataNote",
    nEdit &&
      `${nEdit} de ${rs.length} bloques: la semana de poda que elegiste no tiene curva propia registrada, se usó la más cercana disponible${lejEdit.length ? " (algunas bastante lejos — revísalas)" : ""}: ${detalleEdit}${nEdit > 3 ? "…" : ""}.`,
    "note " + (lejEdit.length ? "warn" : "info"),
  );
}

// Wish List y precio (wishlist.js): se miden sobre las MISMAS filas filtradas. Van después de los avisos (leen las marcas de las filas) y antes de los guardados (las reescriben).
// Escenario en vista (lo que miden cubierto/faltante, cobertura por grupo, ingreso y la tarjeta de cobertura): el guardado resaltado que se compara, o el actual mientras tenga
// ajustes sin guardar; sin ninguno, el presupuesto. Debe coincidir con fScen/useCur de simScenarioModel (apilado y leyenda).
function simWishModel(c) {
  const { rs, multi } = c;
  const hl0 = state.highlightScenario;
  c.focusId = multi
    ? null
    : hl0 &&
        hl0 !== "__current__" &&
        compareScenarios(rs).some((x) => x.id === hl0)
      ? hl0
      : hl0 === "__current__" || pendingAdjustmentKeys().length
        ? "__current__"
        : null;
  c.wm = rs.length
    ? wishModel(rs, multi ? _weekDetailCamp : null, c.focusId)
    : null;
  wishRenderKpis(c.wm);
}

// Ejecución real: solo se avisa si SÍ hay histórico cargado pero nada coincide con el filtro actual (nunca se dibuja una línea en cero, que parecería «se cosechó cero»; ver
// executionCurveRows()). Con varias campañas no aplica; sin histórico cargado tampoco, no tiene sentido avisar de algo que ni se intentó usar.
function renderExecutionNote(multi) {
  const hayReal = !multi && executionCurveRows().length > 0;
  const note = $("executionCurveNote");
  if (!note) return;
  const avisa = !hayReal && !multi && state.history.length;
  note.style.display = avisa ? "" : "none";
  if (avisa)
    note.textContent =
      'Tienes un Histórico de cosecha cargado, pero no hay datos reales para esta Campaña/filtro — la curva de "Ejecución real" no se muestra (para no dibujar una línea en cero que parezca "se cosechó cero").';
}

// Escenarios que dibuja la curva y de dónde sale cada barra o línea: guardados, escenario actual (solo con ajustes sin guardar), el resaltado y la base de la comparación.
function simScenarioModel(c) {
  const { rs, a, camps, multi, perCamp } = c;
  // Con varias campañas no se dibujan los guardados (serían N líneas por escenario): su impacto sigue en la tarjeta de cada uno, y se dibujan al dejar una sola campaña.
  c.applying = compareScenarios(rs); // solo los guardados que cambian alguna de las campañas a la vista
  c.savedAgg = multi
    ? []
    : c.applying.map((s) => ({ s, agg: aggregate(rs, s) }));
  // Con varias campañas (hasta SIM_MULTI_REF_MAX) los guardados marcados también se dibujan: una línea por escenario y campaña (savedPer), solo en las campañas que modifica.
  const savedMulti =
    multi && camps.length <= SIM_MULTI_REF_MAX ? c.applying : [];
  c.savedPer = savedMulti.map((s) => ({
    s,
    per: perCamp
      .filter(
        (x) => !scenarioCampaigns(s).size || scenarioCampaigns(s).has(x.c),
      )
      .map((x) => ({
        c: x.c,
        agg: aggregate(
          rs.filter((r) => r.campaign === x.c),
          s,
        ),
      })),
  }));

  // «Escenario actual»: se dibuja solo mientras haya ajustes SIN GUARDAR (lo que cambia el Editor o el Gantt respecto de su punto de partida: el presupuesto o el escenario que se
  // modifica), así los cambios se ven al instante sin guardar. Sin ajustes pendientes no sale (no repite el presupuesto).
  const pendKeys = pendingAdjustmentKeys();
  c.curShow = pendKeys.length > 0;
  c.edScen = state.editingScenarioId
    ? state.scenarios.find((s) => s.id === state.editingScenarioId)
    : null;
  c.curName = c.edScen ? `${c.edScen.name} (en edición)` : "Escenario actual";
  c.curColor = currentScenarioColor();
  c.pendCamps = new Set(pendKeys.map((k) => k.split("|")[1]).filter(Boolean)); // campañas que tienen ajustes pendientes
  // Escenario en vista: el guardado que se resaltó con un clic en su nombre (si aplica a lo que se ve). De él cuelgan el apilado, el tarjetón «Escenario», el pico y la leyenda de
  // origen; sin resaltado, las vistas siguen mostrando el escenario actual (o el presupuesto si no hay ajustes).
  const hl = (c.hl = state.highlightScenario);
  c.fAgg =
    !multi && hl && hl !== "__current__"
      ? c.savedAgg.find((x) => x.s.id === hl)
      : null;
  c.fScen = c.fAgg ? c.fAgg.s : null;
  c.baseOn = !WISH_UI.cmpHide.has("base"); // casilla «Presupuesto» del desplegable «Comparar»: sin marcar, el presupuesto no se dibuja en ninguna vista
  const refId =
    WISH_UI.cmpRef === "base" && !c.baseOn ? c.applying[0]?.id : WISH_UI.cmpRef; // sin presupuesto a la vista, se mide contra el primer escenario marcado (como la tabla de comparación)
  c.diffRef = {
    s:
      refId && refId !== "base"
        ? c.applying.find((s) => s.id === refId) || null
        : null,
  }; // base de la comparación (null = presupuesto)
  const useCur = !c.fScen && (hl === "__current__" || c.curShow);
  const { fScen, curName, curColor } = c;
  // De qué escenario sale el apilado y su leyenda: el resaltado, el actual con ajustes sin guardar o, si no hay ninguno, el presupuesto.
  c.stackSrc = {
    kind: fScen ? "saved" : useCur ? "cur" : "base",
    label: fScen ? fScen.name : useCur ? curName : baseLabel(),
    color: fScen
      ? fScen.color || EVERGREEN_PALETTE[1]
      : useCur
        ? curColor
        : baseColor(),
    pick: (list) =>
      fScen
        ? aggregate(list, fScen).cur
        : useCur
          ? aggregate(list).cur
          : aggregate(list).base,
  };
  c.peakOn = (id) =>
    _simPeak && !multi && (hl ? hl === id : id === "__current__" && c.curShow);
  // La línea del presupuesto es la del presupuesto elegido: el Excel o, con un escenario como presupuesto (estrella), ese escenario. El del Excel pasa entonces a ser un escenario
  // más (ver syncExcelScenario) y se dibuja si está marcado en «Comparar».
  c.excelA = baseScenario() ? a.base : excelCurveOf(rs);
  c.excelPer = multi
    ? perCamp.map((x) => ({
        c: x.c,
        arr: baseScenario()
          ? x.agg.base
          : excelCurveOf(rs.filter((r) => r.campaign === x.c)),
      }))
    : [];
  simAxisModel(c);
}

// Eje de semanas: desde donde empieza la cosecha hasta donde termina (cruzando el cambio de año), igual que el Excel, con la ventana calculada sobre TODO lo que se muestra (base,
// escenarios y Wish List aunque su línea esté apagada) para que no «salte» al editar una poda o encender el Wish.
function simAxisModel(c) {
  const {
    a,
    camps,
    multi,
    perCamp,
    wm,
    excelA,
    excelPer,
    savedAgg,
    savedPer,
    curShow,
    pendCamps,
  } = c;
  const wishWin =
    wm && wm.hasWish
      ? multi
        ? wm.c.byCamp.map((x) => x.c.tot.wish)
        : [wm.view.tot.wish]
      : [];
  c.axis = weekAxis(
    weekWindow(
      multi
        ? [
            ...excelPer.map((x) => x.arr),
            ...savedPer.flatMap((x) => x.per.map((p) => p.agg.cur)),
            ...(curShow
              ? perCamp.filter((x) => pendCamps.has(x.c)).map((x) => x.agg.cur)
              : []),
            ...wishWin,
          ]
        : [
            excelA,
            ...wishWin,
            ...savedAgg.map((x) => x.agg.cur),
            ...(curShow ? [a.cur] : []),
          ],
    ),
    camps,
  );
  if (wm && !multi) wm.view.axis = c.axis; // la brecha del Wish usa el mismo rango de semanas que el gráfico
  c.rot = c.axis.rot;
  c.showWishLine = !!(wm && wm.hasWish);
}

// Tarjetas de arriba (kg del presupuesto y del escenario, hectáreas, t/ha) y rótulos del filtro y del eje.
function renderSimKpis(c) {
  const { a, camps, multi, fAgg, fScen, axis } = c;
  // Todo lo interno (aggregate/curveForRow/overrides) trabaja en kg, y los totales se muestran tal cual (sin convertir). Solo la productividad sigue en t/ha, la unidad del Excel.
  const bt = a.base.reduce((x, y) => x + y, 0);
  const ct = a.cur.reduce((x, y) => x + y, 0);
  const ctShown = fAgg ? fAgg.agg.cur.reduce((x, y) => x + y, 0) : ct;
  $("kBase").textContent = fmt(bt);
  if ($("kBaseDot")) $("kBaseDot").style.background = baseColor();
  const bsc = baseScenario();
  if ($("kBaseSub"))
    $("kBaseSub").textContent =
      (multi ? `kg · suma de ${camps.length} campañas` : "kg") +
      (bsc ? ` · ${bsc.name}` : "");
  $("kScen").textContent = fmt(ctShown);
  $("kDelta").textContent =
    `${fmtDeltaPct(bt ? 100 * (ctShown / bt - 1) : 0)} vs presupuesto`;
  if ($("kScenName"))
    $("kScenName").textContent = fScen ? fScen.name : "Escenario";
  // La misma plantación cuenta una vez en CADA campaña: sumar varias daría «hectáreas-campaña» (ej. 20.075 ha en 9 campañas cuando el predio real tiene unas 2.900). Con varias se muestra
  // el promedio por campaña; la productividad (kg totales ÷ ha totales) sí es un promedio ponderado válido.
  $("kHa").textContent = fHa(multi ? a.ha / camps.length : a.ha);
  if ($("kHaSub"))
    $("kHaSub").textContent = multi
      ? `ha · promedio de ${camps.length} campañas`
      : "ha";
  $("kTHa").textContent = a.ha ? f1(ct / a.ha / 1000) : "—";
  if ($("kTHaSub"))
    $("kTHaSub").textContent = multi ? "t/ha · promedio ponderado" : "t/ha";
  $("filterTag").textContent =
    ESCENARIO_FILTER_FIELDS.map((f) => [...getFilterValue(f.id)])
      .filter((sel) => sel.length)
      .map((sel) => sel.join("/"))
      .join(" · ") || "Todos";
  if ($("axisTag")) $("axisTag").textContent = axis.text;
}

// Qué vista se dibuja y en qué modo. Las vistas de una sola campaña no sirven con varias; las del Wish necesitan la hoja «Wish List» (y la de ingreso, precios); sin bloques en la
// selección no hay nada que comparar. Si la elegida no está disponible se dibuja la línea.
function simViewModel(c) {
  const { wm, multi } = c;
  const noWish = !(wm && wm.hasWish);
  c.noPrice = !wishHasAnyPrice();
  c.why = (v) => {
    if (multi && SIM_VIEWS_ONE_CAMP.includes(v))
      return "elige una sola campaña para usar esta vista";
    if (!wm && ["fill", "group", "compare"].includes(v))
      return "no hay bloques en esta selección";
    if (noWish && (v === "fill" || v === "group"))
      return "el presupuesto no trae la hoja Wish List";
    return null;
  };
  c.fallbackWhy = c.why(_simView);
  c.view = c.fallbackWhy ? "line" : _simView;
  c.diffMode = _simDiffMode === "usd" && !c.noPrice && wm ? "usd" : "kg";
  c.monthMode = c.view === "month" ? _simMonthMode : "kg";
  // Sin matriz de poda el año caliente no cambia nada: no hay qué comparar. «Neutral y caliente» solo se dibuja en la línea semanal de una campaña; en las demás vistas vale «Según el Editor».
  c.yearMode =
    !podaMatrixLoaded() ||
    (_simYear === "ambos" && !(c.view === "line" && !multi))
      ? "editor"
      : _simYear;
  // «Diferencia vs Wish» del apilado: mismo límite que la línea del Wish (solo la campaña que lo trae) y solo agrupando por breeder, condición o ambos (el Wish no está definido por variedad ni módulo).
  c.stackWhy = noWish
    ? "el presupuesto no trae la hoja Wish List"
    : c.camps[0] !== SIM_WISH_LINE_CAMP
      ? `el Wish List solo está en la campaña ${SIM_WISH_LINE_CAMP}`
      : ["variety", "module"].includes(_simStackBy)
        ? "el Wish no está definido por variedad ni módulo: agrupa por breeder o condición"
        : null;
  // «Diferencia vs escenario» del apilado: necesita algo que comparar (un escenario guardado o ajustes sin guardar) y una sola campaña (el apilado ya es de una campaña).
  c.stackScenWhy =
    !state.scenarios.length && !pendingAdjustmentKeys().length
      ? "guarda un escenario o haz ajustes en el Editor"
      : null;
  c.stackMode =
    c.view === "stack"
      ? _simStackMode === "wish" && !c.stackWhy
        ? "wish"
        : _simStackMode === "scen" && !c.stackScenWhy
          ? "scen"
          : "kg"
      : "kg";
  c.groupBy = { condition: "cond", licCond: "licCond" }[_simStackBy] || "lic";
  c.emptyText = rows.length
    ? null
    : "Aún no hay presupuesto cargado para ver la curva de cosecha.";
  c.monthGroups = weekMonthGroups(c.axis.win); // meses del eje en su orden (de donde empieza la cosecha a donde termina)
  c.byMonth = (arr) => sumByGroups(arr, c.monthGroups);
  c.common = {
    breakAt: c.axis.breakAt,
    unit: "kg",
    decimals: 0,
    xRotate: -35,
    zoom: true,
    emptyText: c.emptyText,
    legendPos: "bottom",
  };
}

// Pone cada botón de la barra en su estado: activo (on + aria-pressed) o no.
function simToggleButtons(selector, dataKey, activeValue) {
  document.querySelectorAll(selector).forEach((b) => {
    b.classList.toggle("on", b.dataset[dataKey] === activeValue);
    b.setAttribute(
      "aria-pressed",
      b.dataset[dataKey] === activeValue ? "true" : "false",
    );
  });
}

// Barras y botones del gráfico según la vista: la de campaña, la de «Diferencia» (qué comparar e indicadores; sin precios, el modo «Precio» no está disponible), la de «Kg por mes»,
// los botones de vista, «Agrupar por» y el texto de ayuda.
function renderSimControls(c) {
  const {
    wm,
    multi,
    savedAgg,
    view,
    diffMode,
    monthMode,
    stackMode,
    stackWhy,
    stackScenWhy,
    noPrice,
    why,
    fallbackWhy,
  } = c;
  updateHighlightTag();
  if (multi && $("highlightTag")) $("highlightTag").style.display = "none"; // el resaltado no aplica con varias campañas
  if ($("simDiffBar")) {
    $("simDiffBar").hidden = view !== "diff";
    document.querySelectorAll("[data-diffmode]").forEach((b) => {
      const usdOff = b.dataset.diffmode === "usd" && (noPrice || !wm);
      b.disabled = usdOff;
      b.title = usdOff
        ? "Ingresa precios en la pestaña «Precios» para comparar el ingreso"
        : "";
    });
    simToggleButtons("[data-diffmode]", "diffmode", diffMode);
    if (view === "diff") renderDiffKpis(wm, savedAgg);
  }
  if ($("simMonthBar")) {
    $("simMonthBar").hidden = view !== "month";
    simToggleButtons("[data-monthmode]", "monthmode", monthMode);
    if ($("simMonthKpis")) {
      if (monthMode === "diff") renderDiffKpis(wm, savedAgg, "simMonthKpis");
      else $("simMonthKpis").innerHTML = "";
    }
  }
  if ($("simStackBar")) {
    $("simStackBar").hidden = view !== "stack";
    document.querySelectorAll('[data-stackmode="wish"]').forEach((b) => {
      b.disabled = !!stackWhy;
      b.title = stackWhy ? `Diferencia vs Wish — ${stackWhy}` : b.dataset.title;
    });
    document.querySelectorAll('[data-stackmode="scen"]').forEach((b) => {
      b.disabled = !!stackScenWhy;
      b.title = stackScenWhy
        ? `Diferencia vs escenario — ${stackScenWhy}`
        : b.dataset.title;
    });
    simToggleButtons("[data-stackmode]", "stackmode", stackMode);
  }
  document.querySelectorAll("[data-simview]").forEach((btn) => {
    const v = btn.dataset.simview;
    const reason = why(v);
    btn.classList.toggle("on", v === view);
    btn.setAttribute("aria-pressed", v === view ? "true" : "false");
    btn.disabled = !!reason;
    btn.title = reason
      ? `${btn.dataset.simtitle} — ${reason}`
      : btn.dataset.simtitle;
  });
  // «Agrupar por»: lo usan el apilado, la cobertura por grupo (solo breeder, condición o ambos: el Wish no está definido por variedad ni módulo) y el «Aporte por…» de abajo.
  const sb = $("simStackBy");
  const inGroup = view === "group";
  if (sb) {
    [...sb.options].forEach((o) => {
      o.hidden = inGroup && (o.value === "variety" || o.value === "module");
      o.disabled = o.hidden;
    });
    sb.value =
      inGroup && (_simStackBy === "variety" || _simStackBy === "module")
        ? "licenciatario"
        : _simStackBy;
  }
  _simViewShown = view;
  if ($("axisTag") && c.yearMode !== "editor")
    $("axisTag").textContent += SIM_YEAR_TAG[c.yearMode]; // renderSimKpis acaba de escribirlo: aquí se le suma el año
  simGroupByRefresh();
  const lineOnly = $("wishShowPriceBox"); // opción propia de la línea semanal: el precio
  if (lineOnly) lineOnly.hidden = !(view === "line" && !multi && !noPrice);
  if ($("simViewHelp")) {
    const stackWord =
      SIM_STACK_LABEL[
        inGroup && (_simStackBy === "variety" || _simStackBy === "module")
          ? "licenciatario"
          : _simStackBy
      ];
    if ($("simViewHelpBtn"))
      $("simViewHelpBtn").classList.toggle("warn", !!fallbackWhy); // la vista pedida no está disponible: el ícono se pone ámbar
    $("simViewHelp").textContent = fallbackWhy
      ? `Esta vista no está disponible ahora (${fallbackWhy}): se muestra la línea semanal.`
      : (
          (view === "month" && monthMode === "diff"
            ? SIM_MONTH_DIFF_HELP
            : view === "stack" && stackMode === "wish"
              ? SIM_STACK_WISH_HELP
              : view === "stack" && stackMode === "scen"
                ? SIM_STACK_SCEN_HELP
                : SIM_VIEW_HELP[view]) || ""
        ).replace(
          "cada grupo",
          view === "stack" || inGroup ? `cada ${stackWord}` : "cada grupo",
        ) + (podaMatrixLoaded() ? SIM_YEAR_HELP : "");
  }
}

// Si hay un escenario «resaltado» (state.highlightScenario), ese se ve grueso y opaco y el resto se atenúa: así se compara visualmente uno a la vez sin ocultar a los demás.
function simHighlight(hl, id, baseWidth) {
  if (!hl) return { width: baseWidth, opacity: 1, z: 2 };
  if (hl === id) return { width: baseWidth + 1, opacity: 1, z: 5 };
  return { width: Math.max(1, baseWidth - 1), opacity: 0.2, z: 1 };
}

// Líneas de la curva semanal. Varias campañas: una línea del Presupuesto por campaña (la 26/27 como «Ajuste Sept.»), y con pocas (hasta 4) también la del Wish List de 27/28 y la de
// cada escenario guardado marcado en las campañas que modifica; trazo distinto por campaña (el nombre dice de cuál es); con más solo las del presupuesto, cada una con el color de su
// campaña. Una sola: el presupuesto de la campaña (o el escenario elegido como presupuesto), el escenario actual (solo con ajustes sin guardar), los guardados marcados y el Wish de 27/28.
// Selector «Tipo de año»: 'editor' dibuja lo de siempre (con el tipo de año que cada campaña tenga rotulado en el Editor); neutral y caliente calculan todo el panel en ese año (renderSim),
// así que sus curvas ya vienen en él (yi null) y solo falta rotular la línea; «Neutral y caliente» (solo línea de una campaña) recalcula cada línea en los dos años, el caliente punteado.
// yi es el índice de PODA_YEAR_TYPES (1 neutral, 2 caliente); no se usa PODA_YEAR_TYPE porque matrizPoda.js se carga después de este archivo.
const SIM_YEAR_LINES = {
  editor: [{ yi: null, suffix: "" }],
  neutral: [{ yi: null, suffix: " · año neutral" }],
  caliente: [{ yi: null, suffix: " · año caliente" }],
  ambos: [
    { yi: 1, suffix: " · neutral" },
    { yi: 2, suffix: " · caliente", dash: "dash" },
  ],
};
const SIM_YEAR_TAG = {
  neutral: " · año neutral",
  caliente: " · año caliente",
  ambos: " · año neutral y caliente",
};

// Curvas de la línea semanal (presupuesto, escenario actual y guardados) en el tipo de año `yi`; null = las ya calculadas con el del Editor.
function simLineCurves(c, yi) {
  if (yi == null)
    return {
      base: c.excelA,
      cur: c.a.cur,
      saved: c.savedAgg.map((x) => x.agg.cur),
    };
  const ofScenario = (overrides) => (r) =>
    curveForRow(r, overrides[rowKey(r)] || {});
  return podaConTipoDeAnio(yi, () => ({
    base: simCurveSum(
      c.rs,
      baseScenario() ? ofScenario(baseOverrides()) : excelCurveInYear,
    ),
    cur: simCurveSum(c.rs, ofScenario(state.overrides)),
    saved: c.savedAgg.map((x) =>
      ForecastEscenario.es(x.s)
        ? x.agg.cur // el Forecast no depende del tipo de año: trae sus toneladas tal cual
        : simCurveSum(c.rs, ofScenario(x.s.overrides || {})),
    ),
  }));
}

function simLineSeries(c) {
  const {
    camps,
    multi,
    wm,
    hl,
    colorOf,
    excelPer,
    savedAgg,
    savedPer,
    curShow,
    curName,
    curColor,
    edScen,
    diffRef,
    pendCamps,
    perCamp,
    peakOn,
    rot,
    showWishLine,
    baseOn,
  } = c;
  const tr = [];
  if (multi) {
    const few = camps.length <= SIM_MULTI_REF_MAX;
    (baseOn ? excelPer : []).forEach((x) =>
      tr.push({
        name: baseScenario()
          ? `${baseLabelFor(x.c)} ${x.c}`
          : excelLabelFor(x.c),
        data: rot(x.arr),
        width: 2.5,
        markers: false,
        color: few || baseScenario() ? baseColorFor(x.c) : colorOf[x.c],
        z: 3,
      }),
    );
    if (few) {
      if (curShow)
        perCamp
          .filter((x) => pendCamps.has(x.c))
          .forEach((x) =>
            tr.push({
              name: `${curName} ${x.c}`,
              data: rot(x.agg.cur),
              width: 2.5,
              markers: false,
              color: curColor,
              z: 3,
            }),
          );
      savedPer.forEach(({ s, per }) =>
        per.forEach((p) =>
          tr.push({
            name: `${s.name} ${p.c}`,
            data: rot(p.agg.cur),
            width: 2,
            markers: false,
            color: s.color || EVERGREEN_PALETTE[1],
            opacity: curShow && edScen && s.id === edScen.id ? 0.4 : 1,
            z: 2,
          }),
        ),
      );
      if (showWishLine)
        wm.c.byCamp
          .filter((x) => x.camp === SIM_WISH_LINE_CAMP)
          .forEach((x) => {
            tr.push({
              name: `Wish List ${x.camp}`,
              data: rot(x.c.tot.wish),
              width: 3,
              markers: false,
              color: WISH_COLOR,
              dash: "dash",
              z: 4,
            });
          });
    }
    return tr;
  }
  if (
    typeof Versiones !== "undefined" &&
    Versiones.soloCortesActivo(camps)
  ) {
    const solo = Versiones.seriesLinea(camps, rot, _simPeak);
    wishPriceLines(rot, wm ? wm.c.conds : []).forEach((s) => solo.push(s));
    return solo;
  }
  SIM_YEAR_LINES[c.yearMode].forEach(({ yi, suffix, dash }, k) => {
    const cv = simLineCurves(c, yi),
      first = !k; // con «Ambos», el pico se marca solo en las líneas del año neutral
    if (baseOn)
      tr.push({
        name:
          (camps.length === 1 ? baseLabelFor(camps[0]) : baseLabel()) + suffix,
        data: rot(cv.base),
        width: 2.5,
        markers: false,
        color: camps.length === 1 ? baseColorFor(camps[0]) : baseColor(),
        z: 1,
        dash,
        markPeak: first && _simPeak,
      });
    if (curShow) {
      const p = simHighlight(hl, "__current__", 3);
      tr.push({
        name: curName + suffix,
        data: rot(cv.cur),
        width: p.width,
        markers: false,
        color: curColor,
        opacity: p.opacity,
        z: Math.max(p.z, 3),
        dash,
        markPeak: first && peakOn("__current__"),
      });
    }
    savedAgg.forEach(({ s }, j) => {
      const p = simHighlight(hl, s.id, 2);
      // Mientras se modifica ESTE escenario y ya hay cambios, su versión guardada queda atenuada (es el «antes»; la línea fuerte es la que se está editando).
      const antes = curShow && edScen && s.id === edScen.id;
      const isRef = diffRef.s && diffRef.s.id === s.id; // la base elegida en «Comparar» se dibuja un punto más gruesa y lo dice su nombre
      tr.push({
        name: (isRef ? `${s.name} (base)` : s.name) + suffix,
        data: rot(cv.saved[j]),
        width: p.width + (isRef ? 1 : 0),
        markers: false,
        color: s.color || EVERGREEN_PALETTE[1],
        opacity: antes ? Math.min(p.opacity, 0.4) : p.opacity,
        z: p.z,
        dash,
        markPeak: first && peakOn(s.id),
      });
    });
  });
  if (showWishLine && camps[0] === SIM_WISH_LINE_CAMP)
    tr.push({
      name: `Wish List ${camps[0]}`,
      data: rot(wm.view.tot.wish),
      width: 3,
      markers: false,
      color: WISH_COLOR,
      dash: "dash",
      z: 4,
    });
  if (typeof Versiones !== "undefined" && Versiones.seriesLinea) {
    Versiones.seriesLinea(camps, rot, false).forEach((s) => tr.push(s));
  }
  wishPriceLines(rot, wm ? wm.c.conds : []).forEach((s) => tr.push(s));
  return tr;
}

const SIM_NOTHING_MARKED =
  "No hay nada marcado en «Comparar»: marca el presupuesto o un escenario para verlo aquí.";

function simDrawLine(c) {
  const series = simLineSeries(c);
  renderDynamicChart("mainChart", {
    type: "line",
    categories: c.axis.labels,
    series,
    yAxisLabel: "kg/semana",
    ...c.common,
    emptyText: c.emptyText || (series.length ? null : SIM_NOTHING_MARKED),
    rightAxisLabel: "USD/kg",
    rightUnit: "USD/kg",
  });
}

// Diferencia contra el presupuesto, semana a semana: una barra por escenario (el actual con ajustes sin guardar y cada guardado que se ve), cada una menos la curva de la base.
// La base es la elegida en «Base de la comparación» (barra «Comparar»): el presupuesto o uno de los guardados que se ven; contra ella se miden todas las demás barras y, si la base
// es un escenario, el presupuesto pasa a ser una barra más (si está marcado en «Comparar»).
function simDrawDiff(c) {
  const {
    a,
    camps,
    axis,
    rot,
    curShow,
    multi,
    curName,
    curColor,
    savedAgg,
    diffRef,
    common,
    baseOn,
  } = c;
  if (typeof Versiones !== "undefined" && Versiones.soloCortesActivo(camps)) {
    const vd = Versiones.seriesDif(camps, rot);
    if (vd) {
      return renderDynamicChart("mainChart", {
        type: "bar",
        categories: axis.labels,
        series: vd.series,
        yAxisLabel: `kg/semana vs ${vd.refName}`,
        ...common,
        emptyText:
          common.emptyText ||
          (vd.series.length
            ? null
            : "Selecciona al menos 2 cortes para ver la diferencia semana a semana."),
      });
    }
  }
  const ser = [];
  const refS = diffRef.s ? savedAgg.find((x) => x.s.id === diffRef.s.id) : null;
  const refArr = refS ? refS.agg.cur : a.base;
  if (refS && baseOn)
    ser.push({
      name: baseLabel(),
      data: rot(a.base.map((v, i) => v - refArr[i])),
      color: baseColor(),
      z: 2,
    });
  if (curShow && !multi)
    ser.push({
      name: curName,
      data: rot(a.cur.map((v, i) => v - refArr[i])),
      color: curColor,
      z: 3,
    });
  savedAgg.forEach(({ s, agg }) => {
    if (refS && s.id === refS.s.id) return;
    ser.push({
      name: s.name,
      data: rot(agg.cur.map((v, i) => v - refArr[i])),
      color: s.color || EVERGREEN_PALETTE[1],
      z: 2,
    });
  });
  renderDynamicChart("mainChart", {
    type: "bar",
    categories: axis.labels,
    series: ser,
    yAxisLabel: `kg/semana vs ${refS ? refS.s.name : "presupuesto"}`,
    ...common,
    emptyText: common.emptyText || (ser.length ? null : SIM_NOTHING_MARKED),
  });
}

// «Diferencia» en precio: lo mismo que la de kilos, pero con el ingreso (USD) de cada semana: cada curva menos la de la base elegida en «Base» (el presupuesto o un escenario guardado).
// Las semanas con kg y sin precio quedan vacías (nunca se asume 0). Con un escenario en vista (resaltado, o el actual con ajustes) sale con su nombre; los demás guardados, cada uno su barra.
function simDrawDiffUsd(c) {
  const { wm, axis, rot, savedAgg, diffRef, common, emptyText, baseOn } = c;
  const fo = wishFocusInfo();
  const refS = diffRef.s ? savedAgg.find((x) => x.s.id === diffRef.s.id) : null;
  const refWhich = refS ? refS.s.id : "base";
  const ref = wishWeekRevenue(wm.view, refWhich);
  const curves = [];
  if (refS && baseOn)
    curves.push({ name: baseLabel(), which: "base", color: baseColor(), z: 2 });
  if (fo.kind !== "base" && fo.id !== refWhich)
    curves.push({ name: fo.label, which: "cur", color: fo.color, z: 3 });
  savedAgg.forEach(({ s }) => {
    if (s.id !== refWhich && s.id !== fo.id)
      curves.push({
        name: s.name,
        which: s.id,
        color: s.color || EVERGREEN_PALETTE[1],
        z: 2,
      });
  });
  const ser = curves.map((d) => ({
    name: d.name,
    data: rot(
      wishWeekRevenue(wm.view, d.which).map((v, i) =>
        v == null || ref[i] == null ? null : v - ref[i],
      ),
      true,
    ),
    color: d.color,
    z: d.z,
  }));
  renderDynamicChart("mainChart", {
    type: "bar",
    categories: axis.labels,
    series: ser,
    yAxisLabel: `USD/semana vs ${refS ? refS.s.name : "presupuesto"}`,
    ...common,
    unit: "USD",
    emptyText:
      emptyText ||
      (ser.length
        ? null
        : "Elige uno o más escenarios guardados (o haz ajustes) para ver su diferencia de ingreso contra el presupuesto."),
  });
}

// Apilado: el escenario en vista partido por breeder, condición, variedad o módulo (la suma de las barras es la curva de siempre). Se muestran los 8 grupos con más kg y el resto en «Otros».
function simDrawStack(c) {
  const { rs, axis, rot, stackSrc, stackMode, diffRef, fScen, common, baseOn } =
    c;
  const GREY = "#9aa3af";
  if (stackSrc.kind === "base" && !baseOn) {
    // el apilado sale del presupuesto y está sin marcar en «Comparar»
    renderDynamicChart("mainChart", {
      type: "bar",
      categories: axis.labels,
      series: [],
      ...common,
      emptyText:
        "El presupuesto está sin marcar en «Comparar»: márcalo, o pon un escenario en vista (clic en su nombre) para ver su apilado.",
    });
    return;
  }
  const vsWish = stackMode === "wish";
  const vsScen = stackMode === "scen"; // «Diferencia vs escenario»: el escenario en vista contra la base de la comparación, grupo por grupo
  const sumWeeks = (xs, f) =>
    xs.reduce((acc, x) => acc.map((v, i) => v + f(x)[i]), Array(52).fill(0));
  const keyOf = SIM_GROUP_KEY[_simStackBy];
  const groups = new Map();
  rs.forEach((r) => {
    const k = keyOf(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  });
  // Contra qué se mide: el presupuesto (o el escenario elegido en «Base de la comparación»), como en la vista «Diferencia».
  const refPick = (list) =>
    diffRef.s ? aggregate(list, diffRef.s).cur : aggregate(list).base;
  const refName = diffRef.s ? diffRef.s.name : baseLabel();
  if (
    vsScen &&
    ((stackSrc.kind === "base" && !diffRef.s) ||
      (fScen && diffRef.s && fScen.id === diffRef.s.id))
  ) {
    // el escenario en vista es la propia base: no hay diferencia que dibujar
    renderDynamicChart("mainChart", {
      type: "bar",
      categories: axis.labels,
      series: [],
      ...common,
      emptyText:
        stackSrc.kind === "base"
          ? "Pon un escenario en vista (clic en su nombre) o haz ajustes para ver su diferencia contra la base de la comparación."
          : `«${stackSrc.label}» es la propia base de la comparación: elige otra en «Base de la comparación» o pon otro escenario en vista.`,
    });
    return;
  }
  // El Wish de cada grupo (kg × su curva de wish) no depende del escenario en vista: lo que cambia entre escenarios es lo que se cosecha.
  const grupos = [...groups.entries()].map(([name, list]) => ({
    name,
    cur: stackSrc.pick(list),
    ...(vsWish ? { wish: wishCompute(list).tot.wish } : {}),
    ...(vsScen ? { ref: refPick(list) } : {}),
  }));
  // Lo que la fuente trae fuera de los grupos de Escenarios (bloques que solo tiene el Forecast, p. ej. una variedad que el presupuesto no tiene en esa
  // campaña): va en un grupo aparte para que el apilado sume el total. Con el presupuesto o un escenario propio la resta es cero y no aparece.
  const resta = (u, v) => u.map((x, i) => x - v[i]);
  const fuera = {
    name: "Solo en el Forecast",
    cur: resta(stackSrc.pick(rs), sumWeeks(grupos, (x) => x.cur)),
    ...(vsWish ? { wish: Array(52).fill(0) } : {}),
    ...(vsScen ? { ref: resta(refPick(rs), sumWeeks(grupos, (x) => x.ref)) } : {}),
  };
  if ([...fuera.cur, ...(fuera.ref || [])].some((v) => Math.abs(v) > 0.5))
    grupos.push(fuera);
  const parts = grupos
    .map((x) => ({
      ...x,
      tot: vsScen
        ? x.cur.reduce((u, v, i) => u + Math.abs(v - x.ref[i]), 0)
        : x.cur.reduce((u, v) => u + v, 0),
    }))
    .sort((u, v) => v.tot - u.tot); // en la diferencia, los grupos que más cambian primero
  const top = parts.slice(0, 8),
    rest = parts.slice(8);
  if (rest.length)
    top.push({
      name: `Otros (${rest.length})`,
      cur: sumWeeks(rest, (x) => x.cur),
      ...(vsWish ? { wish: sumWeeks(rest, (x) => x.wish) } : {}),
      ...(vsScen ? { ref: sumWeeks(rest, (x) => x.ref) } : {}),
    });
  const pal = [
    "#0f6a57",
    "#2f6fed",
    "#ff922e",
    "#8051b9",
    "#e83737",
    "#0b9e71",
    "#c8341c",
    "#2b8aa6",
    GREY,
  ];
  const abs = {}; // nombre del grupo -> lo que cosecha y lo que se le compara (wish o base), en el orden del eje (para el globo)
  const ser = top.map((x, i) => {
    const other = vsWish ? x.wish : vsScen ? x.ref : null;
    if (other) abs[x.name] = { cur: rot(x.cur), other: rot(other) };
    return {
      name: x.name,
      data: other
        ? abs[x.name].cur.map((v, k) => v - abs[x.name].other[k])
        : rot(x.cur),
      color: x.name.startsWith("Otros") ? GREY : pal[i % pal.length],
      stack: "tot",
      barMaxWidth: 26,
    };
  });
  const tipExtra = (p) => {
    const t = abs[p.seriesName];
    return t
      ? ` <span style="color:#6d7f78">(${vsScen ? `${escapeHtml(stackSrc.label)} ${fmt(t.cur[p.dataIndex])} · ${escapeHtml(refName)} ${fmt(t.other[p.dataIndex])} kg` : `cosecha ${fmt(t.cur[p.dataIndex])} · wish ${fmt(t.other[p.dataIndex])} kg`})</span>`
      : "";
  };
  renderDynamicChart("mainChart", {
    type: "bar",
    categories: axis.labels,
    series: ser,
    yAxisLabel: vsWish
      ? "kg/semana vs Wish List"
      : vsScen
        ? `kg/semana: ${stackSrc.label} vs ${refName}`
        : "kg/semana",
    ...common,
    ...(vsWish || vsScen ? { tipExtra } : {}),
  });
}

// Diferencia por mes: lo mismo que la vista «Diferencia» (la misma base: el presupuesto o el escenario elegido en «Base») pero sumando las semanas de cada mes.
function simDrawMonthDiff(c) {
  const {
    a,
    camps,
    rot,
    hl,
    curShow,
    curName,
    curColor,
    savedAgg,
    diffRef,
    byMonth,
    monthGroups,
    common,
    emptyText,
    baseOn,
  } = c;
  if (typeof Versiones !== "undefined" && Versiones.soloCortesActivo(camps)) {
    const vm = Versiones.seriesMes(camps, rot, byMonth, true);
    if (vm) {
      const tipExtra = (p) => {
        const t = vm.abs[p.seriesName];
        if (!t) return "";
        const ref = vm.refMes[p.dataIndex],
          pct = ref ? (100 * (t[p.dataIndex] - ref)) / ref : null;
        return ` <span style="color:#6d7f78">(mes: ${fmt(t[p.dataIndex])} kg${pct == null ? "" : ` · ${pct >= 0 ? "+" : ""}${pct.toFixed(1)} %`})</span>`;
      };
      return renderDynamicChart("mainChart", {
        type: "bar",
        categories: monthGroups.map((g) => g.name),
        series: vm.series,
        yAxisLabel: `kg/mes vs ${vm.refName}`,
        ...common,
        breakAt: null,
        xRotate: 0,
        tipExtra,
        emptyText:
          emptyText ||
          (vm.series.length
            ? null
            : "Selecciona al menos 2 cortes para ver su diferencia mensual."),
      });
    }
  }
  const refS = diffRef.s ? savedAgg.find((x) => x.s.id === diffRef.s.id) : null;
  const refMes = byMonth(rot(refS ? refS.agg.cur : a.base));
  const abs = {}; // nombre de la serie -> kilos de cada mes (para el globo)
  const dimIf = (id) => (hl && hl !== id ? { opacity: 0.35 } : {});
  const dm = (name, arr, color, extra) => {
    abs[name] = byMonth(rot(arr));
    return {
      name,
      data: abs[name].map((v, i) => v - refMes[i]),
      color,
      barMaxWidth: 26,
      ...extra,
    };
  };
  const ser = [];
  if (refS && baseOn)
    ser.push(dm(baseLabel(), a.base, baseColor(), dimIf("base")));
  if (curShow) ser.push(dm(curName, a.cur, curColor, dimIf("__current__")));
  savedAgg.forEach(({ s, agg }) => {
    if (!refS || s.id !== refS.s.id)
      ser.push(
        dm(s.name, agg.cur, s.color || EVERGREEN_PALETTE[1], dimIf(s.id)),
      );
  });
  const tipExtra = (p) => {
    const t = abs[p.seriesName];
    if (!t) return "";
    const ref = refMes[p.dataIndex],
      pct = ref ? (100 * (t[p.dataIndex] - ref)) / ref : null;
    return ` <span style="color:#6d7f78">(mes: ${fmt(t[p.dataIndex])} kg${pct == null ? "" : ` · ${pct >= 0 ? "+" : ""}${pct.toFixed(1)} %`})</span>`;
  };
  renderDynamicChart("mainChart", {
    type: "bar",
    categories: monthGroups.map((g) => g.name),
    series: ser,
    yAxisLabel: `kg/mes vs ${refS ? refS.s.name : "presupuesto"}`,
    ...common,
    breakAt: null,
    xRotate: 0,
    tipExtra,
    emptyText:
      emptyText ||
      (ser.length
        ? null
        : "Elige uno o más escenarios guardados (o haz ajustes) para ver su diferencia contra el presupuesto."),
  });
}

// Por mes: base, Wish List (si está encendido), escenario actual y guardados en barras agrupadas. Con un escenario resaltado, las demás barras quedan atenuadas.
function simDrawMonth(c) {
  const {
    a,
    camps,
    wm,
    rot,
    hl,
    excelA,
    savedAgg,
    curShow,
    curName,
    curColor,
    showWishLine,
    byMonth,
    monthGroups,
    common,
    baseOn,
  } = c;
  if (typeof Versiones !== "undefined" && Versiones.soloCortesActivo(camps)) {
    const vm = Versiones.seriesMes(camps, rot, byMonth, false);
    if (vm) {
      return renderDynamicChart("mainChart", {
        type: "bar",
        categories: monthGroups.map((g) => g.name),
        series: vm.series,
        yAxisLabel: "kg/mes",
        ...common,
        breakAt: null,
        xRotate: 0,
        emptyText: common.emptyText || (vm.series.length ? null : SIM_NOTHING_MARKED),
      });
    }
  }
  const mm = (name, arr, color, extra) => ({
    name,
    data: byMonth(rot(arr)),
    color,
    barMaxWidth: 26,
    ...extra,
  });
  const dimIf = (id) => (hl && hl !== id ? { opacity: 0.35 } : {});
  const ser = baseOn
    ? [
        mm(
          camps.length === 1 ? baseLabelFor(camps[0]) : baseLabel(),
          excelA,
          camps.length === 1 ? baseColorFor(camps[0]) : baseColor(),
          dimIf("base"),
        ),
      ]
    : [];
  if (showWishLine && camps[0] === SIM_WISH_LINE_CAMP)
    ser.push(mm(`Wish List ${camps[0]}`, wm.view.tot.wish, WISH_COLOR));
  if (curShow) ser.push(mm(curName, a.cur, curColor, dimIf("__current__")));
  savedAgg.forEach(({ s, agg }) =>
    ser.push(mm(s.name, agg.cur, s.color || EVERGREEN_PALETTE[1], dimIf(s.id))),
  );
  renderDynamicChart("mainChart", {
    type: "bar",
    categories: monthGroups.map((g) => g.name),
    series: ser,
    yAxisLabel: "kg/mes",
    ...common,
    breakAt: null,
    xRotate: 0,
    emptyText: common.emptyText || (ser.length ? null : SIM_NOTHING_MARKED),
  });
}

function simDrawChart(c) {
  const { view, diffMode, monthMode, wm, groupBy } = c;
  if (view === "diff") (diffMode === "usd" ? simDrawDiffUsd : simDrawDiff)(c);
  else if (view === "stack") simDrawStack(c);
  else if (view === "month")
    (monthMode === "diff" ? simDrawMonthDiff : simDrawMonth)(c);
  else if (view === "fill" || view === "group")
    wishRenderView(view, "mainChart", wm.view, wm.rsView, groupBy);
  else if (view === "compare") wishRenderCompareChart("mainChart", wm.c);
  else simDrawLine(c);
}

// Efecto de la semana de poda en los kg (matriz de poda). Solo habla cuando hay una poda movida.
function renderPodaEffectNote(rs) {
  const podaNote = $("podaEffectNote");
  if (!podaNote) return;
  const moved = rs.filter((r) => {
    const o = state.overrides[rowKey(r)] || {};
    return !yieldTyped(r, o) && podaKgRatio(r, o).kind !== "igual";
  }); // poda movida o tipo de año distinto del neutral
  if (!moved.length) {
    podaNote.style.display = "none";
    podaNote.textContent = "";
  } else if (!podaMatrixLoaded()) {
    podaNote.className = "note info";
    podaNote.style.display = "";
    podaNote.textContent = `Hay ${moved.length} bloque${moved.length === 1 ? "" : "s"} con la poda movida o con otro tipo de año, pero no hay matriz de poda cargada (se lee de la base del servidor: «Recargar» en «Carga de Datos»): sus kg solo cambian de semana, no de cantidad.`;
  } else {
    const pd = podaKgDelta(rs);
    const sg = (n) => `${n > 0 ? "+" : "−"}${fmt(Math.abs(n))}`;
    const parts = [];
    const yk = podaYearKg(rs);
    if (yk.n)
      parts.push(
        `Tipo de año (${podaYearSummary()}): ${yk.n} bloque${yk.n === 1 ? "" : "s"} ${yk.n === 1 ? "cambia" : "cambian"} ${sg(yk.dKg)} kg frente al presupuesto, que está hecho con año neutral (columna «kg/plt calc.» del Editor).`,
      );
    if (pd.moved)
      parts.push(
        `Efecto de la semana de poda (matriz de poda, según el tipo de año de cada campaña): ${pd.moved} bloque${pd.moved === 1 ? "" : "s"} ${pd.moved === 1 ? "cambia" : "cambian"} ${sg(pd.dKg)} kg (columna «kg/plt calc.» del Editor).`,
      );
    if (pd.sin.size) {
      const items = [...pd.sin.entries()].sort((a, b) => b[1] - a[1]);
      parts.push(
        `Poda movida sin factor en la matriz (sus kg no cambian): ${items
          .slice(0, 4)
          .map(([v, kg]) => `${v} (${fmt(kg)} kg)`)
          .join(" · ")}${items.length > 4 ? " …" : ""}.`,
      );
    }
    podaNote.className = `note ${pd.sin.size ? "warn" : "info"}`;
    podaNote.style.display = parts.length ? "" : "none";
    podaNote.textContent = parts.join(" ");
  }
}

// Los avisos sobre la curva van recogidos en un solo «Avisos (n)» para no robar altura al gráfico.
function renderSimNotesBadge(wm) {
  const noteIds = [
    "podaCoverageNote",
    "missingDataNote",
    "sustitutoDataNote",
    "lejanaDataNote",
    "edicionPodaDataNote",
    "podaEffectNote",
    "executionCurveNote",
    "multiCampaignNote",
  ];
  const nNotes =
    noteIds.filter((id) => {
      const el = $(id);
      return el && el.style.display !== "none" && el.textContent;
    }).length + wishRenderNotes(wm);
  if (!$("simNotesWrap")) return;
  // Ícono ⓘ de avisos junto al título: oculto sin avisos; con contador y en ámbar si alguno es de cuidado (nota «warn»).
  $("simNotesWrap").hidden = !nNotes;
  $("simNotesCount").textContent = nNotes || "";
  $("simNotesTitle").textContent = `Avisos (${nNotes})`;
  const anyWarn = [...$("simNotes").querySelectorAll(".note.warn")].some(
    (n) => n.style.display !== "none" && n.textContent.trim(),
  );
  $("simNotesBtn").classList.toggle("warn", anyWarn);
  if (!nNotes) infoCloseAll();
}

// Lo que el clic en una línea o barra necesita: nombre de cada serie → escenario (clic = ponerlo en vista; en el presupuesto, quitarlo).
function simRememberSeriesIds(c) {
  const { multi, camps, curName, applying } = c;
  _simSeriesIds = new Map();
  if (!multi) {
    _simSeriesIds.set(baseLabel(), "");
    _simSeriesIds.set(baseLabelFor(camps[0]), "");
    _simSeriesIds.set(curName, "__current__");
    applying.forEach((sc) => {
      _simSeriesIds.set(sc.name, sc.id);
      _simSeriesIds.set(`${sc.name} (base)`, sc.id);
    });
  }
}

// Curva semanal y todo lo que la acompaña (avisos, tarjetas, barras, consolidado). Cada paso lee lo que el anterior dejó en `c`; el orden importa: los avisos de datos se leen antes
// de que los guardados reescriban las marcas de las filas.
// Con «Tipo de año» en neutral o caliente (y la matriz cargada), todo el panel de curvas (gráfico, tarjetas, consolidado, aporte y Wish) se calcula en ese año (podaConTipoDeAnio); el
// Gantt de poda y el Editor siguen con el tipo de año rotulado en cada campaña. «Neutral y caliente» no cambia el cálculo: lo dibuja la línea semanal (simLineSeries).
// Índice del tipo de año que fuerza el selector «Tipo de año» (1 neutral, 2 caliente); null = el rotulado en el Editor (también con «Neutral y caliente», que solo cambia el dibujo de la línea).
function simYearForced() {
  return podaMatrixLoaded()
    ? ({ neutral: 1, caliente: 2 }[_simYear] ?? null)
    : null;
}
function renderSim() {
  const yi = simYearForced();
  if (yi == null) renderSimPanel();
  else podaConTipoDeAnio(yi, renderSimPanel);
  if (typeof renderGanttEdit === "function") renderGanttEdit(); // pestaña «Gantt de poda» de este mismo panel (gantt.js): se repinta con cada cambio; no hace nada si no está a la vista
  refreshSidebarStatus();
}

function renderSimPanel() {
  const c = simBaseModel();
  const { rs, camps, multi, perCamp } = c;
  renderSimDataNotes(rs);
  simWishModel(c);
  renderExecutionNote(multi);
  simScenarioModel(c);
  renderSimKpis(c);
  simViewModel(c);
  renderSimControls(c);
  simDrawChart(c);

  renderMultiCampaign(
    multi,
    camps,
    multi ? perCamp : camps.map((x) => ({ c: x, agg: c.a })),
    multi ? c.colorOf : campaignColorMap(camps),
    rs,
  );
  renderSimSource({
    view: c.view,
    diffMode: c.diffMode,
    multi,
    camps,
    wm: c.wm,
    fScen: c.fScen,
    curShow: c.curShow,
    curName: c.curName,
    curColor: c.curColor,
    edScen: c.edScen,
    diffRef: c.diffRef,
    stackSrc: c.stackSrc,
    applying: c.applying,
    camp1: camps[0],
  });
  _simCtl = {
    view: c.view,
    yearMode: c.yearMode,
    diffMode: c.diffMode,
    monthMode: c.monthMode,
    stackMode: c.stackMode,
    focusId: c.focusId,
    curShow: c.curShow,
    curName: c.curName,
    baseOn: c.baseOn,
    saved: c.applying,
    multi,
    camps,
  };
  simCmpBarSync();
  simRememberSeriesIds(c);
  simBindChartClick();

  // Consolidado: con varias campañas se detalla UNA (la del selector de arriba de las pestañas; _weekDetailCamp ya se resolvió al empezar).
  if (multi) {
    const x = perCamp.find((p) => p.c === _weekDetailCamp) || perCamp[0];
    if ($("weekDetailCamp"))
      $("weekDetailCamp").innerHTML = camps
        .map(
          (k) =>
            `<option${k === x.c ? " selected" : ""}>${escapeHtml(k)}</option>`,
        )
        .join("");
  }
  if ($("weekDetailPick"))
    $("weekDetailPick").style.display = multi ? "" : "none";
  renderWeekDetail(c.axis, c.wm); // misma ventana de semanas que el gráfico
  wishRenderSections(c.wm, multi);
  renderAporte(rs, c.wm); // «Aporte por …» (en el Consolidado)
  renderPodaEffectNote(rs);
  renderSimNotesBadge(c.wm);
}

// Campañas a la vista. Cada campaña es una temporada distinta (mayo → abril del año siguiente), así que sus semanas NO se pueden apilar en un mismo eje: con más de una, la curva,
// el pico y el detalle semanal se calculan campaña por campaña (perCamp). Solo lo que sí se puede sumar entre campañas (kg totales, Δ %, productividad ponderada) se suma.
function simBaseModel() {
  const rs = filteredRows();
  const a = aggregate(rs);
  const camps = uniq(rs.map((r) => r.campaign)).sort(
    (x, y) => campaignOrder(x) - campaignOrder(y),
  );
  const multi = camps.length > 1;
  const perCamp = multi
    ? camps.map((k) => ({
        c: k,
        agg: aggregate(rs.filter((r) => r.campaign === k)),
      }))
    : null;
  // Con varias campañas, el detalle semanal y la brecha del Wish muestran UNA (la del selector; por defecto la campaña real de hoy si está entre las elegidas, o la más cercana anterior).
  if (multi && !camps.includes(_weekDetailCamp))
    _weekDetailCamp = closestAvailableCampaign(camps, currentCampaignLabel());
  return {
    rs,
    a,
    camps,
    multi,
    perCamp,
    colorOf: multi ? campaignColorMap(camps) : null,
  };
}

// Campaña cuyo detalle semanal se muestra cuando hay varias campañas a la vista (ver renderSim).
let _weekDetailCamp = null;

// Consolidado (antes «Detalle semanal»): semana a semana de la campaña a la vista, con una columna de kg por cada curva elegida en «Comparar»
// (presupuesto, escenario actual y guardados), su diferencia contra la curva de referencia, el Wish con la brecha de cada escenario (la curva
// menos el wish) y, con precios, el precio de cada condición y el ingreso de cada curva (* = a alguna condición con kg le falta el precio). La última
// fila suma la ventana de semanas mostrada. Es la misma selección y la misma referencia de «Brecha y comparación» (wishCmpRef, wishlist.js).
function renderWeekDetail(axis, wm) {
  const head = $("weekHead"),
    bodyEl = $("weekBody");
  if (!head || !bodyEl) return;
  if (!wm) {
    head.innerHTML = "";
    bodyEl.innerHTML = "";
    if ($("consNote")) $("consNote").textContent = "";
    return;
  }
  const v = wm.view,
    hasWish = !!wm.hasWish,
    hasPrice = wishHasAnyPrice();
  const { vis, ref } = wishCmpRef(wm.c, wishCmpOpts());
  const others = vis.filter((d) => d.which !== ref.which);
  const scen = vis.filter((d) => d.kind !== "base"); // la brecha contra el wish es de los escenarios (el base nunca estuvo ahí)
  const arr = (d) => wishArr(v, d.which);
  const refArr = wishArr(v, ref.which);
  const dot = (d) =>
    `<span class="wish-dot" style="background:${d.color}"></span>`;
  const nm = (d) => `${dot(d)}${escapeHtml(d.label)}`;
  if ($("consNote"))
    $("consNote").textContent =
      `Δ = curva − referencia.${hasWish ? " Brecha = escenario − Wish List." : ""}`;
  head.innerHTML =
    `<tr><th>Semana</th><th>Mes</th>${vis.map((d) => `<th>${nm(d)} kg</th>`).join("")}${others.map((d) => `<th title="${escapeHtml(d.label)} − ${escapeHtml(ref.label)}">Δ ${nm(d)}</th>`).join("")}` +
    (hasWish
      ? `<th>Wish kg</th>${scen.map((d) => `<th title="${escapeHtml(d.label)} − Wish List">Brecha ${nm(d)}</th>`).join("")}`
      : "") +
    (hasPrice
      ? `<th>Precio Conv.</th><th>Precio Org.</th>${vis.map((d) => `<th>Ingreso ${nm(d)}</th>`).join("")}`
      : "") +
    "</tr>";
  const sg = (n) => {
    const k = Math.round(n) || 0;
    return `${k > 0 ? "+" : ""}${fmt(k)}`;
  }; // sin «-0»
  const cls = (n) =>
    (Math.round(n) || 0) < 0
      ? "gap-neg"
      : (Math.round(n) || 0) > 0
        ? "gap-pos"
        : "";
  const tot = {
    kg: vis.map(() => 0),
    d: others.map(() => 0),
    wish: 0,
    gap: scen.map(() => 0),
    rev: vis.map(() => 0),
    revPart: vis.map(() => false),
  };
  const rowsHtml = axis.win.idx
    .map((i) => {
      const kg = vis.map((d) => arr(d)[i]);
      kg.forEach((x, k) => {
        tot.kg[k] += x;
      });
      let cells =
        `<td>S${weeks[i]}</td><td>${months[i]}</td>` +
        kg.map((x) => `<td>${fmt(x)}</td>`).join("");
      others.forEach((d, k) => {
        const x = arr(d)[i] - refArr[i];
        tot.d[k] += x;
        cells += `<td class="${cls(x)}">${sg(x)}</td>`;
      });
      if (hasWish) {
        const wish = v.tot.wish[i];
        tot.wish += wish;
        cells += `<td>${fmt(wish)}</td>`;
        scen.forEach((d, k) => {
          const g = arr(d)[i] - wish;
          tot.gap[k] += g;
          cells += `<td class="${cls(g)}">${sg(g)}</td>`;
        });
      }
      if (hasPrice) {
        const pc = WISH_PRICES.convencional[i],
          po = WISH_PRICES.organico[i];
        cells += `<td>${pc == null ? "—" : pc.toFixed(2)}</td><td>${po == null ? "—" : po.toFixed(2)}</td>`;
        vis.forEach((d, k) => {
          const inc = wishWeekIncome(v, i, d.which);
          tot.rev[k] += inc.rev;
          if (inc.missing) tot.revPart[k] = true;
          cells += `<td>${inc.missing ? (inc.rev ? `${fmt(inc.rev)}*` : "—") : fmt(inc.rev)}</td>`;
        });
      }
      return `<tr>${cells}</tr>`;
    })
    .join("");
  const refTot = vis.findIndex((d) => d.which === ref.which);
  const pct = (k) =>
    tot.kg[refTot]
      ? ` (${fmtDeltaPct((100 * tot.d[k]) / tot.kg[refTot])})`
      : "";
  let foot = `<td>Total</td><td></td>${tot.kg.map((x) => `<td>${fmt(x)}</td>`).join("")}`;
  foot += others
    .map((d, k) => `<td class="${cls(tot.d[k])}">${sg(tot.d[k])}${pct(k)}</td>`)
    .join("");
  if (hasWish)
    foot += `<td>${fmt(tot.wish)}</td>${scen.map((d, k) => `<td class="${cls(tot.gap[k])}">${sg(tot.gap[k])}</td>`).join("")}`;
  if (hasPrice)
    foot += `<td></td><td></td>${vis.map((d, k) => `<td>${fmt(tot.rev[k])}${tot.revPart[k] ? "*" : ""}</td>`).join("")}`;
  bodyEl.innerHTML =
    rowsHtml + (axis.win.idx.length ? `<tr class="tot">${foot}</tr>` : "");
}

// «Aporte por …» (dentro del Consolidado): lo que aporta cada módulo, breeder, condición o variedad (el de «Agrupar por») a cada curva elegida en
// «Comparar», con su diferencia contra la referencia. Gráfico de barras agrupadas con los mayores y una tabla con los mismos más «Resto» y «Total»:
// la suma de cada curva es su total de kg (igual al de la tabla de comparación). Con muchas curvas el gráfico muestra menos grupos.
function renderAporte(rs, wm) {
  const modKey = SIM_GROUP_KEY[_simStackBy];
  if ($("moduleByLabel"))
    $("moduleByLabel").textContent = SIM_STACK_LABEL[_simStackBy];
  const tbl = $("aporteTable");
  if (!wm) {
    renderDynamicChart("moduleChart", {
      type: "bar",
      horizontal: true,
      categories: [],
      series: [],
      emptyText: rows.length
        ? "Sin bloques para esta selección."
        : "Aún no hay presupuesto cargado para ver el aporte por módulo.",
    });
    if (tbl) tbl.innerHTML = "";
    return;
  }
  const { vis, ref } = wishCmpRef(wm.c, wishCmpOpts());
  const scById = new Map(state.scenarios.map((s) => [s.id, s]));
  const kgOf = (d, r) =>
    d.which === "base"
      ? baseCurveFor(r).reduce((a, b) => a + b, 0)
      : ForecastEscenario.es(scById.get(d.which))
        ? ForecastEscenario.kgDe(r, scById.get(d.which))
        : gridScenarioKg(
          r,
          d.which === "cur"
            ? state.overrides[rowKey(r)] || {}
            : (scById.get(d.which)?.overrides || {})[rowKey(r)] || {},
        );
  const groups = new Map();
  rs.forEach((r) => {
    const k = modKey(r);
    if (!groups.has(k))
      groups.set(
        k,
        vis.map(() => 0),
      );
    const g = groups.get(k);
    vis.forEach((d, i) => {
      g[i] += kgOf(d, r);
    });
  });
  const refI = Math.max(
    0,
    vis.findIndex((d) => d.which === ref.which),
  );
  const sorted = [...groups.entries()].sort(
    (a, b) => Math.max(...b[1]) - Math.max(...a[1]),
  );
  const top = sorted.slice(0, vis.length > 2 ? 10 : 18),
    rest = sorted.slice(top.length);
  const sum = (list, i) => list.reduce((s, [, g]) => s + g[i], 0);
  renderDynamicChart("moduleChart", {
    type: "bar",
    horizontal: true,
    categories: top.map((e) => e[0]).reverse(),
    series: vis.map((d, i) => ({
      name: d.label,
      data: top.map((e) => e[1][i]).reverse(),
      color: d.color,
      barMaxWidth: 16,
    })),
    unit: "kg",
    legend: vis.length > 1,
    legendPos: "bottom",
    emptyText: rows.length
      ? null
      : "Aún no hay presupuesto cargado para ver el aporte por módulo.",
  });
  if (!tbl) return;
  const others = vis.filter((d) => d.which !== ref.which);
  const dot = (d) =>
    `<span class="wish-dot" style="background:${d.color}"></span>`;
  const sg = (n) => {
    const k = Math.round(n) || 0;
    return `${k > 0 ? "+" : ""}${fmt(k)}`;
  };
  const cls = (n) =>
    (Math.round(n) || 0) < 0
      ? "gap-neg"
      : (Math.round(n) || 0) > 0
        ? "gap-pos"
        : "";
  const line = (label, g, extra = "") =>
    `<tr${extra}><td>${escapeHtml(label)}</td>${g.map((x) => `<td>${fmt(x)}</td>`).join("")}${others
      .map((d) => {
        const x = g[vis.indexOf(d)] - g[refI];
        return `<td class="${cls(x)}">${sg(x)}</td>`;
      })
      .join("")}</tr>`;
  tbl.innerHTML =
    `<thead><tr><th>${escapeHtml(SIM_STACK_LABEL[_simStackBy])}</th>${vis.map((d) => `<th>${dot(d)}${escapeHtml(d.label)} kg</th>`).join("")}${others.map((d) => `<th title="${escapeHtml(d.label)} − ${escapeHtml(ref.label)}">Δ ${dot(d)}${escapeHtml(d.label)}</th>`).join("")}</tr></thead>` +
    `<tbody>${top.map(([k, g]) => line(k, g)).join("")}${
      rest.length
        ? line(
            `Resto (${rest.length})`,
            vis.map((d, i) => sum(rest, i)),
          )
        : ""
    }${line(
      "Total",
      vis.map((d, i) => sum(sorted, i)),
      ' class="tot"',
    )}</tbody>`;
}

// Aviso de varias campañas y tabla «Resumen por campaña» (siempre a la vista, también con una sola campaña): cada campaña con su
// Presupuesto kg, Escenario kg, el kg/planta de cada escenario que se compara (Presupuesto, Escenario actual y los guardados marcados),
// pico semanal y hectáreas — nada de sumar semanas de temporadas distintas. `list` trae una entrada por campaña ({ c, agg }).
function renderMultiCampaign(multi, camps, list, colorOf, rs) {
  const note = $("multiCampaignNote");
  const box = $("campSummary");
  if (note) {
    if (!multi) note.style.display = "none";
    else {
      const nSaved = state.compare.size;
      const lista =
        camps.length <= 4
          ? camps.join(", ")
          : `${camps[0]} a ${camps[camps.length - 1]}`;
      note.style.display = "";
      note.textContent =
        `Estás viendo ${camps.length} campañas (${lista}). Cada campaña es una temporada distinta, por eso la curva muestra una línea por campaña y sus semanas no se suman. ` +
        (camps.length <= SIM_MULTI_REF_MAX
          ? "Con hasta 4 campañas también se dibujan el Presupuesto, el Wish List y los escenarios guardados que marcaste, de cada una (trazo punteado; el nombre dice de qué campaña es). "
          : "") +
        `Los totales de arriba (Presupuesto, Escenario, Δ %) sí suman las ${camps.length} campañas; "Ha productivas" es el promedio por campaña y "Rendimiento" (kg/planta) es el promedio ponderado por plantas.` +
        (camps.length > SIM_MULTI_REF_MAX && nSaved === 1
          ? " El escenario guardado que marcaste se dibuja cuando dejas hasta 4 campañas."
          : "") +
        (camps.length > SIM_MULTI_REF_MAX && nSaved > 1
          ? ` Los ${nSaved} escenarios guardados que marcaste se dibujan cuando dejas hasta 4 campañas.`
          : "");
    }
  }
  if (!box || !$("campSummaryBody") || !list.length) {
    if (box) box.style.display = "none";
    return;
  }
  const sum = (arr) => arr.reduce((x, y) => x + y, 0);
  // Escenarios que se comparan en kg/planta: Presupuesto, Escenario actual y los guardados marcados (cada uno con el color de su línea).
  const cmp = [
    {
      label: baseLabel(),
      color: baseColor(),
      get: (agg) => ({ kg: agg.kgPb, pl: agg.pl }),
    },
    ...compareScenarios(rs).map((s) => ({
      label: s.name,
      color: s.color || EVERGREEN_PALETTE[1],
      // solo en las campañas que el escenario modifica; en las demás no aplica («—»)
      get: (agg, c) => {
        const sc = scenarioCampaigns(s);
        if (sc.size && !sc.has(c)) return { kg: 0, pl: 0 };
        const g = aggregate(
          rs.filter((r) => r.campaign === c),
          s,
        );
        return { kg: g.kgPc, pl: g.pl };
      },
    })),
  ];
  const dot = (c) => `<span class="camp-dot" style="background:${c}"></span>`;
  const head = $("campSummaryHead");
  if (head) {
    head.innerHTML =
      `<tr><th style="text-align:left">Campaña</th><th>${escapeHtml(baseLabel())} kg</th>` +
      cmp
        .map(
          (x) =>
            `<th title="${escapeHtml(x.label)}: kg ÷ plantas de los bloques que traen plantas">${dot(x.color)}kg/planta</th>`,
        )
        .join("") +
      "<th>Pico semanal kg</th><th>Semana del pico</th><th>Ha productivas</th></tr>";
  }
  const kpTd = (kg, pl) => `<td>${pl ? (kg / pl).toFixed(2) : "—"}</td>`;
  let tb = 0,
    tha = 0;
  const tot = cmp.map(() => ({ kg: 0, pl: 0, n: 0 }));
  const lines = list.map(({ c, agg }) => {
    const b = sum(agg.base);
    const pkc = Math.max(...agg.base, 0),
      pic = agg.base.indexOf(pkc);
    tb += b;
    tha += agg.ha;
    const kp = cmp
      .map((x, i) => {
        const v = x.get(agg, c);
        tot[i].kg += v.kg;
        tot[i].pl += v.pl;
        if (v.pl) tot[i].n++;
        return kpTd(v.kg, v.pl);
      })
      .join("");
    return `<tr><td>${dot(colorOf[c])}${c}</td><td>${fmt(b)}</td>${kp}<td>${fmt(pkc)}</td><td>${pkc ? `S${weeks[pic]} · ${months[pic]}` : "—"}</td><td>${fHa(agg.ha)}</td></tr>`;
  });
  if (list.length > 1)
    lines.push(
      `<tr class="total"><td>Total ${list.length} campañas</td><td>${fmt(tb)}</td>${tot.map((t, i) => (i >= 1 && t.n < list.length ? '<td title="El escenario solo cambia algunas de estas campañas: no hay un total comparable">—</td>' : kpTd(t.kg, t.pl))).join("")}<td>—</td><td>—</td><td>${fHa(tha / list.length)} (prom.)</td></tr>`,
    );
  $("campSummaryBody").innerHTML = lines.join("");
  box.style.display = "";
}

// Impacto real de un escenario (Δ% y kg vs. el presupuesto) con el MISMO filtro
// activo de arriba (Campaña/Empresa/Módulo/etc.) que usan el gráfico y los KPIs — nunca sobre
// el presupuesto completo sin filtrar. Los kg y el Δ % sí se pueden sumar entre campañas (a
// diferencia de las semanas, que son de temporadas distintas — ver renderSim). Reusa aggregate() (la
// misma función del gráfico principal), pasándole el escenario guardado en vez de state.overrides.
function scenarioImpact(s) {
  const rs = filteredRows();
  if (!rs.length) return null;
  // Con precios cargados se agrega por condición (el precio es por semana y condición) para dar también el ingreso (precio × cantidad)
  // y el precio medio del escenario; sin precios es la misma cuenta de siempre, de una sola vez.
  const hasPrice = wishHasAnyPrice();
  const conds = hasPrice ? uniq(rs.map((r) => norm(r.condition))) : [null];
  let bt = 0,
    ct = 0,
    usd = 0,
    usdBase = 0,
    kgSin = 0;
  conds.forEach((c) => {
    const part = c === null ? rs : rs.filter((r) => norm(r.condition) === c);
    const { base, cur } = aggregate(part, s);
    bt += base.reduce((a, b) => a + b, 0);
    ct += cur.reduce((a, b) => a + b, 0);
    if (hasPrice) {
      const rc = wishRevenue({ [c]: cur });
      usd += rc.usd;
      kgSin += rc.kgSin;
      usdBase += wishRevenue({ [c]: base }).usd;
    }
  });
  if (!bt) return null;
  const d = 100 * (ct / bt - 1);
  // dKg: la parte de ese cambio que viene del efecto de la semana de poda (matriz de poda), descontando la que ya trae el base.
  const bsc = baseScenario();
  return {
    d,
    ct,
    dKg: podaMatrixLoaded()
      ? podaKgDelta(rs, s).dKg - (bsc ? podaKgDelta(rs, bsc).dKg : 0)
      : 0,
    usd: hasPrice ? usd : null,
    dUsdPct: hasPrice && usdBase ? usd / usdBase - 1 : null,
    avg: hasPrice && ct - kgSin > 0 ? usd / (ct - kgSin) : null,
  };
}

// Buscar/ordenar: solo aparece cuando ya hay varios escenarios guardados (con 2-3 no hace
// falta y solo sería ruido visual) — ver renderScenarios(). Estado simple en memoria, no
// persiste entre recargas (no hace falta, es solo para ubicar algo en la lista larga).
let _scenarioSearch = "";
let _scenarioSort = "recent";
const SCENARIO_SEARCH_THRESHOLD = 5;

// Cuántos escenarios se pueden comparar a la vez en "Curva semanal": un tope fijo (ya no hay control para cambiarlo), para que el gráfico no se sature de líneas.
const SCENARIO_COMPARE_LIMIT = 12;

// «Pico» del gráfico semanal (círculo y rótulo del punto más alto de la curva): se enciende y se apaga. Se recuerda en este navegador.
const SIM_PEAK_KEY = "acp_dashboard_simpeak_v1";
let _simYear = "editor"; // selector «Tipo de año» de la línea semanal (ver SIM_YEAR_LINES); solo vale en esta sesión
let _simPeak = true;
try {
  _simPeak = localStorage.getItem(SIM_PEAK_KEY) !== "0";
} catch (_) {
  /* sin almacenamiento: se ve */
}

// Qué controles de la barra «Comparar» tienen sentido en cada vista (no todos sirven en todas):
//  chips = desplegable «Comparar» (qué escenarios se ven) · base = contra cuál se miden las diferencias · peak = rótulo del pico (solo la línea semanal)
// focus = «Escenario en vista»: las vistas de un solo escenario (apilado, cubierto/faltante/exceso y cobertura por grupo) lo dibujan. También se elige con un clic en su nombre
// (línea, barra, leyenda o lista): ambos cambian el mismo estado (setScenarioInView).
const SIM_VIEW_CTRL = {
  line: { chips: 1, peak: 1 }, // la base de la comparación no cambia nada en la línea semanal: no se ofrece (desde el 29/10)
  stack: { focus: 1 },
  fill: { focus: 1 },
  group: { focus: 1 },
  stackScen: { base: 1, focus: 1 }, // apilado en «Diferencia vs escenario»: el escenario en vista contra la base
  month: { chips: 1 },
  monthDiff: { chips: 1, base: 1 },
  diff: { chips: 1, base: 1 },
  diffUsd: { chips: 1, base: 1 }, // la «Diferencia» en precio también se mide contra la base elegida (simDrawDiffUsd): antes la barra la ocultaba
  compare: { chips: 1, base: 1 },
};
// Lo que renderSim dejó dicho para la barra: vista dibujada, escenario en vista, si hay ajustes sin guardar y las campañas a la vista.
let _simCtl = {
  view: "line",
  diffMode: "kg",
  monthMode: "kg",
  stackMode: "kg",
  focusId: null,
  curShow: false,
  multi: false,
  camps: [],
};

// Pone (o quita, con id vacío) el escenario en vista. Es lo mismo que hacer clic en su nombre: se agrega a la comparación si cabe, el Editor de Ajustes muestra sus
// ajustes en solo lectura y, si toca otra campaña, el filtro pasa a ella.
function setScenarioInView(id) {
  state.highlightScenario = id || null;
  if (id && id !== "__current__" && !state.compare.has(id))
    addToCompareIfRoom(id);
  const focus = id && id !== "__current__" ? scenarioFocusCampaign(id) : null;
  renderScenarios();
  renderSim();
  editGridSyncView();
  gridRefreshAll();
  refreshEditGridVisuals();
  editGridUpdateCount();
  if (focus) showToast(focus, "info");
}

// Desplegable «Escenario en vista»: el presupuesto (solo si está marcado en «Comparar» y no hay ajustes sin guardar, que pasan a ser el escenario en vista), el escenario actual
// con ajustes sin guardar y los guardados marcados que aplican a la campaña. Refleja el mismo estado que el clic en un nombre (focusId).
function simFocusFill(c) {
  const opts = [];
  if (c.baseOn && !c.curShow) opts.push(["", baseLabel()]);
  if (c.curShow) opts.push(["__current__", c.curName]);
  c.saved.forEach((s) => opts.push([s.id, s.name]));
  const cur = c.focusId || "";
  const html =
    (opts.some((o) => o[0] === cur)
      ? ""
      : '<option value="" disabled selected>Elige un escenario</option>') +
    opts
      .map(
        ([v, t]) =>
          `<option value="${escapeHtml(v)}"${v === cur ? " selected" : ""}>${escapeHtml(t)}</option>`,
      )
      .join("");
  document.querySelectorAll(".sim-focus-sel").forEach((sel) => {
    sel.innerHTML = html;
  });
}

// Barra «Comparar» del gráfico: muestra solo los controles de la vista dibujada (SIM_VIEW_CTRL) y refleja el estado actual (el desplegable y la base los llena
// wishRenderCmpPick; aquí va la casilla del pico).
function simCmpBarSync() {
  const bar = $("simCmpBar");
  if (bar) {
    const c = _simCtl,
      hasScen = state.scenarios.length > 0;
    const want =
      SIM_VIEW_CTRL[
        c.view === "diff" && c.diffMode === "usd"
          ? "diffUsd"
          : c.view === "month" && c.monthMode === "diff"
            ? "monthDiff"
            : c.view === "stack" && c.stackMode === "scen"
              ? "stackScen"
              : c.view
      ] || {};
    const camps = viewCamps();
    const verDisp =
      typeof Versiones !== "undefined" &&
      Versiones.disponible() &&
      !c.multi &&
      camps.length === 1 &&
      (["line", "month"].includes(c.view) ||
        (c.view === "diff" && c.diffMode !== "usd"));
    const soloCortes =
      verDisp && typeof Versiones !== "undefined" && Versiones.soloCortesActivo(camps);
    const show = {
      chips: !!want.chips && hasScen && !soloCortes,
      cortes: verDisp,
      soloCortes:
        verDisp && typeof Versiones !== "undefined" && Versiones.tieneSeleccion(),
      base: !!want.base && hasScen && !soloCortes,
      peak: !!want.peak && !c.multi,
      focus: !!want.focus && hasScen && !c.multi && !soloCortes,
      year: false, // Tipo de año (frío/caliente/neutro) desactivado: el clima se gestiona solo con ENOS (Hoja4 Q:AB)
    };
    bar.querySelectorAll("[data-ctl]").forEach((el) => {
      el.hidden = !show[el.dataset.ctl];
    });
    bar.hidden = !Object.values(show).some(Boolean);
    if (typeof Versiones !== "undefined" && Versiones.sincronizarBarra) {
      Versiones.sincronizarBarra(camps);
    }
    if (show.focus) simFocusFill(c);
    const ys = $("simYearSel");
    if (ys) {
      ys.value = c.yearMode;
      ys.querySelector('option[value="ambos"]').disabled = !(
        c.view === "line" && !c.multi
      ); // dibujar los dos años a la vez solo tiene sentido en la línea semanal de una campaña
    }
  }
  document.querySelectorAll(".sim-peak-box").forEach((c) => {
    c.checked = _simPeak;
  });
}

// Mismo límite que al marcar el checkbox a mano (ver renderScenarios) — guardar, duplicar o
// importar un escenario no debería saltarse la regla y sumarse igual al gráfico sin avisar.
// Colores de los escenarios. El color es del ajuste desde que se empieza a modificar: el «Escenario actual» se dibuja con el color que
// tendrá al guardarse y el escenario guardado lo conserva (antes el actual era siempre verde y al guardar salía de otro color, así que no se
// podía seguir qué línea era cuál). Se evitan el gris oscuro de la línea del presupuesto (PPTO_COLOR, amarillo) y el azul oscuro del Wish List (WISH_COLOR).
const SCENARIO_COLORS = [
  "#2f6fed",
  "#e83737",
  "#0f6a57",
  "#0e9db8",
  "#db2777",
  "#a16207",
  "#65a30d",
  "#ff922e",
];
// Color de un escenario NUEVO (y del «Escenario actual» mientras se arma): el primero de la paleta que ningún escenario guardado usa, así dos
// escenarios no comparten color; si ya se usaron todos, se reparte por vuelta. Es determinista: no cambia entre pantallas ni al recargar.
function nextScenarioColor() {
  const used = new Set(
    state.scenarios.map((s) => String(s.color || "").toLowerCase()),
  );
  const free = SCENARIO_COLORS.find((c) => !used.has(c));
  return (
    free || SCENARIO_COLORS[state.scenarios.length % SCENARIO_COLORS.length]
  );
}

// Color del «Escenario actual» en todas las pantallas (gráficos, wish, Gantt, exportaciones): el del escenario que se está modificando o,
// si es uno nuevo, el que recibirá al guardarlo.
function currentScenarioColor() {
  const editing = state.editingScenarioId
    ? state.scenarios.find((s) => s.id === state.editingScenarioId)
    : null;
  return (
    (editing && editing.color) || state.currentColor || nextScenarioColor()
  );
}

// Un escenario guardado solo tiene efecto en las campañas donde hizo cambios (la campaña está en la clave de cada ajuste). Al mirar otra campaña no
// aplica: no se dibuja ni se calcula, y su casilla de la lista se deshabilita (sigue marcada y vuelve al regresar a su campaña). Sin ajustes propios
// (escenario vacío) aplica a todas.
function scenarioCampaigns(s) {
  if (ForecastEscenario.es(s)) return ForecastEscenario.campanias(s);
  const set = new Set();
  // El escenario «Presupuesto del Excel» no tiene ajustes propios: solo difiere del presupuesto elegido en las campañas que ESE modificó.
  const src = isExcelScenario(s)
    ? baseScenario()
      ? baseScenario().overrides
      : {}
    : s.overrides;
  Object.keys(src || {}).forEach((k) => {
    const c = k.split("|")[1];
    if (c) set.add(c);
  });
  const enosSrc = isExcelScenario(s)
    ? baseScenario()?.enosPorCampania
    : s.enosPorCampania;
  Object.keys(enosSrc || {}).forEach((c) => {
    if (c) set.add(c);
  });
  return set;
}
function scenarioApplies(s, camps) {
  if (ForecastEscenario.es(s) && ForecastEscenario.estado(s) !== "listo")
    return false; // el corte se está leyendo o ya no existe: no hay qué dibujar
  const sc = scenarioCampaigns(s);
  if (isExcelScenario(s)) return camps.some((c) => sc.has(c)); // donde el presupuesto elegido no toca nada, sería la misma línea repetida
  return !sc.size || camps.some((c) => sc.has(c));
}
// Escenarios guardados marcados para comparar que aplican a las campañas de los bloques `rs` (los que no, se quedan fuera).
function compareScenarios(rs) {
  const camps = uniq(rs.map((r) => r.campaign));
  return state.scenarios.filter(
    (s) =>
      state.compare.has(s.id) &&
      s.id !== state.baseScenarioId &&
      scenarioApplies(s, camps),
  ); // el que es el presupuesto ya es la línea base: no se repite
}

function addToCompareIfRoom(id, quiet = false) {
  if (state.compare.has(id) || id === state.baseScenarioId) return;
  if (state.compare.size >= SCENARIO_COMPARE_LIMIT) {
    if (quiet) return;
    showToast(
      `Ya tienes ${SCENARIO_COMPARE_LIMIT} escenarios comparándose a la vez — este se guardó, pero no se agregó al gráfico (desmarca uno en la lista para agregarlo).`,
      "warn",
    );
    return;
  }
  state.compare.add(id);
}

function visibleScenarios() {
  let list = state.scenarios;
  const q = clean(_scenarioSearch);
  if (q) list = list.filter((s) => clean(s.name).includes(q));
  const sorted = [...list];
  if (_scenarioSort === "name") {
    sorted.sort((a, b) => a.name.localeCompare(b.name, "es"));
  } else if (_scenarioSort === "impact") {
    sorted.sort(
      (a, b) =>
        Math.abs(scenarioImpact(b)?.d || 0) -
        Math.abs(scenarioImpact(a)?.d || 0),
    );
  } else {
    sorted.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  return sorted;
}

// La lista de escenarios (su impacto frente al presupuesto) también sigue el selector «Tipo de año», igual que el gráfico.
function renderScenarios() {
  const yi = simYearForced();
  if (yi == null) renderScenariosList();
  else podaConTipoDeAnio(yi, renderScenariosList);
}
function renderScenariosList() {
  const toolbar = $("scenarioToolbar");
  if (toolbar)
    toolbar.style.display =
      state.scenarios.length > SCENARIO_SEARCH_THRESHOLD ? "flex" : "none";
  renderBaseScenarioPicker();
  if (!state.scenarios.length) {
    $("scenarioList").innerHTML =
      '<div class="scen-empty">Aún no hay escenarios guardados. Haz ajustes (en el Gantt o en el cuadro) y guárdalos con el icono del disco.</div>';
  } else if (!visibleScenarios().length) {
    $("scenarioList").innerHTML =
      `<div class="scen-empty">Ningún escenario coincide con "${escapeHtml(_scenarioSearch)}".</div>`;
  } else {
    $("scenarioList").innerHTML = scenarioRowsHtml(visibleScenarios());
  }

  wireScenarioList();
}

function scenarioRowsHtml(visible) {
  const baseName = baseScenario()
    ? `«${baseScenario().name}»`
    : "el presupuesto";
  const campsNow = uniq(filteredRows().map((r) => r.campaign));
  const ico = (id) =>
    `<svg class="ico" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  return visible
    .map((s) => scenarioRowHtml(s, { baseName, campsNow, ico }))
    .join("");
}

// HTML de una fila de la lista de escenarios (casilla de comparar, color, nombre, etiquetas, impacto y botones).
function scenarioRowHtml(s, { baseName, campsNow, ico }) {
  const editing = state.editingScenarioId === s.id;
  const n = Object.keys(s.overrides || {}).length;
  const enosEntries = Object.entries(s.enosPorCampania || {})
    .filter(([c, v]) => c && v)
    .sort((a, b) => campaignOrder(a[0]) - campaignOrder(b[0]));
  const nEnos = enosEntries.length;
  const enosSummary = enosEntries.map(([c, v]) => `${c}: ${v}`).join(" · ");
  const enosShort = nEnos
    ? `ENOS ${enosEntries[0][0]}: ${enosEntries[0][1]}${nEnos > 1 ? ` +${nEnos - 1}` : ""}`
    : "";
  const modParts = [];
  if (n) modParts.push(`${n} bloque${n === 1 ? "" : "s"} modificado${n === 1 ? "" : "s"}`);
  if (nEnos) modParts.push(`${nEnos} camp. ENOS (${enosSummary})`);
  const modLabel = modParts.length ? modParts.join(" · ") : "sin ajustes propios";
  const dateLabel = s.updatedAt
    ? `${s.updatedAt !== s.createdAt ? "Actualizado" : "Creado"} ${formatDateTime(s.updatedAt)}`
    : "";
  const applies = scenarioApplies(s, campsNow);
  const scCamps = [...scenarioCampaigns(s)].sort(
    (x, y) => campaignOrder(x) - campaignOrder(y),
  );
  const fcSinDatos =
    ForecastEscenario.es(s) && ForecastEscenario.estado(s) !== "listo";
  const offTip = applies
    ? ""
    : fcSinDatos
      ? "Este corte del Forecast se está leyendo o ya no existe: no se puede comparar."
      : `Este escenario solo cambia ${scCamps.join(", ")}: no aplica a la campaña que estás viendo (${campsNow.join(", ") || "ninguna"}). Vuelve a su campaña para usarlo.`;
  const impactHtml = scenarioImpactHtml(
    applies ? scenarioImpact(s) : null,
    baseName,
  );
  const color = s.color || EVERGREEN_PALETTE[1];
  const isXl = isExcelScenario(s),
    isFc = ForecastEscenario.es(s), // corte del Forecast: solo lectura, sin estrella ni lápiz (el de un corte fijo sí se puede quitar)
    fcEstado = isFc ? ForecastEscenario.estado(s) : "listo",
    isBase = state.baseScenarioId === s.id;
  const tip = [
    isXl ? "presupuesto original del Excel" : isFc ? "toneladas del Forecast Arándano, solo lectura" : modLabel,
    isXl ? "" : dateLabel,
    s.description || "",
  ]
    .filter(Boolean)
    .join(" · ");
  const sid = escapeHtml(s.id);
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(String(color || "")) ? color : "#0f6a57";
  const btn = (attr, icon, label, cls = "") =>
    `<button type="button" class="ibtn sm ${cls}" ${attr}="${sid}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${ico(icon)}</button>`;
  return `<div class="scen-row${editing ? " editing" : ""}${applies ? "" : " scen-off"}" title="${escapeHtml(offTip || tip)}">
        <input type="checkbox" data-scen="${sid}" ${state.compare.has(s.id) ? "checked" : ""}${applies && !isBase ? "" : " disabled"} title="${isBase ? "Es el presupuesto: ya es la línea base del gráfico" : applies ? "Comparar en el gráfico" : escapeHtml(offTip)}" aria-label="Comparar ${escapeHtml(s.name)} en el gráfico">
        <span class="scenario-dot-wrap">
          <span class="scenario-dot" style="background:${safeColor}"></span>
          <input type="color" class="scenario-color-input" data-color="${sid}" value="${safeColor}" title="Cambiar color de este escenario">
        </span>
        <span class="scen-row-main"><span class="scen-row-name${state.highlightScenario === s.id ? " hl-active" : ""}" data-hl="${sid}" title="${isFc ? "Clic para resaltar el Forecast en la curva. Se cambia en Forecast Arándano" : "Clic para resaltar este escenario en la curva (sus ajustes se ven en el Editor, en solo lectura). Para cambiarlo, usa el lápiz «Modificar»"}">${escapeHtml(s.name)}</span>${s.description ? `<small class="scen-row-desc${state.highlightScenario === s.id ? " open" : ""}" title="${escapeHtml(s.description)}">${escapeHtml(s.description)}</small>` : ""}<small class="scen-row-desc scen-row-camps">${isXl ? "Presupuesto original del Excel, sin ajustes" : isFc ? (fcEstado === "listo" ? `Toneladas del Forecast · ${escapeHtml(scCamps[0] || "")}–${escapeHtml(scCamps[scCamps.length - 1] || "")}` : fcEstado === "leyendo" ? "Leyendo el corte del Forecast…" : `No se pudo leer el corte: ${escapeHtml(fcEstado)}`) : scCamps.length ? `Cambia ${escapeHtml(scCamps.join(" · "))}${n ? ` · ${n} bloque${n === 1 ? "" : "s"}` : ""}${nEnos ? ` · ${nEnos} ENOS` : ""}` : "Sin ajustes propios"}</small></span>
        ${isBase ? '<span class="scen-base-tag" title="Presupuesto: todo se compara contra él">PPTO</span>' : ""}${isXl ? '<span class="scen-base-tag" title="El presupuesto del archivo de Excel, sin ajustes: pasó a ser un escenario porque otro es el presupuesto">EXCEL</span>' : ""}${isFc ? '<span class="scen-base-tag" title="Corte activo del Forecast Arándano: se lee de su base, no se guarda ni se modifica aquí">FORECAST</span>' : ""}${!isXl && !isFc && enosShort ? `<span class="scen-enos-tag" title="Clima ENOS guardado en este escenario: ${escapeHtml(enosSummary)}">${escapeHtml(enosShort)}</span>` : ""}
        ${impactHtml}
        <span class="scen-row-acts">
          ${isFc ? "" : `<button type="button" class="ibtn sm${isBase ? " on" : ""}" data-base="${sid}" title="${isBase ? "Quitar como presupuesto (vuelve el presupuesto del Excel)" : isXl ? "Volver a usar el presupuesto del Excel como presupuesto" : "Usar como presupuesto: todo se compara contra él"}" aria-label="${isBase ? "Quitar como presupuesto" : isXl ? "Usar el presupuesto del Excel como presupuesto" : "Usar como presupuesto"}"><span class="base-star" aria-hidden="true">${isBase ? "★" : "☆"}</span></button>`}
          ${isXl || isFc ? "" : btn("data-edit", "edit", "Modificar este escenario")}
          ${isFc && s.id !== ForecastEscenario.ID ? btn("data-rename-fc", "edit", "Renombrar este escenario Forecast") : ""}
          ${isXl || isFc ? "" : btn("data-dup", "copy", "Duplicar")}
          ${isXl || isFc ? "" : btn("data-dl", "download", "Descargar como archivo")}
          ${isXl || s.id === ForecastEscenario.ID ? "" : btn("data-del", "trash", isFc ? "Quitar de Escenarios (el corte sigue en el Forecast)" : "Eliminar", "danger")}
        </span>
      </div>`;
}

// Globo de la fila con el cambio del escenario frente al presupuesto (con el filtro actual); vacío si el escenario no aplica a la campaña que se ve.
function scenarioImpactHtml(impact, baseName) {
  const impactCls =
    !impact || Math.abs(impact.d) < 0.05 ? "" : impact.d > 0 ? "up" : "down";
  return impact
    ? `<span class="scen-row-impact ${impactCls}" title="Vs. ${escapeHtml(baseName)}, con el filtro actual: ${fmt(impact.ct)} kg${Math.abs(impact.dKg) >= 0.5 ? ` · de ese cambio, ${impact.dKg > 0 ? "+" : "−"}${fmt(Math.abs(impact.dKg))} kg vienen del efecto de la semana de poda (matriz)` : ""}${impact.usd != null ? ` · ingreso ${wishUSD(impact.usd)}${impact.dUsdPct != null ? ` (${wishDelta(100 * impact.dUsdPct)} vs presupuesto)` : ""}${impact.avg != null ? ` · precio medio ${impact.avg.toFixed(2)} USD/kg` : ""}` : ""}">${fmtDeltaPct(impact.d)}</span>`
    : "";
}

// Engancha los eventos de la lista recién dibujada (cada botón y casilla).
function wireScenarioList() {
  wireScenarioCompare();
  wireScenarioColor();
  wireScenarioSimpleActions();
  wireScenarioBase();
  wireScenarioDelete();
}

// Casilla «Comparar en el gráfico»: hasta SCENARIO_COMPARE_LIMIT a la vez.
function wireScenarioCompare() {
  document.querySelectorAll("[data-scen]").forEach((el) => {
    el.addEventListener("change", (e) => {
      if (e.target.checked) {
        if (state.compare.size >= SCENARIO_COMPARE_LIMIT) {
          e.target.checked = false;
          showToast(
            `Ya tienes ${SCENARIO_COMPARE_LIMIT} escenarios comparándose a la vez — desmarca uno para agregar otro.`,
            "warn",
          );
          return;
        }
        state.compare.add(e.target.dataset.scen);
      } else {
        state.compare.delete(e.target.dataset.scen);
      }
      renderSim();
    });
  });
}

// Selector de color del escenario.
function wireScenarioColor() {
  document.querySelectorAll("[data-color]").forEach((el) => {
    el.addEventListener("change", (e) => {
      const s = state.scenarios.find((x) => x.id === e.target.dataset.color);
      if (!s) return;
      s.color = e.target.value;
      s.updatedAt = Date.now();
      renderScenarios();
      renderSim();
      if (typeof renderGanttEdit === "function") renderGanttEdit(); // el Gantt (y el calendario) también cambian de color
      persistScenarios();
    });
  });
}

// Modificar, duplicar y descargar (cada uno llama a su función).
function wireScenarioSimpleActions() {
  document.querySelectorAll("[data-edit]").forEach((el) => {
    el.addEventListener("click", (e) =>
      editScenarioInPlace(e.currentTarget.dataset.edit),
    );
  });

  document.querySelectorAll("[data-rename-fc]").forEach((el) => {
    el.addEventListener("click", (e) => {
      const id = e.currentTarget.dataset.renameFc;
      const s = state.scenarios.find((x) => x.id === id);
      if (!s) return;
      const nuevo = window.prompt(
        "Nuevo nombre para este escenario Forecast:",
        s.name,
      );
      if (nuevo === null) return;
      const limpio = nuevo.trim().slice(0, 70);
      if (!limpio || limpio === s.name) return;
      s.name = limpio;
      s.updatedAt = Date.now();
      persistScenarios();
      renderScenarios();
      renderSim();
      showToast(`Escenario renombrado a «${s.name}».`, "ok");
    });
  });

  document.querySelectorAll("[data-dup]").forEach((el) => {
    el.addEventListener("click", (e) =>
      duplicateScenario(e.currentTarget.dataset.dup),
    );
  });

  document.querySelectorAll("[data-dl]").forEach((el) => {
    el.addEventListener("click", (e) =>
      downloadScenario(e.currentTarget.dataset.dl),
    );
  });
}

// Estrella: usar el escenario como presupuesto, o volver al del Excel.
function wireScenarioBase() {
  document.querySelectorAll("[data-base]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = e.currentTarget.dataset.base;
      if (state.baseScenarioId === id) {
        setBaseScenario("");
        return;
      }
      const sc = state.scenarios.find((x) => x.id === id);
      if (isExcelScenario(sc)) {
        setBaseScenario("");
        return;
      } // su estrella devuelve el Excel como presupuesto
      if (
        !confirm(
          `¿Usar «${sc ? sc.name : "este escenario"}» como presupuesto de comparación?\n\nTodo se compara contra él y el escenario actual parte de sus ajustes. El presupuesto del Excel pasa a ser un escenario más («Presupuesto del Excel»), que puedes comparar en el gráfico. (Para solo resaltarlo, haz clic en su nombre.)`,
        )
      )
        return;
      setBaseScenario(id);
    });
  });
}

// Eliminar un escenario (con confirmación); si era el presupuesto, el resaltado o el que se edita, lo deja en orden.
function wireScenarioDelete() {
  document.querySelectorAll("[data-del]").forEach((el) => {
    el.addEventListener("click", (e) => {
      const id = e.currentTarget.dataset.del;
      const scenario = state.scenarios.find((s) => s.id === id);
      if (
        scenario &&
        !confirm(
          ForecastEscenario.es(scenario)
            ? `¿Quitar "${scenario.name}" de Escenarios? El corte sigue en el Forecast: puedes volver a crearlo desde «Cortes y Puente».`
            : `¿Eliminar el escenario "${scenario.name}"? Esta acción no se puede deshacer.`,
        )
      )
        return;
      state.scenarios = state.scenarios.filter((s) => s.id !== id);
      state.compare.delete(id);
      if (state.baseScenarioId === id) {
        // El base vuelve al presupuesto; los ajustes actuales (los del base eliminado + los nuevos) se conservan como ajustes sin guardar.
        state.baseScenarioId = null;
        persistBaseScenario();
        syncExcelScenario();
        markScenarioDirty();
        showToast(
          "Era el presupuesto: vuelve el presupuesto del Excel (tus ajustes actuales se conservan sin guardar).",
          "warn",
        );
      }
      const wasViewed = state.highlightScenario === id;
      if (wasViewed) state.highlightScenario = null;
      if (state.editingScenarioId === id) cancelEditingScenario();
      renderScenarios();
      renderSim();
      if (wasViewed) {
        editGridSyncView();
        gridRefreshAll();
      }
      refreshEditGridVisuals();
      persistScenarios();
      if (scenario) showToast(`Escenario "${scenario.name}" eliminado`, "warn");
    });
  });
}

// Carga los ajustes guardados de un escenario al estado activo, para poder editarlos. Si hay
// ajustes sin guardar, avisa y confirma antes de reemplazarlos (nunca se pierde nada en
// silencio). Mientras se edita, "Guardar escenario" actualiza ESTE escenario en vez de crear
// uno nuevo — ver saveCurrentAsScenario(). Solo se llega aquí con el botón «Modificar» (lápiz) de la tarjeta: un clic en el nombre del escenario
// solo lo VE (se resalta en la curva y sus ajustes se muestran en la lista y en el Editor, sin poder tocarlos).
function editScenarioInPlace(id) {
  const scenario = state.scenarios.find((s) => s.id === id);
  if (!scenario) return;
  if (isExcelScenario(scenario)) {
    showToast(
      "El presupuesto del Excel no se modifica: para partir de él, devuélvelo como presupuesto (☆) y haz tus ajustes.",
      "info",
    );
    return;
  }

  if (state.editingScenarioId !== id && _scenarioDirty) {
    const ok = confirm(
      `Tienes ajustes sin guardar. Si editas el escenario "${scenario.name}" se reemplazan por ` +
        `los de ese escenario y perderás los cambios actuales (a menos que ya los hayas guardado). ` +
        `¿Continuar?`,
    );
    if (!ok) return;
  }

  state.overrides = JSON.parse(JSON.stringify(scenario.overrides || {}));
  clearEscEnosOverrides();
  if (scenario.enosPorCampania && typeof scenario.enosPorCampania === "object") {
    Object.assign(ESC_ENOS_OVERRIDE, scenario.enosPorCampania);
  }
  if (gridViewScenario()) state.highlightScenario = null; // se pasa a EDITAR: el cuadro vuelve a mostrar (y editar) los ajustes actuales
  state.editingScenarioId = id;
  if ($("scenarioName")) $("scenarioName").value = scenario.name;
  if ($("scenarioDescription"))
    $("scenarioDescription").value = scenario.description || "";
  undoReset();
  if (typeof ganttEditResetUndo === "function") ganttEditResetUndo();

  markScenarioDirty();
  renderScenarios();
  renderEditGrid();
  scheduleRenderSim();
  showToast(
    `Editando "${scenario.name}" — los cambios que hagas se guardan sobre este mismo escenario.`,
    "info",
  );
}

// Sale del modo edición sin tocar los ajustes actuales (quedan disponibles por si se
// quieren guardar como un escenario nuevo en su lugar).
function cancelEditingScenario() {
  state.editingScenarioId = null;
  renderScenarios();
  updateSaveScenarioButtons();
  if (typeof renderGanttEdit === "function") renderGanttEdit();
}

// DESHACER ÚNICO — una sola pila para cualquier cambio de ajustes (Gantt de poda o cuadro del
// Editor). Cada paso guarda los bloques que cambió y el ajuste que tenía cada uno antes
// ({ targetPrune, targetYield } o null): { items: [{ key, before }], label }. Un cambio normal es un paso de un bloque; un pegado desde
// Excel o «Restablecer todo» es UN solo paso de muchos bloques (undoBatch), así un clic en «Deshacer» los devuelve juntos.
const UNDO_LIMIT = 40;
let _undoStack = [];
let _undoBatch = null; // mientras no es null, undoPush junta los cambios en un solo paso

function undoPush(key, before, label) {
  const item = {
    key,
    before: before ? JSON.parse(JSON.stringify(before)) : null,
  };
  if (_undoBatch) {
    if (!_undoBatch.items.some((x) => x.key === key))
      _undoBatch.items.push(item); // de cada bloque cuenta cómo estaba antes del primer cambio
    return;
  }
  _undoStack.push({ items: [item], label });
  if (_undoStack.length > UNDO_LIMIT) _undoStack.shift();
  updateSaveScenarioButtons();
}

// Ejecuta fn() y junta en UN paso de la pila todo lo que ella cambie vía undoPush.
function undoBatch(label, fn) {
  _undoBatch = { items: [] };
  try {
    fn();
  } finally {
    const b = _undoBatch;
    _undoBatch = null;
    if (b.items.length) {
      _undoStack.push({
        items: b.items,
        label:
          b.items.length > 1 ? `${label} (${b.items.length} bloques)` : label,
      });
      if (_undoStack.length > UNDO_LIMIT) _undoStack.shift();
      updateSaveScenarioButtons();
    }
  }
}

function undoReset() {
  _undoStack = [];
  updateSaveScenarioButtons();
}

function undoLast() {
  const u = _undoStack.pop();
  if (!u) return;
  u.items.forEach((it) => applyOverrideChange(it.key, it.before));
  showToast(`Se deshizo: ${u.label}`, "info");
  updateSaveScenarioButtons();
  if (typeof renderGanttEdit === "function") renderGanttEdit();
}

// Quita TODOS los ajustes actuales y deja el Editor, el Gantt y la curva en el escenario base (el presupuesto, o los ajustes del
// escenario elegido como base). Los escenarios guardados no se tocan. Lo usan "Descartar cambios", el cambio de base y, tras guardar, el panel.
function resetCurrentAdjustments() {
  clearEscEnosOverrides();
  const bEnos = baseScenario()?.enosPorCampania;
  if (bEnos && typeof bEnos === "object") {
    Object.assign(ESC_ENOS_OVERRIDE, bEnos);
  }
  state.overrides = JSON.parse(JSON.stringify(baseOverrides()));
  state.editingScenarioId = null;
  state.currentColor = null;
  _scenarioDirty = false;
  _undoStack = [];
  if ($("scenarioName")) $("scenarioName").value = "";
  if ($("scenarioDescription")) $("scenarioDescription").value = "";
  if (typeof ganttEditResetUndo === "function") ganttEditResetUndo();
  renderScenarios();
  renderEditGrid();
  updateSaveScenarioButtons();
  editGridUpdateCount();
  scheduleRenderSim();
}

// Tag junto a "Curva semanal" para resaltar una línea en el gráfico (la atenúa el resto sin
// ocultarlas) — antes era una cajita aparte con su propia lista redundante con "Escenarios
// guardados"; ahora ese resaltado de un escenario guardado se hace con clic directo en su
// nombre en la lista (ver renderScenarios()), y este tag solo cubre "Escenario actual" (el
// único caso que no tiene una fila propia en la lista) + muestra qué está resaltado ahora
// mismo, venga de donde venga. Se oculta si no hay nada con qué comparar (sin otros escenarios
// marcados, resaltar uno solo no hace ninguna diferencia visual).
function updateHighlightTag() {
  const tag = $("highlightTag");
  if (!tag) return;
  const hl = state.highlightScenario;
  if (hl) {
    const label =
      hl === "__current__"
        ? "Escenario actual"
        : state.scenarios.find((s) => s.id === hl)?.name || "";
    tag.textContent = `Resaltando: ${label} ✕`;
    tag.title = "Clic para quitar el resaltado";
    tag.dataset.hl = hl;
    tag.classList.add("active");
    tag.style.display = "";
  } else if (state.compare.size) {
    tag.textContent = "Resaltar escenario actual";
    tag.title =
      "Clic para resaltar esta línea en el gráfico (atenúa las demás)";
    tag.dataset.hl = "__current__";
    tag.classList.remove("active");
    tag.style.display = "";
  } else {
    tag.style.display = "none";
  }
}

// Clic en una línea (o barra) del gráfico principal = poner ese escenario en vista; clic en el presupuesto = quitarlo. Solo en las vistas donde eso se ve.
let _simSeriesIds = new Map();
function simBindChartClick() {
  const ch = getChartInstance("mainChart");
  if (!ch || ch._simClick) return;
  ch._simClick = true;
  ch.on("click", (pt) => {
    if (
      !["line", "month", "diff"].includes(_simViewShown) ||
      !_simSeriesIds.has(pt.seriesName)
    )
      return;
    const id = _simSeriesIds.get(pt.seriesName);
    setScenarioInView(!id || state.highlightScenario === id ? "" : id);
  });
}

// Leyenda de ORIGEN de los gráficos: dice de qué escenario sale lo que se ve y contra qué se compara. Es la misma para el gráfico principal y para cada
// gráfico o tabla de las pestañas (Aporte, Consolidado, Brecha: elementos .sim-source con data-src), así que todos cuentan lo mismo. La Curva semanal ya no lleva esta franja (se quitó el 26/10/2026).
function scenMeta(s) {
  if (isExcelScenario(s)) return "presupuesto original del Excel · sin ajustes";
  const sc = [...scenarioCampaigns(s)].sort(
    (x, y) => campaignOrder(x) - campaignOrder(y),
  );
  const n = Object.keys(s.overrides || {}).length;
  return `guardado${sc.length ? ` · cambia ${sc.join(", ")}` : ""} · ${n} bloque${n === 1 ? "" : "s"}`;
}

function renderSimSource(c) {
  const els = document.querySelectorAll(".sim-source");
  if (!els.length) return;
  const hl = state.highlightScenario;
  const dot = (col) =>
    `<span class="wish-dot" style="background:${col}"></span>`;
  // hlId: el escenario se puede poner en vista con un clic en su nombre (lo atiende el mismo manejador de [data-hl] que la lista).
  const item = (col, name, meta, main, hlId) =>
    `<span class="ss-item${main ? " ss-main" : ""}${hlId ? " ss-click" : ""}"${hlId ? ` data-hl="${escapeHtml(hlId)}" title="Clic para ${main ? "quitarlo de la vista" : "ponerlo en vista"}"` : ""}>${dot(col)}<b>${escapeHtml(name)}</b>${meta ? `<small>${escapeHtml(meta)}</small>` : ""}</span>`;
  const lead = (t) => `<span class="ss-k">${t}</span>`;
  const sep = '<span class="ss-sep">·</span>';
  const bs = baseScenario();
  const baseMeta = bs
    ? `escenario elegido como presupuesto · ${scenMeta(bs)}`
    : "presupuesto del Excel";
  const baseItem = () => item(baseColor(), baseLabel(), baseMeta, false);
  const savedItem = (s) =>
    item(
      s.color || EVERGREEN_PALETTE[1],
      s.name,
      scenMeta(s) + (hl === s.id ? " · en vista" : ""),
      hl === s.id,
      s.id,
    );

  let gap = "";
  if (rows.length && c.wm) {
    const { vis } = wishCmpRef(c.wm.c, wishCmpOpts());
    const itemOf = (d) =>
      d.which === "base"
        ? baseItem()
        : savedItem(
            state.scenarios.find((x) => x.id === d.which) || {
              name: d.label,
              color: d.color,
              overrides: {},
            },
          );
    const curves = lead("Curvas") + vis.map(itemOf).join(sep);
    const gv = $("wishGapVs");
    const gvText =
      gv && gv.selectedOptions && gv.selectedOptions[0]
        ? gv.selectedOptions[0].text
        : "Wish List";
    gap = curves + sep + lead("Brecha contra") + `<b>${escapeHtml(gvText)}</b>`;
  }
  const by = { gap };
  els.forEach((el) => {
    const html = by[el.dataset.src] || "";
    el.innerHTML = html;
    el.hidden = !html;
  });
}

// Fallback de kg/planta por bloque (Empresa+Módulo+Variedad+Condición). Cascada de 3 niveles
// compartida con Histórico de Productividad — ver yieldFallback.js para la lógica y el detalle
// de cada nivel.
function buildYieldFallbackIndex(allRows) {
  return compute3TierYieldFallback(allRows, {
    groupKey: (r) => [r.company, r.module, r.variety, r.condition].join("|"),
    peerKey: (r, campaign) => [r.company, r.variety, campaign].join("|"),
    keyFn: rowKey,
    getOwnValue: (r) => (r.plants ? +r.kg / r.plants : null),
    isSamePeer: (p, r) => p.module === r.module,
  });
}

// D. EDITOR DE AJUSTES — TABLA COMPLETA (Tabulator)
// Respeta el mismo filtro general de arriba (Campaña/Empresa/Módulo/Variedad/Licenciatario/
// Condición) que el resto del Simulador — ver editGridBuildData(). Edita directo
// state.overrides/rowKey, así que "Guardar escenario" también guarda lo que se edite aquí.
let editGridTable = null;

// El editor 'number' nativo de Tabulator crea <input type="number">, cuyo spinner reserva
// un alto interno que no respeta el de la celda en Chrome/Edge (el número queda cortado).
// Editor de texto simple, sin spinner, reusando num() (el mismo parser de coma/porcentaje
// que usa el resto de la app) para validar min/max.
function numericTextEditor(
  cell,
  onRendered,
  success,
  cancel,
  editorParams = {},
) {
  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = "decimal";
  const v = cell.getValue();
  // Celda vacía con valor de partida (editorParams.initial, p. ej. el kg/planta base): el campo arranca con él, ya seleccionado. Si no se toca nada
  // al salir, no se guarda (el valor de partida no es un ajuste); si se escribe algo —aunque sea igual—, sí.
  const prefill =
    (v == null || v === "") && editorParams.initial
      ? editorParams.initial(cell)
      : null;
  let touched = false;
  input.value = v == null || v === "" ? (prefill ?? "") : v;
  input.addEventListener("input", () => {
    touched = true;
  });
  Object.assign(input.style, {
    width: "100%",
    height: "100%",
    boxSizing: "border-box",
    border: "none",
    outline: "none",
    background: "transparent",
    textAlign: "right",
    font: "inherit",
    color: "inherit",
    padding: "0 9px",
  });
  // Chrome/Edge le imponen al <input> un min-height interno que ignora el height:100% de
  // arriba y termina desbordando la celda (el número queda cortado por el overflow:hidden).
  input.style.setProperty("min-height", "0", "important");

  const finish = () => {
    if (prefill != null && !touched) return cancel();
    const n = num(input.value);
    if (n != null && editorParams.min != null && n < editorParams.min)
      return cancel();
    if (n != null && editorParams.max != null && n > editorParams.max) {
      if (!editorParams.clampMax) return cancel();
      return success(editorParams.max); // pasa del tope: queda en el máximo
    }
    success(n);
  };
  input.addEventListener("blur", finish);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish();
    else if (e.key === "Escape") cancel();
  });
  onRendered(() => {
    input.focus();
    input.select();
  });
  return input;
}

// ¿Hay al menos un filtro de arriba activo (Campaña/Empresa/Módulo/Variedad/Licenciatario/
// Condición)? Sin ninguno elegido, no se permite editar nada — evita modificar de más
// mientras se está mirando el archivo completo sin acotar.
function editGridIsFilterActive() {
  return anyFilterActive(ESCENARIO_FILTER_FIELDS);
}

// Una fila es editable solo si hay al menos un filtro activo Y esa fila coincide con TODOS
// los filtros activos — igual criterio que filteredRows(), pero sin ocultar el resto: las que
// no coinciden se siguen mostrando, solo que atenuadas y de solo lectura.
function editGridRowMatchesFilter(data) {
  if (!editGridIsFilterActive()) return false;
  return rowMatchesFilters(data, ESCENARIO_FILTER_FIELDS);
}

// CUADRO POR CAMPAÑA — una fila por Empresa+Módulo+Variedad y, de costado, un grupo de columnas por
// campaña: Poda | kg/plt ppto | kg/plt calc. | kg/plt digitado | kg. Se editan Poda y digitado; el resto es de solo lectura.
//  · digitado = el kg/planta que escribe la persona; vacío = sin ajuste. Manda tal cual: kg = digitado × plantas, sin factor de la
//    matriz de poda (la semana de poda solo corre la curva en el tiempo; ver yieldTyped).
//  · calculado = el kg/planta del Excel × el factor de la matriz de la semana de poda ELEGIDA (con el tipo de año de la campaña, neutral por defecto), igual que el F-PYA original.
//    Sin mover la poda y con año neutral es el del Excel; al moverla cambia con ella (y, sin digitado, kg = calculado × plantas). No depende de lo
//    digitado. La semana óptima solo sale en su globo («en su semana óptima sería…»).
//  · base = el kg/planta del presupuesto (o el estimado cuando el bloque no trae el propio).
//  · kg = resultado del escenario (lo que usan la curva y los totales). Cada celda es UN
// bloque (rowKey): en los datos nunca hay dos condiciones del mismo módulo+variedad en una campaña.
// El cuadro siempre muestra TODO; los filtros de arriba solo deciden qué celdas quedan resaltadas y
// editables (celda a celda). Escribe en state.overrides igual que el Gantt.
let _gridCamps = []; // campañas, de la más antigua a la más reciente
let _gridGroups = new Map(); // id de fila (empresa|módulo|variedad) -> { company, module, variety, licenciatario, rs: [bloque por campaña] }
let _gridKeyIndex = new Map(); // rowKey -> { gid, i }
let _gridYieldIndex = new Map(); // kg/planta base por bloque (cascada de 3 niveles)
const gridF = (i, k) => `c${i}${k}`; // campos de columna: c0p (poda), c0y (kg/planta digitado), c0m (calculado en su semana óptima), c0b (base), c0k (kg)
const gridFieldRe = /^c(\d+)([pymbkd])$/;
const gridEditableField = (k) => k === "p" || k === "y"; // las únicas columnas que se editan

// kg del bloque con los ajustes actuales, ya con el efecto de la semana de poda de la matriz (conPoda = false: sin él).
// curveForRow deja marcas de aviso en la fila; se restauran para no pisar las que calcula aggregate() al pintar la curva.
function gridScenarioKg(r, o, conPoda = true) {
  const saved = [
    r._sinCurvaParaPoda,
    r._edicionPodaSustituta,
    r._edicionPodaLejana,
  ];
  const kg = curveForRow(r, o, conPoda).reduce((a, b) => a + b, 0);
  [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana] = saved;
  return kg;
}

// kg/planta calculado de un bloque: el kg/planta del Excel × el factor de la matriz de la poda ELEGIDA con el tipo de año de la campaña (la misma cuenta de podaKgRatio, así que sin
// digitado calculado × plantas = kg). Mismo kg/planta, misma semana y mismo año dan el mismo resultado. Sin mover la poda y con año neutral es el del Excel tal cual. De paso calcula lo que
// sería en la semana óptima (valueOpt) para el globo. Nunca se inventa: sin matriz, sin poda base, sin factor para la poda elegida o sin kg/planta base devuelve value = null y el motivo en `why`.
function gridYieldCalc(r, base, o) {
  const week = podaEfectiva(r, o || {});
  if (!podaConMatriz(r.campaign)) {
    if (base == null) return { value: null, why: "sinKg" };
    const qEnos = podaKgRatioIn(r);
    const valEnos = qEnos.kind === "ok" ? base * qEnos.ratio : base;
    return {
      value: valEnos,
      why: "ok",
      week,
      yi: PODA_YEAR_TYPE,
      moved: qEnos.kind === "ok",
      enos: qEnos.kind === "ok",
      fn: qEnos.fn,
      sinMatriz: true,
      valueOpt: null,
    };
  }
  if (!podaMatrixLoaded()) return { value: null, why: "sinMatriz" };
  if (r.base_prune == null) return { value: null, why: "sinPoda" };
  const yi = podaYearIdx(r.campaign);
  const moved = week !== r.base_prune || yi !== PODA_YEAR_TYPE;
  const fn = podaFactor(r.variety, week, yi);
  if (moved && fn == null)
    return { value: null, why: "sinFactor", week, missing: week };
  if (base == null) return { value: null, why: "sinKg" };
  const opt = podaOptimalWeeks(r.variety, yi);
  return {
    value: moved ? base * fn : base,
    why: "ok",
    week,
    yi,
    moved,
    podaMovida: week !== r.base_prune,
    fn,
    optText: opt ? opt.text : null,
    fopt: opt ? opt.factor : null,
    valueOpt: opt ? base * opt.factor : null,
  };
}

// Escenario guardado cuyos ajustes se VEN en el cuadro: el que está resaltado (clic en su nombre en la lista). Mientras tanto el cuadro es de
// solo lectura: lo que se edita es el escenario actual, no ese. null = se ven (y se editan) los ajustes actuales.
function gridViewScenario() {
  const hl = state.highlightScenario;
  const s =
    hl && hl !== "__current__"
      ? state.scenarios.find((x) => x.id === hl) || null
      : null;
  return ForecastEscenario.es(s) ? null : s; // un Forecast no tiene ajustes que mostrar en el Editor
}

// Al resaltar un escenario guardado, el filtro de Campaña pasa a la campaña que ESE escenario modifica (la del mayor número de bloques si toca varias),
// para que el gráfico, el Editor y los indicadores muestren su efecto: con el filtro vacío («Todos») hay varias campañas a la vista y el resaltado no se
// aplica. Si el filtro ya es una sola campaña de las que el escenario toca, se deja como está. Devuelve el texto para avisar, o null si no cambió nada.
function scenarioFocusCampaign(id) {
  const s = state.scenarios.find((x) => x.id === id);
  if (!s) return null;
  const count = new Map();
  Object.keys(s.overrides || {}).forEach((k) => {
    const c = k.split("|")[1];
    if (c) count.set(c, (count.get(c) || 0) + 1);
  });
  const camps = [...count.keys()].sort(
    (a, b) =>
      count.get(b) - count.get(a) || campaignOrder(a) - campaignOrder(b),
  );
  if (!camps.length) return null;
  const sel = getFilterValue("campaign");
  if (sel.size === 1 && camps.includes([...sel][0])) return null;
  sel.clear();
  sel.add(camps[0]);
  refreshFilters();
  return `Filtro de Campaña: ${camps[0]}${camps.length > 1 ? ` (la que más modifica «${s.name}»; también toca ${camps.slice(1).join(", ")})` : ""}.`;
}

// Todo lo que el cuadro necesita saber de un bloque (una celda-campaña). Con `soloActual` = true ignora el escenario resaltado y usa siempre los
// ajustes actuales (lo que necesita la exportación a Excel: el resumen y el detalle tienen que salir del mismo escenario).
function gridCellModel(r, soloActual = false) {
  const key = rowKey(r);
  const info = _gridYieldIndex.get(key) || {
    value: null,
    estimated: false,
    sourceCampaign: null,
    averagedOver: null,
  };
  const vs = soloActual ? null : gridViewScenario();
  const o = (vs ? vs.overrides || {} : state.overrides)[key] || {};
  const calc = gridYieldCalc(r, info.value, o);
  return {
    key,
    basePrune: r.base_prune ?? null,
    hecha: podaHecha(key),
    baseYield: info.value,
    estimated: info.estimated,
    srcCamp: info.sourceCampaign,
    avgOver: info.averagedOver,
    prune: o.targetPrune ?? r.base_prune ?? null,
    yieldTyped: capYield(o.targetYield ?? null),
    yieldCalc: calc.value,
    calc,
    kg: gridScenarioKg(r, o),
    kgBase: baseCurveFor(r).reduce((a, b) => a + b, 0),
    sinCurva: !!r._sinCurvaPropia,
    cond: r.condition || "",
    // Lo que comparan los filtros de arriba (los mismos campos que filteredRows).
    f: {
      company: r.company,
      campaign: r.campaign,
      sector: r.sector,
      module: r.module,
      variety: r.variety,
      licenciatario: r.licenciatario || "—",
      condition: r.condition || "—",
      engineer: r.engineer,
    },
  };
}

// Lunes (ms, UTC) de la semana ISO `w` del año `y` (la semana 1 es la que trae el 4 de enero) y semanas reales entre dos semanas ISO: así un año cuenta 52 o 53 semanas (2026 y 2032 tienen 53).
function isoMonday(y, w) {
  const j4 = Date.UTC(y, 0, 4);
  return (
    j4 - ((new Date(j4).getUTCDay() + 6) % 7) * 864e5 + (w - 1) * 7 * 864e5
  );
}
function isoWeeksBetween(y1, w1, y2, w2) {
  return Math.round((isoMonday(y2, w2) - isoMonday(y1, w1)) / (7 * 864e5));
}

// Semanas entre la poda de la campaña ANTERIOR y la de esta: semanas ISO reales entre las dos fechas. Si la poda cae en la misma semana un año después son 52 (o 53 si entre las dos hay un año
// de 53 semanas); lo que pasa del año pertenece al otro año: la celda muestra el total (69) y el globo lo desglosa («1 año + 17»). El año de cada poda lo da la regla del Gantt (ganttYear: las semanas 41 a 52 son del año
// anterior al de la campaña), así una poda en la 49 seguida de otra en la 2 cuenta 57 semanas y no 5.
// Con la poda vigente de cada campaña (la editada a mano si la hay): al mover una poda cambian las semanas hacia ella y desde ella. Sin semana de poda en alguna de las dos no se inventa: null.
function gridCycleWeeks(prunePrev, campPrev, prune, camp) {
  const yp = ganttYear(campPrev, prunePrev),
    yn = ganttYear(camp, prune);
  if (prunePrev == null || prune == null || yp == null || yn == null)
    return null;
  return isoWeeksBetween(yp, prunePrev, yn, prune);
}
// Semanas de «un año» desde esa poda hasta la misma semana del año siguiente: 52, o 53.
function gridYearWeeks(prunePrev, campPrev) {
  const yp = ganttYear(campPrev, prunePrev);
  return isoWeeksBetween(yp, prunePrev, yp + 1, prunePrev);
}

// Primera campaña de un bloque (o sin campaña anterior): semanas desde la fecha de siembra («Fechas_Siembra») hasta la poda de esta campaña, en el mismo
// calendario (semanas ISO reales, de 52 o 53 por año). Sin fecha de siembra, o sin «Tiempos» para esa poda, no se inventa: null.
function gridSowWeeks(r, prune, camp) {
  if (!r || prune == null || typeof SOWING === "undefined") return null;
  const it = SOWING.items.get(sowingKey(r.company, r.module, r.variety));
  const yn = ganttYear(camp, prune);
  const mn =
    PODA_META[
      [String(r.company || "").toUpperCase(), r.variety, prune].join("|")
    ];
  if (!it || yn == null || !mn || mn.tiempo_formacion == null) return null;
  const [y, m, dd] = it.iso.split("-").map(Number);
  const iso = ganttIsoNow(new Date(y, m - 1, dd));
  return isoWeeksBetween(iso.year, iso.week, yn, prune);
}

function gridRowData(gid) {
  const g = _gridGroups.get(gid);
  const d = {
    _id: gid,
    company: g.company,
    module: g.module,
    variety: g.variety,
    varietyRaw: g.varietyRaw || g.variety,
    licenciatario: g.licenciatario,
    _ord: g.ord,
    _c: _gridCamps.map(() => null),
  };
  g.rs.forEach((r, i) => {
    if (!r) return;
    const c = gridCellModel(r);
    d._c[i] = c;
    d[gridF(i, "p")] = c.prune;
    d[gridF(i, "y")] = c.yieldTyped;
    d[gridF(i, "m")] = c.yieldCalc;
    d[gridF(i, "b")] = c.baseYield;
    d[gridF(i, "k")] = c.kg;
  });
  // Semanas de la campaña: de su poda a la de la campaña siguiente (la última no tiene siguiente), con las podas vigentes (las editadas a mano mueven la columna).
  // En la primera campaña del bloque se calcula además la distancia desde la siembra, que solo se muestra en el globo.
  g.rs.forEach((r, i) => {
    const c = d._c[i],
      cp = i > 0 ? d._c[i - 1] : null,
      cn = d._c[i + 1];
    if (!r || !c) return;
    if (!cp) c.sowWeeks = gridSowWeeks(r, c.prune, _gridCamps[i]);
    if (!cn) return;
    c.restPodas = [c.prune, cn.prune]; // para el globo
    c.rest = gridCycleWeeks(
      c.prune,
      _gridCamps[i],
      cn.prune,
      _gridCamps[i + 1],
    );
    d[gridF(i, "d")] = c.rest;
  });
  d._rank = gridRowRank(d);
  return d;
}

// Orden del cuadro: primero las filas con alguna celda que coincide con el filtro de arriba (0), después las atenuadas (1); dentro de cada
// grupo, el orden de siempre (empresa, módulo, variedad = _ord). Solo depende del filtro, no de lo editado, así una fila no salta al editarla.
const gridRowRank = (d) =>
  d._c.some((c) => c && editGridRowMatchesFilter(c.f)) ? 0 : 1;
// Tabulator da prioridad al ÚLTIMO criterio de la lista (comprobado): primero el orden de siempre, al final el rango (el que manda).
const EDIT_GRID_SORT = [
  { column: "_ord", dir: "asc" },
  { column: "_rank", dir: "asc" },
];

// Recalcula el rango de cada fila con el filtro vigente y reordena. No quita ninguna fila.
function editGridResort() {
  if (!editGridTable) return;
  const upd = [];
  editGridTable.getRows().forEach((row) => {
    const d = row.getData();
    const rank = gridRowRank(d);
    if (d._rank !== rank) upd.push({ _id: d._id, _rank: rank });
  });
  if (upd.length) editGridTable.updateData(upd);
  try {
    editGridTable.setSort(EDIT_GRID_SORT);
  } catch {
    /* tabla aún sin pintar: se ordena al construirse */
  }
}

function editGridBuildData() {
  _gridYieldIndex = buildYieldFallbackIndex(rows);
  _gridCamps = uniq(rows.map((r) => r.campaign)).sort(
    (a, b) => campaignOrder(a) - campaignOrder(b),
  );
  _gridGroups = new Map();
  _gridKeyIndex = new Map();
  // Detectar bloques con doble condición en el mismo (company, module, variety) para no sobrescribirlos
  const condByBase = new Map();
  rows.forEach((r) => {
    const bk = [r.company, r.module, r.variety].join("|");
    if (!condByBase.has(bk)) condByBase.set(bk, new Set());
    condByBase.get(bk).add(r.condition || "");
  });
  rows.forEach((r) => {
    const bk = [r.company, r.module, r.variety].join("|");
    const splitCond = (condByBase.get(bk)?.size || 0) > 1;
    const gid = splitCond ? `${bk}|${r.condition || ""}` : bk;
    if (!_gridGroups.has(gid)) {
      _gridGroups.set(gid, {
        company: r.company,
        module: r.module,
        variety: splitCond && r.condition ? `${r.variety} (${r.condition})` : r.variety,
        varietyRaw: r.variety,
        licenciatario: r.licenciatario || "—",
        rs: _gridCamps.map(() => null),
      });
    }
    const i = _gridCamps.indexOf(r.campaign);
    _gridGroups.get(gid).rs[i] = r;
    _gridKeyIndex.set(rowKey(r), { gid, i });
  });
  const nat = (a, b) =>
    String(a ?? "").localeCompare(String(b ?? ""), "es", { numeric: true });
  const ids = [..._gridGroups.keys()].sort((x, y) => {
    const a = _gridGroups.get(x),
      b = _gridGroups.get(y);
    return (
      nat(a.company, b.company) ||
      nat(a.module, b.module) ||
      nat(a.variety, b.variety)
    );
  });
  ids.forEach((id, n) => {
    _gridGroups.get(id).ord = n;
  });
  return ids.map(gridRowData);
}

function editGridUpdateCount() {
  // "combinaciones" = el total en el archivo (la tabla siempre las muestra todas).
  // "editables ahora" = cuántas de esas coinciden con el filtro activo (0 si no hay filtro).
  // "modificadas" = TODOS los ajustes activos, aunque estén fuera del filtro actual — es lo
  // que realmente se guarda al hacer clic en "Guardar escenario".
  const editableNow = editGridIsFilterActive() ? filteredRows().length : 0;
  const totalModified = rows.filter((r) => state.overrides[rowKey(r)]).length;
  if ($("editGridCount")) {
    const base = `${_gridGroups.size} módulo-variedad · ${rows.length} bloques`;
    $("editGridCount").textContent = editGridIsFilterActive()
      ? `${base} · ${editableNow} editables con el filtro actual · ${totalModified} modificados en total`
      : `${base} · elige un filtro arriba para poder editar · ${totalModified} modificados en total`;
  }
  if ($("editGridResetAll"))
    $("editGridResetAll").disabled = !editGridIsFilterActive();
}

function editGridApplyRow(data) {
  const pruneVal = num(data.prune);
  const yieldVal = num(data.yieldVal);
  const before = state.overrides[data._key] || null;
  const targetPrune = podaHecha(data._key)
    ? before
      ? (before.targetPrune ?? null)
      : null
    : pruneVal != null && pruneVal !== data._basePrune
      ? pruneVal
      : null; // una poda ya hecha no se mueve
  const targetYield =
    yieldVal != null && yieldVal >= 0 ? capYield(yieldVal) : null; // digitado: vacío = sin ajuste; aunque sea igual al base, manda tal cual; tope 5.00

  const unchanged = before
    ? targetPrune === (before.targetPrune ?? null) &&
      targetYield === (before.targetYield ?? null)
    : targetPrune == null && targetYield == null;
  if (!unchanged)
    undoPush(
      data._key,
      before,
      `${data.company} · Mód ${data.module} · ${data.variety} · ${data.campaign}`,
    );
  if (targetPrune == null && targetYield == null) {
    delete state.overrides[data._key];
  } else {
    state.overrides[data._key] = { targetPrune, targetYield };
  }
  // markScenarioDirty() antes: editGridUpdateCount() lee _scenarioDirty para la barra de
  // guardar, así que tiene que estar ya actualizado cuando se llama.
  markScenarioDirty();
  editGridUpdateCount();
  scheduleRenderSim();
}

// Cambia UN ajuste desde fuera de la tabla (hoy: el Gantt de poda de la pestaña de Escenarios). ov = el ajuste completo
// { targetPrune, targetYield } o null para quitarlo. Deja todo al día igual que una edición en la tabla: la celda del
// Editor, los contadores, la barra de guardar y la curva. Es el único sitio por donde el Gantt escribe ajustes.
function applyOverrideChange(key, ov) {
  if (ov && (ov.targetPrune != null || ov.targetYield != null)) {
    state.overrides[key] = {
      targetPrune: ov.targetPrune ?? null,
      targetYield: capYield(ov.targetYield ?? null),
    };
  } else {
    delete state.overrides[key];
  }
  gridRefreshKey(key);
  markScenarioDirty();
  editGridUpdateCount();
  scheduleRenderSim();
}

// Poda ya hecha de un bloque según el histórico de podas (PodasReal, opcional): { week, year } o null. Una poda hecha no se puede mover: ni en el Gantt ni en el Editor.
const podaHecha = (key) =>
  typeof PodasReal !== "undefined" ? PodasReal.hecha(key) : null;

// Semana de poda de un bloque (week = null o la del presupuesto => se quita ese ajuste). Conserva el kg/planta que ya
// tuviera ajustado el bloque. Devuelve false si el bloque no existe en el presupuesto cargado o su poda ya se hizo.
function setPruneOverride(key, week) {
  const r = rows.find((x) => rowKey(x) === key);
  if (!r || podaHecha(key)) return false;
  const o = state.overrides[key] || {};
  const targetPrune =
    week != null && week !== (r.base_prune ?? null) ? week : null;
  applyOverrideChange(key, { targetPrune, targetYield: o.targetYield ?? null });
  return true;
}

// Vuelve a calcular la fila del cuadro a la que pertenece un bloque (tras un ajuste hecho en el Gantt,
// un deshacer o una edición del propio cuadro): poda, kg/planta y kg de todas sus campañas.
function gridRefreshKey(key) {
  const ix = _gridKeyIndex.get(key);
  if (!editGridTable || !ix) return;
  try {
    const row = editGridTable.getRow(ix.gid);
    if (row) {
      row.update(gridRowData(ix.gid));
      row.reformat();
    }
  } catch {
    /* la tabla aún no se pintó: se pone al día cuando se reconstruya */
  }
}

const gridCellEditable = (cell, i, campo = "y") => {
  if (gridViewScenario()) return false;
  const c = cell.getData()._c[i];
  return !!c && editGridRowMatchesFilter(c.f) && !(campo === "p" && c.hecha);
};
const gridNA = '<span class="gc-na">—</span>';

function gridFmtPrune(cell, i) {
  const c = cell.getData()._c[i];
  if (!c) return gridNA;
  const v = cell.getValue();
  const lock = c.hecha
    ? `<span class="cell-lock" title="Ya podado: ${PodasReal.texto(c.hecha)} (histórico de podas). No se puede cambiar.">🔒</span>`
    : "";
  if (v == null) return lock;
  return (
    (v !== c.basePrune
      ? `<span class="cell-mod" title="Base real: ${c.basePrune ?? "sin dato"}">${v}</span>`
      : v) + lock
  );
}

// Semanas de la campaña: de su poda a la de la campaña siguiente (ver gridCycleWeeks); lo que pasa de un año se muestra el total corrido (69) y el globo trae las fechas y los días.
// En la primera campaña del bloque el globo dice además cuántas semanas pasaron desde la siembra hasta su poda.
function gridFmtRest(cell, i) {
  const c = cell.getData()._c[i];
  if (!c) return gridNA;
  const v = cell.getValue();
  const d = cell.getData();
  const sowRec = SOWING.items.get(
    sowingKey(d.company, d.module, d.varietyRaw || d.variety),
  );
  const sowFecha = sowRec?.iso ? sowRec.iso.split("-").reverse().join("/") : "sin fecha";
  const sow =
    c.sowWeeks == null
      ? ""
      : ` ${
          c.sowWeeks > 52
            ? `Plantación sembrada hace ${c.sowWeeks} semanas: ya tuvo campañas anteriores que no están en el presupuesto.`
            : c.sowWeeks < 0
              ? `La poda de ${_gridCamps[i]} cae ${Math.abs(c.sowWeeks)} semanas antes de la siembra.`
              : `Desde la siembra (${sowFecha}) hasta esa poda: ${c.sowWeeks} semanas.`
        }`;
  if (v == null)
    return `<span class="gc-na" title="${i === _gridCamps.length - 1 ? `${_gridCamps[i]} es la última campaña del presupuesto: no hay poda siguiente.` : "Este bloque no tiene semana de poda en esta campaña o en la siguiente: no se puede calcular."}${sow}">—</span>`;
  const [pa, pn] = c.restPodas,
    anio = gridYearWeeks(pa, _gridCamps[i]);
  const fecha = (camp, w) =>
    new Date(isoMonday(ganttYear(camp, w), w))
      .toISOString()
      .slice(0, 10)
      .split("-")
      .reverse()
      .join("/");
  const how = `De la poda de ${_gridCamps[i]} (semana ${pa}, ${fecha(_gridCamps[i], pa)}) a la de ${_gridCamps[i + 1]} (semana ${pn}, ${fecha(_gridCamps[i + 1], pn)}): ${v} semanas = ${v * 7} días${v > anio ? ` = 1 año (${anio} semanas) + ${v - anio} del otro año` : ""}.${sow}`;
  return `<span title="${how}">${v}</span>`;
}

// kg/planta digitado: mientras no se escriba nada muestra, en gris, el kg/planta base como punto de partida (no es un ajuste: la celda sigue vacía).
function gridFmtTyped(cell, i) {
  const c = cell.getData()._c[i];
  if (!c) return gridNA;
  const v = cell.getValue();
  if (v == null || v === "")
    return c.baseYield == null
      ? ""
      : `<span class="gc-default" title="kg/planta base (${Number(c.baseYield).toFixed(2)}), solo de partida: no es un ajuste. Escribe un valor para que mande en lugar del calculado.">${Number(c.baseYield).toFixed(2)}</span>`;
  return `<span class="cell-mod" title="Digitado: manda tal cual (kg = ${Number(v).toFixed(2)} × plantas). Base: ${c.baseYield != null ? c.baseYield.toFixed(2) : "sin dato"}">${Number(v).toFixed(2)}</span>`;
}

// kg/planta base: el del presupuesto, o el estimado (con punto y explicación) cuando el bloque no trae el propio.
function gridFmtBase(cell, i) {
  const data = cell.getData();
  const c = data._c[i];
  if (!c) return gridNA;
  const v = cell.getValue();
  if (v == null) return "";
  const txt = Number(v).toFixed(2);
  if (c.estimated)
    return `<span class="est-val" title="${yieldEstimateTooltip({ campaign: _gridCamps[i], variety: data.variety }, { sourceCampaign: c.srcCamp, averagedOver: c.avgOver })}">${txt}</span>`;
  return txt;
}

function gridFmtKg(cell, i) {
  const c = cell.getData()._c[i];
  if (!c) return gridNA;
  const txt = fmt(c.kg);
  if (c.sinCurva)
    return `<span class="est-val" title="Este bloque no tiene curva de cosecha en el Excel: sus kg no entran al total de la curva">${txt}</span>`;
  return Math.abs(c.kg - c.kgBase) > 0.5
    ? `<span class="cell-mod" title="${escapeHtml(baseLabel())}: ${fmt(c.kgBase)} kg">${txt}</span>`
    : txt;
}

// kg/planta calculado: el del presupuesto llevado a la semana de poda elegida (cambia al mover la poda; no depende de lo digitado). El globo
// dice la cuenta y cuánto sería en la semana óptima. Sin dato se deja «—» y el globo explica por qué (nunca se inventa).
function gridFmtYieldCalc(cell, i) {
  const data = cell.getData();
  const c = data._c[i];
  if (!c) return gridNA;
  const q = c.calc;
  if (q.value == null) {
    const why =
      {
        sinMatriz: "Sin matriz de poda cargada («Carga de Datos»)",
        sinPoda: "El bloque no tiene semana de poda en el presupuesto",
        sinFactor: `La matriz de poda no tiene factor para ${data.variety} en la poda ${q.missing ?? c.basePrune}`,
        sinKg: "El bloque no tiene kg/planta base",
      }[q.why] || "";
    return `<span class="gc-na" title="${why}: no se puede calcular el kg/planta con la poda elegida">—</span>`;
  }
  const how = q.enos
    ? `kg/plt base ${c.baseYield.toFixed(2)} ajustado por ENOS (Hoja4: ${Math.round((q.fn || 1) * 100)}%) → ${Number(q.value).toFixed(2)}`
    : q.sinMatriz
    ? `Sin matriz de poda (solo ENOS): kg/plt base ${c.baseYield.toFixed(2)}`
    : q.moved
    ? `kg/plt del Excel ${c.baseYield.toFixed(2)} × factor de la matriz de la poda ${q.podaMovida ? "elegida" : "del presupuesto"} (${q.week}) en ${PODA_YEAR_TYPES[q.yi].label.toLowerCase()} ${q.fn.toFixed(2)}`
    : `Poda sin mover (${c.basePrune}) y año neutral: es el kg/plt del Excel ${c.baseYield.toFixed(2)}`;
  const opt =
    q.valueOpt != null
      ? `. En su semana óptima (${q.optText}) sería ${Number(q.valueOpt).toFixed(2)}`
      : "";
  const cls = q.enos ? ' class="cell-mod"' : "";
  return `<span${cls} title="${how}${opt}">${Number(q.value).toFixed(2)}</span>`;
}

// Encabezado de cada campaña del Editor: <= 27/28 es base fija; >= 28/29 permite cambiar la fase ENOS (Hoja4 Q:AB).
function gridYearHeader(camp) {
  const wrap = document.createElement("div");
  wrap.className = "yt-head";
  const name = document.createElement("span");
  name.textContent = camp;
  if (!escCampPermiteEnos(camp)) {
    const tag = document.createElement("span");
    tag.className = "yt-na";
    tag.textContent = "Base fija (≤ 27/28)";
    tag.title = "Hasta la campaña 27/28 los datos ya están cerrados/ajustados: no se aplica cambio ENOS ni matriz de poda.";
    wrap.append(name, tag);
    return wrap;
  }
  const baseFase = escFaseEnosBase(camp);
  const curFase = ESC_ENOS_OVERRIDE[camp] || baseFase;
  const sel = document.createElement("select");
  sel.className = "yt-sel yt-1";
  sel.setAttribute("aria-label", `Fase ENOS campaña ${camp}`);
  ESC_ENOS_FASES.forEach((f) => {
    const op = document.createElement("option");
    op.value = f;
    op.textContent = `ENOS: ${f}`;
    if (f === curFase) op.selected = true;
    sel.appendChild(op);
  });
  sel.title = "Factor climático ENOS (Hoja4 Q:AB). Multiplica el rendimiento de todos los bloques de esta campaña (>= 28/29). La matriz de poda está desactivada.";
  ["mousedown", "mouseup", "click", "dblclick", "pointerdown"].forEach((ev) =>
    sel.addEventListener(ev, (x) => x.stopPropagation()),
  );
  sel.addEventListener("change", () => {
    if (sel.value === baseFase) delete ESC_ENOS_OVERRIDE[camp];
    else ESC_ENOS_OVERRIDE[camp] = sel.value;
    gridRefreshAll();
    markScenarioDirty();
    scheduleRenderSim();
    if (typeof renderGanttEdit === "function") renderGanttEdit();
  });
  wrap.append(name, sel);
  return wrap;
}

// Vuelve a calcular todas las filas del cuadro (al cambiar el tipo de año de una campaña).
function gridRefreshAll() {
  if (!editGridTable) return;
  editGridTable.getRows().forEach((row) => {
    const id = row.getData()._id;
    if (_gridGroups.has(id)) {
      row.update(gridRowData(id));
      row.reformat();
    }
  });
}

// Campañas que llevan columnas en el cuadro: las elegidas en el filtro «Campaña» (menos columnas = menos celdas que pintar y que desplazar);
// sin campaña elegida se muestran todas. Los datos de todas las campañas siguen en las filas: solo se dibujan las columnas de estas.
let _gridColsSig = "";
function gridVisibleCampIdx() {
  const sel = new Set(getFilterValue("campaign"));
  const idx = _gridCamps.map((c, i) => i).filter((i) => sel.has(_gridCamps[i]));
  return idx.length ? idx : _gridCamps.map((c, i) => i);
}

// Columna «Semana campaña» del Editor: visible. Con false se oculta (el cálculo —gridCycleWeeks, gridSowWeeks— sigue activo).
const GRID_SHOW_REST = true;

function editGridColumns() {
  const fixed = [
    {
      title: "Empresa",
      field: "company",
      frozen: _gridFrozen,
      width: 74,
      headerSort: false,
    },
    {
      title: "Módulo",
      field: "module",
      frozen: _gridFrozen,
      width: 70,
      headerSort: false,
    },
    {
      title: "Variedad",
      field: "variety",
      frozen: _gridFrozen,
      width: 118,
      headerSort: false,
    },
    {
      title: "Breeder",
      field: "licenciatario",
      frozen: _gridFrozen,
      width: 92,
      headerSort: false,
    },
  ];
  const vis = gridVisibleCampIdx();
  _gridColsSig = vis.join(",");
  const groups = vis.map((i) => ({
    title: _gridCamps[i],
    titleFormatter: () => gridYearHeader(_gridCamps[i]),
    headerHozAlign: "center",
    headerSort: false,
    columns: [
      {
        title: "Poda",
        field: gridF(i, "p"),
        hozAlign: "right",
        width: 68,
        headerSort: false,
        editor: numericTextEditor,
        editorParams: { min: 1, max: 52 },
        editable: (cell) => gridCellEditable(cell, i, "p"),
        formatter: (cell) => gridFmtPrune(cell, i),
      },
      {
        title: "Semana campaña",
        field: gridF(i, "d"),
        visible: GRID_SHOW_REST,
        hozAlign: "right",
        width: 128,
        headerSort: false,
        headerTooltip:
          "Semanas ISO reales que dura esta campaña: de su poda a la poda de la campaña siguiente (en el globo de cada celda, las fechas y los días: × 7). Con la misma semana de poda un año después son 52 (53 si entre las dos hay un año de 53 semanas: 2026, 2032); lo que pasa del año se muestra el total corrido (69) y el globo dice «1 año + 17 semanas del año siguiente». La última campaña no tiene siguiente: «—». En la primera campaña de un bloque nuevo, el globo dice además las semanas desde la siembra («Fechas_Siembra») hasta su poda. Se mueve al editar una poda: usa la poda vigente de cada campaña (la editada, la del escenario que se ve o, si no hay, la del presupuesto). No se edita.",
        formatter: (cell) => gridFmtRest(cell, i),
      },
      {
        title: "kg/plt ppto",
        field: gridF(i, "b"),
        hozAlign: "right",
        width: 96,
        headerSort: false,
        headerTooltip:
          "kg/planta del presupuesto (con punto cuando es un estimado de otras campañas). No se edita.",
        formatter: (cell) => gridFmtBase(cell, i),
      },
      {
        title: "kg/plt calc.",
        field: gridF(i, "m"),
        hozAlign: "right",
        width: 96,
        headerSort: false,
        headerTooltip:
          "kg/planta calculado: el kg/planta del Excel × el factor de la matriz de la semana de poda que elegiste (con el tipo de año de la campaña), igual que el F-PYA original. Mismo kg/planta, misma semana y mismo año dan el mismo resultado. Sin mover la poda y con año neutral es el del Excel. No depende de lo que digites. En su globo dice cuánto sería en la semana óptima. No se edita.",
        formatter: (cell) => gridFmtYieldCalc(cell, i),
      },
      {
        title: "kg/plt digitado",
        field: gridF(i, "y"),
        hozAlign: "right",
        width: 112,
        headerSort: false,
        editor: numericTextEditor,
        editorParams: {
          min: 0,
          max: YIELD_MAX,
          clampMax: true,
          initial: (cell) => {
            const c = cell.getData()._c[i];
            return c && c.baseYield != null
              ? Number(c.baseYield).toFixed(2)
              : null;
          },
        },
        headerTooltip:
          "kg/planta que escribes tú (máximo 5.00: si escribes más, queda en 5.00). Manda tal cual: kg = digitado × plantas, sin el factor de la matriz de poda (la semana de poda solo corre la cosecha en el tiempo). En gris, mientras no escribas nada, el kg/planta base como punto de partida (no es un ajuste); al editar la celda arranca con ese valor.",
        editable: (cell) => gridCellEditable(cell, i),
        formatter: (cell) => gridFmtTyped(cell, i),
      },
      {
        title: "kg",
        field: gridF(i, "k"),
        hozAlign: "right",
        width: 96,
        headerSort: false,
        headerTooltip:
          "kg del escenario: usa el kg/planta digitado si hay uno (o el del presupuesto) y la semana de poda elegida. No se edita.",
        formatter: (cell) => gridFmtKg(cell, i),
      },
    ],
  }));
  // Columnas ocultas solo para ordenar (filas del filtro primero): rango y orden de siempre. Van AL FINAL: si fueran lo primero, como no son
  // «fijas» Tabulator tomaría las cuatro columnas fijas de arriba por columnas fijas de la DERECHA y, al desplazar de costado, quedarían
  // pegadas al borde equivocado y tapándose entre sí (Empresa y Módulo desaparecían).
  const sortOnly = [
    {
      title: "",
      field: "_rank",
      visible: false,
      sorter: "number",
      headerSort: false,
    },
    {
      title: "",
      field: "_ord",
      visible: false,
      sorter: "number",
      headerSort: false,
    },
  ];
  return [...fixed, ...groups, ...sortOnly];
}

// Resaltado por CELDA (nunca se oculta nada): una celda que coincide con los filtros de arriba queda
// editable y completa; las demás se ven atenuadas y de solo lectura. Además, las celdas que pertenecen
// al escenario resaltado (clic en su nombre) se tiñen con su color.
function editGridRowFormatter(row) {
  const data = row.getData();
  const mt = data._c.map((c) => !!c && editGridRowMatchesFilter(c.f));
  const anyMatch = mt.some(Boolean);
  const hl = state.highlightScenario;
  const scenario =
    hl && hl !== "__current__"
      ? state.scenarios.find((s) => s.id === hl)
      : null;
  row.getCells().forEach((cell) => {
    const el = cell.getElement();
    const m = gridFieldRe.exec(cell.getColumn().getField());
    if (!m) {
      el.style.opacity = anyMatch ? "1" : "0.42";
      return;
    }
    const i = +m[1],
      k = m[2],
      c = data._c[i];
    const belongs = !!(
      scenario &&
      c &&
      scenario.overrides &&
      scenario.overrides[c.key]
    );
    el.style.background = belongs
      ? hexToRgba(scenario.color || EVERGREEN_PALETTE[1], 0.28)
      : "";
    el.style.fontWeight = belongs ? "700" : "400";
    el.style.opacity = mt[i] ? "1" : "0.42";
    // La condición del bloque en esa campaña se ve por el color de sus cinco celdas (celeste = Convencional, durazno = Orgánico; ver styles.css).
    const cond =
      c && /org/i.test(c.cond)
        ? "org"
        : c && /conv/i.test(c.cond)
          ? "conv"
          : "";
    el.classList.toggle("cond-conv", cond === "conv");
    el.classList.toggle("cond-org", cond === "org");
    el.title = c && c.cond ? c.cond : "";
    if (gridEditableField(k)) {
      el.classList.toggle("editable-cell", mt[i]);
      el.style.cursor = mt[i] ? "text" : "default";
    }
  });
}

// Con una campaña filtrada, el cuadro se desplaza solo hasta ella.
let _gridScrollSig = "";
function editGridScrollToCampaign(force) {
  const sel = [...getFilterValue("campaign")].sort(
    (a, b) => campaignOrder(a) - campaignOrder(b),
  );
  const sig = sel.join("|");
  if (!force && sig === _gridScrollSig) return;
  _gridScrollSig = sig;
  if (!editGridTable) return;
  const i = sel.length ? _gridCamps.indexOf(sel[0]) : -1;
  if (!_gridCamps.length) return;
  // scrollToColumn devuelve una promesa que se rechaza si las columnas aún se están reconstruyendo o la tabla
  // está oculta: no es un error, simplemente no hay a dónde desplazarse todavía.
  try {
    const done = editGridTable.scrollToColumn(
      i >= 0 ? gridF(i, "p") : gridF(0, "p"),
      "left",
      false,
    );
    if (done && done.catch) done.catch(() => {});
  } catch {
    /* tabla oculta */
  }
}

// rowFormatter solo se re-ejecuta solo cuando Tabulator (re)pinta una fila; al cambiar el resaltado de
// escenario o el filtro de arriba hay que forzarlo en las filas ya pintadas.
function refreshEditGridVisuals() {
  if (
    editGridTable &&
    _gridCamps.length &&
    gridVisibleCampIdx().join(",") !== _gridColsSig
  )
    editGridTable.setColumns(editGridColumns()); // cambió la campaña elegida
  editGridResort();
  editGridTable?.getRows().forEach((r) => r.reformat());
  editGridScrollToCampaign(false);
}

// Aplica la celda-campaña `i` de una fila del cuadro al escenario actual (con deshacer).
function gridApplyCell(data, i) {
  const c = data._c[i];
  if (!c || gridViewScenario()) return; // viendo los ajustes de un escenario guardado: no se escribe nada
  editGridApplyRow({
    _key: c.key,
    _basePrune: c.basePrune,
    prune: data[gridF(i, "p")],
    yieldVal: data[gridF(i, "y")],
    company: data.company,
    module: data.module,
    variety: data.variety,
    campaign: _gridCamps[i],
  });
}

const SIDE_BY_SIDE_MQ = window.matchMedia("(min-width: 1100px)"); // el mismo corte de styles.css para «Lado a lado» (#page-sim.sbs)
// Alto del cuadro del Editor: el mismo que el del Gantt de poda (encabezado + las filas que caben en la pantalla, ver ganttVisibleRows).
function editGridHeight() {
  const tbl = $("editGridTable");
  const fluid = tbl?.closest(".zoom-modal.zoom-fluido"); // ventana grande «fluida»: la cabecera sube al bajar, así que la tabla puede usar el alto de toda la ventana
  if (fluid) return Math.max(320, Math.round(fluid.clientHeight - 76));
  const win = tbl?.closest(".zoom-body"); // dentro de la ventana grande: todo el alto que queda (menos el aviso de cambios sin guardar)
  if (win)
    return Math.max(
      320,
      Math.round(
        win.clientHeight -
          (tbl.getBoundingClientRect().top - win.getBoundingClientRect().top) -
          56,
      ),
    );
  const side = SIDE_BY_SIDE_MQ.matches
    ? tbl?.closest("#page-sim.sbs .sim-right .sim-tab-panel")
    : null; // «Lado a lado»: el panel tiene alto fijo, así que la tabla llena lo que queda debajo del título
  if (side) {
    const top =
      tbl.getBoundingClientRect().top -
      side.getBoundingClientRect().top +
      side.scrollTop;
    return Math.max(
      220,
      Math.floor(
        side.clientHeight -
          top -
          parseFloat(getComputedStyle(side).paddingBottom) -
          2,
      ),
    );
  }
  if (
    typeof ganttLayout === "function" &&
    typeof ganttVisibleRows === "function"
  ) {
    const lay = ganttLayout(true);
    return Math.max(
      340,
      Math.round(
        lay.headerH +
          ganttVisibleRows(Math.max(_gridGroups.size, 1), true) * lay.rowH +
          16,
      ),
    ); // antes el mínimo era 460: en ventanas bajas no se podía achicar
  }
  return 460;
}
// Columnas fijas (Empresa, Módulo, Variedad y Breeder = 354 px) solo si la tabla es lo bastante ancha: en una pantalla o un panel angosto taparían casi todo y la tabla
// no se podría desplazar con comodidad. Bajo ese ancho se sueltan y se desplazan junto con el resto.
const GRID_FREEZE_MIN_W = 820;
let _gridFrozen = true;
function editGridResponsive() {
  const w = $("editGridTable")?.clientWidth || 0;
  if (!editGridTable || !w) return;
  const want = w >= GRID_FREEZE_MIN_W;
  if (want === _gridFrozen) return;
  _gridFrozen = want;
  try {
    editGridTable.setColumns(editGridColumns());
  } catch (_) {
    /* tabla aún no armada */
  }
}
// Con el diseño «fitData» cada columna mide lo que dice su definición; si el panel es más ancho que ellas (una sola campaña a la vista, pantalla grande, ventana grande) sobraba una franja
// en blanco a la derecha. El ancho que sobra se reparte entre todas las columnas en proporción a su ancho base; si no sobra, vuelven a su ancho base y la tabla se desplaza como siempre.
function editGridFillWidth() {
  const holder = editGridTable?.element?.querySelector(
    ".tabulator-tableholder",
  );
  if (!holder) return;
  const cols = editGridTable
    .getColumns()
    .filter((c) => c.getField() && c.isVisible());
  const sized = cols.filter((c) => c.getDefinition().width),
    fixed = cols
      .filter((c) => !c.getDefinition().width)
      .reduce((a, c) => a + c.getWidth(), 0);
  const base = sized.reduce((a, c) => a + c.getDefinition().width, 0);
  if (!base) return;
  const avail = holder.clientWidth - fixed,
    k = Math.max(1, avail / base);
  const ws = sized.map((c) => Math.floor(c.getDefinition().width * k));
  if (k > 1)
    ws[ws.length - 1] += Math.floor(avail) - ws.reduce((x, y) => x + y, 0); // lo que se pierde al redondear va a la última columna: sin franja de unos píxeles
  sized.forEach((c, i) => {
    if (Math.abs(c.getWidth() - ws[i]) > 1) c.setWidth(ws[i]);
  }); // solo si cambia: setWidth vuelve a disparar renderComplete
}
function editGridFitHeight() {
  try {
    editGridTable?.setHeight(editGridHeight() + "px");
    editGridResponsive();
    editGridFillWidth();
  } catch (_) {
    /* tabla aún no armada */
  }
}

// Tabulator lanza «e is null» si se le pide redraw antes de armarse (Firefox y WebKit tardan más que Chrome): hasta entonces se omite.
function redrawGridTables() {
  [editGridTable, wishPriceTable].forEach((t) => t?.initialized && t.redraw(true));
}

function initEditGrid() {
  if (!window.Tabulator || !$("editGridTable") || editGridTable) return;
  editGridTable = new Tabulator("#editGridTable", editGridOptions());
  editGridTable.on("cellDblClick", editGridCellDblClick);
  editGridTable.on("cellEdited", editGridCellEdited);
  editGridTable.on("clipboardPasted", editGridClipboardPasted);
  editGridTable.on("tableBuilt", () => {
    editGridFitHeight();
    editGridUpdateCount();
    editGridScrollToCampaign(true);
  });
  editGridTable.on("renderComplete", editGridFillWidth); // tras cada redibujado (filtros, cambio de campañas, redraw) los anchos vuelven a ser los de la definición
  let _editGridResizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(_editGridResizeTimer);
    _editGridResizeTimer = setTimeout(editGridFitHeight, 120);
  });
  editGridObservePanel();
}

function editGridOptions() {
  return {
    data: editGridBuildData(),
    index: "_id",
    height: editGridHeight() + "px",
    layout: "fitData",
    rowFormatter: editGridRowFormatter,
    initialSort: EDIT_GRID_SORT,
    placeholder: "Aún no hay presupuesto cargado para ver los módulos y variedades aquí.",
    // Modo "hoja de cálculo": selección de rango tipo Excel (click y arrastrar, Shift+click,
    // flechas) + copiar/pegar. clipboardPasteAction/Parser "range" pega sobre el rango
    // seleccionado (repitiendo el patrón si el rango es más grande) en vez del default
    // "insert" (que agregaría filas nuevas, algo que no aplica acá).
    selectableRange: true,
    // Sin esto, cada redraw()/setData() (al entrar a la pantalla, al cambiar filtros…) le hace focus() a la tabla y el
    // navegador desplaza TODA la página hasta ella (está abajo): la página «bajaba sola». La selección por clic sigue igual.
    selectableRangeAutoFocus: false,
    selectableRangeColumns: true,
    selectableRangeClearCells: true,
    clipboard: true,
    clipboardPasteAction: "range",
    clipboardPasteParser: "range",
    columns: editGridColumns(),
  };
}

// "selectableRange" hace que un solo clic en una celda editable solo la SELECCIONE (para
// arrastrar/copiar/pegar como en Excel); se agrega el doble clic que la mayoría espera para editar.
function editGridCellDblClick(e, cell) {
  const m = gridFieldRe.exec(cell.getColumn().getField());
  if (m && gridEditableField(m[2]) && gridCellEditable(cell, +m[1], m[2]))
    cell.edit(true);
}

function editGridCellEdited(cell) {
  const m = gridFieldRe.exec(cell.getColumn().getField());
  if (!m || !gridEditableField(m[2])) return;
  const row = cell.getRow();
  const data = row.getData();
  gridApplyCell(data, +m[1]);
  row.update(gridRowData(data._id));
  row.reformat();
}

// El pegado por rango (Ctrl+V desde Excel) actualiza las filas con row.updateData(), que NO dispara
// "cellEdited". Se valida igual que el editor — solo celdas que coinciden con el filtro, poda 1-52,
// kg/planta >= 0; lo demás vuelve al valor vigente — y se restauran las columnas de solo lectura
// (kg/planta calculado y base, kg y los textos fijos) por si el rango pegado también las cubría.
function editGridClipboardPasted(text, rowData, pastedRows) {
  let hechas = 0; // celdas de poda ya hecha que se intentó cambiar
  undoBatch("Pegado desde Excel", () =>
    (pastedRows || []).forEach((pr) => {
      hechas += editGridPasteRow(pr);
    }),
  ); // un solo paso de deshacer para todo lo pegado
  if (hechas)
    showToast(
      `${hechas} poda${hechas === 1 ? "" : "s"} ya hecha${hechas === 1 ? "" : "s"} (histórico de podas) no se cambió${hechas === 1 ? "" : "ron"}: lo demás del pegado sí.`,
      "warn",
    );
}

// Valida y aplica una fila pegada; devuelve cuántas podas ya hechas se intentó cambiar.
function editGridPasteRow(pr) {
  const row = pr.getComponent ? pr.getComponent() : pr;
  const data = row.getData();
  if (!data._id || !_gridGroups.has(data._id)) return 0;
  let hechas = 0;
  const fresh = gridRowData(data._id);
  fresh._c.forEach((c, i) => {
    if (!c || !editGridRowMatchesFilter(c.f)) return;
    const prune = num(data[gridF(i, "p")]);
    const typedRaw = data[gridF(i, "y")];
    const yieldVal = num(typedRaw);
    const pedida = prune != null && prune >= 1 && prune <= 52 ? prune : c.prune;
    if (c.hecha && pedida !== c.prune) hechas++;
    const nextPrune = c.hecha ? c.prune : pedida;
    // digitado: un número válido lo fija; una celda vacía lo quita; lo no válido (texto, negativo) deja el que había
    const nextYield =
      yieldVal != null && yieldVal >= 0
        ? capYield(yieldVal)
        : typedRaw == null || typedRaw === ""
          ? null
          : c.yieldTyped;
    const samePrune = nextPrune === c.prune;
    const sameYield =
      nextYield === c.yieldTyped ||
      (nextYield != null &&
        c.yieldTyped != null &&
        Math.abs(nextYield - c.yieldTyped) < 1e-12);
    if (samePrune && sameYield) return;
    gridApplyCell(
      { ...fresh, [gridF(i, "p")]: nextPrune, [gridF(i, "y")]: nextYield },
      i,
    );
  });
  row.update(gridRowData(data._id));
  row.reformat();
  return hechas;
}

// También cuando cambia el ANCHO del panel sin que cambie la ventana (arrastrar el divisor de «Lado a lado», abrir o cerrar el menú lateral, pasar a la ventana grande).
function editGridObservePanel() {
  if (typeof ResizeObserver !== "function") return;
  let w0 = 0;
  new ResizeObserver(() => {
    const w = $("editGridTable")?.clientWidth || 0;
    if (w !== w0) {
      w0 = w;
      editGridFitHeight();
    }
  }).observe($("editGridTable").parentElement);
}

// Se llama cuando cambian los datos (carga de presupuesto, reset masivo): reconstruye columnas y filas
// desde cero. Para un simple cambio de filtro basta con refreshEditGridVisuals() + editGridUpdateCount().
// Aviso sobre el cuadro cuando se ven los ajustes de un escenario guardado: qué cambia ese escenario (bloques, podas, kg/planta, kg contra el presupuesto).
function editGridSyncView() {
  const el = $("gridViewBanner");
  if (!el) return;
  const vs = gridViewScenario();
  if (!vs) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  const ovs = vs.overrides || {};
  const keys = Object.keys(ovs).filter((k) => _gridKeyIndex.has(k));
  const rsOf = (k) => {
    const ix = _gridKeyIndex.get(k);
    return _gridGroups.get(ix.gid).rs[ix.i];
  };
  const nPrune = keys.filter((k) => ovs[k].targetPrune != null).length,
    nYield = keys.filter((k) => ovs[k].targetYield != null).length;
  const dKg = keys.reduce((s, k) => {
    const r = rsOf(k);
    return (
      s + gridScenarioKg(r, ovs[k]) - baseCurveFor(r).reduce((a, b) => a + b, 0)
    );
  }, 0);
  const sg = (n) =>
    `${(Math.round(n) || 0) > 0 ? "+" : (Math.round(n) || 0) < 0 ? "−" : ""}${fmt(Math.abs(n))}`;
  el.innerHTML =
    `<span class="scenario-dot" style="background:${vs.color || EVERGREEN_PALETTE[1]}"></span><span>Viendo los ajustes de <b>${escapeHtml(vs.name)}</b>: ` +
    (keys.length
      ? `${keys.length} bloque${keys.length === 1 ? "" : "s"} modificado${keys.length === 1 ? "" : "s"} (poda movida en ${nPrune}, kg/planta digitado en ${nYield}) · ${sg(dKg)} kg contra el presupuesto`
      : "no cambia ningún bloque (es igual al presupuesto)") +
    `. Solo lectura: para cambiarlos usa «Modificar» en su tarjeta.</span><button type="button" data-hl="${escapeHtml(vs.id)}">Volver a mis ajustes</button>`;
  el.hidden = false;
}

function renderEditGrid() {
  editGridSyncView();
  if (!editGridTable) {
    initEditGrid();
    return;
  }
  const data = editGridBuildData();
  editGridTable.setColumns(editGridColumns());
  editGridTable.setData(data);
  editGridFitHeight();
  editGridResort();
  editGridUpdateCount();
  _gridScrollSig = "";
  setTimeout(() => editGridScrollToCampaign(true), 0);
}

// F. ESCENARIOS GUARDADOS — crear, persistir, descargar/importar, eliminar
// Antes, state.scenarios solo vivía en memoria: "Guardar escenario" se sentía permanente pero
// desaparecía al recargar la página (a diferencia del presupuesto, que sí se guarda en
// localStorage — ver BUDGET_STORAGE_KEY en app.js). Con esto, la lista de escenarios se
// guarda en el navegador igual que el presupuesto, y sobrevive a recargar/cerrar la pestaña.
const SCENARIOS_STORAGE_KEY = "acp_dashboard_scenarios_v1";

function persistScenarios() {
  const propios = state.scenarios.filter((s) => s.id !== ForecastEscenario.ID); // el del corte activo aparece solo; de los cortes fijos se guarda la referencia
  try {
    BigStore.setItem(SCENARIOS_STORAGE_KEY, JSON.stringify(propios));
  } catch (e) {
    console.warn("No se pudieron guardar los escenarios en el navegador:", e);
  }
  if (typeof TrabajoBD !== "undefined")
    TrabajoBD.guardarEscenarios(propios); // con servidor, también a datos/dashboard.db (trabajoBD.js)
}

// Lo guardado (navegador o base) es el único camino por el que entra un color que no eligió esta pantalla, y el color va directo a atributos
// style: solo vale «#rrggbb» (lo que dan la paleta y el selector de color). Otro valor se quita y el escenario usa el color por defecto.
function loadPersistedScenarios() {
  try {
    const raw = BigStore.getItem(SCENARIOS_STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    list.forEach((s) => {
      if (s && !/^#[0-9a-f]{6}$/i.test(s.color)) delete s.color;
    });
    return list;
  } catch {
    return [];
  }
}

// Nombre libre para un escenario nuevo: los nombres no se repiten (son los de las series de los gráficos y de las leyendas); si ya existe, «Nombre (2)», «Nombre (3)»…
function scenarioNameFree(name) {
  let k = name,
    i = 2;
  while (state.scenarios.some((x) => x.name === k)) k = `${name} (${i++})`;
  return k;
}

// Los escenarios importados llevaban « (importado)» en el nombre; ya no. Se quita a los guardados, salvo que el nombre sin él ya lo tenga otro escenario. true si cambió alguno.
function scenarioQuitarImportado(list) {
  const usados = new Set(list.map((s) => s.name));
  let cambio = false;
  list.forEach((s) => {
    const limpio = String(s.name).replace(/\s*\(importado\)\s*$/i, "");
    if (!limpio || limpio === s.name || usados.has(limpio)) return;
    usados.delete(s.name);
    usados.add(limpio);
    s.name = limpio;
    cambio = true;
  });
  return cambio;
}

// Portable: además de vivir en este navegador, un escenario se puede descargar como archivo
// (ver downloadScenario) y volver a subir en cualquier otra computadora que tenga cargado el
// mismo presupuesto (ver el input #scenarioImportFile en wireEscenarioEvents) — el archivo
// trae los ajustes (overrides) tal cual, sin depender de esta sesión de navegador.
function scenarioFileSlug(name) {
  return (
    norm(name)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "escenario"
  );
}

function downloadScenario(id) {
  const s = state.scenarios.find((x) => x.id === id);
  if (!s) return;
  const payload = {
    type: "acp_dashboard_scenario",
    version: 1,
    name: s.name,
    description: s.description || "",
    createdAt: s.createdAt || Date.now(),
    color: s.color,
    overrides: s.overrides || {},
    ...(s.enosPorCampania && Object.keys(s.enosPorCampania).length
      ? { enosPorCampania: { ...s.enosPorCampania } }
      : {}),
  };
  downloadJSON(`Escenario_${scenarioFileSlug(s.name)}.json`, payload);
  showToast(
    `"${s.name}" descargado — súbelo con "Importar escenario" en cualquier computadora que tenga este mismo presupuesto cargado.`,
    "ok",
  );
}

// Copia un escenario guardado a uno nuevo e independiente (mismos ajustes, otro id) — para
// probar una variante sin perder el original ni tener que reconstruir los ajustes a mano.
function duplicateScenario(id) {
  const s = state.scenarios.find((x) => x.id === id);
  if (!s) return;
  const copy = {
    id: "s" + Date.now(),
    name: `${s.name} (copia)`,
    description: s.description || "",
    overrides: JSON.parse(JSON.stringify(s.overrides || {})),
    ...(s.enosPorCampania && Object.keys(s.enosPorCampania).length
      ? { enosPorCampania: { ...s.enosPorCampania } }
      : {}),
    color: nextScenarioColor(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.scenarios.push(copy);
  addToCompareIfRoom(copy.id);
  renderScenarios();
  renderSim();
  persistScenarios();
  // La copia pasa a edición (como «Modificar»): el Gantt, el Editor y el panel de la curva la nombran por su nombre, no como «Escenario actual».
  editScenarioInPlace(copy.id);
  if (state.editingScenarioId !== copy.id)
    showToast(
      `"${s.name}" duplicado como "${copy.name}" — pulsa «Modificar» en la copia para editarla aparte.`,
      "ok",
    );
}

// Mover una poda, pegar un rango o deshacer pueden disparar muchos cambios seguidos; sin este límite,
// cada uno recalculaba todo y volvía a animar los gráficos, generando parpadeo. Se agrupa a lo sumo
// una actualización por tick. setTimeout en vez de
// requestAnimationFrame: rAF se pausa en pestañas en segundo plano o minimizadas (mismo
// motivo por el que resizeAllCharts ya usa setTimeout).
let _simFramePending = false;
function scheduleRenderSim() {
  if (_simFramePending) return;
  _simFramePending = true;
  setTimeout(() => {
    _simFramePending = false;
    renderSim();
  }, 0);
}

// Evita crear escenarios duplicados por doble clic (o por volver a apretar "Guardar" sin
// haber cambiado nada): los iconos de guardar del panel de escenarios (guardan state.overrides
// completo) solo están activos cuando hay ajustes sin guardar. Se desactivan justo después de
// guardar y se reactivan apenas se edita o deshace un ajuste (Editor o Gantt de poda) — así nunca
// queda la duda de si algo se guardó o no.
let _scenarioDirty = false;

// ¿Hay ajustes sin guardar como escenario? Recargar la página, cerrar la pestaña o cargar otro
// presupuesto los perdería sin avisar (los ajustes en curso no se guardan solos, solo los escenarios).
function confirmDiscardAdjustments() {
  if (!_scenarioDirty) return true;
  return confirm(
    "Tienes ajustes sin guardar como escenario. Si continúas se pierden.\n\n¿Continuar de todas formas?",
  );
}

function markScenarioDirty() {
  _scenarioDirty = pendingAdjustmentKeys().length > 0 || pendingEnosCount() > 0;
  updateSaveScenarioButtons();
}

// Sincroniza el panel "Escenario actual" (junto a la curva): estado, nombre del escenario que se está
// modificando, y qué iconos están activos. Todo depende de _scenarioDirty, de la pila de deshacer y
// de si state.editingScenarioId apunta a un escenario real.
function updateSaveScenarioButtons() {
  const scenario = state.editingScenarioId
    ? state.scenarios.find((s) => s.id === state.editingScenarioId)
    : null;
  const n = pendingAdjustmentKeys().length + pendingEnosCount();
  const setLabel = (id, text) => {
    const el = $(id);
    if (el) {
      el.title = text;
      el.setAttribute("aria-label", text);
    }
  };
  // Renombrar o cambiar la descripción de un escenario guardado también se puede guardar, sin tocar ningún ajuste.
  const nm = ($("scenarioName")?.value || "").trim(),
    ds = ($("scenarioDescription")?.value || "").trim();
  const textChanged =
    !!scenario &&
    ((nm && nm !== scenario.name) || ds !== (scenario.description || ""));
  if ($("saveScenario")) {
    $("saveScenario").disabled = !_scenarioDirty && !textChanged;
    setLabel(
      "saveScenario",
      scenario ? "Actualizar este escenario" : "Guardar escenario",
    );
  }
  // "Guardar como copia" solo tiene sentido mientras se modifica uno ya guardado (si no, el disco ya crea uno nuevo).
  if ($("saveAsCopyScenario")) {
    $("saveAsCopyScenario").style.display = scenario ? "" : "none";
    $("saveAsCopyScenario").disabled = !_scenarioDirty;
  }
  const lastUndo = _undoStack[_undoStack.length - 1];
  if ($("scenUndo")) {
    $("scenUndo").disabled = !lastUndo;
    setLabel(
      "scenUndo",
      lastUndo ? `Deshacer: ${lastUndo.label}` : "Deshacer último cambio",
    );
  }
  if ($("editGridUndo")) {
    // el mismo deshacer, con texto, junto a la tabla del Editor
    $("editGridUndo").disabled = !lastUndo;
    $("editGridUndo").title = lastUndo
      ? `Deshacer: ${lastUndo.label}`
      : "Deshacer el último cambio (de a uno por clic)";
  }
  if ($("scenDiscard")) $("scenDiscard").disabled = !n && !scenario && !Object.keys(ESC_ENOS_OVERRIDE).length;
  if ($("scenPublishForecast")) {
    const enosN = Object.keys(ESC_ENOS_OVERRIDE).length;
    const tieneCambiosFc =
      enosN > 0 ||
      pendingAdjustmentKeys().some((k) => {
        const c = k.split("|")[1] || "";
        const m = /^(\d{2})\//.exec(c);
        return m && +m[1] >= 27;
      });
    $("scenPublishForecast").disabled = !tieneCambiosFc;
  }
  if ($("cancelEditScenario")) $("cancelEditScenario").hidden = !scenario;
  const box = document.querySelector("#scenPanel .scen-now");
  if (box) box.classList.toggle("dirty", _scenarioDirty);
  // Aviso discreto debajo de lo que se modifica (Editor, Gantt) mientras haya ajustes sin guardar.
  const quien = scenario ? `«${scenario.name}»` : "el escenario actual";
  document.querySelectorAll(".unsaved-note").forEach((el) => {
    el.hidden = !_scenarioDirty;
    if (!_scenarioDirty) return;
    el.querySelector(".un-text").textContent =
      `${n} ajuste${n === 1 ? "" : "s"} sin guardar en ${quien}. No olvides guardarlos.`;
    el.querySelector(".un-save").textContent = scenario
      ? "Actualizar"
      : "Guardar";
  });
  if ($("scenNowName"))
    $("scenNowName").textContent = scenario
      ? `Modificando «${scenario.name}»`
      : "Escenario actual";
  if ($("scenNowDot"))
    $("scenNowDot").style.background = currentScenarioColor();
  if ($("scenNowColor")) $("scenNowColor").value = currentScenarioColor();
  if ($("scenNowState")) {
    $("scenNowState").textContent = _scenarioDirty
      ? `${n} ajuste${n === 1 ? "" : "s"} sin guardar`
      : scenario
        ? "sin cambios nuevos · al guardar se actualiza"
        : baseScenario()
          ? `sin cambios · es el presupuesto «${baseScenario().name}»`
          : "sin cambios · es el presupuesto";
  }
}

// Arma un escenario NUEVO a partir de los ajustes activos ahora mismo (state.overrides) — lo
// usan tanto "Guardar escenario" (sin estar editando ninguno) como "Guardar como copia"
// (editando uno, pero sin tocar el original). Antes esto estaba repetido en dos sitios.
function createScenarioFromCurrentOverrides(name) {
  const trimmedName = name.trim();
  const description = ($("scenarioDescription")?.value || "").trim();
  const enosCopy = { ...ESC_ENOS_OVERRIDE };
  const s = {
    id: "s" + Date.now(),
    name: trimmedName || `Escenario ${state.scenarios.length + 1}`,
    description,
    overrides: JSON.parse(JSON.stringify(state.overrides)),
    ...(Object.keys(enosCopy).length ? { enosPorCampania: enosCopy } : {}),
    // Color fijo por escenario desde que se crea (no cambia aunque se borren otros); ver nextScenarioColor. Si se eligió uno a mano, ese.
    color: state.currentColor || nextScenarioColor(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.scenarios.push(s);
  addToCompareIfRoom(s.id);
  return s;
}

function saveCurrentAsScenario(name) {
  // Editando un escenario existente: se actualiza en su lugar (mismo id/color), no se crea
  // uno nuevo. (Para guardar los cambios actuales SIN tocar el original, ver
  // saveCurrentOverridesAsCopy — botón "Guardar como copia".)
  if (state.editingScenarioId) {
    const scenario = state.scenarios.find(
      (s) => s.id === state.editingScenarioId,
    );
    if (scenario) {
      scenario.name = name.trim() || scenario.name;
      scenario.description = ($("scenarioDescription")?.value || "").trim();
      scenario.overrides = JSON.parse(JSON.stringify(state.overrides));
      const enosCopy = { ...ESC_ENOS_OVERRIDE };
      if (Object.keys(enosCopy).length) scenario.enosPorCampania = enosCopy;
      else delete scenario.enosPorCampania;
      scenario.updatedAt = Date.now();
      addToCompareIfRoom(scenario.id, true);
      persistScenarios();
      resetCurrentAdjustments();
      showToast(
        `Escenario "${scenario.name}" actualizado ✓ — los ajustes se limpiaron; para volver a cambiarlo, pulsa el lápiz en su fila.`,
        "ok",
      );
      return scenario;
    }
  }

  const s = createScenarioFromCurrentOverrides(name);
  persistScenarios();
  resetCurrentAdjustments();
  showToast(
    `Escenario "${s.name}" guardado ✓ — los ajustes se limpiaron; para volver a cambiarlo, pulsa el lápiz en su fila.`,
    "ok",
  );
  return s;
}

// "Guardar como copia": disponible solo mientras se edita un escenario ya guardado (ver
// updateSaveScenarioButtons). Crea uno NUEVO con los ajustes actuales y deja el original
// intacto — a diferencia de "Actualizar escenario", que sí lo sobreescribe. Si no le cambiaste
// el nombre (sigue siendo el del original que estás editando), se le agrega "(copia)" para que
// no queden dos escenarios con el mismo nombre por descuido.
function saveCurrentOverridesAsCopy(name) {
  const original = state.scenarios.find(
    (s) => s.id === state.editingScenarioId,
  );
  let finalName = name.trim();
  if (original && (!finalName || finalName === original.name)) {
    finalName = `${original.name} (copia)`;
  }
  const s = createScenarioFromCurrentOverrides(finalName);
  persistScenarios();
  resetCurrentAdjustments();
  showToast(
    `Guardado como copia nueva: "${s.name}" (el escenario original no se modificó).`,
    "ok",
  );
  return s;
}

// G. INICIALIZACIÓN DEL MÓDULO (wiring de eventos + primer render)
// Pestañas internas: Editor de Ajustes | Gantt de poda | Brecha y comparación (Wish List) | Precios | Consolidado (semana a semana y aporte por grupo)
// (antes iban apiladas una debajo de la otra, obligando a mucho scroll).
const SIM_TAB_PANELS = {
  edit: "simTabEdit",
  gantt: "simTabGantt",
  week: "simTabWeek",
  wish: "simTabWish",
  prices: "simTabPrices",
};

// Todo el enganche de eventos de la página "Escenarios": filtros, guardar / deshacer / descartar,
// resaltado de escenarios, importar, reset del Editor de Ajustes y pestañas internas. Se llama una
// sola vez desde initEscenarioModule(). El ORDEN de las llamadas es el orden en que se registran los listeners.
function wireEscenarioEvents() {
  wireScenarioDelegates();
  wireSimFilters();
  wireScenarioSaveForm();
  wireScenarioSearch();
  wireSimViewButtons();
  wireScenarioToolbar();
  wireEditGridReset();
  wireScenarioImport();
  wireSimLayout();
  wireSimTabs();
}

// Aviso al cerrar la pestaña con cambios, avisos de «sin guardar» y los listeners delegados en document (barra «Comparar» del gráfico, resaltado de escenarios).
function wireScenarioDelegates() {
  window.addEventListener("beforeunload", (e) => {
    if (_scenarioDirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  document.addEventListener("click", (ev) => {
    if (ev.target.closest(".unsaved-note .un-save")) $("saveScenario")?.click();
    else if (ev.target.closest(".unsaved-note .un-discard"))
      $("scenDiscard")?.click();
  });

  // Barra «Comparar» del gráfico: casilla del pico y límite de escenarios comparados a la vez.
  document.addEventListener("change", (e) => {
    const fs = e.target.closest(".sim-focus-sel");
    if (fs) {
      setScenarioInView(fs.value);
      return;
    }
    if (e.target.id === "simYearSel") {
      _simYear = e.target.value;
      renderScenarios();
      renderSim();
      return;
    }
    const pk = e.target.closest(".sim-peak-box");
    if (!pk) return;
    _simPeak = pk.checked;
    try {
      localStorage.setItem(SIM_PEAK_KEY, _simPeak ? "1" : "0");
    } catch (_) {
      /* solo se pierde la comodidad */
    }
    renderSim();
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("#cancelEditScenario, [data-cancel-edit]")) {
      cancelEditingScenario();
      return;
    }
    const item = e.target.closest("[data-hl]");
    if (!item) return;
    const id = item.dataset.hl;
    // Clic en el nombre de un escenario GUARDADO = resaltarlo en la curva (y agregarlo a la comparación si no estaba); el Editor muestra sus ajustes en solo
    // lectura. Para cambiarlo se usa «Modificar». Otro clic lo suelta.
    setScenarioInView(state.highlightScenario === id ? "" : id);
  });
}

// Filtros del Simulador — un solo filtro general. El Editor de Ajustes no se filtra (sigue
// mostrando todo), pero cambia qué queda resaltado/editable ahí. Incluye la campaña del detalle semanal.
function wireSimFilters() {
  ESCENARIO_FILTER_FIELDS.forEach((f) => {
    $(f.id)?.addEventListener("change", () => {
      refreshFilters();
      renderSim();
      // El impacto (Δ % y kg) de cada escenario guardado se calcula con el filtro actual: sin esto
      // la tarjeta se quedaba con el valor del filtro anterior hasta que algo repintara la lista.
      renderScenarios();
      refreshEditGridVisuals();
      editGridUpdateCount();
    });
  });

  // Campaña que se detalla en "Detalle semanal" cuando hay varias a la vista.
  $("weekDetailCamp")?.addEventListener("change", (e) => {
    _weekDetailCamp = e.target.value;
    scheduleRenderSim();
  });
}

// Formulario para guardar el escenario: botones de guardar, color del escenario actual, nombre y descripción.
function wireScenarioSaveForm() {
  $("saveScenario")?.addEventListener("click", () => {
    saveCurrentAsScenario($("scenarioName").value);
    $("scenarioName").value = "";
    if ($("scenarioDescription")) $("scenarioDescription").value = "";
  });

  $("saveAsCopyScenario")?.addEventListener("click", () => {
    saveCurrentOverridesAsCopy($("scenarioName").value);
    $("scenarioName").value = "";
    if ($("scenarioDescription")) $("scenarioDescription").value = "";
  });

  $("scenNowColor")?.addEventListener("input", (e) => {
    const ed = state.editingScenarioId
      ? state.scenarios.find((x) => x.id === state.editingScenarioId)
      : null;
    if (ed) {
      ed.color = e.target.value;
      ed.updatedAt = Date.now();
      persistScenarios();
      renderScenarios();
    } else state.currentColor = e.target.value;
    updateSaveScenarioButtons();
    renderSim();
    if (typeof renderGanttEdit === "function") renderGanttEdit();
  });
  $("scenarioName")?.addEventListener("input", updateSaveScenarioButtons);
  $("scenarioDescription")?.addEventListener(
    "input",
    updateSaveScenarioButtons,
  );

  // Promoción en 1 clic: Escenarios / Gantt -> Nuevo Corte en forecast_arandano.db (Flujo Verdad Única)
  let _pubPayload = null;
  const _normK = (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  async function prepararPayloadPublicacionFc() {
    let fcData =
      typeof ForecastBD !== "undefined" && typeof ForecastBD.ultimo === "function"
        ? ForecastBD.ultimo()
        : null;
    if (!fcData && typeof ForecastBD !== "undefined") {
      fcData = await ForecastBD.cargar(false);
    }
    const filasFc = (fcData?.filas || []).filter((f) => f.version === "OPERACIONES");
    const porClave = new Map();
    filasFc.forEach((f) => {
      const fundoC = _normK(f.fundo).includes("qali") ? "qali" : _normK(f.fundo).includes("cerro") ? "acp" : _normK(f.fundo);
      const k = [_normK(f.campania), fundoC, _normK(f.modulo), _normK(f.variedad), _normK(f.condicion)].join("|");
      if (!porClave.has(k)) porClave.set(k, []);
      porClave.get(k).push(f);
    });

    const cambiosFilas = [];
    const campsTocadas = new Set(Object.keys(ESC_ENOS_OVERRIDE));
    let omitidosProtegidos = 0;

    pendingAdjustmentKeys().forEach((rk) => {
      const r = rows.find((x) => rowKey(x) === rk);
      const ov = state.overrides[rk];
      if (!r || !ov) return;
      const m = /^(\d{2})\//.exec(String(r.campaign || ""));
      if (!m || +m[1] < 27) {
        omitidosProtegidos++;
        return;
      }
      const fundoC = _normK(r.company).includes("qali") ? "qali" : _normK(r.company).includes("cerro") ? "acp" : _normK(r.company);
      const k = [_normK(r.campaign), fundoC, _normK(r.module), _normK(r.variety), _normK(r.condition)].join("|");
      const matches = porClave.get(k) || [];
      if (!matches.length) return;
      campsTocadas.add(r.campaign);

      const curvaKg = curveForRow(r, ov);
      const totalKgGrupo = matches.reduce((a, f) => a + (Number(f.toneladas) || 0) * 1000, 0);
      matches.forEach((f) => {
        const peso =
          matches.length === 1
            ? 1
            : totalKgGrupo > 0
              ? ((Number(f.toneladas) || 0) * 1000) / totalKgGrupo
              : 1 / matches.length;
        const cf = { fila_id: Number(f.fila_id) };
        if (ov.targetPrune != null) {
          cf.poda = Math.max(1, Math.min(52, Math.round(Number(ov.targetPrune))));
          cf.semanas_kg = curvaKg.map((v) => +(Number(v || 0) * peso).toFixed(4));
        }
        if (ov.targetYield != null && Number.isFinite(Number(ov.targetYield))) {
          const faseEf = ESC_ENOS_OVERRIDE[r.campaign] || f.fase_enos || "Neutro";
          const impEf =
            ESC_ENOS_OVERRIDE[r.campaign]
              ? escFactorEnosHoja4(r, faseEf) || Number(f.impacto) || 1
              : Number(f.impacto) || 1;
          cf.kg_planta = +(Number(ov.targetYield) / (impEf > 0 ? impEf : 1)).toFixed(6);
        }
        if (Object.keys(cf).length > 1) cambiosFilas.push(cf);
      });
    });

    const enosPorCampania = { ...ESC_ENOS_OVERRIDE };
    return {
      cambiosFilas,
      enosPorCampania,
      camps: [...campsTocadas].sort((a, b) => campaignOrder(a) - campaignOrder(b)),
      omitidosProtegidos,
    };
  }

  $("scenPublishForecast")?.addEventListener("click", async () => {
    try {
      const prep = await prepararPayloadPublicacionFc();
      if (!prep.cambiosFilas.length && !Object.keys(prep.enosPorCampania).length) {
        showToast("No hay ajustes publicables en campañas ≥ 27/28.", "warn");
        return;
      }
      _pubPayload = prep;
      const sum = $("scenPubFcSummary");
      if (sum) {
        const partes = [];
        if (prep.cambiosFilas.length) partes.push(`<b>${prep.cambiosFilas.length}</b> bloque(s) ajustados (poda / kg/plt)`);
        if (Object.keys(prep.enosPorCampania).length) partes.push(`<b>${Object.keys(prep.enosPorCampania).length}</b> campaña(s) con cambio ENOS`);
        const protTxt = prep.omitidosProtegidos
          ? ` · <i>${prep.omitidosProtegidos} ajuste(s) en ≤ 26/27 se omiten por protección</i>`
          : "";
        sum.innerHTML = `Campañas afectadas: <strong>${prep.camps.join(", ")}</strong> · ${partes.join(" + ")}${protTxt}.`;
      }
      const nomIn = $("scenPubFcNombre");
      if (nomIn) {
        nomIn.value = ($("scenarioName")?.value || "").trim().slice(0, 80);
      }
      const mod = $("scenPubFcModal");
      if (mod) mod.hidden = false;
    } catch (e) {
      showToast("No se pudo preparar la publicación: " + e.message, "err");
    }
  });

  $("scenPubFcCancel")?.addEventListener("click", () => {
    const mod = $("scenPubFcModal");
    if (mod) mod.hidden = true;
    _pubPayload = null;
  });

  $("scenPubFcOk")?.addEventListener("click", async () => {
    if (!_pubPayload) return;
    const btn = $("scenPubFcOk");
    btn.disabled = true;
    btn.textContent = "Publicando…";
    try {
      const res = await fetch("/api/forecast/editor/guardar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cambiosFilas: _pubPayload.cambiosFilas,
          enosPorCampania: _pubPayload.enosPorCampania,
          nombre_corte: ($("scenPubFcNombre")?.value || "").trim(),
          motivo: ($("scenPubFcMotivo")?.value || "").trim() || "Promovido desde Escenarios y Gantt",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Error HTTP ${res.status}`);
      const mod = $("scenPubFcModal");
      if (mod) mod.hidden = true;
      _pubPayload = null;
      resetCurrentAdjustments();
      showToast(`Publicado en Forecast (${json.corte?.nombre || "Nuevo corte"}) con respaldo automático.`, "ok");
      if (typeof ForecastBD !== "undefined") {
        await ForecastBD.cargar(true);
      }
      if (typeof ForecastView !== "undefined" && typeof ForecastView.recargar === "function") {
        ForecastView.recargar();
      }
    } catch (e) {
      showToast("Error al publicar al Forecast: " + e.message, "err");
    } finally {
      btn.disabled = false;
      btn.textContent = "Confirmar publicación";
    }
  });
}

// Búsqueda en la lista de escenarios guardados.
function wireScenarioSearch() {
  $("scenarioSearch")?.addEventListener("input", (e) => {
    _scenarioSearch = e.target.value;
    renderScenarios();
  });
}

// Controles del gráfico: «Apilar por» y los botones de modo/vista (diferencia, mes, apilado, vista).
function wireSimViewButtons() {
  $("simStackBy")?.addEventListener("change", (e) => {
    _simStackBy = e.target.value;
    renderSim();
  });

  document.querySelectorAll("[data-diffmode]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.disabled || b.dataset.diffmode === _simDiffMode) return;
      _simDiffMode = b.dataset.diffmode;
      try {
        localStorage.setItem(SIM_DIFF_MODE_KEY, _simDiffMode);
      } catch {
        /* solo una comodidad */
      }
      renderSim();
    }),
  );
  document.querySelectorAll("[data-monthmode]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.dataset.monthmode === _simMonthMode) return;
      _simMonthMode = b.dataset.monthmode;
      try {
        localStorage.setItem(SIM_MONTH_MODE_KEY, _simMonthMode);
      } catch {
        /* solo una comodidad */
      }
      renderSim();
    }),
  );
  document.querySelectorAll("[data-stackmode]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.disabled || b.dataset.stackmode === _simStackMode) return;
      _simStackMode = b.dataset.stackmode;
      try {
        localStorage.setItem(SIM_STACK_MODE_KEY, _simStackMode);
      } catch {
        /* solo una comodidad */
      }
      renderSim();
    }),
  );
  document.querySelectorAll("[data-simview]").forEach((b) =>
    b.addEventListener("click", () => {
      const v = b.dataset.simview;
      if (b.disabled || !SIM_VIEWS.includes(v) || v === _simView) return;
      _simView = v;
      try {
        localStorage.setItem(SIM_VIEW_KEY, v);
      } catch {
        /* sin guardar: solo se pierde la comodidad */
      }
      renderSim();
    }),
  );
}

// Barra de la lista de escenarios: orden, deshacer (pila única: Gantt y cuadro), selector del presupuesto y descartar todos los ajustes sin guardar.
function wireScenarioToolbar() {
  $("scenarioSort")?.addEventListener("change", (e) => {
    _scenarioSort = e.target.value;
    renderScenarios();
  });

  $("scenUndo")?.addEventListener("click", undoLast);
  $("editGridUndo")?.addEventListener("click", undoLast);
  $("baseScenarioSelect")?.addEventListener("change", (e) => {
    setBaseScenario(e.target.value);
    baseScenarioPickerOpen(false);
  });
  $("baseScenarioSelect")?.addEventListener("blur", () =>
    setTimeout(() => {
      if (document.activeElement !== $("baseScenarioSelect"))
        baseScenarioPickerOpen(false);
    }, 150),
  );
  $("baseScenarioSelect")?.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      baseScenarioPickerOpen(false);
      $("scenBaseBtn")?.focus();
    }
  });
  $("scenBaseBtn")?.addEventListener("click", () =>
    baseScenarioPickerOpen(true),
  );
  document.addEventListener(
    "pointerdown",
    (ev) => {
      const pk = $("scenBasePick");
      if (pk && !pk.hidden && !pk.contains(ev.target))
        baseScenarioPickerOpen(false);
    },
    true,
  ); // un clic fuera lo pliega
  $("scenDiscard")?.addEventListener("click", () => {
    const n = pendingAdjustmentKeys().length;
    if (
      n &&
      !confirm(
        `¿Descartar los ${n} ajuste${n === 1 ? "" : "s"} actual${n === 1 ? "" : "es"}? El presupuesto y los escenarios guardados no cambian.`,
      )
    )
      return;
    resetCurrentAdjustments();
    showToast(
      baseScenario()
        ? `Ajustes descartados: todo vuelve al presupuesto «${baseScenario().name}».`
        : "Ajustes descartados: todo vuelve al presupuesto.",
      "ok",
    );
  });
}

// Editor de Ajustes: "Restablecer todo" limpia los ajustes de las filas que coinciden con
// el filtro activo (deshabilitado si no hay ninguno — ver editGridUpdateCount).
function wireEditGridReset() {
  $("editGridResetAll")?.addEventListener("click", () => {
    if (!editGridIsFilterActive()) return;
    // Un solo paso de deshacer con todos los bloques que tenían ajustes (antes «Restablecer todo» no se podía deshacer).
    undoBatch("Restablecer todo", () =>
      filteredRows().forEach((r) => {
        // Vuelve al escenario base (el presupuesto, o el ajuste que trae el escenario elegido como base).
        const k = rowKey(r);
        const bo = baseOverrides()[k];
        if (sameOverride(state.overrides[k], bo)) return;
        undoPush(k, state.overrides[k] || null, "");
        if (bo) state.overrides[k] = { ...bo };
        else delete state.overrides[k];
      }),
    );
    markScenarioDirty();
    renderEditGrid();
    scheduleRenderSim();
  });
}

// Importar un escenario descargado (ver downloadScenario) — de esta misma computadora o de
// otra, siempre que tenga cargado un presupuesto con los mismos bloques (Empresa+Campaña+
// Módulo+Variedad+Condición). Si algún ajuste no coincide con ningún bloque de ESTE
// presupuesto, se avisa cuántos sí aplicaron en vez de fallar en silencio o inventar datos.
function wireScenarioImport() {
  $("scenImportBtn")?.addEventListener("click", () =>
    $("scenarioImportFile")?.click(),
  );
  $("scenarioImportFile")?.addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const payload = JSON.parse(await f.text());
      e.target.value = ""; // permite volver a elegir el mismo archivo
      if (
        payload?.type !== "acp_dashboard_scenario" ||
        !payload.overrides ||
        typeof payload.overrides !== "object" ||
        Array.isArray(payload.overrides)
      ) {
        throw new Error(
          "El archivo no es un escenario válido de este dashboard.",
        );
      }
      const rawName =
        typeof payload.name === "string" && payload.name.trim()
          ? payload.name.trim().slice(0, 300)
          : "Escenario importado";
      const rawDesc =
        typeof payload.description === "string"
          ? payload.description.slice(0, 20000)
          : "";
      const cleanOverrides = {};
      for (const [k, ov] of Object.entries(payload.overrides)) {
        if (!k || k.length > 400 || !ov || typeof ov !== "object" || Array.isArray(ov)) {
          throw new Error(`Ajuste inválido para bloque «${String(k).slice(0, 40)}».`);
        }
        const entry = {};
        if (ov.targetPrune != null) {
          const tp = Number(ov.targetPrune);
          if (!Number.isInteger(tp) || tp < 1 || tp > 53) {
            throw new Error(`Semana de poda fuera de rango (1..53) en «${k.slice(0, 40)}».`);
          }
          entry.targetPrune = tp;
        }
        if (ov.targetYield != null) {
          const ty = Number(ov.targetYield);
          if (!Number.isFinite(ty) || ty < 0 || ty > 100) {
            throw new Error(`Rendimiento inválido en «${k.slice(0, 40)}».`);
          }
          entry.targetYield = ty;
        }
        if (Object.keys(entry).length) cleanOverrides[k] = entry;
      }
      const overrideKeys = Object.keys(cleanOverrides);
      const currentKeys = new Set(rows.map(rowKey));
      const matched = overrideKeys.filter((k) => currentKeys.has(k)).length;

      const s = {
        id: "s" + Date.now(),
        name: scenarioNameFree(rawName),
        description: rawDesc,
        overrides: cleanOverrides,
        color: nextScenarioColor(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.scenarios.push(s);
      addToCompareIfRoom(s.id);
      renderScenarios();
      renderSim();
      persistScenarios();

      if (overrideKeys.length && matched < overrideKeys.length) {
        showToast(
          `Escenario "${s.name}" importado: ${matched} de ${overrideKeys.length} ajustes coinciden con el presupuesto cargado aquí (los demás bloques no existen en este presupuesto).`,
          "warn",
        );
      } else {
        showToast(`Escenario "${s.name}" importado ✓`, "ok");
      }
    } catch (err) {
      showToast("No se pudo importar el escenario: " + err.message, "err");
    } finally {
      e.target.value = "";
    }
  });
}

// Solo las pestañas de esta pantalla ([data-simtab]): «Matriz y Curvas» reutiliza la clase .sim-tab, y antes un clic allá apagaba
// las pestañas y los paneles de Escenarios (al volver quedaba vacío el espacio bajo las pestañas).
function wireSimTabs() {
  document.querySelectorAll(".sim-tab[data-simtab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (simLayoutIsSbs()) {
        simRailGo(btn.dataset.simtab);
        return;
      } // lado a lado: todos los módulos están visibles; la pestaña solo lleva hasta ahí
      document.querySelectorAll(".sim-tab[data-simtab]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
      Object.values(SIM_TAB_PANELS).forEach((id) => {
        $(id)?.classList.toggle(
          "active",
          id === SIM_TAB_PANELS[btn.dataset.simtab],
        );
      });
      // Un panel oculto (display:none) inicializa Tabulator/ECharts a tamaño 0; hay que
      // refrescarlos al mostrarse, igual que ya se hace al cambiar de pestaña principal.
      simTabRefresh(btn.dataset.simtab);
    });
  });
}

// ===== Vista «Lado a lado» =====
// Apilada = gráfico arriba y módulos en pestañas debajo. Lado a lado (PREDETERMINADA) = en pantallas de 1100 px o más el gráfico queda fijo a la
// izquierda y Escenarios, Editor, Gantt, Brecha, Precios y Consolidado van en un carril que se desplaza de costado. Son los mismos bloques de la
// página (no hay copias): solo cambian de disposición por CSS, y las pestañas pasan a ser atajos que llevan hasta el módulo.
const SIM_LAYOUT_KEY = "acp_dashboard_simlayout_v1";
const SIM_RAIL_ORDER = ["scen", "edit", "gantt", "wish", "prices", "week"];
let _simLayoutPref = "sbs"; // siempre «Lado a lado» (el selector Apilada / Lado a lado está oculto; en pantallas de menos de 1100 px se apila solo)

const simLayoutIsSbs = () => !!$("page-sim")?.classList.contains("sbs");

// Las pestañas y el selector de campaña del detalle viven dentro de la tarjeta de pestañas; en «Lado a lado» pasan a la barra de arriba,
// y la lista de Escenarios y los paneles de los módulos se juntan en el contenedor derecho (#simRight); el gráfico queda en el suyo.
const SIM_PANEL_DOM_ORDER = [
  "simTabEdit",
  "simTabGantt",
  "simTabWeek",
  "simTabWish",
  "simTabPrices",
]; // orden original dentro de la tarjeta
function simRailDock(on) {
  const slot = $("simRailTabs"),
    card = $("simModules"),
    right = $("simRight");
  if (!slot || !card || !right) return;
  const tabs =
    card.querySelector(":scope > .sim-tabs") || slot.querySelector(".sim-tabs");
  if (on) {
    if (tabs && tabs.parentNode !== slot) {
      const scenTab = document.createElement("button");
      scenTab.type = "button";
      scenTab.className = "sim-tab";
      scenTab.id = "simRailScenTab";
      scenTab.dataset.simtab = "scen";
      scenTab.textContent = "Escenarios";
      scenTab.addEventListener("click", () => simRailGo("scen"));
      tabs.prepend(scenTab);
      tabs.style.cssText = "border:0;margin:0;gap:14px";
      slot.append(tabs);
    }
    right.append($("scenPanel"), ...SIM_PANEL_DOM_ORDER.map($));
  } else {
    $("simRailScenTab")?.remove();
    if (tabs && tabs.parentNode === slot) {
      tabs.style.cssText = "";
      card.prepend(tabs);
    }
    SIM_PANEL_DOM_ORDER.forEach((id) => card.append($(id)));
    document.querySelector(".sim-top")?.append($("scenPanel"));
  }
}

// Lo que estaba oculto se dibuja a tamaño 0: al mostrarse un módulo se repinta su tabla o su gráfico.
function simTabRefresh(key) {
  simGroupByRefresh();
  if (key === "edit") {
    editGridFitHeight();
    redrawGridTables();
    setTimeout(() => editGridScrollToCampaign(true), 0);
  }
  if (key === "gantt") {
    renderGanttEdit();
    setTimeout(resizeAllCharts, 0);
  }
  if (key === "week" || key === "wish") setTimeout(resizeAllCharts, 0);
  if (key === "prices") setTimeout(redrawGridTables, 0);
}

// «Lado a lado»: el contenedor derecho muestra UN módulo a la vez (el de la pestaña elegida), a todo su ancho.
let _simRailKey = "scen";
function simRailGo(key) {
  if (!SIM_RAIL_ORDER.includes(key)) key = "scen";
  _simRailKey = key;
  $("scenPanel")?.classList.toggle("rail-off", key !== "scen");
  Object.entries(SIM_TAB_PANELS).forEach(([k, id]) =>
    $(id)?.classList.toggle("active", k === key),
  );
  document.querySelectorAll(".sim-tab[data-simtab]").forEach((b) => {
    const on = b.dataset.simtab === key;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  const i = SIM_RAIL_ORDER.indexOf(key);
  if ($("simRailPrev")) $("simRailPrev").disabled = i <= 0;
  if ($("simRailNext"))
    $("simRailNext").disabled = i >= SIM_RAIL_ORDER.length - 1;
  simTabRefresh(key);
}

function simRailStep(dir) {
  const i = SIM_RAIL_ORDER.indexOf(_simRailKey) + dir;
  if (i >= 0 && i < SIM_RAIL_ORDER.length) simRailGo(SIM_RAIL_ORDER[i]);
}

// Divisor entre el gráfico y el contenedor derecho: se arrastra (o con las flechas) para ensanchar o angostar el gráfico; se recuerda.
const SIM_SPLIT_KEY = "acp_dashboard_simsplit_v1";
const SIM_SPLIT_MIN = 360;
let _simSplitW = null; // null = ancho original
try {
  const v = parseInt(localStorage.getItem(SIM_SPLIT_KEY), 10);
  if (v >= SIM_SPLIT_MIN) _simSplitW = v;
} catch (_) {
  /* opcional */
}

const SIM_SPLIT_DEFAULT = "70%"; // reparto inicial: 70 % del ancho para el gráfico y 30 % para el contenedor derecho (después cada quien lo mueve a su gusto)
function simSplitClamp(w) {
  const rail = $("simRail");
  const railW = rail ? rail.clientWidth : 0; // 0 si la pantalla está oculta: entonces solo manda el mínimo (el máximo lo cuida el CSS)
  const max = railW ? Math.max(SIM_SPLIT_MIN, railW - 16 - 360) : Infinity;
  return Math.round(Math.min(max, Math.max(SIM_SPLIT_MIN, w)));
}
function simSplitRefit() {
  clearTimeout(simSplitRefit._t);
  simSplitRefit._t = setTimeout(() => {
    resizeAllCharts();
    redrawGridTables();
    if (typeof renderGanttEdit === "function") renderGanttEdit();
  }, 80);
}
function simSplitSet(w, opts = {}) {
  const rail = $("simRail");
  if (!rail) return;
  const px = w == null ? null : simSplitClamp(w); // null = el reparto inicial (en porcentaje: sigue al ancho de la ventana)
  rail.style.setProperty(
    "--simChartW",
    px == null ? SIM_SPLIT_DEFAULT : px + "px",
  );
  $("simSplit")?.setAttribute(
    "aria-valuenow",
    String(px == null ? 70 : Math.round((100 * px) / (rail.clientWidth || px))),
  );
  if (opts.save) {
    _simSplitW = px;
    try {
      if (px == null) localStorage.removeItem(SIM_SPLIT_KEY);
      else localStorage.setItem(SIM_SPLIT_KEY, String(px));
    } catch (_) {
      /* opcional */
    }
  }
  if (opts.refit !== false) {
    if (opts.live) {
      if (!simSplitSet._raf)
        simSplitSet._raf = requestAnimationFrame(() => {
          simSplitSet._raf = 0;
          resizeAllCharts();
        });
    } else simSplitRefit();
  }
}

function wireSimSplit() {
  const sp = $("simSplit"),
    rail = $("simRail");
  if (!sp || !rail) return;
  let startX = 0,
    startW = 0;
  sp.addEventListener("pointerdown", (e) => {
    startX = e.clientX;
    startW = $("simRail")
      .querySelector(".sim-top")
      .getBoundingClientRect().width;
    sp.setPointerCapture(e.pointerId);
    sp.classList.add("dragging");
    $("page-sim").classList.add("splitting");
    e.preventDefault();
  });
  sp.addEventListener("pointermove", (e) => {
    if (sp.classList.contains("dragging"))
      simSplitSet(startW + (e.clientX - startX), { live: true });
  });
  const end = (e) => {
    if (!sp.classList.contains("dragging")) return;
    sp.classList.remove("dragging");
    $("page-sim").classList.remove("splitting");
    try {
      sp.releasePointerCapture(e.pointerId);
    } catch (_) {
      /* ya soltado */
    }
    simSplitSet(rail.querySelector(".sim-top").getBoundingClientRect().width, {
      save: true,
    });
  };
  sp.addEventListener("pointerup", end);
  sp.addEventListener("pointercancel", end);
  sp.addEventListener("dblclick", () => simSplitSet(null, { save: true }));
  sp.addEventListener("keydown", (e) => {
    const cur = rail.querySelector(".sim-top").getBoundingClientRect().width;
    const step = e.shiftKey ? 120 : 40;
    if (e.key === "ArrowLeft") {
      simSplitSet(cur - step, { save: true });
      e.preventDefault();
    } else if (e.key === "ArrowRight") {
      simSplitSet(cur + step, { save: true });
      e.preventDefault();
    } else if (e.key === "Home") {
      simSplitSet(SIM_SPLIT_MIN, { save: true });
      e.preventDefault();
    } else if (e.key === "Enter") {
      simSplitSet(null, { save: true });
      e.preventDefault();
    }
  });
}

function simLayoutApply(layout, opts = {}) {
  const pg = $("page-sim");
  if (!pg) return;
  const want = layout === "sbs" && window.innerWidth >= 1100;
  const was = pg.classList.contains("sbs");
  if (want !== was) {
    if (want) {
      pg.classList.add("sbs");
      simRailDock(true);
      simSplitSet(_simSplitW, { refit: false });
      simRailGo(_simRailKey);
      $("simRailNav").hidden = false;
    } else {
      const cur = document.querySelector(".sim-tab[data-simtab].active")
        ?.dataset.simtab;
      const keep = SIM_TAB_PANELS[cur] || SIM_TAB_PANELS.edit;
      Object.values(SIM_TAB_PANELS).forEach((id) =>
        $(id)?.classList.toggle("active", id === keep),
      );
      simRailDock(false);
      pg.classList.remove("sbs");
      $("scenPanel")?.classList.remove("rail-off");
      $("simRailNav").hidden = true;
      document.querySelectorAll(".sim-tab[data-simtab]").forEach((b) => {
        const on = SIM_TAB_PANELS[b.dataset.simtab] === keep;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
    // Lo que estaba oculto o con otro tamaño se repinta con el nuevo ancho
    setTimeout(() => {
      resizeAllCharts();
      redrawGridTables();
      if (typeof renderGanttEdit === "function") renderGanttEdit();
    }, 60);
  }
  if (want && was) simSplitSet(_simSplitW, { refit: false }); // ya estaba lado a lado y cambió el ancho de la ventana: el gráfico no puede quedar más ancho que el espacio
  document.querySelectorAll("[data-simlayout]").forEach((b) => {
    const on = b.dataset.simlayout === layout;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  if (opts.save) {
    _simLayoutPref = layout;
    try {
      localStorage.setItem(SIM_LAYOUT_KEY, layout);
    } catch (_) {
      /* opcional */
    }
  }
}

function wireSimLayout() {
  document
    .querySelectorAll("[data-simlayout]")
    .forEach((b) =>
      b.addEventListener("click", () =>
        simLayoutApply(b.dataset.simlayout, { save: true }),
      ),
    );
  $("simRailPrev")?.addEventListener("click", () => simRailStep(-1));
  $("simRailNext")?.addEventListener("click", () => simRailStep(1));
  wireSimSplit();
  let t = 0;
  const back = () => {
    clearTimeout(t);
    t = setTimeout(() => simLayoutApply(_simLayoutPref), 150);
  }; // por debajo de 1100 px vuelve a apilada; al ensancharse regresa
  window.addEventListener("resize", back);
  window.matchMedia?.("(min-width: 1100px)").addEventListener?.("change", back);
  simLayoutApply(_simLayoutPref);
}

// Enganche de eventos + primer render. Se llama una sola vez desde app.js, después de que
// $()/state/DATA ya existen (y, si había un presupuesto persistido, ya se restauró).
function initEscenarioModule() {
  state.scenarios = loadPersistedScenarios();
  if (scenarioQuitarImportado(state.scenarios)) persistScenarios();
  ForecastEscenario.sincronizar(); // el corte activo del Forecast, como un escenario más (si ya se leyó; si no, entra al llegar)
  loadBaseScenario();
  state.overrides = JSON.parse(JSON.stringify(baseOverrides())); // el escenario actual parte del base
  wireEscenarioEvents();
  refreshFilters(true);
  renderScenarios();
  renderSim();
  markScenarioDirty();
  initEditGrid();
}

// Re-renderiza todo lo de Escenarios después de cargar un presupuesto nuevo (llamado desde
// applyDataset() en app.js). No vuelve a enganchar eventos — eso ya se hizo una sola vez en
// initEscenarioModule().
function refreshEscenarioModule() {
  if (typeof ganttEditResetUndo === "function") ganttEditResetUndo();
  refreshFilters(true);
  renderScenarios();
  renderSim();
  markScenarioDirty();
  renderEditGrid();
}
