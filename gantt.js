// GANTT DE PODA — calendario de poda por módulo y variedad (como la hoja "Gantt Poda" del Excel
// de presupuesto), pero automático: sale de la semana de poda de "Programacion" y muestra, bajo
// cada poda base, la poda de tus ESCENARIOS (el que estás editando y los guardados que marques).
// En el Excel, el Gantt es un calendario pintado a mano (Módulo/Variedad × semanas 46→36, con
// "Poda 2024/2025/2026" en colores) desconectado de todo cálculo. Acá:
//   - Una fila por módulo+variedad y campaña: la celda de color es la semana de poda del
//     PRESUPUESTO (cada campaña con su color, como los 3 años de la leyenda del Excel).
//   - Debajo, una fila "↳ escenario" por cada escenario que mueva esa poda, con el color del
//     escenario y los "+3"/"−2" semanas de diferencia. Escenarios que se dibujan: "Escenario
//     actual" (lo que editas ahora en Escenarios, si tiene ajustes de poda) y los guardados
//     marcados para comparar — el MISMO conjunto (state.compare) de Escenarios y Wish List.
//   - Solo lectura: los ajustes se hacen en Escenarios; esta pantalla no edita nada.
//
// Dos vistas de los MISMOS datos (ganttBuildModel): "Gráfico" (ECharts, serie custom: zoom/scroll
// con la rueda, tooltips, exportar PNG) y "Tabla" (HTML estilo Excel: imprime bien y sirve en
// pantallas chicas).
//
// Eje de semanas: igual que el resto del dashboard, las semanas > 40 son del año calendario
// ANTERIOR al de la campaña (ver calcularInicioCosecha, calendario.js): una poda en la semana 48
// de la campaña 26/27 es de diciembre de 2025. Por eso el eje arranca en la semana 41 y sigue
// hasta la 40, y solo se dibuja el tramo que realmente usan los datos (±1 semana).
//
// Depende de globals de app.js/escenario.js/filtros.js (todos se usan dentro de funciones):
// $, rows, state, months, rowKey, normalizeWeek, filterRows, getFilterValue, fillCheckboxFilter,
// GANTT_FILTER_FIELDS, campaignOrder, campaignColorMap, currentCampaignLabel, closestAvailableCampaign,
// uniq, fHa, EVERGREEN_PALETTE, SCENARIO_COMPARE_LIMIT, showToast, renderScenarios, renderSim,
// getChartInstance, CHART_INSTANCES.

const GANTT_DIM = "#5f6b76"; // gris oscuro de las podas que quedan fuera del filtro (modo «Ver todo»)
const GANTT_AXIS_START = 41; // semanas 41..52 = año anterior; 1..40 = año de la campaña
const GANTT_UI = { inited: false, view: null, model: null, lastN: null };

// Medidas de la vista de gráfico (px). Columnas de texto a la izquierda, semanas a la derecha.
const GANTT_ROW_H = 24;
const GANTT_HEADER_H = 50;
const GANTT_LEFT = 436;
const GANTT_RIGHT = 30;

// El MISMO dibujo se usa en dos sitios: la pantalla "Gantt de poda" (solo lectura) y la pestaña "Gantt de poda" de
// Escenarios (edit: true, se pueden mover las podas). Cada uno tiene su gráfico, su estado y su mensaje de "vacío".
const GANTT_CTX_VIEW = {
  id: "ganttChart",
  emptyId: "ganttChartEmpty",
  ui: GANTT_UI,
  edit: false,
  compactId: "gantt-view",
};
// scen = escenarios guardados que se dibujan (Set de ids); null = los mismos que marca el gráfico (state.compare). En el Gantt de Escenarios los escenarios llevan además una fila «+0» donde no mueven el bloque.
const GANTT_REAL_KEY = "acp_dashboard_poda_real_v1"; // «Poda real» queda encendida salvo que se apague (se recuerda en este navegador)
const GANTT_EDIT_UI = {
  model: null,
  firstRow: 0,
  sig: "",
  sel: null,
  drag: null,
  endedAt: 0,
  scen: null,
  showReal: (() => {
    try {
      return localStorage.getItem(GANTT_REAL_KEY) !== "0";
    } catch (_) {
      return true;
    }
  })(),
};
// Poda real (histórico de podas, podasReal.js: opcional): color de sus barras y si se dibuja (interruptor «Poda real»). El año de una poda real es el de su registro (anio_poda); si no, el de la regla del eje.
const GANTT_REAL_COLOR = "#1f78a8";
const ganttRealOn = () =>
  typeof PodasReal !== "undefined" &&
  !!GANTT_EDIT_UI.showReal &&
  PodasReal.S.filas.length > 0;
// Semanas de poda real de los bloques que se ven (para que el eje las abarque sin abrirse a todo el histórico): las de las filas históricas y las de los bloques del presupuesto que tienen poda real.
const ganttRealWeeks = (rs) =>
  ganttRealOn()
    ? rs.flatMap((r) => {
        const a = r._real
          ? { targetPrune: r.base_prune, targetPruneEnd: r._pruneEnd }
          : PodasReal.ajustes()[rowKey(r)];
        return a ? [a.targetPrune, a.targetPruneEnd] : [];
      })
    : [];
const GANTT_CTX_EDIT = {
  id: "gEditChart",
  emptyId: "gEditChartEmpty",
  ui: GANTT_EDIT_UI,
  edit: true,
  compactId: "gantt-edit",
};

// Medidas del gráfico. "Letra grande" (fontScale, app.js) agranda también su texto (ECharts lo dibuja en canvas) y, con él,
// el alto de fila y las columnas de la izquierda; con letra normal (z = 1) queda igual que siempre. En modo edición la
// izquierda es más angosta (sin Condición ni ha: salen en la tarjeta de la poda elegida) para dar más ancho a las semanas.
// «Comprimir» (compactar.js, opcional: si el archivo no está, todo sigue igual): con el interruptor encendido las filas miden lo justo para ver TODAS sin barra de
// desplazamiento (mínimo 13 px) y el texto se achica con ellas. Se puede apagar quitando compactar.js de index.html.
const ganttCtx = (edit) => (edit ? GANTT_CTX_EDIT : GANTT_CTX_VIEW);
const ganttCompact = (edit) =>
  typeof Compactar !== "undefined" && Compactar.on(ganttCtx(edit).compactId);
function ganttRowH(edit, n, z) {
  const ctx = ganttCtx(edit),
    base = GANTT_ROW_H * z;
  if (!n || typeof Compactar === "undefined") return base;
  return (
    Compactar.fila({
      id: ctx.compactId,
      el: $(ctx.id),
      cont: ".zoom-modal.zoom-fluido, .zoom-body, #simTabGantt",
      n,
      fijo: GANTT_HEADER_H * z + 16,
      min: 13 * z,
      max: base,
    }) || base
  );
}

function ganttLayout(edit, n) {
  const z = fontScale();
  const s = (v) => v * z;
  const rowH = ganttRowH(edit, n, z);
  const byMod = edit && !GANTT_EDIT_UI.showVariety; // Gantt editable por módulo: sin la columna Variedad (con «Ver variedad» vuelve)
  const L = byMod
    ? {
        company: 6,
        module: 56,
        variety: 104,
        wVariety: 112,
        dot: 128,
        camp: 138,
        left: 196,
        head: [
          ["Empresa", 6],
          ["Módulo", 56],
          ["Campaña", 118],
        ],
      }
    : edit
      ? {
          company: 6,
          module: 56,
          variety: 104,
          wVariety: 112,
          dot: 232,
          camp: 242,
          left: 300,
          head: [
            ["Empresa", 6],
            ["Módulo", 56],
            ["Variedad", 104],
            ["Campaña", 224],
          ],
        }
      : {
          company: 6,
          module: 62,
          variety: 114,
          wVariety: 114,
          dot: 240,
          camp: 250,
          cond: 316,
          wCond: 80,
          ha: 428,
          left: GANTT_LEFT,
          head: [
            ["Empresa", 6],
            ["Módulo", 62],
            ["Variedad", 114],
            ["Campaña", 234],
            ["Condición", 316],
            ["ha", 400],
          ],
        };
  return {
    z,
    edit,
    right: GANTT_RIGHT,
    left: s(L.left),
    headerH: s(GANTT_HEADER_H),
    rowH,
    fz: Math.min(1, Math.max(0.8, (rowH / s(GANTT_ROW_H)) * 1.2)),
    x: {
      company: s(L.company),
      module: s(L.module),
      variety: s(L.variety),
      dot: s(L.dot),
      camp: s(L.camp),
      cond: s(L.cond || 0),
      ha: s(L.ha || 0),
    },
    w: { variety: s(L.wVariety), cond: s(L.wCond || 0) },
    head: L.head.map(([t, x]) => [t, s(x)]),
  };
}

// Semana (1-52) -> posición en el eje (0..51): 41 -> 0, 52 -> 11, 1 -> 12, 40 -> 51.
function ganttPos(w) {
  const n = normalizeWeek(w);
  if (n == null) return null;
  return n >= GANTT_AXIS_START
    ? n - GANTT_AXIS_START
    : n + (52 - GANTT_AXIS_START);
}

// Posición del eje -> semana (1-52).
function ganttWeekAt(pos) {
  return pos <= 52 - GANTT_AXIS_START
    ? pos + GANTT_AXIS_START
    : pos - (52 - GANTT_AXIS_START);
}

// Año calendario real de una poda: semanas > 40 son del año anterior al de la campaña ("Año 26"
// = campaña 26/27 -> poda en la semana 48 = diciembre de 2025; semana 2 = enero de 2026).
function ganttYear(campaign, w) {
  const y = parseInt(campaign, 10);
  if (!isFinite(y)) return null;
  return 2000 + y - (normalizeWeek(w) >= GANTT_AXIS_START ? 1 : 0);
}

// Semana de poda base (del presupuesto) de un bloque; null si Programacion no la trae.
function ganttBase(r) {
  return r.base_prune != null ? normalizeWeek(r.base_prune) : null;
}

// Contexto de cortes en modo «Solo estos cortes» para el Gantt de poda (versionesBD.js).
function ganttCampsFiltro() {
  const sel = typeof getFilterValue === "function" ? getFilterValue("campaign") : null;
  if (sel && sel.size) return [...sel];
  return typeof viewCamps === "function" ? viewCamps() : [];
}
function ganttCorteCtx() {
  if (typeof Versiones === "undefined" || !Versiones.contextoCortes) return null;
  const ctx = Versiones.contextoCortes(ganttCampsFiltro());
  return ctx && ctx.solo ? ctx : null;
}

// Presupuesto del Gantt editable: el del Excel, el corte de referencia en modo «Solo estos cortes», o el escenario elegido como presupuesto (estrella).
const ganttBaseColor = () => {
  const vc = ganttCorteCtx();
  if (vc) return vc.ref.color || PPTO_COLOR;
  const b = typeof baseScenario === "function" ? baseScenario() : null;
  return b ? b.color || PPTO_COLOR : PPTO_COLOR;
};
const ganttBaseOv = () => {
  if (ganttCorteCtx()) return null;
  const b = typeof baseScenario === "function" ? baseScenario() : null;
  return b ? b.overrides || {} : null;
};
function ganttBaseView(r) {
  const ov = ganttBaseOv();
  const t = ov ? ganttTarget(r, ov) : null;
  if (t != null && t !== ganttBase(r))
    return { base: t, tramos: [{ from: t, to: t, ha: +r.ha_prod || 0 }] };
  return { base: ganttBase(r), tramos: ganttParts(r) };
}

// Tramos de poda de un bloque: [{ from, to, ha }] con semanas 1-52 ("to" = "from" si la poda es de
// una sola semana; "to" > "from" cuando abarca varias, ej. de la 42 a la 44). Salen de los renglones
// de "Programacion" (r.prune_parts): un bloque puede tener varios tramos (una parte del área se poda
// en una semana y otra en otra). Se omiten los renglones sin área ni kg (≈0 ha, solo relleno del
// Excel). Si el bloque no trae tramos (presupuesto guardado antes de esta versión, o cargado por
// CSV) queda un solo tramo en la poda base, como siempre.
function ganttParts(r) {
  const parts = (r.prune_parts || [])
    .filter(
      (p) => p && p.week != null && ((+p.ha || 0) >= 0.01 || (+p.kg || 0) >= 1),
    )
    .map((p) => ({
      from: normalizeWeek(p.week),
      to: normalizeWeek(p.to != null ? p.to : p.week),
      ha: +p.ha || 0,
    }));
  if (parts.length) return parts;
  const b = ganttBase(r);
  if (b != null && r._pruneEnd != null)
    return [{ from: b, to: normalizeWeek(r._pruneEnd), ha: 0 }]; // poda real de un bloque podado en semanas distintas
  return b == null ? [] : [{ from: b, to: b, ha: +r.ha_prod || 0 }];
}

// Semana de poda que un conjunto de ajustes (state.overrides o los de un escenario guardado) le da
// a un bloque; null si ese conjunto no toca la poda de este bloque.
function ganttTarget(r, overrides) {
  const o = overrides && overrides[rowKey(r)];
  return o && o.targetPrune != null ? normalizeWeek(o.targetPrune) : null;
}

// Poda del presupuesto del Excel frente al escenario elegido como presupuesto: en los bloques donde ese escenario movió la poda, la semana original del Excel.
// Es lo que dibuja el escenario «Presupuesto del Excel» (que no tiene ajustes propios) en el Gantt.
function ganttExcelOv() {
  const bo = ganttBaseOv() || {},
    out = {};
  rows.forEach((r) => {
    const k = rowKey(r);
    if (bo[k] && bo[k].targetPrune != null && ganttBase(r) != null)
      out[k] = { targetPrune: ganttBase(r) };
  });
  return out;
}

// Última semana de poda de un ajuste que cubre varias (hoy solo la poda real de un bloque podado en semanas distintas); null si es una sola.
function ganttTargetEnd(r, overrides) {
  const o = overrides && overrides[rowKey(r)];
  return o && o.targetPrune != null && o.targetPruneEnd != null
    ? normalizeWeek(o.targetPruneEnd)
    : null;
}

const ganttHasPrune = (overrides) =>
  Object.values(overrides || {}).some((o) => o && o.targetPrune != null);

// Línea (con salto de línea delante) con lo que dice la matriz de poda (escenario.js / matrizPoda.js) de una semana de
// poda: cuánto rinde frente a la óptima (con el tipo de año de la campaña) y, con vsWeek, cuánto cambian los kg frente a esa otra semana (la del
// presupuesto). '' sin matriz o si la variedad o la semana no tienen factor: nunca se inventa.
function ganttMatrixTip(r, week, vsWeek) {
  if (!podaMatrixLoaded() || week == null || !podaConMatriz(r.campaign)) return ""; // desde 28/29 sin matriz de poda
  const yi = podaYearIdx(r.campaign);
  const f = podaFactor(r.variety, week, yi);
  if (f == null) return "";
  const pct = (v) => `${Math.round(v * 100)} %`;
  if (vsWeek == null) {
    const opt = podaOptimalWeeks(r.variety, yi);
    return `\nMatriz de poda: rinde ${pct(f)}${opt ? ` (óptima: semana ${opt.text})` : ""}`;
  }
  const g = podaFactor(r.variety, vsWeek, PODA_YEAR_TYPE); // el presupuesto está hecho con año neutral
  if (!(g > 0)) return `\nMatriz de poda: rinde ${pct(f)}`;
  const d = 100 * (f / g - 1);
  return `\nMatriz de poda: rinde ${pct(f)} (${d > 0 ? "+" : ""}${d.toFixed(1)} % de kg vs la poda del presupuesto)`;
}

