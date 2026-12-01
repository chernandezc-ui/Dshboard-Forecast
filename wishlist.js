// WISH LIST — deseo comercial por semana vs. presupuesto y escenarios, con precio
// La hoja "Wish List" del Excel de forecast trae, por Campaña (Año) × Condición × Licenciatario,
// una curva semanal que suma 100%: cada porcentaje es la parte de los kg TOTALES de la campaña de
// ese grupo que el área comercial desea recibir esa semana (semana 13 con 2.0% de la campaña 26 =
// 2% × kg totales). Igual que el Excel original (Distribución Semanal!O565 = fila ÷ su total ×
// total del presupuesto del grupo): el wish cambia CUÁNDO, no cuánto.
//
//   Wish de un bloque = kg totales del presupuesto del bloque × curva wish de su grupo.
//
// OZ BLUE viene partido en OZ ACP / OZ UE con "Aporte_Licenciatario" (50/50, 70/30…): se combinan
// en una sola curva OZ BLUE ponderando por ese aporte. Un grupo sin curva wish NO se inventa: se
// muestra igual que el presupuesto (neutro, como "Test Block" en el Excel) y se avisa.
//
// Efecto de la semana de poda en los kg: ya va dentro de las curvas de Escenarios (curveForRow, escenario.js, con la
// matriz de semanas óptimas de poda de matrizPoda.js), así que aquí se hereda sin controles; solo se mide (podaKgDelta)
// para el aviso y la columna «Δ kg poda». El ingreso (precio × cantidad) usa esos kg a precio de tabla, semana a semana.
//
// Desde el 12/10/2026 el Wish List ya no es una pantalla aparte: vive dentro de «Escenarios y Wish List» (index.html, #page-sim).
// renderSim (escenario.js) calcula wishModel() sobre las MISMAS filas filtradas que el resto de la pantalla (una sola barra de
// filtros, un solo panel de escenarios, un solo gráfico principal) y llama a las funciones de aquí para sus tarjetas, avisos, vistas
// del gráfico, comparación de escenarios, brecha por semana y precios. Este módulo NO edita escenarios: lee state.overrides /
// state.scenarios y recalcula con aggregate(). El precio (USD/kg por semana y condición) sí se escribe aquí («Precios») y se guarda
// aparte en el navegador.
//
// Depende de globals de app.js/escenario.js/filtros.js (todos se usan dentro de funciones, nunca
// al cargar este archivo): $, rows, DATA, state, weeks, months, aggregate, getFilterValue, filterLabelOf, renderDynamicChart,
// getChartInstance, fontScale, weekAxis, weekWindow, EVERGREEN_PALETTE, fmt, f1, num, norm, clean, uniq, campaignOrder,
// currentCampaignLabel, closestAvailableCampaign, campaignWeekToIndex, parseSheetGridXml, numericTextEditor, downloadJSON,
// showToast, renderSim, podaKgDelta, podaMatrixLoaded.

const WISH_COLOR = "#203864"; // azul oscuro fijo del Wish List
const PPTO_COLOR = "#FFC000"; // amarillo fijo del Presupuesto (Ppto)
const WISH_PRICES_KEY = "acp_dashboard_prices_v1";
// Colores de las líneas de precio: tonos dorado/café, a propósito distintos de la paleta de los
// escenarios (verde/azul/morado/naranja/rojo) para que una línea de precio nunca se confunda con
// la de un escenario guardado.
const WISH_PRICE_ROWS = [
  {
    key: "convencional",
    label: "Convencional",
    short: "Conv.",
    color: "#c9a227",
  },
  { key: "organico", label: "Orgánico", short: "Org.", color: "#8d5a2b" },
];

// Las vistas del gráfico principal (cubierto/faltante, cobertura por grupo, ingreso semanal, comparar escenarios) se eligen en
// «Escenarios y Wish List», junto con las demás vistas del gráfico (SIM_VIEWS y SIM_VIEW_HELP, escenario.js); aquí solo viven sus dibujos.
// cmpHide = curvas que se quitaron de la comparación («base» y «cur»: las guardadas se eligen con state.compare, el mismo conjunto de la lista y del
// gráfico); cmpRef = contra qué curva se miden las diferencias de la tabla (por defecto el presupuesto); gapVs = contra qué se mide la brecha
// semanal (por defecto el Wish List, si hay).
const WISH_UI = {
  showPrice: false,
  syncingPrices: false,
  cmpHide: new Set(),
  cmpRef: "base",
  gapVs: null,
  cmpQuery: "",
};
let WISH_PRICES = null; // { convencional: (number|null)[52], organico: (number|null)[52] }
let wishPriceTable = null;
let _wishSaveTimer = null;

// A. LECTURA DE LA HOJA "Wish List" (función pura sobre la grilla de celdas)
function wishCampaignLabel(year) {
  return `${String(year).padStart(2, "0")}/${String((year + 1) % 100).padStart(2, "0")}`;
}

// Misma clave para leer la hoja y para buscar la curva de un bloque del presupuesto: año de la
// campaña + condición + licenciatario, sin acentos/mayúsculas/espacios ("Orgánico" = "organico").
function wishGroupKey(year, condition, licenciatario) {
  return [year, clean(condition), clean(licenciatario)].join("|");
}

function wishKeyFor(r) {
  const year = parseInt(r.campaign, 10);
  return isFinite(year)
    ? wishGroupKey(year, r.condition, r.licenciatario)
    : null;
}

// grid: filas de celdas tal como las devuelve parseSheetGridXml (índice 0 = fila 1 del Excel).
// Devuelve { curves, labels, stats }. `stats.error` (texto) si la hoja no tiene la estructura
// esperada — en ese caso `curves` queda vacío y nada se inventa.
function buildWishCurves(grid) {
  const stats = {
    sourceRows: 0,
    usedRows: 0,
    ignoredRows: 0,
    curves: 0,
    years: [],
    avisos: [],
    error: null,
  };
  const curves = {};
  const labels = {};

  // El encabezado real es la fila que tiene la columna "Criterio" (en el Excel actual, la fila 2:
  // la fila 1 solo rotula "Año 1"/"Año 2"). Las columnas de semana son las de encabezado numérico.
  let h = -1;
  for (let r = 0; r < Math.min(grid.length, 10); r++) {
    if ((grid[r] || []).some((v) => clean(v) === "criterio")) {
      h = r;
      break;
    }
  }
  if (h < 0) {
    stats.error = 'no encontré el encabezado de la hoja (columna "Criterio")';
    return { curves, labels, stats };
  }

  const { col, weekCols } = wishHeaderColumns(grid[h] || []);
  if (
    col.year == null ||
    col.cond == null ||
    (col.licStd == null && col.licDet == null) ||
    !weekCols.length
  ) {
    stats.error =
      "faltan columnas obligatorias (Año, Condicion, Licenciatario_STD y las semanas)";
    return { curves, labels, stats };
  }

  const acc = wishAccumulateRows(grid, h, col, weekCols, stats);
  wishNormalizeCurves(acc, curves, labels, stats);
  stats.curves = Object.keys(curves).length;
  stats.years = uniq(Object.values(labels).map((l) => l.year))
    .map(Number)
    .sort((a, b) => a - b);
  return { curves, labels, stats };
}

// Columnas de la hoja a partir de su encabezado: las de texto conocido (col.year, criterio, cond, aporte, licStd, licDet) y las semanas (encabezado numérico de 1 a 53).
function wishHeaderColumns(header) {
  const col = {};
  const weekCols = [];
  header.forEach((v, c) => {
    if (typeof v === "number") {
      if (isFinite(v) && v >= 1 && v <= 53)
        weekCols.push({ c, week: Math.round(v) });
      return;
    }
    const k = clean(v);
    if (k === "ano") col.year = c;
    else if (k === "criterio") col.criterio = c;
    else if (k === "condicion") col.cond = c;
    else if (k === "aportelicenciatario") col.aporte = c;
    else if (k === "licenciatariostd") col.licStd = c;
    else if (k === "licenciatariodetallado") col.licDet = c;
  });
  return { col, weekCols };
}

// Suma, por grupo (año + condición + licenciatario), el % de cada semana de las filas «WishList» válidas (ponderado por el aporte). Cuenta filas y deja los avisos en `stats`.
function wishAccumulateRows(grid, h, col, weekCols, stats) {
  const acc = {};
  for (let r = h + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row || row[col.year] === undefined || row[col.year] === "") continue;
    const year = Number(row[col.year]);
    if (!isFinite(year)) continue;
    stats.sourceRows++;
    if (col.criterio != null && clean(row[col.criterio]) !== "wishlist") {
      stats.ignoredRows++;
      continue;
    }

    const cond = norm(row[col.cond]);
    const det = col.licDet != null ? norm(row[col.licDet]) : "";
    const lic = breederLabel(
      (col.licStd != null ? norm(row[col.licStd]) : "") || det,
    );
    if (!cond || !lic) {
      stats.avisos.push(
        `Fila ${r + 1} de la hoja Wish List sin condición o licenciatario: se ignoró.`,
      );
      continue;
    }
    let aporte = 1;
    if (
      col.aporte != null &&
      row[col.aporte] !== undefined &&
      row[col.aporte] !== ""
    )
      aporte = Number(row[col.aporte]);
    if (!isFinite(aporte) || aporte < 0) {
      stats.avisos.push(
        `Fila ${r + 1} de la hoja Wish List (${lic} · ${cond}): Aporte_Licenciatario no válido, se ignoró.`,
      );
      continue;
    }

    const key = wishGroupKey(year, cond, lic);
    const g =
      acc[key] ||
      (acc[key] = { year, cond, lic, pct: Array(52).fill(0), parts: [] });
    g.parts.push({ detalle: det || lic, aporte });
    weekCols.forEach(({ c, week }) => {
      const v = Number(row[c]);
      if (!isFinite(v) || v === 0) return;
      // La semana 17 aparece al inicio y al final de la ventana de 53 columnas: ambas caen en la
      // misma casilla del ciclo de 52 semanas y se suman (en los datos reales nunca coinciden).
      const i = campaignWeekToIndex(week);
      if (i !== null) g.pct[i] += aporte * v;
    });
    stats.usedRows++;
  }
  return acc;
}

