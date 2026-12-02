// DASHBOARD DE PRESUPUESTO DE ARÁNDANO - EVERGREEN V6
// Sin datos de fábrica: el dashboard arranca vacío y solo muestra lo que el usuario
// sube (Excel de Automatización del Forecast, o CSV). El calendario de 52 semanas es
// estructura (a qué mes calendario cae cada semana relativa de campaña), no un dato de
// negocio, así que sí se genera aquí — pero ninguna fila, kg, ha ni curva viene hardcodeada.
// 1. CALENDARIO BASE Y ESTADO DE DATOS (vacío hasta que se suba un archivo)
const MONTH_NAMES_ES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];
// Dos conceptos distintos que antes compartían la misma constante (y por eso quedaron mal
// alineados uno con el otro):
// 1) Las semanas de "Poda"/"Tiempos"/"Curva_Proyectada" del Excel son semanas ISO REALES del
//    año calendario (semana 1 = enero) — verificado con fechas reales: semana 15 = 6-12 abril,
//    semana 38 = 14-20 septiembre (que además coincide con el pico real de cosecha, confirmado
//    con el usuario). `buildCampaignCalendar()` usa esto directo (sin desfase) para poner el
//    mes correcto a cada semana en los gráficos — antes usaba CAMPAIGN_START_MONTH acá también,
//    lo cual corría cada mes ~3 meses hacia adelante (ej. una cosecha real de septiembre se
//    mostraba como "Diciembre").
// 2) CAMPAIGN_START_MONTH: en qué mes del año cambia la ETIQUETA de campaña ("25/26" -> "26/27"
//    en currentCampaignLabel) — esto sí sigue siendo abril, es un concepto de negocio aparte
//    (cuándo se considera que empezó la campaña siguiente), no una conversión semana->mes.
const CAMPAIGN_START_MONTH = 3; // 0 = Enero, 3 = Abril — solo para el rótulo de campaña (ver arriba)

// Semanas que el Excel asigna a cada mes (hoja "Distribución Semanal", fila de meses): ENE 1-5,
// FEB 6-9, MAR 10-13, ABR 14-18, MAY 19-22, JUN 23-26, JUL 27-31, AGO 32-35, SET 36-40, OCT 41-44,
// NOV 45-48, DIC 49-52. (La fórmula de antes, (semana-1)/(52/12), daba lo mismo salvo la semana 40,
// que ponía en octubre y el Excel pone en septiembre.)
const WEEKS_PER_MONTH_EXCEL = [5, 4, 4, 5, 4, 4, 5, 4, 5, 4, 4, 4];

function buildCampaignCalendar() {
  const weeks = [];
  const months = [];
  let monthIdx = 0,
    usedInMonth = 0;
  for (let w = 1; w <= 52; w++) {
    weeks.push(w);
    if (usedInMonth === WEEKS_PER_MONTH_EXCEL[monthIdx]) {
      monthIdx++;
      usedInMonth = 0;
    }
    usedInMonth++;
    months.push(MONTH_NAMES_ES[monthIdx]);
  }
  return { weeks, months };
}

function emptyDataset() {
  const { weeks, months } = buildCampaignCalendar();
  return {
    weeks,
    months,
    rows: [],
    histProductivity: [],
    productivityBase: [],
    wish: null,
  };
}

let DATA = emptyDataset();
let CURVE_TABLE = {};
let PODA_META = {};
let weeks = DATA.weeks;
let months = DATA.months;
let rows = DATA.rows;
let lastDataSavedAt = null;

// 2. ESTADO GLOBAL DE LA APLICACIÓN
const state = {
  curves: [],
  history: [],
  // Productividad agregada (kg/t_ha/kg_plant por Empresa+Campaña+Módulo+Variedad+Sector) del
  // MISMO histórico de cosecha que llena `history` (lo arma el servidor desde la base: historicoBD.js).
  // Vacío hasta que se suba un archivo con datos de hectáreas/plantas (la plantilla CSV simple
  // no los trae por defecto); "Resumen de productividad" usa esto en vez del presupuesto cuando
  // hay datos aquí, porque el presupuesto normalmente solo trae 1-2 campañas (proyección), no
  // el historial real de varios años.
  historyProductivity: [],
  scenarios: [],
  compare: new Set(),
  // Escenario marcado para resaltar en "Curva semanal" ('__current__' = Escenario actual, o el
  // id de un escenario guardado); null = ninguno resaltado, todos se ven igual de prominentes.
  highlightScenario: null,
  activeCampaigns: new Set(),
  // Ajustes por fila real (Empresa+Campaña+Módulo+Variedad+Condición), desde el Editor de Ajustes y el
  // Gantt de poda. Key: rowKey(r) -> { targetPrune?, targetYield? }
  overrides: {},
  // Si no es null, "Guardar escenario" actualiza ESTE escenario guardado (en vez de crear uno
  // nuevo) — se activa con el botón "Editar" de la lista de escenarios. Ver escenario.js.
  editingScenarioId: null,
  // Escenario guardado elegido como BASE (punto de partida y referencia de todas las comparaciones); null = el presupuesto del
  // Excel. Ver «ESCENARIO BASE» en escenario.js.
  baseScenarioId: null,
};

// 3. UTILIDADES Y HELPERS DE FORMATO
const $ = (id) => document.getElementById(id);

const fmt = (n) =>
  new Intl.NumberFormat("es-PE", {
    maximumFractionDigits: 0,
  }).format(Number(n) || 0);

const f1 = (n) =>
  new Intl.NumberFormat("es-PE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Number(n) || 0);

// Para hectáreas: con 1 decimal (f1), un bloque real de 0.03 ha se ve "0.0" — igual que un
// bloque que de verdad tiene 0 ha. Con 1 decimal alcanza casi siempre, así que solo se usan más
// decimales (hasta 3) cuando hacen falta para no mostrar un cero falso; un valor genuinamente
// mayor no gana decimales de más que no necesita (Intl los recorta solos).
const fHa = (n) => {
  const v = Number(n) || 0;
  if (v !== 0 && Math.round(v * 10) / 10 === 0) {
    return new Intl.NumberFormat("es-PE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 3,
    }).format(v);
  }
  return f1(v);
};

const norm = (s) => String(s ?? "").trim();
// Breeder (programa de fitomejoramiento) tal como se muestra: el Excel trae «SEKOYA» en Licenciatario STD y «NORTH BAY» en el detallado;
// en pantalla, filtros, gráficos y exportaciones se usa «NORTH BAY». Se aplica también a la hoja Wish List (wishlist.js) para que sigan casando.
const BREEDER_ALIAS = { sekoya: "NORTH BAY" };
const breederLabel = (s) => {
  const v = norm(s);
  return BREEDER_ALIAS[v.toLowerCase()] || v;
};