// Escenarios a dibujar: el actual (solo si ya tiene ajustes de poda) y los guardados marcados para
// comparar. Cada uno: { id, name, color, overrides }.
// En el Gantt editable (edit) los guardados que se dibujan los elige el propio Gantt (GANTT_EDIT_UI.scen; sin elegir, los mismos del gráfico) y, con
// el actual también entra cuando solo tiene ajustes de kg/planta, y cada escenario dibuja una fila «↳ +0» en los bloques que no mueve.
function ganttSeries(edit = false) {
  const vc = ganttCorteCtx();
  if (vc) {
    return vc.comparados.map((ct) => ({
      id: `__corte__:${ct.id}`,
      name: ct.nombre,
      color: ct.color,
      overrides: ct.overrides,
    }));
  }
  const out = [];
  const ed = state.editingScenarioId
    ? state.scenarios.find((s) => s.id === state.editingScenarioId)
    : null;
  // Los ajustes en curso: «Escenario actual», o —si se está modificando uno guardado— ese mismo escenario, con SU nombre, color y lugar en la lista:
  // no se agrega una fila más, la fila del escenario pasa a ser la que se puede mover (su versión guardada no se dibuja aparte).
  // Los ajustes de poda en curso solo cuentan si difieren de los del escenario elegido como presupuesto (el escenario actual parte de ellos).
  const baseOv = ganttBaseOv() || {};
  const prunesDiffer = () =>
    [
      ...new Set([...Object.keys(state.overrides), ...Object.keys(baseOv)]),
    ].some(
      (k) =>
        ((state.overrides[k] || {}).targetPrune ?? null) !==
        ((baseOv[k] || {}).targetPrune ?? null),
    );
  const cur =
    (ganttHasPrune(state.overrides) && (!ganttBaseOv() || prunesDiffer())) ||
    (edit && Object.keys(state.overrides).length > 0)
      ? {
          id: "__current__",
          name: ed ? ed.name : "Escenario actual",
          color: currentScenarioColor(),
          overrides: state.overrides,
        }
      : null;
  if (cur && !ed) out.push(cur);
  const pick = edit && GANTT_EDIT_UI.scen ? GANTT_EDIT_UI.scen : state.compare;
  state.scenarios
    .filter(
      (s) =>
        ((pick.has(s.id) && s.id !== state.baseScenarioId) ||
          (ed && s.id === ed.id)) &&
        !ForecastEscenario.es(s), // el Forecast no mueve podas: no tiene fila en el Gantt
    )
    .forEach((s) => {
      // el escenario que es el presupuesto ya es la fila base
      if (ed && s.id === ed.id) {
        if (cur) out.push(cur);
        return;
      }
      out.push({
        id: s.id,
        name: s.name,
        color: s.color || EVERGREEN_PALETTE[1],
        overrides: s.system === "excel" ? ganttExcelOv() : s.overrides || {},
      });
    });
  if (edit && ganttRealOn())
    out.push({
      id: "__real__",
      name: "Poda real",
      color: GANTT_REAL_COLOR,
      overrides: PodasReal.ajustes(),
      years: PodasReal.anios(),
      yearsEnd: PodasReal.aniosFin(),
    }); // la poda ejecutada, para comparar con el presupuesto
  if (typeof Versiones !== "undefined" && Versiones.seriesGanttOverlay) {
    Versiones.seriesGanttOverlay(ganttCampsFiltro()).forEach((sr) =>
      out.push(sr),
    );
  }
  return out;
}

// «semana 3 (Ene 2025)» o, para una poda de varias semanas, «semanas 3 a 4 (Ene 2025)» (con los dos meses si cambian). ya/yb = año de cada semana si se conoce (poda real);
// sin él, el que da la campaña.
function ganttCuando(camp, a, b, ya, yb) {
  const m = (w, y) => `${months[w - 1]} ${y ?? ganttYear(camp, w)}`;
  if (b == null || (b === a && (yb ?? ya) === ya))
    return `semana ${a} (${m(a, ya)})`;
  const ma = m(a, ya),
    mb = m(b, yb ?? ya);
  return `semanas ${a} a ${b} (${ma === mb ? ma : `${ma} – ${mb}`})`;
}

// ¿El escenario tiene algún ajuste en esa campaña? Las filas «+0» solo salen en las campañas que el escenario toca (en las demás no hay nada que comparar).
const ganttScenTouches = (sr, camp) =>
  (sr.camps ||= new Set(
    Object.keys(sr.overrides || {}).map((k) => k.split("|")[1]),
  )).has(camp);

// Semana a la que un escenario lleva un bloque (`end` = la última si cubre varias): la de su ajuste de poda (`own`) o, donde no la mueve, la del presupuesto (fila «+0»; solo con `same`, que es el Gantt de
// Escenarios). null = ese escenario no lleva fila para el bloque: no lo toca, mueve a la misma semana sin `same`, es la poda real donde no hubo poda, o el bloque no tiene semana.
function ganttScenWeek(sr, r, base, same) {
  const own = ganttTarget(r, sr.overrides);
  if (
    own == null
      ? !(same && sr.id !== "__real__" && ganttScenTouches(sr, r.campaign))
      : own === base && !same
  )
    return null;
  const tgt = own != null ? own : base;
  return tgt == null
    ? null
    : {
        tgt,
        own: own != null,
        end: own != null ? ganttTargetEnd(r, sr.overrides) : null,
      };
}

// Vista por defecto: gráfico en pantallas anchas, tabla en pantallas chicas (el gráfico necesita
// ancho para las columnas de texto + las semanas).
function ganttView() {
  return GANTT_UI.view || (window.innerWidth >= 900 ? "chart" : "table");
}

// MODELO (lo comparten la vista de tabla y la de gráfico)
// Ventana del eje: se calcula sobre TODO el presupuesto y TODOS los escenarios (marcados o no),
// no solo lo filtrado, para que el eje no "salte" al cambiar un filtro o marcar un escenario.
function ganttAxisPositions(pad = 1, extra = []) {
  const allOverrides = [
    state.overrides,
    ...state.scenarios.map((s) => s.overrides || {}),
  ];
  let minPos = 51,
    maxPos = 0,
    any = false;
  rows.forEach((r) => {
    const tramos = ganttParts(r).flatMap((p) => [p.from, p.to]);
    [
      ganttBase(r),
      ...tramos,
      ...allOverrides.map((o) => ganttTarget(r, o)),
    ].forEach((w) => {
      const pos = w == null ? null : ganttPos(w);
      if (pos == null) return;
      any = true;
      minPos = Math.min(minPos, pos);
      maxPos = Math.max(maxPos, pos);
    });
  });
  extra.forEach((w) => {
    const pos = w == null ? null : ganttPos(w);
    if (pos == null) return;
    any = true;
    minPos = Math.min(minPos, pos);
    maxPos = Math.max(maxPos, pos);
  });
  if (!any) {
    minPos = 7;
    maxPos = 32;
  }
  minPos = Math.max(0, minPos - pad);
  maxPos = Math.min(51, maxPos + pad);
  const list = [];
  for (let p = minPos; p <= maxPos; p++) list.push(p);
  return list;
}

// Barras de la poda REAL de unos bloques ya podados (histórico de podas), en lugar de la barra del presupuesto: una por semana (o rango) distinta, con su año. `lbl` = el encabezado
// del globo (la fila y sus variedades), `base` = la semana de poda del presupuesto (para decir si coincide con la real o cuánto difiere) y `editTip` lo mismo que en la barra del presupuesto.
// Si ningún bloque trae poda real devuelve [].
function ganttRealSegs(bs, lbl, p0, base, editTip, extra = "") {
  const grupos = new Map();
  bs.forEach((b) => {
    const h = podaHecha(rowKey(b));
    if (!h) return;
    const k = `${h.year}|${h.week}|${h.yearEnd}|${h.weekEnd}`;
    if (!grupos.has(k)) grupos.set(k, { h, camp: b.campaign });
  });
  return [...grupos.values()]
    .sort((a, b) => a.h.year * 100 + a.h.week - (b.h.year * 100 + b.h.week))
    .map(({ h, camp }) => {
      const rango = h.weekEnd !== h.week || h.yearEnd !== h.year;
      const c0 = ganttPos(h.week) - p0,
        c1 = Math.max(c0, ganttPos(h.weekEnd) - p0);
      const dif = base == null ? null : ganttPos(h.week) - ganttPos(base);
      const ppto =
        base == null
          ? ""
          : `
Poda base (presupuesto): ${ganttCuando(camp, base)}${dif === 0 ? " · coincide con la real" : ` · la real difiere ${dif > 0 ? "+" : ""}${dif} sem.`}`;
      return {
        col: c0,
        colEnd: c1,
        tip: `${lbl}
Poda real: ${ganttCuando(camp, h.week, rango ? h.weekEnd : null, h.year, h.yearEnd)}${ppto}${extra}${editTip}`,
      };
    });
}

function ganttNat(a, b) {
  return String(a ?? "").localeCompare(String(b ?? ""), "es", {
    numeric: true,
  });
}

// Piezas que comparten el modelo por variedad y el modelo por módulo: filas en gris (fuera del filtro), campañas, colores, series y contadores.
// opts.hi = claves de las filas que SÍ cumplen el filtro cuando se ven todas (modo «Ver todo»): las demás se dibujan en gris y no se mueven.
// En el Gantt de Escenarios las barras de la poda del presupuesto llevan el amarillo fijo del Presupuesto (la campaña se lee en su fila);
// los colores propios quedan para los escenarios (filas «↳»). La pantalla suelta (campColor) sigue distinguiendo las campañas por color.
function ganttModelBasics(rs, opts, edit, campColor) {
  const hi = opts.hi || null;
  const isDim = (r) => !!hi && !hi.has(rowKey(r));
  const camps = uniq(rs.filter((r) => !isDim(r)).map((r) => r.campaign)).sort(
    (a, b) => campaignOrder(a) - campaignOrder(b),
  );
  const color = campColor
    ? campaignColorMap(camps)
    : Object.fromEntries(camps.map((c) => [c, ganttBaseColor()]));
  const series = ganttSeries(edit);
  const movedBy = {}; // id de escenario -> filas visibles donde mueve la poda
  series.forEach((sr) => {
    movedBy[sr.id] = 0;
  });
  return { isDim, camps, color, series, movedBy, sinPoda: [], items: [] };
}

function ganttModelResult(posList, m, nBlocks) {
  return {
    posList,
    items: m.items,
    camps: m.camps,
    color: m.color,
    series: m.series,
    movedBy: m.movedBy,
    sinPoda: m.sinPoda,
    nBlocks,
    nRows: m.items.filter((i) => i.kind === "base").length,
  };
}

// Por qué una poda no se puede mover (null si sí). El simulador guarda una sola semana de poda (targetPrune) por bloque, no tramos: una poda de dos tramos o de varias semanas se ve, pero con candado.
function ganttLockedReason(real, hecha, multi, base) {
  return real
    ? "Poda real (histórico de podas): solo lectura."
    : hecha
      ? ganttYaPodado(hecha)
      : multi
        ? "Esta poda tiene dos tramos o abarca varias semanas; el simulador maneja una sola semana de poda por bloque, así que no se puede mover aquí."
        : base == null
          ? "Este bloque no tiene semana de poda en el presupuesto."
          : null;
}

function ganttEditTip(dim, locked, editable, canEdit, extra = "") {
  return dim
    ? "\nFuera del filtro actual (gris): solo para comparar"
    : locked
      ? `\n🔒 ${locked}`
      : editable
        ? "\nArrastra la barra para moverla, o haz clic y usa los botones − / +" +
          extra
        : canEdit
          ? ""
          : "\nSolo lectura: elige un filtro arriba para poder moverla";
}

// Tramos de la poda base: normalmente uno de una sola semana; puede haber varios tramos (parte del área en una semana y parte en otra) o un tramo de varias semanas (inicio → fin).
// `tip(rótulo, cuándo, parte)` arma el globo de cada tramo.
function ganttBaseSegs(tramos, p0, camp, r0, tip) {
  return tramos.map((t) => {
    const c0 = ganttPos(t.from) - p0;
    const c1 = Math.max(c0, ganttPos(t.to) - p0);
    const cuando = ganttCuando(camp, t.from, t.to, r0._anioPoda, r0._anioFin);
    const parte =
      !r0._real && (tramos.length > 1 || t.to !== t.from)
        ? ` · ${fHa(t.ha)} ha de este tramo`
        : "";
    return {
      col: c0,
      colEnd: c1,
      tip: tip(r0._real ? "Poda real" : "Poda base", cuando, parte),
    };
  });
}

function ganttScenLabel(sr) {
  return sr.id === "__real__" ? "Poda real" : `Escenario «${sr.name}»`;
}

function ganttBaseWeekLine(base, shift) {
  return `Poda base: semana ${base ?? "—"}${shift != null ? ` · movida ${shift > 0 ? "+" : ""}${shift} sem.` : ""}`;
}

function ganttScenTip(isCur, editable) {
  return isCur
    ? editable
      ? "\nArrastra la barra para cambiarla, o haz clic y usa los botones − / +"
      : ""
    : '\nEscenario guardado: solo para comparar (para cambiarlo, pulsa "Modificar" en su tarjeta de arriba)';
}

// Cabecera de una fila «↳» de escenario: posición de la barra y texto con lo que se movió respecto a la poda base.
function ganttScenHead(sr, tgt, end, basePos, p0) {
  const tgtPos = ganttPos(tgt);
  const shift = basePos != null ? tgtPos - basePos : null;
  return {
    shift,
    head: {
      kind: "scen",
      name: sr.name,
      color: sr.color,
      col: tgtPos - p0,
      colEnd: end != null ? Math.max(tgtPos, ganttPos(end)) - p0 : null,
      text:
        shift == null
          ? "nuevo"
          : shift === 0
            ? "+0"
            : `${shift > 0 ? "+" : "−"}${Math.abs(shift)}`,
    },
  };
}

// Devuelve { posList, items, camps, color, series, movedBy, sinPoda, nBlocks, nRows }.
// items: una entrada por fila dibujada, en orden:
//   { kind:'base', first, company, module, variety, campaign, condition, ha, color, col, segs, tip }
//       segs = [{ col, colEnd, tip }]: tramos de poda (colEnd > col = poda de varias semanas)
//   { kind:'scen', name, color, col, text, tip }       (col = índice dentro de posList, o null)
function ganttBuildModel(rs, opts = {}) {
  // opts.edit = modelo del Gantt editable (pestaña de Escenarios): cada fila lleva la clave del bloque (key), su fila
  // del Excel (r), si se puede mover (editable) o por qué no (locked). opts.pad = semanas de holgura del eje a cada lado.
  const edit = !!opts.edit;
  const posList = ganttAxisPositions(
    opts.pad == null ? 1 : opts.pad,
    ganttRealWeeks(rs),
  );
  if (edit && !GANTT_EDIT_UI.showVariety)
    return ganttBuildModuleModel(rs, opts, posList);

  const list = ganttGroupsByVariety(rs);
  const m = ganttModelBasics(rs, opts, edit, !edit);
  const p0 = posList[0];
  list.forEach((g) => {
    g.forEach((r, gi) => {
      const c = ganttVarietyRowCtx(r, opts, edit, m);
      m.items.push(ganttVarietyBaseItem(r, gi === 0, c, edit, m, p0));
      ganttVarietyScenItems(r, c, edit, m, p0);
    });
  });
  return ganttModelResult(posList, m, list.length);
}

// Grupos ordenados: Empresa, Módulo (orden natural: 2 antes que 10), Variedad — igual que el
// Excel, donde las podas de varios años de un módulo+variedad van juntas aunque la Condición
// cambie entre campañas (Convencional -> Orgánico). Dentro de cada grupo, las campañas de la
// más antigua a la más reciente.
function ganttGroupsByVariety(rs) {
  const groups = new Map();
  rs.forEach((r) => {
    const k = [r.company, r.module, r.variety].join("|");
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  });
  const list = [...groups.values()].sort((A, B) => {
    const a = A[0],
      b = B[0];
    return (
      ganttNat(a.company, b.company) ||
      ganttNat(a.module, b.module) ||
      ganttNat(a.variety, b.variety)
    );
  });
  list.forEach((g) =>
    g.sort(
      (a, b) =>
        campaignOrder(a.campaign) - campaignOrder(b.campaign) ||
        ganttNat(a.condition, b.condition),
    ),
  );
  return list;
}