// Pasa cada grupo acumulado a curva (÷ su total) y a rótulo; el grupo vacío no se usa.
function wishNormalizeCurves(acc, curves, labels, stats) {
  Object.entries(acc).forEach(([key, g]) => {
    const total = g.pct.reduce((a, b) => a + b, 0);
    const name = `${g.lic} · ${g.cond} (${wishCampaignLabel(g.year)})`;
    if (!(total > 0)) {
      stats.avisos.push(
        `${name}: la curva Wish List está vacía (suma 0): no se usó.`,
      );
      return;
    }
    // Igual que el Excel: la curva se normaliza a 100% (÷ su propio total); si se aleja de 100%
    // por más que ruido de redondeo, se avisa para que se revise el Aporte o los porcentajes.
    if (Math.abs(total - 1) > 0.001) {
      stats.avisos.push(
        `${name}: la curva Wish List suma ${(total * 100).toFixed(1)}% en vez de 100% (revisa los porcentajes o Aporte_Licenciatario): se normalizó a 100%.`,
      );
    }
    curves[key] = g.pct.map((v) => v / total);
    labels[key] = {
      year: g.year,
      condition: g.cond,
      licenciatario: g.lic,
      parts: g.parts.length > 1 ? g.parts : null,
    };
  });
}

// Grupos (licenciatario · condición · campaña) del presupuesto que NO tienen curva wish — se
// muestran neutros (igual al presupuesto). Devuelve [{ label, kg }] ordenado de mayor a menor.
function wishGroupsWithoutCurve(blocks, wish) {
  const m = new Map();
  blocks.forEach((r) => {
    const key = wishKeyFor(r);
    if (key && wish && wish.curves[key]) return;
    const label = `${r.licenciatario || "Sin breeder"} · ${r.condition || "Sin condición"} (${r.campaign})`;
    m.set(label, (m.get(label) || 0) + (+r.kg || 0));
  });
  return [...m.entries()]
    .map(([label, kg]) => ({ label, kg }))
    .sort((a, b) => b.kg - a.kg);
}

// Lee la hoja "Wish List" (opcional) desde su cuadrícula (la que arma datosBD.js con lo que entrega el servidor): { wish: {curves, labels} | null, stats }. `blocks` = bloques ya construidos del
// presupuesto, para avisar qué grupos quedan sin curva wish.
function wishFromGrid(grid, name, blocks) {
  const res = buildWishCurves(grid);
  const wish = Object.keys(res.curves).length
    ? { curves: res.curves, labels: res.labels }
    : null;
  const sinCurva = wish
    ? wishGroupsWithoutCurve(blocks, wish)
        .filter((g) => g.kg > 0)
        .map((g) => `${g.label}: ${fmt(g.kg)} kg`)
    : [];
  return { wish, stats: { ...res.stats, sheet: name, sinCurva } };
}

// B. CÁLCULO (funciones puras sobre arreglos de 52 semanas, en kg)
const wishSum = (a) => a.reduce((x, y) => x + y, 0);
const wishZero = () => Array(52).fill(0);

// Indicadores de una serie S (oferta) contra el wish W.
function wishMetrics(S, W) {
  let total = 0,
    wishTotal = 0,
    covered = 0,
    faltante = 0,
    exceso = 0,
    peakIdx = -1,
    peakVal = 0;
  for (let i = 0; i < 52; i++) {
    const s = S[i] || 0,
      w = W[i] || 0;
    total += s;
    wishTotal += w;
    covered += Math.min(s, w);
    faltante += Math.max(0, w - s);
    exceso += Math.max(0, s - w);
    if (s > peakVal) {
      peakVal = s;
      peakIdx = i;
    }
  }
  return {
    total,
    wishTotal,
    cobertura: wishTotal > 0 ? covered / wishTotal : null,
    faltante,
    exceso,
    peakIdx,
    peakVal,
  };
}

// Serie ('base' | 'wish' | 'cur' | id de escenario guardado) de un resultado de wishCompute().
function wishArr(c, which) {
  return which === "base" || which === "wish" || which === "cur"
    ? c.tot[which]
    : c.tot.saved[which];
}

// Une los indicadores de varias campañas ya calculadas POR SEPARADO. Cada campaña es una temporada
// distinta: lo que sobra en una no compensa lo que falta en otra, y sus semanas no se pueden
// apilar en un mismo eje (al apilarlas, el faltante salía hasta un 7 % más bajo con las 9 campañas).
// La cobertura es la suma de lo cubierto en cada campaña ÷ la suma de sus wish; el pico es el de
// la campaña más alta (con el nombre de esa campaña).
function wishMergeMetrics(parts) {
  let total = 0,
    wishTotal = 0,
    covered = 0,
    faltante = 0,
    exceso = 0,
    peakVal = 0,
    peakIdx = -1,
    peakCamp = null;
  parts.forEach(({ camp, m }) => {
    total += m.total;
    wishTotal += m.wishTotal;
    covered += (m.cobertura || 0) * m.wishTotal;
    faltante += m.faltante;
    exceso += m.exceso;
    if (m.peakVal > peakVal) {
      peakVal = m.peakVal;
      peakIdx = m.peakIdx;
      peakCamp = camp;
    }
  });
  return {
    total,
    wishTotal,
    cobertura: wishTotal > 0 ? covered / wishTotal : null,
    faltante,
    exceso,
    peakIdx,
    peakVal,
    peakCamp,
  };
}

function wishPriceArray(condition) {
  const k = clean(condition);
  return WISH_PRICES && WISH_PRICES[k] ? WISH_PRICES[k] : null;
}

function wishHasAnyPrice() {
  return (
    !!WISH_PRICES &&
    WISH_PRICE_ROWS.some((p) => WISH_PRICES[p.key].some((v) => v != null))
  );
}

// Ingreso (USD) de una serie, dada por condición: { condición: kg por semana (52) }. Las semanas
// con kg pero sin precio NO suman (nunca se asume 0) y se cuentan para avisarlo.
function wishRevenue(byCond) {
  let usd = 0,
    kgSin = 0;
  const semSin = new Set();
  Object.entries(byCond).forEach(([cond, arr]) => {
    const price = wishPriceArray(cond);
    arr.forEach((kg, i) => {
      if (!(kg > 0)) return;
      const p = price ? price[i] : null;
      if (p == null) {
        kgSin += kg;
        semSin.add(i);
      } else usd += kg * p;
    });
  });
  return { usd, kgSin, semSet: semSin, semanasSin: semSin.size };
}

// Calcula todo lo que dibuja la pantalla para un conjunto de bloques `rs` (ya filtrado). Se hace
// por condición (Convencional/Orgánico) para poder aplicar el precio correcto y luego se suma.
// Guardados que entran al cálculo de wishModel (los marcados que cambian alguna de las campañas a la vista): se fijan una vez y valen para cada campaña y
// cada grupo, así todas las partes del mismo modelo traen los mismos escenarios.
let _wishSavedCtx = null;
// Escenario «en vista» con el que se calcula la serie «cur» de wishCompute (la que dibujan cubierto/faltante, cobertura por grupo, ingreso y la tarjeta de
// cobertura): '__current__' = el escenario actual (ajustes sin guardar), el id de un guardado que se compara, o null = el presupuesto (como siempre). Lo fija
// wishModel; las exportaciones lo llaman sin escenario en vista, así que siguen midiendo el presupuesto.
let _wishFocusCtx = null;
function wishFocusInfo() {
  const id = _wishFocusCtx;
  if (id === "__current__") {
    const ed = state.editingScenarioId
      ? state.scenarios.find((x) => x.id === state.editingScenarioId)
      : null;
    return {
      id,
      kind: "cur",
      label: ed ? `${ed.name} (en edición)` : "Escenario actual",
      color: currentScenarioColor(),
    };
  }
  const sc = id ? state.scenarios.find((x) => x.id === id) : null;
  if (sc)
    return {
      id,
      kind: "saved",
      label: sc.name,
      color: sc.color || EVERGREEN_PALETTE[1],
    };
  return { id: null, kind: "base", label: baseLabel(), color: baseColor() };
}
function wishCompute(rs) {
  const hasWish = !!(DATA && DATA.wish);
  const conds = [...new Set(rs.map((r) => norm(r.condition)))];
  const saved = _wishSavedCtx || compareScenarios(rs); // solo los guardados que cambian alguna de las campañas a la vista
  const tot = {
    base: wishZero(),
    wish: wishZero(),
    cur: wishZero(),
    saved: {},
  };
  saved.forEach((s) => {
    tot.saved[s.id] = wishZero();
  });
  // Efecto de la semana de poda (matriz) en los kg: ya va dentro de cur/saved (lo calcula curveForRow, igual que
  // en Escenarios). Aquí solo se mide cuánto es, para el aviso y la columna «Δ kg poda».
  const pxq = { moved: 0, dKg: 0, sin: new Map(), saved: {} };
  saved.forEach((s) => {
    pxq.saved[s.id] = 0;
  });
  const perCond = {};
  const sinWish = new Map(); // etiqueta -> kg (bloques sin curva wish: neutros)
  const partsUsed = new Map(); // curvas con mezcla (OZ BLUE): para el aviso
  let kgTotales = 0;
  let kgSinRepartir = 0; // kg con curva wish que no están repartidos por semana (sin curva de cosecha)

  const add = (acc, arr) =>
    arr.forEach((v, i) => {
      acc[i] += v;
    });

  conds.forEach((c) => {
    const rc = rs.filter((r) => norm(r.condition) === c);
    const ag = aggregate(rc);
    const wish = wishZero();
    rc.forEach((r) => {
      const kg = +r.kg || 0;
      kgTotales += kg;
      const key = wishKeyFor(r);
      const curve = key && hasWish ? DATA.wish.curves[key] : null;
      if (curve) {
        for (let i = 0; i < 52; i++) wish[i] += kg * curve[i];
        kgSinRepartir += Math.max(
          0,
          kg - wishSum(r.weekly.slice(0, 52).map((v) => +v || 0)),
        );
        const lab = DATA.wish.labels[key];
        if (lab && lab.parts) partsUsed.set(key, lab);
      } else if (hasWish) {
        r.weekly.slice(0, 52).forEach((v, i) => {
          wish[i] += +v || 0;
        });
        const label = `${r.licenciatario || "Sin breeder"} · ${c || "Sin condición"} (${r.campaign})`;
        sinWish.set(label, (sinWish.get(label) || 0) + kg);
      }
    });
    const sv = {};
    saved.forEach((s) => {
      sv[s.id] = aggregate(rc, s).cur;
    });
    const curArr =
      _wishFocusCtx === "__current__"
        ? ag.cur
        : _wishFocusCtx && sv[_wishFocusCtx]
          ? sv[_wishFocusCtx]
          : ag.base;
    const pd = podaKgDelta(rc);
    pxq.moved += pd.moved;
    pxq.dKg += pd.dKg;
    pd.sin.forEach((kg, v) => pxq.sin.set(v, (pxq.sin.get(v) || 0) + kg));
    saved.forEach((s) => {
      pxq.saved[s.id] += podaKgDelta(rc, s).dKg;
    });
    perCond[c] = { base: ag.base, wish, cur: curArr, saved: sv }; // «cur» = el escenario en vista; sin ninguno, el presupuesto
    add(tot.base, ag.base);
    add(tot.wish, wish);
    add(tot.cur, curArr);
    saved.forEach((s) => add(tot.saved[s.id], sv[s.id]));
  });

  return {
    hasWish,
    conds,
    saved,
    perCond,
    tot,
    kgTotales,
    kgSinRepartir,
    sinWish,
    partsUsed,
    pxq,
  };
}