const clean = (s) =>
  norm(s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");

const uniq = (a) =>
  [
    ...new Set(
      a.filter((v) => v !== null && v !== undefined && String(v) !== ""),
    ),
  ].sort((x, y) => String(x).localeCompare(String(y), "es", { numeric: true }));

function pick(obj, names) {
  const map = {};
  Object.keys(obj || {}).forEach((k) => {
    map[clean(k)] = obj[k];
  });
  for (const n of names) {
    const k = clean(n);
    if (k in map) return map[k];
  }
  return null;
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  const x = Number(String(v).replace(/%/g, "").replace(",", "."));
  return isFinite(x) ? x : null;
}

function formatDateTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Refleja el estado real de la sesión en el sidebar (antes eran textos fijos en el HTML
// que nunca cambiaban aunque compararas otro escenario, cambiaras de campaña o cargaras
// un presupuesto nuevo).
function refreshSidebarStatus() {
  if ($("sbScenario")) {
    const n =
      typeof compareScenarios === "function" &&
      typeof filteredRows === "function"
        ? compareScenarios(filteredRows()).length
        : state.compare.size; // solo los que aplican a la campaña a la vista
    const bs = state.baseScenarioId
      ? state.scenarios.find((s) => s.id === state.baseScenarioId)
      : null;
    const b = bs ? `Presupuesto: ${bs.name}` : "Presupuesto";
    $("sbScenario").textContent = n
      ? `${b} + ${n} escenario${n > 1 ? "s" : ""}`
      : b;
  }
  if ($("sbCampaign")) {
    const camps = [...getFilterValue("campaign")];
    $("sbCampaign").textContent = camps.length ? camps.join(", ") : "Todas";
  }
  if ($("sbUpdated")) {
    $("sbUpdated").textContent = lastDataSavedAt
      ? formatDateTime(lastDataSavedAt)
      : "Sin datos";
  }
}

function downloadCSV(name, text) {
  downloadBlob(name, new Blob([text], { type: "text/csv;charset=utf-8" }));
}

// Usado para exportar un escenario guardado como archivo portable (ver downloadScenario,
// escenario.js) — a diferencia de downloadCSV, conserva la estructura completa (overrides,
// no solo un resumen tabular) para poder reimportarlo tal cual en cualquier computadora.
function downloadJSON(name, obj) {
  downloadBlob(
    name,
    new Blob([JSON.stringify(obj, null, 2)], {
      type: "application/json;charset=utf-8",
    }),
  );
}

// 3B. MOTOR DE GRÁFICOS (Apache ECharts)
// Un factory acotado a los tipos de gráfico que realmente usa este dashboard (line, bar
// horizontal, pie/donut) — no un motor "genérico para cualquier gráfico imaginable".
// Cada contenedor mantiene una única instancia de ECharts reusada vía setOption(), en vez
// de destruir/crear el chart en cada render.
const EVERGREEN_PALETTE = [
  "#0f6a57",
  "#2f6fed",
  "#ff922e",
  "#8051b9",
  "#e83737",
  "#0b9e71",
  "#c8341c",
  "#148266",
];

// Paleta compartida entre "Aporte por campaña" (donut) y "Curvas históricas de cosecha"
// (línea): antes cada gráfico asignaba colores por su cuenta y la misma campaña podía salir
// de un color en uno y de otro color en el otro. Con esto, campaña -> color es uno solo.
const CAMPAIGN_PALETTE = [
  "#2f6fed",
  "#ff922e",
  "#0f6a57",
  "#8051b9",
  "#e83737",
  "#0b9e71",
  "#c8341c",
  "#148266",
];
function campaignColorMap(campaigns) {
  const sorted = uniq(campaigns).sort(
    (a, b) => campaignOrder(a) - campaignOrder(b),
  );
  const map = {};
  sorted.forEach((c, i) => {
    map[c] = CAMPAIGN_PALETTE[i % CAMPAIGN_PALETTE.length];
  });
  return map;
}

function hexToRgba(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r},${g},${b},${alpha})`;
}

const CHART_INSTANCES = {};
const LINE_DASH = { dot: "dotted", dash: "dashed", solid: "solid" };

function getChartInstance(containerId) {
  const el = document.getElementById(containerId);
  if (!el) return null;
  const existing = CHART_INSTANCES[containerId];
  if (
    existing &&
    (existing.isDisposed?.() ||
      (existing.getDom && existing.getDom() !== el))
  ) {
    try {
      existing.dispose();
    } catch {
      /* instancia previa ya liberada */
    }
    delete CHART_INSTANCES[containerId];
  }
  if (!CHART_INSTANCES[containerId]) {
    CHART_INSTANCES[containerId] =
      echarts.getInstanceByDom?.(el) || echarts.init(el);
  }
  return CHART_INSTANCES[containerId];
}

function resizeAllCharts() {
  Object.entries(CHART_INSTANCES).forEach(([id, c]) => {
    try {
      if (!c || c.isDisposed?.()) {
        delete CHART_INSTANCES[id];
        return;
      }
      const dom = c.getDom?.();
      if (!dom || !dom.isConnected || dom.offsetWidth === 0) return;
      c.resize();
    } catch {
      /* contenedor aún oculto, se ignora */
    }
  });
}
let _resizeChartsTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(_resizeChartsTimer);
  _resizeChartsTimer = setTimeout(resizeAllCharts, 120);
});

// Factor de tamaño de letra ("Letra grande"): lo mismo que --fs de la hoja de estilos, para que los
// textos de los gráficos (ECharts los dibuja en canvas, no los alcanza el CSS) crezcan igual que el resto.
function fontScale() {
  return (
    parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--fs"),
    ) || 1
  );
}

function legendOptionFor(pos, smallFont, readable, zoom = false) {
  const z = fontScale();
  const base = readable
    ? {
        textStyle: { fontSize: Math.round(13 * z), color: "#26344a" },
        itemWidth: 22,
        itemHeight: 10,
        itemGap: 16,
      }
    : {
        textStyle: { fontSize: Math.round((smallFont ? 9 : 10) * z) },
        itemWidth: 12,
        itemHeight: 8,
      };
  if (pos === "bottom")
    return { ...base, bottom: zoom ? 28 : 0, left: "center" }; // con zoom, encima de la barra de desplazamiento
  if (pos === "right")
    return { ...base, orient: "vertical", right: 4, top: "middle" };
  return { ...base, top: 0, left: "center" };
}

// Configuración de renderDynamicChart con sus valores por defecto y lo que se deriva de ella (escala de letra, tamaño de letra del eje, formateadores de valores).
function normalizeChartConfig(config) {
  const {
    type = "line",
    categories = [],
    series = [],
    horizontal = false,
    donut = null,
    yAxisLabel = "",
    unit = "",
    decimals = 0,
    legend = true,
    legendPos = "top",
    emptyText = null,
    smallFont = false,
    xRotate = 0,
    deltaBase = null,
    tipExtra = null, // (parámetros del punto de ECharts) -> HTML extra al final de su línea del globo
    zoom = false,
    rightAxisLabel = "",
    rightUnit = "",
    breakAt = null,
    breakLabel = "año siguiente",
    // Texto más grande y oscuro para gráficos pensados para leerse sin esfuerzo (ver "Histórico").
    readable = false,
    xLabelFormatter = null,
    xLabelInterval = null,
    rightPad = 0,
  } = config;
  const zf = fontScale();
  const fsAxis = Math.round((readable ? 13 : smallFont ? 8 : 10) * zf);
  const fmtVal = (v) =>
    decimals > 0
      ? new Intl.NumberFormat("es-PE", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        }).format(v)
      : fmt(v);
  const withUnit = (v) =>
    v == null ? "—" : `${fmtVal(v)}${unit ? " " + unit : ""}`;
  return {
    type,
    categories,
    series: (series || []).filter(Boolean), // una serie nula (p. ej. `cond && {...}`) no se dibuja, en vez de romper el gráfico
    horizontal,
    donut,
    yAxisLabel,
    unit,
    decimals,
    legend,
    legendPos,
    emptyText,
    smallFont,
    xRotate,
    deltaBase,
    tipExtra,
    zoom,
    rightAxisLabel,
    rightUnit,
    breakAt,
    breakLabel,
    readable,
    xLabelFormatter,
    xLabelInterval,
    rightPad,
    colors: config.colors,
    xBold: config.xBold,
    isBar: type === "bar",
    zf,
    fsAxis,
    fmtVal,
    withUnit,
  };
}

function chartHasNoData(series) {
  return (
    !series.length ||
    series.every(
      (s) => !s.data || !s.data.length || s.data.every((v) => v == null),
    )
  );
}

// Gráfico sin datos: solo el mensaje centrado.
function emptyChartOption(emptyText) {
  return {
    backgroundColor: "transparent",
    xAxis: { show: false },
    yAxis: { show: false },
    series: [],
    graphic: {
      type: "text",
      left: "center",
      top: "middle",
      style: { text: emptyText, fill: "#7b8492", fontSize: 11 },
    },
  };
}

// setOption(option, true) reemplaza todo el gráfico en cada render (cada edición de un
// override dispara uno); sin esto, el usuario perdería su zoom cada vez que ajusta algo.
// Si el rango de semanas cambió (otro filtro → otro inicio/fin de cosecha), el zoom guardado ya
// no corresponde a las mismas semanas: se reinicia.
function chartZoomRange(chart, zoom, categories) {
  const catKey = categories.join("|");
  let zoomRange = { start: 0, end: 100 };
  if (zoom && chart.__catKey === catKey) {
    try {
      const prevZoom = chart.getOption()?.dataZoom;
      if (prevZoom?.[0])
        zoomRange = { start: prevZoom[0].start, end: prevZoom[0].end };
    } catch {
      /* primer render, no hay option previo */
    }
  }
  chart.__catKey = catKey;
  return zoomRange;
}

function pieChartOption({
  series,
  donut,
  legend,
  legendPos,
  smallFont,
  readable,
  colors,
  withUnit,
}) {
  return {
    backgroundColor: "transparent",
    color: colors || EVERGREEN_PALETTE,
    tooltip: {
      trigger: "item",
      formatter: (p) => `${escapeHtml(p.name)}<br>${withUnit(p.value)}`,
    },
    legend: legend
      ? legendOptionFor(legendPos, smallFont, readable)
      : { show: false },
    graphic: donut?.centerText
      ? {
          type: "text",
          left: legendPos === "right" ? "38%" : "center",
          top: "middle",
          style: {
            text: donut.centerText,
            fontSize: 13,
            fill: "#26344a",
            fontWeight: 600,
            align: "center",
          },
        }
      : undefined,
    series: [
      {
        type: "pie",
        center: legendPos === "right" ? ["38%", "52%"] : ["50%", "52%"],
        radius: donut
          ? [`${(donut.hole ?? 0.6) * 100}%`, "85%"]
          : ["0%", "75%"],
        avoidLabelOverlap: true,
        label: { show: false },
        data: series[0]?.data || [],
      },
    ],
  };
}

// Eje de semanas (etiquetas de weekAxis): el número de la semana, horizontal y oscuro, y el año centrado debajo de su tramo, como en el
// flujo semanal de Power BI. Si no caben todas las semanas se muestra una de cada N (el globo sigue diciendo «S22 May»).
function chartWeekAxisLabel(chart, c, hasRight) {
  const { horizontal, categories, rightPad, fsAxis, zf, xBold } = c;
  const weekInfo = !horizontal ? WEEK_AXIS_BY_LABELS.get(categories) : null;
  if (!weekInfo || !categories.length) return null;
  // Ancho que necesita cada número: dos dígitos (~1,15 em en negrita) más un hueco de algo más de medio dígito; con menos, «20 21 22» se lee «202122».
  const slot = (fsAxis + 1) * 1.75;
  // el paso se calcula al dibujar (también al cambiar el tamaño o al mostrarse un gráfico que estaba oculto)
  const stepNow = () =>
    Math.max(
      1,
      Math.ceil(
        slot /
          (Math.max(
            120,
            chart.getWidth() - (55 + 16 + rightPad + (hasRight ? 52 : 0)),
          ) /
            categories.length),
      ),
    );
  const mids = new Map(
    weekInfo.groups
      .filter((g) => g.text)
      .map((g) => [Math.floor((g.s + g.e) / 2), g.text]),
  );
  const wk = (v) => {
    const m = /^S(\d+)/.exec(String(v));
    return m ? m[1] : String(v);
  };
  return {
    rotate: 0,
    align: "center",
    margin: 8,
    fontSize: fsAxis + 1,
    color: "#000",
    ...(xBold ? { fontWeight: "bold" } : {}),
    interval: (i) => i % stepNow() === 0 || mids.has(i),
    // El año va siempre en el centro de su tramo; si esa semana no toca por el paso, lleva el año sin número (el número chocaría con sus vecinos).
    formatter: (v, i) => {
      const w = `{w|${i % stepNow() === 0 ? wk(v) : " "}}`;
      return mids.has(i) ? `${w}\n{y|${mids.get(i)}}` : w;
    },
    rich: {
      w: {
        fontSize: fsAxis + 1,
        color: "#000",
        ...(xBold ? { fontWeight: "bold" } : {}),
        lineHeight: Math.round(14 * zf),
      },
      y: {
        fontSize: fsAxis + 3,
        color: "#000",
        fontWeight: 700,
        lineHeight: Math.round(18 * zf),
        padding: [4, 0, 0, 0],
      },
    },
  };
}

// Con valores por debajo de cero (las gráficas de «Diferencia») el cero es la referencia de todo: su línea va negra y gruesa (markLine de la primera serie) y su etiqueta, «0», en negrita y negro.
function chartLeftValueAxis(c, hasNeg) {
  const { isBar, series, yAxisLabel, zf, fsAxis, fmtVal } = c;
  const leftValueAxis = {
    type: "value",
    name: yAxisLabel,
    nameGap: 12,
    nameTextStyle: {
      fontSize: Math.round(10 * zf),
      color: "#51645c",
      padding: [0, 0, 0, 4],
    },
    axisLabel: hasNeg
      ? {
          formatter: (v) => (v === 0 ? "{z|0}" : fmtVal(v)),
          fontSize: fsAxis,
          rich: {
            z: { color: "#000", fontWeight: "bold", fontSize: fsAxis + 3 },
          },
        }
      : { formatter: fmtVal, fontSize: fsAxis },
    splitLine: { lineStyle: { color: "#edf1ee" } },
  };
  // Con el rótulo del pico (markPeak) se deja un 18 % de aire arriba para que no choque con el nombre del eje ni la leyenda.
  if (!isBar && series.some((s) => s.markPeak)) {
    leftValueAxis.max = (v) => v.max * 1.18;
    leftValueAxis.axisLabel.showMaxLabel = false;
  }
  return leftValueAxis;
}

function chartGrid(
  { horizontal, legend, legendPos, series, zoom, rightPad, yAxisLabel },
  hasRight,
) {
  const needsTopHeadroom =
    !horizontal && (Boolean(yAxisLabel) || series.some((s) => s.markPeak));
  return {
    left: horizontal ? 84 : 55,
    right: (hasRight ? 52 : 16) + rightPad,
    top:
      legend && legendPos === "top"
        ? needsTopHeadroom
          ? 44
          : 34
        : needsTopHeadroom
          ? 34
          : 16,
    bottom:
      (horizontal ? 30 : 44) +
      (legend && legendPos === "bottom"
        ? 26 * (series.length > 4 ? 2 : 1)
        : 0) +
      (zoom ? 34 : 0),
    containLabel: true,
  };
}

// Zoom opcional para series largas (ej. 52 semanas) — deja ver el detalle de un
// tramo sin perder el resto del eje. No afecta a los charts que no lo piden.
function chartDataZoom(zoom, zoomRange) {
  return zoom
    ? [
        { type: "inside", start: zoomRange.start, end: zoomRange.end },
        {
          type: "slider",
          height: 18,
          bottom: 6,
          start: zoomRange.start,
          end: zoomRange.end,
          borderColor: "transparent",
          backgroundColor: "#f2f6f4",
          fillerColor: "rgba(15,106,87,.15)",
          handleStyle: { color: "#0f6a57" },
          textStyle: { fontSize: 9, color: "#6d7f78" },
        },
      ]
    : undefined;
}

function chartTooltip({
  isBar,
  readable,
  zf,
  deltaBase,
  tipExtra,
  unit,
  fmtVal,
  withUnit,
}) {
  return {
    trigger: "axis",
    axisPointer: { type: isBar ? "shadow" : "line" },
    ...(readable || zf > 1
      ? { textStyle: { fontSize: Math.round(14 * zf) } }
      : {}),
    // Con deltaBase se arma un tooltip a medida (Δ kg / Δ % vs esa serie) en vez del
    // valueFormatter simple; sin deltaBase el comportamiento no cambia.
    ...(deltaBase || tipExtra
      ? {
          formatter: (params) => {
            const list = Array.isArray(params) ? params : [params];
            const baseP = list.find((p) => p.seriesName === deltaBase);
            const baseVal = baseP ? baseP.value : null;
            const header = (
              list[0]?.axisValueLabel ||
              list[0]?.name ||
              ""
            ).replace(/\n/g, " ");
            const lines = list.map((p) => {
              let extra = "";
              if (baseVal != null && p.seriesName !== deltaBase) {
                const d = p.value - baseVal;
                const pct = baseVal ? (100 * d) / baseVal : 0;
                const sign = d >= 0 ? "+" : "";
                const color = d >= 0 ? "#0b9e71" : "#c8341c";
                extra = ` <span style="color:${color}">(${sign}${fmtVal(d)} ${unit} · ${sign}${pct.toFixed(1)}%)</span>`;
              }
              if (tipExtra) extra = tipExtra(p);
              return `${p.marker} ${escapeHtml(p.seriesName)}: <b>${withUnit(p.value)}</b>${extra}`;
            });
            return `<div style="font-weight:700;margin-bottom:4px">${escapeHtml(header)}</div>${lines.join("<br>")}`;
          },
        }
      : { valueFormatter: withUnit }),
  };
}

function chartXAxis(
  {
    horizontal,
    categories,
    xRotate,
    fsAxis,
    xBold,
    xLabelInterval,
    xLabelFormatter,
    fmtVal,
  },
  weekAxisLabel,
) {
  return horizontal
    ? {
        type: "value",
        axisLabel: { formatter: fmtVal, fontSize: fsAxis },
        splitLine: { lineStyle: { color: "#edf1ee" } },
      }
    : {
        type: "category",
        data: categories,
        axisLine: { lineStyle: { color: "#dbe6e1" } },
        ...(weekAxisLabel ? { axisTick: { show: false } } : {}),
        axisLabel: weekAxisLabel || {
          rotate: xRotate,
          fontSize: fsAxis,
          color: "#000",
          ...(xBold ? { fontWeight: "bold" } : {}),
          ...(xLabelInterval != null ? { interval: xLabelInterval } : {}),
          ...(xLabelFormatter ? { formatter: xLabelFormatter } : {}),
        },
      };
}

function chartYAxis(
  { horizontal, categories, fsAxis, zf, rightAxisLabel },
  hasRight,
  leftValueAxis,
) {
  return horizontal
    ? { type: "category", data: categories, axisLabel: { fontSize: fsAxis } }
    : hasRight
      ? [
          leftValueAxis,
          {
            type: "value",
            name: rightAxisLabel,
            position: "right",
            nameTextStyle: { fontSize: Math.round(9 * zf) },
            axisLabel: {
              formatter: (v) => Number(v).toFixed(2),
              fontSize: fsAxis,
            },
            splitLine: { show: false },
          },
        ]
      : leftValueAxis;
}

// Línea punteada donde cambia el año (el eje de semanas cruza del 52 al 1) y, con valores negativos, la línea del cero; van en la primera serie.
function chartMarkLine(
  { horizontal, breakAt, breakLabel, readable, zf },
  si,
  hasNeg,
) {
  return si === 0 && !horizontal && (breakAt || hasNeg)
    ? {
        silent: true,
        symbol: "none",
        data: [
          ...(breakAt
            ? [
                {
                  xAxis: breakAt,
                  lineStyle: { type: "dashed", color: "#8aa39a", width: 1 },
                  label: {
                    show: true,
                    formatter: breakLabel,
                    position: "insideEndTop",
                    fontSize: Math.round((readable ? 12 : 9) * zf),
                    color: readable ? "#3b4a45" : "#6d7f78",
                  },
                },
              ]
            : []),
          ...(hasNeg
            ? [
                {
                  yAxis: 0,
                  lineStyle: { type: "solid", color: "#111", width: 1.6 },
                  label: { show: false },
                },
              ]
            : []),
        ],
      }
    : undefined;
}

function chartAreaStyle(s) {
  return {
    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
      {
        offset: 0,
        color: hexToRgba(
          s.color || EVERGREEN_PALETTE[0],
          0.35 * (s.opacity ?? 1),
        ),
      },
      {
        offset: 1,
        color: hexToRgba(
          s.color || EVERGREEN_PALETTE[0],
          0.02 * (s.opacity ?? 1),
        ),
      },
    ]),
  };
}

// Marca el punto más alto de la curva: un círculo con el color de la línea y, encima, un rótulo discreto «Pico 2,106,903 · S38».
// Si el pico cae pegado al borde izquierdo o derecho del tramo visible, alinea la píldora hacia adentro para no pisar el eje Y.
function chartPeakPoint(s, zf, fmtVal, zoomRange) {
  const data = Array.isArray(s.data) ? s.data : [];
  const total = data.length;
  let align = "center";
  let offset = [0, 0];
  if (total > 1) {
    const startIdx = zoomRange
      ? Math.max(0, Math.floor((zoomRange.start / 100) * (total - 1)))
      : 0;
    const endIdx = zoomRange
      ? Math.min(total - 1, Math.ceil((zoomRange.end / 100) * (total - 1)))
      : total - 1;
    let maxIdx = -1;
    let maxVal = -Infinity;
    for (let i = startIdx; i <= endIdx; i++) {
      const v = data[i];
      if (typeof v === "number" && Number.isFinite(v) && v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
    }
    const span = Math.max(1, endIdx - startIdx);
    if (maxIdx >= 0) {
      const rel = (maxIdx - startIdx) / span;
      if (rel <= 0.18) {
        align = "left";
        offset = [6, 0];
      } else if (rel >= 0.82) {
        align = "right";
        offset = [-6, 0];
      }
    }
  }
  if (s.peakAlign) align = s.peakAlign;
  if (Array.isArray(s.peakOffset)) offset = s.peakOffset;
  return {
    symbol: "circle",
    symbolSize: 11,
    itemStyle: {
      color: "#fff",
      borderColor: s.color || EVERGREEN_PALETTE[0],
      borderWidth: 3,
    },
    label: {
      show: true,
      position: "top",
      align,
      offset,
      distance: 8,
      formatter: (p) =>
        `Pico ${fmtVal(p.value)}${/^\d+$/.test(String(p.name)) ? ` · S${p.name}` : ""}`,
      fontSize: Math.round(10 * zf),
      fontWeight: 700,
      color: "#17332b",
      backgroundColor: "rgba(255,255,255,.94)",
      borderColor: s.color || EVERGREEN_PALETTE[0],
      borderWidth: 1,
      borderRadius: 10,
      padding: [3, 8],
    },
    data: [{ type: "max", name: "Pico semanal" }],
  };
}

function chartSeriesItem(c, s, si, hasRight, hasNeg, zoomRange) {
  const { isBar, zf, fmtVal, rightUnit } = c;
  return {
    name: s.name || "",
    type: isBar ? "bar" : "line",
    data: s.data,
    stack: s.stack, // barras apiladas (ej. «Escenarios»: aporte por variedad); sin esto, como siempre
    markLine: chartMarkLine(c, si, hasNeg),
    ...(hasRight
      ? {
          yAxisIndex: s.axis === "right" ? 1 : 0,
          tooltip:
            s.axis === "right"
              ? {
                  valueFormatter: (v) =>
                    v == null ? "—" : `${Number(v).toFixed(2)} ${rightUnit}`,
                }
              : undefined,
        }
      : {}),
    smooth: !isBar && !!s.smooth,
    showSymbol: !isBar && s.markers !== false,
    symbolSize: s.symbolSize || 5,
    barMaxWidth: s.barMaxWidth || 22,
    label: s.label,
    lineStyle: isBar
      ? undefined
      : {
          width: s.noLine ? 0 : s.width || 2,
          type: LINE_DASH[s.dash] || "solid",
          opacity: s.opacity ?? 1,
        },
    areaStyle: !isBar && s.area ? chartAreaStyle(s) : undefined,
    itemStyle: s.color
      ? { color: s.color, opacity: s.opacity ?? 1 }
      : s.opacity != null
        ? { opacity: s.opacity }
        : undefined,
    color: s.color,
    z: s.z ?? 2,
    markPoint:
      !isBar && s.markPeak
        ? chartPeakPoint(s, zf, fmtVal, zoomRange)
        : undefined,
  };
}

function cartesianChartOption(chart, c, zoomRange) {
  const {
    isBar,
    horizontal,
    series,
    legend,
    legendPos,
    smallFont,
    readable,
    zoom,
  } = c;
  // Eje derecho opcional (solo líneas): una serie con `axis: 'right'` se dibuja contra un segundo
  // eje (ej. el precio USD/kg de "Wish List" sobre los kg). Sin ninguna serie así, el
  // gráfico queda exactamente como siempre.
  const hasRight =
    !isBar && !horizontal && series.some((s) => s.axis === "right");
  const weekAxisLabel = chartWeekAxisLabel(chart, c, hasRight);
  const hasNeg =
    !horizontal &&
    series.some((s) =>
      (s.data || []).some((v) => typeof v === "number" && v < 0),
    );
  const leftValueAxis = chartLeftValueAxis(c, hasNeg);
  return {
    backgroundColor: "transparent",
    color: c.colors || EVERGREEN_PALETTE,
    grid: chartGrid(c, hasRight),
    dataZoom: chartDataZoom(zoom, zoomRange),
    tooltip: chartTooltip(c),
    legend: legend
      ? legendOptionFor(legendPos, smallFont, readable, zoom)
      : { show: false },
    xAxis: chartXAxis(c, weekAxisLabel),
    yAxis: chartYAxis(c, hasRight, leftValueAxis),
    series: series.map((s, si) =>
      chartSeriesItem(c, s, si, hasRight, hasNeg, zoomRange),
    ),
  };
}

function renderDynamicChart(containerId, config = {}) {
  const chart = getChartInstance(containerId);
  if (!chart) return null;

  const c = normalizeChartConfig(config);
  const noData = chartHasNoData(c.series);
  if (c.emptyText && noData) {
    chart.setOption(emptyChartOption(c.emptyText), true);
    return chart;
  }

  const zoomRange = chartZoomRange(chart, c.zoom, c.categories);
  const option =
    c.type === "pie"
      ? pieChartOption(c)
      : cartesianChartOption(chart, c, zoomRange);

  // Solo la primera aparición del gráfico se anima; las actualizaciones (p.ej. cada tick
  // de un ajuste) son instantáneas — si no, cada cambio re-anima el gráfico entero y
  // se ve como un parpadeo constante.
  option.animationDurationUpdate = 0;
  chart.setOption(option, true);
  return chart;
}

// Datos reales (ejecución, histórico): antes de la primera y después de la última semana con dato
// no se dibuja la línea (null). Si no, una campaña en curso "caía a cero" en las semanas que aún no
// llegan y parecía que no se cosechó nada. Los ceros del medio sí se dibujan (son reales).
function trimZeroEnds(arr) {
  let a = -1,
    b = -1;
  arr.forEach((v, i) => {
    if (+v) {
      if (a < 0) a = i;
      b = i;
    }
  });
  if (a < 0) return arr.slice();
  return arr.map((v, i) => (i < a || i > b ? null : v));
}

// Todo lo que un gráfico/tabla semanal necesita del rango de semanas (ver weekWindow en
// calendario.js): las etiquetas del eje en orden, dónde cambia el año, el texto "Inicio → Fin" y
// cómo reordenar un arreglo de 52 semanas. Con una sola campaña a la vista se muestra el año real
// (la cosecha de "26/27" empieza en 2026 y sigue en 2027); con varias, solo "año siguiente".
// Etiquetas de semana (el arreglo `labels` de weekAxis) -> { groups: [{ s, e, text }] }: los tramos de año del eje. renderDynamicChart lo
// consulta por identidad del arreglo y, si lo encuentra, dibuja el eje como «número de semana, horizontal, con el año centrado debajo»
// (sin tocar cada gráfico que usa `axis.labels`).
const WEEK_AXIS_BY_LABELS = new WeakMap();

function weekAxis(win, campaigns) {
  const labels = win.idx.map(
    (i) => `S${weeks[i]}
${months[i]}`,
  );
  const k = win.idx.findIndex((i, pos) => pos > 0 && i === 0);
  const breakAt = k > 0 ? labels[k] : null;
  const camp =
    campaigns && campaigns.length === 1 ? parseInt(campaigns[0], 10) : NaN;
  const yearAt = (pos) =>
    isFinite(camp) ? ` ${2000 + camp + (k > 0 && pos >= k ? 1 : 0)}` : "";
  const f = win.idx[0],
    l = win.idx[win.len - 1];
  let text = "";
  if (!win.empty) {
    text = `Inicio S${weeks[f]} (${months[f]}${yearAt(0)}) → Fin S${weeks[l]} (${months[l]}${yearAt(win.len - 1)}${k > 0 && !isFinite(camp) ? " · año siguiente" : ""}) · ${win.len} semanas`;
    if (!win.gap) text += " · hay datos todo el año";
  }
  const n = labels.length,
    groups = [];
  if (n) {
    const y0 = isFinite(camp) ? String(2000 + camp) : "",
      y1 = isFinite(camp) ? String(2000 + camp + 1) : "Año siguiente";
    if (k > 0)
      groups.push({ s: 0, e: k - 1, text: y0 }, { s: k, e: n - 1, text: y1 });
    else groups.push({ s: 0, e: n - 1, text: y0 });
  }
  WEEK_AXIS_BY_LABELS.set(labels, { groups });
  return {
    win,
    labels,
    breakAt,
    text,
    rot: (arr, keepNull) => rotateWeeks(arr, win, keepNull),
  };
}

// 4. MOTOR DE CÁLCULO DE CURVAS REALES Y PODAS (helpers compartidos)
// La aritmética de semana de campaña (calcularInicioCosecha, calcularSemanaRelativa,
// campaignWeekToIndex, circularDiff, closestRegisteredWeek) vive en calendario.js — compartida
// con escenario.js, ya cargado antes que este archivo (ver index.html). El resto del motor de
// curva/poda del Simulador (curveForRow, curvaReal, matchingCurve, globalControls...) vive en
// escenario.js. Los de aquí abajo quedan en app.js porque también los usa la lectura de Excel
// (buildFromProgramacion/buildCurveTableFromForecastRows) y "Curvas de Producción"
// (buildCurveCatalog, renderCurveExplorer, parseCurveRows).
function fundoVariedadKey(fundo, variedad) {
  return (
    String(fundo || "")
      .trim()
      .toUpperCase() +
    "|" +
    variedad
  );
}

// Asignación de ingeniero por módulo (ACP) — dato de organización, no viene en el Excel. Los
// sub-módulos (9.1, 9.2, 11.1, 11.2, 13.1, 13.2, 14.1, 14.2, 15.1, 15.4, 15.7...) heredan el
// ingeniero del número entero (9.1/9.2 -> el de 9, etc.), confirmado con el usuario. Los
// módulos sin asignación conocida (15-20, I+D, y cualquier otra nomenclatura como Q1-Q5 de
// Qali) quedan "Sin ingeniero asignado" — nunca se inventa a quién pertenecen.
const MODULE_ENGINEER = {
  1: "Ing. Junior Ramos",
  2: "Ing. Junior Ramos",
  3: "Ing. Junior Ramos",
  4: "Ing. Javier Callirgos",
  5: "Ing. Javier Callirgos",
  6: "Ing. Javier Callirgos",
  7: "Ing. Javier Callirgos",
  12: "Ing. Javier Callirgos",
  8: "Ing. Giselle Tixe",
  9: "Ing. Giselle Tixe",
  11: "Ing. Giselle Tixe",
  10: "Ing. Tomas Liza",
  13: "Ing. Tomas Liza",
  14: "Ing. Tomas Liza",
};
const UNASSIGNED_ENGINEER = "Sin ingeniero asignado";

function engineerForModule(module) {
  const m = /^(\d+)/.exec(String(module ?? "").trim());
  if (!m) return UNASSIGNED_ENGINEER;
  return MODULE_ENGINEER[Number(m[1])] || UNASSIGNED_ENGINEER;
}

function normalizeCurve(points) {
  const s = points.reduce((a, p) => a + (Number(p.value) || 0), 0);
  if (!s) return points;
  return points.map((p) => ({
    ...p,
    value: (Number(p.value) || 0) / s,
  }));
}

// El Simulador de Escenarios (filtros, motor de curva/poda, gráfico principal, panel de escenarios
// guardados y el Editor de Ajustes por campaña) vive en
// escenario.js — ver initEscenarioModule()/refreshEscenarioModule() más abajo.

// 6. MÓDULO DE CURVAS DE PRODUCCIÓN
function fillPlainSelect(id, vals) {
  const el = $(id);
  if (!el) return;
  const old = el.value;
  el.innerHTML = vals
    .map((v) => `<option>${String(v).replace(/</g, "&lt;")}</option>`)
    .join("");
  if (vals.map(String).includes(old)) el.value = old;
}

// Recorre CURVE_TABLE (extraída de "Curva_Proyectada" al cargar el presupuesto) y arma
// Fundo -> Variedad -> [semanas de poda con curva real registrada].
function buildCurveCatalog() {
  const catalog = {};
  Object.keys(CURVE_TABLE).forEach((key) => {
    const sep = key.indexOf("|");
    if (sep < 0) return;
    const fundo = key.slice(0, sep);
    const variedad = key.slice(sep + 1);
    const podas = Object.keys(CURVE_TABLE[key])
      .map(Number)
      .sort((a, b) => a - b);
    if (!podas.length) return;
    if (!catalog[fundo]) catalog[fundo] = {};
    catalog[fundo][variedad] = podas;
  });
  return catalog;
}

function renderCurveExplorer() {
  const catalog = buildCurveCatalog();
  const fundos = Object.keys(catalog).sort();

  if (!fundos.length) {
    renderDynamicChart("curveExplorer", {
      type: "line",
      series: [],
      emptyText:
        'Carga un presupuesto con curva de cosecha ("Curva_Proyectada") para explorarla aquí.',
    });
    if ($("curveExpStats")) $("curveExpStats").innerHTML = "";
    if ($("curveExpPool")) $("curveExpPool").innerHTML = "";
    mcRenderFactor(null, null);
    return;
  }

  fillPlainSelect("curveExpFundo", fundos);
  if (!fundos.includes($("curveExpFundo").value))
    $("curveExpFundo").value = fundos[0];
  const fundo = $("curveExpFundo").value;

  const varieties = Object.keys(catalog[fundo] || {}).sort();
  fillPlainSelect("curveExpVariety", varieties);
  if (!varieties.includes($("curveExpVariety").value))
    $("curveExpVariety").value = varieties[0];
  const variety = $("curveExpVariety").value;

  const podas = catalog[fundo]?.[variety] || [];
  const podaSel = $("curveExpPoda");
  const oldPoda = podaSel.value;
  podaSel.innerHTML = podas
    .map((p) => `<option value="${p}">Semana ${p}</option>`)
    .join("");
  podaSel.value = podas.map(String).includes(oldPoda)
    ? oldPoda
    : String(podas[0]);
  const poda = podaSel.value;

  const key = fundoVariedadKey(fundo, variety);
  const curveRow = (CURVE_TABLE[key] && CURVE_TABLE[key][poda]) || {};
  const items = Object.keys(curveRow)
    .map(Number)
    .sort((a, b) => a - b);
  const values = items.map((i) => curveRow[i] * 100);
  const peakIdx = values.indexOf(Math.max(...values));
  const isAcp = fundo.toUpperCase() === "ACP";

  renderDynamicChart("curveExplorer", {
    type: "line",
    categories: items.map(String),
    series: [
      {
        name: `${variety} · Semana de poda ${poda}`,
        data: values,
        color: isAcp ? EVERGREEN_PALETTE[0] : EVERGREEN_PALETTE[3],
        markers: true,
        smooth: true,
        area: true,
      },
    ],
    yAxisLabel: "% de cosecha",
    unit: "%",
    decimals: 2,
    legend: false,
  });

  const meta = PODA_META[[fundo.toUpperCase(), variety, poda].join("|")] || {};
  if ($("curveExpStats")) {
    $("curveExpStats").innerHTML = `
      <div class="curve-chip"><small>Semanas de cosecha</small><strong>${items.length}</strong></div>
      <div class="curve-chip"><small>Pico de cosecha</small><strong>${items.length ? `Sem. ${items[peakIdx]} · ${values[peakIdx].toFixed(1)}%` : "—"}</strong></div>
      <div class="curve-chip"><small>Tiempo de formación</small><strong>${meta.tiempo_formacion != null ? meta.tiempo_formacion + " sem" : "—"}</strong></div>
      <div class="curve-chip"><small>Podas registradas para esta variedad</small><strong>${podas.length}/52</strong></div>
    `;
  }

  if ($("curveExpPool")) {
    $("curveExpPool").innerHTML = varieties
      .map(
        (v) => `
      <button type="button" class="curve-pool-pill${v === variety ? " active" : ""}" data-variety="${escapeHtml(v)}">${escapeHtml(v)}<span>${catalog[fundo][v].length}</span></button>
    `,
      )
      .join("");
    $("curveExpPool")
      .querySelectorAll(".curve-pool-pill")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          $("curveExpVariety").value = btn.dataset.variety;
          $("curveExpPoda").value = "";
          renderCurveExplorer();
        });
      });
  }
  mcRenderFactor(variety, +poda);
}

function renderCurveLibrary() {
  $("curveLibrary").innerHTML = state.curves.length
    ? state.curves
        .map(
          (c, i) => `<div class="curve-item">
        <input type="checkbox" data-curve="${i}" ${c.enabled !== false ? "checked" : ""}>
        <span>
          <b>${escapeHtml(c.variety)}</b><br>
          ${escapeHtml(c.company) || "Todas empresas"} · ${c.module ? "M " + escapeHtml(c.module) : "Todos módulos"} · ${c.mode === "relative" ? "relativa a poda" : "semana campaña"}
        </span>
        <button class="btn ghost" data-cedit="${i}" title="Editar esta curva en «Curvas propias»" aria-label="Editar esta curva">✎</button>
        <button class="btn danger" data-cdel="${i}">×</button>
      </div>`,
        )
        .join("")
    : '<div class="note">La biblioteca está vacía. Se usarán las curvas originales del presupuesto.</div>';

  document.querySelectorAll("[data-curve]").forEach((el) => {
    el.addEventListener("change", (e) => {
      state.curves[+e.target.dataset.curve].enabled = e.target.checked;
      persistCurves();
      renderCurveLibrary();
      renderCurvePreview();
      renderSim();
    });
  });

  document.querySelectorAll("[data-cdel]").forEach((el) => {
    el.addEventListener("click", (e) => {
      state.curves.splice(+e.currentTarget.dataset.cdel, 1);
      persistCurves();
      renderCurveLibrary();
      renderCurvePreview();
      renderSim();
      mcRenderActive();
    });
  });

  document.querySelectorAll("[data-cedit]").forEach((el) => {
    el.addEventListener("click", (e) =>
      mcEditCurve(+e.currentTarget.dataset.cedit),
    );
  });

  // "Vista previa" combina las curvas reales del Excel (Curva_Proyectada, agrupadas por
  // Fundo+Variedad+Semana de poda vía buildCurveCatalog) con las subidas a mano — antes solo
  // se podían previsualizar estas últimas, y si no habías subido ninguna, quedaba vacío.
  const catalog = buildCurveCatalog();
  const excelOptions = [];
  Object.keys(catalog)
    .sort()
    .forEach((fundo) => {
      Object.keys(catalog[fundo])
        .sort()
        .forEach((variety) => {
          catalog[fundo][variety].forEach((poda) => {
            excelOptions.push({
              source: "excel",
              fundo,
              variety,
              poda,
              label: `${variety} (${fundo}) · sem. poda ${poda}`,
            });
          });
        });
    });
  const uploadedOptions = state.curves.map((c, i) => ({
    source: "upload",
    idx: i,
    label: `${c.variety} (${c.company || "Todas empresas"}${c.module ? " · M" + c.module : ""}) · subida`,
  }));
  _curvePreviewOptions = [...excelOptions, ...uploadedOptions];

  const sel = $("curvePreviewSelect");
  if (sel) {
    const old = sel.value;
    const groups = [];
    if (excelOptions.length) {
      groups.push(
        `<optgroup label="Curvas reales del Excel">${excelOptions.map((o, i) => `<option value="${i}">${escapeHtml(o.label)}</option>`).join("")}</optgroup>`,
      );
    }
    if (uploadedOptions.length) {
      const offset = excelOptions.length;
      groups.push(
        `<optgroup label="Curvas subidas a mano">${uploadedOptions.map((o, i) => `<option value="${offset + i}">${escapeHtml(o.label)}</option>`).join("")}</optgroup>`,
      );
    }
    sel.innerHTML =
      groups.join("") || '<option value="">Sin curvas disponibles</option>';
    if (_curvePreviewOptions.map((_, i) => String(i)).includes(old))
      sel.value = old;
  }
}

// Índice paralelo al <select> de "Vista previa" (curvas reales del Excel + subidas), armado en
// renderCurveLibrary() — el valor del <select> es solo la posición en este arreglo.
let _curvePreviewOptions = [];

function renderCurvePreview() {
  const opt = _curvePreviewOptions[+($("curvePreviewSelect")?.value ?? -1)];
  if (!opt) {
    renderDynamicChart("curvePreview", {
      type: "line",
      series: [],
      emptyText: "Sube o elige una curva para previsualizarla.",
    });
    return;
  }
  if (opt.source === "excel") {
    const key = fundoVariedadKey(opt.fundo, opt.variety);
    const curveRow =
      (CURVE_TABLE[key] && CURVE_TABLE[key][String(opt.poda)]) || {};
    const items = Object.keys(curveRow)
      .map(Number)
      .sort((a, b) => a - b);
    renderDynamicChart("curvePreview", {
      type: "line",
      categories: items.map(String),
      series: [
        {
          name: opt.label,
          data: items.map((i) => curveRow[i] * 100),
          markers: true,
          smooth: true,
          area: true,
        },
      ],
      unit: "%",
      decimals: 2,
      legend: false,
    });
    return;
  }
  const c = state.curves[opt.idx];
  if (!c) {
    renderDynamicChart("curvePreview", {
      type: "line",
      series: [],
      emptyText: "Sube o elige una curva para previsualizarla.",
    });
    return;
  }
  const pts = [...c.points].sort((a, b) => a.week - b.week);
  renderDynamicChart("curvePreview", {
    type: "line",
    categories: pts.map((p) => String(p.week)),
    series: [
      {
        name: c.variety,
        data: pts.map((p) => p.value * 100),
        markers: true,
        smooth: true,
        area: true,
      },
    ],
    unit: "%",
    decimals: 2,
    legend: false,
  });
}

// Curvas propias (biblioteca): se guardan en este navegador para que no se pierdan al recargar. Son datos de la persona
// (subidos o escritos en «Matriz y Curvas»), así que «Borrar datos cargados» no las borra: se quitan con la × de cada una.
const CURVES_STORAGE_KEY = "acp_dashboard_curves_v1";

function persistCurves() {
  try {
    BigStore.setItem(CURVES_STORAGE_KEY, JSON.stringify(state.curves));
  } catch (e) {
    console.warn(
      "No se pudieron guardar las curvas propias en el navegador:",
      e,
    );
  }
  if (typeof TrabajoBD !== "undefined") TrabajoBD.guardarCurvas(state.curves); // con servidor, también a datos/dashboard.db (trabajoBD.js)
}

// Una curva se identifica por Empresa + Módulo + Variedad (curveKey, escenario.js) y matchingCurve usa la PRIMERA que coincide: si una igual ya está en
// la biblioteca se reemplaza en su lugar (así subir de nuevo un archivo corregido sí cambia el cálculo) en vez de quedar detrás sin usarse.
// Devuelve cuántas reemplazaron a otra.
function addCurves(list) {
  let reemplazadas = 0;
  list.forEach((c) => {
    const i = state.curves.findIndex((x) => curveKey(x) === curveKey(c));
    if (i >= 0) {
      state.curves[i] = c;
      reemplazadas++;
    } else state.curves.push(c);
  });
  return reemplazadas;
}

function loadCurves() {
  try {
    const list = JSON.parse(BigStore.getItem(CURVES_STORAGE_KEY) || "[]");
    if (Array.isArray(list))
      state.curves = list.filter(
        (c) => c && c.variety && Array.isArray(c.points),
      );
  } catch {
    /* sin curvas guardadas */
  }
}

function parseCurveRows(data, mode) {
  const groups = new Map();
  data.forEach((o) => {
    const variedad = norm(pick(o, ["Variedad", "Variety"]));
    const week = num(pick(o, ["Semana_Relativa", "Semana", "Week"]));
    const val = num(
      pick(o, [
        "Porcentaje",
        "%",
        "Pct",
        "Distribucion",
        "Distribución",
        "Peso",
        "Valor",
      ]),
    );
    if (!variedad || week == null || val == null) return;

    const empresa = norm(pick(o, ["Empresa", "Company", "Fundo"])) || "";
    const modulo = norm(pick(o, ["Modulo", "Módulo", "M"])) || "";
    const key = [empresa, modulo, variedad].join("|");
    if (!groups.has(key))
      groups.set(key, {
        company: empresa,
        module: modulo,
        variety: variedad,
        mode,
        points: [],
      });
    groups.get(key).points.push({ week, value: val });
  });
  return [...groups.values()].map((g) => ({
    ...g,
    points: normalizeCurve(g.points),
  }));
}

// 7. MÓDULO DE HISTÓRICO Y PRODUCTIVIDAD
// Sector de cada bloque (clave única de bloque: vigentBlockKey = Empresa + Módulo + Variedad, sin distinguir mayúsculas en la variedad).
// DATO PRIMERO: si el presupuesto trae el Sector del bloque, se usa ese. Solo para los bloques cuyo Sector el presupuesto no trae, se toma el del
// histórico de cosecha (que sí sabe en qué sector estuvo cada módulo y variedad) y se marca `inferred`. Un bloque sin sector conocido no tiene
// entrada: no se inventa. Se recalcula solo cuando cambian el presupuesto o el histórico (se compara la identidad de los arreglos).
let _sectorCache = { rows: null, hist: null, res: null };
function sectorInfo() {
  if (
    _sectorCache.res &&
    _sectorCache.rows === DATA.rows &&
    _sectorCache.hist === state.history
  )
    return _sectorCache.res;
  const map = new Map();
  const add = (k, s) => {
    if (!map.has(k)) map.set(k, new Set());
    map.get(k).add(s);
  };
  DATA.rows.forEach((r) => {
    const s = norm(r.sector);
    if (s) add(vigentBlockKey(r.company, r.module, r.variety), s);
  });
  const own = new Set(map.keys());
  let inferred = false;
  (state.history || []).forEach((h) => {
    const s = norm(h.sector),
      k = vigentBlockKey(h.company, h.module, h.variety);
    if (!s || own.has(k)) return;
    add(k, s);
    inferred = true;
  });
  _sectorCache = {
    rows: DATA.rows,
    hist: state.history,
    res: { map, inferred },
  };
  return _sectorCache.res;
}
const sectorMap = () => sectorInfo().map;

// ¿Este bloque está en alguno de los Sectores elegidos? Sin Sector elegido, todos pasan; con alguno, el bloque necesita un sector conocido.
function historySectorAccept(empresa, module, variety) {
  const selected = getFilterValue("hSector");
  if (!selected.size) return true;
  const set = sectorMap().get(vigentBlockKey(empresa, module, variety));
  return !!set && [...selected].some((s) => set.has(s));
}

// Registros sobre los que se calculan las listas de los 7 filtros de Histórico (cascada cruzada, ver cascadeFilters en filtros.js): los bloques
// del presupuesto (DATA.rows) + las campañas anteriores del histórico de cosecha (historyBlockRows): las de los bloques del presupuesto (con su
// Condición/Breeder) y las de los bloques que solo existen en el histórico (retirados, como Biloxi m1/m2/m3/m6; sin Condición ni Breeder, que el
// archivo BI no trae). Solo los módulos de vivero / test / incubadora (HIST_NURSERY_MODULES) no se ofrecen en los filtros: sus kg suman en «Otros
// bloques del histórico» y al cargar el archivo se avisa (reportHistoryUnmatched). Las variedades se unifican sin distinguir mayúsculas
// («VENTURA» del histórico = «Ventura» del presupuesto; gana la escritura del presupuesto). El Sector sale del presupuesto y, si éste no lo trae,
// del histórico por bloque (sectorInfo): nunca se inventa.
function historyFacetRecords() {
  const { map } = sectorInfo();
  const display = new Map();
  const out = [];
  const push = (r, company, variety) => {
    const own = norm(r.sector);
    const sectors = own
      ? [own]
      : [...(map.get(vigentBlockKey(company, r.module, variety)) || [""])];
    sectors.forEach((s) =>
      out.push({
        campaign: norm(r.campaign),
        company: norm(company),
        sector: s,
        module: norm(r.module),
        variety,
        licenciatario: norm(r.licenciatario),
        condition: norm(r.condition),
      }),
    );
  };
  DATA.rows.forEach((r) => {
    const v = norm(r.variety);
    if (!v) return;
    const k = clean(v);
    if (!display.has(k)) display.set(k, v);
    push(r, r.company, display.get(k));
  });
  historyBlockRows().forEach((r) =>
    push(r, r.empresa, display.get(clean(r.variety)) || norm(r.variety)),
  );
  return out;
}

// Al cargar el histórico: avisa qué bloques del archivo NO coinciden con ningún bloque del presupuesto (retirados o escritos distinto). Los de
// producción se agregan a la matriz y a los filtros (historyBlockRows) sin Condición ni Breeder; los de vivero / test / incubadora suman en
// «Otros bloques del histórico». Solo se cuentan las campañas anteriores al presupuesto (las demás salen del presupuesto). Devuelve el texto o null.
function reportHistoryUnmatched() {
  const bud = DATA.histProductivity || [];
  if (!state.history.length || !bud.length) return null;
  const budBlocks = new Set(
    bud.map((r) => vigentBlockKey(r.empresa, r.module, r.variety)),
  );
  const budCamps = new Set(bud.map((r) => r.campaign));
  const prod = new Map(),
    nursery = new Set();
  state.history.forEach((h) => {
    if (budCamps.has(h.campaign)) return;
    const k = vigentBlockKey(h.company, h.module, h.variety);
    if (budBlocks.has(k)) return;
    if (isNurseryModule(h.module)) nursery.add(k);
    else if (!prod.has(k)) prod.set(k, histVarietyLabel(h.variety));
  });
  if (!prod.size && !nursery.size) return null;
  const some = (arr) =>
    arr.slice(0, 6).join(", ") +
    (arr.length > 6 ? ` y ${arr.length - 6} más` : "");
  const text =
    `Histórico: ${fmt(prod.size + nursery.size)} bloque${prod.size + nursery.size === 1 ? "" : "s"} del archivo no está${prod.size + nursery.size === 1 ? "" : "n"} en el presupuesto (retirados o escritos distinto).` +
    (prod.size
      ? ` ${fmt(prod.size)} se agregaron a la matriz y a los filtros, sin Condición ni Breeder (variedades: ${some(uniq([...prod.values()]).sort())}).`
      : "") +
    (nursery.size
      ? ` ${fmt(nursery.size)} de vivero, test o incubadora suman en «Otros bloques del histórico».`
      : "");
  showToast(text, "warn");
  return text;
}

function historyFilters(forceDefaultCampaign = false) {
  // Mismo criterio que el filtro de Campaña de Escenarios: por defecto se ancla en la campaña
  // real de hoy (o la más cercana anterior del presupuesto), pero solo al cargar datos nuevos — si
  // el usuario borra la selección a propósito ("Todos", para ver la tabla completa con todas las
  // campañas como columnas), se respeta.
  if (forceDefaultCampaign && isFilterEmpty("hCampaign")) {
    const campaigns = uniq(DATA.rows.map((r) => r.campaign)).sort(
      (x, y) => campaignOrder(x) - campaignOrder(y),
    );
    const def = campaigns.length
      ? closestAvailableCampaign(campaigns, currentCampaignLabel())
      : null;
    if (def) getFilterValue("hCampaign").add(def);
  }
  // Campaña/Empresa/Sector/Módulo/Variedad/Breeder/Condición, cada uno con lo que existe según lo
  // elegido en los demás. Breeder/Condición/Campaña solo afectan la tabla de productividad (viene
  // del Excel de Programación); el gráfico/donut dependen de Empresa/Sector/Módulo/Variedad
  // (state.history no trae esos 3 campos).
  cascadeFilters(HISTORICO_ALL_FILTER_FIELDS, historyFacetRecords());
  const sectorBox = $("hSector")?.closest(".filter-box");
  if (sectorBox)
    sectorBox.title = sectorInfo().inferred
      ? "Sector tomado del histórico de cosecha por bloque (el presupuesto no lo trae para todos los bloques). Los bloques sin sector conocido no aparecen al filtrar por sector."
      : "";
}

// El Sector de state.history (cuando el archivo lo trae directo, ej. BI_Cosecha2.xlsx) se
// filtra tal cual contra la fila — a diferencia de historySectorAccept (que cruza por Módulo
// contra el presupuesto), acá el dato ya viene en la fila así que no hace falta cruzarlo.
// Filas sin Sector (formato CSV simple sin esa columna) siempre pasan, para no ocultarlas.
// El histórico de cosecha (BI) trae las variedades en MAYÚSCULAS ("VENTURA") y el presupuesto en
// formato normal ("Ventura"): la Variedad del filtro se compara sin distinguir mayúsculas ni
// espacios (clean), si no el gráfico quedaba vacío al elegir una variedad.
function historyVarietyAccept() {
  const sel = new Set([...getFilterValue("hVariety")].map(clean));
  return (r) => !sel.size || sel.has(clean(r.variety));
}

// Condición y Breeder de las filas del histórico de cosecha (el archivo BI no los trae). DATO PRIMERO: si la fila los trae, se usan. Si vienen
// vacíos se toman del bloque del presupuesto (Empresa + Módulo + Variedad): de la MISMA campaña, si el presupuesto la trae y el bloque tiene una
// sola condición/breeder en ella; si el bloque no está en esa campaña, o la campaña es anterior al presupuesto, la del bloque cuando tiene UNA sola
// en todo el presupuesto (no hay duda) y, si cambió de condición, la de su fila más antigua (el mismo supuesto de historyBlockRows) solo en las
// campañas anteriores a la primera del bloque en el presupuesto. Sin bloque en el presupuesto no se inventa nada. Se calcula una vez por histórico/presupuesto. Devuelve { hist, ledger } (state.history y
// state.historyProductivity ya completadas).
let _histEnrich = { hist: null, ledger: null, bud: null, out: null };
function historyEnriched() {
  const bud = DATA.histProductivity || [];
  if (
    _histEnrich.out &&
    _histEnrich.hist === state.history &&
    _histEnrich.ledger === state.historyProductivity &&
    _histEnrich.bud === bud
  )
    return _histEnrich.out;
  const budCamps = new Set(bud.map((r) => r.campaign));
  const byCamp = new Map(),
    oldest = new Map(),
    allConds = new Map(),
    allLics = new Map();
  bud.forEach((r) => {
    const b = vigentBlockKey(r.empresa, r.module, r.variety),
      k = b + "|" + r.campaign;
    if (!byCamp.has(k)) byCamp.set(k, []);
    byCamp.get(k).push(r);
    if (!allConds.has(b)) {
      allConds.set(b, new Set());
      allLics.set(b, new Set());
    }
    if (r.condition) allConds.get(b).add(r.condition);
    if (r.licenciatario) allLics.get(b).add(r.licenciatario);
    const o = oldest.get(b);
    if (!o || campaignOrder(r.campaign) < campaignOrder(o.campaign))
      oldest.set(b, r);
  });
  const fill = (h) => {
    if (h.condition && h.licenciatario) return h;
    const b = vigentBlockKey(h.company, h.module, h.variety);
    let src = null;
    const m = budCamps.has(h.campaign)
      ? byCamp.get(b + "|" + h.campaign)
      : null;
    if (m) {
      const cs = uniq(m.map((r) => r.condition).filter(Boolean)),
        ls = uniq(m.map((r) => r.licenciatario).filter(Boolean));
      src = {
        condition: cs.length === 1 ? cs[0] : "",
        licenciatario: ls.length === 1 ? ls[0] : "",
      };
    } else if (allConds.has(b)) {
      const cs = [...allConds.get(b)],
        ls = [...allLics.get(b)],
        o = oldest.get(b);
      const antes =
        !!o && campaignOrder(h.campaign) < campaignOrder(o.campaign); // campaña anterior a la primera fila del bloque en el presupuesto
      src = {
        condition: cs.length === 1 ? cs[0] : antes ? o.condition : "",
        licenciatario: ls.length === 1 ? ls[0] : antes ? o.licenciatario : "",
      };
    }
    return src
      ? {
          ...h,
          condition: h.condition || src.condition || "",
          licenciatario: h.licenciatario || src.licenciatario || "",
        }
      : h;
  };
  _histEnrich = {
    hist: state.history,
    ledger: state.historyProductivity,
    bud,
    out: {
      hist: state.history.map(fill),
      ledger: (state.historyProductivity || []).map(fill),
    },
  };
  return _histEnrich.out;
}

// Filtros de los gráficos de campaña del Histórico (historicoGraficos.js): Empresa, Módulo, Variedad, Sector y, con las filas ya completadas por
// historyEnriched, también Condición y Breeder. La Campaña no se filtra aquí a propósito: estos gráficos tienen sus propias fichas de campaña.
const HIST_CHART_FIELDS = [
  ...HISTORICO_FILTER_FIELDS.filter((f) => f.id !== "hVariety"),
  { id: "hCondition", field: "condition" },
  { id: "hLicenciatario", field: "licenciatario" },
];
function historyFiltered(list, extra) {
  const selSector = getFilterValue("hSector");
  const varOk = historyVarietyAccept();
  return filterRows(
    list,
    HIST_CHART_FIELDS,
    (r) =>
      (!selSector.size ||
        r.sector == null ||
        selSector.has(String(r.sector))) &&
      varOk(r) &&
      (!extra || extra(r)),
  );
}

function filteredHistory() {
  return historyFiltered(historyEnriched().hist);
}

function campaignOrder(c) {
  const s = String(c || "");
  if (/^\d{2}\/\d{2}$/.test(s)) {
    const y = +s.slice(0, 2);
    return 2000 + y;
  }
  if (/^\d{4}$/.test(s)) return +s;
  return 0;
}

// Campañas con fenómeno climático conocido (verificado contra 'Histórico Cosecha' del Excel
// original: AF:AH=2017 Niño, AS:AU=2020 Niña, BI:BK=2023 Niño). Se usa tanto en la matriz de
// productividad (columnas resaltadas) como en los chips de campaña de "Curvas históricas de
// cosecha" — un solo lugar para no repetir el mapeo dos veces.
const FENOMENO = {
  "17/18": "FENÓMENO NIÑO",
  "20/21": "FENÓMENO NIÑA",
  "23/24": "FENÓMENO NIÑO",
  "24/25": "FENÓMENO NIÑO",
}; // la campaña arranca en mayo: el evento de cada año cae en la campaña que empieza ese año

// La campaña REAL de hoy (no la de etiqueta más alta) — el Excel trae datos reales hasta la
// actual y de ahí en adelante son puras proyecciones a futuro, así que "la más reciente por
// etiqueta" NO es lo mismo que "la actual". Usa el mismo mes de inicio de campaña (abril) que
// ya define CAMPAIGN_START_MONTH.
function currentCampaignLabel() {
  const now = new Date();
  const startYear =
    now.getMonth() >= CAMPAIGN_START_MONTH
      ? now.getFullYear()
      : now.getFullYear() - 1;
  const endYear = startYear + 1;
  return `${String(startYear % 100).padStart(2, "0")}/${String(endYear % 100).padStart(2, "0")}`;
}

// Si la campaña real de hoy no está en los datos cargados, se cae a la más cercana ANTERIOR
// disponible — nunca a una futura, porque mostrar una proyección como si fuera "lo actual"
// es justo el problema que se está corrigiendo aquí.
function closestAvailableCampaign(available, target) {
  if (!available.length) return null;
  if (available.includes(target)) return target;
  const targetOrder = campaignOrder(target);
  const before = available
    .filter((c) => campaignOrder(c) < targetOrder)
    .sort((a, b) => campaignOrder(b) - campaignOrder(a));
  return (
    before[0] ||
    [...available].sort((a, b) => campaignOrder(a) - campaignOrder(b))[0]
  );
}

// El presupuesto cargado en "Carga de Datos" (DATA.histProductivity, calculado a partir de "Programacion"). Es lo que usan los
// KPIs y el resumen. El archivo aparte de "Histórico de cosecha" (state.history) alimenta el gráfico "Curvas históricas de cosecha" y,
// para la matriz de productividad, las campañas anteriores al presupuesto (ver historyBlockRows / productivityRowsWithHistory).
const productivityFilter = (rs) =>
  filterRows(
    rs,
    [
      ...HISTORICO_PRODUCTIVITY_FILTER_FIELDS,
      { id: "hCampaign", field: "campaign" },
    ],
    (r) => historySectorAccept(r.empresa, r.module, r.variety),
  );

function productivityRows() {
  return productivityFilter(DATA.histProductivity || []).map(yieldStoredRowOwn); // yieldFallback.js: con la cascada pausada, solo el kg/planta propio
}

// Histórico de cosecha (state.historyProductivity, archivo BI) pegado a los bloques del presupuesto, solo para las campañas que el
// presupuesto NO trae: las que ya trae salen del presupuesto (la campaña en curso del archivo viene incompleta). Se une por
// Empresa + Módulo + Variedad sin distinguir mayúsculas («VENTURA» = «Ventura»). El archivo no trae Condición ni Breeder, así que la fila
// hereda los del bloque del presupuesto (si el bloque cambió de condición entre campañas, la de su campaña más antigua). Varias filas del
// archivo para el mismo bloque y campaña (distinto sector) se suman; ha y plantas se despejan de t/ha y kg/planta (exacto) y si a alguna
// parte le falta el dato, ese cociente queda vacío en vez de calcularse con una parte. Los bloques que solo existen en el histórico (retirados:
// Biloxi m1/m2/m3/m6, Kestrell, Rocío m9…) también tienen fila propia: `histOnly`, con Condición y Breeder vacíos (el archivo no los trae; no se
// inventan) y la variedad con la escritura del presupuesto o, si no está, en formato «Kestrell». Quedan fuera solo los módulos de vivero / test /
// incubadora (HIST_NURSERY_MODULES), que historyOtherRows suma en «Otros bloques del histórico»: entre las dos funciones está todo el archivo.
const HIST_NURSERY_MODULES = /^(vivero|test block|incubadora)$/i;
const isNurseryModule = (m) => HIST_NURSERY_MODULES.test(norm(m));
// Etiqueta de una variedad del histórico (viene en MAYÚSCULAS): «KESTRELL» -> «Kestrell»; los códigos con números o signos («FCM15 - 005») quedan igual.
const histVarietyLabel = (v) => {
  const s = norm(v);
  return /^[A-ZÁÉÍÓÚÑ ]+$/.test(s)
    ? s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
    : s;
};
function historyBlockRows() {
  const hist = state.historyProductivity || [];
  const bud = DATA.histProductivity || [];
  if (!hist.length) return []; // sin presupuesto cargado, todo el histórico cuenta como «solo histórico» (filtros, indicadores y matriz salen de él)
  const blockKey = (e, m, v) =>
    [norm(e).toUpperCase(), norm(m), clean(v)].join("|");
  const budCamps = new Set(bud.map((r) => r.campaign));
  const display = new Map(); // «BILOXI» del archivo -> «Biloxi» del presupuesto
  bud.forEach((r) => {
    const k = clean(r.variety);
    if (!display.has(k)) display.set(k, r.variety);
  });
  const target = new Map(); // bloque -> su fila más antigua del presupuesto (de ahí salen Condición y Breeder)
  bud.forEach((r) => {
    const k = blockKey(r.empresa, r.module, r.variety);
    const t = target.get(k);
    if (!t || campaignOrder(r.campaign) < campaignOrder(t.campaign))
      target.set(k, r);
  });
  const groups = new Map();
  hist.forEach((h) => {
    if (budCamps.has(h.campaign) || h.kg == null) return;
    const k = blockKey(h.company, h.module, h.variety);
    let t = target.get(k);
    if (!t) {
      if (isNurseryModule(h.module)) return; // vivero / test / incubadora: van a «Otros bloques del histórico»
      t = {
        empresa: norm(h.company),
        module: norm(h.module),
        variety: display.get(clean(h.variety)) || histVarietyLabel(h.variety),
        condition: "",
        licenciatario: "",
        histOnly: true,
      };
      target.set(k, t);
    }
    const gk = k + "|" + h.campaign;
    const g = groups.get(gk) || {
      t,
      campaign: h.campaign,
      kg: 0,
      ha: 0,
      pl: 0,
      haOk: true,
      plOk: true,
    };
    g.kg += h.kg;
    if (h.t_ha > 0) g.ha += h.kg / 1000 / h.t_ha;
    else g.haOk = false;
    if (h.kg_plant > 0) g.pl += h.kg / h.kg_plant;
    else g.plOk = false;
    groups.set(gk, g);
  });
  return [...groups.values()].map((g) => {
    const ha = g.haOk && g.ha > 0 ? g.ha : null;
    const pl = g.plOk && g.pl > 0 ? g.pl : null;
    const t = g.t;
    return {
      empresa: t.empresa,
      campaign: g.campaign,
      module: t.module,
      variety: t.variety,
      condition: t.condition,
      licenciatario: t.licenciatario,
      sector:
        [
          ...(sectorMap().get(vigentBlockKey(t.empresa, t.module, t.variety)) ||
            []),
        ][0] || null,
      kg: g.kg,
      ha,
      plantas: pl,
      t_ha: ha ? g.kg / 1000 / ha : null,
      kg_plant: pl ? g.kg / pl : null,
      kg_plant_estimated: false,
      kg_plant_source: null,
      kg_plant_averaged_over: null,
      fromHistory: true,
      ...(t.histOnly ? { histOnly: true } : {}),
    };
  });
}

// Filas del histórico de cosecha de campañas que el presupuesto no trae y de bloques de vivero / test / incubadora que NO están en el
// presupuesto: son lo que historyBlockRows deja fuera. No tienen fila en la matriz, pero sus kg son parte del total de la finca: la fila
// «Otros bloques del histórico» los suma por campaña y TOTAL = ACUMULADO + otros bloques. Como el archivo no trae Condición ni Breeder,
// con un filtro de Condición o Breeder activo no entran (filterRows los descarta: quedan con esos campos vacíos).
function historyOtherRows() {
  const hist = state.historyProductivity || [];
  const bud = DATA.histProductivity || [];
  if (!hist.length) return [];
  const budCamps = new Set(bud.map((r) => r.campaign));
  const budBlocks = new Set(
    bud.map((r) => vigentBlockKey(r.empresa, r.module, r.variety)),
  );
  const display = new Map(); // «BILOXI» del archivo -> «Biloxi» del presupuesto, para que el filtro de Variedad lo reconozca
  bud.forEach((r) => {
    const k = clean(r.variety);
    if (!display.has(k)) display.set(k, r.variety);
  });
  return hist
    .filter(
      (h) =>
        !budCamps.has(h.campaign) &&
        h.kg != null &&
        !budBlocks.has(vigentBlockKey(h.company, h.module, h.variety)) &&
        isNurseryModule(h.module),
    )
    .map((h) => ({
      empresa: h.company,
      campaign: h.campaign,
      module: h.module,
      variety: display.get(clean(h.variety)) || h.variety,
      condition: "",
      licenciatario: "",
      sector: h.sector,
      kg: h.kg,
      ha: h.t_ha > 0 ? h.kg / 1000 / h.t_ha : null,
      plantas: h.kg_plant > 0 ? h.kg / h.kg_plant : null,
      t_ha: h.t_ha,
      kg_plant: h.kg_plant,
      kg_plant_estimated: false,
      kg_plant_source: null,
      kg_plant_averaged_over: null,
      fromHistory: true,
      other: true,
    }));
}

function productivityOtherRows() {
  const selSector = getFilterValue("hSector");
  return productivityFilter(historyOtherRows()).filter(
    (r) =>
      !selSector.size || r.sector == null || selSector.has(String(r.sector)),
  );
}

// «Vigente» (solo para ORDENAR y atenuar la matriz de productividad; no filtra nada): bloque (Empresa + Módulo + Variedad, con cualquier
// Condición) con kg > 0 en la campaña actual o en la anterior del presupuesto. Se mide sobre TODO el presupuesto, sin importar qué campañas
// estén filtradas en pantalla. La campaña actual es la real de hoy (o la más cercana anterior con datos), no la de etiqueta más alta.
const vigentBlockKey = (empresa, module, variety) =>
  [norm(empresa).toUpperCase(), norm(module), clean(variety)].join("|");

function productivityVigentSet() {
  const bud = DATA.histProductivity || [];
  const camps = uniq(bud.map((r) => r.campaign)).sort(
    (x, y) => campaignOrder(x) - campaignOrder(y),
  );
  const cur = closestAvailableCampaign(camps, currentCampaignLabel());
  if (!cur) return { set: new Set(), cur: null, prev: null };
  const prev =
    camps.filter((c) => campaignOrder(c) < campaignOrder(cur)).pop() || null;
  const set = new Set(
    bud
      .filter((r) => (r.campaign === cur || r.campaign === prev) && r.kg > 0)
      .map((r) => vigentBlockKey(r.empresa, r.module, r.variety)),
  );
  return { set, cur, prev };
}

// Filas de la matriz de productividad y de su Excel: presupuesto + campañas anteriores del histórico de cosecha (mismos filtros).
function productivityRowsWithHistory() {
  return [...productivityRows(), ...productivityFilter(historyBlockRows())];
}

// Con "Campaña" en "Todos" (sin elegir ninguna), la tabla muestra todas las campañas del
// presupuesto como columnas; al elegir una, productivityRows() ya viene acotado a esa sola
// campaña (mismo filtro compartido) — acá no hay que recortar nada aparte.
function visibleProductivityCampaigns() {
  // Descendente: camps[0] = más reciente. Ojo: la etiqueta más alta NO es necesariamente "la
  // actual" (el Excel trae proyecciones a futuro más allá de hoy) — eso ya lo maneja
  // closestAvailableCampaign() donde se usa (KPIs, columna resaltada "current").
  // También las campañas que solo tienen «otros bloques» del histórico (16/17, 17/18): su columna trae solo esa fila y el TOTAL.
  return uniq(
    [...productivityRowsWithHistory(), ...productivityOtherRows()].map(
      (r) => r.campaign,
    ),
  ).sort((a, b) => campaignOrder(b) - campaignOrder(a));
}

// ha y plantas REALES de una fila de productividad. Presupuestos guardados antes de que se guardaran ha/plantas por fila las despejan de
// t/ha y kg/planta (exacto: t_ha = kg/1000/ha y kg_plant = kg/plantas), nunca de un kg/planta heredado/estimado.
function prodHaOf(r) {
  return r.ha != null
    ? r.ha
    : r.t_ha > 0 && r.kg > 0
      ? r.kg / 1000 / r.t_ha
      : null;
}
function prodPlantsOf(r) {
  return r.plantas != null
    ? r.plantas
    : !r.kg_plant_estimated && r.kg_plant > 0 && r.kg > 0
      ? r.kg / r.kg_plant
      : null;
}

// Totales de un conjunto de filas, COMO EL TOTAL DEL EXCEL: t/ha = (kg/1000) ÷ ha totales y kg/planta = kg ÷ plantas totales (cociente de
// totales, no promedio de promedios: un bloque de 60 ha pesa más que uno de 3 ha). Solo entran al cociente las filas con ha (o plantas)
// para no dividir los kg de un bloque sin dato entre el denominador de otro; sinHa/sinPl cuentan las filas con kg que quedaron fuera.
// Lo usan el ACUMULADO de la matriz, las tarjetas y las miniaturas de arriba, así los tres dicen lo mismo.
function productivityTotals(rs) {
  const t = { kg: 0, ha: 0, haKg: 0, sinHa: 0, plants: 0, plKg: 0, sinPl: 0 };
  rs.forEach((r) => {
    const kg = r.kg || 0;
    t.kg += kg;
    const ha = prodHaOf(r);
    if (ha > 0) {
      t.ha += ha;
      t.haKg += kg;
    } else if (kg > 0) t.sinHa++;
    const pl = prodPlantsOf(r);
    if (pl > 0) {
      t.plants += pl;
      t.plKg += kg;
    } else if (kg > 0) t.sinPl++;
  });
  t.tha = t.ha > 0 ? t.haKg / 1000 / t.ha : null;
  t.kpl = t.plants > 0 ? t.plKg / t.plants : null;
  return t;
}

// Modelo de la matriz «Histórico de productividad por módulo y variedad»: lo usan la tabla de pantalla (renderProductivity)
// y la exportación a Excel (exportaciones.js), para que las dos digan exactamente lo mismo.
function productivityModel() {
  const camps = visibleProductivityCampaigns(); // descendente: camps[0] = más reciente (se usa para el resaltado "actual")
  const campsCols = [...camps].reverse(); // ascendente: orden real de las columnas, más antigua primero
  // Vigentes primero (conmutador «Vigentes primero»): solo cambia el ORDEN y el atenuado de las filas; ninguna fila se quita, así que
  // los kg de cada columna y el ACUMULADO son los mismos con el conmutador puesto o quitado.
  const vg = productivityVigentSet();
  const vigOn = !!vg.cur; // siempre: los vigentes van primero
  const isVig = (x) =>
    vg.set.has(vigentBlockKey(x.empresa, x.module, x.variety));
  const rr = productivityOrderRows(
    productivityBlocks(camps),
    campsCols,
    vigOn,
    isVig,
  );

  // La campaña REAL de hoy (no camps[0] — con "Todas" seleccionado, camps[0] es la
  // proyección más futura, no la actual).
  const realCurrent = closestAvailableCampaign(camps, currentCampaignLabel());
  // Etiqueta dinámica: la campaña real de hoy, no un año fijo ni la de etiqueta más alta.
  const currentLabel = realCurrent || "—";

  const rows = productivityMatrixRows(rr, campsCols, realCurrent, isVig);
  const { haProd, haSin } = productivityRefHa(rows, campsCols, realCurrent);
  const { sub, others, total } = productivityColumnTotals(
    rows,
    campsCols,
    camps,
  );
  const othersExcludedKg = productivityExcludedKg(camps);

  return {
    camps,
    campsCols,
    realCurrent,
    currentLabel,
    rows,
    haProd,
    haSin,
    sub,
    others,
    othersExcludedKg,
    total,
    vig: {
      on: vigOn,
      cur: vg.cur,
      prev: vg.prev,
      n: rows.filter((r) => r.vigente).length,
    },
  };
}

// Los bloques de la matriz, ya ordenados por empresa, módulo, variedad y condición: [{ empresa, module, variety, condition, camps: { campaña: fila }, histOnly }].
function productivityBlocks(camps) {
  const p = productivityRowsWithHistory().filter((r) =>
    camps.includes(r.campaign),
  );
  const grouped = new Map();

  // Un bloque (Empresa + Módulo + Variedad, sin distinguir mayúsculas en la variedad) es UNA fila aunque cambie de condición entre campañas
  // (Mágica 4 y 5, Sekoya Pop 14.2, Qali Q2 y Q4: de Convencional a Orgánico o al revés): sus kg de cada campaña quedan en la misma fila, la
  // columna Condición muestra el cambio y sus hectáreas cuentan una sola vez. Solo si un bloque trajera DOS condiciones en la MISMA campaña
  // va en filas separadas por condición (si no, una pisaría a la otra).
  const blockKey = (r) => [r.empresa, r.module, clean(r.variety)].join("|");
  const dupCond = new Set();
  const seenCond = new Map();
  p.forEach((r) => {
    const k = blockKey(r) + "|" + r.campaign;
    if (seenCond.has(k) && seenCond.get(k) !== r.condition)
      dupCond.add(blockKey(r));
    else seenCond.set(k, r.condition);
  });
  const groupKey = (r) =>
    blockKey(r) + (dupCond.has(blockKey(r)) ? "|" + r.condition : "");
  p.forEach((r) => {
    const k = groupKey(r);
    if (!grouped.has(k)) {
      grouped.set(k, {
        empresa: r.empresa,
        module: r.module,
        variety: r.variety,
        condition: r.condition,
        camps: {},
        histOnly: !!r.histOnly,
      });
    }
    grouped.get(k).camps[r.campaign] = r;
  });

  filterRows(
    DATA.productivityBase || [],
    HISTORICO_PRODUCTIVITY_FILTER_FIELDS,
    (x) => historySectorAccept(x.empresa, x.module, x.variety),
  ).forEach((x) => {
    const k = groupKey(x);
    if (!grouped.has(k)) {
      grouped.set(k, {
        empresa: x.empresa,
        module: x.module,
        variety: x.variety,
        condition: x.condition,
        camps: {},
      });
    }
  });

  return [...grouped.values()].sort(
    (a, b) =>
      a.empresa.localeCompare(b.empresa) ||
      String(a.module).localeCompare(String(b.module), "es", {
        numeric: true,
      }) ||
      a.variety.localeCompare(b.variety) ||
      String(a.condition || "").localeCompare(String(b.condition || "")),
  );
}

// Reordena los bloques sin quitar ninguno: los vigentes primero (si hay campaña actual) y al final los que no tienen ningún dato en las campañas mostradas.
function productivityOrderRows(rr, campsCols, vigOn, isVig) {
  // Las filas SIN ningún dato en las campañas mostradas (bloques que no existían o ya no existen en ellas) no se quitan —los kg y el ACUMULADO no
  // cambian—: pasan al final y la pantalla las pinta en gris.
  const hasData = (x) => campsCols.some((c) => x.camps[c]);
  const withData = rr.filter(hasData),
    noData = rr.filter((x) => !hasData(x));
  return [
    ...(vigOn
      ? [...withData.filter(isVig), ...withData.filter((x) => !isVig(x))]
      : withData),
    ...noData,
  ];
}

// Una fila por bloque: celdas por campaña, tramos de condición, ha, edades y los marcadores que usan la pantalla y el Excel.
function productivityMatrixRows(rr, campsCols, realCurrent, isVig) {
  const baseMap = new Map(
    (DATA.productivityBase || []).map((x) => [
      [x.empresa, x.module, x.variety, x.condition].join("|"),
      x,
    ]),
  );
  return rr.map((x) => {
    const cells = campsCols.map((c) => x.camps[c] || null);
    // Tramos de condición por campaña (de la más antigua a la más reciente): [{ condition, from, to }]
    const runs = [];
    cells.forEach((cell, i) => {
      if (!cell) return;
      const cond = cell.condition || "";
      const last = runs[runs.length - 1];
      if (last && last.condition === cond) last.to = campsCols[i];
      else runs.push({ condition: cond, from: campsCols[i], to: campsCols[i] });
    });
    const mixed = runs.length > 1;
    runs.forEach((r) => {
      r.range = r.from === r.to ? r.from : `${r.from}–${r.to}`;
    });
    // Las ha son las del bloque en su condición de la campaña de referencia (o la última con dato): no se suman las de las dos condiciones.
    const refCell =
      (realCurrent && x.camps[realCurrent]) ||
      [...cells].reverse().find(Boolean);
    const refCond = refCell ? refCell.condition || "" : x.condition || "";
    const b =
      baseMap.get([x.empresa, x.module, x.variety, refCond].join("|")) ||
      baseMap.get([x.empresa, x.module, x.variety, x.condition].join("|")) ||
      {};
    const ha = +b.ha_current || 0;
    // Con cambio de condición, la columna Condición dice QUÉ condición y EN QUÉ campañas: «Convencional 26/27 · Orgánico 27/28–33/34».
    const condText = mixed
      ? runs.map((r) => `${r.condition || "—"} ${r.range}`).join(" · ")
      : (runs[0] ? runs[0].condition : x.condition) || "—";
    // Edad de la planta al inicio de CADA campaña con dato (la edad a 1 de mayo del año en que empieza esa campaña).
    const ages = campsCols.map((c, i) =>
      cells[i] ? sowingAge(x.empresa, x.module, x.variety, c) : null,
    );
    return {
      x,
      ha,
      ages,
      cells,
      vigente: isVig(x),
      noData: !cells.some(Boolean),
      mixed,
      runs,
      condText,
    };
  });
}

// ha del ACUMULADO (la columna «ha») y las de los bloques que aún no producen en la campaña de referencia.
function productivityRefHa(rows, campsCols, realCurrent) {
  // Las de los bloques con kg en la campaña de referencia; las de los bloques sin kg ahí (los que aún no producen, «Nueva Variedad») van aparte en haSin.
  // Así la cuenta del t/ha de esa campaña se puede comprobar con esa cifra.
  const refIdx = realCurrent ? campsCols.indexOf(realCurrent) : -1;
  let haProd = 0,
    haSin = 0;
  rows.forEach((row) => {
    const c = refIdx >= 0 ? row.cells[refIdx] : null;
    if (refIdx < 0 || (c && c.kg > 0)) haProd += row.ha;
    else haSin += row.ha;
  });
  return { haProd, haSin };
}

// Totales por campaña: ACUMULADO (sub), «Otros bloques del histórico» (others) y TOTAL (total).
function productivityColumnTotals(rows, campsCols, camps) {
  // Totales por campaña (ACUMULADO): kg, ha/plantas REALES del bloque y los cocientes del Total del Excel (productivityTotals: solo entran
  // al cociente los bloques con ha, o plantas, para no dividir los kg de un bloque sin dato entre el denominador de otro; sinHa/sinPl
  // cuentan los bloques con kg que quedaron fuera). `hist` = celdas que vienen del histórico de cosecha.
  const colTot = campsCols.map((c, i) => {
    const cs = rows.map((row) => row.cells[i]).filter(Boolean);
    return {
      ...productivityTotals(cs),
      hist: cs.filter((r) => r.fromHistory).length,
      has: cs.length > 0,
    };
  });

  // Igual que el Total del Excel (Histórico Cosecha): t/ha = (kg/1000) ÷ ha total y kg/Plt = kg ÷ plantas totales de esa
  // campaña — cociente de totales, no promedio de promedios. Si algún bloque quedó fuera por no tener el dato, se cuenta
  // en sinHa/sinPl (se marca con * y se avisa).
  const others = productivityOtherRows().filter((r) =>
    camps.includes(r.campaign),
  );
  const otherTot = campsCols.map((c) => {
    const rs = others.filter((r) => r.campaign === c);
    if (!rs.length) return null;
    return {
      ...productivityTotals(rs),
      n: new Set(rs.map((r) => r.module + "|" + clean(r.variety))).size,
    };
  });
  // TOTAL = ACUMULADO + otros bloques, otra vez como cociente de totales (no se promedian los dos cocientes).
  const total = campsCols.map((c, i) => {
    const t = colTot[i],
      o = otherTot[i] || {
        kg: 0,
        ha: 0,
        haKg: 0,
        sinHa: 0,
        plants: 0,
        plKg: 0,
        sinPl: 0,
      };
    const ha = t.ha + o.ha,
      haKg = t.haKg + o.haKg,
      pl = t.plants + o.plants,
      plKg = t.plKg + o.plKg;
    return {
      kg: t.kg + o.kg,
      tha: ha > 0 ? haKg / 1000 / ha : null,
      kpl: pl > 0 ? plKg / pl : null,
      sinHa: t.sinHa + o.sinHa,
      sinPl: t.sinPl + o.sinPl,
    };
  });
  // `has` = false (sin ningún bloque del presupuesto en esa campaña): el ACUMULADO va en blanco.
  const sub = colTot.map((t) => ({
    kg: t.kg,
    tha: t.tha,
    kpl: t.kpl,
    sinHa: t.sinHa,
    sinPl: t.sinPl,
    hist: t.hist,
    has: t.has,
  }));
  return { sub, others: otherTot, total };
}

// kg del histórico que dejan fuera los filtros de Condición y Breeder («Otros bloques» y bloques que solo están en el histórico).
function productivityExcludedKg(camps) {
  // Con un filtro de Condición o Breeder, «Otros bloques del histórico» y los bloques que solo están en el histórico (no están en el presupuesto: sin
  // Condición ni Breeder conocidos) no entran. Se mide cuántos kg quedan fuera para decirlo en pantalla y en el Excel.
  let othersExcludedKg = 0;
  if (
    getFilterValue("hCondition").size ||
    getFilterValue("hLicenciatario").size
  ) {
    const selSector = getFilterValue("hSector");
    const fields = [
      ...HISTORICO_PRODUCTIVITY_FILTER_FIELDS.filter(
        (f) => f.id !== "hCondition" && f.id !== "hLicenciatario",
      ),
      { id: "hCampaign", field: "campaign" },
    ];
    othersExcludedKg = filterRows(
      [...historyOtherRows(), ...historyBlockRows().filter((r) => r.histOnly)],
      fields,
      (r) => historySectorAccept(r.empresa, r.module, r.variety),
    )
      .filter(
        (r) =>
          camps.includes(r.campaign) &&
          (!selSector.size ||
            r.sector == null ||
            selSector.has(String(r.sector))),
      )
      .reduce((s, r) => s + (+r.kg || 0), 0);
  }
  return othersExcludedKg;
}

// Desglose «+» de la matriz (Histórico): al abrir una campaña salen Poda, Sem. de campaña y Condición delante de kg, t/ha y kg/Plt, como en el Excel de
// presupuesto (hoja «Histórico Cosecha»). La poda sale del presupuesto (campañas que lo traen); con el Excel de referencia cargado («Carga de Datos»,
// «Detalle del Excel») salen también las de campañas anteriores y «Sem. de campaña» (que el dashboard no calcula), y los kg que no cuadran con los del Excel
// se marcan en rojo. Nunca se inventa: lo que no hay se ve «—».
const PROD_EXPAND_KEY = "acp_dashboard_prodexpand_v1";
let PROD_EXPAND = new Set();
try {
  (JSON.parse(localStorage.getItem(PROD_EXPAND_KEY) || "[]") || []).forEach(
    (c) => PROD_EXPAND.add(String(c)),
  );
} catch {
  /* sin guardar: todo contraído */
}
const prodExpanded = (c) => PROD_EXPAND.has(String(c));
const prodExtraBlank = (c) =>
  prodExpanded(c) ? "<td></td><td></td><td></td>" : "";
function prodExpandSave() {
  try {
    localStorage.setItem(PROD_EXPAND_KEY, JSON.stringify([...PROD_EXPAND]));
  } catch {
    /* opcional */
  }
}
let _xdetStats = { cells: 0, bad: 0 };
let _xdetUsed = new Set(); // llaves del Excel que ya se emparejaron con una celda de la matriz (el resto es «solo en el Excel»)

// Detalle del Excel de presupuesto (F-PYA, hoja «Histórico Cosecha»): solo en memoria; datosBD.js lo llena con lo que trae la base (detalle_excel) al abrir la página.
const XDET = { fileName: null, savedAt: null, rows: [], index: new Map() };
const xdetMod = (m) =>
  String(m ?? "")
    .trim()
    .toLowerCase(); // «13.1» sigue siendo «13.1» (clean() le quitaría el punto)
const xdetKey = (empresa, module, variety, campaign) =>
  [
    String(empresa || "")
      .trim()
      .toUpperCase(),
    xdetMod(module),
    clean(variety),
    campaign,
  ].join("|");
function xdetSet(rows, fileName, savedAt) {
  XDET.rows = rows;
  XDET.fileName = fileName || null;
  XDET.savedAt = savedAt || null;
  // El Excel puede traer el mismo módulo y variedad en varias filas (p. ej. QALI Q3 Sekoya Pop, de varios lotes): igual que la matriz del dashboard, sus kg se
  // suman (poda, Sem. de campaña y Condición son los de la primera fila); t/ha y kg/Plt de una suma no se calculan aquí.
  XDET.index = new Map();
  rows.forEach((r) => {
    const k = xdetKey(r.empresa, r.module, r.variety, r.campaign);
    const e = XDET.index.get(k);
    if (!e) {
      XDET.index.set(k, { ...r, n: 1 });
      return;
    }
    e.kg = (e.kg ?? 0) + (r.kg ?? 0);
    e.n++;
    if (e.poda == null) e.poda = r.poda;
    if (e.semCamp == null) e.semCamp = r.semCamp;
    if (!e.cond) e.cond = r.cond;
  });
}
// El dato del Excel de un bloque y campaña. El presupuesto de algunas campañas trae el módulo entero (13, 14) y el Excel lo separa (13.1, 13.2…): sin llave
// exacta se suman los submódulos (la poda y la Sem. de campaña son las del primero).
function xdetLookup(empresa, module, variety, campaign) {
  const k = xdetKey(empresa, module, variety, campaign);
  const e = XDET.index.get(k);
  if (e) {
    _xdetUsed.add(k);
    return e;
  }
  const prefix = xdetMod(module) + ".";
  const kids = [];
  XDET.index.forEach((v, kk) => {
    if (
      v.campaign === campaign &&
      String(v.empresa).toUpperCase() ===
        String(empresa || "")
          .trim()
          .toUpperCase() &&
      clean(v.variety) === clean(variety) &&
      xdetMod(v.module).startsWith(prefix)
    )
      kids.push([kk, v]);
  });
  if (!kids.length) return null;
  kids.forEach(([kk]) => _xdetUsed.add(kk));
  return {
    ...kids[0][1],
    module,
    kg: kids.reduce((s, [, v]) => s + (v.kg ?? 0), 0),
    n: kids.length,
    agrupa: kids.map(([, v]) => v.module),
  };
}

// Una celda de la matriz abierta: Poda, Sem. de campaña y Condición (+ marca de kg que no cuadra con el Excel).
function prodDetailCells(x, c, r) {
  const d = xdetLookup(x.empresa, x.module, x.variety, c);
  const poda = d && d.poda != null ? d.poda : r.prune != null ? r.prune : null;
  const sem = d && d.semCamp != null ? d.semCamp : null;
  const condX = d && d.cond ? d.cond : null;
  const cond = condX || r.condition || "";
  const condDiff = condX && r.condition && clean(condX) !== clean(r.condition);
  let bad = false,
    tip = "";
  if (d && d.kg != null && r.kg != null) {
    _xdetStats.cells++;
    const diff = r.kg - d.kg;
    if (Math.abs(diff) > 1) {
      bad = true;
      _xdetStats.bad++;
      tip = `Excel${d.agrupa ? " (" + d.agrupa.join(" + ") + ")" : ""}: ${fmt(d.kg)} kg · dashboard: ${fmt(r.kg)} kg · diferencia ${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff))} kg`;
    }
  }
  const html = `<td>${poda != null ? "Sem " + poda : "—"}</td><td>${sem != null ? sem : "—"}</td><td${condDiff ? ` class="det-diff" title="${escapeHtml(`Excel: ${condX} · dashboard: ${r.condition}`)}"` : ""}>${escapeHtml(cond || "—")}</td>`;
  return { html, bad, tip };
}

// Aviso sobre la matriz: qué se compara y cuántos kg no cuadran (solo con campañas abiertas).
function renderProdExcelNote(m) {
  const el = $("prodExcelNote");
  if (!el) return;
  const open = m.campsCols.filter(prodExpanded);
  if (!open.length) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  if (!XDET.rows.length) {
    el.className = "prod-excel-note";
    el.textContent = `Campañas abiertas: ${open.join(", ")}. La poda sale del presupuesto (solo en las campañas que lo traen) y «Sem. de campaña» no la calcula el dashboard. Para ver los del Excel y comparar los kg, pon el Excel de presupuesto (F-PYA.001, hoja «Histórico Cosecha») en la carpeta «archivos» y reinicia el servidor: se lee de la base.`;
    return;
  }
  const onlyX = [...XDET.index.entries()]
    .filter(
      ([k, d]) =>
        open.includes(d.campaign) &&
        d.kg > 0 &&
        !_xdetUsed.has(k) &&
        !isNurseryModule(d.module) &&
        clean(d.variety) !== "variedades",
    )
    .map(([, d]) => d);
  const bad = _xdetStats.bad;
  el.className = `prod-excel-note ${bad || onlyX.length ? "warn" : "ok"}`;
  el.textContent = `Comparado con el Excel «${XDET.fileName || "cargado"}» en ${open.join(", ")}: ${bad ? `${bad} de ${_xdetStats.cells} celdas de kg no cuadran (en rojo; el globo dice el kg del Excel y la diferencia)` : `los ${_xdetStats.cells} kg comparables coinciden`}${
    onlyX.length
      ? ` · ${onlyX.length} bloque${onlyX.length === 1 ? "" : "s"} con kg solo en el Excel (${onlyX
          .slice(0, 4)
          .map(
            (d) =>
              `${d.empresa} ${d.module} ${d.variety} ${d.campaign}: ${fmt(d.kg)} kg`,
          )
          .join("; ")}${onlyX.length > 4 ? "…" : ""})`
      : ""
  }.`;
}

function renderProductivity() {
  const m = productivityModel();
  _xdetStats = { cells: 0, bad: 0 };
  _xdetUsed = new Set();
  renderProdColumns(m);
  renderProdHead(m);
  renderProdNotes(m);
  const body = prodBodyRows(m),
    subtotal = prodSubtotalRow(m),
    extraRows = prodExtraRows(m);
  if ($("prodBody")) {
    $("prodBody").innerHTML = m.rows.length
      ? body + subtotal + extraRows
      : extraRows; // sin filas de bloques, solo «Otros bloques» (si hay)
  }
  renderProdExcelNote(m);
  renderProdTitle(m);
  // Las columnas van de más antigua a más reciente; con "Todas" seleccionado, la campaña
  // actual real puede quedar en medio (no al final, que ahí están las proyecciones futuras)
  // — se desliza hasta la columna marcada "current" en vez de siempre ir al borde derecho.
  setTimeout(scrollProdToCurrent, 0);
}

// Columnas de la tabla: ancho fijo solo en la ventana ampliada.
function renderProdColumns(m) {
  const { campsCols } = m;
  // Solo en la VENTANA ampliada: columnas de ancho FIJO (colgroup). Con más campañas la tabla se alarga y se desplaza de costado (la barra queda abajo);
  // con pocas, parte del espacio que sobra se reparte entre las columnas de las campañas, con tope (las de la izquierda quedan fijas para que sigan pegadas).
  // En el recuadro de la pantalla no hay colgroup ni ancho: la tabla se acomoda al ancho como siempre.
  if ($("prodCols") && $("prodMatrix")) {
    const tbl = $("prodMatrix"),
      wrap = tbl.closest(".prod-matrix-wrap");
    if (tbl.closest(".zoom-body") && wrap) {
      const fixed = [84, 68, 130, m.rows.some((r) => r.mixed) ? 170 : 116, 76],
        camp = [104, 72, 80, 60];
      const widthsOf = (c) => (prodExpanded(c) ? [66, 92, 100, ...camp] : camp); // desglosada: Poda, Sem. de campaña y Condición delante
      const fixedSum = fixed.reduce((x, y) => x + y, 0),
        campSum = campsCols.reduce(
          (s, c) => s + widthsOf(c).reduce((x, y) => x + y, 0),
          0,
        );
      const k = campsCols.length
        ? Math.min(
            1.35,
            Math.max(1, (wrap.clientWidth - 2 - fixedSum) / campSum),
          )
        : 1; // el sobrante se reparte, con tope: pocas campañas no se ven desproporcionadas
      $("prodCols").innerHTML = [
        ...fixed,
        ...campsCols.flatMap((c) => widthsOf(c).map((w) => w * k)),
      ]
        .map((w) => `<col style="width:${w.toFixed(1)}px">`)
        .join("");
      tbl.style.width = (fixedSum + campSum * k).toFixed(1) + "px";
    } else {
      $("prodCols").innerHTML = "";
      tbl.style.width = "";
    }
  }
}

// Encabezado de dos filas: las columnas fijas, una columna por campaña (con su «+» para desglosarla) y kg, t/ha, kg/Plt y Edad de cada una.
function renderProdHead(m) {
  const { campsCols, realCurrent, currentLabel } = m;
  const top1 = campsCols
    .map(
      (c) =>
        `<th colspan="${prodExpanded(c) ? 7 : 4}" class="${FENOMENO[c] ? "niño" : c === realCurrent ? "current" : ""}">${FENOMENO[c] ? "<div>" + FENOMENO[c] + "</div>" : ""}${c} <button type="button" class="prod-exp" data-exp="${c}" aria-expanded="${prodExpanded(c) ? "true" : "false"}" title="${prodExpanded(c) ? "Contraer " + c : "Desglosar " + c + ": Poda, Sem. de campaña y Condición, como en el Excel"}">${prodExpanded(c) ? "−" : "+"}</button></th>`,
    )
    .join("");

  if ($("prodHead")) {
    $("prodHead").innerHTML = `<tr>
      <th rowspan="2" class="sticky1">Empresa</th>
      <th rowspan="2" class="sticky2">Módulo</th>
      <th rowspan="2" class="sticky3">Variedad</th>
      <th rowspan="2" class="sticky4">Condición</th>
      <th rowspan="2" class="hahead">ha<br>${currentLabel}</th>
      ${top1}
    </tr><tr>
      ${campsCols.map((c) => `${prodExpanded(c) ? '<th>Poda</th><th title="Semanas de la campaña del bloque, tal como las trae el Excel de presupuesto (hoja Histórico Cosecha). El dashboard no las calcula.">Sem. de campaña</th><th>Condición</th>' : ""}<th>kg</th><th>t/ha</th><th>kg/Plt</th><th title="Años de la planta al ${sowingStartLabel(c)} (inicio de la campaña ${c}). Las fechas salen del archivo de fechas de siembra de «Carga de Datos».">Edad</th>`).join("")}
    </tr>`;
  }
}

const prodCondKind = (c) =>
  ({ convencional: "conv", organico: "org" })[clean(c)] || "";

// Avisos de arriba de la tabla: kg que dejan fuera los filtros de Condición y Breeder, y la leyenda de colores de los bloques que cambian de condición.
function renderProdNotes(m) {
  if ($("prodOtrosNote")) {
    $("prodOtrosNote").hidden = !(m.othersExcludedKg > 0);
    $("prodOtrosNote").textContent =
      m.othersExcludedKg > 0
        ? `ℹ Con un filtro de Condición o Breeder no entran los bloques que solo están en el histórico de cosecha ni las filas «Otros bloques del histórico» y TOTAL finca: esos bloques (${fmt(m.othersExcludedKg)} kg en las campañas mostradas) no están en el presupuesto y no tienen condición ni breeder conocidos.`
        : "";
  }
  if ($("prodCondLegend"))
    $("prodCondLegend").hidden = !m.rows.some((r) => r.mixed); // la leyenda solo sale si hay bloques que cambian de condición
}

// Las cuatro columnas de cada campaña (y las tres del desglose «+») de una fila del cuerpo.
function prodRowCells(row, campsCols) {
  const x = row.x;
  return campsCols
    .map((c, i) => {
      const r = row.cells[i];
      if (!r) return prodExtraBlank(c) + "<td></td><td></td><td></td><td></td>";
      const age = row.ages[i];
      const kgPltCell =
        r.kg_plant == null
          ? ""
          : r.kg_plant_estimated
            ? `<span class="est-val" title="${yieldEstimateTooltip({ campaign: c, variety: x.variety }, { sourceCampaign: r.kg_plant_source, averagedOver: r.kg_plant_averaged_over })}">${Number(r.kg_plant).toFixed(2)}*</span>`
            : Number(r.kg_plant).toFixed(2);
      // En un bloque que cambia de condición, las 4 columnas de cada campaña llevan el color de su condición (azul Convencional, naranja
      // Orgánico): borde superior en todas y fondo en kg y Edad. Y el kg dice la condición en su globo.
      const cs = row.mixed ? prodCondKind(r.condition) : "";
      const csCls = cs ? ` cs-${cs}` : "";
      const kgTip = [
        r.histOnly
          ? "Del histórico de cosecha (archivo BI): bloque que no está en el presupuesto"
          : r.fromHistory
            ? "Del histórico de cosecha (archivo BI)"
            : "",
        row.mixed ? `Condición en ${c}: ${r.condition || "—"}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const kgAttr =
        (cs ? ` class="cc-${cs}${csCls}"` : "") +
        (kgTip ? ` title="${escapeHtml(kgTip)}"` : "");
      const ageAttr =
        (cs ? ` class="cc-${cs}${csCls}"` : "") +
        (age && age.title ? ` title="${escapeHtml(age.title)}"` : "");
      const dx = prodExpanded(c)
        ? prodDetailCells(x, c, r)
        : { html: "", bad: false, tip: "" };
      const kgAttrX = dx.bad
        ? (kgAttr.includes('class="')
            ? kgAttr.replace('class="', 'class="kg-diff ')
            : ' class="kg-diff"' + kgAttr
          ).replace(/ title="[^"]*"/, "") +
          ` title="${escapeHtml(dx.tip + (kgTip ? " · " + kgTip : ""))}"`
        : kgAttr;
      return `${dx.html}<td${kgAttrX}>${r.kg == null ? "" : fmt(r.kg)}</td><td${cs ? ` class="${csCls.trim()}"` : ""}>${r.t_ha == null ? "" : f1(r.t_ha)}</td><td${cs ? ` class="${csCls.trim()}"` : ""}>${kgPltCell}</td><td${ageAttr}>${age ? age.text : ""}</td>`;
    })
    .join("");
}

