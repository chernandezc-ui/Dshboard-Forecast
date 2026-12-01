// MATRIZ DE SEMANAS ÓPTIMAS DE PODA — factor de rendimiento por variedad, semana de poda y tipo de año
// Sale del Excel del presupuesto original (F-PYA.001), hoja «Curvas y Matrices», bloque «MATRIZ DE SEMANAS
// OPTIMAS DE PODA»: Variedad | Semana | Año Frío | Año Neutral | Año Caliente. Cada número es el factor de
// rendimiento de podar esa variedad esa semana, en ese tipo de año: 1,00 = la semana óptima (produce el
// 100 % de los kg), 0,86 = produce el 86 %. Con él, Escenarios y Wish List estiman solos, sin controles, cuántos kg
// se ganan o se pierden al mover la semana de poda (ver podaKgRatio en escenario.js).
//
// Se lee de la base del servidor (datosBD.js, «Recargar» en «Carga de Datos») y se edita en «Matriz y Curvas»; se guarda en este navegador, aparte
// del presupuesto. Una variedad o semana que no esté en la matriz NO se inventa: no tiene factor.
//
// Depende de globals de app.js (todos se usan dentro de funciones, nunca al cargar este archivo): $, rows,
// clean, norm, num, fmt, escapeHtml, pick.

const PODA_MATRIX_KEY = "acp_dashboard_podamatrix_v1";
const PODA_YEAR_TYPES = [
  { key: "frio", label: "Año frío" },
  { key: "neutral", label: "Año neutral" },
  { key: "caliente", label: "Año caliente" },
];
// Tipo de año con el que se calcula (índice de PODA_YEAR_TYPES). El Excel del presupuesto usa siempre «Año Neutral»
// en sus fórmulas (Histórico Cosecha, columnas «Propuesta Poda»): aquí igual. Para otro año, cambiar solo este número.
const PODA_YEAR_TYPE = 1;

// Tipo de año POR CAMPAÑA (se rotula en el encabezado de cada campaña del Editor de Ajustes, escenario.js). Sin rótulo vale PODA_YEAR_TYPE (neutral,
// como el Excel). Cambia el factor de la matriz con que se calculan el efecto de mover la poda (podaKgRatio), el kg/planta calculado y el Gantt de esa
// campaña. Es un supuesto del clima de la campaña, no una decisión de un escenario: vale igual para todos los escenarios (así se comparan en las
// mismas condiciones) y se guarda en este navegador. Solo se guardan las campañas con un tipo distinto del neutral.
const PODA_YEARS_KEY = "acp_dashboard_yeartypes_v1";
let PODA_YEAR_BY_CAMPAIGN = {};
// Lee lo guardado en el navegador; trabajoBD.js lo vuelve a llamar si, al abrir, la base del servidor trae un tipo de año más reciente.
function podaYearsReload() {
  PODA_YEAR_BY_CAMPAIGN = {};
  try {
    const saved = JSON.parse(localStorage.getItem(PODA_YEARS_KEY) || "{}");
    Object.keys(saved || {}).forEach((c) => {
      if (saved[c] === 0 || saved[c] === 2) PODA_YEAR_BY_CAMPAIGN[c] = saved[c];
    });
  } catch {
    /* sin almacenamiento o dato dañado: todo neutral */
  }
}
podaYearsReload();

// Desde 28/29 la proyección no usa la matriz de poda (igual que el Forecast / BD_ARA): el clima de esas campañas es la matriz ENOS del Forecast.
// Mover la poda ahí solo corre la cosecha en el tiempo, sin cambiar los kg, y el tipo de año no aplica.
const podaConMatriz = (campaign) => {
  const m = /^(\d{2})\//.exec(String(campaign || ""));
  return !m || +m[1] < 28;
};

// Índice de PODA_YEAR_TYPES de una campaña (0 frío, 1 neutral, 2 caliente); neutral desde 28/29 (sin matriz de poda).
function podaYearIdx(campaign) {
  if (!podaConMatriz(campaign)) return PODA_YEAR_TYPE;
  const i = PODA_YEAR_BY_CAMPAIGN[campaign];
  return i === 0 || i === 2 ? i : PODA_YEAR_TYPE;
}

