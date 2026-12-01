// MATRIZ Y CURVAS — el apartado donde se VEN y se MODIFICAN la matriz de semanas óptimas de poda y las curvas propias
// Tres pestañas (todo dentro de la pantalla «Matriz y Curvas»):
//  · Curva real: la curva de cosecha del Excel (solo lectura) y, debajo, el factor de la matriz por semana de poda de la
//    misma variedad (dónde está la semana óptima y cuánto rinde la poda elegida).
//  · Matriz de poda: tabla editable (variedad × semana × año frío/neutral/caliente) con su gráfico. Lo editado se guarda en
//    este navegador, se aplica al instante en Escenarios y Wish List y se puede restablecer a lo de la base.
//  · Semanas de transición: tablas de solo lectura de las semanas entre la poda y el inicio de la cosecha: por variedad y semana de poda (hoja
//    «Tiempos» del presupuesto) y por bloque (con el inicio de cosecha que resulta y de dónde sale la transición).
//  · Curvas propias: editor de curvas propias (porcentaje por semana, se normaliza a 100 %) que reemplazan a la del Excel
//    en los ESCENARIOS para la variedad (y empresa/módulo) elegida; el Base no cambia. Se puede partir de la curva real.
// Las curvas del Excel NO se tocan: se ven y se comparan, y las propias van por encima.
//
// Depende de globals de app.js/escenario.js/matrizPoda.js (todos se usan dentro de funciones, nunca al cargar este
// archivo): $, rows, clean, norm, num, uniq, escapeHtml, showToast, renderDynamicChart, resizeAllCharts, numericTextEditor,
// downloadCSV, state, CURVE_TABLE, PODA_META, fundoVariedadKey, buildCurveCatalog, calcularInicioCosecha, normalizeCurve, persistCurves, renderCurveLibrary, renderCurvePreview, renderSim,
// PODA_MATRIX y las funciones podaMatrix* / podaFactor / podaOptimalWeeks.

const MC_UI = { tab: "real" };
const TR_UI = {
  fundo: null,
  metric: "tf",
  camp: null,
  table: null,
  blockTable: null,
};
const MC_YEAR_COLORS = ["#2f6fed", "#0f6a57", "#e83737"]; // frío, neutral, caliente

const mcPageActive = () => {
  const p = $("page-curves");
  return !!p && p.classList.contains("active");
};
const mcNat = (a, b) =>
  String(a ?? "").localeCompare(String(b ?? ""), "es", { numeric: true });

function mcFillSelect(id, options, value) {
  const el = $(id);
  if (!el) return;
  el.innerHTML = options
    .map(
      (o) =>
        `<option value="${escapeHtml(String(o.value))}">${escapeHtml(o.label)}</option>`,
    )
    .join("");
  if (options.some((o) => String(o.value) === String(value)))
    el.value = String(value);
}