// Una fila por bloque; la primera no vigente y la primera sin datos llevan una línea que separa los grupos.
function prodBodyRows(m) {
  const { campsCols } = m;
  let splitDone = false,
    splitNoData = false;
  return m.rows
    .map((row) => {
      const x = row.x;
      const n = (v) => (v == null || v === "" ? "" : fmt(v));
      let trCls = "";
      if (row.noData) {
        trCls = ` class="no-data${splitNoData ? "" : " vig-split"}"`;
        splitNoData = true;
      } else if (m.vig.on && !row.vigente) {
        trCls = ` class="not-vig${splitDone ? "" : " vig-split"}"`;
        splitDone = true;
      }
      const cc = prodRowCells(row, campsCols);
      return `<tr${trCls}>
      <td class="sticky1">${escapeHtml(x.empresa)}</td>
      <td class="sticky2">${escapeHtml(x.module)}</td>
      <td class="sticky3"${x.histOnly ? ' title="Bloque que solo está en el histórico de cosecha (ya no está en el presupuesto): sin Condición, Breeder ni hectáreas actuales."' : ""}>${escapeHtml(x.variety)}</td>
      <td class="sticky4${row.mixed ? " cond-cell" : ""}">${row.mixed ? row.runs.map((rn) => `<span class="cchip ${prodCondKind(rn.condition)}">${escapeHtml(rn.condition || "—")} <b>${escapeHtml(rn.range)}</b></span>`).join("") : escapeHtml(row.condText)}</td>
      <td>${x.histOnly ? "" : n(row.ha)}</td>
      ${cc}
    </tr>`;
    })
    .join("");
}