// Lo que necesitan la fila de un bloque y sus filas «↳»: semana base, textos del globo y si se puede mover.
function ganttVarietyRowCtx(r, opts, edit, m) {
  const bv = ganttBaseView(r);
  const base = bv.base;
  const dim = m.isDim(r);
  if (base == null && !dim)
    m.sinPoda.push(`${r.company} ${r.module} ${r.variety} ${r.campaign}`);
  const basePos = base != null ? ganttPos(base) : null;
  const lbl = `${r.company} · Mód ${r.module} · ${r.variety} · ${r.campaign}`;
  const cond = `Condición: ${r.condition || "—"}${r._real ? "" : ` · ${fHa(r.ha_prod)} ha`}`;
  const mxBase = ganttMatrixTip(r, base);
  const tramos = bv.tramos;
  const hecha = r._real ? null : podaHecha(rowKey(r));
  const locked = ganttLockedReason(
    r._real,
    hecha,
    tramos.length > 1 || tramos.some((t) => t.to !== t.from),
    base,
  );
  const editable = edit && !!opts.canEdit && !locked && !dim;
  const editTip = !edit
    ? ""
    : ganttEditTip(dim, locked, editable, opts.canEdit);
  // Una poda ya hecha (histórico de podas) no lleva la barra del presupuesto mientras se ve la poda real: la que cuenta es la real.
  const sinBarra = !!hecha && m.series.some((sr) => sr.id === "__real__");
  return {
    base,
    basePos,
    dim,
    lbl,
    cond,
    mxBase,
    tramos,
    hecha,
    locked,
    editable,
    editTip,
    sinBarra,
  };
}

function ganttVarietyBaseItem(r, first, c, edit, m, p0) {
  const segsPpto = ganttBaseSegs(
    c.sinBarra ? [] : c.tramos,
    p0,
    r.campaign,
    r,
    (rot, cuando, parte) =>
      `${c.lbl}\n${rot}: ${cuando}${parte}\n${c.cond}${c.mxBase}${c.editTip}`,
  );
  const segs = c.sinBarra
    ? ganttRealSegs(
        [r],
        c.lbl,
        p0,
        c.base,
        c.editTip,
        `
${c.cond}`,
      )
    : segsPpto; // la poda real del bloque ya podado, en su propia fila (ver la vista por módulo)
  return {
    kind: "base",
    first,
    company: r.company,
    module: r.module,
    variety: r.variety,
    campaign: r.campaign,
    condition: r.condition || "—",
    ha: fHa(r.ha_prod),
    color: c.dim
      ? GANTT_DIM
      : r._real || c.sinBarra
        ? GANTT_REAL_COLOR
        : m.color[r.campaign],
    dim: c.dim,
    realBar: c.sinBarra,
    col: segs.length ? segs[0].col : null,
    segs,
    tip: segs.length ? segs[0].tip : `${c.lbl}${c.editTip}`,
    ...(edit
      ? {
          key: rowKey(r),
          r,
          rs: [r],
          baseWeek: c.base,
          locked: c.locked,
          editable: c.editable,
        }
      : {}),
  };
}

// Una fila "↳" por cada escenario que MUEVA esta poda (si coincide con la base, no se dibuja).
function ganttVarietyScenItems(r, c, edit, m, p0) {
  m.series.forEach((sr) => {
    if (c.dim || (sr.id === "__real__" && c.sinBarra)) return; // lo que está fuera del filtro no lleva filas «↳» de escenario; y la poda real ya es la barra de la propia fila
    const sw = ganttScenWeek(sr, r, c.base, edit && !c.hecha); // en una poda ya hecha solo salen los escenarios que de verdad la mueven
    if (!sw) return;
    const tgt = sw.tgt;
    if (tgt !== c.base) m.movedBy[sr.id]++;
    const { shift, head } = ganttScenHead(sr, tgt, sw.end, c.basePos, p0);
    const isCur = sr.id === "__current__";
    const scenTip = !edit ? "" : ganttScenTip(isCur, c.editable);
    m.items.push({
      ...head,
      tip: `${c.lbl}\n${ganttScenLabel(sr)}: ${!sw.own ? (sr.overrides && sr.overrides[rowKey(r)] ? "no cambia la poda de este bloque (solo ajusta kg/planta)" : "no toca este bloque (queda en la poda del presupuesto)") : `poda ${ganttCuando(r.campaign, tgt, sw.end, sr.years && sr.years[rowKey(r)], sr.yearsEnd && sr.yearsEnd[rowKey(r)])}`}\n${ganttBaseWeekLine(c.base, shift)}\n${c.cond}${!sw.own ? "" : ganttMatrixTip(r, tgt, c.base)}${scenTip}`,
      ...(edit
        ? {
            key: rowKey(r),
            r,
            rs: [r],
            baseWeek: c.base,
            sid: sr.id,
            week: tgt,
            editable: c.editable && isCur,
          }
        : {}),
    });
  });
}

// Gantt editable POR MÓDULO: una fila por empresa + módulo + campaña (+ semana de poda: si las variedades del módulo tienen podas distintas salen
// varias filas, una por semana, para que cada barra siga siendo un solo movimiento). Cada fila agrupa los bloques (rs) que comparten esa semana; los filtros
// de arriba siguen mandando (solo entran los bloques filtrados, o con «Ver todo» los de la campaña y empresa, los demás en gris). Mover una barra mueve todos sus bloques.
// Un bloque con dos tramos de poda (bloqueado) o sin semana de poda va aparte, en su propia fila.
function ganttBuildModuleModel(rs, opts, posList) {
  const p0 = posList[0];
  const m = ganttModelBasics(rs, opts, true, false);
  const list = ganttModuleUnits(rs, m.isDim);
  let prevMod = null;
  list.forEach((u) => {
    const modKey = `${u.company}|${u.module}`;
    const first = modKey !== prevMod;
    prevMod = modKey;
    const c = ganttModuleRowCtx(u, opts, m);
    m.items.push(ganttModuleBaseItem(u, first, c, m, p0));
    ganttModuleScenItems(u, c, m, p0);
  });
  return ganttModelResult(posList, m, list.length);
}

// Filas del Gantt por módulo: los bloques de una empresa + módulo + campaña que comparten semana de poda (las podas ya hechas y los bloques fuera del filtro van aparte).
function ganttModuleUnits(rs, isDim) {
  const units = new Map();
  rs.forEach((r) => {
    const bv = ganttBaseView(r),
      base = bv.base,
      tramos = bv.tramos,
      dim = isDim(r);
    const multi = tramos.length > 1 || tramos.some((t) => t.to !== t.from);
    const hecha = podaHecha(rowKey(r)); // las podas ya hechas van en sus propias filas, con candado
    const k = [
      r.company,
      r.module,
      r.campaign,
      dim ? "d" : "a",
      ...(hecha ? ["h"] : []),
      multi ? `L${rowKey(r)}` : base == null ? "sin" : `w${base}`,
    ].join("|");
    if (!units.has(k))
      units.set(k, {
        k,
        company: r.company,
        module: r.module,
        campaign: r.campaign,
        dim,
        base,
        multi,
        hecha,
        rs: [],
      });
    units.get(k).rs.push(r);
  });
  return [...units.values()].sort(
    (a, b) =>
      ganttNat(a.company, b.company) ||
      ganttNat(a.module, b.module) ||
      campaignOrder(a.campaign) - campaignOrder(b.campaign) ||
      (a.dim === b.dim ? 0 : a.dim ? 1 : -1) ||
      (a.base ?? 99) - (b.base ?? 99),
  );
}

function ganttVarsText(bs) {
  return bs
    .map(
      (b) =>
        `${b.variety}${b._real ? "" : ` · ${fHa(b.ha_prod)} ha`}${b.condition ? ` (${b.condition})` : ""}`,
    )
    .join("\n");
}

function ganttModuleRowCtx(u, opts, m) {
  const r0 = u.rs[0];
  const base = u.base,
    dim = u.dim;
  if (base == null && !dim)
    u.rs.forEach((b) =>
      m.sinPoda.push(`${b.company} ${b.module} ${b.variety} ${b.campaign}`),
    );
  const basePos = base != null ? ganttPos(base) : null;
  const ha = u.rs.reduce((a, b) => a + (+b.ha_prod || 0), 0);
  const lbl = `${u.company} · Mód ${u.module} · ${u.campaign}`;
  const mxBase = u.rs.length === 1 ? ganttMatrixTip(r0, base) : "";
  const locked = ganttLockedReason(r0._real, u.hecha, u.multi, base);
  const editable = !!opts.canEdit && !locked && !dim;
  const editTip = ganttEditTip(
    dim,
    locked,
    editable,
    opts.canEdit,
    u.rs.length > 1 ? ` (mueve las ${u.rs.length} variedades)` : "",
  );
  const tramos = ganttBaseView(r0).tramos;
  const sinBarra = !!u.hecha && m.series.some((sr) => sr.id === "__real__"); // la poda ya hecha lleva la poda real, no la barra del presupuesto
  return {
    r0,
    base,
    dim,
    basePos,
    ha,
    lbl,
    mxBase,
    locked,
    editable,
    editTip,
    tramos,
    sinBarra,
  };
}

function ganttModuleBaseItem(u, first, c, m, p0) {
  const segsPpto = ganttBaseSegs(
    c.sinBarra ? [] : c.tramos,
    p0,
    u.campaign,
    c.r0,
    (rot, cuando, parte) =>
      `${c.lbl}\n${ganttVarsText(u.rs)}\n${rot}: ${cuando}${parte}${c.mxBase}${c.editTip}`,
  );
  // Con «Poda real» encendida, un bloque ya podado dibuja SU poda real en su propia fila (azul): antes quedaba vacío cuando la real coincidía con el presupuesto (la barra amarilla ya no se dibuja y la fila «↳» solo salía si diferían).
  const segs = c.sinBarra
    ? ganttRealSegs(
        u.rs,
        `${c.lbl}
${ganttVarsText(u.rs)}`,
        p0,
        c.base,
        c.editTip,
      )
    : segsPpto;
  return {
    kind: "base",
    first,
    company: u.company,
    module: u.module,
    variety: uniq(u.rs.map((b) => b.variety))
      .sort(ganttNat)
      .join(", "),
    campaign: u.campaign,
    condition: "—",
    ha: fHa(c.ha),
    color: c.dim
      ? GANTT_DIM
      : c.r0._real || c.sinBarra
        ? GANTT_REAL_COLOR
        : m.color[u.campaign],
    dim: c.dim,
    realBar: c.sinBarra,
    col: segs.length ? segs[0].col : null,
    segs,
    tip: segs.length ? segs[0].tip : `${c.lbl}${c.editTip}`,
    key: u.k,
    r: c.r0,
    rs: u.rs,
    baseWeek: c.base,
    locked: c.locked,
    editable: c.editable,
  };
}

// Las semanas (o rangos) a las que un escenario lleva los bloques de una fila: { tgt, end, bs } por cada una, en orden, y las semanas donde solo toca kg/planta.
function ganttModuleScenGroups(sr, u) {
  const byTgt = new Map(); // «semana|última» -> { tgt, end, bs }: una fila por semana (o rango) distinta
  const soloKg = new Set(); // semanas destino cuyos bloques el escenario toca solo en kg/planta (sin cambiar su poda)
  u.rs.forEach((b) => {
    const sw = ganttScenWeek(sr, b, u.base, !u.hecha);
    if (!sw) return;
    if (!sw.own && sr.overrides && sr.overrides[rowKey(b)]) soloKg.add(sw.tgt);
    const kk = `${sw.tgt}|${sw.end ?? ""}`;
    if (!byTgt.has(kk)) byTgt.set(kk, { tgt: sw.tgt, end: sw.end, bs: [] });
    byTgt.get(kk).bs.push(b);
  });
  return {
    groups: [...byTgt.values()].sort(
      (a, b) => a.tgt - b.tgt || (a.end ?? 0) - (b.end ?? 0),
    ),
    soloKg,
  };
}

// Una fila «↳» por escenario y por semana distinta a la que ese escenario lleva bloques de esta fila
function ganttModuleScenItems(u, c, m, p0) {
  m.series.forEach((sr) => {
    if (c.dim || (sr.id === "__real__" && c.sinBarra)) return; // la poda real ya es la barra de la propia fila
    const { groups, soloKg } = ganttModuleScenGroups(sr, u);
    groups.forEach(({ tgt, end, bs }) => {
      if (tgt !== c.base) m.movedBy[sr.id]++;
      const { shift, head } = ganttScenHead(sr, tgt, end, c.basePos, p0);
      const isCur = sr.id === "__current__";
      m.items.push({
        ...head,
        tip: `${c.lbl}\n${ganttVarsText(bs)}\n${ganttScenLabel(sr)}: poda ${ganttCuando(u.campaign, tgt, end, sr.years && sr.years[rowKey(bs[0])], sr.yearsEnd && sr.yearsEnd[rowKey(bs[0])])}${soloKg.has(tgt) ? " · algunos bloques solo ajustan kg/planta, sin cambiar su poda" : ""}\n${ganttBaseWeekLine(c.base, shift)}${bs.length === 1 ? ganttMatrixTip(bs[0], tgt, c.base) : ""}${ganttScenTip(isCur, c.editable)}`,
        key: u.k,
        r: bs[0],
        rs: bs,
        baseWeek: c.base,
        sid: sr.id,
        week: tgt,
        editable: c.editable && isCur,
      });
    });
  });
}

// Meses agrupados del eje: [{ name, from, to }] con índices dentro de posList.
function ganttMonthGroups(posList) {
  const monthOf = (pos) => months[normalizeWeek(ganttWeekAt(pos)) - 1];
  const out = [];
  for (let i = 0; i < posList.length;) {
    const m = monthOf(posList[i]);
    let j = i;
    while (j < posList.length && monthOf(posList[j]) === m) j++;
    out.push({ name: m, from: i, to: j - 1 });
    i = j;
  }
  return out;
}

// CALENDARIO DE PODA (bajo el Gantt editable de Escenarios): ha podadas por semana
// Una tabla por campaña con las MISMAS semanas del Gantt: fila del presupuesto y una por cada escenario que mueva podas (ha o % de la campaña), más el avance programado hasta hoy. Se actualiza solo al mover una poda. Reglas (las mismas del calendario
// de la pantalla «Gantt de Poda»): un escenario mueve el bloque COMPLETO a la semana elegida; una poda de varias semanas reparte sus ha
// parejo entre esas semanas (el Excel no dice cuánto se poda cada semana).

// Ha podadas por posición del eje (0-51) con los ajustes `overrides` (null = presupuesto): { ha[], items[], total }.
function ganttWeeklyHa(rsC, overrides) {
  const ha = Array(52).fill(0);
  const items = Array.from({ length: 52 }, () => []);
  rsC.forEach((r) => {
    const tgt = overrides ? ganttTarget(r, overrides) : null;
    const end = tgt != null ? ganttTargetEnd(r, overrides) : null;
    const moved = tgt != null && (tgt !== ganttBase(r) || end != null);
    const parts = moved
      ? [{ from: tgt, to: end ?? tgt, ha: +r.ha_prod || 0 }]
      : ganttParts(r);
    parts.forEach((p) => {
      const p0 = ganttPos(p.from),
        p1 = Math.max(p0, ganttPos(p.to));
      if (p0 == null || p1 == null) return;
      const n = p1 - p0 + 1;
      for (let pos = p0; pos <= p1; pos++) {
        ha[pos] += p.ha / n;
        items[pos].push({ r, ha: p.ha / n });
      }
    });
  });
  return { ha, items, total: ha.reduce((a, b) => a + b, 0) };
}