// { condición: arreglo } de una serie ('base' | 'wish' | 'cur' | id de escenario guardado).
function wishSeriesByCond(c, which) {
  const out = {};
  c.conds.forEach((cond) => {
    const p = c.perCond[cond];
    out[cond] =
      which === "base" || which === "wish" || which === "cur"
        ? p[which]
        : p.saved[which];
  });
  return out;
}

// C. PRECIOS (USD/kg por semana y condición) — se guardan aparte del presupuesto
function wishEmptyPrices() {
  const o = {};
  WISH_PRICE_ROWS.forEach((p) => {
    o[p.key] = Array(52).fill(null);
  });
  return o;
}

// Vacío = sin precio (null), nunca 0. Acepta número o texto con coma decimal; solo 0–100.
function wishCleanPrice(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = num(v);
  return n != null && n >= 0 && n <= 100 ? n : null;
}

function wishSanitizePrices(src) {
  const out = wishEmptyPrices();
  if (!src) return out;
  WISH_PRICE_ROWS.forEach((p) => {
    const a = src[p.key];
    if (Array.isArray(a))
      a.slice(0, 52).forEach((v, i) => {
        out[p.key][i] = wishCleanPrice(v);
      });
  });
  return out;
}

function loadWishPrices() {
  try {
    const raw = JSON.parse(localStorage.getItem(WISH_PRICES_KEY) || "null");
    return wishSanitizePrices(raw && raw.prices);
  } catch {
    return wishEmptyPrices();
  }
}

function saveWishPricesNow() {
  try {
    const savedAt = Date.now();
    localStorage.setItem(
      WISH_PRICES_KEY,
      JSON.stringify({ version: 1, savedAt, prices: WISH_PRICES }),
    );
    if (typeof TrabajoBD !== "undefined")
      TrabajoBD.guardarPrecios(WISH_PRICES, savedAt); // con servidor, también a datos/dashboard.db (trabajoBD.js)
    return true;
  } catch (e) {
    console.warn("No se pudieron guardar los precios en el navegador:", e);
    return false;
  }
}

// Guardado con un pequeño retraso: pegar un rango dispara una edición por celda, y no tiene
// sentido reescribir localStorage 50 veces seguidas.
function saveWishPricesSoon() {
  clearTimeout(_wishSaveTimer);
  _wishSaveTimer = setTimeout(saveWishPricesNow, 250);
}

// Mismo criterio para repintar la pantalla: pegar un rango de precios dispara una edición por
// celda y cada repintado completo tarda ~40-60 ms — así se agrupan en uno solo.
let _wishRenderTimer = null;
function wishRenderSoon() {
  clearTimeout(_wishRenderTimer);
  _wishRenderTimer = setTimeout(renderSim, 120);
}

function wishPriceData() {
  return weeks.map((w, i) => {
    const row = { week: w, month: months[i] };
    WISH_PRICE_ROWS.forEach((p) => {
      row[p.key] = WISH_PRICES[p.key][i];
    });
    return row;
  });
}

function wishSyncPriceTable() {
  if (!wishPriceTable) return;
  WISH_UI.syncingPrices = true;
  Promise.resolve(wishPriceTable.replaceData(wishPriceData())).finally(() => {
    WISH_UI.syncingPrices = false;
  });
}

function initWishPriceTable() {
  if (!window.Tabulator || !$("wishPriceTable") || wishPriceTable) return;
  const priceCol = (p) => ({
    title: `${p.label} (USD/kg)`,
    field: p.key,
    hozAlign: "center",
    minWidth: 140,
    headerSort: false,
    editor: numericTextEditor,
    editorParams: { min: 0, max: 100 },
    formatter: (c) => {
      const v = c.getValue();
      return v == null || v === "" ? "" : Number(v).toFixed(2);
    },
  });
  wishPriceTable = new Tabulator("#wishPriceTable", {
    data: wishPriceData(),
    index: "week",
    height: "420px",
    layout: "fitColumns",
    placeholder: "Sin semanas",
    // Mismo modo "hoja de cálculo" del Editor de Ajustes: rango, copiar/pegar desde Excel (pega
    // sobre el rango, no agrega filas) y Supr para vaciar celdas.
    selectableRange: true,
    selectableRangeAutoFocus: false, // ver el mismo ajuste en escenario.js: evita que la página baje sola hasta esta tabla
    selectableRangeColumns: true,
    selectableRangeClearCells: true,
    clipboard: true,
    clipboardPasteAction: "range",
    clipboardPasteParser: "range",
    columns: [
      {
        title: "Semana",
        field: "week",
        width: 90,
        headerSort: false,
        formatter: (c) => "S" + c.getValue(),
      },
      { title: "Mes", field: "month", width: 80, headerSort: false },
      ...WISH_PRICE_ROWS.map(priceCol),
    ],
  });
  // Con selectableRange un solo clic solo selecciona; el doble clic abre la edición (igual que
  // en el Editor de Ajustes de Escenarios).
  wishPriceTable.on("cellDblClick", (e, cell) => {
    if (WISH_PRICE_ROWS.some((p) => p.key === cell.getColumn().getField()))
      cell.edit(true);
  });
  // "dataChanged" cubre TODAS las formas de cambiar la tabla: editar una celda (cellEdited), pegar
  // un rango desde Excel y vaciar celdas con Supr. Ojo: el pegado por rango de Tabulator actualiza
  // las filas con row.updateData(), que NO dispara "cellEdited" — escuchar solo ese evento dejaría
  // los valores pegados a la vista en la tabla pero fuera de los cálculos y del guardado.
  wishPriceTable.on("dataChanged", wishPullSoon);
}

// Un pegado dispara "dataChanged" una vez por fila, MIENTRAS Tabulator todavía recorre las filas:
// sincronizar en ese instante (replaceData) destruiría las filas que faltan por pegar. Se espera a
// que termine el evento actual (y se agrupan los cambios seguidos en una sola lectura).
let _wishPullTimer = null;
function wishPullSoon() {
  if (WISH_UI.syncingPrices) return;
  clearTimeout(_wishPullTimer);
  _wishPullTimer = setTimeout(wishPullPricesFromTable, 30);
}

// Lee los precios que muestra la tabla -> WISH_PRICES (la fuente de verdad). Un valor no válido
// (texto, negativo, mayor a 100) no se acepta: la celda vuelve al último precio válido. Un valor
// válido escrito como texto ("5,5") se normaliza a número.
function wishPullPricesFromTable() {
  if (WISH_UI.syncingPrices || !wishPriceTable) return;
  let needsSync = false,
    bad = false;
  wishPriceTable.getData().forEach((row) => {
    const i = row.week - 1;
    WISH_PRICE_ROWS.forEach((p) => {
      const raw = row[p.key];
      const n = wishCleanPrice(raw);
      if (raw !== null && raw !== undefined && raw !== "" && n === null) {
        bad = true;
        needsSync = true;
        return;
      }
      if (n !== raw) needsSync = true;
      WISH_PRICES[p.key][i] = n;
    });
  });
  if (needsSync) wishSyncPriceTable();
  if (bad)
    showToast(
      "Precio no válido: escribe un número entre 0 y 100 (USD/kg), o deja la celda vacía. Esa celda volvió a su valor anterior.",
      "warn",
    );
  saveWishPricesSoon();
  wishRenderSoon();
}

function wishApplyFill() {
  const which = $("wishFillCond").value;
  const from = parseInt($("wishFillFrom").value, 10);
  const to = parseInt($("wishFillTo").value, 10);
  const price = wishCleanPrice($("wishFillPrice").value);
  if (!(from >= 1 && to <= 52 && from <= to)) {
    showToast(
      'Revisa las semanas: "Desde" debe ser menor o igual que "Hasta", entre 1 y 52.',
      "warn",
    );
    return;
  }
  if (price === null) {
    showToast("Escribe un precio válido entre 0 y 100 (USD/kg).", "warn");
    return;
  }
  const keys = which === "ambas" ? WISH_PRICE_ROWS.map((p) => p.key) : [which];
  for (let w = from; w <= to; w++)
    keys.forEach((k) => {
      if (WISH_PRICES[k]) WISH_PRICES[k][w - 1] = price;
    });
  saveWishPricesNow();
  wishSyncPriceTable();
  renderSim();
  showToast(
    `Precio ${price.toFixed(2)} USD/kg aplicado de la semana ${from} a la ${to}.`,
    "ok",
  );
}

function wishClearPrices() {
  if (!wishHasAnyPrice()) {
    showToast("No hay precios para limpiar.");
    return;
  }
  if (
    !window.confirm(
      "¿Borrar TODOS los precios ingresados (Convencional y Orgánico)?",
    )
  )
    return;
  WISH_PRICES = wishEmptyPrices();
  saveWishPricesNow();
  wishSyncPriceTable();
  renderSim();
  showToast("Precios borrados.", "ok");
}

function wishDownloadPrices() {
  const d = new Date(),
    p = (n) => String(n).padStart(2, "0");
  downloadJSON(
    `Precios_WishList_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`,
    {
      app: "acp-wish-precios",
      version: 1,
      unidad: "USD/kg",
      prices: WISH_PRICES,
    },
  );
}

function wishImportPrices(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const obj = JSON.parse(String(reader.result));
      if (!obj || !obj.prices)
        throw new Error('el archivo no tiene la sección "prices"');
      WISH_PRICES = wishSanitizePrices(obj.prices);
      saveWishPricesNow();
      wishSyncPriceTable();
      renderSim();
      showToast("Precios importados.", "ok");
    } catch (e) {
      showToast(
        "No se pudo importar el archivo de precios: " + e.message,
        "err",
      );
    }
  };
  reader.readAsText(file);
}

// D. PANTALLA — vive dentro de «Escenarios y Wish List» (index.html, #page-sim). renderSim (escenario.js) arma wishModel() con las
//    mismas filas filtradas que el resto de la pantalla y llama a estas funciones: tarjetas, avisos, vistas del gráfico principal,
//    comparación de escenarios, brecha por semana e ingreso del detalle semanal.

function wishUSD(n) {
  if (n == null || !isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e6) return `USD ${f1(n / 1e6)} M`;
  if (a >= 1e3) return `USD ${fmt(n / 1e3)} mil`;
  return `USD ${fmt(n)}`;
}