// Fila ACUMULADO.
function prodSubtotalRow(m) {
  const { campsCols, currentLabel } = m;
  return `<tr class="subtotal">
    <td class="sticky1">ACUMULADO</td>
    <td class="sticky2"></td>
    <td class="sticky3"></td>
    <td class="sticky4"></td>
    <td title="${m.haSin > 0 && m.realCurrent ? `Hectáreas de los bloques con kg en ${currentLabel}. No incluye ${fmt(m.haSin)} ha de bloques sin kg en esa campaña (los que aún no producen).` : "Hectáreas de los bloques de la tabla"}">${fmt(m.haProd)}</td>
    ${m.sub
      .map((t, i) => {
        const ex = prodExtraBlank(campsCols[i]);
        if (!t.has) return ex + "<td></td><td></td><td></td><td></td>";
        const cell = (value, text, sin, what) => {
          if (value == null) return "<td></td>";
          return sin
            ? `<td><span class="est-val" title="No incluye ${sin} bloque${sin === 1 ? "" : "s"} con kg pero sin ${what}">${text}*</span></td>`
            : `<td>${text}</td>`;
        };
        const kgNote = t.hist
          ? "Total kg de la columna: suma de las filas de la tabla (presupuesto y bloques del histórico de cosecha). Los bloques de vivero, test e incubadora están en «Otros bloques del histórico» y la suma de las dos filas, en TOTAL"
          : "Total kg de la columna";
        return (
          ex +
          `<td title="${kgNote}">${fmt(t.kg)}${t.hist ? "*" : ""}</td>${cell(t.tha, t.tha == null ? "" : f1(t.tha), t.sinHa, "hectáreas")}${cell(t.kpl, t.kpl == null ? "" : t.kpl.toFixed(2), t.sinPl, "plantas registradas")}<td></td>`
        );
      })
      .join("")}
  </tr>`;
}