// Año y semana ISO de una fecha (para saber qué semanas de poda ya pasaron).
function ganttIsoNow(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + 3);
  const jan4 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return {
    year: t.getUTCFullYear(),
    week:
      1 +
      Math.round(
        ((t - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7,
      ),
  };
}

function ganttCalCellTip(items) {
  if (!items.length) return "";
  const nat = (a, b) =>
    String(a ?? "").localeCompare(String(b ?? ""), "es", { numeric: true });
  const list = items
    .slice()
    .sort(
      (a, b) => nat(a.r.module, b.r.module) || nat(a.r.variety, b.r.variety),
    );
  const lines = list
    .slice(0, 12)
    .map((i) => `Mód ${i.r.module} · ${i.r.variety} · ${fHa(i.ha)} ha`);
  if (list.length > 12) lines.push(`… y ${list.length - 12} más`);
  return lines.join("\n");
}

// Qué muestra la tabla: ha podadas (por defecto) o % de la campaña (en números enteros). Se recuerda mientras se está en la pantalla.
const GANTT_CAL_METRICS = { ha: "ha podadas" };

// Datos del calendario por campaña (los comparten la tabla de pantalla y la exportación a Excel): el presupuesto, los escenarios que cambian podas de esa campaña,
// el escenario principal (el actual, o el primero) y las ha programadas hasta hoy.
function ganttCalendarData(rs, model) {
  const pl = model.posList;
  const iso = ganttIsoNow();
  const todayKey = iso.year * 100 + iso.week;
  const data = [];
  model.camps.forEach((camp) => {
    const rsC = rs.filter((r) => r.campaign === camp);
    const base = ganttWeeklyHa(rsC, ganttBaseOv());
    if (!(base.total > 0)) return;
    const scs = model.series
      .map((sr) => ({ sr, w: ganttWeeklyHa(rsC, sr.overrides) }))
      .filter((x) => x.w.ha.some((v, i) => Math.abs(v - base.ha[i]) >= 0.05));
    const main = scs.find((x) => x.sr.id === "__current__") || scs[0] || null;
    const mw = main ? main.w : base;
    let hoy = 0;
    pl.forEach((p) => {
      const w = ganttWeekAt(p);
      if (ganttYear(camp, w) * 100 + w <= todayKey) hoy += mw.ha[p];
    });
    data.push({ camp, color: model.color[camp], base, scs, main, mw, hoy });
  });
  return { data, iso };
}

// UNA sola tabla para todas las campañas a la vista (mismas semanas del Gantt): por campaña, la fila del presupuesto, una fila por cada escenario
// que mueva podas de esa campaña y, en «ha», su diferencia; abajo, el total de las campañas y un solo resumen del avance programado hasta hoy.
function ganttCalendarHtml(rs, model) {
  const pl = model.posList;
  const groups = ganttMonthGroups(pl);
  const iso = ganttIsoNow();
  const metric = GANTT_CAL_METRICS[GANTT_EDIT_UI.calMetric]
    ? GANTT_EDIT_UI.calMetric
    : "ha";
  const sel = GANTT_EDIT_UI.sel ? ganttEditSelectedItem() : null;
  const selPos = new Set();
  if (sel) {
    [
      sel.baseWeek,
      ...sel.rs.map((b) => ganttTarget(b, state.overrides)),
    ].forEach((w) => {
      const p = w == null ? null : ganttPos(w);
      if (p != null) selPos.add(p);
    });
  }
  const wkPos = GANTT_EDIT_UI.weekPos;
  const sc = (p) =>
    (selPos.has(p) ? "g-sel" : "") + (p === wkPos ? " g-wk" : "");
  const pct0 = (a, t) => (t > 0 ? Math.round((100 * a) / t) : 0);
  const head =
    `<thead><tr><th class="lbl" rowspan="2">Semana</th>${groups.map((m) => `<th colspan="${m.to - m.from + 1}" class="mo">${escapeHtml(m.name)}</th>`).join("")}<th rowspan="2" class="tot">Total</th></tr>` +
    `<tr>${pl.map((p) => `<th class="wk ${sc(p)}" data-pos="${p}" title="Clic para resaltar esta semana">S${ganttWeekAt(p)}</th>`).join("")}</tr></thead>`;

  const { data } = ganttCalendarData(rs, model);
  if (!data.length) return "";

  // Valor de una celda según lo que se quiere ver
  const vals = (w) =>
    metric === "ha"
      ? pl.map((p) => w.ha[p])
      : pl.map((p) => (w.total > 0 ? (100 * w.ha[p]) / w.total : 0));
  const fmtV = (v) => (v >= 0.05 ? String(Math.max(1, Math.round(v))) : ""); // enteros en ambas vistas (ha y %); el detalle con decimales está en el cuadro de desglose
  const fmtTot = (v) => String(Math.round(v));
  const all = data.flatMap((d) => [d.base, ...d.scs.map((x) => x.w)]);
  const mx = Math.max(0.01, ...all.flatMap((w) => vals(w)));
  const dot = (c) => `<span class="g-swatch" style="background:${c}"></span>`;
  const calRows = []; // filas dibujadas, para el desglose por módulo al hacer clic en una celda (data-crow)
  const cellRow = (w, label, col, camp, cls = "") => {
    const v = vals(w);
    const ri = calRows.push({ w, label, col, camp }) - 1;
    const tds = pl
      .map((p, k) => {
        const tip = metric === "ha" ? ganttCalCellTip(w.items[p]) : "";
        const bg =
          v[k] > 0.04
            ? ` style="background:${hexToRgba(col, 0.12 + (0.5 * v[k]) / mx)}"`
            : "";
        return `<td data-pos="${p}" data-crow="${ri}" class="${sc(p)}${w.ha[p] >= 0.05 ? " g-hasdet" : ""}"${bg}${tip ? ` title="${escapeHtml(tip)}"` : ""}>${fmtV(v[k])}</td>`;
      })
      .join("");
    const tot = metric === "ha" ? fmtTot(w.total) : "100";
    return `<tr class="${cls}"><th class="lbl">${dot(col)}${label}</th>${tds}<td class="tot g-hasdet" data-crow="${ri}" title="Clic: desglose por módulo de toda la campaña">${tot}</td></tr>`;
  };

  const body = [];
  data.forEach((d) => {
    body.push(
      cellRow(
        d.base,
        `${escapeHtml(d.camp)} · ${ganttBaseOv() ? "Presupuesto: " + escapeHtml(baseScenario().name) : "Presupuesto"}`,
        ganttBaseColor(),
        d.camp,
      ),
    );
    d.scs.forEach(({ sr, w }) =>
      body.push(
        cellRow(
          w,
          `${escapeHtml(d.camp)} · ${escapeHtml(sr.name)}`,
          sr.color,
          d.camp,
        ),
      ),
    );
  });
  GANTT_EDIT_UI.calRows = calRows;
  // Total de las campañas (solo en «ha» y con más de una): lo que cae en la misma semana en todas, con el escenario actual si lo hay
  if (metric === "ha" && data.length > 1) {
    const tot = pl.map((p) => data.reduce((a, d) => a + d.mw.ha[p], 0));
    const mxT = Math.max(0.01, ...tot);
    body.push(
      `<tr class="sum"><th class="lbl">Total de las ${data.length} campañas</th>${pl.map((p, k) => `<td data-pos="${p}" class="${sc(p)}"${tot[k] >= 0.05 ? ` style="background:${hexToRgba("#17332b", 0.08 + (0.3 * tot[k]) / mxT)}"` : ""}>${tot[k] >= 0.05 ? fHa(tot[k]) : ""}</td>`).join("")}<td class="tot">${fHa(data.reduce((a, d) => a + d.mw.total, 0))}</td></tr>`,
    );
  }

  // Un solo resumen del avance programado hasta hoy (lo planeado en la programación, no el avance real de campo)
  const sumRow = (name, color, total, hoy) =>
    `<tr><th>${color ? dot(color) : ""}${name}</th><td>${fHa(total)}</td><td>${fHa(hoy)}</td><td class="bar"><span class="gpc-prog"><span style="width:${Math.min(100, total > 0 ? (100 * hoy) / total : 0).toFixed(1)}%"></span></span><b>${pct0(hoy, total)}%</b></td></tr>`;
  const tTotal = data.reduce((a, d) => a + d.mw.total, 0),
    tHoy = data.reduce((a, d) => a + d.hoy, 0);
  const summary =
    `<div class="gpc-sumwrap"><table class="gpc-summary"><thead><tr><th>Avance programado</th><th>ha total</th><th>ha hasta hoy</th><th>% avance</th></tr></thead><tbody>` +
    data
      .map((d) =>
        sumRow(
          `${escapeHtml(d.camp)}${d.main ? ` · ${escapeHtml(d.main.sr.name)}` : ""}`,
          d.color,
          d.mw.total,
          d.hoy,
        ),
      )
      .join("") +
    (data.length > 1 ? sumRow("Todas las campañas", null, tTotal, tHoy) : "") +
    "</tbody></table></div>";

  return (
    `<div class="gpc-title"><span>Calendario de poda</span>` +
    `<small>pasa el ratón por una celda para ver qué bloques son · clic en una celda: desglose por módulo · clic en el número de una semana la resalta · «hasta hoy» es lo planeado en la programación (semana ${iso.week}), no el avance real de campo · las podas de varias semanas reparten sus ha parejo</small></div>` +
    `<div class="gpc-scroll"><table class="gpc-table">${head}<tbody>${body.join("")}</tbody></table></div>${summary}`
  );
}

// Desglose por módulo de una celda del calendario: los bloques de esa campaña que se podan esa semana (sin semana: toda la campaña), con el
// escenario de esa fila. Sale como un cuadro pequeño pegado a la celda; se cierra con ×, Esc o un clic fuera.
function ganttCalClosePop() {
  document.getElementById("gCalPop")?.remove();
}
function ganttCalOpenPop(td) {
  ganttCalClosePop();
  const row = (GANTT_EDIT_UI.calRows || [])[+td.dataset.crow];
  const host = $("gEditCal");
  if (!row || !host) return;
  const pos = td.dataset.pos != null ? +td.dataset.pos : null;
  const blocks = new Map(); // bloque -> { r, ha }
  (pos == null ? row.w.items : [row.w.items[pos]]).forEach((list) =>
    list.forEach((i) => {
      const k = rowKey(i.r),
        b = blocks.get(k) || { r: i.r, ha: 0 };
      b.ha += i.ha;
      blocks.set(k, b);
    }),
  );
  if (!blocks.size) return;
  const nat = (a, b) =>
    String(a ?? "").localeCompare(String(b ?? ""), "es", { numeric: true });
  const mods = new Map();
  [...blocks.values()].forEach((b) => {
    const k = `${b.r.company}|${b.r.module}`;
    if (!mods.has(k))
      mods.set(k, {
        company: b.r.company,
        module: b.r.module,
        ha: 0,
        list: [],
      });
    const m = mods.get(k);
    m.ha += b.ha;
    m.list.push(b);
  });
  const ml = [...mods.values()].sort(
    (a, b) => nat(a.company, b.company) || nat(a.module, b.module),
  );
  const total = ml.reduce((a, m) => a + m.ha, 0);
  const when =
    pos == null
      ? "toda la campaña"
      : `S${ganttWeekAt(pos)} · ${months[normalizeWeek(ganttWeekAt(pos)) - 1]}`;
  const lines = ml
    .map(
      (m) =>
        `<tr class="m"><th>${escapeHtml(m.company)} · Mód ${escapeHtml(String(m.module))}</th><td>${fHa(m.ha)}</td></tr>` +
        m.list
          .sort((a, b) => nat(a.r.variety, b.r.variety))
          .map(
            (b) =>
              `<tr class="v"><th>${escapeHtml(b.r.variety)}</th><td>${fHa(b.ha)}</td></tr>`,
          )
          .join(""),
    )
    .join("");
  const pop = document.createElement("div");
  pop.id = "gCalPop";
  pop.className = "gcal-pop";
  pop.innerHTML =
    `<div class="gcal-pop-h"><span class="g-swatch" style="background:${row.col}"></span><b>${escapeHtml(row.label)}</b><button type="button" class="gcal-pop-x" aria-label="Cerrar">×</button></div>` +
    `<div class="gcal-pop-s">${escapeHtml(when)} · ${fHa(total)} ha · ${ml.length} módulo${ml.length === 1 ? "" : "s"}</div><div class="gcal-pop-b"><table>${lines}</table></div>`;
  host.appendChild(pop);
  // Posición: bajo la celda, sin salirse del calendario por la derecha
  const hr = host.getBoundingClientRect(),
    tr = td.getBoundingClientRect();
  const w = pop.offsetWidth;
  pop.style.left = `${Math.max(4, Math.min(tr.left - hr.left, hr.width - w - 4))}px`;
  pop.style.top = `${tr.bottom - hr.top + 4}px`;
}

function ganttEditRenderCalendar(model) {
  const el = $("gEditCal");
  if (!el) return;
  el.innerHTML = ganttCalendarHtml(
    GANTT_EDIT_UI.rowsView || filteredRows(),
    model,
  );
}

// VISTA DE GRÁFICO (ECharts, series "custom")
// Tres series custom: el encabezado (meses, semanas y títulos de columna, sin sistema de
// coordenadas para que no desaparezca al desplazar las filas), las columnas de texto de cada fila
// y las celdas de color (con tooltip). Las filas son el eje Y (categoría) con dataZoom: se ven ~25
// a la vez y se desplazan con la rueda o con la barra de la derecha.
function ganttVisibleRows(n, edit) {
  if (ganttCompact(edit)) return n;
  const rowH = GANTT_ROW_H * fontScale();
  // Ventana grande «fluida» (la cabecera sube al bajar): el gráfico usa el alto de toda la ventana, no «alto de la pantalla − 380» como en la página.
  const box = edit
    ? document
        .getElementById(GANTT_CTX_EDIT.id)
        ?.closest(".zoom-modal.zoom-fluido")
    : null;
  if (box)
    return Math.min(
      n,
      Math.max(
        8,
        Math.min(
          Math.floor(
            (box.clientHeight - (GANTT_HEADER_H * fontScale() + 40)) / rowH,
          ),
          60,
        ),
      ),
    );
  if (edit) {
    // la pestaña de Escenarios tiene más cosas arriba (franja, mini-curva): menos filas a la vez
    const fitE = Math.floor((window.innerHeight - 380) / rowH);
    return Math.min(n, Math.max(8, Math.min(fitE, 24)));
  }
  const fit = Math.floor((window.innerHeight - 340) / rowH);
  return Math.min(n, Math.max(14, Math.min(fit, 40)));
}

// Medidas y datos que comparten los dibujantes del gráfico (se fijan una vez por opción).
function ganttDrawCtx(model, ctx) {
  const { posList, items } = model;
  const edit = ctx.edit;
  const lay = ganttLayout(edit, items.length);
  const z = lay.z;
  return {
    posList,
    items,
    edit,
    lay,
    z,
    font: (weight, size) =>
      `${weight} ${Math.round(size * z * lay.fz)}px Inter, Segoe UI, sans-serif`,
    n: posList.length,
    monthGroups: ganttMonthGroups(posList),
    sel: edit ? ctx.ui.sel : null,
    mh: 24 * z, // alto de la fila de meses del encabezado
    wkCol: ctx.ui.weekPos != null ? posList.indexOf(ctx.ui.weekPos) : -1, // semana resaltada (clic en su encabezado), -1 = ninguna
  };
}

// [fila, columna, color, texto, tooltip, columna final, ¿se puede mover?]
function ganttCellData(items, edit) {
  const cellData = [];
  const sinPpto = WISH_UI.cmpHide.has("base"); // casilla «Presupuesto» de «Comparar» sin marcar: no se dibuja la poda del presupuesto (la poda real sí)
  items.forEach((it, i) => {
    const ed = edit && it.editable ? 1 : 0;
    if (it.kind === "base") {
      if (sinPpto && !it.realBar && !(it.rs && it.rs[0] && it.rs[0]._real))
        return;
      (it.segs || []).forEach((s) =>
        cellData.push([i, s.col, it.color, "", s.tip, s.colEnd, ed]),
      );
    } else if (it.col != null) {
      cellData.push([
        i,
        it.col,
        it.color,
        it.text,
        it.tip,
        it.colEnd ?? it.col,
        ed,
      ]);
    }
  });
  return cellData;
}

// Encabezado: se dibuja con medidas fijas (sin eje) para que quede fijo al desplazar filas.
function ganttRenderHeader(c) {
  const { lay, font, n, posList, monthGroups, mh, wkCol } = c;
  return (params, api) => {
    const W = api.getWidth();
    const cw = (W - lay.left - lay.right) / n;
    const hy = api.value(1) || 0; // cuánto ha bajado el encabezado para quedar a la vista al desplazar la página (ganttStickHeader)
    const ch = [
      {
        type: "rect",
        shape: { x: 0, y: 0, width: W, height: lay.headerH },
        style: { fill: "#0b5a4b" },
      },
    ];
    const t = (text, x, y, opt = {}) => ({
      type: "text",
      style: {
        text,
        x,
        y,
        fill: "#fff",
        font: font(opt.weight || 700, opt.size || 11),
        textAlign: opt.align || "left",
        textVerticalAlign: "middle",
      },
    });
    lay.head.forEach(([s, x]) => ch.push(t(s, x, lay.headerH / 2)));
    monthGroups.forEach((g) => {
      const x = lay.left + g.from * cw,
        w = (g.to - g.from + 1) * cw;
      ch.push({
        type: "rect",
        shape: { x, y: 0, width: w, height: mh },
        style: {
          fill: "#0b5a4b",
          stroke: "rgba(255,255,255,.35)",
          lineWidth: 1,
        },
      });
      ch.push(t(g.name, x + w / 2, mh / 2, { align: "center" }));
    });
    posList.forEach((p, i) => {
      const x = lay.left + i * cw;
      const on = i === wkCol;
      ch.push({
        type: "rect",
        shape: { x, y: mh, width: cw, height: lay.headerH - mh },
        style: {
          fill: on ? "#e8832f" : "#0f6a57",
          stroke: "rgba(255,255,255,.2)",
          lineWidth: 1,
        },
        cursor: "pointer",
      });
      ch.push(
        t(String(ganttWeekAt(p)), x + cw / 2, mh + (lay.headerH - mh) / 2, {
          align: "center",
          size: on ? 11 : 10,
          weight: on ? 800 : 600,
        }),
      );
    });
    const out = [{ type: "group", y: hy, children: ch }];
    // Semana resaltada: una franja de arriba a abajo (translúcida, con borde) para seguir con la vista todo lo que cae en esa semana.
    if (wkCol >= 0) {
      const x = lay.left + wkCol * cw;
      out.push({
        type: "rect",
        shape: {
          x,
          y: lay.headerH,
          width: cw,
          height: Math.max(0, api.getHeight() - lay.headerH - 8),
        },
        style: {
          fill: "rgba(232,131,47,.16)",
          stroke: "#e8832f",
          lineWidth: 2,
        },
        silent: true,
      });
    }
    return { type: "group", children: out };
  };
}

// Un módulo (con varias campañas: la fila de cada campaña y las de escenario de cada una) lleva UN solo rótulo de empresa y módulo, el de su primera fila (`first`).
// ownerOf/ownerIdx: la primera fila del módulo a la que pertenece cada fila; endOf: la última fila de ese módulo.
function ganttGroupOwners(items) {
  const ownerOf = [],
    ownerIdx = [];
  let lastBase = null,
    lastBaseIdx = -1;
  items.forEach((it, i) => {
    if (it.kind === "base" && it.first) {
      lastBase = it;
      lastBaseIdx = i;
    }
    ownerOf[i] = lastBase;
    ownerIdx[i] = lastBaseIdx;
  });
  const endOf = [];
  for (let i = items.length - 1; i >= 0; i--)
    endOf[i] =
      i + 1 < items.length &&
      !(items[i + 1].kind === "base" && items[i + 1].first)
        ? endOf[i + 1]
        : i;
  return { ownerOf, ownerIdx, endOf };
}

// Columnas de texto de cada fila (Empresa, Módulo, Variedad, Campaña, y en la pantalla de solo lectura Condición y ha).
function ganttRenderLabels(c) {
  const { items, edit, sel, lay, z, font } = c;
  return (params, api) => {
    const i = api.value(0);
    const it = items[i];
    const W = api.getWidth();
    const yc = api.coord([0, i])[1];
    const h = api.size([1, 1])[1];
    const top = yc - h / 2;
    const ch = [];
    const txt = (text, x, opt = {}) => ({
      type: "text",
      style: {
        text,
        x,
        y: yc,
        fill: opt.fill || "#17332b",
        font: font(opt.weight || 400, 11),
        textAlign: opt.align || "left",
        textVerticalAlign: "middle",
        width: opt.width,
        overflow: opt.width ? "truncate" : undefined,
        ellipsis: "…",
      },
    });
    // Poda elegida en la pestaña de Escenarios: la fila (y su "↳") se tiñe de amarillo claro.
    if (sel && it.key === sel)
      ch.push({
        type: "rect",
        shape: { x: 0, y: top, width: W - lay.right, height: h },
        style: { fill: "#fff1bf" },
        silent: true,
      });
    if (it.kind === "base") {
      if (it.first)
        ch.push({
          type: "line",
          shape: { x1: 0, y1: top, x2: W - lay.right, y2: top },
          style: { stroke: "#c9d8d1", lineWidth: 1.5 },
        });
      const dim = it.dim ? "#8b96a1" : it.first ? undefined : "#b4c0ba";
      if (!edit || GANTT_EDIT_UI.showVariety)
        ch.push(
          txt(it.variety, lay.x.variety, { width: lay.w.variety, fill: dim }),
        );
      ch.push({
        type: "circle",
        shape: { cx: lay.x.dot, cy: yc, r: 4.5 * z },
        style: { fill: it.color },
      });
      ch.push(
        txt(it.campaign, lay.x.camp, { fill: it.dim ? "#8b96a1" : undefined }),
      );
      if (!edit) {
        ch.push(
          txt(it.condition, lay.x.cond, { fill: "#51645c", width: lay.w.cond }),
        );
        ch.push(txt(it.ha, lay.x.ha, { fill: "#51645c", align: "right" }));
      }
      if (it.locked) ch.push(txt("🔒", lay.left - 24 * z));
    } else {
      ch.push({
        type: "rect",
        shape: { x: 0, y: top, width: W - lay.right, height: h },
        style: { fill: sel && it.key === sel ? "#fff1bf" : "#f3f8f5" },
        silent: true,
      });
      ch.push({
        type: "circle",
        shape: { cx: lay.x.dot, cy: yc, r: 4.5 * z },
        style: { fill: it.color },
      }); // el color del escenario, en la misma columna que el punto amarillo
    }
    return { type: "group", children: ch };
  };
}

// Empresa y módulo de cada grupo (la fila de módulo y sus filas de escenario), centrados a lo alto del grupo y más grandes cuanto más alto es: el módulo (lo que identifica la fila) en
// grande y en negrita, la empresa como apoyo, más chica y más tenue. Los lleva la fila de módulo y, si esa ya salió de la vista al desplazar, la primera fila visible: así ninguna fila
// se queda sin saber de qué módulo es. Va en su propia capa, por encima de los fondos de las filas de escenario (si no, esos fondos tapan el texto). Cada fila devuelve SIEMPRE los
// mismos dos textos (vacíos si no le toca rotular): si el número de elementos cambia, ECharts deja pegados los textos de la pasada anterior y se ven rótulos duplicados.
function ganttRenderGroupLabels(c) {
  const { items, lay, z } = c;
  const { ownerOf, ownerIdx, endOf } = ganttGroupOwners(items);
  return (params, api) => {
    const i = api.value(0);
    const it = items[i],
      owner = ownerOf[i];
    const text = (str, x, px, weight, fill, y) => ({
      type: "text",
      silent: true,
      style: {
        text: str,
        x,
        y,
        fill,
        font: `${weight} ${Math.round(px)}px Inter, Segoe UI, sans-serif`,
        textAlign: "left",
        textVerticalAlign: "middle",
      },
    });
    if (
      !owner ||
      !((it.kind === "base" && it.first) || params.dataIndexInside === 0)
    )
      return {
        type: "group",
        children: [
          text("", 0, 11, 400, "#000", 0),
          text("", 0, 11, 400, "#000", 0),
        ],
      };
    const h = api.size([1, 1])[1];
    const top = api.coord([0, i])[1] - h / 2;
    const visH =
      Math.min(api.coord([0, endOf[i]])[1] + h / 2, api.getHeight() - 8) - top; // lo que se ve del grupo
    const fullH = (endOf[i] - ownerIdx[i] + 1) * h; // el grupo entero: de él sale el tamaño, para que no se encoja al desplazar
    const small = 11 * z * lay.fz;
    const fit = (str, avail) =>
      avail / (Math.max(String(str).length, 2) * 0.78); // tamaño con el que el texto cabe en su columna sin pasar a la de al lado
    const size = (ratio, cap, str, avail) =>
      Math.max(
        small,
        Math.min(fullH * ratio, cap * z, fit(str, avail), visH * 0.85),
      );
    const mod = size(
      0.4,
      28,
      owner.module,
      lay.x.variety - lay.x.module - 6 * z,
    );
    const co = size(
      0.26,
      16,
      owner.company,
      lay.x.module - lay.x.company - 4 * z,
    );
    const grey = owner.dim ? "#8b96a1" : null; // gris solo en las filas de poda real ya hecha
    const y = top + visH / 2;
    return {
      type: "group",
      children: [
        text(
          String(owner.company),
          lay.x.company,
          co,
          co > small * 1.15 ? 600 : 400,
          grey || "#51645c",
          y,
        ),
        text(
          String(owner.module),
          lay.x.module,
          mod,
          mod > small * 1.15 ? 700 : 400,
          grey || "#17332b",
          y,
        ),
      ],
    };
  };
}

// Celda de color de una semana (poda base o de un escenario, con "+3"/"−2" adentro).
function ganttRenderCell(c) {
  const { wkCol, font } = c;
  return (params, api) => {
    const row = api.value(0),
      col = api.value(1),
      colEnd = api.value(5);
    const p = api.coord([col, row]);
    const sz = api.size([1, 1]);
    const w = sz[0],
      h = sz[1];
    // Poda de varias semanas: una sola barra desde la columna de inicio hasta la de fin.
    const span = Math.max(0, (colEnd == null ? col : colEnd) - col) * w;
    const ch = [
      {
        type: "rect",
        shape: {
          x: p[0] - w / 2 + 1,
          y: p[1] - h / 2 + (h < 18 ? 1.5 : 3),
          width: Math.max(2, w - 2 + span),
          height: h - (h < 18 ? 3 : 6),
          r: 3,
        },
        style:
          wkCol >= 0 && col <= wkCol && wkCol <= (colEnd == null ? col : colEnd)
            ? { fill: api.value(2), stroke: "#7a4b00", lineWidth: 2.5 }
            : { fill: api.value(2) },
        cursor: api.value(6) ? "grab" : "default",
      },
    ];
    const label = api.value(3);
    if (label)
      ch.push({
        type: "text",
        style: {
          text: label,
          x: p[0] + span / 2,
          y: p[1],
          fill: "#fff",
          font: font(700, 10),
          textAlign: "center",
          textVerticalAlign: "middle",
        },
        silent: true,
      });
    return { type: "group", children: ch };
  };
}

// Solo en modo edición, mientras se arrastra: columnas donde el Excel SÍ tiene curva (verde claro) y la barra "fantasma".
function ganttRenderZone(params, api) {
  const p = api.coord([api.value(1), api.value(0)]);
  const sz = api.size([1, 1]);
  return {
    type: "rect",
    shape: {
      x: p[0] - sz[0] / 2,
      y: p[1] - sz[1] / 2 + 1,
      width: sz[0],
      height: sz[1] - 2,
    },
    style: { fill: "rgba(47,158,110,.24)" },
    silent: true,
  };
}
function ganttRenderGhost(c) {
  const { font } = c;
  return (params, api) => {
    const p = api.coord([api.value(1), api.value(0)]);
    const sz = api.size([1, 1]);
    const w = sz[0],
      h = sz[1];
    return {
      type: "group",
      silent: true,
      children: [
        {
          type: "rect",
          shape: {
            x: p[0] - w / 2 + 1,
            y: p[1] - h / 2 + 2,
            width: Math.max(2, w - 2),
            height: h - 4,
            r: 3,
          },
          style: {
            fill: api.value(2),
            opacity: 0.9,
            stroke: "#17332b",
            lineWidth: 2,
            lineDash: [3, 2],
          },
        },
        {
          type: "text",
          style: {
            text: api.value(3),
            x: p[0],
            y: p[1],
            fill: "#fff",
            font: font(800, 10),
            textAlign: "center",
            textVerticalAlign: "middle",
          },
        },
      ],
    };
  };
}

function ganttSeriesList(c, ctx) {
  const { items, edit } = c;
  const seriesList = [
    {
      name: "encabezado",
      type: "custom",
      coordinateSystem: "none",
      renderItem: ganttRenderHeader(c),
      data: [[0, ctx.ui.headY || 0]],
      z: 10,
      tooltip: { show: false },
    }, // sin ejes: el 2.º valor son píxeles, no una fila, y el zoom de filas (filterMode 'filter') lo descartaba al pasar de las filas visibles. No es «silent»: al quedar encima de las filas debe recibir sus propios clics
    {
      name: "filas",
      type: "custom",
      renderItem: ganttRenderLabels(c),
      data: items.map((_, i) => [i, 0]),
      encode: { x: 1, y: 0 },
      silent: true,
      z: 1,
      tooltip: { show: false },
    },
    {
      name: "grupos",
      type: "custom",
      renderItem: ganttRenderGroupLabels(c),
      data: items.map((_, i) => [i, 0]),
      encode: { x: 1, y: 0 },
      silent: true,
      z: 2,
      tooltip: { show: false },
    },
    {
      name: "poda",
      type: "custom",
      renderItem: ganttRenderCell(c),
      data: ganttCellData(items, edit),
      encode: { x: 1, y: 0 },
      z: 3,
      clip: true,
    },
  ];
  if (edit) {
    seriesList.push(
      {
        name: "zona",
        type: "custom",
        renderItem: ganttRenderZone,
        data: [],
        encode: { x: 1, y: 0 },
        silent: true,
        z: 2,
        clip: true,
        tooltip: { show: false },
      },
      {
        name: "ghost",
        type: "custom",
        renderItem: ganttRenderGhost(c),
        data: [],
        encode: { x: 1, y: 0 },
        silent: true,
        z: 6,
        clip: true,
        tooltip: { show: false },
      },
    );
  }
  return seriesList;
}

function ganttChartOption(model, zoomRange, ctx = GANTT_CTX_VIEW) {
  const c = ganttDrawCtx(model, ctx);
  const { posList, items, edit, lay } = c;
  const N = items.length;
  const visible = ganttVisibleRows(N, edit);
  return {
    animation: false,
    backgroundColor: "#fff",
    grid: {
      left: lay.left,
      right: lay.right,
      top: lay.headerH,
      bottom: 8,
      containLabel: false,
    },
    xAxis: {
      type: "category",
      data: posList.map((_, i) => i),
      position: "top",
      axisLabel: { show: false },
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { show: true, lineStyle: { color: "#eef2f0" } },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: items.map((_, i) => i),
      axisLabel: { show: false },
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { show: true, lineStyle: { color: "#f0f4f2" } },
    },
    dataZoom:
      N > visible
        ? [
            {
              type: "slider",
              yAxisIndex: 0,
              right: 4,
              top: lay.headerH,
              bottom: 8,
              width: 16,
              start: zoomRange.start,
              end: zoomRange.end,
              showDetail: false,
              brushSelect: false,
              zoomLock: true,
              filterMode: "filter",
            },
          ]
        : [],
    tooltip: {
      trigger: "item",
      confine: true,
      formatter: (p) =>
        p.seriesName === "poda"
          ? String(p.data[4]).split("\n").map(escapeHtml).join("<br>")
          : "",
    },
    series: ganttSeriesList(c, ctx),
  };
}

// Rueda del mouse sobre el gráfico: desplaza ~3 filas por giro. El desplazamiento nativo de ECharts
// (moveOnMouseWheel) mueve apenas ~1 fila por giro con 100+ filas, demasiado lento. Primero se termina el desplazamiento de filas del Gantt: el general (la página o la
// ventana grande) solo se mueve cuando el Gantt ya está en su primera o última fila Y es un giro NUEVO de la rueda (si venía girando, se espera a que pare ~0,35 s: así
// la inercia de un giro largo no se «escapa» a la página justo al llegar al final).
function ganttBindWheel(el, ctx = GANTT_CTX_VIEW) {
  if (el._ganttWheel) return;
  el._ganttWheel = true;
  let ultimo = 0; // última vez que la rueda movió filas o fue tragada en un extremo
  el.addEventListener(
    "wheel",
    (e) => {
      const model = ctx.ui.model;
      const chart = CHART_INSTANCES[ctx.id];
      if (!model || !chart || (!ctx.edit && ganttView() !== "chart")) return;
      const N = model.items.length;
      if (N <= ganttVisibleRows(N, ctx.edit)) return;
      const dz = (chart.getOption().dataZoom || [])[0];
      if (!dz) return;
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      const span = dz.end - dz.start;
      const moved =
        Math.sign(dy) * Math.max(1, Math.round((Math.abs(dy) / 100) * 3));
      const start = Math.min(
        100 - span,
        Math.max(0, dz.start + (moved * 100) / N),
      );
      if (Math.abs(start - dz.start) < 1e-6) {
        // ya está en un extremo: solo pasa al desplazamiento general con un giro nuevo
        if (Date.now() - ultimo < 350) {
          e.preventDefault();
          ultimo = Date.now();
        }
        return;
      }
      ultimo = Date.now();
      e.preventDefault();
      chart.dispatchAction({ type: "dataZoom", start, end: start + span });
    },
    { passive: false },
  );
}

// Clic en el número de una semana del encabezado = resalta (o suelta) esa semana: la columna se tiñe de arriba a abajo, las barras que caen en ella
// se contornean y, en Escenarios, el calendario de abajo y el aviso de la parte superior la marcan también. Esc la suelta.
function ganttToggleWeek(pos, ctx) {
  const ui = ctx.ui;
  ui.weekPos = ui.weekPos === pos ? null : pos;
  if (ctx.edit) renderGanttEdit();
  else if (ui.model) ganttRenderChart(ui.model, ctx);
}

// Encabezado fijo: va dibujado dentro del gráfico, así que al bajar la página se corre (valor 1 de la serie «encabezado») hasta quedar pegado bajo la barra
// superior y la franja de filtros, o bajo el borde del panel con desplazamiento propio (ventana grande). Solo repinta esa serie.
function ganttStickHeader(ctx) {
  const ui = ctx.ui,
    el = $(ctx.id),
    chart = CHART_INSTANCES[ctx.id];
  if (!el || !chart || !ui.model || el.style.display === "none") return;
  let top = 0,
    scroller = null;
  for (
    let p = el.parentElement;
    p && p !== document.body;
    p = p.parentElement
  ) {
    const o = getComputedStyle(p).overflowY;
    if (
      (o === "auto" || o === "scroll") &&
      p.scrollHeight > p.clientHeight + 1
    ) {
      scroller = p;
      break;
    }
  }
  if (scroller) top = scroller.getBoundingClientRect().top;
  else
    document.querySelectorAll(".topbar, .fstrip").forEach((e) => {
      if (e.offsetParent !== null)
        top = Math.max(top, e.getBoundingClientRect().bottom);
    });
  const r = el.getBoundingClientRect();
  const y = Math.round(
    Math.max(
      0,
      Math.min(
        top - r.top,
        r.height - ganttLayout(ctx.edit, ui.model.items.length).headerH - 16,
      ),
    ),
  );
  if (y === (ui.headY || 0)) return;
  ui.headY = y;
  chart.setOption({ series: [{ data: [[0, y]] }] });
}

function ganttBindWeek(chart, ctx) {
  if (chart._gWeekBound) return;
  chart._gWeekBound = true;
  chart.getZr().on("click", (e) => {
    const model = ctx.ui.model;
    if (!model) return;
    const lay = ganttLayout(ctx.edit);
    const mh = 24 * lay.z;
    const y = e.offsetY - (ctx.ui.headY || 0); // el encabezado puede haber bajado con la página
    if (y < mh || y > lay.headerH) return;
    const W = chart.getWidth();
    const cw = (W - lay.left - lay.right) / model.posList.length;
    const col = Math.floor((e.offsetX - lay.left) / cw);
    if (col < 0 || col >= model.posList.length) return;
    ganttToggleWeek(model.posList[col], ctx);
  });
}

function ganttRenderChart(model, ctx = GANTT_CTX_VIEW) {
  const el = $(ctx.id);
  const N = model.items.length;
  if (!el) return;
  const msg = $(ctx.emptyId);
  if (!N) {
    // Sin filas no se dibuja el gráfico (el mensaje va en un div aparte para no tocar el canvas).
    if (CHART_INSTANCES[ctx.id]) CHART_INSTANCES[ctx.id].clear();
    el.style.display = "none";
    if (msg) msg.style.display = "";
    return;
  }
  if (msg) msg.style.display = "none";
  el.style.display = "";
  const lay = ganttLayout(ctx.edit, N);
  const visible = ganttVisibleRows(N, ctx.edit);
  el.style.height = `${lay.headerH + visible * lay.rowH + 16}px`;
  // Con letra grande o pantalla angosta las semanas no caben: el gráfico mantiene un ancho mínimo y se desplaza de lado.
  if (ctx.edit)
    el.style.minWidth = `${Math.round(lay.left + lay.right + model.posList.length * 15 * lay.z)}px`;
  const chart = getChartInstance(ctx.id);
  ganttBindWheel(el, ctx);
  ganttBindWeek(chart, ctx);
  if (!ctx._stickBound) {
    // al desplazar cualquier contenedor (la página o la ventana grande) o cambiar el tamaño, el encabezado se recoloca
    ctx._stickBound = true;
    let raf = 0;
    const go = () => {
      raf = 0;
      ganttStickHeader(ctx);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(go);
    };
    document.addEventListener("scroll", on, { capture: true, passive: true });
    window.addEventListener("resize", on);
  }
  if (ctx.edit) ganttBindEdit(chart, ctx);
  const ui = ctx.ui;
  let zoomRange = { start: 0, end: (visible / N) * 100 };
  try {
    const prev = chart.getOption()?.dataZoom?.[0];
    if (ctx.edit) {
      // Al mover una poda aparece o desaparece una fila "↳": se conserva la primera fila visible (no se vuelve arriba),
      // salvo que cambien las filas del presupuesto que se ven (otro filtro).
      const sig = model.items
        .filter((i) => i.kind === "base")
        .map((i) => i.key)
        .join("|");
      let first =
        ui.sig === sig && prev && ui.lastN
          ? Math.round((prev.start / 100) * ui.lastN)
          : 0;
      first = Math.max(0, Math.min(first, N - visible));
      ui.sig = sig;
      zoomRange = {
        start: (first / N) * 100,
        end: ((first + visible) / N) * 100,
      };
    } else if (prev && ui.lastN === N) {
      // conserva la posición de desplazamiento si el número de filas no cambió
      zoomRange = { start: prev.start, end: prev.end };
    }
  } catch {
    /* primer dibujo */
  }
  ui.lastN = N;
  chart.resize();
  chart.setOption(ganttChartOption(model, zoomRange, ctx), true);
  ganttStickHeader(ctx);
}

// GANTT EDITABLE — pestaña "Gantt de poda" dentro de Escenarios (junto a "Editor de Ajustes")
// Mismo dibujo que la pantalla Gantt, pero aquí se MUEVEN las podas: se arrastra la barra hasta otra semana, o se hace
// clic en ella y se usan los botones − / + (alternativa para quien no pueda arrastrar con precisión, y la única en
// pantallas táctiles). Todo se escribe en el MISMO sitio que el Editor de Ajustes (state.overrides, vía
// setPruneOverride en escenario.js), así que el Editor, la curva, los KPIs, la pantalla Gantt de solo lectura y los
// escenarios guardados se enteran solos. El presupuesto base nunca se mueve: se cambia el "Escenario actual" (o el
// escenario guardado que se esté editando con el botón "Modificar" de su tarjeta).
//
// Filtros: los de arriba de Escenarios (filteredRows). Igual que el Editor, sin filtro todo es de solo lectura.
// Los escenarios guardados que estén marcados para comparar se dibujan en filas "↳" de solo comparación.
const ganttCyc = (w) => ((((w - 1) % 52) + 52) % 52) + 1; // semana 1..52 en círculo (52 + 1 = 1, 1 − 1 = 52)

function ganttEditVisible() {
  const pg = $("page-sim");
  const tab = $("simTabGantt");
  return (
    !!pg &&
    pg.classList.contains("active") &&
    !!tab &&
    tab.classList.contains("active")
  );
}

// En pantallas táctiles o angostas no se arrastra (chocaría con el desplazamiento de la página): solo botones − / +.
function ganttEditIsCoarse() {
  return (
    window.innerWidth < 900 ||
    (window.matchMedia && window.matchMedia("(pointer: coarse)").matches)
  );
}

const ganttEditLabel = (r) =>
  `${r.company} · Mód ${r.module} · ${r.variety} · ${r.campaign}`;
// Nombre de una fila del Gantt editable: un bloque (con variedad) o, por módulo, el módulo con sus variedades.
const ganttItemLabel = (it) =>
  it.rs.length > 1
    ? `${it.r.company} · Mód ${it.r.module} · ${it.r.campaign} (${it.rs.length} variedades)`
    : ganttEditLabel(it.r);
// Semana de poda que llevan ahora los bloques de la fila (null si no todos la misma, p. ej. ajustes hechos por variedad en el Editor).
function ganttItemCur(it) {
  const ws = it.rs.map((b) => {
    const t = ganttTarget(b, state.overrides);
    return t != null ? t : it.baseWeek;
  });
  return ws.every((w) => w === ws[0]) ? ws[0] : null;
}
const ganttEditMes = (r, w) => `${months[w - 1]} ${ganttYear(r.campaign, w)}`;

// Aviso si la semana elegida no tiene curva propia en el Excel (misma regla de sustitución de curvaReal): nunca se
// deja que parezca que el cambio funcionó cuando no movió nada.
function ganttEditStatus(r, week) {
  const st = pruneWeekStatus(r, week);
  if (st.kind === "cercana")
    return `La semana ${week} no tiene curva registrada para ${r.variety}: se usa la de la semana ${st.used} (la más cercana).`;
  if (st.kind === "lejana")
    return `La semana ${week} no tiene curva registrada para ${r.variety}: se usa la de la semana ${st.used}, que queda lejos. Revisa el resultado.`;
  if (st.kind === "sin")
    return "Para este bloque no hay curva registrada en esa semana: se mantiene su curva original (el cambio de poda no mueve la cosecha).";
  return null;
}

const ganttYaPodado = (h) =>
  `Ya podado según el histórico de podas (${PodasReal.texto(h)}): no se puede mover.`;

function ganttEditWhyNot(it) {
  if (it.dim)
    return "Esta poda está fuera del filtro actual (se ve en gris solo para comparar). Cambia el filtro de arriba para poder moverla.";
  if (it.locked) return it.locked;
  if (it.sid && it.sid !== "__current__")
    return 'Este escenario guardado es solo para comparar. Para cambiarlo, pulsa "Modificar" en su tarjeta de arriba.';
  return "Solo lectura: elige un filtro arriba (por ejemplo la Campaña) para poder mover podas.";
}

function ganttEditSelectedItem() {
  const ui = GANTT_EDIT_UI;
  return ui.model && ui.sel
    ? ui.model.items.find((i) => i.kind === "base" && i.key === ui.sel) || null
    : null;
}

function ganttEditResetUndo() {
  GANTT_EDIT_UI.sel = null; // la pila de deshacer es única y vive en escenario.js (undoReset)
}

// El Gantt editable tal como se ve en pantalla: { model, rowsView, canEdit }. Lo usan la pantalla (renderGanttEdit) y la exportación a Excel (exportaciones.js).
function ganttEditModel() {
  const ui = GANTT_EDIT_UI;
  const vc = ganttCorteCtx();
  const srcRows = vc ? vc.ref.rows : rows;
  const canEdit = vc ? false : editGridIsFilterActive();
  const fr = vc ? filterRows(srcRows, ESCENARIO_FILTER_FIELDS) : filteredRows();
  // «Ver todo»: se dibujan todos los bloques de la(s) campaña(s) y empresa(s) seleccionadas (no las demás), en el mismo orden; los que no
  // cumplen el resto de filtros van en gris oscuro y los filtrados siguen en color. Sin campaña elegida, las de los bloques filtrados.
  let allRows = srcRows;
  if (ui.showAll) {
    const sel = getFilterValue("campaign");
    const camps = sel.size ? sel : new Set(fr.map((r) => r.campaign));
    const cos = getFilterValue("company"); // la empresa elegida (ACP, Qali) también se respeta; sin empresa elegida, todas
    allRows = srcRows.filter(
      (r) => camps.has(r.campaign) && (!cos.size || cos.has(r.company)),
    );
  }
  // Poda real: los bloques del histórico que el presupuesto no tiene en esa campaña; con «Ver todo», los de las mismas campañas y empresa (los que no cumplen el filtro, en gris).
  const real = !vc && ganttRealOn() ? PodasReal.filas() : [];
  const realFiltradas = filterRows(real, ESCENARIO_FILTER_FIELDS);
  const campsVistas = new Set(allRows.map((r) => r.campaign));
  const realVistas = ui.showAll
    ? real.filter(
        (r) =>
          campsVistas.has(r.campaign) &&
          (!getFilterValue("company").size ||
            getFilterValue("company").has(r.company)),
      )
    : realFiltradas;
  const rowsView = [...(ui.showAll ? allRows : fr), ...realVistas]; // los bloques que se ven (con «Ver todo», todos los de la campaña): el calendario usa los mismos
  const model = ganttBuildModel(rowsView, {
    edit: true,
    canEdit,
    pad: 4,
    hi: ui.showAll ? new Set([...fr, ...realFiltradas].map(rowKey)) : null,
  });
  return { model, rowsView, canEdit };
}

function renderGanttEdit() {
  if (!ganttEditVisible()) return;
  const ui = GANTT_EDIT_UI;
  if (ui.drag && ui.drag.started) return; // no se repinta a mitad de un arrastre
  const { model, rowsView, canEdit } = ganttEditModel();
  ui.rowsView = rowsView;
  ui.model = model;
  if (ui.sel && !model.items.some((i) => i.key === ui.sel)) ui.sel = null;
  ganttEditRenderPanels(model, canEdit); // antes que el gráfico: con «Comprimir» su alto depende de lo que ocupen la leyenda y el selector de arriba
  ganttRenderChart(model, GANTT_CTX_EDIT);
}

// Selector «Escenarios en el Gantt»: qué escenarios guardados se dibujan en el Gantt (y en su calendario, también en la ventana grande). Es propio del Gantt: no
// cambia lo que se compara en los gráficos. Sin tocarlo, el Gantt muestra los mismos que marca el gráfico; al elegir aquí se separa de ellos («↺ Igual que el
// gráfico» lo vuelve a juntar). El escenario que se está modificando no sale: es la fila «Escenario actual» que se mueve.
function ganttEditRenderScenPick(model) {
  const box = $("gEditScenPick");
  if (!box) return;
  const vc = ganttCorteCtx();
  const real = $("gEditShowReal");
  if (real && real.closest("label"))
    real.closest("label").style.display =
      !vc && typeof PodasReal !== "undefined" && PodasReal.S.filas.length
        ? ""
        : "none"; // sin histórico de podas o en modo solo cortes no se muestra
  if (vc) {
    const key = (color, text) =>
      `<span class="g-key"><span class="g-swatch" style="background:${color}"></span>${escapeHtml(text)}</span>`;
    const refKey = key(vc.ref.color, `${vc.ref.nombre} (poda ref.)`);
    const cmpKeys = vc.comparados
      .map((ct) => {
        const n = model && model.movedBy ? model.movedBy[`__corte__:${ct.id}`] : null;
        return `<span class="g-key"><span class="g-swatch" style="background:${ct.color}"></span>${escapeHtml(ct.nombre)}${n != null ? `<span class="gscen-n" title="Filas con cambio de semana de poda">${n}</span>` : ""}</span>`;
      })
      .join("");
    const difTarget = vc.todos.find((x) => !x.esActual);
    box.hidden = false;
    box.innerHTML =
      refKey +
      cmpKeys +
      `<span class="gscen-note">Solo cortes (solo lectura)</span>` +
      `<span class="gscen-acts">` +
      (difTarget
        ? `<button type="button" class="btn ghost" data-ver-dif="${escapeHtml(difTarget.id)}">Ver diferencias</button>`
        : "") +
      `<button type="button" class="btn ghost" data-ver-salir>Volver a escenarios</button></span>`;
    return;
  }
  const ed = state.editingScenarioId
    ? state.scenarios.find((s) => s.id === state.editingScenarioId)
    : null;
  const list = state.scenarios.filter(
    (s) =>
      !(ed && s.id === ed.id) &&
      s.id !== state.baseScenarioId &&
      !ForecastEscenario.es(s),
  );
  // Claves de color de las filas que no son un escenario guardado: el presupuesto (amarillo), la poda real y el escenario actual (el único que se mueve)
  const key = (color, text) =>
    `<span class="g-key"><span class="g-swatch" style="background:${color}"></span>${escapeHtml(text)}</span>`;
  const keys = !model
    ? ""
    : (model.camps.length && !WISH_UI.cmpHide.has("base")
        ? key(
            ganttBaseColor(),
            baseScenario()
              ? `Poda base: ${baseScenario().name}`
              : "Poda del presupuesto",
          )
        : "") +
      (model.items.some(
        (i) => i.kind === "base" && (i.rs[0]._real || i.realBar),
      )
        ? key(GANTT_REAL_COLOR, "Poda real")
        : "") +
      model.series
        .filter((sr) => sr.id === "__current__")
        .map((sr) => key(sr.color, `${sr.name} (se puede mover)`))
        .join("");
  if (!list.length && !keys) {
    box.innerHTML = "";
    box.hidden = true;
    return;
  }
  const pick = GANTT_EDIT_UI.scen || state.compare;
  box.hidden = false;
  const chip = (s) => {
    const on = pick.has(s.id),
      color = s.color || EVERGREEN_PALETTE[1];
    const n = on && model && model.movedBy ? model.movedBy[s.id] : null; // filas donde mueve la poda (sin las +0)
    return `<label class="cmp-chip${on ? " on" : ""}" style="--cc:${color}" title="${escapeHtml(s.name)}${n != null ? ` · mueve la poda en ${n} fila${n === 1 ? "" : "s"}` : ""}"><input type="checkbox" data-gscen="${escapeHtml(s.id)}"${on ? " checked" : ""}><span class="wish-dot" style="background:${color}"></span>${escapeHtml(s.name)}${n != null ? `<span class="gscen-n">${n}</span>` : ""}<button type="button" class="gscen-solo" data-gscen-solo="${escapeHtml(s.id)}" title="Ver solo este escenario en el Gantt">solo</button></label>`;
  };
  if (!list.length) {
    box.innerHTML = keys;
    return;
  }
  box.innerHTML =
    keys +
    `<span class="gscen-lbl" title="Qué escenarios guardados se dibujan en el Gantt y su calendario. No cambia lo que se compara en los gráficos.">Escenarios en el Gantt</span>` +
    `<div class="gscen-chips">${list.map(chip).join("")}</div>` +
    `<span class="gscen-acts"><button type="button" class="btn ghost" data-gscen-all>Todos</button><button type="button" class="btn ghost" data-gscen-none>Ninguno</button>` +
    `${GANTT_EDIT_UI.scen ? '<button type="button" class="btn ghost" data-gscen-sync title="Volver a mostrar los mismos escenarios que marca el gráfico">↺ Igual que el gráfico</button>' : '<span class="gscen-note">igual que el gráfico</span>'}</span>`;
}

// Leyenda, línea de ayuda y tarjeta de la poda elegida. El estado del escenario, guardar y deshacer
// viven en el panel junto a la curva (escenario.js, updateSaveScenarioButtons).
// Texto del aviso de la semana resaltada: por campaña, bloques y ha podadas con los ajustes de ahora (y las del presupuesto si cambian).
function ganttWeekInfoText(pos) {
  const model = GANTT_EDIT_UI.model;
  if (!model) return "";
  const w = ganttWeekAt(pos);
  const rs = GANTT_EDIT_UI.rowsView || filteredRows();
  const parts = model.camps
    .map((c) => {
      const rsC = rs.filter((r) => r.campaign === c);
      const b = ganttWeeklyHa(rsC, ganttBaseOv()),
        s = ganttWeeklyHa(rsC, state.overrides);
      return {
        c,
        nb: new Set(s.items[pos].map((i) => rowKey(i.r))).size,
        ha: s.ha[pos],
        base: b.ha[pos],
      };
    })
    .filter((x) => x.nb || x.base >= 0.05);
  const cola =
    " · clic otra vez en la semana (o Esc) para quitar el resaltado.";
  if (!parts.length)
    return `Semana ${w} (${months[w - 1]}) resaltada: no hay podas esa semana${cola}`;
  return (
    `Semana ${w} (${months[w - 1]}) resaltada · ` +
    parts
      .map(
        (x) =>
          `${x.c}: ${x.nb} bloque${x.nb === 1 ? "" : "s"} · ${fHa(x.ha)} ha${Math.abs(x.ha - x.base) >= 0.05 ? ` (presupuesto ${fHa(x.base)})` : ""}`,
      )
      .join(" · ") +
    cola
  );
}

function ganttEditRenderPanels(model, canEdit) {
  const ui = GANTT_EDIT_UI;
  const candados = model.items.filter(
    (i) => i.kind === "base" && i.locked && !i.rs[0]._real,
  ); // la poda real también va con candado, pero no es «dos tramos»
  const nHechas = candados.filter((i) => podaHecha(rowKey(i.rs[0]))).length,
    nLocked = candados.length - nHechas;
  $("gEditLegend").innerHTML =
    (nHechas
      ? `<span class="g-key">🔒 ${nHechas} fila${nHechas === 1 ? "" : "s"} ya podada${nHechas === 1 ? "" : "s"} (histórico de podas): no se mueve${nHechas === 1 ? "" : "n"}</span>`
      : "") +
    (nLocked
      ? `<span class="g-key">🔒 ${nLocked} con dos tramos: no se mueve${nLocked === 1 ? "" : "n"}</span>`
      : "") +
    (model.sinPoda.length
      ? `<span class="g-key">⚠ ${model.sinPoda.length} sin semana de poda (no se dibuja${model.sinPoda.length === 1 ? "" : "n"})</span>`
      : "");

  ganttEditRenderScenPick(model);

  const hint = $("gEditHint");
  if (hint && !ui.drag) {
    hint.classList.toggle("on", GANTT_EDIT_UI.weekPos != null);
    hint.textContent =
      GANTT_EDIT_UI.weekPos != null
        ? ganttWeekInfoText(GANTT_EDIT_UI.weekPos)
        : !canEdit
          ? "Para mover podas, primero elige un filtro arriba (por ejemplo la Campaña). Sin filtro es solo de lectura."
          : ganttEditIsCoarse()
            ? "Toca una barra y usa los botones − / + de abajo para cambiar su semana de poda."
            : "Arrastra una barra de color hasta otra semana, o haz clic en ella y muévela con los botones − / + o con las flechas ← → del teclado (Mayús = 4 semanas; Esc la suelta). La curva y el calendario de abajo se actualizan solos.";
  }

  ganttEditRenderCard();
  ganttEditRenderCalendar(model);
}

// Matriz de poda de la tarjeta (con el tipo de año de la campaña): semana óptima de la variedad, cuánto rinde la poda del presupuesto y, si se
// movió, cuánto rinde la nueva y cuántos kg cambia el bloque (podaKgDelta, escenario.js). Devuelve { short, full }: la línea corta se ve en
// la tarjeta y la frase completa queda en el tooltip. Sin matriz, no aparece.
function ganttEditMatrixText(it, cur, moved) {
  if (!podaMatrixLoaded()) return null;
  if (it.rs.length > 1) {
    // varias variedades: solo el efecto total en kg cuando se movió
    if (!moved) return null;
    const pd = podaKgDelta(it.rs);
    if (!pd.moved) return null;
    const t = `Matriz de poda: ${pd.dKg > 0 ? "+" : "−"}${fmt(Math.abs(pd.dKg))} kg en las ${it.rs.length} variedades por la semana de poda elegida.`;
    return {
      short: `Matriz: ${pd.dKg > 0 ? "+" : "−"}${fmt(Math.abs(pd.dKg))} kg`,
      full: t,
    };
  }
  const r = it.r;
  if (!podaConMatriz(r.campaign))
    return {
      short: "Sin matriz de poda (desde 28/29)",
      full: "Desde 28/29 no se usa la matriz de poda: mover la poda solo corre la cosecha en el tiempo, sin cambiar los kg. El clima lo pone la matriz ENOS del Forecast.",
    };
  const yi = podaYearIdx(r.campaign);
  const fb = podaFactor(r.variety, it.baseWeek, PODA_YEAR_TYPE); // solo para informar cuánto rinde la poda del presupuesto: los kg no se dividen por él
  const opt = podaOptimalWeeks(r.variety, yi);
  if (fb == null || !opt) {
    const t = `Matriz de poda: sin factor para ${r.variety} en la semana ${it.baseWeek} (los kg no cambian al moverla).`;
    return {
      short: `Matriz: sin factor en S${it.baseWeek} (los kg no cambian)`,
      full: t,
    };
  }
  const pct = (v) => `${Math.round(v * 100)} %`;
  const yl = PODA_YEAR_TYPES[yi].label.toLowerCase();
  let full = `Matriz de poda (${yl}): semana óptima ${opt.text}; la del presupuesto rinde ${pct(fb)} en año neutral`;
  let short = `Matriz (${yl}): óptima S${opt.text} · presupuesto rinde ${pct(fb)}`;
  if (!moved && yi !== PODA_YEAR_TYPE) {
    const fy = podaFactor(r.variety, it.baseWeek, yi);
    if (fy != null) {
      full += `; en ${yl} el kg/planta del Excel se multiplica por ${pct(fy)} (${fy > 1 ? "+" : ""}${(100 * (fy - 1)).toFixed(1)} % de kg)`;
      short += ` → ${pct(fy)} en ${yl}`;
    }
  }
  if (moved && yieldTyped(r, state.overrides[rowKey(r)] || {})) {
    full +=
      "; este bloque tiene un kg/planta digitado en el Editor, que manda tal cual: mover la poda solo corre la cosecha en el tiempo, la matriz no cambia sus kg";
    short += " · kg/planta digitado: la matriz no cambia sus kg";
  } else if (moved) {
    const fn = podaFactor(r.variety, cur, yi);
    if (fn == null) {
      full += `; la semana ${cur} no está en la matriz, así que los kg no cambian`;
      short += ` · S${cur} no está en la matriz (kg sin cambio)`;
    } else {
      const d = 100 * (fn - 1); // el kg/planta del Excel × el factor de la semana elegida
      const pd = podaKgDelta([r]);
      full += `; la ${cur} multiplica el kg/planta del Excel por ${pct(fn)} (${d > 0 ? "+" : ""}${d.toFixed(1)} % de kg)`;
      short += ` · S${cur} rinde ${pct(fn)} (${d > 0 ? "+" : ""}${d.toFixed(1)} % kg`;
      if (pd.moved) {
        full += ` → ${pd.dKg > 0 ? "+" : "−"}${fmt(Math.abs(pd.dKg))} kg en este bloque`;
        short += `, ${pd.dKg > 0 ? "+" : "−"}${fmt(Math.abs(pd.dKg))} kg`;
      }
      short += ")";
    }
  }
  return { short, full: full + "." };
}

// Tarjeta de la poda elegida, compacta: una línea con el bloque, otra con la semana del presupuesto y la del escenario (y cuánto se movió), una
// tercera con la matriz de poda (corta, con la frase completa al pasar el ratón) y a la derecha los botones − / + (de a una semana), la casilla
// de la semana y «Original». Los avisos (semana sin curva, bloque bloqueado) solo salen cuando hay algo que avisar.
function ganttEditRenderCard() {
  const el = $("gEditCard");
  if (!el) return;
  const it = ganttEditSelectedItem();
  if (!it) {
    el.innerHTML =
      '<div class="note">Haz clic en una barra (o en una fila) para ver sus datos y cambiar su poda con los botones <b>−</b> / <b>+</b> o con las flechas ← → del teclado. También puedes arrastrar la barra con el ratón hasta la semana que quieras.</div>';
    return;
  }
  const r = it.r;
  const curU = ganttItemCur(it);
  const mixed = curU == null; // los bloques de la fila tienen semanas distintas (ajustes hechos por variedad en el Editor)
  const cur = mixed ? it.baseWeek : curU;
  const moved = mixed || curU !== it.baseWeek;
  const off = !it.editable;
  const sh = ganttPos(cur) - ganttPos(it.baseWeek);
  const warnU = moved
    ? it.rs
        .map((b) => {
          const t = ganttTarget(b, state.overrides);
          return t != null && t !== it.baseWeek ? ganttEditStatus(b, t) : null;
        })
        .find(Boolean)
    : null;
  const warn = warnU;
  const mxt = ganttEditMatrixText(it, cur, moved);
  el.innerHTML = `<div class="gedit-card-grid gc-compact">
    <div class="gedit-card-info">
      <div class="gc-l1"><b>${escapeHtml(r.company)} · Mód ${escapeHtml(r.module)}${it.rs.length > 1 ? "" : ` · ${escapeHtml(r.variety)}`}</b><span class="gc-meta">${escapeHtml(r.campaign)} · ${it.rs.length > 1 ? `${it.rs.length} variedades` : escapeHtml(r.condition || "—")} · ${fHa(it.rs.reduce((a, b) => a + (+b.ha_prod || 0), 0))} ha</span></div>
      ${it.rs.length > 1 ? `<div class="gc-l2" title="${escapeHtml(it.rs.map((b) => `${b.variety} · ${fHa(b.ha_prod)} ha`).join("\n"))}"><span class="gc-mes">${escapeHtml([...new Set(it.rs.map((b) => b.variety))].join(", "))}</span></div>` : ""}
      <div class="gc-l2">Poda <b>S${it.baseWeek}</b> <span class="gc-mes">${escapeHtml(ganttEditMes(r, it.baseWeek))}</span>${mixed ? ' → <b class="gc-new">varias semanas</b> <span class="gc-mes">(ajustes por variedad)</span>' : moved ? ` → <b class="gc-new">S${cur}</b> <span class="gc-mes">${escapeHtml(ganttEditMes(r, cur))}</span><span class="gc-chip">${sh > 0 ? "+" : "−"}${Math.abs(sh)} sem</span>` : '<span class="gc-mes"> · sin cambio</span>'}</div>
      ${mxt ? `<div class="gedit-mx gc-mx" title="${escapeHtml(mxt.full)}">${escapeHtml(mxt.short)}</div>` : ""}
      ${warn ? `<div class="gedit-warn">${escapeHtml(warn)}</div>` : ""}
      ${off ? `<div class="gedit-warn">${escapeHtml(ganttEditWhyNot(it))}</div>` : ""}
    </div>
    <div class="gedit-stepper">
      <button type="button" data-gstep="-1" ${off ? "disabled" : ""} aria-label="Una semana antes" title="Una semana antes (←)">−</button>
      <input type="number" min="1" max="52" value="${mixed ? "" : cur}" data-gweek ${off ? "disabled" : ""} aria-label="Semana de poda">
      <button type="button" data-gstep="1" ${off ? "disabled" : ""} aria-label="Una semana después" title="Una semana después (→)">+</button>
    </div>
    <button type="button" class="btn ghost" data-greset ${off || !moved ? "disabled" : ""} title="Volver a la semana de poda del presupuesto">↺ Original</button>
  </div>`;
}

// Aplica una semana de poda nueva a un bloque (arrastre, botones o casilla): guarda lo anterior para "Deshacer",
// escribe el ajuste (setPruneOverride, escenario.js) y avisa si esa semana no tiene curva propia.
function ganttEditSet(it, week) {
  const ui = GANTT_EDIT_UI;
  if (!it || !it.editable || !(week >= 1 && week <= 52)) return;
  ui.sel = it.key;
  const curU = ganttItemCur(it);
  if (curU === week) {
    renderGanttEdit();
    return;
  }
  const label = `${ganttItemLabel(it)}: poda semana ${curU ?? it.baseWeek} → ${week}`;
  const warns = [];
  undoBatch(label, () =>
    it.rs.forEach((b) => {
      const key = rowKey(b);
      const before = state.overrides[key]
        ? JSON.parse(JSON.stringify(state.overrides[key]))
        : null;
      if (!setPruneOverride(key, week)) return;
      undoPush(key, before, label);
      const w = ganttEditStatus(b, week);
      if (w) warns.push(w);
    }),
  );
  if (warns.length)
    showToast(
      warns[0] +
        (warns.length > 1
          ? ` (y ${warns.length - 1} variedad${warns.length === 2 ? "" : "es"} más)`
          : ""),
      "warn",
    );
  renderGanttEdit();
}

// Mueve la fila `delta` semanas (botones − / + y flechas): si todos sus bloques llevan la misma semana, va a la siguiente; si no, cada bloque se corre
// esa misma cantidad desde la suya.
function ganttEditShift(it, delta) {
  if (!it || !it.editable) return;
  const curU = ganttItemCur(it);
  if (curU != null) {
    ganttEditSet(it, ganttCyc(curU + delta));
    return;
  }
  GANTT_EDIT_UI.sel = it.key;
  const label = `${ganttItemLabel(it)}: poda ${delta > 0 ? "+" : ""}${delta} sem`;
  undoBatch(label, () =>
    it.rs.forEach((b) => {
      const key = rowKey(b);
      const before = state.overrides[key]
        ? JSON.parse(JSON.stringify(state.overrides[key]))
        : null;
      const t = ganttTarget(b, state.overrides);
      if (
        setPruneOverride(key, ganttCyc((t != null ? t : it.baseWeek) + delta))
      )
        undoPush(key, before, label);
    }),
  );
  renderGanttEdit();
}

// Mientras se arrastra: columnas con curva registrada (verde claro) y barra fantasma con la semana destino.
function ganttEditShowGhost(chart, ctx, d) {
  const model = ctx.ui.model;
  const week = ganttWeekAt(model.posList[d.col]);
  const zone = (d.zone || []).map((col) => [d.row, col]);
  // Orden de ganttSeriesList: encabezado, filas, grupos, poda, zona, ghost (poda no se toca).
  chart.setOption({
    series: [
      {},
      {},
      {},
      {},
      { data: zone },
      { data: [[d.row, d.col, EVERGREEN_PALETTE[0], String(week)]] },
    ],
  });
  const hint = $("gEditHint");
  if (hint) {
    const st = d.it.rs.map((b) => ganttEditStatus(b, week)).find(Boolean);
    hint.classList.add("on");
    const mx =
      d.it.rs.length === 1
        ? ganttMatrixTip(d.it.r, week, d.it.baseWeek).replace(/^\n/, "")
        : "";
    // Ha podadas esa semana en la campaña: las de los demás bloques (con los ajustes de ahora) y con este bloque ahí.
    if (!d.rest) {
      const own = new Set(d.it.rs.map(rowKey));
      d.rest = ganttWeeklyHa(
        filteredRows().filter(
          (r) => r.campaign === d.it.r.campaign && !own.has(rowKey(r)),
        ),
        state.overrides,
      );
    }
    const pos = model.posList[d.col];
    const haB = d.it.rs.reduce((a, b) => a + (+b.ha_prod || 0), 0);
    const tot = ` · esa semana se podarían ${fHa(d.rest.ha[pos] + haB)} ha (${fHa(d.rest.ha[pos])} de los demás + ${fHa(haB)})`;
    hint.textContent = `Moviendo ${ganttItemLabel(d.it)} → semana ${week} (${ganttEditMes(d.it.r, week)})${tot}${st ? " · " + st : ""}${mx ? " · " + mx : ""}`;
    document
      .querySelectorAll("#gEditCal [data-pos]")
      .forEach((c) => c.classList.toggle("g-drag", +c.dataset.pos === pos));
  }
}

function ganttBindEdit(chart, ctx) {
  if (chart._gEditBound) return;
  chart._gEditBound = true;
  const ui = ctx.ui;
  const zr = chart.getZr();
  const colAt = (x, y) => {
    const p = chart.convertFromPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [x, y]);
    return p && isFinite(p[0]) ? Math.round(p[0]) : null;
  };

  chart.on("mousedown", { seriesName: "poda" }, (ev) => {
    if (ui.drag || !ui.model) return;
    const it = ui.model.items[ev.data[0]];
    const e = ev.event;
    if (!it || !e) return;
    ui.drag = {
      it,
      row: ev.data[0],
      col: ev.data[1],
      x0: e.offsetX,
      y0: e.offsetY,
      started: false,
      denied: false,
    };
    chart.dispatchAction({ type: "hideTip" });
  });

  zr.on("mousemove", (e) => {
    const d = ui.drag;
    if (!d || d.denied) return;
    if (!d.started) {
      if (Math.hypot(e.offsetX - d.x0, e.offsetY - d.y0) < 5) return; // todavía es un clic, no un arrastre
      if (ganttEditIsCoarse()) {
        d.denied = true;
        return;
      }
      if (!d.it.editable) {
        d.denied = true;
        showToast(ganttEditWhyNot(d.it), "warn");
        return;
      }
      d.started = true;
      d.zone = [];
      ui.model.posList.forEach((pos, col) => {
        if (
          d.it.rs.every((b) => {
            const k = pruneWeekStatus(b, ganttWeekAt(pos)).kind;
            return k === "exacta" || k === "base";
          })
        )
          d.zone.push(col);
      });
      document.body.style.userSelect = "none";
      ganttEditShowGhost(chart, ctx, d);
    }
    const c = colAt(e.offsetX, e.offsetY);
    if (c == null) return;
    const col = Math.max(0, Math.min(ui.model.posList.length - 1, c));
    if (col !== d.col) {
      d.col = col;
      ganttEditShowGhost(chart, ctx, d);
    }
    chart.dispatchAction({ type: "hideTip" });
  });

  // El botón se puede soltar fuera del gráfico: el cierre del gesto escucha a todo el documento.
  const finish = (cancel) => {
    const d = ui.drag;
    if (!d) return;
    ui.drag = null;
    ui.endedAt = Date.now();
    document.body.style.userSelect = "";
    if (!d.started) {
      // fue un clic: elige la poda (sin cambiarla)
      ui.sel = d.it.key;
      renderGanttEdit();
      return;
    }
    chart.setOption({ series: [{}, {}, {}, {}, { data: [] }, { data: [] }] });
    document
      .querySelectorAll("#gEditCal .g-drag")
      .forEach((c) => c.classList.remove("g-drag"));
    if (cancel) {
      renderGanttEdit();
      return;
    }
    ganttEditSet(d.it, ganttWeekAt(ui.model.posList[d.col]));
  };
  document.addEventListener("mouseup", () => finish(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && ui.drag && ui.drag.started) finish(true);
  });

  // Clic en una zona vacía de una fila: elige esa fila (para quien no acierta con la barra delgada).
  zr.on("click", (e) => {
    if (e.target || !ui.model || Date.now() - ui.endedAt < 300) return;
    if (e.offsetY < ganttLayout(true).headerH) return;
    const row = Math.round(
      chart.convertFromPixel({ yAxisIndex: 0 }, e.offsetY),
    );
    const it = ui.model.items[row];
    if (it && it.key) {
      ui.sel = it.key;
      renderGanttEdit();
    }
  });
}