function podaYearSet(campaign, idx) {
  if (idx === 0 || idx === 2) PODA_YEAR_BY_CAMPAIGN[campaign] = idx;
  else delete PODA_YEAR_BY_CAMPAIGN[campaign];
  try {
    localStorage.setItem(PODA_YEARS_KEY, JSON.stringify(PODA_YEAR_BY_CAMPAIGN));
  } catch {
    /* sin almacenamiento: vale esta sesión */
  }
  if (typeof TrabajoBD !== "undefined")
    TrabajoBD.guardarTiposAnio(PODA_YEAR_BY_CAMPAIGN); // con servidor, también a datos/dashboard.db (trabajoBD.js)
}

// «26/27: año frío; 27/28: año caliente» (solo las campañas con un tipo distinto del neutral); '' si todas son neutrales.
function podaYearSummary() {
  return Object.keys(PODA_YEAR_BY_CAMPAIGN)
    .filter(podaConMatriz) // un rótulo viejo de 28/29 en adelante ya no se usa
    .sort((a, b) => campaignOrder(a) - campaignOrder(b))
    .map(
      (c) =>
        `${c}: ${PODA_YEAR_TYPES[PODA_YEAR_BY_CAMPAIGN[c]].label.toLowerCase()}`,
    )
    .join("; ");
}

// Corre fn() con TODAS las campañas en el tipo de año `idx` (0 frío, 1 neutral, 2 caliente) y deja lo rotulado como estaba: no escribe en el navegador ni en la base. Lo usan la
// exportación de datos y el selector «Tipo de año» del panel de curvas. Mientras corre, PODA_YEAR_FORCED es true: la curva del presupuesto del Excel (baseCurveFor, excelCurveOf)
// también se lleva a ese año, para que el presupuesto y los escenarios se comparen en las mismas condiciones.
let PODA_YEAR_FORCED = false;
function podaConTipoDeAnio(idx, fn) {
  const keep = PODA_YEAR_BY_CAMPAIGN,
    keepForced = PODA_YEAR_FORCED;
  PODA_YEAR_BY_CAMPAIGN = {};
  PODA_YEAR_FORCED = true;
  if (idx !== PODA_YEAR_TYPE)
    uniq(rows.map((r) => r.campaign)).forEach((c) => {
      PODA_YEAR_BY_CAMPAIGN[c] = idx;
    });
  try {
    return fn();
  } finally {
    PODA_YEAR_BY_CAMPAIGN = keep;
    PODA_YEAR_FORCED = keepForced;
  }
}

// byVariety: clean(variedad) -> { variety, w: { semana: [frío, neutral, caliente] } } (lo que se USA, con las ediciones);
// orig: lo mismo tal como se subió (para marcar lo editado y poder restablecerlo).
let PODA_MATRIX = {
  fileName: null,
  savedAt: null,
  byVariety: new Map(),
  orig: new Map(),
  stats: null,
};

const podaMatrixLoaded = () => PODA_MATRIX.byVariety.size > 0;

// Factor de rendimiento (0–1) de una variedad en una semana de poda y tipo de año (0 frío, 1 neutral,
// 2 caliente). null si la matriz no trae esa variedad o esa semana.
function podaFactor(variety, week, yearIdx) {
  const v = PODA_MATRIX.byVariety.get(clean(variety));
  const row = v && v.w[week];
  const f = row ? row[yearIdx] : null;
  return f != null && isFinite(f) ? f : null;
}

// Registros { variety, week, f: [frío, neutral, caliente] } -> matriz + resumen de lo leído.
function podaMatrixBuild(records) {
  const byVariety = new Map();
  const stats = {
    leidas: records.length,
    usadas: 0,
    descartadas: 0,
    repetidas: 0,
  };
  records.forEach((rec) => {
    const variety = norm(rec.variety);
    const week = rec.week;
    const f = rec.f;
    const ok =
      variety &&
      Number.isInteger(week) &&
      week >= 1 &&
      week <= 52 &&
      f.length === 3 &&
      f.every((x) => x != null && isFinite(x) && x >= 0 && x <= 2);
    if (!ok) {
      stats.descartadas++;
      return;
    }
    const k = clean(variety);
    if (!byVariety.has(k)) byVariety.set(k, { variety, w: {} });
    const v = byVariety.get(k);
    if (v.w[week]) {
      stats.repetidas++;
      return;
    }
    v.w[week] = f;
    stats.usadas++;
  });
  return { byVariety, stats };
}