// Solo con histórico cargado: «Otros bloques del histórico» (kg de los bloques de vivero, test e incubadora que no están en el presupuesto) y TOTAL (= ACUMULADO + otros).
function prodExtraRows(m) {
  const { campsCols } = m;
  let extraRows = "";
  if (m.others.some(Boolean)) {
    const ratio = (v, text, sin, what) =>
      v == null
        ? "<td></td>"
        : sin
          ? `<td title="No incluye ${sin} bloque${sin === 1 ? "" : "s"} con kg pero sin ${what}">${text}*</td>`
          : `<td>${text}</td>`;
    const cellsOf = (list, titleOf) =>
      list
        .map(
          (t, i) =>
            prodExtraBlank(campsCols[i]) +
            (t
              ? `<td${titleOf ? ` title="${titleOf(t)}"` : ""}>${fmt(t.kg)}</td>${ratio(t.tha, t.tha == null ? "" : f1(t.tha), t.sinHa, "hectáreas")}${ratio(t.kpl, t.kpl == null ? "" : t.kpl.toFixed(2), t.sinPl, "plantas registradas")}<td></td>`
              : "<td></td><td></td><td></td><td></td>"),
        )
        .join("");
    extraRows = `<tr class="subtotal sub-otros" title="Bloques de vivero, test e incubadora del histórico de cosecha, que no están en el presupuesto. Solo en campañas anteriores al presupuesto.">
      <td class="sticky1">Otros bloques</td><td class="sticky2"></td><td class="sticky3">del histórico</td><td class="sticky4"></td><td></td>
      ${cellsOf(m.others, (t) => `${t.n} módulo${t.n === 1 ? "" : "s"}-variedad que no están en el presupuesto`)}
    </tr><tr class="subtotal sub-total" title="ACUMULADO + otros bloques del histórico: el total de la finca en esa campaña.">
      <td class="sticky1">TOTAL</td><td class="sticky2"></td><td class="sticky3">finca</td><td class="sticky4"></td><td></td>
      ${cellsOf(m.total, null)}
    </tr>`;
  }
  return extraRows;
}

// Globo del título: qué es «vigente» y cómo se ordena.
function renderProdTitle(m) {
  if ($("prodTitle")) {
    $("prodTitle").title = m.vig.cur
      ? `Orden: arriba los bloques vigentes (con kg en la campaña actual ${m.vig.cur}${m.vig.prev ? ` o en la anterior ${m.vig.prev}` : ""}: ${m.vig.n} de ${m.rows.length} filas); el resto se atenúa y, al final, en gris, las filas sin ningún dato en las campañas mostradas. No se quita ninguna fila: los kg y el ACUMULADO no cambian.`
      : "Sin presupuesto cargado.";
  }
}

function scrollProdToCurrent() {
  const wrap = document.querySelector(".prod-matrix-wrap");
  if (!wrap) return;
  const currentTh = document.querySelector("#prodHead th.current");
  const haTh = document.querySelector("#prodHead th.hahead");
  const stickyEdge = haTh
    ? haTh.offsetLeft + haTh.offsetWidth
    : 460;
  wrap.scrollLeft = currentTh
    ? Math.max(0, currentTh.offsetLeft - stickyEdge)
    : wrap.scrollWidth;
}

// Sparkline real (ECharts) para reemplazar los SVG decorativos con coordenadas inventadas
// que había antes — estos sí grafican la tendencia real campaña por campaña.
function renderSparkline(containerId, data, color, highlightIndex) {
  const chart = getChartInstance(containerId);
  if (!chart) return;
  if (!data.length || data.every((v) => v == null)) {
    chart.setOption(
      { xAxis: { show: false }, yAxis: { show: false }, series: [] },
      true,
    );
    return;
  }
  chart.setOption(
    {
      backgroundColor: "transparent",
      grid: { left: 2, right: 2, top: 4, bottom: 2 },
      xAxis: {
        type: "category",
        show: false,
        data: data.map((_, i) => i),
        boundaryGap: false,
      },
      yAxis: { type: "value", show: false, scale: true },
      tooltip: { show: false },
      series: [
        {
          type: "line",
          data,
          smooth: true,
          showSymbol: true,
          symbolSize: (v, params) =>
            params.dataIndex === highlightIndex ? 5 : 0,
          lineStyle: { width: 1.6, color },
          itemStyle: { color },
          areaStyle: { color: hexToRgba(color, 0.12) },
        },
      ],
      animation: false,
    },
    true,
  );
}

// Serie por campaña (ascendente, para lectura izquierda→derecha) de una métrica agregada,
// usada tanto para los sparklines como para ubicar la campaña seleccionada dentro de ellos.
function historyMetricByCampaign(rows, campsAsc, metric) {
  return campsAsc.map((c) => {
    const rs = rows.filter((r) => r.campaign === c);
    if (!rs.length) return null;
    if (metric === "kg") return rs.reduce((a, r) => a + (+r.kg || 0), 0);
    if (metric === "tha") return productivityTotals(rs).tha; // total ÷ ha, igual que el ACUMULADO de la matriz
    if (metric === "kgplt") return productivityTotals(rs).kpl; // total ÷ plantas
    return null;
  });
}

function renderHistoryKpis() {
  // Presupuesto + histórico de las campañas que el presupuesto no trae (las mismas filas de la matriz): así los indicadores y su selector de campaña
  // incluyen también las campañas anteriores, y funcionan con solo el histórico cargado.
  const all = productivityRowsWithHistory();
  const campsDesc = uniq(all.map((r) => r.campaign)).sort(
    (a, b) => campaignOrder(b) - campaignOrder(a),
  );
  const campsAsc = [...campsDesc].reverse();

  // Selector "Mostrando": Todas las campañas (comportamiento de antes) o una específica.
  // Por defecto (solo la primera vez que hay campañas reales) se preselecciona la campaña
  // REAL de hoy (no la de etiqueta más alta, que puede ser una proyección a futuro); si el
  // usuario la cambia después (incluso a "Todas"), se respeta.
  const sel = $("hKpiCampaign");
  if (sel) {
    const old = sel.value;
    sel.innerHTML =
      '<option value="">Todas las campañas</option>' +
      campsAsc.map((c) => `<option>${c}</option>`).join("");
    if (campsDesc.map(String).includes(old)) {
      sel.value = old;
    } else if (!sel.dataset.defaulted && campsDesc.length) {
      sel.value = closestAvailableCampaign(campsDesc, currentCampaignLabel());
      sel.dataset.defaulted = "1";
    }
  }
  const selected = sel?.value || "";
  const p = selected ? all.filter((r) => r.campaign === selected) : all;

  // Mismo cálculo que el ACUMULADO de la matriz (total ÷ ha y total ÷ plantas), no un promedio simple de bloques.
  const pt = productivityTotals(p);
  const total = pt.kg;
  const avgTha = pt.tha;
  const avgKgPlt = pt.kpl;
  const noteOf = (n, what) =>
    n
      ? `No incluye ${n} bloque${n === 1 ? "" : "s"} con kg pero sin ${what}`
      : "";
  if ($("hkTHa"))
    $("hkTHa").closest(".metric-card").title = noteOf(pt.sinHa, "hectáreas");
  if ($("hkKgPlt"))
    $("hkKgPlt").closest(".metric-card").title = noteOf(
      pt.sinPl,
      "plantas registradas",
    );

  // Mismo criterio que Escenarios y el resto de Histórico: los totales se muestran en kg.
  if ($("hkTotal")) $("hkTotal").textContent = total ? fmt(total) : "—";
  if ($("hkTHa")) $("hkTHa").textContent = avgTha != null ? f1(avgTha) : "—";
  if ($("hkKgPlt"))
    $("hkKgPlt").textContent = avgKgPlt != null ? avgKgPlt.toFixed(2) : "—";

  const hi = selected ? campsAsc.indexOf(selected) : campsAsc.length - 1;
  renderSparkline(
    "hkTotalSpark",
    historyMetricByCampaign(all, campsAsc, "kg"),
    "#1fab69",
    hi,
  );
  renderSparkline(
    "hkTHaSpark",
    historyMetricByCampaign(all, campsAsc, "tha"),
    "#1fab69",
    hi,
  );
  renderSparkline(
    "hkKgPltSpark",
    historyMetricByCampaign(all, campsAsc, "kgplt"),
    "#1fab69",
    hi,
  );

  // Crecimiento: la campaña que se está mostrando vs la inmediata anterior (si es "Todas",
  // se usa la campaña REAL de hoy — no la de etiqueta más alta, que puede ser proyección).
  // La comparación mira TODAS las campañas (con los demás filtros): el filtro de Campaña deja una sola y no habría contra qué comparar.
  const perfRows = historyPerformanceRows();
  const perfCampsDesc = uniq(perfRows.map((r) => r.campaign)).sort(
    (a, b) => campaignOrder(b) - campaignOrder(a),
  );
  const focusCampaign =
    selected || closestAvailableCampaign(perfCampsDesc, currentCampaignLabel());
  const focusIdx = perfCampsDesc.indexOf(focusCampaign);
  const prevCampaign =
    focusIdx > -1 && focusIdx + 1 < perfCampsDesc.length
      ? perfCampsDesc[focusIdx + 1]
      : null;

  if (focusCampaign && prevCampaign) {
    const totalFocus = perfRows
      .filter((r) => r.campaign === focusCampaign)
      .reduce((a, r) => a + (+r.kg || 0), 0);
    const totalPrev = perfRows
      .filter((r) => r.campaign === prevCampaign)
      .reduce((a, r) => a + (+r.kg || 0), 0);
    const variation = totalPrev ? 100 * (totalFocus / totalPrev - 1) : null;
    if ($("hkVar"))
      $("hkVar").textContent =
        variation != null
          ? `${variation >= 0 ? "+" : ""}${variation.toFixed(1)}%`
          : "—";
    if ($("hkVarLabel"))
      $("hkVarLabel").textContent =
        `Crecimiento ${focusCampaign} vs ${prevCampaign}`;
    renderSparkline(
      "hkVarSpark",
      [totalPrev, totalFocus],
      variation >= 0 ? "#1fab69" : "#e83737",
      1,
    );
  } else {
    if ($("hkVar")) $("hkVar").textContent = "—";
    if ($("hkVarLabel"))
      $("hkVarLabel").textContent = "Crecimiento vs campaña anterior";
    renderSparkline("hkVarSpark", [], "#1fab69", null);
  }
}

// Desempeño por campaña (Histórico): kg, kg por planta o t/ha de TODAS las campañas (las cosechadas del histórico, la en curso y las proyecciones
// del presupuesto), con los filtros de la pantalla menos el de Campaña (para poder comparar contra las anteriores y las posteriores). Es el
// cociente de totales de productivityTotals (kg ÷ plantas, toneladas ÷ ha), igual que el acumulado de la matriz y las tarjetas de arriba.
const HPERF_KEY = "acp_dashboard_histperf_v1";
const HPERF_METRICS = {
  kg: { unit: "kg", dec: 0 },
  kgplt: { unit: "kg/planta", dec: 2 },
  tha: { unit: "t/ha", dec: 1 },
};
const HPERF_COLORS = { past: "#8fbcae", current: "#0b5a4b", future: "#f2b36b" };
let _hPerfMetric = "kg";
try {
  const v = localStorage.getItem(HPERF_KEY);
  if (HPERF_METRICS[v]) _hPerfMetric = v;
} catch {
  /* sin almacenamiento: kg */
}

function historyPerformanceRows() {
  const f = (rs) =>
    filterRows(rs, HISTORICO_PRODUCTIVITY_FILTER_FIELDS, (r) =>
      historySectorAccept(r.empresa, r.module, r.variety),
    );
  return [
    ...f(DATA.histProductivity || []).map(yieldStoredRowOwn),
    ...f(historyBlockRows()),
  ];
}

function renderHistoryPerformance() {
  if (!$("histPerfChart")) return;
  document.querySelectorAll("[data-histperf]").forEach((b) => {
    const on = b.dataset.histperf === _hPerfMetric;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const rs = historyPerformanceRows();
  const camps = uniq(rs.map((r) => r.campaign)).sort(
    (a, b) => campaignOrder(a) - campaignOrder(b),
  );
  const cur = currentCampaignLabel(),
    curOrd = campaignOrder(cur);
  const m = HPERF_METRICS[_hPerfMetric];
  const val = (c) => {
    const t = productivityTotals(rs.filter((r) => r.campaign === c));
    return _hPerfMetric === "kg"
      ? t.kg || null
      : _hPerfMetric === "tha"
        ? t.tha
        : t.kpl;
  };
  const data = camps.map((c) => {
    const v = val(c);
    if (v == null) return null;
    const o = campaignOrder(c);
    return {
      value: v,
      itemStyle: {
        color:
          o < curOrd
            ? HPERF_COLORS.past
            : o === curOrd
              ? HPERF_COLORS.current
              : HPERF_COLORS.future,
      },
    };
  });
  const label = {
    show: true,
    position: "top",
    fontSize: Math.round(10 * fontScale()),
    color: "#26344a",
    formatter: (p) =>
      p.value == null
        ? ""
        : _hPerfMetric === "kg"
          ? `${(p.value / 1e6).toFixed(1)} M`
          : Number(p.value).toFixed(m.dec),
  };
  renderDynamicChart("histPerfChart", {
    xBold: true,
    type: "bar",
    categories: camps.map((c) => (c === cur ? `${c}\nactual` : c)),
    series: [
      {
        name: { kg: "Kg", kgplt: "Kg por planta", tha: "t/ha" }[_hPerfMetric],
        data,
        barMaxWidth: 40,
        label,
      },
    ],
    yAxisLabel: m.unit,
    unit: m.unit,
    decimals: m.dec,
    legend: false,
    emptyText:
      "Aún no hay presupuesto ni histórico cargados para ver el desempeño por campaña.",
  });
}

// Módulos que NO están en el arranque y se descargan la primera vez que hacen falta (cada uno se carga una sola vez; `after` los arranca):
//  - historicoGraficos.js: gráficos de campaña de Histórico (pestañas «Visión ejecutiva» y «Diagnóstico semanal»); se descarga al primer renderHistory.
//  - ganttPantalla.js: pantalla «Gantt de Poda» suelta (hoy oculta del menú: atributo `hidden` en su botón).
// Si cambias el archivo, sube también el `?v=` de su línea de aquí abajo.
const _lazyScripts = new Map();
function loadLazyScript(src, after) {
  if (!_lazyScripts.has(src)) {
    _lazyScripts.set(
      src,
      new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = src;
        el.onload = () => {
          if (after) after();
          resolve();
        };
        el.onerror = () => {
          _lazyScripts.delete(src);
          el.remove();
          reject(new Error("No se pudo cargar " + src.split("?")[0]));
        };
        document.head.appendChild(el);
      }),
    );
  }
  return _lazyScripts.get(src);
}
const loadHistoricoGraficos = () =>
  loadLazyScript("historicoGraficos.js?v=15", () => initHistoricoGraficos());
const loadGanttPantalla = () =>
  loadLazyScript("ganttPantalla.js?v=2", () => initGanttPantalla());

function renderHistory() {
  historyFilters();
  renderHistoryKpis();
  renderHistoryPerformance();
  renderProductivity();
  // Gráficos de campaña (historicoGraficos.js): viven en las pestañas de la pantalla (index.html); se cargan y dibujan solos. historicoVista.js repinta lo demás.
  loadHistoricoGraficos()
    .then(() => hgRenderBlock())
    .catch((e) => console.warn(e.message)); // hgRenderBlock aún no existe hasta que cargue el archivo
}

// 8. LECTURA DE EXCEL (ZIP/XML) SIN LIBRERÍAS EXTERNAS
async function unzipEntries(buffer) {
  // Implementación mínima de lectura ZIP (store/deflate) usando DecompressionStream nativo.
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const entries = {};

  // Busca el End Of Central Directory (EOCD) desde el final.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0)
    throw new Error("Archivo no reconocido como .xlsx (ZIP inválido).");

  const total = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);

  for (let i = 0; i < total; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(offset + 46, offset + 46 + nameLen),
    );

    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      entries[name] = raw;
    } else if (method === 8) {
      const ds = new DecompressionStream("deflate-raw");
      const stream = new Blob([raw]).stream().pipeThrough(ds);
      entries[name] = new Uint8Array(await new Response(stream).arrayBuffer());
    }

    offset += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function xmlText(bytes) {
  return new TextDecoder("utf-8").decode(bytes);
}

function colLettersToIndex(letters) {
  let col = 0;
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
  return col - 1;
}

function colIndexToLetters(idx) {
  let s = "",
    n = idx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseCellRef(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref || "");
  if (!m) return null;
  return { col: colLettersToIndex(m[1]), row: +m[2] - 1 };
}

function parseRangeRef(ref) {
  const [a, b] = String(ref || "").split(":");
  const p1 = parseCellRef(a);
  const p2 = parseCellRef(b || a);
  if (!p1 || !p2) return null;
  return {
    r0: Math.min(p1.row, p2.row),
    c0: Math.min(p1.col, p2.col),
    r1: Math.max(p1.row, p2.row),
    c1: Math.max(p1.col, p2.col),
  };
}

function joinZipPath(target) {
  target = String(target || "").replace(/^\/?/, "");
  if (target.startsWith("xl/")) return target;
  return "xl/" + target.replace(/^(\.\.\/)+/, "");
}

function parseSheetGridXml(bytes, shared) {
  const doc = new DOMParser().parseFromString(
    xmlText(bytes),
    "application/xml",
  );
  const grid = [];
  doc.querySelectorAll("sheetData row").forEach((rowEl) => {
    const rAttr = rowEl.getAttribute("r");
    const rIdx = rAttr ? +rAttr - 1 : grid.length;
    const arr = grid[rIdx] || (grid[rIdx] = []);
    rowEl.querySelectorAll("c").forEach((c) => {
      const pos = parseCellRef(c.getAttribute("r"));
      if (!pos) return;
      let v = c.querySelector("v")?.textContent ?? "";
      const t = c.getAttribute("t");
      if (t === "s" && v !== "") v = shared[+v] ?? "";
      else if (t === "inlineStr") v = c.textContent || "";
      else if (t === "b") v = v === "1";
      else if (t !== "str" && v !== "" && !isNaN(+v)) v = +v; // t="str": texto de una fórmula, se conserva ("012" no pasa a 12)
      arr[pos.col] = v;
    });
  });
  return grid;
}

function parseWorkbookMeta(entries) {
  const parser = new DOMParser();
  const shared = [];
  if (entries["xl/sharedStrings.xml"]) {
    parser
      .parseFromString(
        xmlText(entries["xl/sharedStrings.xml"]),
        "application/xml",
      )
      .querySelectorAll("si")
      .forEach((si) => shared.push(si.textContent || ""));
  }

  const wb = parser.parseFromString(
    xmlText(entries["xl/workbook.xml"]),
    "application/xml",
  );
  const rel = parser.parseFromString(
    xmlText(entries["xl/_rels/workbook.xml.rels"]),
    "application/xml",
  );
  const rmap = {};
  rel.querySelectorAll("Relationship").forEach((x) => {
    rmap[x.getAttribute("Id")] = x.getAttribute("Target");
  });

  const sheets = {};
  wb.querySelectorAll("sheet").forEach((s) => {
    const name = s.getAttribute("name");
    const rid =
      s.getAttribute("r:id") ||
      s.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "id",
      );
    const target = rmap[rid];
    if (name && target) sheets[name] = joinZipPath(target);
  });

  return { shared, sheets };
}

function tableToObjects(grid, ref) {
  const range = parseRangeRef(ref);
  if (!range) return [];
  const { r0, c0, r1, c1 } = range;
  const header = [];
  for (let c = c0; c <= c1; c++)
    header.push(norm((grid[r0] || [])[c]) || "COL_" + (c - c0 + 1));

  const out = [];
  for (let r = r0 + 1; r <= r1; r++) {
    const rowArr = grid[r] || [];
    const hasData = header.some(
      (h, i) => rowArr[c0 + i] !== undefined && rowArr[c0 + i] !== "",
    );
    if (!hasData) continue;
    const o = {};
    header.forEach((h, i) => {
      o[h] = rowArr[c0 + i] ?? null;
    });
    out.push(o);
  }
  return out;
}

// Número de serie de Excel (días desde 1899-12-30) -> 'YYYY-MM-DD'. La hora se ignora. Un serial menor a
// ~2000-01-01 no es una fecha real (es un 0 o un número de semana): devuelve null, nunca una fecha inventada.
function excelSerialToIso(n) {
  if (typeof n !== "number" || !(n >= 36526 && n < 80000)) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000)
    .toISOString()
    .slice(0, 10);
}

function normalizeCampaignLabel(raw) {
  const m = String(raw || "").match(/(\d{2})\s*\/\s*(\d{2})/);
  return m ? `${m[1]}/${m[2]}` : norm(raw);
}

// "Tiempos" (Fundo, Variedad, Sem_Poda -> Semanas_de_Formación / Semanas_de_Cosecha).
// El "Fundo" viene con mayúsculas inconsistentes entre hojas (ACP/Qali vs ACP/QALI en
// otras), por eso se normaliza a mayúsculas en la clave.
function buildTiemposLookup(tiemposRows) {
  const lookup = {};
  tiemposRows.forEach((o) => {
    const fundo = norm(pick(o, ["Fundo"]));
    const variedad = norm(pick(o, ["Variedad"]));
    const poda = num(pick(o, ["Sem_Poda", "Semana de poda", "Poda"]));
    if (!fundo || !variedad || poda == null) return;
    const tiempoFormacion = num(
      pick(o, [
        "Semanas_de_Formación",
        "Semanas de Formación",
        "Tiempo de Formación",
      ]),
    );
    const semanasCosecha = num(
      pick(o, ["Semanas_de_Cosecha", "Semanas de Cosecha"]),
    );
    lookup[[fundo.toUpperCase(), variedad, poda].join("|")] = {
      tiempo_formacion: tiempoFormacion,
      semanas_cosecha: semanasCosecha,
    };
  });
  return lookup;
}

// "Curva_Proyectada" (Variedad, Curva, Item, Sector, Sem_Poda, Fundo). "Item" es la semana
// relativa desde el inicio de cosecha (1..N) y "Curva" ya viene normalizada (suma ~1 por
// grupo Variedad+Sem_Poda+Fundo). Las filas con "Sector" lleno (hoy solo "Test block") NO se
// descartan: cuando una variedad solo trae curva con Sector (caso Test Block), esa es su curva
// real y se usa; pero si el mismo Variedad+Fundo+Poda ya tiene una curva general (Sector vacío),
// manda la general y la del Sector se ignora (así nunca se mezclan dos curvas). Si un mismo grupo
// trajera varios Sectores distintos tampoco se mezclan: queda sin curva y se avisa como siempre.
// `info.sector` (opcional) recibe qué grupos usaron una curva con Sector, para mostrarlo en el
// aviso de calidad de datos.
function buildCurveTableFromForecastRows(curveRows, info) {
  const table = {};
  const sectorGroups = new Map();
  curveRows.forEach((o) => {
    const sector = norm(pick(o, ["Sector"]));
    const fundo = norm(pick(o, ["Fundo"]));
    const variedad = norm(pick(o, ["Variedad"]));
    const poda = pick(o, ["Sem_Poda"]);
    const item = num(pick(o, ["Item"]));
    const curva = num(pick(o, ["Curva"]));
    if (!fundo || !variedad || poda == null || item == null || curva == null)
      return;

    const key = fundoVariedadKey(fundo, variedad);
    const podaKey = String(poda);
    const itemKey = String(Math.round(item));
    if (sector) {
      const gk = key + "|" + podaKey;
      if (!sectorGroups.has(gk))
        sectorGroups.set(gk, {
          key,
          podaKey,
          fundo,
          variedad,
          sectors: new Set(),
          pts: {},
        });
      const sg = sectorGroups.get(gk);
      sg.sectors.add(sector);
      sg.pts[itemKey] = curva;
      return;
    }
    if (!table[key]) table[key] = {};
    if (!table[key][podaKey]) table[key][podaKey] = {};
    table[key][podaKey][itemKey] = curva;
  });

  const usadas = new Map();
  sectorGroups.forEach((sg) => {
    if (table[sg.key] && table[sg.key][sg.podaKey]) return;
    if (sg.sectors.size !== 1) return;
    if (!table[sg.key]) table[sg.key] = {};
    table[sg.key][sg.podaKey] = sg.pts;
    const label = `${sg.variedad} (${sg.fundo})`;
    if (!usadas.has(label))
      usadas.set(label, { sector: [...sg.sectors][0], podas: [] });
    usadas.get(label).podas.push(Number(sg.podaKey));
  });
  if (info) {
    info.sector = [...usadas.entries()].map(
      ([label, u]) =>
        `${label} sem. ${u.podas.sort((a, b) => a - b).join(", ")} — curva tomada de las filas con Sector «${u.sector}» (es la única que trae el Excel para esa variedad)`,
    );
  }
  return table;
}

// "Curvas en ejecución" (hoja OPCIONAL): % de cosecha por semana de cada Año + Módulo + Variedad, la curva REAL ejecutada (cada
// fila suma 1). El «Forecast vs Wish List» reparte con ella los kg de las campañas que la tienen (hoy 25/26 y 26/27) en vez de con
// la curva proyectada (Curva_Proyectada + Tiempos); por eso aquí también manda sobre la proyectada para esos bloques (ver
// buildFromProgramacion). No es Tabla de Excel: el encabezado es la fila con "Año", "Módulo" y "Variedad", y las semanas son las
// columnas de encabezado numérico (semanas ISO; la 53 se funde con la 52). Se une sin distinguir mayúsculas ni acentos («Sekoya pop»
// = «Sekoya Pop»), igual que el AVERAGEIFS del Excel, y por eso una clave repetida se promedia. No trae Fundo: el módulo lo distingue
// (Q1-Q5 son de Qali). Los % se usan tal cual (como el Excel): si una fila no suma 1 se avisa, porque cambiaría el total del bloque.
function execCurveKey(campaign, module, variety) {
  return [norm(campaign), norm(module).toLowerCase(), clean(variety)].join("|");
}

function buildExecutionCurves(grid) {
  const stats = { rows: 0, curves: 0, campaigns: [], avisos: [], error: null };
  const curves = {};
  let h = -1;
  for (let r = 0; r < Math.min(grid.length, 10); r++) {
    const ks = (grid[r] || []).map((v) => clean(v));
    if (
      ks.includes("ano") &&
      ks.includes("variedad") &&
      (ks.includes("modulo") || ks.includes("mod"))
    ) {
      h = r;
      break;
    }
  }
  if (h < 0) {
    stats.error =
      'no encontré el encabezado de la hoja (columnas "Año", "Módulo" y "Variedad")';
    return { curves, stats };
  }
  const col = {};
  const weekCols = [];
  (grid[h] || []).forEach((v, c) => {
    if (typeof v === "number") {
      if (isFinite(v) && v >= 1 && v <= 53)
        weekCols.push({ c, idx: campaignWeekToIndex(v) });
      return;
    }
    const k = clean(v);
    if (k === "ano") col.year = c;
    else if (k === "modulo" || k === "mod") col.module = c;
    else if (k === "variedad") col.variety = c;
  });
  const acc = new Map();
  for (let r = h + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;
    const rawYear = row[col.year];
    const modulo = norm(row[col.module]);
    const variedad = norm(row[col.variety]);
    if (rawYear == null || rawYear === "" || !modulo || !variedad) continue;
    let campaign = normalizeCampaignLabel(rawYear);
    const y = num(rawYear);
    if (y != null) {
      const yy = y >= 2000 ? y - 2000 : y;
      campaign = `${String(yy).padStart(2, "0")}/${String((yy + 1) % 100).padStart(2, "0")}`;
    }
    const pct = Array(52).fill(0);
    weekCols.forEach(({ c, idx }) => {
      if (idx != null) pct[idx] += num(row[c]) || 0;
    });
    const total = pct.reduce((a, b) => a + b, 0);
    stats.rows++;
    if (!(total > 0)) continue;
    if (Math.abs(total - 1) > 0.001)
      stats.avisos.push(
        `${campaign} Mód ${modulo} ${variedad}: la curva suma ${(total * 100).toFixed(1)} % (no 100 %), así que el bloque reparte ${(total * 100).toFixed(1)} % de sus kg`,
      );
    const key = execCurveKey(campaign, modulo, variedad);
    if (!acc.has(key))
      acc.set(key, {
        campaign,
        module: modulo,
        label: `${campaign} Mód ${modulo} ${variedad}`,
        sum: Array(52).fill(0),
        n: 0,
      });
    const a = acc.get(key);
    pct.forEach((v, i) => {
      a.sum[i] += v;
    });
    a.n++;
  }
  acc.forEach((a, key) => {
    curves[key] = {
      campaign: a.campaign,
      module: a.module,
      label: a.label,
      pct: a.sum.map((v) => v / a.n),
    };
  });
  stats.curves = acc.size;
  stats.campaigns = uniq([...acc.values()].map((a) => a.campaign)).sort(
    (x, y) => campaignOrder(x) - campaignOrder(y),
  );
  return { curves, stats };
}