const wishPct = (v) => (v == null ? "—" : `${(100 * v).toFixed(0)}%`);
// Variación con signo y un decimal; un cambio que redondea a cero se muestra "0.0%" (nunca "-0.0%").
const wishDelta = (d) => {
  const r = Math.round(d * 10) / 10;
  return `${r > 0 ? "+" : ""}${(r === 0 ? 0 : r).toFixed(1)}%`;
};
const wishWeekLabel = (i) => (i == null || i < 0 ? "—" : `S${weeks[i]}`);

// Tarjetas del Wish List (wish y cobertura; el faltante y el ingreso están ahora en la barra del gráfico de «Diferencia», renderDiffKpis). wm = wishModel(...), o null si la selección no tiene bloques.
function wishRenderKpis(wm) {
  const set = (id, t) => {
    const el = $(id);
    if (el) el.textContent = t;
  };
  // Las dos tarjetas solo se ven si el presupuesto trae la hoja Wish List.
  const grp = $("wishKpis");
  if (grp) grp.hidden = !(wm && wm.hasWish);
  if (!wm || !wm.hasWish) {
    const why = !wm
      ? "Sin datos para esta selección"
      : "El presupuesto no trae la hoja Wish List";
    set("wkWish", "—");
    set("wkWishSub", why);
    set("wkCover", "—");
    set("wkCoverSub", "—");
  } else {
    const { mCur, mBase, mWish } = wm;
    set("wkWish", fmt(mWish.total));
    set("wkWishSub", "kg · deseo comercial");
    set("wkCover", wishPct(mCur.cobertura));
    set(
      "wkCoverSub",
      wm.focus && wm.focus.kind !== "base"
        ? `${wm.focus.label} · Presupuesto: ${wishPct(mBase.cobertura)}`
        : `Presupuesto: ${wishPct(mBase.cobertura)}`,
    );
  }
}

// Avisos propios del Wish List y del precio (los demás avisos de la pantalla los arma renderSim). Van dentro de la pastilla «Avisos (n)»
// de Escenarios; devuelve cuántos son, para sumarlos al conteo.
function wishRenderNotes(wm) {
  const el = $("wishNotes");
  if (!el) return 0;
  const notes = [];
  if (wm) {
    const { c, revCur, hasWish } = wm;
    if (!hasWish) {
      notes.push({
        cls: "info",
        text: 'El presupuesto cargado no trae la hoja «Wish List» (o se guardó antes de que existiera): el ingreso de cada escenario se calcula igual (kg × precio), pero no hay cobertura ni faltante que medir. Vuelve a subir el Excel de forecast en "Carga de Datos" si debería traerla.',
      });
    } else {
      // El wish está definido por campaña × breeder × condición: con cualquier otro filtro el wish de cada bloque es su
      // presupuesto × la curva wish de su grupo, o sea un reparto proporcional. Se dice en pantalla, no se inventa en silencio.
      const approx = ["company", "sector", "module", "variety", "engineer"]
        .filter((id) => getFilterValue(id).size)
        .map((id) => filterLabelOf(id));
      if (approx.length) {
        notes.push({
          cls: "info",
          text: `El Wish List está definido por campaña, breeder y condición. Con el filtro de ${approx.join(", ")} el wish de cada bloque se reparte en proporción a su presupuesto dentro de su grupo: es una aproximación (con solo Campaña, Condición y Breeder es exacto).`,
        });
      }
      if (c.sinWish.size) {
        const items = [...c.sinWish.entries()].sort((a, b) => b[1] - a[1]);
        const shown = items
          .slice(0, 3)
          .map(([l, kg]) => `${l}: ${fmt(kg)} kg`)
          .join(" · ");
        notes.push({
          cls: "warn",
          text: `Sin curva Wish List en el Excel: ${shown}${items.length > 3 ? " …" : ""}. Esos bloques se muestran igual que el presupuesto (neutros), no se inventa ninguna curva.`,
        });
      }
      if (c.partsUsed.size) {
        const labs = [...c.partsUsed.values()].sort(
          (a, b) =>
            a.year - b.year || a.condition.localeCompare(b.condition, "es"),
        );
        const items = labs.map(
          (lab) =>
            `${lab.licenciatario} ${wishCampaignLabel(lab.year)} ${lab.condition}: ${lab.parts.map((p) => `${p.detalle} ${(100 * p.aporte).toFixed(0)}%`).join(" + ")}`,
        );
        notes.push({
          cls: "info",
          text: `Wish combinado según el Aporte_Licenciatario del Excel — ${items.slice(0, 4).join(" · ")}${items.length > 4 ? " …" : ""}.`,
        });
      }
      if (c.kgSinRepartir > 1) {
        notes.push({
          cls: "warn",
          text: `${fmt(c.kgSinRepartir)} kg del presupuesto no están repartidos por semana (bloques sin curva de cosecha o con curva incompleta): cuentan en el Wish pero no en el Presupuesto/Escenario, por eso aparecen como faltante.`,
        });
      }
    }
    if (!wishHasAnyPrice()) {
      notes.push({
        cls: "info",
        text: "Aún no has ingresado precios (abajo, en la pestaña «Precios»): el ingreso estimado y el precio medio no se calculan.",
      });
    } else if (revCur.semanasSin > 0) {
      notes.push({
        cls: "warn",
        text: `Faltan precios en ${revCur.semanasSin} semana${revCur.semanasSin === 1 ? "" : "s"} con cosecha (${fmt(revCur.kgSin)} kg sin precio): el ingreso es parcial — esos kg no se cuentan como 0, simplemente no tienen precio.`,
      });
    }
  }
  el.innerHTML = notes
    .map(
      (n) =>
        `<div class="note ${escapeHtml(n.cls)}" style="margin-bottom:8px">${escapeHtml(n.text)}</div>`,
    )
    .join("");
  return notes.length;
}

// Eje de semanas del Wish de UNA campaña: de donde empieza la cosecha (o el wish) hasta donde termina, cruzando el cambio de año
// como el Excel. Cubre wish, presupuesto, escenario actual y guardados. Con una sola campaña a la vista renderSim lo reemplaza por
// el del gráfico principal (que además cubre la ejecución real), para que gráfico, brecha y detalle compartan el mismo rango.
function wishAxis(c, rs) {
  const camps = uniq(rs.map((r) => r.campaign));
  return weekAxis(
    weekWindow([
      c.tot.wish,
      c.tot.base,
      c.tot.cur,
      ...c.saved.map((s) => c.tot.saved[s.id]),
    ]),
    camps,
  );
}

// Ingreso (USD) por semana de una serie ('wish' | 'cur' | id guardado): kg × precio de su condición. Una semana con kg pero
// sin precio en alguna condición queda null (no se dibuja): nunca se asume 0.
function wishWeekRevenue(c, which) {
  const out = Array(52).fill(0);
  Object.entries(wishSeriesByCond(c, which)).forEach(([cond, arr]) => {
    const price = wishPriceArray(cond);
    arr.forEach((kg, i) => {
      if (!(kg > 0)) return;
      const p = price ? price[i] : null;
      if (p == null) out[i] = null;
      else if (out[i] != null) out[i] += kg * p;
    });
  });
  return out;
}

// Ingreso (USD) de la semana i de una curva (por defecto el escenario actual): kg de cada condición × su precio. missing = a alguna condición con kg le falta el precio.
function wishWeekIncome(c, i, which = "cur") {
  let rev = 0,
    missing = false;
  const byCond = wishSeriesByCond(c, which);
  c.conds.forEach((cond) => {
    const kg = byCond[cond][i];
    if (!(kg > 0)) return;
    const p = wishPriceArray(cond);
    if (p && p[i] != null) rev += kg * p[i];
    else missing = true;
  });
  return { rev, missing };
}

// Líneas de precio (USD/kg) sobre el eje derecho del gráfico semanal; vacío si no hay precios o la casilla está apagada. Solo las de las
// CONDICIONES que hay en la selección (`conds`, las del wishModel): con Condición = Orgánico no se dibuja el precio del Convencional.
function wishPriceLines(rot, conds) {
  if (!WISH_UI.showPrice || !wishHasAnyPrice()) return [];
  const present = new Set((conds || []).map(clean));
  return WISH_PRICE_ROWS.filter(
    (p) => present.has(p.key) && WISH_PRICES[p.key].some((v) => v != null),
  ).map((p) => ({
    name: `Precio ${p.short}`,
    data: rot(WISH_PRICES[p.key], true),
    axis: "right",
    dash: "dot",
    width: 1.5,
    markers: false,
    color: p.color,
    z: 1,
  }));
}