// Un .csv (o una hoja ya convertida a objetos con encabezados): Variedad, Semana, Año Frío, Año Neutral, Año Caliente.
function podaMatrixFromObjects(data) {
  const records = [];
  data.forEach((o) => {
    records.push({
      variety: pick(o, ["Variedad"]),
      week: num(pick(o, ["Semana", "Semana poda", "Semana_Poda"])),
      f: [
        num(pick(o, ["Año Frio", "Año Frío", "Frio"])),
        num(pick(o, ["Año Neutral", "Neutral"])),
        num(pick(o, ["Año Caliente", "Caliente"])),
      ],
    });
  });
  return records.length && records.some((x) => norm(x.variety))
    ? records
    : null;
}

const podaCloneMap = (m) =>
  new Map(
    [...m].map(([k, v]) => [
      k,
      {
        variety: v.variety,
        w: Object.fromEntries(Object.entries(v.w).map(([w, f]) => [w, [...f]])),
      },
    ]),
  );
const podaItemsOf = (m) =>
  [...m.values()].map((v) => ({
    variety: v.variety,
    rows: Object.entries(v.w).map(([w, f]) => [+w, ...f]),
  }));
const podaMapOf = (items) =>
  podaMatrixBuild(
    items.flatMap((it) =>
      (it.rows || []).map((r) => ({
        variety: it.variety,
        week: r[0],
        f: [r[1], r[2], r[3]],
      })),
    ),
  ).byVariety;