// "Programacion" (Tabla4): un bloque por Fundo+Módulo+Variedad+Condición+Campaña, ya
// agregado (no hay granularidad de válvula como en el archivo anterior). "t" son
// toneladas -> se trabaja en Kg (t*1000) para reusar el motor de curvas existente.
// `execCurves` (opcional, de buildExecutionCurves): curva real por campaña + módulo + variedad; si el bloque tiene una, es su
// reparto semanal (como en el «Forecast vs Wish List») y la proyectada no se usa para él.
function buildFromProgramacion(
  programacionRows,
  tiemposLookup,
  curveTable,
  execCurves = null,
) {
  const warn = Object.fromEntries(
    [
      "podaConflicto",
      "podaRango",
      "sectorConflicto",
      "sinTiempo",
      "sinCurva",
      "sustituto",
      "lejana",
      "sinEjecucion",
    ].map((k) => [k, new Set()]),
  );
  const groups = groupProgramacionRows(programacionRows, warn);
  resolveProgramacionGroups(groups, warn);

  // Curvas en ejecución: qué claves se usaron y qué bloques de una campaña que SÍ tiene curvas reales se quedaron sin la suya (reparten con la proyectada, como antes).
  // Por campaña Y fundo (Q1-Q5 son de Qali, el resto de ACP): si solo Qali trae curvas en una campaña (p. ej. 27/28 con las del archivo final), los bloques de ACP de esa campaña no se avisan.
  const execFundo = (module) => (/^q\d/i.test(String(module)) ? "QALI" : "ACP");
  const ctx = {
    tiemposLookup,
    curveTable,
    execCurves,
    warn,
    tiemposWeeksByGroup: indexTiemposByGroup(tiemposLookup),
    execUsed: new Set(),
    execCampaigns: new Set(
      Object.values(execCurves || {}).map(
        (c) => `${c.campaign}|${execFundo(c.module)}`,
      ),
    ),
    infoManual: [],
  };
  const rowsOut = [...groups.values()].map((g) =>
    buildProgramacionBlock(g, ctx),
  );

  const ejecucion = execCurves
    ? {
        blocks: rowsOut.filter((r) => r.curva_base === "ejecucion").length,
        sinBloque: Object.keys(execCurves)
          .filter((k) => !ctx.execUsed.has(k))
          .map((k) => execCurves[k].label),
        sinEjecucion: [...warn.sinEjecucion],
      }
    : null;
  return {
    rows: rowsOut,
    warnings: {
      sinTiempo: [...warn.sinTiempo],
      sinCurva: [...warn.sinCurva],
      sustituto: [...warn.sustituto],
      lejana: [...warn.lejana],
      podaConflicto: [...warn.podaConflicto],
      podaRango: [...warn.podaRango],
      sectorConflicto: [...warn.sectorConflicto],
      manual: ctx.infoManual,
      ejecucion,
    },
  };
}

// Paso 1: cada renglón de "Programacion" a su bloque (Fundo + Campaña + Módulo + Variedad + Condición). Los datos que pueden venir repetidos o distintos en los renglones del mismo
// bloque (poda, sector, «Transición», «Inicio Cosecha») se guardan por renglón y los resuelve resolveProgramacionGroups.
function groupProgramacionRows(programacionRows, warn) {
  const groups = new Map();
  programacionRows.forEach((o) => {
    const f = programacionRowFields(o);
    if (!f) return;
    const key = [f.fundo, f.campaign, f.modulo, f.variedad, f.condicion].join(
      "|",
    );
    if (!groups.has(key)) groups.set(key, newProgramacionGroup(f));
    addProgramacionRow(groups.get(key), f, warn);
  });
  return groups;
}

// Los datos de un renglón de "Programacion" ya leídos y normalizados; null si le falta el fundo, la variedad o la campaña (se ignora).
function programacionRowFields(o) {
  const fundo = norm(pick(o, ["Fundo"]));
  const variedad = norm(pick(o, ["Variedad"]));
  const campaign = normalizeCampaignLabel(pick(o, ["Campaña", "Campana"]));
  if (!fundo || !variedad || !campaign) return null;

  const toneladas = num(pick(o, ["t"])) || 0;
  // Opcionales: "Transición" (semanas de formación de ESTE bloque, manda sobre la hoja Tiempos) e "Inicio Cosecha" (semana en
  // que empieza la cosecha, manda sobre poda + formación). Son las columnas que el «Forecast vs Wish List» trae, a veces escritas
  // a mano; vacías = se calcula como siempre. Un «Inicio Cosecha» puede venir en la escala del Excel (17-69, donde 53-69 son las
  // semanas 1-17 del año siguiente): se lleva al ciclo de 52. 0 o vacío = sin dato.
  const inicioRaw = num(
    pick(o, ["Inicio Cosecha", "Inicio_Cosecha", "Inicio de Cosecha"]),
  );
  return {
    fundo,
    variedad,
    campaign,
    modulo: norm(pick(o, ["Mód", "Modulo", "Módulo"])),
    condicion: norm(pick(o, ["Condición", "Condicion"])),
    ha: num(pick(o, ["ha", "Ha"])),
    plantas: num(pick(o, ["Plantas"])) || 0,
    toneladas,
    poda: num(pick(o, ["Poda"])),
    // Opcional: semana en que TERMINA la poda cuando abarca varias semanas (ej. empieza la 42 y
    // termina la 44). Si "Programacion" no trae esa columna (hoy no la trae), la poda es de una
    // sola semana, como siempre.
    podaFin: num(
      pick(o, [
        "Poda fin",
        "Poda_Fin",
        "Fin poda",
        "Semana fin poda",
        "Poda hasta",
      ]),
    ),
    // Programa de fitomejoramiento de la variedad (ej. SEKOYA, HORTIFRUT, OZ BLUE): se prefiere
    // el nombre estandarizado (Licenciatario STD) y se cae al detallado si ese no viene.
    licenciatario: breederLabel(
      pick(o, ["Licenciatario STD", "Licenciatario"]),
    ),
    // Opcional: Sector del bloque (columna "Sector" de Programacion). Alimenta el filtro Sector de
    // Escenarios, Wish List y Gantt. Sin esa columna queda vacío — nunca se inventa.
    sector: norm(pick(o, ["Sector"])),
    transManual: num(
      pick(o, [
        "Transición",
        "Transicion",
        "Tiempo de Formación",
        "Tiempo de Formacion",
      ]),
    ),
    inicioManual:
      inicioRaw != null && inicioRaw > 0 ? cycleWeek(inicioRaw) : null,
  };
}

function newProgramacionGroup(f) {
  return {
    company: f.fundo,
    campaign: f.campaign,
    module: f.modulo,
    variety: f.variedad,
    condition: f.condicion,
    ha_sown: 0,
    ha_prod: 0,
    plants: 0,
    kg: 0,
    base_prune: null,
    licenciatario: f.licenciatario,
    sector: "",
    // Igual que la poda: si el mismo bloque trae más de un Sector en "Programacion", se usa el de
    // mayor kg (el bloque es una sola fila para todo el dashboard) y se avisa.
    _sectorKg: new Map(),
    // "Programacion" debería traer un solo renglón por bloque, pero algunos sí vienen
    // partidos en más de uno (ej. distintas subáreas del mismo Fundo+Módulo+Variedad+
    // Condición+Campaña) — ha/kg/plantas de esos renglones SÍ se suman (son la misma área
    // real repartida en varias filas), pero la "Poda" de cada uno puede diferir. Antes se
    // quedaba con la de lo que fuera la ÚLTIMA fila del archivo (orden arbitrario, podía
    // terminar usando una fila-resto casi vacía en vez de la fila real) — ahora se guarda
    // el kg de cada semana de poda vista y, al final, se usa la que representa más kg
    // (ver abajo), y si hubo más de una se avisa en "Carga de Datos".
    _podaKg: new Map(),
    // Tramos de poda reales del bloque (cada renglón de "Programacion" con su semana de poda,
    // y su semana de fin si la trae) con las ha y kg de cada uno — los usa el Gantt (varios
    // tramos / varias semanas) y el Calendario. `base_prune` sigue siendo UNA semana (la de
    // mayor kg) para todo el cálculo de curvas; esto no lo cambia.
    _parts: new Map(),
    // Renglones con "Transición" o "Inicio Cosecha" propios: al final se usa el del renglón de la poda elegida con más kg.
    _manual: [],
  };
}

// Suma el renglón al bloque: plantas, kg, ha, sector, kg por semana de poda y su tramo (inicio-fin).
function addProgramacionRow(g, f, warn) {
  const { ha, poda, toneladas } = f;
  if (f.transManual != null || f.inicioManual != null)
    g._manual.push({
      poda,
      kg: toneladas * 1000,
      trans: f.transManual,
      inicio: f.inicioManual,
    });
  g.plants += f.plantas;
  g.kg += toneladas * 1000;
  if (ha != null) {
    g.ha_sown += ha;
    g.ha_prod += ha;
  }
  if (f.sector)
    g._sectorKg.set(
      f.sector,
      (g._sectorKg.get(f.sector) || 0) + (toneladas * 1000 || ha || 1),
    );
  if (poda == null) return;
  g._podaKg.set(poda, (g._podaKg.get(poda) || 0) + toneladas * 1000);
  const pw = normalizeWeek(poda);
  let pf = f.podaFin != null ? normalizeWeek(f.podaFin) : pw;
  if (pf !== pw && ganttPos(pf) < ganttPos(pw)) {
    warn.podaRango.add(
      `${f.variedad} (${f.fundo}) ${f.campaign}: la "Poda fin" (semana ${f.podaFin}) es anterior a la semana de inicio (${poda}) — se ignoró y se usó solo la semana ${poda}`,
    );
    pf = pw;
  }
  const pk = pw + "|" + pf;
  const part = g._parts.get(pk) || { week: pw, to: pf, ha: 0, kg: 0 };
  part.ha += ha || 0;
  part.kg += toneladas * 1000;
  g._parts.set(pk, part);
}

// Paso 2: de lo que trajo cada renglón a UN valor por bloque: la semana de poda y el sector de mayor kg (con aviso si había más de una), los tramos de poda ordenados en el eje
// y la «Transición» / «Inicio Cosecha» del renglón de la poda elegida con más kg.
function resolveProgramacionGroups(groups, warn) {
  groups.forEach((g) => {
    if (g._podaKg.size) {
      const porKg = [...g._podaKg.entries()].sort((a, b) => b[1] - a[1]);
      g.base_prune = porKg[0][0];
      if (porKg.length > 1) {
        warn.podaConflicto.add(
          `${g.variety} (${g.company}) ${g.campaign}: semanas de poda mezcladas en "Programacion" (${porKg.map(([w]) => w).join(", ")}) — se usó la semana ${porKg[0][0]} (la de mayor kg)`,
        );
      }
    }
    delete g._podaKg;
    if (g._sectorKg.size) {
      const porKg = [...g._sectorKg.entries()].sort((a, b) => b[1] - a[1]);
      g.sector = porKg[0][0];
      if (porKg.length > 1) {
        warn.sectorConflicto.add(
          `${g.variety} (${g.company}) Mód ${g.module} ${g.campaign}: Sectores mezclados en "Programacion" (${porKg.map(([x]) => x).join(", ")}) — se usó el Sector ${porKg[0][0]} (el de mayor kg)`,
        );
      }
    }
    delete g._sectorKg;
    g.prune_parts = [...g._parts.values()].sort(
      (a, b) =>
        ganttPos(a.week) - ganttPos(b.week) || ganttPos(a.to) - ganttPos(b.to),
    );
    delete g._parts;
    const man = g._manual
      .filter((m) => m.poda === g.base_prune)
      .sort((a, b) => b.kg - a.kg);
    g._transManual = man.find((m) => m.trans != null)?.trans ?? null;
    g._inicioManual = man.find((m) => m.inicio != null)?.inicio ?? null;
    delete g._manual;
  });
}

// Índice fundo+variedad -> semanas de poda con Tiempo de Formación realmente registrado,
// para poder buscar la más cercana cuando la poda real del bloque no tiene match exacto ahí
// (ver closestRegisteredWeek más abajo).
function indexTiemposByGroup(tiemposLookup) {
  const byGroup = {};
  Object.keys(tiemposLookup).forEach((k) => {
    const parts = k.split("|");
    (byGroup[parts[0] + "|" + parts[1]] ||= []).push(Number(parts[2]));
  });
  return byGroup;
}

// Tiempo de Formación: la "Transición" del renglón si Programacion la trae; si no, la hoja Tiempos. En Tiempos, si no hay
// match exacto para la poda real del bloque, se usa el de la semana de poda registrada MÁS CERCANA (hasta 3 semanas de
// distancia, circular — semana 52 y semana 1 están a 1 de distancia, no a 51). El bloque conserva su poda real
// (g.base_prune) para el cálculo del inicio de cosecha; solo se "presta" la duración.
// Si ni así hay nada (nada registrado dentro de 3 semanas), se busca CUALQUIER otra semana
// registrada de esa misma Variedad en ese MISMO Fundo, sin límite de distancia — nunca de
// otro fundo, aunque sea la misma variedad (ver `_podaSustitutaLejana`, una aproximación
// más grande que se marca aparte en la interfaz). Con «Inicio Cosecha» propio la formación no hace falta.
function lookupTiempoFormacion(g, transManual, inicioManual, ctx) {
  const out = { formacion: null, week: null, lejana: false };
  if (transManual != null) {
    out.formacion = transManual;
  } else if (inicioManual == null) {
    const fundoUp = g.company.toUpperCase();
    let meta = ctx.tiemposLookup[[fundoUp, g.variety, g.base_prune].join("|")];
    if (meta) {
      out.week = g.base_prune;
    } else {
      const tiemposDisponibles =
        ctx.tiemposWeeksByGroup[[fundoUp, g.variety].join("|")] || [];
      let cercana = closestRegisteredWeek(tiemposDisponibles, g.base_prune);
      if (cercana == null && tiemposDisponibles.length) {
        cercana = closestRegisteredWeek(tiemposDisponibles, g.base_prune, 26);
        if (cercana != null) out.lejana = true;
      }
      if (cercana != null) {
        meta = ctx.tiemposLookup[[fundoUp, g.variety, cercana].join("|")];
        out.week = cercana;
      }
    }
    out.formacion = meta ? meta.tiempo_formacion : null;
    if (out.formacion == null)
      ctx.warn.sinTiempo.add(`${g.variety} (${g.company})`);
  }
  return out;
}

// Curva de cosecha: mismo criterio — si no hay curva registrada para la poda exacta, se
// usa la de la semana de poda más cercana disponible en Curva_Proyectada para esa
// variedad (misma regla de distancia/empate/último recurso que arriba).
function lookupCurvaPoda(g, ctx) {
  const out = { pct: null, week: null, lejana: false };
  const curvaVariedad = ctx.curveTable[fundoVariedadKey(g.company, g.variety)];
  out.pct = curvaVariedad ? curvaVariedad[String(g.base_prune)] : null;
  if (out.pct) {
    out.week = g.base_prune;
  } else if (curvaVariedad) {
    const curvaDisponibles = Object.keys(curvaVariedad).map(Number);
    let cercana = closestRegisteredWeek(curvaDisponibles, g.base_prune);
    if (cercana == null) {
      cercana = closestRegisteredWeek(curvaDisponibles, g.base_prune, 26);
      if (cercana != null) out.lejana = true;
    }
    if (cercana != null) {
      out.pct = curvaVariedad[String(cercana)];
      out.week = cercana;
    }
  }
  if (!out.pct)
    ctx.warn.sinCurva.add(`${g.variety} (${g.company}) sem. ${g.base_prune}`);
  return out;
}

// % de cada semana del reparto (suma ~1): la curva real tal cual, o la proyectada desde el inicio de cosecha.
function programacionWeeklyPct(
  exec,
  curvaPoda,
  g,
  inicioManual,
  tiempoFormacion,
) {
  const pct = Array(52).fill(0);
  if (exec) {
    exec.pct.forEach((p, i) => {
      pct[i] = p;
    });
  } else if (curvaPoda && g.base_prune != null) {
    const inicio =
      inicioManual != null
        ? inicioManual
        : calcularInicioCosecha(g.base_prune, tiempoFormacion);
    if (inicio != null) {
      weeks.forEach((w, i) => {
        const p = curvaPoda[String(calcularSemanaRelativa(w, inicio))];
        if (p != null) pct[i] = p;
      });
    }
  }
  return pct;
}

// Paso 3: el bloque ya armado (tiempo de formación, curva, kg por semana y marcas de aviso). Con curva real no hace falta la proyectada (ni sus avisos): al mover la poda,
// curveForRow corre la curva real. Si ni con ninguna semana registrada de esa variedad en ese fundo se encuentra curva o tiempo de formación, no se inventa una distribución:
// se deja en 0 y se avisa (warn.sinTiempo / warn.sinCurva) — nunca se reparte «parejo».
function buildProgramacionBlock(g, ctx) {
  const { execCurves, warn } = ctx;
  const transManual = g._transManual;
  const inicioManual = g._inicioManual;
  delete g._transManual;
  delete g._inicioManual;
  const execKey = execCurveKey(g.campaign, g.module, g.variety);
  const exec = execCurves ? execCurves[execKey] : null;
  if (exec) ctx.execUsed.add(execKey);
  else if (
    ctx.execCampaigns.has(
      `${g.campaign}|${g.company.toUpperCase() === "QALI" ? "QALI" : "ACP"}`,
    ) &&
    g.kg > 0
  )
    warn.sinEjecucion.add(
      `${g.campaign} ${g.company} Mód ${g.module} ${g.variety}: no está en «Curvas en ejecución», se reparte con la curva proyectada`,
    );

  const tiempo = exec
    ? { formacion: null, week: null, lejana: false }
    : lookupTiempoFormacion(g, transManual, inicioManual, ctx);
  const curva = exec
    ? { pct: null, week: null, lejana: false }
    : lookupCurvaPoda(g, ctx);
  const esLejana = tiempo.lejana || curva.lejana;
  const esSustituta =
    (tiempo.week != null && tiempo.week !== g.base_prune) ||
    (curva.week != null && curva.week !== g.base_prune);
  if (esLejana) {
    const usada = tiempo.lejana ? tiempo.week : curva.week;
    warn.lejana.add(
      `${g.variety} (${g.company}): podado sem. ${g.base_prune}, se usa sem. ${usada} (referencia lejana)`,
    );
  } else if (esSustituta) {
    const usada = tiempo.week !== g.base_prune ? tiempo.week : curva.week;
    warn.sustituto.add(
      `${g.variety} (${g.company}): podado sem. ${g.base_prune}, se usa sem. ${usada}`,
    );
  }

  const pct = programacionWeeklyPct(
    exec,
    curva.pct,
    g,
    inicioManual,
    tiempo.formacion,
  );
  const pctSum = pct.reduce((a, b) => a + b, 0);
  const weekly = pct.map((p) => p * g.kg);
  if (transManual != null || inicioManual != null) {
    const que =
      inicioManual != null
        ? `inicio de cosecha en la semana ${inicioManual}`
        : `transición de ${transManual} semanas`;
    ctx.infoManual.push(
      `${g.campaign} ${g.company} Mód ${g.module} ${g.variety}: ${que}${exec ? " (no se usa: el bloque reparte con «Curvas en ejecución»)" : ""}`,
    );
  }
  return {
    ...g,
    tiempo_formacion: tiempo.formacion,
    weekly,
    // De dónde sale el reparto: 'ejecucion' (curva real, «Curvas en ejecución»), 'proyectada' (Curva_Proyectada) o null (sin curva).
    curva_base: exec ? "ejecucion" : pctSum ? "proyectada" : null,
    // «Inicio Cosecha» propio de Programacion (semana 1-52), o null si se calcula con poda + formación.
    inicio_cosecha: exec ? null : inicioManual,
    // Los % del reparto solo se guardan cuando el bloque viene con 0 kg (con kg salen de weekly ÷ kg): así un kg/planta digitado
    // en ese bloque sí se reparte en la curva (curveForRow).
    base_pct: g.kg > 0 || !pctSum ? null : pct,
    engineer: engineerForModule(g.module),
    // Sin curva = sin reparto posible. Un bloque con 0 kg pero con curva NO cuenta aquí: si le digitan kg/planta, se reparte.
    _sinCurvaPropia: !pctSum,
    _podaSustituta: !esLejana && esSustituta,
    _podaSustitutaLejana: esLejana,
    _tiempoWeekUsada: tiempo.week,
    _curvaWeekUsada: curva.week,
  };
}

// closestRegisteredWeek() vive en calendario.js (compartido) — busca, dentro de las semanas
// REALMENTE registradas para una Fundo+Variedad, la más cercana a la semana que trae
// Programación para ese bloque (usada arriba en buildFromProgramacion, con dos niveles de
// distancia: ±3 semanas primero, sin límite después — ver ese comentario para el detalle).

function buildHistProductivityFromProgramacion(programacionRows) {
  const groups = new Map();
  programacionRows.forEach((o) => {
    const empresa = norm(pick(o, ["Fundo"]));
    const variedad = norm(pick(o, ["Variedad"]));
    const campaign = normalizeCampaignLabel(pick(o, ["Campaña", "Campana"]));
    if (!empresa || !variedad || !campaign) return;
    const modulo = norm(pick(o, ["Mód", "Modulo", "Módulo"]));
    const condicion = norm(pick(o, ["Condición", "Condicion"]));
    const licenciatario = breederLabel(
      pick(o, ["Licenciatario STD", "Licenciatario"]),
    );
    const ha = num(pick(o, ["ha", "Ha"])) || 0;
    const plantas = num(pick(o, ["Plantas"])) || 0;
    const toneladas = num(pick(o, ["t"])) || 0;
    const poda = num(pick(o, ["Poda"]));

    const key = [empresa, campaign, modulo, variedad, condicion].join("|");
    if (!groups.has(key)) {
      groups.set(key, {
        empresa,
        campaign,
        module: modulo,
        variety: variedad,
        condition: condicion,
        licenciatario,
        ha: 0,
        plantas: 0,
        kg: 0,
        prune: null,
      });
    }
    const g = groups.get(key);
    if (g.prune == null && poda != null) g.prune = poda; // semana de poda del bloque en esa campaña (para el desglose «+» de Histórico)
    g.ha += ha;
    g.plantas += plantas;
    g.kg += toneladas * 1000;
    if (licenciatario) g.licenciatario = licenciatario;
  });

  const rows = [...groups.values()].map((g) => ({
    empresa: g.empresa,
    campaign: g.campaign,
    module: g.module,
    variety: g.variety,
    condition: g.condition,
    licenciatario: g.licenciatario,
    kg: g.kg,
    // ha/plantas reales del bloque en esa campaña: los usa la fila ACUMULADO de la tabla
    // (renderProductivity) para dividir total kg ÷ total ha / total plantas, como el Excel.
    ha: g.ha,
    plantas: g.plantas,
    t_ha: g.ha ? g.kg / 1000 / g.ha : null,
    kg_plant: g.plantas ? g.kg / g.plantas : null,
    kg_plant_estimated: false,
    kg_plant_source: null,
    kg_plant_averaged_over: null,
    prune: g.prune ?? null,
  }));

  // Mismo criterio de 3 niveles que usa el Simulador de Escenarios (buildYieldFallbackIndex) —
  // ver yieldFallback.js. Agrupando por Empresa+Módulo+Variedad+Condición, igual que Escenarios
  // (antes se mezclaba Convencional/Orgánico en un solo bloque; ya no).
  const yieldIndex = compute3TierYieldFallback(rows, {
    groupKey: (r) => [r.empresa, r.module, r.variety, r.condition].join("|"),
    peerKey: (r, campaign) => [r.empresa, r.variety, campaign].join("|"),
    keyFn: (r) => r,
    getOwnValue: (r) => r.kg_plant,
    isSamePeer: (p, r) => p.module === r.module,
  });
  rows.forEach((r) => {
    const info = yieldIndex.get(r);
    r.kg_plant = info.value;
    r.kg_plant_estimated = info.estimated;
    r.kg_plant_source = info.sourceCampaign;
    r.kg_plant_averaged_over = info.averagedOver;
  });

  return rows;
}

// "Actual" = campaña más próxima disponible para ese grupo, igual que el resto del
// dashboard (no la más lejana en el tiempo, que es lo que hacía antes).
function buildProductivityBaseFromProgramacion(programacionRows) {
  const byGroup = new Map();
  const licMap = new Map();
  programacionRows.forEach((o) => {
    const fundo = norm(pick(o, ["Fundo"]));
    const variedad = norm(pick(o, ["Variedad"]));
    const modulo = norm(pick(o, ["Mód", "Modulo", "Módulo"]));
    const condicion = norm(pick(o, ["Condición", "Condicion"]));
    const campaign = normalizeCampaignLabel(pick(o, ["Campaña", "Campana"]));
    if (!fundo || !variedad || !campaign) return;

    const key = [fundo, modulo, variedad, condicion].join("|");
    const licenciatario = breederLabel(
      pick(o, ["Licenciatario STD", "Licenciatario"]),
    );
    if (licenciatario) licMap.set(key, licenciatario);
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push({
      order: campaignOrder(campaign),
      ha: num(pick(o, ["ha", "Ha"])) || 0,
      plantas: num(pick(o, ["Plantas"])) || 0,
    });
  });

  const out = [];
  byGroup.forEach((entries, key) => {
    // Agrupar por campaña y sumar ha/plantas de cada una.
    const byOrder = new Map();
    entries.forEach((e) => {
      if (!byOrder.has(e.order))
        byOrder.set(e.order, { order: e.order, ha: 0, plantas: 0 });
      const g = byOrder.get(e.order);
      g.ha += e.ha;
      g.plantas += e.plantas;
    });
    // "Actual" = la campaña REAL de hoy (no la de etiqueta más alta — el Excel trae
    // proyecciones a futuro más allá de la actual). Si esa campaña exacta no está en los
    // datos de este bloque, se usa la más cercana ANTERIOR disponible (nunca una futura).
    const ordered = [...byOrder.values()].sort((a, b) => b.order - a.order); // descendente
    const targetOrder = campaignOrder(currentCampaignLabel());
    let currentIdx = ordered.findIndex((e) => e.order === targetOrder);
    if (currentIdx === -1)
      currentIdx = ordered.findIndex((e) => e.order < targetOrder);
    let current =
      currentIdx > -1
        ? ordered[currentIdx]
        : ordered[ordered.length - 1] || null;
    // Un solo paso atrás: si a esa campaña le falta Plantas, se usa la INMEDIATA anterior.
    // Si esa tampoco la trae, se deja el dato tal cual viene del archivo (aunque sea 0).
    if (
      current &&
      !(current.plantas > 0) &&
      currentIdx > -1 &&
      ordered[currentIdx + 1] &&
      ordered[currentIdx + 1].plantas > 0
    ) {
      current = {
        ...current,
        plantas: ordered[currentIdx + 1].plantas,
        ha: ordered[currentIdx + 1].ha,
      };
    }
    const [empresa, module, variety, condition] = key.split("|");
    out.push({
      empresa,
      module,
      variety,
      condition,
      licenciatario: licMap.get(key) || "",
      ha_current: current ? current.ha : 0,
    });
  });
  return out;
}