// Una fila por grupo (breeder, condición o ambos) de la campaña a la vista: kg del wish, kg y cobertura de cada escenario.
// by = 'lic' (breeder) | 'cond' (condición) | 'licCond' (breeder · condición, el grano exacto en que está definido el wish).
function wishGroupRows(rsView, by) {
  const keyOf =
    by === "licCond"
      ? licCondOf
      : by === "cond"
        ? (r) => norm(r.condition) || "Sin condición"
        : (r) => r.licenciatario || "Sin breeder";
  const groups = new Map();
  rsView.forEach((r) => {
    const k = keyOf(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  });
  return [...groups.entries()]
    .map(([name, list]) => {
      const g = wishCompute(list);
      const m = wishMetrics(g.tot.cur, g.tot.wish);
      return {
        name,
        wish: m.wishTotal,
        cur: m.total,
        base: wishMetrics(g.tot.base, g.tot.wish).total,
        cob: m.cobertura,
        falta: m.faltante,
        exceso: m.exceso,
        saved: g.saved.map(
          (s) => wishMetrics(g.tot.saved[s.id], g.tot.wish).total,
        ),
      };
    })
    .sort((x, y) => y.falta - x.falta);
}

// Vistas del Wish en el gráfico principal (#mainChart): las mismas semanas, cada una para una pregunta distinta de oferta contra demanda.
// c = wishCompute de LA campaña a la vista (con su eje, c.axis); rsView = sus bloques; by = 'lic' | 'cond' | 'licCond' (solo la vista «group»).
function wishRenderView(view, containerId, c, rsView, by) {
  const ax = c.axis,
    rot = ax.rot;
  const common = {
    breakAt: ax.breakAt,
    unit: "kg",
    decimals: 0,
    xRotate: -35,
    zoom: true,
    legendPos: "bottom",
  };
  const pct = (v) => (v == null ? "—" : `${Math.round(100 * v)} %`);
  const noBase = WISH_UI.cmpHide.has("base") && wishFocusInfo().kind === "base"; // se mide el presupuesto y está sin marcar en «Comparar»

  if (noBase) {
    renderDynamicChart(containerId, {
      type: "bar",
      horizontal: view === "group",
      categories: view === "group" ? [] : ax.labels,
      series: [],
      ...(view === "group" ? {} : common),
      emptyText:
        "El presupuesto está sin marcar en «Comparar»: márcalo, o elige un escenario en «Escenario en vista» para ver su cobertura.",
    });
  } else if (view === "fill") {
    const s = c.tot.cur,
      w = c.tot.wish;
    renderDynamicChart(containerId, {
      type: "bar",
      categories: ax.labels,
      yAxisLabel: "kg/semana",
      ...common,
      series: [
        {
          name: "Cubierto",
          data: rot(s.map((v, i) => Math.min(v, w[i]))),
          color: "#0b9e71",
          stack: "f",
          barMaxWidth: 26,
        },
        {
          name: "Faltante",
          data: rot(s.map((v, i) => Math.max(0, w[i] - v))),
          color: "#c8341c",
          stack: "f",
          barMaxWidth: 26,
        },
        {
          name: "Exceso",
          data: rot(s.map((v, i) => Math.max(0, v - w[i]))),
          color: "#ff922e",
          stack: "f",
          barMaxWidth: 26,
        },
      ],
    });
  } else if (view === "group") {
    // Lo mismo que «Cubierto, faltante y exceso», pero sumando todas las semanas y una barra por grupo, del escenario en vista: verde + rojo = lo que pide el wish; naranja = lo que sobra.
    // De mayor a menor faltante, de arriba abajo (el eje de categorías horizontal dibuja la primera abajo, de ahí el reverse).
    const rowsG = wishGroupRows(rsView, by).slice().reverse();
    const mk = (v) => (v >= 1e6 ? `${f1(v / 1e6)} M kg` : `${fmt(v)} kg`);
    const tail = (g) =>
      g.cob == null
        ? "sin pedido del wish"
        : `${pct(g.cob)} cubierto${g.falta >= 0.5 ? ` · falta ${mk(g.falta)}` : ""}`;
    const bar = (name, color, val, extra) => ({
      name,
      data: rowsG.map(val),
      color,
      stack: "g",
      barMaxWidth: 24,
      ...extra,
    });
    renderDynamicChart(containerId, {
      type: "bar",
      horizontal: true,
      categories: rowsG.map((g) => g.name),
      unit: "kg",
      decimals: 0,
      legendPos: "bottom",
      rightPad: Math.round(210 * fontScale()),
      series: [
        bar("Cubierto", "#0b9e71", (g) => Math.max(0, g.wish - g.falta)),
        bar("Faltante", "#c8341c", (g) => g.falta),
        bar("Exceso", "#ff922e", (g) => g.exceso, {
          label: {
            show: true,
            position: "right",
            fontWeight: 700,
            fontSize: Math.round(11 * fontScale()),
            color: "#152536",
            formatter: (p) => tail(rowsG[p.dataIndex]),
          },
        }),
      ],
      tipExtra: (p) =>
        p.seriesName === "Cubierto"
          ? ` <span style="color:#6d7f78">(${pct(rowsG[p.dataIndex].cob)} del pedido del wish: ${mk(rowsG[p.dataIndex].wish)})</span>`
          : "",
    });
  }
}

// Brecha por semana de la campaña a la vista: cada curva a la vista MENOS la elegida en «Brecha contra» (por defecto el Wish List; sin wish, el
// presupuesto). Contra el wish entran el escenario actual y los guardados (el base nunca estuvo ahí); contra otra curva entran todas las demás
// a la vista, así se ven las diferencias entre los escenarios elegidos. Con solo el escenario actual contra el wish: una serie, verde si sobra y rojo
// si falta. Con varias: una serie por curva, con su color. `suffix` = « · campaña 26/27» cuando hay varias campañas.
function wishRenderGapChart(c, suffix = "") {
  const curves = wishCmpCurves(c, WISH_UI.cmpHide);
  const refs = [
    ...(c.hasWish ? [{ which: "wish", label: "Wish List" }] : []),
    ...curves,
  ];
  const vs = refs.find((d) => d.which === WISH_UI.gapVs) || refs[0];
  const sel = $("wishGapVs");
  const tag = $("wishGapTag");
  if (!vs) {
    if (sel) sel.innerHTML = "";
    if (tag) tag.textContent = `Brecha (kg)${suffix}`;
    renderDynamicChart("wishGapChart", {
      type: "bar",
      categories: [],
      series: [],
      emptyText: "Elige al menos una curva en «Comparar» para ver la brecha.",
    });
    return;
  }
  if (sel) {
    sel.innerHTML = refs
      .map(
        (d) =>
          `<option value="${escapeHtml(d.which)}"${d.which === vs.which ? " selected" : ""}>${escapeHtml(d.label)}</option>`,
      )
      .join("");
  }
  const items = curves.filter(
    (d) => d.which !== vs.which && !(vs.which === "wish" && d.kind === "base"),
  );
  const arrOf = (which) => wishArr(c, which);
  const ax = c.axis;
  if (tag)
    tag.textContent = `${items.length === 1 ? items[0].label : "Escenarios"} − ${vs.label} (kg)${suffix}`;
  if (!items.length) {
    renderDynamicChart("wishGapChart", {
      type: "bar",
      categories: [],
      series: [],
      emptyText: "Elige al menos una curva en «Comparar» para ver la brecha.",
    });
    return;
  }
  const diff = (d) =>
    ax.rot(arrOf(d.which).map((v, i) => v - arrOf(vs.which)[i]));
  const single =
    items.length === 1 && items[0].which === "base" && vs.which === "wish";
  renderDynamicChart("wishGapChart", {
    type: "bar",
    categories: ax.labels,
    breakAt: ax.breakAt,
    legend: !single,
    legendPos: "bottom",
    yAxisLabel: "kg/semana",
    unit: "kg",
    decimals: 0,
    xRotate: -35,
    zoom: true,
    series: single
      ? [
          {
            name: "Escenario − Wish",
            data: diff(items[0]).map((v) => ({
              value: v,
              itemStyle: { color: v >= 0 ? "#0b9e71" : "#c8341c" },
            })),
          },
        ]
      : items.map((d) => ({
          name: d.label,
          data: diff(d),
          color: d.color,
          barMaxWidth: 18,
        })), // el «− {referencia}» lo dice la etiqueta de arriba
  });
}

// Selector «Comparar»: un desplegable de selección múltiple (el mismo en el gráfico del Simulador y en las pestañas, todos leen lo mismo). Una fila por curva:
// el presupuesto y los escenarios guardados. El presupuesto se quita o pone solo aquí; los guardados son el MISMO conjunto de la lista de la derecha y del
// gráfico (state.compare, con su tope), así que marcar uno aquí lo marca allá y al revés. También llena «Base de la comparación» / «Diferencias contra».
const cmpDdBoxes = () => document.querySelectorAll(".cmp-chips");
function cmpDdPosition(box) {
  const btn = box.querySelector("[data-cmp-toggle]"),
    panel = box.querySelector(".cmp-dd-panel");
  if (!btn || !panel || panel.hidden) return;
  const r = btn.getBoundingClientRect();
  panel.style.left =
    Math.max(8, Math.min(r.left, window.innerWidth - panel.offsetWidth - 8)) +
    "px";
  // Se abre hacia abajo; si abajo no cabe y arriba hay más sitio (la barra suele quedar al pie de la pantalla), se abre hacia arriba.
  const below = window.innerHeight - r.bottom - 12,
    above = r.top - 12;
  const up = below < 260 && above > below;
  const list = panel.querySelector(".cmp-dd-list");
  if (list)
    list.style.maxHeight =
      Math.max(110, Math.min(320, (up ? above : below) - 90)) + "px";
  panel.style.top =
    (up ? Math.max(8, r.top - panel.offsetHeight - 4) : r.bottom + 4) + "px";
}
function cmpDdSetOpen(box, open) {
  const panel = box.querySelector(".cmp-dd-panel"),
    btn = box.querySelector("[data-cmp-toggle]");
  if (!panel) return;
  if (open)
    cmpDdBoxes().forEach((o) => {
      if (o !== box) cmpDdSetOpen(o, false);
    });
  box.classList.toggle("open", open);
  panel.hidden = !open;
  if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) cmpDdPosition(box);
}
function cmpDdCloseAll() {
  cmpDdBoxes().forEach((b) => {
    if (b.classList.contains("open")) cmpDdSetOpen(b, false);
  });
}
// Filtra las filas por nombre (la búsqueda aparece cuando hay muchos escenarios); no repinta, así que no pierde el foco al teclear.
function cmpDdApplyQuery() {
  const q = (WISH_UI.cmpQuery || "").trim().toLowerCase();
  cmpDdBoxes().forEach((box) => {
    let n = 0;
    box.querySelectorAll(".cmp-dd-row").forEach((r) => {
      const hit = !q || (r.dataset.name || "").includes(q);
      r.hidden = !hit;
      if (hit) n++;
    });
    const none = box.querySelector(".cmp-dd-none");
    if (none) none.hidden = n > 0;
  });
}