function podaMatrixPersist() {
  try {
    BigStore.setItem(
      PODA_MATRIX_KEY,
      JSON.stringify({
        fileName: PODA_MATRIX.fileName,
        savedAt: PODA_MATRIX.savedAt,
        stats: PODA_MATRIX.stats,
        items: podaItemsOf(PODA_MATRIX.byVariety),
        orig: podaItemsOf(PODA_MATRIX.orig),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

function podaMatrixLoad() {
  try {
    const o = JSON.parse(BigStore.getItem(PODA_MATRIX_KEY) || "null");
    if (!o || !Array.isArray(o.items)) return;
    const byVariety = podaMapOf(o.items);
    // Guardado antes de poder editar: no trae «orig» y lo guardado ES lo subido.
    const orig = Array.isArray(o.orig)
      ? podaMapOf(o.orig)
      : podaCloneMap(byVariety);
    PODA_MATRIX = {
      fileName: o.fileName || null,
      savedAt: o.savedAt || null,
      byVariety,
      orig,
      stats: o.stats || null,
    };
  } catch {
    /* sin matriz guardada */
  }
}

// ---- Edición (apartado «Matriz y Curvas»). Todo cambia PODA_MATRIX.byVariety; orig queda como se subió.

// ¿Esta celda difiere de lo subido? (una semana o variedad añadida a mano cuenta como editada)
function podaMatrixIsEdited(variety, week, yearIdx) {
  const cur = PODA_MATRIX.byVariety.get(clean(variety))?.w[week];
  const org = PODA_MATRIX.orig.get(clean(variety))?.w[week];
  if (!cur) return false;
  if (!org) return true;
  return Math.abs(cur[yearIdx] - org[yearIdx]) > 1e-12;
}

function podaMatrixEditedCount() {
  let n = 0;
  PODA_MATRIX.byVariety.forEach((v) =>
    Object.entries(v.w).forEach(([w, f]) => {
      const org = PODA_MATRIX.orig.get(clean(v.variety))?.w[w];
      f.forEach((x, i) => {
        if (!org || Math.abs(x - org[i]) > 1e-12) n++;
      });
    }),
  );
  PODA_MATRIX.orig.forEach((v) =>
    Object.keys(v.w).forEach((w) => {
      if (!PODA_MATRIX.byVariety.get(clean(v.variety))?.w[w]) n += 3;
    }),
  ); // borradas
  return n;
}

// Un valor (0 a 2). Devuelve false si no es válido (no cambia nada).
function podaMatrixSetCell(variety, week, yearIdx, value) {
  const row = PODA_MATRIX.byVariety.get(clean(variety))?.w[week];
  if (!row || value == null || !isFinite(value) || value < 0 || value > 2)
    return false;
  row[yearIdx] = value;
  return true;
}

// Añade una semana a una variedad copiando los valores de la semana más cercana (no se inventa un número: la persona los ajusta).
function podaMatrixAddWeek(variety, week) {
  const v = PODA_MATRIX.byVariety.get(clean(variety));
  if (!v || v.w[week] || !(week >= 1 && week <= 52)) return null;
  const have = Object.keys(v.w).map(Number);
  const near = closestRegisteredWeek(have, week, 52);
  v.w[week] = [...v.w[near]];
  return near;
}

// Añade una variedad copiando todas las semanas de otra (la persona las ajusta después).
function podaMatrixAddVariety(variety, fromVariety) {
  const src = PODA_MATRIX.byVariety.get(clean(fromVariety));
  const k = clean(variety);
  if (!src || !norm(variety) || PODA_MATRIX.byVariety.has(k)) return false;
  PODA_MATRIX.byVariety.set(k, {
    variety: norm(variety),
    w: Object.fromEntries(Object.entries(src.w).map(([w, f]) => [w, [...f]])),
  });
  return true;
}

// Vuelve una variedad a lo subido (si no estaba en lo subido, se quita).
function podaMatrixResetVariety(variety) {
  const k = clean(variety),
    org = PODA_MATRIX.orig.get(k);
  if (org)
    PODA_MATRIX.byVariety.set(k, podaCloneMap(new Map([[k, org]])).get(k));
  else PODA_MATRIX.byVariety.delete(k);
}

function podaMatrixResetAll() {
  PODA_MATRIX.byVariety = podaCloneMap(PODA_MATRIX.orig);
}

// Tras editar: guarda ya y repinta Escenarios y Wish List (una sola pantalla), etc. un instante después (así pegar muchas celdas repinta una vez).
let _podaRefreshTimer = null;
function podaMatrixCommit() {
  podaMatrixPersist();
  podaMatrixRenderStatus();
  clearTimeout(_podaRefreshTimer);
  _podaRefreshTimer = setTimeout(podaMatrixRefreshViews, 350);
}

// Con una matriz nueva (o sin ella) los kg de los escenarios cambian: se repinta todo lo que los muestra.
function podaMatrixRefreshViews() {
  if (!rows.length) return;
  renderScenarios();
  renderSim();
  renderEditGrid();
  if (typeof mcRenderActive === "function") mcRenderActive();
}

function podaMatrixClear() {
  PODA_MATRIX = {
    fileName: null,
    savedAt: null,
    byVariety: new Map(),
    orig: new Map(),
    stats: null,
  };
  try {
    BigStore.removeItem(PODA_MATRIX_KEY);
  } catch {
    /* noop */
  }
  podaMatrixRenderStatus();
  podaMatrixRefreshViews();
}

// Semanas de poda óptimas de una variedad (las de factor máximo, 1,00) para un tipo de año (por defecto el neutral, PODA_YEAR_TYPE):
// { weeks, text: '51 a 1', factor } o null si la variedad no está en la matriz.
function podaOptimalWeeks(variety, yearIdx = PODA_YEAR_TYPE) {
  const v = PODA_MATRIX.byVariety.get(clean(variety));
  if (!v) return null;
  const entries = Object.entries(v.w);
  const max = Math.max(...entries.map(([, f]) => f[yearIdx]));
  const weeks = entries
    .filter(([, f]) => f[yearIdx] >= max - 1e-9)
    .map(([w]) => +w);
  return {
    weeks,
    text: podaWeekRanges(weeks)
      .replace(" (cruza el año)", "")
      .replace(/–/g, " a "),
    factor: max,
  };
}

// «46–18» (la poda cruza el cambio de año) o «5–12 y 20–25»: las semanas distintas agrupadas en rangos.
function podaWeekRanges(weeks) {
  const ws = [...new Set(weeks)].sort((a, b) => a - b);
  const ranges = [];
  ws.forEach((w) => {
    const last = ranges[ranges.length - 1];
    if (last && w === last[1] + 1) last[1] = w;
    else ranges.push([w, w]);
  });
  const fmtR = ([a, b]) => (a === b ? `${a}` : `${a}–${b}`);
  if (
    ranges.length > 1 &&
    ranges[0][0] === 1 &&
    ranges[ranges.length - 1][1] === 52
  ) {
    const tail = ranges.pop();
    return [
      `${tail[0]}–${ranges[0][1]} (cruza el año)`,
      ...ranges.slice(1).map(fmtR),
    ].join(" y ");
  }
  return ranges.map(fmtR).join(" y ");
}

// Estado en «Carga de Datos»: qué trae la matriz y qué variedades del presupuesto no están en ella.
function podaMatrixRenderStatus() {
  const el = $("podaMatrixStatus");
  if (!el) return;
  if (!podaMatrixLoaded()) {
    el.className = "status warn";
    el.textContent =
      "Sin matriz de poda cargada: en Escenarios y Wish List, mover la poda solo cambia los kg de semana, no de cantidad.";
    return;
  }
  const vars = [...PODA_MATRIX.byVariety.values()];
  const weeks = vars.flatMap((v) => Object.keys(v.w).map(Number));
  el.className = "status ok";
  let html = `<b>${escapeHtml(PODA_MATRIX.fileName || "Matriz de poda")}</b>: ${fmt(vars.length)} variedades, semanas de poda ${podaWeekRanges(weeks)}, ${fmt(weeks.length)} filas × 3 tipos de año.`;
  const budgetVars = new Map();
  rows.forEach((r) => {
    if (r.base_prune != null) budgetVars.set(clean(r.variety), r.variety);
  });
  const sin = [...budgetVars]
    .filter(([k]) => !PODA_MATRIX.byVariety.has(k))
    .map(([, v]) => v);
  if (budgetVars.size) {
    html += ` ${fmt(budgetVars.size - sin.length)} de ${fmt(budgetVars.size)} variedades del presupuesto con poda están en la matriz.`;
    if (sin.length)
      html += `<br><span style="color:#805814">Sin matriz (su poda no cambia los kg): ${escapeHtml(sin.slice(0, 8).join(" · "))}${sin.length > 8 ? ` … y ${sin.length - 8} más` : ""}.</span>`;
  }
  const edited = podaMatrixEditedCount();
  if (edited)
    html += `<br><span style="color:#0c6b9e">${fmt(edited)} valor${edited === 1 ? "" : "es"} editado${edited === 1 ? "" : "s"} a mano en «Matriz y Curvas» (se pueden restablecer allí).</span>`;
  const st = PODA_MATRIX.stats;
  if (st && (st.descartadas || st.repetidas)) {
    html += `<br><span style="color:#6d7f78">${st.descartadas ? `${fmt(st.descartadas)} fila${st.descartadas === 1 ? "" : "s"} descartada${st.descartadas === 1 ? "" : "s"} (semana o factores no válidos). ` : ""}${st.repetidas ? `${fmt(st.repetidas)} repetida${st.repetidas === 1 ? "" : "s"} (se usó la primera).` : ""}</span>`;
  }
  el.innerHTML = html;
}

// Deja los registros { variety, week, f } como la matriz a usar (y como «lo de la base» para restablecer), la guarda en este navegador y repinta. Lo usa la lectura del servidor (datosBD.js).
function podaMatrixSet(records, fileName) {
  const { byVariety, stats } = podaMatrixBuild(records);
  if (!byVariety.size)
    throw new Error(
      "La tabla no tiene filas válidas (Variedad, semana 1–52 y tres factores numéricos).",
    );
  PODA_MATRIX = {
    fileName,
    savedAt: Date.now(),
    byVariety,
    orig: podaCloneMap(byVariety),
    stats,
  };
  podaMatrixPersist();
  podaMatrixRenderStatus();
  podaMatrixRefreshViews();
}