// El presupuesto armado a partir de las hojas ya leídas, de lo que entrega el servidor (datosBD.js): `programacionRows`,
// `curveRows` y `tiemposRows` son objetos con los encabezados de cada hoja; `ejecucion` = { name, grid() } o null; `wish(blocks)` = lo que devuelve wishFromGrid, o null.
function buildBudgetFromSheets(h, fileName) {
  const { programacionRows, curveRows, tiemposRows } = h;
  const tiemposLookup = buildTiemposLookup(tiemposRows);
  const curveInfo = { sector: [] };
  const curveTable = buildCurveTableFromForecastRows(curveRows, curveInfo);
  let execRead = null;
  if (h.ejecucion) {
    try {
      execRead = buildExecutionCurves(h.ejecucion.grid());
    } catch (e) {
      console.warn("No se pudo leer la hoja Curvas en ejecución:", e);
      execRead = { curves: {}, stats: { error: e.message, avisos: [] } };
    }
  }
  const execCurves =
    execRead && Object.keys(execRead.curves).length ? execRead.curves : null;
  const { rows: newRows, warnings } = buildFromProgramacion(
    programacionRows,
    tiemposLookup,
    curveTable,
    execCurves,
  );
  const histProductivity =
    buildHistProductivityFromProgramacion(programacionRows);
  const productivityBase =
    buildProductivityBaseFromProgramacion(programacionRows);

  // Hoja "Wish List" (opcional — ver wishlist.js): si no existe o viene dañada, el presupuesto se
  // carga igual y «Escenarios y Wish List» lo avisa en vez de romper la carga.
  let wishRead = null;
  try {
    wishRead = h.wish ? h.wish(newRows) : null;
  } catch (e) {
    console.warn("No se pudo leer la hoja Wish List:", e);
    wishRead = {
      wish: null,
      stats: { error: e.message, avisos: [], sinCurva: [] },
    };
  }

  return {
    data: {
      weeks: DATA.weeks,
      months: DATA.months,
      rows: newRows,
      histProductivity,
      productivityBase,
      wish: wishRead ? wishRead.wish : null,
    },
    curveTable,
    podaMeta: tiemposLookup,
    stats: {
      fileName,
      programacionRows: programacionRows.length,
      blocks: newRows.length,
      curvePoints: curveRows.length,
      tiemposRows: tiemposRows.length,
      histRows: histProductivity.length,
      totalKg: newRows.reduce((a, r) => a + (+r.kg || 0), 0),
      campanas: uniq(newRows.map((r) => r.campaign)),
      sinPoda: warnings.sinTiempo,
      sinCurva: warnings.sinCurva,
      curvaSector: curveInfo.sector,
      sustituto: warnings.sustituto,
      lejana: warnings.lejana,
      podaConflicto: warnings.podaConflicto,
      podaRango: warnings.podaRango,
      sectorConflicto: warnings.sectorConflicto,
      sectorBlocks: newRows.filter((r) => r.sector).length,
      manual: warnings.manual,
      ejecucion: execRead
        ? {
            sheet: h.ejecucion.name,
            error: execRead.stats.error || null,
            curves: execRead.stats.curves || 0,
            campaigns: execRead.stats.campaigns || [],
            avisos: execRead.stats.avisos || [],
            blocks: warnings.ejecucion ? warnings.ejecucion.blocks : 0,
            sinBloque: warnings.ejecucion ? warnings.ejecucion.sinBloque : [],
            sinEjecucion: warnings.ejecucion
              ? warnings.ejecucion.sinEjecucion
              : [],
          }
        : null,
      histWarning: null,
      wish: wishRead ? wishRead.stats : null,
    },
  };
}

// CSV (coma o punto y coma) a filas {encabezado: valor}. Entiende las comillas como Excel: "Sweet, Blue" es una sola celda, "" dentro de comillas es
// una comilla y un salto de línea entre comillas no parte la fila. Una comilla que no abre la celda (5" pot) es texto normal.
function parseCsvText(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const sep = first.includes(";") && !first.includes(",") ? ";" : ",";
  const grid = [];
  let row = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      grid.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  grid.push(row);
  const lines = grid.filter((r) => !(r.length === 1 && r[0].trim() === "")); // líneas en blanco
  if (!lines.length) return [];
  const header = lines[0].map((h) => h.trim());
  return lines.slice(1).map((cells) => {
    const o = {};
    header.forEach((h, i) => {
      o[h] = (cells[i] ?? "").trim();
    });
    return o;
  });
}

async function readTabular(file) {
  return parseCsvText(await file.text());
}

// 9. PERSISTENCIA EN EL NAVEGADOR
const BUDGET_STORAGE_KEY = "acp_dashboard_budget_v1";
const BUDGET_SOURCE_KEY = "acp_dashboard_budget_src_v1";
const HIST_STORAGE_KEY = "acp_dashboard_hist_v1";

// Histórico de cosecha (state.history semanal + state.historyProductivity por bloque y campaña): se guarda tal cual al cargarlo, para que las
// campañas anteriores no desaparezcan al recargar la página. Sin el Ingeniero de cada fila (se recalcula al leer, por si cambia la config).
function persistHistory(fileName) {
  try {
    BigStore.setItem(
      HIST_STORAGE_KEY,
      JSON.stringify({
        fileName,
        savedAt: Date.now(),
        rows: state.history.map(({ engineer, ...r }) => r),
        productivity: state.historyProductivity,
      }),
    );
    return true;
  } catch (e) {
    console.warn(
      "No se pudo guardar el histórico de cosecha en el navegador:",
      e,
    );
    try {
      BigStore.removeItem(HIST_STORAGE_KEY);
    } catch (_) {
      /* noop */
    }
    return false;
  }
}

function loadPersistedHistory() {
  try {
    const o = JSON.parse(BigStore.getItem(HIST_STORAGE_KEY) || "null");
    return o && Array.isArray(o.rows) && Array.isArray(o.productivity)
      ? o
      : null;
  } catch {
    return null;
  }
}

function clearPersistedHistory() {
  try {
    BigStore.removeItem(HIST_STORAGE_KEY);
  } catch {
    /* noop */
  }
}

// Versión de la LECTURA del presupuesto (buildFromProgramacion, curvas, Wish List…). Hay que subirla cada vez que
// cambie cómo se interpreta: un presupuesto guardado con una versión anterior se vuelve a leer del servidor (datosBD.js);
// si no se puede, se avisa (ver refreshStaleBudget) en vez de mostrar como cierto lo que calculó una lectura vieja.
const BUDGET_PARSER_VERSION = 5; // 5: el breeder «SEKOYA» se muestra como «NORTH BAY» (también en la hoja Wish List); 4: la poda de cada bloque y campaña llega a la productividad (desglose «+» de Histórico); 3: «Curvas en ejecución» como reparto base y columnas opcionales Transición / Inicio Cosecha

function persistBudget(payload, stats, savedAt = Date.now()) {
  try {
    BigStore.setItem(
      BUDGET_STORAGE_KEY,
      JSON.stringify({
        payload,
        stats,
        savedAt,
        parserVersion: BUDGET_PARSER_VERSION,
      }),
    );
    return true;
  } catch (e) {
    console.warn("No se pudo guardar el presupuesto en el navegador:", e);
    return false;
  }
}

function loadPersistedBudget() {
  try {
    const raw = BigStore.getItem(BUDGET_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearPersistedBudget() {
  try {
    BigStore.removeItem(BUDGET_STORAGE_KEY);
  } catch {
    /* noop */
  }
  clearBudgetSource();
}

// Borra la copia del Excel que guardaban versiones anteriores (ya no se guarda ninguna).
function clearBudgetSource() {
  try {
    BigStore.removeItem(BUDGET_SOURCE_KEY);
  } catch {
    /* noop */
  }
}

// Con qué versión del lector se calculó un presupuesto guardado. Los guardados antes de existir el número
// se reconocen por lo que traen sus estadísticas: un presupuesto de CSV no depende del lector del Excel, y
// uno de Excel con "curvaSector" y "sectorBlocks" se leyó con la versión 2 (curvas por Sector).
function persistedParserVersion(p) {
  if (p.parserVersion != null) return p.parserVersion;
  const st = p.stats;
  if (st && st.csv) return BUDGET_PARSER_VERSION;
  return st && st.curvaSector !== undefined && st.sectorBlocks !== undefined
    ? 2
    : 0;
}

// Avisos de calidad de datos del presupuesto (sin tiempo de formación, sin curva, sustitución
// cercana ≤3 semanas, sustitución lejana) — antes eran toasts de 2 segundos que se perdían de
// vista; ahora es una ventana modal que hay que cerrar a propósito ("Entendido"), para que no
// se puedan pasar por alto. Se muestra tanto al subir un presupuesto nuevo como al restaurar uno
// ya guardado en este navegador al recargar la página. El detalle completo (sin truncar) queda
// acá; "Carga de Datos" sigue teniendo el resumen corto de siempre.
function showDataQualityModal(stats, savedAt = null) {
  const overlay = $("dataQualityModal");
  const body = $("dqmBody");
  if (!overlay || !body) return;

  const sections = [];
  if (stats.sinPoda?.length) {
    sections.push({
      title: `Sin Tiempo de Formación registrado (${stats.sinPoda.length})`,
      cls: "warn",
      items: stats.sinPoda,
    });
  }
  if (stats.sinCurva?.length) {
    sections.push({
      title: `Sin curva de cosecha registrada (${stats.sinCurva.length})`,
      cls: "warn",
      items: stats.sinCurva,
    });
  }
  if (stats.curvaSector?.length) {
    sections.push({
      title: `Curva tomada de filas con "Sector" lleno en Curva_Proyectada (${stats.curvaSector.length})`,
      cls: "info",
      items: stats.curvaSector,
    });
  }
  if (stats.sustituto?.length) {
    sections.push({
      title: `Usan la semana de poda registrada más cercana, ≤3 semanas (${stats.sustituto.length})`,
      cls: "info",
      items: stats.sustituto,
    });
  }
  if (stats.lejana?.length) {
    sections.push({
      title: `Usan una referencia LEJANA de la misma variedad, más de 3 semanas (${stats.lejana.length})`,
      cls: "warn",
      items: stats.lejana,
    });
  }
  if (stats.podaConflicto?.length) {
    sections.push({
      title: `"Programacion" trae más de una Semana de Poda para el mismo bloque (${stats.podaConflicto.length})`,
      cls: "warn",
      items: stats.podaConflicto,
    });
  }
  if (stats.podaRango?.length) {
    sections.push({
      title: `"Poda fin" no válida en "Programacion" (${stats.podaRango.length})`,
      cls: "warn",
      items: stats.podaRango,
    });
  }
  if (stats.sectorConflicto?.length) {
    sections.push({
      title: `"Programacion" trae más de un Sector para el mismo bloque (${stats.sectorConflicto.length})`,
      cls: "warn",
      items: stats.sectorConflicto,
    });
  }
  const ej = stats.ejecucion;
  if (ej?.error) {
    sections.push({
      title:
        'Hoja "Curvas en ejecución" no se pudo leer (todo se reparte con la curva proyectada)',
      cls: "warn",
      items: [ej.error],
    });
  }
  if (ej?.avisos?.length) {
    sections.push({
      title: `Hoja "Curvas en ejecución": filas que no suman 100 % (${ej.avisos.length})`,
      cls: "warn",
      items: ej.avisos,
    });
  }
  if (ej?.sinEjecucion?.length) {
    sections.push({
      title: `Campañas con curva real, pero estos bloques no tienen la suya en "Curvas en ejecución" (${ej.sinEjecucion.length})`,
      cls: "info",
      items: ej.sinEjecucion,
    });
  }
  if (ej?.sinBloque?.length) {
    sections.push({
      title: `Curvas de "Curvas en ejecución" sin bloque en Programacion (no se usan) (${ej.sinBloque.length})`,
      cls: "info",
      items: ej.sinBloque,
    });
  }
  if (stats.manual?.length) {
    sections.push({
      title: `Bloques con "Transición" o "Inicio Cosecha" propios en Programacion (${stats.manual.length})`,
      cls: "info",
      items: stats.manual,
    });
  }
  if (stats.wish?.error) {
    sections.push({
      title: 'Hoja "Wish List" no se pudo leer',
      cls: "warn",
      items: [stats.wish.error],
    });
  }
  if (stats.wish?.avisos?.length) {
    sections.push({
      title: `Hoja "Wish List": avisos (${stats.wish.avisos.length})`,
      cls: "warn",
      items: stats.wish.avisos,
    });
  }
  if (stats.wish?.sinCurva?.length) {
    sections.push({
      title: `Sin curva en la hoja "Wish List" (se muestran igual que el presupuesto) (${stats.wish.sinCurva.length})`,
      cls: "info",
      items: stats.wish.sinCurva,
    });
  }
  if (!sections.length) return; // presupuesto limpio, nada que avisar

  body.innerHTML = `
    <div class="note">${stats.fileName ? `Archivo: <b>${escapeHtml(stats.fileName)}</b>${savedAt ? ` · cargado el ${formatDateTime(savedAt)}` : ""}. ` : ""}Esto es lo que se resolvió con reglas de sustitución al leer el Excel; los bloques con dato exacto no aparecen. Solo los de "Sin curva de cosecha" dejan sus kg fuera de la curva: los demás se calcularon con la curva o la semana indicada.</div>
    ${sections
      .map(
        (s) => `
      <div>
        <div class="status ${s.cls}" style="display:inline-block;font-weight:700;margin:0 0 6px">${s.title}</div>
        <ul class="modal-section-list">${s.items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>
      </div>
    `,
      )
      .join("")}
  `;
  overlay.hidden = false;
}

// Devuelve true si estaba abierto (lo usa Esc para cerrar una sola cosa por pulsación).
function hideDataQualityModal() {
  const overlay = $("dataQualityModal");
  if (!overlay || overlay.hidden) return false;
  overlay.hidden = true;
  return true;
}

$("dqmClose")?.addEventListener("click", hideDataQualityModal);
$("dataQualityModal")?.addEventListener("click", (e) => {
  if (e.target.id === "dataQualityModal") hideDataQualityModal();
});

function renderBudgetSummary(stats) {
  const el = $("budgetSummary");
  if (!el || !stats) return;
  const parts = [`${fmt(stats.blocks)} bloques`, `${fmt(stats.totalKg)} kg`];
  if (stats.campanas?.length)
    parts.push(`Campañas: ${stats.campanas.join(", ")}`);
  let html = parts.join(" · ");
  if (stats.sustituto?.length)
    html += `<br><span style="color:#0c6b9e">${stats.sustituto.length} bloque${stats.sustituto.length === 1 ? "" : "s"} usa${stats.sustituto.length === 1 ? "" : "n"} la semana de poda registrada más cercana (no exacta): ${escapeHtml(stats.sustituto.slice(0, 3).join(" · "))}${stats.sustituto.length > 3 ? "…" : ""}</span>`;
  if (stats.lejana?.length)
    html += `<br><span style="color:#b06a00">${stats.lejana.length} bloque${stats.lejana.length === 1 ? "" : "s"} usa${stats.lejana.length === 1 ? "" : "n"} una referencia LEJANA de la misma variedad (nada dentro de 3 semanas): ${escapeHtml(stats.lejana.slice(0, 3).join(" · "))}${stats.lejana.length > 3 ? "…" : ""}</span>`;
  if (stats.sinPoda?.length)
    html += `<br><span style="color:#a56b00">Sin tiempo de formación: ${escapeHtml(stats.sinPoda.slice(0, 5).join(", "))}${stats.sinPoda.length > 5 ? "…" : ""}</span>`;
  if (stats.sinCurva?.length)
    html += `<br><span style="color:#a56b00">Sin curva registrada: ${escapeHtml(stats.sinCurva.slice(0, 5).join(", "))}${stats.sinCurva.length > 5 ? "…" : ""}</span>`;
  if (stats.podaConflicto?.length)
    html += `<br><span style="color:#b06a00">${stats.podaConflicto.length} bloque${stats.podaConflicto.length === 1 ? "" : "s"} con más de una Semana de Poda mezclada en "Programacion": ${escapeHtml(stats.podaConflicto.slice(0, 3).join(" · "))}${stats.podaConflicto.length > 3 ? "…" : ""}</span>`;
  if (stats.ejecucion && !stats.ejecucion.error) {
    const ej = stats.ejecucion;
    html += `<br><span style="color:#0c6b9e">Curva por bloque («Curvas en ejecución»): ${fmt(ej.blocks)} bloque${ej.blocks === 1 ? "" : "s"} de ${escapeHtml((ej.campaigns || []).join(", ")) || "—"} reparten con la curva de esa hoja (la ejecutada o la fijada por el archivo final); el resto, con la curva proyectada${ej.sinEjecucion?.length ? ` (${ej.sinEjecucion.length} bloque${ej.sinEjecucion.length === 1 ? "" : "s"} de esas campañas no tiene${ej.sinEjecucion.length === 1 ? "" : "n"} la suya)` : ""}.</span>`;
  } else if (stats.ejecucion?.error) {
    html += `<br><span style="color:#b06a00">«Curvas en ejecución»: no se pudo leer la hoja (${escapeHtml(stats.ejecucion.error)}); todo se reparte con la curva proyectada.</span>`;
  }
  if (stats.manual?.length)
    html += `<br><span style="color:#0c6b9e">${stats.manual.length} bloque${stats.manual.length === 1 ? "" : "s"} con «Transición» o «Inicio Cosecha» propios en Programacion.</span>`;
  if (stats.sectorBlocks === 0) {
    html += `<br><span style="color:#6d7f78">Sector: este Excel no trae la columna «Sector» en Programacion — el filtro Sector queda sin datos en Escenarios, Gantt e Histórico (agrégala dentro de la Tabla para activarlo).</span>`;
  } else if (stats.sectorBlocks > 0 && stats.blocks) {
    html += `<br><span style="color:#0c6b9e">Sector: ${fmt(stats.sectorBlocks)} de ${fmt(stats.blocks)} bloques traen Sector${stats.sectorBlocks < stats.blocks ? " (los demás no entran al filtro Sector)" : ""}.</span>`;
  }
  if (stats.wish) {
    if (stats.wish.error) {
      html += `<br><span style="color:#b06a00">Wish List: no se pudo leer la hoja (${escapeHtml(stats.wish.error)})</span>`;
    } else if (stats.wish.curves) {
      const ys = stats.wish.years || [];
      const rango = ys.length
        ? ` · campañas ${wishCampaignLabel(ys[0])}${ys.length > 1 ? " a " + wishCampaignLabel(ys[ys.length - 1]) : ""}`
        : "";
      html += `<br><span style="color:#0c6b9e">Wish List: ${fmt(stats.wish.curves)} curvas${rango}${stats.wish.avisos?.length ? ` · ${stats.wish.avisos.length} aviso${stats.wish.avisos.length === 1 ? "" : "s"}` : ""}${stats.wish.sinCurva?.length ? ` · ${stats.wish.sinCurva.length} grupo${stats.wish.sinCurva.length === 1 ? "" : "s"} del presupuesto sin curva wish` : ""}</span>`;
    }
  } else if (stats.wish === null) {
    // null = Excel de forecast sin la hoja; undefined = presupuesto de .csv o guardado antes de
    // existir esta pantalla (en ese caso no se dice nada: no se sabe si la hoja existía).
    html += `<br><span style="color:#6d7f78">Wish List: este Excel no trae la hoja «Wish List» (en «Escenarios y Wish List» no habrá línea del wish, cobertura ni faltante; el ingreso de cada escenario sí se calcula).</span>`;
  }
  el.innerHTML = html;
  el.style.display = "";
}

function applyDataset(payload, savedAt = null) {
  DATA = payload.data;
  CURVE_TABLE = payload.curveTable || {};
  PODA_META = payload.podaMeta || {};
  rows = DATA.rows;
  // weeks/months son estructura de calendario pura (nunca dato del usuario) — se recalculan
  // siempre frescos en vez de confiar en lo que traiga el payload, que puede venir de un
  // presupuesto guardado con una versión anterior de buildCampaignCalendar().
  ({ weeks, months } = buildCampaignCalendar());
  DATA.weeks = weeks;
  DATA.months = months;
  lastDataSavedAt = savedAt;
  state.activeCampaigns = new Set();
  state.compare = new Set();
  // El escenario actual parte del escenario base (el presupuesto, o el guardado elegido como base en Escenarios).
  state.overrides = JSON.parse(JSON.stringify(baseOverrides()));
  state.editingScenarioId = null;
  if (typeof clearEscEnosOverrides === "function") clearEscEnosOverrides();

  refreshEscenarioModule();
  if (typeof ganttOnDataset === "function") ganttOnDataset(); // existe solo si la pantalla «Gantt de Poda» suelta ya se cargó
  renderCurveLibrary();
  renderCurvePreview();
  renderCurveExplorer();
  historyFilters(true);
  renderHistory();
  renderSowingStatus();
  podaMatrixRenderStatus();
  if (typeof ForecastPuente !== "undefined" && typeof ForecastPuente.invalidar === "function") {
    ForecastPuente.invalidar();
  }
}

// 10. MANEJADORES DE EVENTOS DE LA INTERFAZ
function setHeader(page) {
  const map = {
    sim: [
      "Escenarios y Wish List",
      "Presupuesto de arándano · ajustes interactivos, comparación de escenarios y demanda comercial (Wish List) con su ingreso",
    ],
    forecast: [
      "Forecast Arándano",
      "Proyección plurianual (25/26–33/34 y 39/40), rendimientos ENOS, Qali (187 ha) y cruce con Wish List",
    ],
    "editor-datos": [
      "Gestión de Datos",
      "Edita bloques de campo, clima ENOS por campaña y parámetros Hoja4 directamente en el navegador y guarda en forecast_arandano.db sin Excel",
    ],
    curves: [
      "Matriz y Curvas",
      "Curva real de cosecha, matriz de semanas óptimas de poda y curvas propias · se ven y se editan aquí",
    ],
    history: [
      "Histórico de Productividad",
      "Análisis histórico por módulo y variedad",
    ],
    gantt: [
      "Gantt de Poda",
      "Calendario de poda por módulo y variedad · refleja los ajustes de Escenarios",
    ],
  };
  const x = map[page] || map.sim;
  if ($("dynamicTitle")) $("dynamicTitle").textContent = x[0];
  if ($("dynamicSubtitle")) $("dynamicSubtitle").textContent = x[1];
}

$("restoreBudget")?.addEventListener("click", () => {
  if (!confirmDiscardAdjustments()) return;
  clearPersistedBudget();
  clearPersistedHistory();
  state.history = [];
  state.historyProductivity = [];
  state.activeCampaigns = new Set();
  if ($("histStatus")) {
    $("histStatus").className = "status warn";
    $("histStatus").textContent = "Sin histórico de cosecha cargado.";
  }
  clearSowing();
  podaMatrixClear();
  applyDataset({ data: emptyDataset(), curveTable: {}, podaMeta: {} });
  if ($("budgetStatus")) {
    $("budgetStatus").className = "status err";
    $("budgetStatus").textContent =
      "Sin presupuesto cargado. Se lee de la base del servidor al abrir la página.";
  }
  if ($("budgetSummary")) $("budgetSummary").style.display = "none";
  showToast(
    "Datos borrados. El dashboard está vacío hasta que subas un archivo.",
    "warn",
  );
});

// Curva externa (avanzado) — hoja "Curvas de Producción" (biblioteca), no el presupuesto
$("curveFile")?.addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const st = $("curveStatus");
  st.className = "status warn";
  st.textContent = "Leyendo archivo…";
  try {
    const data = f.name.toLowerCase().endsWith(".csv")
      ? await readTabular(f)
      : await readCurveExcel(f);
    const cs = parseCurveRows(data, $("curveMode").value);
    if (!cs.length)
      throw new Error(
        "No encontré Variedad + Semana + Porcentaje. Usa la plantilla como referencia.",
      );
    const reemplazadas = addCurves(cs);
    persistCurves();
    renderCurveLibrary();
    renderCurvePreview();
    renderSim();
    const msg = `${cs.length} curva(s) cargada(s) desde ${f.name}${reemplazadas ? ` (${reemplazadas} ${reemplazadas === 1 ? "reemplazó" : "reemplazaron"} a una igual de la biblioteca)` : ""}.`;
    st.className = "status ok";
    st.textContent = msg;
    showToast(msg, "ok");
  } catch (err) {
    st.className = "status err";
    st.textContent = "No se pudo leer: " + err.message;
    showToast("No se pudo leer la curva: " + err.message, "err");
  } finally {
    e.target.value = "";
  }
});

// Para una hoja SIN Tabla de Excel definida: calcula el rango realmente usado (última fila/
// columna con algún valor) para poder leerla igual que si fuera una Tabla. Lo usa
// readCurveExcel (hoja suelta de "Curvas de Producción").
function autoRangeRef(grid) {
  let lastRow = grid.length - 1;
  while (
    lastRow > 0 &&
    !(grid[lastRow] || []).some((v) => v !== undefined && v !== "")
  )
    lastRow--;
  let lastCol = 0;
  (grid[0] || []).forEach((v, i) => {
    if (v !== undefined && v !== "") lastCol = Math.max(lastCol, i);
  });
  return `${colIndexToLetters(0)}1:${colIndexToLetters(lastCol)}${lastRow + 1}`;
}

async function readCurveExcel(file) {
  const entries = await unzipEntries(await file.arrayBuffer());
  const { shared, sheets } = parseWorkbookMeta(entries);
  const firstSheet = Object.values(sheets)[0];
  const grid = parseSheetGridXml(entries[firstSheet], shared);
  return tableToObjects(grid, autoRangeRef(grid));
}

$("tplCurve")?.addEventListener("click", () => {
  downloadCSV(
    "Plantilla_Curvas_Produccion.csv",
    "Empresa,Modulo,Variedad,Semana_Relativa,Porcentaje\nACP,13.1,Rocio,12,0.02\nACP,13.1,Rocio,13,0.05\nACP,13.1,Rocio,14,0.08\n",
  );
});

// El botón «Exportar a Excel» de Histórico (y los de Escenarios, Wish List y Matriz) se enganchan en exportaciones.js.

$("curvePreviewSelect")?.addEventListener("change", renderCurvePreview);

$("curveExpFundo")?.addEventListener("change", () => {
  $("curveExpVariety").value = "";
  $("curveExpPoda").value = "";
  renderCurveExplorer();
});
$("curveExpVariety")?.addEventListener("change", () => {
  $("curveExpPoda").value = "";
  renderCurveExplorer();
});
$("curveExpPoda")?.addEventListener("change", renderCurveExplorer);

// Filtros y Acciones de Histórico
HISTORICO_FILTER_FIELDS.forEach((f) => {
  $(f.id)?.addEventListener("change", renderHistory);
});

// Licenciatario/Condición/Campaña solo afectan la tabla de productividad (ver historyFilters),
// pero se enganchan igual que el resto de filtros de Histórico — renderHistory() ya sabe
// recalcular únicamente lo que cambió.
["hLicenciatario", "hCondition", "hCampaign"].forEach((id) => {
  $(id)?.addEventListener("change", renderHistory);
});
$("hKpiCampaign")?.addEventListener("change", renderHistoryKpis);
document.querySelectorAll("[data-histperf]").forEach((b) =>
  b.addEventListener("click", () => {
    if (
      !HPERF_METRICS[b.dataset.histperf] ||
      b.dataset.histperf === _hPerfMetric
    )
      return;
    _hPerfMetric = b.dataset.histperf;
    try {
      localStorage.setItem(HPERF_KEY, _hPerfMetric);
    } catch {
      /* opcional */
    }
    renderHistoryPerformance();
  }),
);

$("hSector")?.addEventListener("change", renderHistory);

// Desglose «+»: delegado en el documento (la tabla se vuelve a dibujar y también vive en la ventana ampliada).
document.addEventListener("click", (e) => {
  const b = e.target.closest(".prod-exp");
  if (b) {
    const c = b.dataset.exp;
    if (PROD_EXPAND.has(c)) PROD_EXPAND.delete(c);
    else PROD_EXPAND.add(c);
    prodExpandSave();
    renderProductivity();
    return;
  }
  if (e.target.closest("#prodExpandAll")) {
    const camps = visibleProductivityCampaigns();
    if (camps.every(prodExpanded)) PROD_EXPAND.clear();
    else camps.forEach((c) => PROD_EXPAND.add(String(c)));
    prodExpandSave();
    renderProductivity();
  }
});

// ÍCONOS DE INFORMACIÓN ⓘ (avisos y ayudas en una ventanita)
// `<button class="info-btn" data-info="ID">` abre el `<div id="ID" class="info-pop">` de su lado: aparece pegada al botón (posición fija, para que no
// la recorte ningún recuadro con scroll ni la ventana de ampliación) y se cierra con otro clic, un clic fuera, Esc, al desplazar la página o al cambiar
// el tamaño. infoCloseAll devuelve true si había alguna abierta.
function infoCloseAll() {
  let any = false;
  document.querySelectorAll(".info-pop:not([hidden])").forEach((p) => {
    p.hidden = true;
    any = true;
  });
  document
    .querySelectorAll('.info-btn[aria-expanded="true"]')
    .forEach((b) => b.setAttribute("aria-expanded", "false"));
  return any;
}
function infoOpen(btn) {
  const pop = $(btn.dataset.info);
  if (!pop) return;
  infoCloseAll();
  pop.hidden = false;
  btn.setAttribute("aria-expanded", "true");
  const r = btn.getBoundingClientRect(),
    w = pop.offsetWidth,
    hgt = pop.offsetHeight;
  pop.style.position = "fixed";
  pop.style.left =
    Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + "px";
  pop.style.top =
    (r.bottom + 8 + hgt > innerHeight - 8
      ? Math.max(8, r.top - hgt - 8)
      : r.bottom + 8) + "px";
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-info]");
  if (b) {
    if (b.getAttribute("aria-expanded") === "true") infoCloseAll();
    else infoOpen(b);
    return;
  }
  if (!e.target.closest(".info-pop")) infoCloseAll();
});
window.addEventListener("resize", infoCloseAll);
window.addEventListener(
  "scroll",
  (e) => {
    if (!(e.target.closest && e.target.closest(".info-pop"))) infoCloseAll();
  },
  { capture: true, passive: true },
);