function wishRenderCmpPick(c) {
  const boxes = cmpDdBoxes();
  if (!boxes.length) return;
  const hlId = state.highlightScenario;
  const limit = SCENARIO_COMPARE_LIMIT;
  const baseOn = !WISH_UI.cmpHide.has("base");
  const tipOf = (sc) => {
    const im = typeof scenarioImpact === "function" ? scenarioImpact(sc) : null;
    return im
      ? `${sc.name}: ${fmtDeltaPct(im.d)} vs presupuesto · ${fmt(im.ct)} kg`
      : sc.name;
  };
  // El escenario que es el presupuesto (estrella) ya es la línea base: su fila no se marca (lleva la etiqueta PPTO).
  const row = (id, label, color, on, tip, extra, isBase) =>
    `<label class="cmp-dd-row${on ? " on" : ""}${hlId === id ? " focus" : ""}${isBase ? " is-base" : ""}" data-name="${escapeHtml(label.toLowerCase())}" title="${escapeHtml(isBase ? `${label}: es el presupuesto, ya es la línea base del gráfico` : tip || label)}${hlId === id ? " · en vista" : ""}" style="--cc:${color}"><input type="checkbox" data-cmp="${escapeHtml(id)}"${on ? " checked" : ""}${isBase ? " disabled" : ""}><span class="wish-dot" style="background:${color}"></span><span class="cmp-dd-name">${escapeHtml(label)}</span>${isBase ? '<span class="cmp-dd-tag base">PPTO</span>' : ""}${hlId === id ? '<span class="cmp-dd-tag">en vista</span>' : ""}${extra ? `<small class="cmp-dd-meta">${escapeHtml(extra)}</small>` : ""}${isBase ? "" : `<button type="button" class="cmp-only" data-cmp-only="${escapeHtml(id)}" title="${id === "base" ? "Ver solo el presupuesto (quita los escenarios guardados)" : "Ver solo este escenario (y el presupuesto)"}">solo</button>`}</label>`;
  const rows = [
    row("base", baseLabel(), baseColor(), baseOn),
    ...state.scenarios.map((s) => {
      const isBase = s.id === state.baseScenarioId;
      const im =
        !isBase && typeof scenarioImpact === "function"
          ? scenarioImpact(s)
          : null;
      return row(
        s.id,
        s.name,
        s.color || EVERGREEN_PALETTE[1],
        state.compare.has(s.id),
        tipOf(s),
        im ? fmtDeltaPct(im.d) : "",
        isBase,
      );
    }),
  ].join("");
  // Texto del botón: lo que se ve ahora (ningún guardado = solo el presupuesto; uno = su nombre; varios = cuántos).
  const marked = state.scenarios.filter(
    (s) => state.compare.has(s.id) && s.id !== state.baseScenarioId,
  );
  const text =
    marked.length === 0
      ? baseOn
        ? `Solo ${baseLabel()}`
        : "Ninguno"
      : marked.length === 1
        ? marked[0].name
        : `${marked.length} escenarios`;
  const dots = [
    ...(baseOn ? [baseColor()] : []),
    ...marked.map((s) => s.color || EVERGREEN_PALETTE[1]),
  ]
    .slice(0, 4)
    .map((col) => `<span class="wish-dot" style="background:${col}"></span>`)
    .join("");
  const full =
    `${baseOn ? baseLabel() : ""}${baseOn && marked.length ? " + " : ""}${marked.map((s) => s.name).join(", ")}` ||
    "Nada marcado";
  const html =
    `<button type="button" class="cmp-dd-btn" data-cmp-toggle aria-haspopup="true" aria-expanded="false" title="${escapeHtml(full)}"><span class="cmp-dd-dots">${dots}</span><span class="cmp-dd-txt">${escapeHtml(text)}</span><span class="cmp-dd-caret" aria-hidden="true">▾</span></button>` +
    `<div class="cmp-dd-panel" role="group" aria-label="Escenarios a comparar" hidden>` +
    (state.scenarios.length > 6
      ? `<input type="search" class="cmp-dd-q" data-cmp-q placeholder="Buscar escenario…" value="${escapeHtml(WISH_UI.cmpQuery)}" aria-label="Buscar escenario">`
      : "") +
    `<div class="cmp-dd-list">${rows}<div class="cmp-dd-none" hidden>Ningún escenario coincide</div></div>` +
    `<div class="cmp-dd-foot"><button type="button" data-cmp-all title="Marca todos los escenarios (hasta ${limit})">Marcar todos</button><button type="button" data-cmp-none title="Deja solo el presupuesto">Quitar todos</button></div>` +
    `</div>`;
  boxes.forEach((b) => {
    // El desplegable se repinta con cada cambio: se conserva si estaba abierto, su desplazamiento y la casilla enfocada.
    const wasOpen = b.classList.contains("open");
    const sc = b.querySelector(".cmp-dd-list")
      ? b.querySelector(".cmp-dd-list").scrollTop
      : 0;
    const act =
      document.activeElement && b.contains(document.activeElement)
        ? document.activeElement
        : null;
    const key =
      act && act.dataset
        ? act.dataset.cmp
          ? `[data-cmp="${CSS.escape(act.dataset.cmp)}"]`
          : act.hasAttribute("data-cmp-toggle")
            ? "[data-cmp-toggle]"
            : null
        : null;
    b.innerHTML = html;
    if (wasOpen) {
      cmpDdSetOpen(b, true);
      const l = b.querySelector(".cmp-dd-list");
      if (l) l.scrollTop = sc;
    }
    if (key) {
      const t = b.querySelector(key);
      if (t) t.focus({ preventScroll: true });
    }
  });
  cmpDdApplyQuery();
  const refWhich = wishCmpRef(c, wishCmpOpts()).ref.which;
  const opts = wishCmpCurves(c, WISH_UI.cmpHide)
    .map(
      (d) =>
        `<option value="${escapeHtml(d.which)}"${d.which === refWhich ? " selected" : ""}>${escapeHtml(d.label)}</option>`,
    )
    .join("");
  document.querySelectorAll(".cmp-ref").forEach((sel) => {
    sel.innerHTML = opts;
  });
}

// Curvas que se pueden comparar (sin el wish): presupuesto, escenario actual y los guardados marcados (c.saved = state.compare).
// `hide` = las que se quitaron en la pestaña (WISH_UI.cmpHide). Cada una: { which, label, kind, color }.
function wishCmpCurves(c, hide = new Set()) {
  return [
    { label: baseLabel(), which: "base", kind: "base", color: baseColor() },
    ...c.saved.map((s) => ({
      label: s.name,
      which: s.id,
      kind: "saved",
      color: s.color || EVERGREEN_PALETTE[1],
    })),
  ].filter((d) => !hide.has(d.which));
}

// Opciones con las que la pantalla (y el Excel) arman la comparación: lo elegido en la pestaña «Brecha y comparación».
const wishCmpOpts = () => ({ ref: WISH_UI.cmpRef, hide: WISH_UI.cmpHide });

// Curvas a la vista (`vis`, sin el wish) y la de REFERENCIA (`ref`: la elegida en «Diferencias contra» si sigue a la vista; si no, la primera a la vista; sin
// ninguna, el base). Lo usan la tabla de comparación, el Consolidado y el aporte por grupo: así los tres miden contra lo mismo.
function wishCmpRef(c, opt = {}) {
  const curves = wishCmpCurves(c, new Set());
  const hide = opt.hide || new Set();
  const vis = curves.filter((d) => !hide.has(d.which));
  const ref = vis.find((d) => d.which === opt.ref) || vis[0] || curves[0];
  return { curves, vis, ref };
}

// Una fila por curva que se compara (wish, presupuesto, escenario actual y guardados marcados): kg, cobertura e ingreso
// (precio × cantidad, semana a semana, con la tabla de «Precios»), precio medio y diferencia contra la curva de REFERENCIA (opt.ref:
// por defecto el presupuesto; si la elegida ya no está entre las curvas a la vista, el base). opt.hide quita curvas de la tabla (el
// wish siempre se queda). La lista trae `refInfo` = { which, label } de la referencia usada. Es la ÚNICA fuente de la tabla «Comparación de
// escenarios», de la vista «Comparar escenarios» del gráfico (sin opciones: todo, contra el presupuesto) y del Excel exportado.
function wishCompareRows(c, opt = {}) {
  const hasPrice = wishHasAnyPrice();
  const { vis, ref } = wishCmpRef(c, opt);
  const refM = c.metricFor(ref.which),
    refRev = c.revenueFor(ref.which);
  const defs = [
    ...(c.hasWish
      ? [
          {
            label: "Wish List (referencia)",
            which: "wish",
            kind: "wish",
            color: WISH_COLOR,
            cls: "ref",
          },
        ]
      : []),
    ...vis,
  ];
  const list = defs.map((d) => {
    const m = c.metricFor(d.which),
      rev = c.revenueFor(d.which);
    const vsRef = d.which !== ref.which;
    return {
      ...d,
      m,
      rev,
      isRef: !vsRef,
      dKg: vsRef ? m.total - refM.total : null,
      dKgPct: vsRef && refM.total ? m.total / refM.total - 1 : null,
      dAvg:
        vsRef && hasPrice && rev.avg != null && refRev.avg != null
          ? rev.avg - refRev.avg
          : null,
      dAvgPct:
        vsRef && hasPrice && rev.avg != null && refRev.avg
          ? rev.avg / refRev.avg - 1
          : null,
      dUsd: vsRef && hasPrice ? rev.usd - refRev.usd : null,
      dUsdPct:
        vsRef && hasPrice && refRev.usd ? rev.usd / refRev.usd - 1 : null,
    };
  });
  list.refInfo = { which: ref.which, label: ref.label };
  return list;
}

function wishRenderCompare(c) {
  const body = $("wishCompareBody");
  if (!body) return;
  const list = wishCompareRows(c, wishCmpOpts());
  const showRev = wishHasAnyPrice();
  const sg = (n) =>
    Math.abs(n) < 0.5 ? "0" : `${n > 0 ? "+" : "−"}${fmt(Math.abs(n))}`;
  const refTxt =
    list.refInfo.label.length > 24
      ? `${list.refInfo.label.slice(0, 23)}…`
      : list.refInfo.label;
  if ($("cmpThDk")) {
    $("cmpThDk").textContent = `Δ vs ${refTxt}`;
    $("cmpThDk").title = `Diferencia de kg contra «${list.refInfo.label}»`;
  }
  if ($("cmpThDp")) {
    $("cmpThDp").textContent = `Δ precio vs ${refTxt}`;
    $("cmpThDp").title =
      `Diferencia del precio medio (USD/kg) contra «${list.refInfo.label}»`;
  }
  if ($("cmpThDu")) {
    $("cmpThDu").textContent = `Δ ingreso vs ${refTxt}`;
    $("cmpThDu").title = `Diferencia de ingreso contra «${list.refInfo.label}»`;
  }
  body.innerHTML = list
    .map((d) => {
      const part = showRev && d.rev.semanasSin > 0;
      const partTitle = part
        ? ` title="Parcial: faltan precios en ${d.rev.semanasSin} semanas con cosecha"`
        : "";
      const dUsdTxt =
        d.dUsd == null
          ? "—"
          : Math.abs(d.dUsd) < 1
            ? "igual"
            : `${d.dUsdPct == null ? "" : `${wishDelta(100 * d.dUsdPct)} · `}${d.dUsd > 0 ? "+" : "−"}${wishUSD(Math.abs(d.dUsd))}`;
      const dKgTxt =
        d.dKg == null || d.kind === "wish"
          ? "—"
          : Math.abs(d.dKg) < 0.5
            ? "igual"
            : `${sg(d.dKg)}${d.dKgPct == null ? "" : ` · ${wishDelta(100 * d.dKgPct)}`}`;
      const safeCol = /^#[0-9a-fA-F]{3,8}$|^rgb\([\d,\s]+\)$/.test(String(d.color || "")) ? d.color : "#0f6a57";
      return `<tr class="${[d.cls, d.isRef ? "is-ref" : ""].filter(Boolean).join(" ")}">
      <td><span class="wish-dot" style="background:${safeCol}"></span>${escapeHtml(d.label)}${d.isRef ? ' <span class="cmp-ref-tag" title="Las diferencias de la tabla se miden contra esta curva">referencia</span>' : ""}</td>
      <td>${fmt(d.m.total)}</td>
      <td>${dKgTxt}</td>
      <td${partTitle}>${!showRev || d.rev.avg == null ? "—" : `${d.rev.avg.toFixed(2)}${part ? "*" : ""}`}</td>
      <td>${d.dAvg == null ? "—" : Math.abs(d.dAvg) < 0.005 ? "igual" : `${d.dAvg > 0 ? "+" : "−"}${Math.abs(d.dAvg).toFixed(2)}${d.dAvgPct == null ? "" : ` · ${wishDelta(100 * d.dAvgPct)}`}`}</td>
      <td${partTitle}>${showRev ? `${wishUSD(d.rev.usd)}${part ? "*" : ""}` : "—"}</td>
      <td>${dUsdTxt}</td>
    </tr>`;
    })
    .join("");
  wishRenderCmpDiff(list, showRev);
}