function initGanttEdit() {
  $("gEditCard")?.addEventListener("click", (e) => {
    const step = e.target.closest("[data-gstep]");
    const reset = e.target.closest("[data-greset]");
    if (!step && !reset) return;
    const it = ganttEditSelectedItem();
    if (!it || !it.editable) return;
    if (step) ganttEditShift(it, +step.dataset.gstep);
    else ganttEditSet(it, it.baseWeek);
  });
  $("gEditCard")?.addEventListener("change", (e) => {
    const inp = e.target.closest("[data-gweek]");
    if (!inp) return;
    const it = ganttEditSelectedItem();
    const w = Math.round(+inp.value);
    if (!it || !it.editable || !(w >= 1 && w <= 52)) {
      renderGanttEdit();
      return;
    }
    ganttEditSet(it, w);
  });
  $("gEditShowAll")?.addEventListener("change", (e) => {
    GANTT_EDIT_UI.showAll = e.target.checked;
    renderGanttEdit();
  });
  // El filtro de Campaña (y los demás) ofrece siempre también lo del histórico de podas; se rehacen sus opciones cuando este llega del servidor. «Poda real» solo cambia el Gantt.
  const rehacerFiltros = () => {
    if (rows.length) refreshFilters();
    gridRefreshAll();
    renderGanttEdit();
  }; // el Editor también: las podas ya hechas llevan candado
  if ($("gEditShowReal")) $("gEditShowReal").checked = GANTT_EDIT_UI.showReal;
  $("gEditShowReal")?.addEventListener("change", (e) => {
    GANTT_EDIT_UI.showReal = e.target.checked;
    try {
      localStorage.setItem(GANTT_REAL_KEY, e.target.checked ? "1" : "0");
    } catch (_) {
      /* sin almacenamiento: vale hasta recargar */
    }
    renderGanttEdit();
  });
  if (typeof PodasReal !== "undefined") PodasReal.cargar().then(rehacerFiltros); // el histórico de podas (.parquet) llega del servidor; sin él, el interruptor no aparece
  if (typeof Compactar !== "undefined")
    Compactar.interruptor({
      id: GANTT_CTX_EDIT.compactId,
      junto: $("gEditShowVar")?.closest("label"),
      texto: "Comprimir",
      alCambiar: (on) => {
        renderGanttEdit();
        const el = $(GANTT_CTX_EDIT.id),
          pan =
            el &&
            (el.closest(".zoom-modal.zoom-fluido") ||
              el.closest(".zoom-body, #simTabGantt")); // al encender, si el gráfico no cabe sin desplazar, el panel baja hasta él
        if (
          on &&
          pan &&
          el.getBoundingClientRect().bottom > pan.getBoundingClientRect().bottom
        )
          pan.scrollTop +=
            el.getBoundingClientRect().top - pan.getBoundingClientRect().top;
      },
      ayuda:
        "Achica las filas del Gantt para ver todas a la vez, sin barra de desplazamiento (con muchas filas el texto se hace más pequeño). Apagado, vuelve al tamaño de siempre.",
    });
  // Escenarios del Gantt: la primera vez que se toca algo, la selección se separa de la del gráfico (parte de la que había).
  $("gEditScenPick")?.addEventListener("change", (e) => {
    const el = e.target.closest("[data-gscen]");
    if (!el) return;
    const set = GANTT_EDIT_UI.scen || new Set(state.compare);
    if (el.checked) set.add(el.dataset.gscen);
    else set.delete(el.dataset.gscen);
    GANTT_EDIT_UI.scen = set;
    renderGanttEdit();
  });
  $("gEditScenPick")?.addEventListener("click", (e) => {
    const all = e.target.closest("[data-gscen-all]"),
      none = e.target.closest("[data-gscen-none]"),
      sync = e.target.closest("[data-gscen-sync]"),
      solo = e.target.closest("[data-gscen-solo]");
    if (!all && !none && !sync && !solo) return;
    if (solo) e.preventDefault(); // el botón vive dentro de la etiqueta de la casilla: que no la marque ni la desmarque
    GANTT_EDIT_UI.scen = sync
      ? null
      : solo
        ? new Set([solo.dataset.gscenSolo])
        : all
          ? new Set(state.scenarios.map((s) => s.id))
          : new Set();
    renderGanttEdit();
  });
  $("gEditShowVar")?.addEventListener("change", (e) => {
    GANTT_EDIT_UI.showVariety = e.target.checked;
    GANTT_EDIT_UI.sel = null;
    renderGanttEdit();
  });
  $("gEditCal")?.addEventListener("click", (e) => {
    const m = e.target.closest("[data-calm]");
    if (m) {
      GANTT_EDIT_UI.calMetric = m.dataset.calm;
      ganttEditRenderCalendar(GANTT_EDIT_UI.model);
      return;
    }
    if (e.target.closest(".gcal-pop-x")) {
      ganttCalClosePop();
      return;
    }
    if (e.target.closest("#gCalPop")) return;
    const th = e.target.closest("th.wk");
    if (th) {
      ganttCalClosePop();
      ganttToggleWeek(+th.dataset.pos, GANTT_CTX_EDIT);
      return;
    }
    const td = e.target.closest("td[data-crow]");
    if (td && td.classList.contains("g-hasdet")) {
      ganttCalOpenPop(td);
      return;
    }
    ganttCalClosePop();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#gEditCal")) ganttCalClosePop();
  });
  let _ganttEditResizeTimer = null;
  window.addEventListener("resize", () => {
    if (!ganttEditVisible()) return;
    clearTimeout(_ganttEditResizeTimer);
    _ganttEditResizeTimer = setTimeout(() => {
      if (ganttEditVisible()) renderGanttEdit();
    }, 150);
  });
  // Teclado con una poda elegida: ← / → la mueven una semana (Mayús: cuatro), Esc la suelta. No actúa si se está escribiendo en un campo.
  document.addEventListener("keydown", (e) => {
    if (
      !ganttEditVisible() ||
      GANTT_EDIT_UI.drag ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return;
    const t = e.target;
    if (
      t &&
      (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(t.tagName) ||
        t.isContentEditable)
    )
      return;
    if (e.key === "Escape" && document.getElementById("gCalPop")) {
      ganttCalClosePop();
      return;
    }
    if (
      e.key === "Escape" &&
      (GANTT_EDIT_UI.weekPos != null || GANTT_EDIT_UI.sel)
    ) {
      GANTT_EDIT_UI.weekPos = null;
      GANTT_EDIT_UI.sel = null;
      renderGanttEdit();
      return;
    }
    const it = ganttEditSelectedItem();
    if (!it) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    if (!it.editable) {
      showToast(ganttEditWhyNot(it), "warn");
      return;
    }
    ganttEditShift(
      it,
      (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 4 : 1),
    );
  });
}

function initGanttModule() {
  initGanttEdit(); // el Gantt editable de Escenarios; la pantalla «Gantt de Poda» suelta se arranca bajo demanda (ganttPantalla.js)
}