// VENTANA DE AMPLIACIÓN (matriz del Histórico y gráficos de «Escenarios y Wish List»)
// El botón ⛶ de cada bloque pasa ESE MISMO bloque de la pantalla (con sus controles) a una ventana grande y lo devuelve al cerrar: no se duplica
// nada ni se repinta aparte, así que todo lo que ya funciona (vistas del gráfico, «Agrupar por», la lista de escenarios guardados con su casilla de
// comparar, arrastrar en el Gantt) sigue funcionando dentro de la ventana. En «Escenarios y Wish List» la ventana trae pestañas para pasar de un
// gráfico a otro sin cerrarla. Se cierra con ✕, Esc o un clic fuera. `activate`: el bloque es una pestaña de la pantalla y necesita su clase
// `active` mientras está en la ventana (el Gantt solo se repinta si su pestaña está activa).
const ZOOM_SETS = {
  matrix: {
    title: "Histórico de productividad por módulo y variedad",
    filters: () => expFilterText("hist"),
    tabs: [
      {
        id: "matrix",
        label: "",
        el: "prodMatrixBody",
        after: () => {
          renderProductivity();
          scrollProdToCurrent();
        },
      },
    ], // al abrir y al cerrar se repinta: el ancho fijo es solo de la ventana
  },
  sim: {
    title: "Escenarios y Wish List",
    filters: () => expFilterText("sim"),
    extra: "simGroupBy",
    tabs: [
      // `dentro`: bloque que, mientras la ventana está abierta, se pone junto al gráfico (la lista de escenarios vive en el panel derecho de la pantalla): así se marcan y
      // desmarcan escenarios sin salir de la ventana. Con la pantalla apilada (menos de 1100 px) ya está dentro del gráfico y no se mueve.
      {
        id: "sim",
        label: "Curva semanal y escenarios",
        el: "zoomSim",
        dentro: "scenPanel",
      },
      {
        id: "edit",
        label: "Editor de Ajustes",
        el: "simTabEdit",
        activate: true,
        noGroup: true,
        fluido: true,
        after: () => {
          if (typeof simTabRefresh === "function") simTabRefresh("edit");
        },
      }, // la tabla se reajusta al alto de la ventana (editGridHeight)
      {
        id: "gantt",
        label: "Gantt de poda",
        el: "simTabGantt",
        activate: true,
        noGroup: true,
        fluido: true,
        after: () => {
          if (typeof renderGanttEdit === "function") renderGanttEdit();
        },
      },
      { id: "consol", label: "Consolidado", el: "simTabWeek", activate: true }, // el panel completo: aporte por grupo, consolidado semana a semana y el gráfico del aporte
    ],
  },
};
const ZOOM_OF = {
  matrix: ["matrix", "matrix"],
  sim: ["sim", "sim"],
  consol: ["sim", "consol"],
  aporte: ["sim", "consol"],
  gantt: ["sim", "gantt"],
  edit: ["sim", "edit"],
};
let _zoom = null; // { set, cur, dentro, extra }: lo que está movido a la ventana (cur = bloque de la pestaña, dentro = el que va dentro de ese bloque, extra = el selector «Agrupar por»)

function zoomPut(el, activate) {
  const rec = {
    el,
    parent: el.parentNode,
    next: el.nextSibling,
    activate: !!activate,
    activeBefore: el.classList.contains("active"),
  };
  if (activate) el.classList.add("active");
  return rec;
}
function zoomRestore(rec) {
  const ref = rec.next && rec.next.parentNode === rec.parent ? rec.next : null;
  rec.parent.insertBefore(rec.el, ref);
  if (rec.activate && !rec.activeBefore) rec.el.classList.remove("active");
}
// Devuelve a su sitio lo que la pestaña tenía en la ventana (primero lo que iba dentro del bloque, luego el bloque).
function zoomQuitar(z) {
  if (z.dentro) {
    zoomRestore(z.dentro);
    z.dentro = null;
  }
  if (z.cur) {
    zoomRestore(z.cur);
    z.cur = null;
  }
}

function zoomShowTab(id) {
  const set = _zoom.set,
    t = set.tabs.find((x) => x.id === id) || set.tabs[0];
  const el = $(t.el);
  if (!el) return;
  zoomQuitar(_zoom);
  _zoom.cur = zoomPut(el, t.activate);
  $("zoomBody").appendChild(el);
  const dentro = t.dentro && $(t.dentro);
  if (dentro && !el.contains(dentro)) {
    _zoom.dentro = zoomPut(dentro);
    el.appendChild(dentro);
  }
  $("zoomTabs")
    .querySelectorAll("[data-ztab]")
    .forEach((b) => b.classList.toggle("on", b.dataset.ztab === t.id));
  // Pestañas «fluidas» (Gantt de poda y Editor de Ajustes): la cabecera de la ventana (título, filtros y pestañas) deja de estar fija y sube al bajar; todo se desplaza junto (ver .zoom-fluido en styles.css).
  const caja = $("zoomModal").querySelector(".zoom-modal");
  caja.classList.toggle("zoom-fluido", !!t.fluido);
  caja.scrollTop = 0;
  if (_zoom.extra) _zoom.extra.el.style.display = t.noGroup ? "none" : ""; // «Agrupar por» solo vale para el apilado, la cobertura por grupo y el aporte
  setTimeout(() => {
    resizeAllCharts();
    if (t.after) t.after();
  }, 30);
}
function openZoom(key) {
  const k = ZOOM_OF[key];
  if (!k) return;
  const set = ZOOM_SETS[k[0]];
  if (_zoom) {
    if (_zoom.set === set) zoomShowTab(k[1]);
    return;
  }
  _zoom = { set, cur: null, dentro: null, extra: null };
  $("zoomTitle").textContent = set.title;
  $("zoomFilters").textContent = set.filters(); // los filtros activos, ya que no se ven detrás de la ventana
  $("zoomTabs").innerHTML =
    set.tabs.length > 1
      ? set.tabs
          .map(
            (t) =>
              `<button type="button" class="zoom-tab" data-ztab="${t.id}" role="tab">${t.label}</button>`,
          )
          .join("")
      : "";
  if (set.extra && $(set.extra)) {
    _zoom.extra = zoomPut($(set.extra));
    $("zoomExtras").appendChild($(set.extra));
  }
  $("zoomModal").hidden = false;
  zoomShowTab(k[1]);
}
function closeZoom() {
  if (!_zoom) return;
  const z = _zoom,
    last = z.set.tabs.find((t) => z.cur && t.el === z.cur.el.id);
  _zoom = null;
  zoomQuitar(z);
  if (z.extra) {
    z.extra.el.style.display = "";
    zoomRestore(z.extra);
  }
  $("zoomModal").hidden = true;
  $("zoomModal").querySelector(".zoom-modal")?.classList.remove("zoom-fluido");
  setTimeout(() => {
    resizeAllCharts();
    if (last && last.after) last.after();
  }, 30);
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-zoom]");
  if (b) {
    openZoom(b.dataset.zoom);
    return;
  }
  const t = e.target.closest("[data-ztab]");
  if (t && _zoom) zoomShowTab(t.dataset.ztab);
});
$("zoomClose")?.addEventListener("click", closeZoom);
$("zoomModal")?.addEventListener("click", (e) => {
  if (e.target.id === "zoomModal") closeZoom();
});
// Esc cierra una sola cosa por pulsación, la que está más arriba: la ventanita ⓘ, el aviso de calidad de datos, la ampliación y, al final, el cajón de Carga de Datos.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || infoCloseAll() || hideDataQualityModal()) return;
  if (_zoom) closeZoom();
  else setDataDrawer(false);
});
let _zoomMatrixResizeTimer = null;
window.addEventListener("resize", () => {
  if (!_zoom || _zoom.set !== ZOOM_SETS.matrix) return;
  clearTimeout(_zoomMatrixResizeTimer);
  _zoomMatrixResizeTimer = setTimeout(() => {
    if (_zoom && _zoom.set === ZOOM_SETS.matrix) renderProductivity();
  }, 150);
}); // la ventana de la matriz reparte el ancho al cambiar el tamaño (con debounce)

// Panel lateral de "Carga de Datos" (el único cajón lateral de la aplicación). Al abrirse, el foco pasa a su botón de cerrar (así Esc y el teclado
// actúan sobre él); al cerrarse con el foco dentro, vuelve al botón que lo abre.
function setDataDrawer(open) {
  const drawer = $("dataDrawer");
  if (!drawer || drawer.classList.contains("open") === open) return;
  if (open && typeof ForecastSimulador !== "undefined") {
    ForecastSimulador.setDrawerOpen?.(false);
  }
  const focoDentro = drawer.contains(document.activeElement);
  drawer.classList.toggle("open", open);
  drawer.setAttribute("aria-hidden", String(!open));
  if (open) $("closeDrawer")?.focus();
  else if (focoDentro) $("openDataDrawer")?.focus();
}
$("openDataDrawer")?.addEventListener("click", () => setDataDrawer(true));
$("closeDrawer")?.addEventListener("click", () => setDataDrawer(false));

// Notificaciones Toast
document.querySelectorAll("[data-toast]").forEach((b) => {
  b.addEventListener("click", () =>
    showToast(`${b.dataset.toast} — próximamente`),
  );
});

// Cada pantalla se abre arriba (y la página también al cargar o recargar): la ventana es una sola y conservaba el scroll
// de la pantalla anterior (o el que el navegador restauraba). «instant» porque la hoja de estilos tiene scroll suave.
function scrollPageToTop() {
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
}

// Navegación entre Pestañas
document.querySelectorAll(".tab").forEach((b) => {
  b.addEventListener("click", () => {
    setDataDrawer(false); // el cajón tapa parte de la pantalla nueva
    if (b.dataset.page !== "forecast" && typeof ForecastSimulador !== "undefined") {
      ForecastSimulador.onPageHide?.();
    }
    document
      .querySelectorAll(".nav-item.tab")
      .forEach((x) =>
        x.classList.toggle(
          "active",
          x === b || x.dataset.page === b.dataset.page,
        ),
      );
    document
      .querySelectorAll(".page")
      .forEach((p) =>
        p.classList.toggle("active", p.id === "page-" + b.dataset.page),
      );
    setHeader(b.dataset.page);
    scrollPageToTop();

    if (b.dataset.page === "history") renderHistory();
    if (b.dataset.page === "forecast" && typeof ForecastView !== "undefined") {
      ForecastView.init();
    }
    if (b.dataset.page === "editor-datos" && typeof EditorDatos !== "undefined") {
      EditorDatos.init();
    }
    if (b.dataset.page === "curves") {
      renderCurvePreview();
      renderCurveExplorer();
      mcRenderActive();
    }
    if (b.dataset.page === "gantt")
      loadGanttPantalla()
        .then(() => renderGantt())
        .catch((e) => console.warn(e.message));
    // Los gráficos de una pestaña oculta (display:none) se inicializan a tamaño 0; hay que
    // forzar un resize al mostrarla. setTimeout (no rAF): rAF no dispara con la pestaña en
    // segundo plano en algunos navegadores/entornos.
    setTimeout(resizeAllCharts, 0);
    // Mismo problema con Tabulator: si se creó (o se le puso data) con el panel oculto,
    // las filas quedan en el modelo interno pero nunca se pintan en el DOM.
    if (b.dataset.page === "sim") {
      scheduleRenderSim();
      setTimeout(redrawGridTables, 0);
    }
  });
});

// "Letra grande": un solo botón agranda TODOS los textos (CSS: --fs) y los de los gráficos
// (fontScale). Se recuerda en este navegador. Aquí no se usa el zoom del navegador/CSS porque
// descoloca el globo (tooltip) de los gráficos: señalaría otra semana que la que tocas.
const BIGTEXT_KEY = "acp_dashboard_bigtext_v1";
const BIGTEXT_SCALE = 1.3;

function applyBigText(on) {
  document.documentElement.style.setProperty(
    "--fs",
    on ? String(BIGTEXT_SCALE) : "1",
  );
  document.documentElement.classList.toggle("big-text", on);
  const btn = $("bigTextBtn");
  if (btn) {
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.lastChild.textContent = on ? " Letra normal" : " Letra grande";
  }
}

// Menú lateral: en escritorio se oculta/muestra con «side-off» (recordado); en tablet/móvil (<= 900px) funciona como cajón deslizable.
const SIDEBAR_KEY = "acp_dashboard_sidebar_v1";
const MOBILE_SIDEBAR_MQ = "(max-width: 900px)";

function isMobileSidebarMode() {
  return Boolean(window.matchMedia?.(MOBILE_SIDEBAR_MQ).matches);
}

function setMobileSidebarOpen(open) {
  document.documentElement.classList.toggle("mobile-side-open", open);
  const btn = $("sideToggle");
  if (btn && isMobileSidebarMode()) {
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.setAttribute(
      "aria-label",
      open ? "Ocultar el menú lateral" : "Mostrar el menú lateral",
    );
    btn.title = open ? "Ocultar el menú lateral" : "Mostrar el menú lateral";
  }
}

function applySidebar(off) {
  document.documentElement.classList.toggle("side-off", off);
  const btn = $("sideToggle");
  if (btn) {
    const mobile = isMobileSidebarMode();
    const expanded = mobile
      ? document.documentElement.classList.contains("mobile-side-open")
      : !off;
    btn.setAttribute("aria-expanded", expanded ? "true" : "false");
    const t = expanded
      ? "Ocultar el menú lateral para ganar espacio"
      : "Mostrar el menú lateral";
    btn.setAttribute(
      "aria-label",
      expanded ? "Ocultar el menú lateral" : "Mostrar el menú lateral",
    );
    btn.title = t;
  }
}

function initSidebarToggle() {
  applySidebar(document.documentElement.classList.contains("side-off"));
  $("sideToggle")?.addEventListener("click", () => {
    if (isMobileSidebarMode()) {
      const next =
        !document.documentElement.classList.contains("mobile-side-open");
      setMobileSidebarOpen(next);
      return;
    }
    const off = !document.documentElement.classList.contains("side-off");
    applySidebar(off);
    try {
      localStorage.setItem(SIDEBAR_KEY, off ? "off" : "on");
    } catch {
      /* noop */
    }
    // El contenido cambia de ancho: los gráficos y las tablas se ajustan al terminar el movimiento.
    setTimeout(() => {
      window.dispatchEvent(new Event("resize"));
      resizeAllCharts();
      redrawGridTables();
    }, 260);
  });
  $("sidebarBackdrop")?.addEventListener("click", () =>
    setMobileSidebarOpen(false),
  );
  $("appSidebar")?.addEventListener("click", (e) => {
    if (isMobileSidebarMode() && e.target.closest(".nav-item")) {
      setMobileSidebarOpen(false);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      document.documentElement.classList.contains("mobile-side-open")
    ) {
      setMobileSidebarOpen(false);
    }
  });
  window
    .matchMedia?.(MOBILE_SIDEBAR_MQ)
    .addEventListener?.("change", (ev) => {
      if (!ev.matches) setMobileSidebarOpen(false);
      applySidebar(document.documentElement.classList.contains("side-off"));
    });
}

function initBigText() {
  let on = false;
  try {
    on = localStorage.getItem(BIGTEXT_KEY) === "1";
  } catch {
    /* sin almacenamiento: queda en normal */
  }
  applyBigText(on);
  $("bigTextBtn")?.addEventListener("click", () => {
    const next = !document.documentElement.classList.contains("big-text");
    applyBigText(next);
    try {
      localStorage.setItem(BIGTEXT_KEY, next ? "1" : "0");
    } catch {
      /* noop */
    }
    // Los gráficos dibujan su texto en canvas: hay que repintarlos con la letra nueva.
    const page = document
      .querySelector(".page.active")
      ?.id.replace("page-", "");
    const redraw = {
      sim: renderSim,
      gantt: () => {
        if (typeof renderGantt === "function") renderGantt();
      },
      history: renderHistory,
      curves: () => {
        renderCurvePreview();
        renderCurveExplorer();
        mcRenderActive();
      },
    }[page];
    if (redraw) redraw();
    setTimeout(() => {
      resizeAllCharts();
      redrawGridTables();
    }, 0);
  });
}

// FECHAS DE SIEMBRA — edad de la planta (columna "Edad" del cuadro de Histórico)
// Filas (Fundo, Módulo, Variedad, Siembra) que datosBD.js lee de la base del servidor y se guardan en este navegador,
// independientes del presupuesto. Se unen por Fundo + Módulo + Variedad (no traen Condición). Convención:
// toda campaña empieza el 1 de mayo, así que la edad en una campaña son los años entre la fecha de siembra y el
// 1 de mayo del año en que esa campaña empieza (26/27 -> 1 de mayo de 2026). Sembrada después de esa fecha, o sin
// fecha en la base: no hay edad y se muestra «—» (nunca se inventa).
const SOWING_STORAGE_KEY = "acp_dashboard_sowing_v1";
const CAMPAIGN_START_MD = { month: 5, day: 1 };
let SOWING = { fileName: null, savedAt: null, items: new Map() }; // clave -> { iso: 'YYYY-MM-DD', fundo, module, variety }

const sowingKey = (fundo, module, variety) =>
  [norm(fundo).toUpperCase(), norm(module), clean(variety)].join("|");

// Filas de la base (objetos con los encabezados) -> Map clave -> { iso, fundo, module, variety }. La fecha puede venir como
// número de serie de Excel o como texto AAAA-MM-DD / DD/MM/AAAA; sin fecha o repetida (se queda la primera), la fila se salta.
function parseSowingRows(data) {
  const items = new Map();
  data.forEach((o) => {
    const fundo = norm(pick(o, ["Fundo", "Empresa"]));
    const module = norm(pick(o, ["Modulo", "Módulo", "Mód"]));
    const variety = norm(pick(o, ["Variedad"]));
    if (!fundo || !module || !variety) return;
    const raw = pick(o, ["Siembra", "Fecha de siembra", "Fecha siembra"]);
    let iso = excelSerialToIso(raw);
    if (!iso && typeof raw === "string") {
      let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
      if (m) iso = `${m[1]}-${m[2]}-${m[3]}`;
      else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(raw.trim())))
        iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    }
    if (!iso) return;
    const k = sowingKey(fundo, module, variety);
    if (!items.has(k)) items.set(k, { iso, fundo, module, variety });
  });
  return items;
}

function persistSowing() {
  try {
    localStorage.setItem(
      SOWING_STORAGE_KEY,
      JSON.stringify({
        fileName: SOWING.fileName,
        savedAt: SOWING.savedAt,
        items: [...SOWING.items.values()],
      }),
    );
    return true;
  } catch {
    return false;
  }
}

function loadSowing() {
  try {
    const o = JSON.parse(localStorage.getItem(SOWING_STORAGE_KEY) || "null");
    if (!o || !Array.isArray(o.items)) return;
    SOWING = {
      fileName: o.fileName || null,
      savedAt: o.savedAt || null,
      items: new Map(
        o.items.map((it) => [sowingKey(it.fundo, it.module, it.variety), it]),
      ),
    };
  } catch {
    /* sin fechas guardadas */
  }
}

function clearSowing() {
  SOWING = { fileName: null, savedAt: null, items: new Map() };
  try {
    localStorage.removeItem(SOWING_STORAGE_KEY);
  } catch {
    /* noop */
  }
  renderSowingStatus();
}

// "1 de mayo de 2026" para la campaña "26/27".
function sowingStartLabel(campaign) {
  return `${CAMPAIGN_START_MD.day} de mayo de ${campaignOrder(campaign) || "—"}`;
}

// Edad (años, un decimal) de un módulo+variedad en una campaña: { text, title }. Siempre explica por qué falta.
function sowingAge(fundo, module, variety, campaign) {
  const start = campaignOrder(campaign);
  if (!start) return { text: "—", title: "" };
  const it = SOWING.items.get(sowingKey(fundo, module, variety));
  if (!it) {
    return {
      text: "—",
      title: SOWING.items.size
        ? "Este módulo y variedad no tienen fecha de siembra en la base del servidor"
        : "Sin fechas de siembra: se leen de la base del servidor (Carga de Datos → Recargar)",
    };
  }
  const [y, m, d] = it.iso.split("-").map(Number);
  const years =
    (Date.UTC(start, CAMPAIGN_START_MD.month - 1, CAMPAIGN_START_MD.day) -
      Date.UTC(y, m - 1, d)) /
    (365.25 * 86400000);
  if (years < 0)
    return {
      text: "—",
      title: `Sembrada el ${d}/${m}/${y}, después del ${sowingStartLabel(campaign)}: todavía no empezaba la campaña`,
    };
  return { text: f1(years), title: `Sembrada el ${d}/${m}/${y}` };
}

// Estado en "Carga de Datos": cuántas combinaciones del presupuesto tienen fecha y cuáles no.
function renderSowingStatus() {
  const el = $("sowingStatus");
  if (!el) return;
  if (!SOWING.items.size) {
    el.className = "status warn";
    el.textContent =
      "Sin fechas de siembra: la base del servidor no las trae o no hay servidor; la columna Edad de Histórico muestra «—».";
    return;
  }
  const combos = new Map();
  rows.forEach((r) =>
    combos.set(
      sowingKey(r.company, r.module, r.variety),
      `${r.variety} (${r.company}) Mód ${r.module}`,
    ),
  );
  const sin = [...combos]
    .filter(([k]) => !SOWING.items.has(k))
    .map(([, l]) => l);
  const sobran = [...SOWING.items.keys()].filter((k) => !combos.has(k)).length;
  el.className = "status ok";
  let html = `<b>${escapeHtml(SOWING.fileName || "Fechas de siembra")}</b>: ${fmt(SOWING.items.size)} fechas.`;
  if (combos.size) {
    html += ` ${fmt(combos.size - sin.length)} de ${fmt(combos.size)} combinaciones módulo-variedad del presupuesto tienen fecha.`;
    if (sin.length)
      html += `<br><span style="color:#805814">Sin fecha (muestran «—»): ${escapeHtml(sin.slice(0, 6).join(" · "))}${sin.length > 6 ? ` … y ${sin.length - 6} más` : ""}.</span>`;
    if (sobran)
      html += `<br><span style="color:#6d7f78">${fmt(sobran)} fila${sobran === 1 ? "" : "s"} de la base no corresponde${sobran === 1 ? "" : "n"} a ningún módulo-variedad del presupuesto cargado.</span>`;
  }
  el.innerHTML = html;
}

// Presupuesto guardado con una versión anterior del lector: se avisa claramente que hay que volver a leerlo del servidor — nunca se muestran como ciertos
// los avisos ni los kg calculados con la lectura vieja. (El del servidor lo vuelve a leer datosBD.js; si no puede, llama aquí con avisarSiempre.)
function refreshStaleBudget(avisarSiempre = false) {
  if (_persistedBudget?.stats?.origen === "servidor" && !avisarSiempre) return;
  const name = _persistedBudget?.stats?.fileName;
  const msg = `El presupuesto guardado${name ? ` (${name})` : ""} se calculó con una versión anterior de la aplicación. Ábrela con el servidor encendido y pulsa «Recargar» en "Carga de Datos": hasta entonces, algunos kg por semana y los avisos de calidad pueden no corresponder a la lectura actual (por ejemplo, bloques de "Test Block").`;
  if ($("budgetStatus")) {
    $("budgetStatus").className = "status warn";
    $("budgetStatus").textContent = msg;
  }
  const overlay = $("dataQualityModal"),
    body = $("dqmBody");
  if (overlay && body) {
    body.innerHTML = `<div class="status warn" style="margin:0">${escapeHtml(msg)}</div>`;
    overlay.hidden = false;
  }
}

// 11. INICIALIZACIÓN DE LA APLICACIÓN
const _persistedBudget = loadPersistedBudget();
const _budgetStale =
  !!_persistedBudget?.payload?.data &&
  persistedParserVersion(_persistedBudget) !== BUDGET_PARSER_VERSION;
if (_persistedBudget?.payload?.data) {
  try {
    DATA = _persistedBudget.payload.data;
    CURVE_TABLE = _persistedBudget.payload.curveTable || {};
    PODA_META = _persistedBudget.payload.podaMeta || {};
    rows = DATA.rows;
    // Igual que en applyDataset(): nunca confiar en el weeks/months guardado (podría venir de
    // una sesión anterior con otra convención de mes) — siempre recalculado fresco.
    ({ weeks, months } = buildCampaignCalendar());
    DATA.weeks = weeks;
    DATA.months = months;
    lastDataSavedAt = _persistedBudget.savedAt || null;

    if ($("budgetStatus")) {
      const s = _persistedBudget.stats || {};
      $("budgetStatus").className = "status ok";
      $("budgetStatus").textContent =
        `Presupuesto guardado en este navegador${s.fileName ? " (" + s.fileName + ")" : ""}: ${fmt(s.blocks || DATA.rows.length)} bloques, ${fmt(s.totalKg || 0)} kg.`;
    }
    if (_persistedBudget.stats && !_budgetStale) {
      renderBudgetSummary(_persistedBudget.stats);
      showDataQualityModal(_persistedBudget.stats, _persistedBudget.savedAt);
    }
  } catch (e) {
    console.warn(
      "No se pudo restaurar el presupuesto guardado, uso el original:",
      e,
    );
    clearPersistedBudget();
  }
}

loadSowing();
const _persistedHist = loadPersistedHistory();
if (_persistedHist) {
  state.history = _persistedHist.rows.map((r) => ({
    ...r,
    engineer: engineerForModule(r.module),
  }));
  state.historyProductivity = _persistedHist.productivity;
  if ($("histStatus")) {
    $("histStatus").className = "status ok";
    $("histStatus").textContent =
      `Histórico guardado en este navegador${_persistedHist.fileName ? " (" + _persistedHist.fileName + ")" : ""}: ${fmt(state.history.length)} filas · ${uniq(state.history.map((r) => r.campaign)).length} campaña(s).`;
  }
}
loadCurves();
podaMatrixLoad();
initNotifications();
initBigText();
initSidebarToggle();
wireCheckboxFilters();
initWishModule(); // antes que Escenarios: su primer dibujo ya necesita los precios guardados
initEscenarioModule();
initMatrizCurvas();
initExportaciones();
initGanttModule();
renderCurveLibrary();
renderCurvePreview();
renderCurveExplorer();
historyFilters(true);
renderHistory();

// Pantalla inicial: Escenarios y Wish List (o hash válido #forecast / #history / #curves).
const _initialPage = /^#(sim|forecast|history|curves)$/.test(location.hash)
  ? location.hash.slice(1)
  : "sim";
const htab = [...document.querySelectorAll(".nav-item.tab")].find(
  (x) => x.dataset.page === _initialPage,
);
if (htab) htab.click();
setHeader(_initialPage);
renderSowingStatus();
podaMatrixRenderStatus();
if (_budgetStale) refreshStaleBudget();