// Diferencia entre los escenarios elegidos, de dos en dos: cada celda = kg de la curva de la FILA − kg de la curva de la COLUMNA (verde: la fila
// tiene más kg; rojo: menos). En el globo, la diferencia de ingreso. Sin el wish. Solo sale con dos o más curvas a la vista.
function wishRenderCmpDiff(list, showRev) {
  const box = $("cmpDiff");
  if (!box) return;
  const cs = list.filter((d) => d.kind !== "wish");
  if (cs.length < 2) {
    box.innerHTML = "";
    return;
  }
  const sg = (n) =>
    Math.abs(n) < 0.5 ? "0" : `${n > 0 ? "+" : "−"}${fmt(Math.abs(n))}`;
  const dot = (d) =>
    `<span class="wish-dot" style="background:${d.color}"></span>`;
  box.innerHTML = `<div class="cmp-diff-title">Diferencia entre escenarios, kg (fila − columna)</div>
    <div class="wish-table-wrap"><table class="wish-table cmp-diff-table"><thead><tr><th></th>${cs.map((d) => `<th>${dot(d)}${escapeHtml(d.label)}</th>`).join("")}</tr></thead><tbody>${cs
      .map(
        (a) =>
          `<tr><td>${dot(a)}${escapeHtml(a.label)}</td>${cs
            .map((b) => {
              if (a === b) return '<td class="cmp-diff-self">—</td>';
              const dk = a.m.total - b.m.total;
              const du = showRev ? a.rev.usd - b.rev.usd : null;
              const tip = `${a.label} − ${b.label}: ${sg(dk)} kg${du != null ? ` · ${du > 0 ? "+" : "−"}${wishUSD(Math.abs(du))} de ingreso` : ""}`;
              return `<td class="${Math.abs(dk) < 0.5 ? "" : dk > 0 ? "cmp-up" : "cmp-dn"}" title="${escapeHtml(tip)}">${sg(dk)}</td>`;
            })
            .join("")}</tr>`,
      )
      .join("")}</tbody></table></div>`;
}

// Globo (tooltip) de una fila de la comparación.
function wishCompareTip(d, hasPrice) {
  const pc = (v) => (v == null ? "" : ` (${wishDelta(100 * v)})`);
  const out = [
    `<b>${escapeHtml(d.label)}</b>`,
    `Kilos: <b>${fmt(d.m.total)}</b>${d.kind === "wish" ? "" : pc(d.dKgPct)}`,
  ];
  if (hasPrice) {
    out.push(
      `Precio medio: <b>${d.rev.avg == null ? "—" : `${d.rev.avg.toFixed(2)} USD/kg`}</b>${pc(d.dAvgPct)}`,
    );
    out.push(
      `Ingreso: <b>${wishUSD(d.rev.usd)}${d.rev.semanasSin ? "*" : ""}</b>${pc(d.dUsdPct)}`,
    );
  }
  if (d.kind !== "wish" && d.m.cobertura != null)
    out.push(`Cobertura del wish: <b>${wishPct(d.m.cobertura)}</b>`);
  if ((d.kind === "cur" || d.kind === "saved") && Math.abs(d.rev.dKg) >= 0.5)
    out.push(
      `Efecto de la poda: <b>${d.rev.dKg > 0 ? "+" : "−"}${fmt(Math.abs(d.rev.dKg))} kg</b>`,
    );
  if (hasPrice && d.rev.semanasSin)
    out.push(
      `<span style="color:#a56b00">* Parcial: faltan precios en ${d.rev.semanasSin} semana${d.rev.semanasSin === 1 ? "" : "s"} con cosecha</span>`,
    );
  return out.join("<br>");
}

// «Comparar escenarios»: la cantidad (Q), el precio (P) y su producto (P × Q) de cada curva, lado a lado y en el mismo orden de filas.
// Las barras son los valores; al lado de cada una va su diferencia contra el presupuesto (verde sube, rojo baja). Sin precios solo
// se dibujan los kilos. Todas las campañas a la vista se suman campaña por campaña (c.metricFor / c.revenueFor).
function wishRenderCompareChart(containerId, c) {
  const chart = getChartInstance(containerId);
  if (!chart) return;
  const px = (n) => Math.round(n * fontScale());
  const list = wishCompareRows(c, wishCmpOpts()); // lo marcado en «Comparar»; las diferencias de las barras se miden contra la «Base de la comparación» (por defecto el presupuesto)
  const hasPrice = wishHasAnyPrice();
  const order = list.slice().reverse(); // el eje de categorías horizontal dibuja la primera fila abajo
  const mil = (v) => (Math.abs(v) >= 1e6 ? `${f1(v / 1e6)} M` : fmt(v));
  const W = chart.getWidth() || 640;
  // En un gráfico angosto (teléfono, ventana chica) no caben tres paneles: queda uno solo con el ingreso (P × Q) y, debajo de cada
  // valor, los kilos (Q) y el precio medio (P). Sin precios, solo los kilos.
  const narrow = W < 560;
  const usdTxt = (v) => wishUSD(v).replace("USD ", "");
  const panels = narrow
    ? [
        hasPrice
          ? {
              title: "Ingreso USD · kilos · USD/kg",
              val: (d) => d.rev.usd,
              txt: usdTxt,
              dlt: (d) => d.dUsdPct,
              sub: (d) =>
                `${mil(d.m.total)} kg · ${d.rev.avg == null ? "—" : d.rev.avg.toFixed(2)}`,
            }
          : {
              title: "Kilos (Q)",
              val: (d) => d.m.total,
              txt: mil,
              dlt: (d) => (d.kind === "wish" ? null : d.dKgPct),
            },
      ]
    : [
        {
          title: "Kilos (Q)",
          val: (d) => d.m.total,
          txt: mil,
          dlt: (d) => (d.kind === "wish" ? null : d.dKgPct),
        },
        ...(hasPrice
          ? [
              {
                title: "Precio medio, USD/kg (P)",
                val: (d) => d.rev.avg,
                txt: (v) => v.toFixed(2),
                dlt: (d) => d.dAvgPct,
              },
              {
                title: "Ingreso, USD (P × Q)",
                val: (d) => d.rev.usd,
                txt: usdTxt,
                dlt: (d) => d.dUsdPct,
              },
            ]
          : []),
      ];
  const left0 = 8,
    right = 8,
    gap = px(narrow ? 10 : 16);
  const nameW = narrow
    ? Math.min(px(120), Math.max(px(80), Math.round(W * 0.3)))
    : Math.min(px(150), Math.max(px(92), Math.round(W * 0.2)));
  const n = panels.length;
  const panelW = Math.max(
    70,
    Math.floor((W - left0 - nameW - right - gap * (n - 1)) / n),
  );
  const top = px(34),
    bottom = 6;
  const room = px(narrow ? 120 : 66); // lo que ocupa el texto al final de la barra más larga
  const usable = Math.max(30, panelW - room);
  const gridLeft = (i) => left0 + nameW + i * (panelW + gap);
  const kind = (d) => (d > 0.0005 ? "up" : d < -0.0005 ? "dn" : "eq");
  const grid = [],
    xAxis = [],
    yAxis = [],
    series = [],
    title = [];
  panels.forEach((p, i) => {
    const vals = order.map(p.val);
    const max = Math.max(0, ...vals.filter((v) => v != null && isFinite(v)));
    grid.push({
      left: gridLeft(i),
      width: panelW,
      top,
      bottom,
      containLabel: false,
    });
    xAxis.push({
      type: "value",
      gridIndex: i,
      min: 0,
      max: max > 0 ? (max * panelW) / usable : 1,
      show: false,
    });
    yAxis.push({
      type: "category",
      gridIndex: i,
      data: order.map((d) =>
        d.kind === "wish"
          ? "Wish List"
          : narrow && d.kind === "base"
            ? "Ppto."
            : narrow && d.kind === "cur"
              ? "Actual"
              : d.label,
      ),
      axisTick: { show: false },
      axisLine: { show: i === 0, lineStyle: { color: "#dbe6e1" } },
      axisLabel:
        i === 0
          ? {
              show: true,
              width: nameW - 10,
              overflow: "truncate",
              fontSize: px(12),
              color: "#26344a",
              fontWeight: 600,
            }
          : { show: false },
    });
    title.push({
      text: p.title,
      left: gridLeft(i),
      top: 6,
      textStyle: { fontSize: px(12), fontWeight: 700, color: "#26344a" },
    });
    series.push({
      type: "bar",
      xAxisIndex: i,
      yAxisIndex: i,
      barMaxWidth: px(22),
      data: order.map((d) => {
        const v = p.val(d);
        return v == null || !isFinite(v)
          ? null
          : { value: v, itemStyle: { color: d.color } };
      }),
      label: {
        show: true,
        position: "right",
        distance: 4,
        formatter: (pt) => {
          const d = order[pt.dataIndex];
          if (pt.value == null) return "";
          const dl = p.dlt(d);
          const dTxt = dl == null ? "" : `{${kind(dl)}|${wishDelta(100 * dl)}}`;
          if (p.sub)
            return `{v|${p.txt(pt.value)}}${dTxt ? ` ${dTxt}` : ""}\n{s|${p.sub(d)}}`;
          return `{v|${p.txt(pt.value)}}${dTxt ? `\n${dTxt}` : ""}`;
        },
        rich: {
          v: {
            fontSize: px(12),
            fontWeight: 700,
            color: "#152536",
            lineHeight: px(15),
          },
          up: {
            fontSize: px(11),
            fontWeight: 700,
            color: "#0b6b46",
            lineHeight: px(13),
          },
          dn: {
            fontSize: px(11),
            fontWeight: 700,
            color: "#a8261c",
            lineHeight: px(13),
          },
          eq: {
            fontSize: px(11),
            fontWeight: 600,
            color: "#6d7f78",
            lineHeight: px(13),
          },
          s: {
            fontSize: px(10.5),
            fontWeight: 600,
            color: "#5b6b66",
            lineHeight: px(13),
          },
        },
      },
    });
  });
  chart.setOption(
    {
      backgroundColor: "transparent",
      animationDurationUpdate: 0,
      title,
      grid,
      xAxis,
      yAxis,
      series,
      tooltip: {
        trigger: "item",
        confine: true,
        textStyle: { fontSize: px(13) },
        formatter: (pt) => wishCompareTip(order[pt.dataIndex], hasPrice),
      },
    },
    true,
  );
}