function mcShowTab(tab) {
  MC_UI.tab = tab;
  document.querySelectorAll("[data-mctab]").forEach((b) => {
    const on = b.dataset.mctab === tab;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  [
    ["real", "mcReal"],
    ["matrix", "mcMatrix"],
    ["trans", "mcTrans"],
    ["own", "mcOwn"],
  ].forEach(([t, id]) => $(id)?.classList.toggle("active", t === tab));
  if (tab === "real") {
    renderCurveExplorer();
    renderCurvePreview();
  }
  mcRenderActive();
}

// Repinta la pestaña a la vista (se llama al entrar a la pantalla, al cambiar de pestaña y cuando cambian la matriz o las curvas).
function mcRenderActive() {
  if (!mcPageActive()) return;
  if (MC_UI.tab === "matrix") renderMatrixEditor();
  else if (MC_UI.tab === "own") renderOwnEditor();
  else if (MC_UI.tab === "trans") renderTransitionTab();
  setTimeout(() => {
    resizeAllCharts();
    MX_UI.table?.redraw(true);
    OC_UI.table?.redraw(true);
    TR_UI.table?.redraw(true);
    TR_UI.blockTable?.redraw(true);
  }, 0);
}

// Pestaña «Curva real»: factor de la matriz de la variedad del explorador
// Semanas de una variedad en el orden de la campaña: arranca justo después del hueco más largo del ciclo (p. ej. 46…52, 1…18,
// y una semana suelta añadida a mano, como la 30, queda al final en vez de partir la fila en dos).
function mxWeekOrder(weeks) {
  const ws = [...new Set(weeks)].sort((a, b) => a - b);
  if (ws.length < 2 || ws.length === 52) return ws;
  let best = -1,
    start = ws[0];
  ws.forEach((w, i) => {
    const next = ws[(i + 1) % ws.length];
    const gap = (next - w + 52) % 52 || 52;
    if (gap > best) {
      best = gap;
      start = next;
    }
  });
  const k = ws.indexOf(start);
  return [...ws.slice(k), ...ws.slice(0, k)];
}

function mcRenderFactor(variety, poda) {
  const box = $("curveFactorBox");
  if (!box) return;
  const e =
    variety && podaMatrixLoaded()
      ? PODA_MATRIX.byVariety.get(clean(variety))
      : null;
  const note = $("curveFactorNote");
  if (!e) {
    $("curveFactorChart").style.display = "none";
    note.textContent = !podaMatrixLoaded()
      ? "Sin matriz de poda cargada: se lee de la base del servidor («Recargar» en «Carga de Datos»); ábrela en la pestaña «Matriz de poda»."
      : `La matriz de poda no tiene factores para ${variety || "esta variedad"}.`;
    return;
  }
  $("curveFactorChart").style.display = "";
  const ws = mxWeekOrder(Object.keys(e.w).map(Number));
  const series = [0, 1, 2].map((yi) => ({
    name: PODA_YEAR_TYPES[yi].label,
    data: ws.map((w) => e.w[w][yi]),
    color: MC_YEAR_COLORS[yi],
    width: yi === PODA_YEAR_TYPE ? 3 : 1.5,
    markers: false,
  }));
  const at = ws.indexOf(poda);
  if (at >= 0)
    series.push({
      name: `Poda elegida (sem. ${poda})`,
      data: ws.map((w, i) => (i === at ? e.w[w][PODA_YEAR_TYPE] : null)),
      color: "#ff922e",
      noLine: true,
      markers: true,
      symbolSize: 12,
    });
  renderDynamicChart("curveFactorChart", {
    type: "line",
    categories: ws.map((w) => `S${w}`),
    series,
    yAxisLabel: "factor (1 = óptima)",
    unit: "",
    decimals: 2,
  });
  const opt = podaOptimalWeeks(variety);
  const f = at >= 0 ? e.w[poda][PODA_YEAR_TYPE] : null;
  note.textContent = `${e.variety} · año neutral (el que usan Escenarios y Wish List): semana óptima ${opt ? opt.text : "—"}. ${f != null ? `La poda elegida (sem. ${poda}) rinde ${Math.round(100 * f)} % de la óptima.` : `La semana ${poda} no está en la matriz.`}`;
}

// Pestaña «Matriz de poda»
const MX_UI = {
  variety: null,
  table: null,
  built: false,
  syncing: false,
  pullTimer: null,
};

const mxVarietyList = () =>
  [...PODA_MATRIX.byVariety.values()].map((v) => v.variety).sort(mcNat);
const mxEntry = () => PODA_MATRIX.byVariety.get(clean(MX_UI.variety || ""));

function mxRowData() {
  const e = mxEntry();
  if (!e) return [];
  return mxWeekOrder(Object.keys(e.w).map(Number)).map((w) => ({
    week: w,
    f0: e.w[w][0],
    f1: e.w[w][1],
    f2: e.w[w][2],
  }));
}

function mxFmt(cell, yi) {
  const v = cell.getValue();
  if (v == null || v === "") return "";
  const txt = Number(v).toFixed(2);
  const week = cell.getData().week;
  if (!podaMatrixIsEdited(MX_UI.variety, week, yi)) return txt;
  const org = PODA_MATRIX.orig.get(clean(MX_UI.variety))?.w[week];
  return `<span class="cell-mod" title="${org ? `Valor de la base: ${org[yi].toFixed(2)}` : "Semana añadida a mano"}">${txt}</span>`;
}

function initMxTable() {
  if (MX_UI.table || !window.Tabulator || !$("mxTable")) return;
  const col = (yi) => ({
    title:
      yi === PODA_YEAR_TYPE
        ? `${PODA_YEAR_TYPES[yi].label} ★`
        : PODA_YEAR_TYPES[yi].label,
    field: `f${yi}`,
    hozAlign: "center",
    headerSort: false,
    minWidth: 90,
    cssClass: "editable-cell",
    headerTooltip:
      yi === PODA_YEAR_TYPE
        ? "La de partida en Escenarios y Wish List (como el Excel del presupuesto); cada campaña puede rotular otra en el Editor de Ajustes"
        : "Se usa en las campañas que se rotulen con este tipo de año en el Editor de Ajustes",
    editor: numericTextEditor,
    editorParams: { min: 0, max: 2 },
    formatter: (cell) => mxFmt(cell, yi),
  });
  MX_UI.table = new Tabulator("#mxTable", {
    data: mxRowData(),
    index: "week",
    height: "440px",
    layout: "fitColumns",
    placeholder: "Sin semanas",
    // Modo «hoja de cálculo» como el Editor de Ajustes y los Precios: rango, copiar/pegar desde Excel, Supr para vaciar.
    selectableRange: true,
    selectableRangeAutoFocus: false,
    selectableRangeColumns: true,
    selectableRangeClearCells: true,
    clipboard: true,
    clipboardPasteAction: "range",
    clipboardPasteParser: "range",
    columns: [
      {
        title: "Semana",
        field: "week",
        width: 82,
        headerSort: false,
        formatter: (c) => `S${c.getValue()}`,
      },
      col(0),
      col(1),
      col(2),
    ],
  });
  // Tabulator no admite replaceData/getData antes de terminar de construirse: hasta «tableBuilt» las llamadas se omiten.
  MX_UI.table.on("tableBuilt", () => {
    MX_UI.built = true;
    mxSyncTable();
  });
  MX_UI.table.on("cellDblClick", (e, cell) => {
    if (/^f[012]$/.test(cell.getColumn().getField())) cell.edit(true);
  });
  // «dataChanged» cubre editar una celda, pegar un rango y Supr (ver wishlist.js: el pegado no dispara «cellEdited»).
  MX_UI.table.on("dataChanged", mxPullSoon);
}

function mxPullSoon() {
  if (MX_UI.syncing) return;
  clearTimeout(MX_UI.pullTimer);
  MX_UI.pullTimer = setTimeout(mxPullFromTable, 30);
}

// Lee la tabla -> matriz. Un valor no válido (texto, negativo, mayor que 2, vacío) no se acepta: la celda vuelve al último válido.
function mxPullFromTable() {
  if (MX_UI.syncing || !MX_UI.table || !MX_UI.built || !mxEntry()) return;
  let changed = 0,
    bad = false;
  MX_UI.table.getData().forEach((row) => {
    [0, 1, 2].forEach((yi) => {
      const n = num(row[`f${yi}`]);
      const cur = podaFactor(MX_UI.variety, row.week, yi);
      if (n == null || n < 0 || n > 2) {
        bad = true;
        return;
      }
      if (cur == null || Math.abs(n - cur) < 1e-12) return;
      if (podaMatrixSetCell(MX_UI.variety, row.week, yi, n)) changed++;
    });
  });
  if (bad)
    showToast(
      "Valor no válido: escribe un número entre 0 y 2 (1 = semana óptima). Esa celda volvió a su valor anterior.",
      "warn",
    );
  if (changed || bad) mxSyncTable();
  if (changed) podaMatrixCommit();
  mxRenderChart();
  mxRenderInfo();
}

function mxSyncTable() {
  if (!MX_UI.table || !MX_UI.built) return;
  MX_UI.syncing = true;
  Promise.resolve(MX_UI.table.replaceData(mxRowData())).finally(() => {
    MX_UI.syncing = false;
  });
}

function mxRenderChart() {
  const e = mxEntry();
  if (!e) return;
  const ws = mxWeekOrder(Object.keys(e.w).map(Number));
  const series = [0, 1, 2].map((yi) => ({
    name:
      PODA_YEAR_TYPES[yi].label + (yi === PODA_YEAR_TYPE ? " (en uso)" : ""),
    data: ws.map((w) => e.w[w][yi]),
    color: MC_YEAR_COLORS[yi],
    width: yi === PODA_YEAR_TYPE ? 3 : 1.5,
    markers: false,
  }));
  // Podas del presupuesto de esta variedad, sobre la curva del año neutral: dónde está hoy cada bloque frente a la óptima.
  const budget = new Set(
    rows
      .filter(
        (r) => clean(r.variety) === clean(e.variety) && r.base_prune != null,
      )
      .map((r) => r.base_prune),
  );
  const on = ws.filter((w) => budget.has(w));
  if (on.length)
    series.push({
      name: "Podas del presupuesto",
      data: ws.map((w) => (budget.has(w) ? e.w[w][PODA_YEAR_TYPE] : null)),
      color: "#ff922e",
      noLine: true,
      markers: true,
      symbolSize: 11,
    });
  renderDynamicChart("mxChart", {
    type: "line",
    categories: ws.map((w) => `S${w}`),
    series,
    yAxisLabel: "factor (1 = óptima)",
    unit: "",
    decimals: 2,
  });
  const opt = podaOptimalWeeks(e.variety);
  const pct = (f) => `${Math.round(100 * f)} %`;
  const bl = [...budget]
    .sort((a, b) => a - b)
    .map(
      (w) =>
        `sem. ${w}${e.w[w] ? ` (${pct(e.w[w][PODA_YEAR_TYPE])})` : " (fuera de la matriz)"}`,
    );
  $("mxChartNote").textContent =
    `Semana óptima (año neutral): ${opt ? opt.text : "—"}.` +
    (bl.length
      ? ` Podas del presupuesto de ${e.variety}: ${bl.join(" · ")}.`
      : ` El presupuesto no tiene bloques de ${e.variety} con poda.`);
}

function mxRenderInfo() {
  const n = podaMatrixEditedCount();
  $("mxInfo").textContent =
    `${PODA_MATRIX.byVariety.size} variedades · ${n ? `${n} valor${n === 1 ? "" : "es"} editado${n === 1 ? "" : "s"}` : "sin ediciones"}${PODA_MATRIX.fileName ? ` · original: ${PODA_MATRIX.fileName}` : ""}`;
  $("mxInfo").className = `tag${n ? " hl-tag" : ""}`;
  if ($("mxResetVar")) $("mxResetVar").disabled = !mxEntry();
  if ($("mxResetAll")) $("mxResetAll").disabled = !n;
}

// Variedades del presupuesto que aún no están en la matriz (para poder agregarlas) y de cuál copiar sus semanas.
function mxFillAddVariety() {
  const inM = new Set(PODA_MATRIX.byVariety.keys());
  const free = uniq(
    rows.filter((r) => r.base_prune != null).map((r) => r.variety),
  )
    .filter((v) => !inM.has(clean(v)))
    .sort(mcNat);
  $("mxAddVarBox").style.display = free.length ? "" : "none";
  mcFillSelect(
    "mxNewVar",
    free.map((v) => ({ value: v, label: v })),
    free[0],
  );
  mcFillSelect(
    "mxCopyFrom",
    mxVarietyList().map((v) => ({ value: v, label: v })),
    MX_UI.variety,
  );
}

function renderMatrixEditor() {
  const loaded = podaMatrixLoaded();
  $("mxEmpty").style.display = loaded ? "none" : "";
  $("mxMain").style.display = loaded ? "" : "none";
  if (!loaded) return;
  const vars = mxVarietyList();
  if (!vars.some((v) => clean(v) === clean(MX_UI.variety || ""))) {
    // Primera variedad que además esté en el presupuesto (es la que más sirve ver), o la primera de la lista.
    const inBudget = new Set(rows.map((r) => clean(r.variety)));
    MX_UI.variety = vars.find((v) => inBudget.has(clean(v))) || vars[0];
  }
  mcFillSelect(
    "mxVariety",
    vars.map((v) => ({ value: v, label: v })),
    MX_UI.variety,
  );
  mxFillAddVariety();
  initMxTable();
  mxSyncTable();
  mxRenderChart();
  mxRenderInfo();
}

// Pestaña «Curvas propias»
// w = la curva que se está editando (copia de trabajo; no toca state.curves hasta «Guardar»): { company, module, variety,
// mode: 'relative' | 'absolute', enabled, points: [{ week, pct }] } con pct en % (se normaliza a 100 % al guardar).
const OC_UI = {
  idx: -1,
  w: null,
  table: null,
  built: false,
  syncing: false,
  pullTimer: null,
  realPoda: "",
};

const ocBlank = () => ({
  company: "",
  module: "",
  variety: "",
  mode: "relative",
  enabled: true,
  points: [],
});

function ocLoad(idx) {
  OC_UI.idx = idx;
  const c = state.curves[idx];
  OC_UI.w = c
    ? {
        company: c.company || "",
        module: c.module || "",
        variety: c.variety,
        mode: c.mode === "relative" ? "relative" : "absolute",
        enabled: c.enabled !== false,
        points: c.points.map((p) => ({
          week: p.week,
          pct: Math.round(p.value * 1e6) / 1e4,
        })),
      }
    : ocBlank();
  OC_UI.realPoda = "";
}

// Fundo con el que se mira la curva real: la empresa elegida o, con «Todas», la primera que tenga la variedad.
function ocFundo() {
  const w = OC_UI.w;
  if (w.company) return w.company;
  const cat = buildCurveCatalog();
  return (
    Object.keys(cat)
      .sort()
      .find((f) => cat[f][w.variety]) || ""
  );
}

const ocRealPodas = () =>
  buildCurveCatalog()[ocFundo()]?.[OC_UI.w.variety] || [];

// Curva real del Excel (fundo, variedad, semana de poda) como puntos { week, pct } en el modo pedido, o null si no se puede
// convertir. Semana relativa a la poda = tiempo de formación + semana relativa de cosecha − 1 (curveForRow cuenta las semanas
// «desde la poda»); semana de campaña = inicio de cosecha + semana relativa − 1, dando la vuelta a las 52 semanas.
function ocRealPoints(fundo, variety, poda, mode) {
  const row = CURVE_TABLE[fundoVariedadKey(fundo, variety)]?.[String(poda)];
  if (!row) return null;
  const tf =
    PODA_META[[String(fundo).toUpperCase(), variety, poda].join("|")]
      ?.tiempo_formacion;
  if (tf == null) return null;
  const inicio = calcularInicioCosecha(poda, tf);
  const pts = Object.keys(row)
    .map(Number)
    .sort((a, b) => a - b)
    .map((s) => ({
      week:
        mode === "relative"
          ? tf + s - 1
          : ((((inicio + s - 2) % 52) + 52) % 52) + 1,
      pct: Math.round(row[s] * 1e6) / 1e4,
    }));
  if (mode === "relative") return pts;
  // En semana de campaña el ciclo es de 52 (lo que pasa de la 52 vuelve a la 1, igual que calcularSemanaRelativa). Si alguna
  // curva tuviera más de 52 semanas, lo que cae en la misma casilla se suma, como hace el motor (una fila por semana).
  const byWeek = new Map();
  pts.forEach((p) => byWeek.set(p.week, (byWeek.get(p.week) || 0) + p.pct));
  return [...byWeek].map(([week, pct]) => ({
    week,
    pct: Math.round(pct * 1e4) / 1e4,
  }));
}

function ocPointsClean() {
  return OC_UI.w.points.filter(
    (p) =>
      p.week != null && p.pct != null && isFinite(p.week) && isFinite(p.pct),
  );
}

function ocRenderSum() {
  const sum = OC_UI.w.points.reduce((a, p) => a + (+p.pct || 0), 0);
  const tag = $("ocSum");
  tag.textContent = OC_UI.w.points.length
    ? `Suma: ${sum.toFixed(1)} %${Math.abs(sum - 100) > 0.05 ? " · se normaliza a 100 % al guardar" : ""}`
    : "Sin puntos";
  tag.className = `tag${OC_UI.w.points.length && Math.abs(sum - 100) > 0.05 ? " hl-tag" : ""}`;
}

function ocRenderChart() {
  const w = OC_UI.w;
  const pts = ocPointsClean().sort((a, b) => a.week - b.week);
  const sum = pts.reduce((a, p) => a + p.pct, 0);
  const real = OC_UI.realPoda
    ? ocRealPoints(ocFundo(), w.variety, +OC_UI.realPoda, w.mode)
    : null;
  const weeks = [
    ...new Set([...pts.map((p) => p.week), ...(real || []).map((p) => p.week)]),
  ].sort((a, b) => a - b);
  const series = [];
  if (pts.length)
    series.push({
      name: "Curva propia (a 100 %)",
      data: weeks.map((x) => {
        const p = pts.find((q) => q.week === x);
        return p && sum > 0 ? (100 * p.pct) / sum : null;
      }),
      color: EVERGREEN_PALETTE[0],
      width: 3,
      markers: true,
      area: true,
    });
  if (real)
    series.push({
      name: `Curva real del Excel (poda ${OC_UI.realPoda})`,
      data: weeks.map((x) => {
        const p = real.find((q) => q.week === x);
        return p ? p.pct : null;
      }),
      color: "#9aa3af",
      dash: "dash",
      width: 2,
      markers: false,
    });
  renderDynamicChart("ocChart", {
    type: "line",
    categories: weeks.map(String),
    series,
    yAxisLabel: "% de la cosecha",
    unit: "%",
    decimals: 2,
    emptyText:
      "Agrega puntos (semana y %) o parte de la curva real del Excel para verla aquí.",
  });
}

function ocRenderStatus() {
  const w = OC_UI.w,
    el = $("ocStatus");
  if (!w.variety) {
    el.textContent = "Elige la variedad a la que se aplica esta curva.";
    return;
  }
  const n = rows.filter(
    (r) =>
      r.variety === w.variety &&
      (!w.company || r.company === w.company) &&
      (!w.module || String(r.module) === String(w.module)),
  ).length;
  el.textContent = `Se aplica a ${n} bloque${n === 1 ? "" : "s"} del presupuesto de ${w.variety}${w.company ? ` · ${w.company}` : ""}${w.module ? ` · módulo ${w.module}` : ""} (con curva propia activa, los Escenarios usan esta curva en vez de la del Excel; el Base no cambia).`;
}

function ocSyncTable() {
  if (!OC_UI.table || !OC_UI.built) return;
  OC_UI.syncing = true;
  Promise.resolve(
    OC_UI.table.replaceData(
      OC_UI.w.points.map((p) => ({ week: p.week, pct: p.pct })),
    ),
  ).finally(() => {
    OC_UI.syncing = false;
  });
}

// El título de la columna «Semana» depende del modo de la curva; solo se puede cambiar cuando la tabla ya terminó de construirse
// (antes Tabulator avisaba «No matching column found: week» y el título inicial no se aplicaba).
function ocWeekTitle() {
  if (!OC_UI.built || !OC_UI.table) return;
  OC_UI.table
    .getColumn("week")
    ?.updateDefinition({
      title:
        OC_UI.w.mode === "relative"
          ? "Semana desde la poda"
          : "Semana de campaña (1–52)",
    });
}

function initOcTable() {
  if (OC_UI.table || !window.Tabulator || !$("ocTable")) return;
  OC_UI.table = new Tabulator("#ocTable", {
    data: OC_UI.w.points.map((p) => ({ week: p.week, pct: p.pct })),
    height: "380px",
    layout: "fitColumns",
    placeholder: "Sin puntos: agrega una fila o parte de la curva real",
    selectableRows: true,
    columns: [
      {
        title: "Semana",
        field: "week",
        headerSort: false,
        hozAlign: "right",
        editor: numericTextEditor,
        editorParams: {},
        cssClass: "editable-cell",
      },
      {
        title: "% de la cosecha",
        field: "pct",
        headerSort: false,
        hozAlign: "right",
        editor: numericTextEditor,
        editorParams: { min: 0 },
        cssClass: "editable-cell",
        formatter: (c) =>
          c.getValue() == null || c.getValue() === ""
            ? ""
            : Number(c.getValue()).toFixed(2),
      },
    ],
  });
  OC_UI.table.on("tableBuilt", () => {
    OC_UI.built = true;
    ocWeekTitle();
    ocSyncTable();
  });
  OC_UI.table.on("dataChanged", () => {
    if (OC_UI.syncing) return;
    clearTimeout(OC_UI.pullTimer);
    OC_UI.pullTimer = setTimeout(() => {
      if (!OC_UI.built) return;
      OC_UI.w.points = OC_UI.table
        .getData()
        .map((r) => ({ week: num(r.week), pct: num(r.pct) }));
      ocRenderSum();
      ocRenderChart();
    }, 30);
  });
}

function ocModuleOptions() {
  const w = OC_UI.w;
  const mods = uniq(
    rows
      .filter(
        (r) =>
          (!w.company || r.company === w.company) &&
          (!w.variety || r.variety === w.variety),
      )
      .map((r) => String(r.module)),
  ).sort(mcNat);
  return [
    { value: "", label: "Todos los módulos" },
    ...mods.map((m) => ({ value: m, label: `Módulo ${m}` })),
  ];
}

function renderOwnEditor() {
  if (!OC_UI.w) ocLoad(-1);
  if (OC_UI.idx >= state.curves.length) ocLoad(-1);
  const w = OC_UI.w;
  const varieties = uniq(rows.map((r) => r.variety)).sort(mcNat);
  if (w.variety && !varieties.includes(w.variety) && varieties.length)
    varieties.unshift(w.variety); // curva de otra carga: se conserva
  mcFillSelect(
    "ocSel",
    [
      { value: -1, label: "＋ Nueva curva" },
      ...state.curves.map((c, i) => ({
        value: i,
        label: `${i + 1}. ${c.variety} · ${c.company || "Todas"} · ${c.module ? `M${c.module}` : "todos los módulos"} · ${c.mode === "relative" ? "desde la poda" : "semana de campaña"}${c.enabled === false ? " (apagada)" : ""}`,
      })),
    ],
    OC_UI.idx,
  );
  mcFillSelect(
    "ocCompany",
    [
      { value: "", label: "Todas las empresas" },
      ...uniq(rows.map((r) => r.company)).map((c) => ({ value: c, label: c })),
    ],
    w.company,
  );
  mcFillSelect(
    "ocVariety",
    [
      { value: "", label: "Elige la variedad…" },
      ...varieties.map((v) => ({ value: v, label: v })),
    ],
    w.variety,
  );
  mcFillSelect("ocModule", ocModuleOptions(), w.module);
  $("ocMode").value = w.mode;
  $("ocEnabled").checked = w.enabled;
  const podas = w.variety ? ocRealPodas() : [];
  mcFillSelect(
    "ocRealPoda",
    [
      {
        value: "",
        label: podas.length
          ? "Sin comparar"
          : "Sin curva real de esta variedad",
      },
      ...podas.map((p) => ({ value: p, label: `Poda semana ${p}` })),
    ],
    OC_UI.realPoda,
  );
  if (!podas.map(String).includes(OC_UI.realPoda)) OC_UI.realPoda = "";
  $("ocUseReal").disabled = !OC_UI.realPoda;
  $("ocDelete").disabled = OC_UI.idx < 0;
  initOcTable();
  ocWeekTitle();
  ocSyncTable();
  ocRenderSum();
  ocRenderChart();
  ocRenderStatus();
}

function ocSave() {
  const w = OC_UI.w;
  const err = (msg) => {
    showToast(msg, "warn");
    return false;
  };
  if (!w.variety) return err("Elige la variedad a la que se aplica la curva.");
  // matchingCurve usa la primera curva que coincide: una segunda para la misma empresa, módulo y variedad no se usaría nunca.
  if (state.curves.some((c, i) => i !== OC_UI.idx && curveKey(c) === curveKey(w)))
    return err(
      "Ya hay una curva para esa empresa, módulo y variedad: ábrela con ✎ en la biblioteca para editarla, o bórrala primero.",
    );
  const pts =
    OC_UI.table && OC_UI.built
      ? OC_UI.table
          .getData()
          .map((r) => ({ week: num(r.week), pct: num(r.pct) }))
      : w.points;
  const used = pts.filter((p) => p.week != null || p.pct != null);
  if (used.length < 2)
    return err("La curva necesita al menos dos puntos (semana y %).");
  const lo = w.mode === "relative" ? -52 : 1,
    hi = w.mode === "relative" ? 104 : 52;
  for (const p of used) {
    if (
      p.week == null ||
      !Number.isInteger(p.week) ||
      p.week < lo ||
      p.week > hi
    )
      return err(
        `Semana no válida (${p.week ?? "vacía"}): usa un número entero entre ${lo} y ${hi}${w.mode === "relative" ? " (semanas desde la poda)" : " (semana de campaña)"}.`,
      );
    if (p.pct == null || p.pct < 0)
      return err(
        `Falta el % de la semana ${p.week} (debe ser un número mayor o igual a 0).`,
      );
  }
  if (new Set(used.map((p) => p.week)).size !== used.length)
    return err("Hay semanas repetidas: cada semana va una sola vez.");
  if (!used.some((p) => p.pct > 0))
    return err("Todos los porcentajes son 0: la curva no repartiría nada.");
  const curve = {
    company: w.company,
    module: w.module,
    variety: w.variety,
    mode: w.mode,
    enabled: w.enabled,
    points: normalizeCurve(
      used
        .sort((a, b) => a.week - b.week)
        .map((p) => ({ week: p.week, value: p.pct })),
    ),
  };
  if (OC_UI.idx >= 0) state.curves[OC_UI.idx] = curve;
  else {
    state.curves.push(curve);
    OC_UI.idx = state.curves.length - 1;
  }
  persistCurves();
  ocLoad(OC_UI.idx);
  renderCurveLibrary();
  renderCurvePreview();
  renderSim();
  renderOwnEditor();
  showToast(
    "Curva guardada. Los Escenarios ya la usan para esa variedad.",
    "ok",
  );
  return true;
}

function ocDelete() {
  if (OC_UI.idx < 0) return;
  if (
    !window.confirm(
      "¿Eliminar esta curva propia? Los Escenarios volverán a usar la curva del Excel para esa variedad.",
    )
  )
    return;
  state.curves.splice(OC_UI.idx, 1);
  persistCurves();
  ocLoad(-1);
  renderCurveLibrary();
  renderCurvePreview();
  renderSim();
  renderOwnEditor();
  showToast("Curva eliminada.", "ok");
}

// Desde el ✎ de la biblioteca: abre la curva en el editor.
function mcEditCurve(idx) {
  if (!(idx >= 0 && idx < state.curves.length)) return;
  mcShowTab("own");
  ocLoad(idx);
  renderOwnEditor();
  $("ocCard")?.scrollIntoView({ block: "start" });
}

// Pestaña «Semanas de transición» (solo lectura)
// Tabla 1: variedad × semana de poda con las semanas de transición (o de cosecha) de la hoja «Tiempos» (PODA_META: «FUNDO|variedad|poda» ->
// { tiempo_formacion, semanas_cosecha }). Tabla 2: por bloque de la campaña elegida, su poda, su transición y el inicio de cosecha que resulta
// (inicioCosechaFila, escenario.js: poda + transición, o el «Inicio Cosecha» propio del bloque). Nunca se inventa: lo que no hay se ve como «—».
function trMetaEntries() {
  return Object.keys(PODA_META || {})
    .map((k) => {
      const [fundo, variety, poda] = k.split("|");
      return { fundo, variety, poda: +poda, ...PODA_META[k] };
    })
    .filter((e) => e.fundo && e.variety && isFinite(e.poda));
}

function trHeat(v, lo, hi) {
  if (v == null) return "";
  const t = hi > lo ? (v - lo) / (hi - lo) : 0;
  return `hsl(150, 38%, ${Math.round(94 - 34 * t)}%)`;
}

function renderTransitionTab() {
  const entries = trMetaEntries();
  const fundos = uniq(entries.map((e) => e.fundo)).sort();
  if (!TR_UI.fundo || !fundos.includes(TR_UI.fundo))
    TR_UI.fundo = fundos.includes("ACP") ? "ACP" : fundos[0] || null;
  mcFillSelect(
    "trFundo",
    fundos.map((f) => ({ value: f, label: f })),
    TR_UI.fundo,
  );
  document.querySelectorAll("[data-trmetric]").forEach((b) => {
    const on = b.dataset.trmetric === TR_UI.metric;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });

  // ---- tabla 1: variedad × semana de poda
  const field = TR_UI.metric === "cos" ? "semanas_cosecha" : "tiempo_formacion";
  const mine = entries.filter((e) => e.fundo === TR_UI.fundo);
  const weeks = mxWeekOrder(mine.map((e) => e.poda));
  const varieties = uniq(mine.map((e) => e.variety)).sort(mcNat);
  const byKey = new Map(mine.map((e) => [`${e.variety}|${e.poda}`, e[field]]));
  const vals = mine.map((e) => e[field]).filter((v) => v != null);
  const lo = vals.length ? Math.min(...vals) : 0,
    hi = vals.length ? Math.max(...vals) : 0;
  const data = varieties.map((v) => {
    const d = { variety: v };
    weeks.forEach((w) => {
      d["w" + w] = byKey.get(`${v}|${w}`) ?? null;
    });
    return d;
  });
  const cols = [
    {
      title: "Variedad",
      field: "variety",
      frozen: true,
      width: 130,
      headerSort: false,
    },
  ].concat(
    weeks.map((w) => ({
      title: `S${w}`,
      field: "w" + w,
      hozAlign: "center",
      width: 46,
      headerSort: false,
      headerTooltip: `Semana de poda ${w}`,
      formatter: (cell) => {
        const v = cell.getValue();
        if (v == null) return '<span style="color:#b6c1bc">—</span>';
        cell.getElement().style.background = trHeat(v, lo, hi);
        return String(v);
      },
    })),
  );
  if ($("trInfo"))
    $("trInfo").textContent = mine.length
      ? `${varieties.length} variedades · ${weeks.length} semanas de poda · ${TR_UI.metric === "cos" ? "semanas de cosecha" : "semanas de transición"}${vals.length ? ` (${lo}–${hi})` : ""}`
      : "Aún no hay presupuesto cargado para ver los tiempos";
  if (!TR_UI.table && window.Tabulator && $("trTable")) {
    TR_UI.table = new Tabulator("#trTable", {
      data,
      columns: cols,
      layout: "fitData",
      maxHeight: "460px",
      placeholder:
        "Aún no hay presupuesto cargado (hoja «Tiempos») para ver las semanas de transición.",
    });
    TR_UI.table.on("tableBuilt", () => {
      TR_UI.built1 = true;
      renderTransitionTab();
    }); // Tabulator no admite setData/setColumns antes de terminar de construirse
  } else if (TR_UI.table && TR_UI.built1) {
    TR_UI.table.setColumns(cols);
    TR_UI.table.setData(data);
  }

  // ---- tabla 2: por bloque
  const camps = uniq(
    (typeof rows !== "undefined" ? rows : []).map((r) => r.campaign),
  ).sort((a, b) => campaignOrder(a) - campaignOrder(b));
  if (!TR_UI.camp || !camps.includes(TR_UI.camp))
    TR_UI.camp = camps.length
      ? closestAvailableCampaign(camps, currentCampaignLabel())
      : null;
  mcFillSelect(
    "trCamp",
    camps.map((c) => ({ value: c, label: c })),
    TR_UI.camp,
  );
  const metaKey = (r) =>
    [String(r.company || "").toUpperCase(), r.variety, r.base_prune].join("|");
  const blocks = rows
    .filter((r) => r.campaign === TR_UI.camp)
    .map((r) => {
      const tf = r.tiempo_formacion;
      const inicio =
        r.base_prune != null || r.inicio_cosecha != null
          ? inicioCosechaFila(r, r.base_prune)
          : null;
      const meta = PODA_META[metaKey(r)];
      let fuente = "—";
      if (r.curva_base === "ejecucion")
        fuente = "Curva en ejecución (cosecha real): no usa transición";
      else if (r.inicio_cosecha != null)
        fuente = "Inicio Cosecha del bloque (Programacion)";
      else if (tf != null && meta && meta.tiempo_formacion === tf)
        fuente =
          r._tiempoWeekUsada != null && r._tiempoWeekUsada !== r.base_prune
            ? `Tiempos (se usa la semana de poda ${r._tiempoWeekUsada}, la más cercana)`
            : "Tiempos";
      else if (tf != null) fuente = "Transición del bloque (Programacion)";
      return {
        company: r.company,
        module: r.module,
        variety: r.variety,
        condition: r.condition || "",
        poda: r.base_prune ?? null,
        tf: tf ?? null,
        inicio,
        fuente,
      };
    })
    .sort(
      (a, b) =>
        mcNat(a.company, b.company) ||
        mcNat(a.module, b.module) ||
        mcNat(a.variety, b.variety),
    );
  const bcols = [
    { title: "Empresa", field: "company", width: 80, headerSort: false },
    { title: "Módulo", field: "module", width: 80, headerSort: false },
    { title: "Variedad", field: "variety", width: 140, headerSort: false },
    { title: "Condición", field: "condition", width: 110, headerSort: false },
    {
      title: "Poda (sem.)",
      field: "poda",
      hozAlign: "center",
      width: 100,
      headerSort: false,
      formatter: (c) => (c.getValue() == null ? "—" : c.getValue()),
    },
    {
      title: "Transición (sem.)",
      field: "tf",
      hozAlign: "center",
      width: 130,
      headerSort: false,
      formatter: (c) => (c.getValue() == null ? "—" : c.getValue()),
    },
    {
      title: "Inicio cosecha (sem.)",
      field: "inicio",
      hozAlign: "center",
      width: 150,
      headerSort: false,
      formatter: (c) => (c.getValue() == null ? "—" : c.getValue()),
    },
    {
      title: "Fuente de la transición",
      field: "fuente",
      width: 300,
      headerSort: false,
    },
  ];
  if ($("trBlockInfo"))
    $("trBlockInfo").textContent = camps.length
      ? `${blocks.length} bloques · campaña ${TR_UI.camp}`
      : "Sin presupuesto cargado";
  if (!TR_UI.blockTable && window.Tabulator && $("trBlockTable")) {
    TR_UI.blockTable = new Tabulator("#trBlockTable", {
      data: blocks,
      columns: bcols,
      layout: "fitData",
      maxHeight: "460px",
      placeholder: "Aún no hay presupuesto cargado para ver los bloques.",
    });
    TR_UI.blockTable.on("tableBuilt", () => {
      TR_UI.built2 = true;
      renderTransitionTab();
    });
  } else if (TR_UI.blockTable && TR_UI.built2) {
    TR_UI.blockTable.setData(blocks);
  }
}

// Arranque (una sola vez, desde app.js)
function initMatrizCurvas() {
  wireTransitionTab();
  wireMatrixEditor();
  wireOwnCurveEditor();
}

function wireTransitionTab() {
  document
    .querySelectorAll("[data-mctab]")
    .forEach((b) =>
      b.addEventListener("click", () => mcShowTab(b.dataset.mctab)),
    );
  $("trFundo")?.addEventListener("change", (e) => {
    TR_UI.fundo = e.target.value;
    renderTransitionTab();
  });
  $("trCamp")?.addEventListener("change", (e) => {
    TR_UI.camp = e.target.value;
    renderTransitionTab();
  });
  document.querySelectorAll("[data-trmetric]").forEach((b) =>
    b.addEventListener("click", () => {
      TR_UI.metric = b.dataset.trmetric;
      renderTransitionTab();
    }),
  );
}

function wireMatrixEditor() {
  $("mxVariety")?.addEventListener("change", (e) => {
    MX_UI.variety = e.target.value;
    renderMatrixEditor();
  });
  $("mxResetVar")?.addEventListener("click", () => {
    const v = MX_UI.variety;
    if (
      !v ||
      !window.confirm(
        `¿Volver ${v} a los valores de la base? Se pierden los cambios hechos a mano en esta variedad.`,
      )
    )
      return;
    podaMatrixResetVariety(v);
    podaMatrixCommit();
    renderMatrixEditor();
    showToast(`${v} restablecida a lo de la base.`, "ok");
  });
  $("mxResetAll")?.addEventListener("click", () => {
    if (
      !window.confirm(
        "¿Volver TODA la matriz a los valores de la base? Se pierden todos los cambios hechos a mano.",
      )
    )
      return;
    podaMatrixResetAll();
    podaMatrixCommit();
    renderMatrixEditor();
    showToast("Matriz restablecida a lo de la base.", "ok");
  });
  $("mxAddWeekBtn")?.addEventListener("click", () => {
    const w = parseInt($("mxAddWeek").value, 10);
    if (!(w >= 1 && w <= 52)) {
      showToast("Escribe una semana de poda entre 1 y 52.", "warn");
      return;
    }
    const near = podaMatrixAddWeek(MX_UI.variety, w);
    if (near == null) {
      showToast(
        `La semana ${w} ya está en la matriz de ${MX_UI.variety}.`,
        "warn",
      );
      return;
    }
    $("mxAddWeek").value = "";
    podaMatrixCommit();
    renderMatrixEditor();
    showToast(
      `Semana ${w} añadida con los valores de la semana ${near}: ajústalos (doble clic en la celda).`,
      "ok",
    );
  });
  $("mxAddVarBtn")?.addEventListener("click", () => {
    const v = $("mxNewVar").value,
      from = $("mxCopyFrom").value;
    if (!podaMatrixAddVariety(v, from)) {
      showToast("No se pudo añadir esa variedad.", "warn");
      return;
    }
    MX_UI.variety = v;
    podaMatrixCommit();
    renderMatrixEditor();
    showToast(
      `${v} añadida con las semanas y valores de ${from}: ajústalos (doble clic en la celda).`,
      "ok",
    );
  });
}

function wireOwnCurveEditor() {
  const redrawOc = () => {
    ocRenderSum();
    ocRenderChart();
    ocRenderStatus();
  };
  $("ocSel")?.addEventListener("change", (e) => {
    ocLoad(+e.target.value);
    renderOwnEditor();
  });
  $("ocCompany")?.addEventListener("change", (e) => {
    OC_UI.w.company = e.target.value;
    OC_UI.w.module = "";
    renderOwnEditor();
  });
  $("ocVariety")?.addEventListener("change", (e) => {
    OC_UI.w.variety = e.target.value;
    OC_UI.w.module = "";
    OC_UI.realPoda = "";
    renderOwnEditor();
  });
  $("ocModule")?.addEventListener("change", (e) => {
    OC_UI.w.module = e.target.value;
    ocRenderStatus();
  });
  $("ocMode")?.addEventListener("change", (e) => {
    OC_UI.w.mode = e.target.value;
    renderOwnEditor();
  });
  $("ocEnabled")?.addEventListener("change", (e) => {
    OC_UI.w.enabled = e.target.checked;
  });
  $("ocRealPoda")?.addEventListener("change", (e) => {
    OC_UI.realPoda = e.target.value;
    $("ocUseReal").disabled = !OC_UI.realPoda;
    ocRenderChart();
  });
  $("ocUseReal")?.addEventListener("click", () => {
    const pts = ocRealPoints(
      ocFundo(),
      OC_UI.w.variety,
      +OC_UI.realPoda,
      OC_UI.w.mode,
    );
    if (!pts) {
      showToast(
        "Esta curva no tiene tiempo de formación registrado, así que no se puede convertir a esa forma de contar las semanas. Prueba con «semana de campaña».",
        "warn",
      );
      return;
    }
    OC_UI.w.points = pts;
    ocSyncTable();
    redrawOc();
    showToast(
      `Curva real de la poda ${OC_UI.realPoda} copiada (${pts.length} puntos): cámbiala y pulsa «Guardar curva».`,
      "ok",
    );
  });
  $("ocAddRow")?.addEventListener("click", () => {
    const last = OC_UI.w.points[OC_UI.w.points.length - 1];
    OC_UI.w.points.push({
      week:
        last && last.week != null
          ? last.week + 1
          : OC_UI.w.mode === "relative"
            ? 0
            : 1,
      pct: 0,
    });
    ocSyncTable();
    redrawOc();
  });
  $("ocDelRow")?.addEventListener("click", () => {
    const sel = OC_UI.table && OC_UI.built ? OC_UI.table.getSelectedRows() : [];
    if (sel.length) {
      const pos = new Set(sel.map((r) => r.getPosition(true)));
      OC_UI.w.points = OC_UI.w.points.filter((_, i) => !pos.has(i + 1));
    } else OC_UI.w.points.pop();
    ocSyncTable();
    redrawOc();
  });
  $("ocNormalize")?.addEventListener("click", () => {
    const sum = OC_UI.w.points.reduce((a, p) => a + (+p.pct || 0), 0);
    if (!(sum > 0)) {
      showToast("No hay porcentajes que normalizar.", "warn");
      return;
    }
    OC_UI.w.points = OC_UI.w.points.map((p) => ({
      week: p.week,
      pct: p.pct == null ? p.pct : Math.round((1e4 * 100 * p.pct) / sum) / 1e4,
    }));
    ocSyncTable();
    redrawOc();
  });
  $("ocSave")?.addEventListener("click", ocSave);
  $("ocDelete")?.addEventListener("click", ocDelete);
}