// Todo lo que calcula la pantalla para los bloques `rs` ya filtrados: lo usan renderSim y la exportación a Excel.
//  campSel = la campaña que se detalla cuando hay varias a la vista (si no es una de ellas, la real de hoy o la más cercana);
//  c = resultado de wishCompute de TODAS las campañas a la vista (con c.byCamp si hay más de una), view = el de LA campaña que
//  se dibuja (con su eje de semanas), rsView = sus bloques, campView = su nombre, mCur/mBase/mWish = indicadores del escenario
//  actual, del base y del wish, revCur/revBase = ingreso (a precio de tabla) del escenario actual y del base.
function wishModel(rs, campSel, focusId = null) {
  _wishSavedCtx = compareScenarios(rs);
  _wishFocusCtx = focusId || null;
  const c = wishCompute(rs);
  // Con varias campañas, cobertura/faltante/exceso/pico se calculan campaña por campaña (ver wishMergeMetrics). El gráfico, la
  // brecha por semana y el detalle semanal muestran UNA campaña (campSel): las semanas de temporadas distintas no se pueden apilar.
  c.camps = uniq(rs.map((r) => r.campaign)).sort(
    (x, y) => campaignOrder(x) - campaignOrder(y),
  );
  c.byCamp =
    c.camps.length > 1
      ? c.camps.map((camp) => ({
          camp,
          c: wishCompute(rs.filter((r) => r.campaign === camp)),
        }))
      : null;
  let campView = c.byCamp
    ? c.camps.includes(campSel)
      ? campSel
      : closestAvailableCampaign(c.camps, currentCampaignLabel())
    : c.camps[0];
  const sel = c.byCamp
    ? c.byCamp.find((x) => x.camp === campView) || c.byCamp[0]
    : null;
  if (sel) campView = sel.camp;
  const view = sel ? sel.c : c;
  const rsView = sel ? rs.filter((r) => r.campaign === campView) : rs;
  view.axis = wishAxis(view, rsView);
  c.metricFor = (which) =>
    c.byCamp
      ? wishMergeMetrics(
          c.byCamp.map((x) => ({
            camp: x.camp,
            m: wishMetrics(wishArr(x.c, which), x.c.tot.wish),
          })),
        )
      : wishMetrics(wishArr(c, which), c.tot.wish);
  const mCur = c.metricFor("cur");
  const mBase = c.metricFor("base");
  const mWish = c.metricFor("wish");
  const hasPrice = wishHasAnyPrice();
  // Ingreso de una serie a precio de tabla (precio × cantidad, semana a semana y por condición), kg totales, precio medio (ingreso ÷
  // kg que SÍ tienen precio) y dKg = kg que cambian por el efecto de la semana de poda (matriz). Con varias campañas se suma campaña por campaña.
  c.revenueFor = (which) => {
    const adjustable = which !== "base" && which !== "wish";
    const out = { usd: 0, kg: 0, kgSin: 0, dKg: 0, semanasSin: 0, avg: null };
    const sem = new Set();
    (c.byCamp ? c.byCamp.map((x) => x.c) : [c]).forEach((p) => {
      const r = wishRevenue(wishSeriesByCond(p, which));
      out.usd += r.usd;
      out.kgSin += r.kgSin;
      out.kg += wishSum(wishArr(p, which));
      r.semSet.forEach((i) => sem.add(i));
      if (adjustable)
        out.dKg +=
          which === "cur"
            ? focusId && focusId !== "__current__"
              ? p.pxq.saved[focusId] || 0
              : p.pxq.dKg
            : p.pxq.saved[which] || 0;
    });
    out.semanasSin = sem.size;
    out.avg = out.kg - out.kgSin > 0 ? out.usd / (out.kg - out.kgSin) : null;
    return out;
  };
  const revCur = c.revenueFor("cur");
  const revBase = c.revenueFor("base");
  return {
    c,
    view,
    rsView,
    campView,
    hasWish: c.hasWish,
    mCur,
    mBase,
    mWish,
    hasPrice,
    revCur,
    revBase,
    focus: wishFocusInfo(),
  };
}

// Pestaña «Brecha y comparación»: la tabla de comparación de escenarios y la brecha semana a semana de la campaña a la vista.
function wishRenderSections(wm, multi) {
  if (!wm) {
    if ($("wishCompareBody")) $("wishCompareBody").innerHTML = "";
    renderDynamicChart("wishGapChart", {
      type: "bar",
      categories: [],
      series: [],
      emptyText: "Sin bloques para esta selección.",
    });
    return;
  }
  wishRenderCmpPick(wm.c);
  wishRenderCompare(wm.c);
  wishRenderGapChart(wm.view, multi ? ` · campaña ${wm.campView}` : "");
}

// E. ARRANQUE (se llama una sola vez desde app.js, antes de initEscenarioModule: el primer dibujo ya necesita los precios)
function initWishModule() {
  WISH_PRICES = loadWishPrices();

  $("wishShowPrice")?.addEventListener("change", (e) => {
    WISH_UI.showPrice = e.target.checked;
    renderSim();
  });

  wireCmpBoxes();
  wireCmpDropdownClose();
  document.querySelectorAll(".cmp-ref").forEach((sel) =>
    sel.addEventListener("change", (e) => {
      WISH_UI.cmpRef = e.target.value;
      renderSim();
    }),
  );
  $("wishGapVs")?.addEventListener("change", (e) => {
    WISH_UI.gapVs = e.target.value;
    renderSim();
  });
  wireWishPriceButtons();

  initWishPriceTable();
}

// La lista de la derecha comparte las casillas del desplegable «Comparar».
function cmpAfter() {
  renderScenarios();
  renderSim();
}

// Deja solo ese escenario (y el presupuesto); 'base' quita todos los guardados.
function cmpOnly(id) {
  WISH_UI.cmpHide.delete("base");
  state.compare = new Set(id === "base" ? [] : [id]);
  if (WISH_UI.cmpRef !== "base" && !state.compare.has(WISH_UI.cmpRef))
    WISH_UI.cmpRef = "base";
  if (
    state.highlightScenario &&
    state.highlightScenario !== "__current__" &&
    !state.compare.has(state.highlightScenario)
  )
    state.highlightScenario = null;
  cmpAfter();
  if (typeof editGridSyncView === "function") {
    editGridSyncView();
    gridRefreshAll();
  }
}

// Desplegable «Comparar» (gráfico del Simulador y pestañas): marcar de a varios, «solo», marcar hasta el límite, quitar todos y buscar.
function wireCmpBoxes() {
  document.querySelectorAll(".cmp-chips").forEach((box) => {
    box.addEventListener("change", cmpBoxChange);
    box.addEventListener("click", (e) => cmpBoxClick(e, box));
    box.addEventListener("input", (e) => {
      if (!e.target.closest("[data-cmp-q]")) return;
      WISH_UI.cmpQuery = e.target.value;
      cmpDdApplyQuery();
    });
  });
}

function cmpBoxChange(e) {
  const el = e.target.closest("[data-cmp]");
  if (!el) return;
  const id = el.dataset.cmp;
  if (id === "base" || id === "cur") {
    if (el.checked) WISH_UI.cmpHide.delete(id);
    else WISH_UI.cmpHide.add(id);
  } else if (el.checked) {
    if (state.compare.size >= SCENARIO_COMPARE_LIMIT) {
      el.checked = false;
      showToast(
        `Ya tienes ${SCENARIO_COMPARE_LIMIT} escenarios comparándose a la vez — quita uno para agregar otro.`,
        "warn",
      );
      return;
    }
    state.compare.add(id);
  } else {
    state.compare.delete(id);
  }
  cmpAfter();
}

function cmpBoxClick(e, box) {
  const only = e.target.closest("[data-cmp-only]");
  if (only) {
    e.preventDefault(); // el botón vive dentro de la etiqueta de la casilla: que no la marque ni la desmarque
    cmpOnly(only.dataset.cmpOnly);
    return;
  }
  if (e.target.closest("[data-cmp-toggle]")) {
    cmpDdSetOpen(box, !box.classList.contains("open"));
    return;
  }
  if (e.target.closest("[data-cmp-none]")) {
    cmpOnly("base");
    return;
  }
  if (e.target.closest("[data-cmp-all]")) {
    const free = state.scenarios.filter(
      (s) => !state.compare.has(s.id) && s.id !== state.baseScenarioId,
    );
    const room = Math.max(0, SCENARIO_COMPARE_LIMIT - state.compare.size);
    free.slice(0, room).forEach((s) => state.compare.add(s.id));
    if (free.length > room)
      showToast(
        `Se marcaron ${SCENARIO_COMPARE_LIMIT}, el máximo a la vez. Faltan ${free.length - room} escenario${free.length - room === 1 ? "" : "s"}.`,
        "info",
      );
    cmpAfter();
  }
}

// Se cierra al hacer clic fuera, con Escape o al mover/redimensionar la ventana (el panel es flotante y quedaría mal puesto).
function wireCmpDropdownClose() {
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".cmp-chips")) cmpDdCloseAll();
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape") return;
      const open = [...cmpDdBoxes()].find((b) => b.classList.contains("open"));
      if (!open) return;
      e.stopPropagation();
      cmpDdSetOpen(open, false);
      const t = open.querySelector("[data-cmp-toggle]");
      if (t) t.focus();
    },
    true,
  );
  window.addEventListener("resize", cmpDdCloseAll);
  // Solo se cierra si lo que se desplaza es la página o un contenedor que lleva el botón (otros desplazamientos, como la tabla del Editor, no lo mueven).
  window.addEventListener(
    "scroll",
    (e) => {
      const t = e.target;
      cmpDdBoxes().forEach((b) => {
        if (
          b.classList.contains("open") &&
          (t === document || (t.contains && t.contains(b)))
        )
          cmpDdSetOpen(b, false);
      });
    },
    { capture: true, passive: true },
  );
}

function wireWishPriceButtons() {
  $("wishFillApply")?.addEventListener("click", wishApplyFill);
  $("wishPricesClear")?.addEventListener("click", wishClearPrices);
  $("wishPricesDownload")?.addEventListener("click", wishDownloadPrices);
  $("wishPricesImport")?.addEventListener("change", (e) => {
    const f = e.target.files[0];
    if (f) wishImportPrices(f);
    e.target.value = "";
  });
}
