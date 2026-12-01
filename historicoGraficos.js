// HISTÓRICO — gráficos de análisis bajo la matriz (campañas)
// Cada gráfico contesta UNA pregunta, con una frase de lectura que sale de los mismos datos:
//   1. ¿Cuándo se cosecha?          → «Semana a semana», «Avance» (en app.js) y «¿Cuándo se cosecha?» (aquí):
//                                      semana en que se llega al 10 %, 50 % y 90 % de cada campaña.
//   2. ¿Cuánto cosechamos?          → kilos por campaña con el cambio contra la anterior; o apilado por variedad.
//   3. ¿Más hectáreas o más rinde?  → hectáreas (columnas) y rendimiento t/ha (línea) por campaña.
//   4. ¿Qué variedad rinde más?     → t/ha por variedad de una campaña contra el promedio de esa campaña.
//   5. ¿Qué tan fuerte es el pico?  → kilos de la semana más alta de cada campaña y qué parte del total fue.
// Reglas que valen para todos: la campaña en curso (campaignInProgress) no se compara como si estuviera completa;
// el rendimiento de una campaña es el COCIENTE DE TOTALES (kg ÷ ha, igual que el ACUMULADO de la matriz), no el
// promedio de los promedios de cada bloque; y los botones de campaña de arriba solo mandan sobre las líneas semanales,
// estos gráficos muestran todas las campañas para poder compararlas.
// NO está en el arranque: app.js lo descarga solo cuando #histAnalytics deja de estar oculto (loadHistoricoGraficos). Se llama a
// initHistoricoGraficos() al terminar de cargarse y a hgRenderBlock() en cada renderHistory.
// Depende (en tiempo de ejecución) de app.js: filteredHistory, productivitySummaryRows, campaignOrder, campaignInProgress,
// FENOMENO, campaignColorMap, getChartInstance, fontScale, fmt, f1, months y de calendario.js: campaignWeekToIndex.

const HG_VIEW_KEY = "acp_dashboard_histview_v1";
const HG_VIEWS = {
  time: ["week", "accum", "timing"],
  kg: ["total", "variety"],
};
const HG_SEASON_START_WEEK = 14; // primera semana de abril en el calendario del Excel (ABR = semanas 14-18): ahí arranca el eje de «¿Cuándo se cosecha?»
const HG_MIN_HA = 5; // variedades con menos hectáreas no se comparan (un par de bloques chicos no dice nada)
const HG_VARIETY_COLORS = [
  "#0f6a57",
  "#2f6fed",
  "#ff922e",
  "#8051b9",
  "#e83737",
  "#0b9e71",
];
const HG_OTHERS_COLOR = "#aab4b0";
const HG_COLOR_PAST = "#8fbcae"; // campañas anteriores: un solo tono suave; la última completa va oscura (se lee como «esta contra las demás»)
const HG_COLOR_LAST = "#0b5a4b";

const HG_UI = (() => {
  const ui = { time: "week", kg: "total", varCamp: "" };
  try {
    const s = JSON.parse(localStorage.getItem(HG_VIEW_KEY) || "{}");
    Object.keys(HG_VIEWS).forEach((k) => {
      if (HG_VIEWS[k].includes(s[k])) ui[k] = s[k];
    });
  } catch {
    /* sin guardar: solo se pierde la comodidad */
  }
  return ui;
})();

function hgSaveUi() {
  try {
    localStorage.setItem(
      HG_VIEW_KEY,
      JSON.stringify({ time: HG_UI.time, kg: HG_UI.kg }),
    );
  } catch {
    /* idem */
  }
}

// ---- utilidades ---------------------------------------------------------------
const hgNum = (v, d = 1) =>
  new Intl.NumberFormat("es-PE", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(Number(v) || 0);
const hgMillions = (v) => `${hgNum(v / 1e6, 1)} M`; // 24 529 780 → «24,5 M»
const hgPx = (n) => Math.round(n * fontScale());
const hgMonthFull = (m) => (typeof monthFull === "function" ? monthFull(m) : m);

// «SEKOYA POP» → «Sekoya Pop»; los códigos con números («FCE18 - 015») se dejan como vienen.
function hgVarLabel(v) {
  return String(v || "")
    .split(" ")
    .map((w) =>
      /\d/.test(w) || w.length <= 1
        ? w
        : w[0].toUpperCase() + w.slice(1).toLowerCase(),
    )
    .join(" ");
}

function hgFenomeno(c) {
  const f = FENOMENO[c];
  return f ? (f.includes("NIÑA") ? "La Niña" : "El Niño") : "";
}

// Etiqueta de campaña para el eje: «22/23» y, debajo, «El Niño» / «en curso» cuando corresponde.
function hgCampAxisLabel(c) {
  const tag = campaignInProgress(c) ? "en curso" : hgFenomeno(c);
  return tag ? `{c|${c}}\n{t|${tag}}` : `{c|${c}}`;
}
// Once rótulos «16/17» no caben a 13 px en una tarjeta angosta: la letra se achica según el ancho del gráfico (mínimo 9 px).
function hgFit(chart, n) {
  const w = chart.getWidth() || 600;
  return Math.max(
    9,
    Math.min(hgPx(13), Math.floor((w - 70) / Math.max(n, 1) / 3.4)),
  );
}
function hgAxisRich(fit) {
  return {
    c: {
      fontSize: fit,
      color: "#000",
      fontWeight: "bold",
      lineHeight: fit + 5,
    },
    t: {
      fontSize: Math.max(9, fit - 2),
      color: "#b35c00",
      fontWeight: 700,
      lineHeight: fit + 1,
    },
  };
}

const hgCampColor = (c, lastCamp) =>
  c === lastCamp ? HG_COLOR_LAST : HG_COLOR_PAST;

function hgEmpty(id, text) {
  const chart = getChartInstance(id);
  if (!chart) return null;
  chart.setOption(
    {
      backgroundColor: "transparent",
      xAxis: { show: false },
      yAxis: { show: false },
      series: [],
      legend: { show: false },
      tooltip: { show: false },
      graphic: {
        type: "text",
        left: "center",
        top: "middle",
        style: { text, fill: "#7b8492", fontSize: hgPx(14) },
      },
    },
    true,
  );
  return chart;
}

function hgSetText(id, text) {
  const el = $(id);
  if (!el) return;
  el.textContent = text || "";
  el.style.display = text ? "" : "none";
}

// Semana (1-52) → nombre del mes del Excel («septiembre»).
function hgWeekText(weekIdx) {
  return `semana ${weekIdx + 1} (${hgMonthFull(months[weekIdx])})`;
}

// ---- datos --------------------------------------------------------------------
// Todo sale de lo que ya filtra la pantalla (Empresa / Módulo / Variedad / Sector / Condición / Breeder; la Condición y el Breeder, completados desde
// el bloque del presupuesto: historyEnriched, app.js): nada se calcula aparte.
function hgHistoryModel() {
  const per = new Map();
  filteredHistory().forEach((r) => {
    if (r.campaign == null || r.kg == null) return;
    let p = per.get(r.campaign);
    if (!p) {
      p = {
        camp: r.campaign,
        kg: 0,
        weekly: Array(52).fill(0),
        byVar: new Map(),
      };
      per.set(r.campaign, p);
    }
    const kg = +r.kg || 0;
    p.kg += kg;
    const i = r.week == null ? null : campaignWeekToIndex(r.week);
    if (i != null && i >= 0 && i < 52) p.weekly[i] += kg;
    const vk = String(r.variety || "")
      .trim()
      .toUpperCase();
    if (vk) p.byVar.set(vk, (p.byVar.get(vk) || 0) + kg);
  });
  const camps = [...per.values()].sort(
    (a, b) => campaignOrder(a.camp) - campaignOrder(b.camp),
  );
  return { camps, byCamp: per };
}

// Hectáreas y kilos por campaña (y por campaña+variedad) desde las filas de productividad. Las hectáreas se despejan
// de t/ha (t_ha = kg/1000/ha, exacto); un bloque sin hectáreas no entra ni en kg ni en ha para que el cociente sea parejo.
function hgYieldModel() {
  const { rows: all, source } = productivitySummaryRows();
  const byCamp = new Map();
  const byCV = new Map();
  all.forEach((r) => {
    const t = +r.t_ha,
      kg = +r.kg;
    if (!(t > 0) || !(kg > 0)) return;
    const ha = kg / 1000 / t;
    let c = byCamp.get(r.campaign);
    if (!c) {
      c = { camp: r.campaign, kg: 0, ha: 0 };
      byCamp.set(r.campaign, c);
    }
    c.kg += kg;
    c.ha += ha;
    const vk = String(r.variety || "")
      .trim()
      .toUpperCase();
    if (!vk) return;
    const key = r.campaign + "\u0001" + vk;
    let v = byCV.get(key);
    if (!v) {
      v = { camp: r.campaign, variety: vk, kg: 0, ha: 0 };
      byCV.set(key, v);
    }
    v.kg += kg;
    v.ha += ha;
  });
  const camps = [...byCamp.values()].sort(
    (a, b) => campaignOrder(a.camp) - campaignOrder(b.camp),
  );
  // «En curso» solo existe con el histórico real; si lo que se ve es el presupuesto (todo proyección) cada campaña se compara igual.
  camps.forEach((c) => {
    c.tha = c.ha > 0 ? c.kg / 1000 / c.ha : null;
    c.inProgress = source === "histórico" && campaignInProgress(c.camp);
  });
  return { camps, byCamp, byCV, source };
}

const hgGrowth = (cur, prev) => (prev > 0 ? 100 * (cur / prev - 1) : null);
const hgSigned = (p) => `${p >= 0 ? "+" : "−"}${hgNum(Math.abs(p), 0)} %`;

// ---- ¿Cuándo se cosecha? (vista de la curva grande) ---------------------------------
// Semana en la que se llega al 10 %, 50 % y 90 % de la campaña. El eje arranca en abril (HG_SEASON_START_WEEK): la cosecha
// de una campaña corre de mayo-julio hasta enero-abril, así que una posición «0» fija deja cada campaña de corrido.
function hgTimingStats(weekly) {
  const start = HG_SEASON_START_WEEK - 1;
  const order = Array.from({ length: 52 }, (_, k) => (start + k) % 52);
  const arr = order.map((i) => weekly[i]);
  const total = arr.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  let run = 0;
  const at = {};
  arr.forEach((v, k) => {
    run += v;
    [
      ["p10", 0.1],
      ["p50", 0.5],
      ["p90", 0.9],
    ].forEach(([n, q]) => {
      if (at[n] == null && run / total >= q - 1e-9) at[n] = k;
    });
  });
  let pk = 0;
  arr.forEach((v, k) => {
    if (v > arr[pk]) pk = k;
  });
  const top4 = [...arr]
    .sort((a, b) => b - a)
    .slice(0, 4)
    .reduce((a, b) => a + b, 0);
  return {
    order,
    p10: at.p10,
    p50: at.p50,
    p90: at.p90,
    peakPos: pk,
    peakKg: arr[pk],
    peakShare: arr[pk] / total,
    top4Share: top4 / total,
    total,
  };
}

function hgRenderTiming() {
  const m = hgHistoryModel();
  const stats = hgCompleteTimingStats(m);
  if ($("histWeekRange"))
    $("histWeekRange").textContent = stats.length
      ? "Desde abril, de corrido hasta el año siguiente"
      : "—";
  if (!stats.length) {
    hgEmpty(
      "histChart",
      "No hay histórico semanal en la base para ver cuándo se cosecha",
    );
    hgSetText("histReading", "");
    return;
  }

  const chart = getChartInstance("histChart");
  if (!chart) return;
  chart.setOption(hgTimingOption(stats), true);
  hgSetText("histReading", hgTimingReading(stats, m));
}

// Las campañas completas (con kg y sin la que está en curso) con sus semanas de 10 %, 50 % y 90 %; las que no tienen semanas con kg no entran.
function hgCompleteTimingStats(m) {
  const done = m.camps.filter((p) => !campaignInProgress(p.camp) && p.kg > 0);
  return done
    .map((p) => ({ p, s: hgTimingStats(p.weekly) }))
    .filter((x) => x.s);
}

function hgTimingWeek(s, k) {
  return hgWeekText(s.order[k]);
}

function hgTimingOption(stats) {
  const lastCamp = stats[stats.length - 1].p.camp;
  const order = stats[0].s.order;
  const monthAt = (k) => months[order[k]];
  const lo = Math.max(0, Math.min(...stats.map((x) => x.s.p10)) - 2);
  const hi = Math.min(51, Math.max(...stats.map((x) => x.s.p90)) + 2);
  const cats = stats.map((x) => x.p.camp);

  return {
    backgroundColor: "transparent",
    animationDurationUpdate: 0,
    grid: { left: 8, right: hgPx(150), top: 16, bottom: 8, containLabel: true },
    tooltip: {
      trigger: "item",
      textStyle: { fontSize: hgPx(14) },
      formatter: (p) => {
        const x = stats[p.dataIndex];
        if (!x) return "";
        const s = x.s;
        return (
          `<b>Campaña ${x.p.camp}${hgFenomeno(x.p.camp) ? " · " + hgFenomeno(x.p.camp) : ""}</b><br>` +
          `Empieza (10 % cosechado): ${hgTimingWeek(s, s.p10)}<br>` +
          `Mitad (50 %): <b>${hgTimingWeek(s, s.p50)}</b><br>` +
          `Termina (90 %): ${hgTimingWeek(s, s.p90)}<br>` +
          `Semana más alta: ${hgTimingWeek(s, s.peakPos)} · ${fmt(s.peakKg)} kg<br>` +
          `Total de la campaña: ${fmt(s.total)} kg`
        );
      },
    },
    xAxis: {
      type: "value",
      min: lo,
      max: hi,
      interval: 1,
      axisLabel: {
        fontSize: hgPx(13),
        color: "#000",
        fontWeight: "bold",
        interval: 0,
        formatter: (v) =>
          v === lo || monthAt(v) !== monthAt(v - 1) ? monthAt(v) : "",
      },
      axisLine: { lineStyle: { color: "#dbe6e1" } },
      axisTick: { show: false },
      splitLine: { show: false },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: cats,
      axisLabel: { fontSize: hgPx(14), color: "#152536", fontWeight: 700 },
      axisTick: { show: false },
      axisLine: { show: false },
    },
    series: [
      {
        name: "inicio",
        type: "bar",
        stack: "r",
        silent: true,
        itemStyle: { color: "transparent" },
        tooltip: { show: false },
        data: stats.map((x) => x.s.p10),
      },
      {
        name: "Del 10 % al 90 % de la cosecha",
        type: "bar",
        stack: "r",
        barMaxWidth: 26,
        data: stats.map((x) => ({
          value: x.s.p90 - x.s.p10,
          itemStyle: {
            color: hgCampColor(x.p.camp, lastCamp),
            borderRadius: 4,
          },
        })),
        label: {
          show: true,
          position: "right",
          fontSize: hgPx(13),
          color: "#26344a",
          fontWeight: 700,
          formatter: (pt) =>
            `mitad: sem. ${order[stats[pt.dataIndex].s.p50] + 1}`,
        },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { type: "dotted", color: "#8aa39a", width: 1 },
          label: { show: false },
          data: Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
            .filter((v) => v === lo || monthAt(v) !== monthAt(v - 1))
            .map((v) => ({ xAxis: v })),
        },
      },
      {
        name: "Mitad de la cosecha (50 %)",
        type: "scatter",
        symbol: "diamond",
        symbolSize: hgPx(16),
        z: 5,
        itemStyle: { color: "#fff", borderColor: "#152536", borderWidth: 2.5 },
        data: stats.map((x) => [x.s.p50, x.p.camp]),
      },
    ],
  };
}

// Frase de lectura: la última campaña completa contra el promedio de las campañas completas.
function hgTimingReading(stats, m) {
  const order = stats[0].s.order;
  const last = stats[stats.length - 1];
  const avgMid = Math.round(
    stats.reduce((a, x) => a + x.s.p50, 0) / stats.length,
  );
  const d = last.s.p50 - avgMid;
  const rel =
    d === 0
      ? "igual que el promedio de las campañas completas"
      : `${Math.abs(d)} semana${Math.abs(d) === 1 ? "" : "s"} ${d < 0 ? "antes" : "después"} que en el promedio de las campañas completas (la mitad cae en la semana ${order[avgMid] + 1}, ${hgMonthFull(months[order[avgMid]])})`;
  return (
    `En la campaña ${last.p.camp} la cosecha empezó (10 %) en la ${hgTimingWeek(last.s, last.s.p10)}, llegó a la mitad en la ${hgTimingWeek(last.s, last.s.p50)} y terminó (90 %) en la ${hgTimingWeek(last.s, last.s.p90)}. La mitad llegó ${rel}.` +
    (m.camps.some((p) => campaignInProgress(p.camp))
      ? ` La campaña ${m.camps.find((p) => campaignInProgress(p.camp)).camp} no aparece: todavía no termina.`
      : "")
  );
}

// ---- Kilos por campaña ----------------------------------------------------------------
function hgRenderKg() {
  const m = hgHistoryModel();
  const box = $("campaignBars");
  if (box) box.style.height = hgPx(360) + "px";
  if (!m.camps.length) {
    hgEmpty("campaignBars", "Sin datos de cosecha para esta selección.");
    hgSetText("campaignBarsNote", "");
    return;
  }
  const camps = m.camps.map((p) => p.camp);
  const doneKg = m.camps.filter((p) => !campaignInProgress(p.camp));
  const lastCamp = doneKg.length ? doneKg[doneKg.length - 1].camp : null;
  const stacked = HG_UI.kg === "variety";
  const chart = getChartInstance("campaignBars");
  if (!chart) return;
  const fit = hgFit(chart, camps.length);
  const lab = Math.min(hgPx(13), fit + 1);
  const base = hgKgBaseOption(camps, stacked, fit);
  chart.setOption(
    stacked
      ? hgKgStackedOption(m, base, lab)
      : hgKgTotalOption(m, base, lab, lastCamp),
    true,
  );
  chart.resize();
  hgSetText("campaignBarsNote", hgKgReading(m, stacked));
}

// Opciones comunes de las dos formas del gráfico (ejes, cuadrícula y globo por defecto).
function hgKgBaseOption(camps, stacked, fit) {
  return {
    backgroundColor: "transparent",
    animationDurationUpdate: 0,
    grid: {
      left: 8,
      right: 12,
      top: stacked ? hgPx(44) : hgPx(38),
      bottom: 6,
      containLabel: true,
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      textStyle: { fontSize: hgPx(14) },
    },
    xAxis: {
      type: "category",
      data: camps,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: "#dbe6e1" } },
      axisLabel: {
        interval: 0,
        formatter: hgCampAxisLabel,
        rich: hgAxisRich(fit),
      },
    },
    yAxis: {
      type: "value",
      axisLabel: {
        fontSize: hgPx(12),
        color: "#3b4a45",
        formatter: (v) => (v ? hgMillions(v) : "0"),
      },
      splitLine: { lineStyle: { color: "#edf1ee" } },
    },
  };
}

// Barras de kilos totales por campaña, con el cambio frente a la campaña anterior; la campaña en curso va punteada y más clara.
function hgKgTotalOption(m, base, lab, lastCamp) {
  const growth = m.camps.map((p, i) => {
    const prev = m.camps[i - 1];
    return prev && !campaignInProgress(p.camp) && !campaignInProgress(prev.camp)
      ? hgGrowth(p.kg, prev.kg)
      : null;
  });
  return {
    ...base,
    tooltip: {
      ...base.tooltip,
      formatter: (ps) => {
        const i = ps[0].dataIndex,
          p = m.camps[i];
        const g = growth[i];
        return (
          `<b>Campaña ${p.camp}${campaignInProgress(p.camp) ? " (en curso)" : ""}</b><br>${fmt(p.kg)} kg` +
          (g != null
            ? `<br>${hgSigned(g)} frente a la campaña ${m.camps[i - 1].camp}`
            : "")
        );
      },
    },
    series: [
      {
        type: "bar",
        barMaxWidth: hgPx(54),
        data: m.camps.map((p) => ({
          value: p.kg,
          itemStyle: campaignInProgress(p.camp)
            ? {
                color: HG_COLOR_PAST,
                opacity: 0.5,
                borderColor: HG_COLOR_PAST,
                borderType: "dashed",
                borderWidth: 2,
                borderRadius: [4, 4, 0, 0],
              }
            : {
                color: hgCampColor(p.camp, lastCamp),
                borderRadius: [4, 4, 0, 0],
              },
        })),
        label: {
          show: true,
          position: "top",
          fontSize: lab,
          fontWeight: 700,
          color: "#152536",
          align: "center",
          lineHeight: lab + 5,
          rich: {
            up: {
              color: "#0b6b46",
              fontSize: Math.max(9, lab - 2),
              fontWeight: 700,
            },
            down: {
              color: "#a8261c",
              fontSize: Math.max(9, lab - 2),
              fontWeight: 700,
            },
          },
          formatter: (pt) => {
            const g = growth[pt.dataIndex];
            return (
              hgMillions(pt.value) +
              (g == null
                ? ""
                : `\n{${g >= 0 ? "up" : "down"}|${g >= 0 ? "▲" : "▼"}${hgNum(Math.abs(g), 0)} %}`)
            );
          },
        },
      },
    ],
  };
}

// Barras apiladas por variedad (las 6 con más kilos y el resto como «Otras variedades») con el total escrito encima de cada columna.
function hgKgStackedOption(m, base, lab) {
  // Las 6 variedades con más kilos de todo lo que se ve; el resto va junto como «Otras».
  const tot = new Map();
  m.camps.forEach((p) =>
    p.byVar.forEach((kg, v) => tot.set(v, (tot.get(v) || 0) + kg)),
  );
  const top = [...tot.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, HG_VARIETY_COLORS.length)
    .map((x) => x[0]);
  const series = top.map((v, i) => ({
    name: hgVarLabel(v),
    type: "bar",
    stack: "k",
    barMaxWidth: hgPx(54),
    itemStyle: { color: HG_VARIETY_COLORS[i] },
    data: m.camps.map((p) => p.byVar.get(v) || 0),
  }));
  const others = m.camps.map((p) => {
    let s = 0;
    p.byVar.forEach((kg, v) => {
      if (!top.includes(v)) s += kg;
    });
    return s;
  });
  if (others.some((v) => v > 0))
    series.push({
      name: "Otras variedades",
      type: "bar",
      stack: "k",
      barMaxWidth: hgPx(54),
      itemStyle: { color: HG_OTHERS_COLOR },
      data: others,
    });
  // Serie invisible solo para escribir el total encima de cada columna.
  series.push({
    name: "Total",
    type: "line",
    symbol: "none",
    lineStyle: { width: 0 },
    tooltip: { show: false },
    silent: true,
    z: 0,
    data: m.camps.map((p) => p.kg),
    label: {
      show: true,
      position: "top",
      fontSize: lab,
      fontWeight: 700,
      color: "#152536",
      formatter: (pt) => hgMillions(pt.value),
    },
  });
  return {
    ...base,
    legend: {
      top: 0,
      left: "center",
      data: series.filter((s) => s.name !== "Total").map((s) => s.name),
      textStyle: { fontSize: hgPx(13), color: "#26344a" },
      itemWidth: 16,
      itemHeight: 10,
      itemGap: 14,
    },
    tooltip: {
      ...base.tooltip,
      formatter: (ps) => {
        const i = ps[0].dataIndex,
          p = m.camps[i];
        const rowsH = ps
          .filter((q) => q.seriesName !== "Total" && q.value > 0)
          .sort((a, b) => b.value - a.value)
          .map(
            (q) =>
              `${q.marker} ${q.seriesName}: <b>${fmt(q.value)} kg</b> (${hgNum((100 * q.value) / p.kg, 0)} %)`,
          )
          .join("<br>");
        return `<b>Campaña ${p.camp}${campaignInProgress(p.camp) ? " (en curso)" : ""}</b> · ${fmt(p.kg)} kg<br>${rowsH}`;
      },
    },
    series,
  };
}

// Frase de lectura de «Kilos por campaña»: la última campaña completa (frente a la anterior o por variedad) y, si la hay, la campaña en curso.
function hgKgReading(m, stacked) {
  const done = m.camps.filter((p) => !campaignInProgress(p.camp));
  const parts = [];
  const last = done[done.length - 1];
  if (last) {
    const prev = done[done.length - 2];
    const g = prev ? hgGrowth(last.kg, prev.kg) : null;
    const isMax =
      done.length > 1 && last.kg >= Math.max(...done.map((p) => p.kg));
    if (!stacked) {
      parts.push(
        `La campaña ${last.camp} cosechó ${hgNum(last.kg / 1e6, 1)} millones de kg${g != null ? `: ${hgNum(Math.abs(g), 0)} % ${g >= 0 ? "más" : "menos"} que la ${prev.camp} (${hgNum(prev.kg / 1e6, 1)} M)` : ""}${isMax ? ". Es la mayor del histórico" : ""}.`,
      );
    } else {
      const top3 = [...last.byVar.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3);
      if (top3.length > 1 && last.kg > 0) {
        const share = top3.reduce((a, x) => a + x[1], 0) / last.kg;
        const names = top3
          .map((x) => hgVarLabel(x[0]))
          .join(", ")
          .replace(/, ([^,]*)$/, " y $1");
        parts.push(
          last.byVar.size > top3.length
            ? `En la campaña ${last.camp}, ${names} aportaron ${hgNum(100 * share, 0)} % de los kilos.`
            : `En la campaña ${last.camp} los kilos salieron de ${names}.`,
        );
      }
    }
  }
  const cur = m.camps.find((p) => campaignInProgress(p.camp));
  if (cur) {
    const lastIdx = cur.weekly.reduce((a, v, i) => (v > 0 ? i : a), -1);
    parts.push(
      `La campaña ${cur.camp} sigue en marcha: lleva ${fmt(cur.kg)} kg${lastIdx >= 0 ? ` hasta la ${hgWeekText(lastIdx)}` : ""}, por eso su columna es más baja (y punteada).`,
    );
  }
  return parts.join(" ");
}

// ---- Hectáreas y rendimiento --------------------------------------------------------
function hgRenderRend() {
  const y = hgYieldModel();
  const box = $("histRendChart");
  if (box) box.style.height = hgPx(320) + "px";
  if (!y.camps.length) {
    hgEmpty(
      "histRendChart",
      "No hay hectáreas registradas para esta selección.",
    );
    hgSetText("histRendNote", "");
    return;
  }
  const camps = y.camps.map((c) => c.camp);
  const done = y.camps.filter((c) => !c.inProgress && c.tha != null);
  const avg = done.length
    ? done.reduce((a, c) => a + c.kg, 0) /
      1000 /
      done.reduce((a, c) => a + c.ha, 0)
    : null;
  const chart = getChartInstance("histRendChart");
  if (!chart) return;
  const fit = hgFit(chart, camps.length);
  const lab = Math.min(hgPx(13), fit + 1);
  chart.setOption(
    {
      backgroundColor: "transparent",
      animationDurationUpdate: 0,
      grid: { left: 8, right: 8, top: hgPx(54), bottom: 6, containLabel: true },
      legend: {
        top: 0,
        left: "center",
        textStyle: { fontSize: hgPx(13), color: "#26344a" },
        itemWidth: 18,
        itemHeight: 10,
        itemGap: 18,
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        textStyle: { fontSize: hgPx(14) },
        formatter: (ps) => {
          const c = y.camps[ps[0].dataIndex];
          const enCurso = c.inProgress;
          return (
            `<b>Campaña ${c.camp}${enCurso ? " (en curso)" : ""}</b><br>Hectáreas: <b>${fmt(c.ha)} ha</b><br>` +
            (enCurso
              ? "Rendimiento: aún no se compara (la cosecha va a medias)"
              : `Rendimiento: <b>${hgNum(c.tha, 1)} t/ha</b>`) +
            `<br>Kilos: ${fmt(c.kg)} kg`
          );
        },
      },
      xAxis: {
        type: "category",
        data: camps,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "#dbe6e1" } },
        axisLabel: {
          interval: 0,
          formatter: hgCampAxisLabel,
          rich: hgAxisRich(fit),
        },
      },
      yAxis: [
        {
          type: "value",
          name: "Hectáreas",
          nameTextStyle: {
            fontSize: hgPx(12),
            color: "#5b6b66",
            align: "left",
          },
          axisLabel: {
            fontSize: hgPx(12),
            color: "#5b6b66",
            formatter: (v) => fmt(v),
          },
          splitLine: { lineStyle: { color: "#edf1ee" } },
        },
        {
          type: "value",
          name: "t/ha",
          nameTextStyle: {
            fontSize: hgPx(12),
            color: "#0b5a4b",
            align: "right",
          },
          min: 0,
          axisLabel: { fontSize: hgPx(12), color: "#0b5a4b", fontWeight: 700 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Hectáreas cosechadas",
          type: "bar",
          yAxisIndex: 0,
          barMaxWidth: hgPx(46),
          z: 1,
          itemStyle: { color: "#cfdcd6" },
          data: y.camps.map((c) =>
            c.inProgress
              ? {
                  value: c.ha,
                  itemStyle: {
                    color: "#e9efec",
                    borderColor: "#aab4b0",
                    borderType: "dashed",
                    borderWidth: 2,
                  },
                }
              : c.ha,
          ),
          label: {
            show: true,
            position: "insideBottom",
            fontSize: Math.max(9, lab - 2),
            color: "#3b4a45",
            formatter: (pt) => fmt(pt.value),
          },
        },
        {
          name: "Rendimiento (t/ha)",
          type: "line",
          yAxisIndex: 1,
          z: 4,
          symbolSize: hgPx(9),
          lineStyle: { width: 3, color: "#0b5a4b" },
          itemStyle: { color: "#0b5a4b" },
          data: y.camps.map((c) =>
            c.inProgress || c.tha == null ? null : +c.tha.toFixed(2),
          ),
          label: {
            show: true,
            position: "top",
            fontSize: lab,
            fontWeight: 700,
            color: "#0b5a4b",
            formatter: (pt) => (pt.value == null ? "" : hgNum(pt.value, 1)),
          },
          markLine:
            avg == null
              ? undefined
              : {
                  silent: true,
                  symbol: "none",
                  lineStyle: { type: "dashed", color: "#7b8492", width: 1.5 },
                  label: {
                    position: "insideStartTop",
                    fontSize: hgPx(12),
                    color: "#3b4a45",
                    formatter: `promedio ${hgNum(avg, 1)} t/ha`,
                  },
                  data: [{ yAxis: avg }],
                },
        },
      ],
    },
    true,
  );
  chart.resize();

  // Frase de lectura: qué explica el cambio de kilos entre la penúltima y la última campaña completa.
  const parts = [];
  const a = done[done.length - 2],
    b = done[done.length - 1];
  if (a && b) {
    const dHa = hgGrowth(b.ha, a.ha),
      dT = hgGrowth(b.tha, a.tha),
      dKg = hgGrowth(b.kg, a.kg);
    const word = (p, up, down) =>
      Math.abs(p) < 1
        ? "casi igual"
        : `${hgNum(Math.abs(p), 0)} % ${p > 0 ? up : down}`;
    parts.push(
      `De la ${a.camp} a la ${b.camp} los kilos cambiaron ${hgSigned(dKg)}: las hectáreas, ${word(dHa, "más", "menos")} (${fmt(a.ha)} → ${fmt(b.ha)} ha), y el rendimiento, ${word(dT, "más", "menos")} (${hgNum(a.tha, 1)} → ${hgNum(b.tha, 1)} t/ha).`,
    );
  }
  if (y.camps.some((c) => c.inProgress))
    parts.push(
      `La campaña ${y.camps.find((c) => c.inProgress).camp} no tiene rendimiento todavía: su cosecha va a medias.`,
    );
  hgSetText("histRendNote", parts.join(" "));
}

// ---- Rendimiento por variedad -----------------------------------------------------------
function hgRenderVar() {
  const y = hgYieldModel();
  const sel = $("histVarCamp");
  const done = y.camps.filter((c) => !c.inProgress && c.tha != null);
  if (sel) {
    const old = HG_UI.varCamp;
    sel.innerHTML = [...done]
      .reverse()
      .map((c) => `<option>${c.camp}</option>`)
      .join("");
    HG_UI.varCamp = done.some((c) => c.camp === old)
      ? old
      : done.length
        ? done[done.length - 1].camp
        : "";
    sel.value = HG_UI.varCamp;
  }
  const box = $("histVarChart");
  const camp = HG_UI.varCamp;
  const c = done.find((x) => x.camp === camp);
  const rowsAll = c
    ? [...y.byCV.values()].filter((v) => v.camp === camp && v.ha > 0)
    : [];
  const rowsV = rowsAll
    .filter((v) => v.ha >= HG_MIN_HA)
    .map((v) => ({ ...v, tha: v.kg / 1000 / v.ha }))
    .sort((p, q) => q.tha - p.tha);
  if (box)
    box.style.height =
      Math.max(hgPx(220), rowsV.length * hgPx(42) + hgPx(70)) + "px";
  if (!c || !rowsV.length) {
    hgEmpty(
      "histVarChart",
      c
        ? "Ninguna variedad llega a las hectáreas mínimas."
        : "No hay una campaña completa con hectáreas registradas.",
    );
    hgSetText("histVarNote", "");
    return;
  }
  const avg = c.tha;
  const chart = getChartInstance("histVarChart");
  if (!chart) return;
  chart.setOption(
    {
      backgroundColor: "transparent",
      animationDurationUpdate: 0,
      grid: {
        left: 8,
        right: hgPx(96),
        top: hgPx(26),
        bottom: 6,
        containLabel: true,
      },
      tooltip: {
        trigger: "item",
        textStyle: { fontSize: hgPx(14) },
        formatter: (p) => {
          const v = rowsV[p.dataIndex];
          const d = hgGrowth(v.tha, avg);
          return `<b>${hgVarLabel(v.variety)}</b> · campaña ${camp}<br>Rendimiento: <b>${hgNum(v.tha, 1)} t/ha</b> (${d >= 0 ? "+" : "−"}${hgNum(Math.abs(d), 0)} % frente al promedio de la campaña)<br>${fmt(v.ha)} ha · ${fmt(v.kg)} kg`;
        },
      },
      xAxis: {
        type: "value",
        min: 0,
        axisLabel: { fontSize: hgPx(12), color: "#3b4a45" },
        splitLine: { lineStyle: { color: "#edf1ee" } },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: rowsV.map((v) => hgVarLabel(v.variety)),
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: { fontSize: hgPx(14), color: "#152536", fontWeight: 700 },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: hgPx(28),
          data: rowsV.map((v) => ({
            value: +v.tha.toFixed(2),
            itemStyle: {
              color: HG_VARIETY_COLORS[0],
              borderRadius: [0, 4, 4, 0],
            },
          })),
          label: {
            show: true,
            position: "right",
            fontSize: hgPx(13),
            fontWeight: 700,
            color: "#152536",
            formatter: (pt) => `${hgNum(pt.value, 1)} t/ha`,
          },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { type: "dashed", color: "#152536", width: 1.5 },
            label: {
              position: "end",
              fontSize: hgPx(12),
              color: "#152536",
              formatter: `promedio ${hgNum(avg, 1)}`,
            },
            data: [{ xAxis: avg }],
          },
        },
      ],
    },
    true,
  );
  chart.resize();

  const best = rowsV[0],
    worst = rowsV[rowsV.length - 1];
  const hidden = rowsAll.length - rowsV.length;
  hgSetText(
    "histVarNote",
    `En la campaña ${camp} el promedio fue ${hgNum(avg, 1)} t/ha. ${hgVarLabel(best.variety)} rindió más (${hgNum(best.tha, 1)} t/ha)` +
      (rowsV.length > 1
        ? ` y ${hgVarLabel(worst.variety)} menos (${hgNum(worst.tha, 1)} t/ha)`
        : "") +
      "." +
      (hidden > 0
        ? ` No se muestran ${hidden} variedad${hidden === 1 ? "" : "es"} con menos de ${HG_MIN_HA} hectáreas.`
        : ""),
  );
}

// ---- Pico de la cosecha ------------------------------------------------------------------
function hgRenderPeak() {
  const m = hgHistoryModel();
  const box = $("histPeakChart");
  if (box) box.style.height = hgPx(320) + "px";
  const stats = hgCompleteTimingStats(m);
  if (!stats.length) {
    hgEmpty(
      "histPeakChart",
      "No hay histórico semanal en la base para ver el pico de cada campaña.",
    );
    hgSetText("histPeakNote", "");
    return;
  }
  const lastCamp = stats[stats.length - 1].p.camp;
  const chart = getChartInstance("histPeakChart");
  if (!chart) return;
  const fit = hgFit(chart, stats.length);
  const lab = Math.min(hgPx(13), fit + 1);
  chart.setOption(
    {
      backgroundColor: "transparent",
      animationDurationUpdate: 0,
      grid: { left: 8, right: 8, top: hgPx(44), bottom: 6, containLabel: true },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        textStyle: { fontSize: hgPx(14) },
        formatter: (ps) => {
          const x = stats[ps[0].dataIndex];
          return (
            `<b>Campaña ${x.p.camp}</b><br>Semana más alta: ${hgWeekText(x.s.order[x.s.peakPos])}<br><b>${fmt(x.s.peakKg)} kg</b> (${hgNum(100 * x.s.peakShare, 1)} % de la campaña)<br>` +
            `Las 4 semanas más altas juntas: ${hgNum(100 * x.s.top4Share, 0)} % de la campaña`
          );
        },
      },
      xAxis: {
        type: "category",
        data: stats.map((x) => x.p.camp),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "#dbe6e1" } },
        axisLabel: {
          interval: 0,
          formatter: hgCampAxisLabel,
          rich: hgAxisRich(fit),
        },
      },
      yAxis: {
        type: "value",
        name: "miles de kg",
        nameTextStyle: { fontSize: hgPx(12), color: "#5b6b66", align: "left" },
        axisLabel: {
          fontSize: hgPx(12),
          color: "#3b4a45",
          formatter: (v) => hgNum(v / 1000, 0),
        },
        splitLine: { lineStyle: { color: "#edf1ee" } },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: hgPx(46),
          data: stats.map((x) => ({
            value: x.s.peakKg,
            itemStyle: {
              color: hgCampColor(x.p.camp, lastCamp),
              borderRadius: [4, 4, 0, 0],
            },
          })),
          label: {
            show: true,
            position: "top",
            fontSize: lab,
            fontWeight: 700,
            color: "#152536",
            formatter: (pt) => hgNum(pt.value / 1000, 0),
          },
        },
      ],
    },
    true,
  );
  chart.resize();

  const last = stats[stats.length - 1];
  const hist = stats.slice(0, -1);
  const maxKg = Math.max(...stats.map((x) => x.s.peakKg));
  hgSetText(
    "histPeakNote",
    `En la campaña ${last.p.camp} la semana más alta fue la ${hgWeekText(last.s.order[last.s.peakPos])}: ${fmt(last.s.peakKg)} kg, ${hgNum(100 * last.s.peakShare, 1)} % de toda la campaña.` +
      (last.s.peakKg >= maxKg && hist.length
        ? " Es el mayor pico del histórico: es lo que más exige a la cosecha, el empaque y el transporte en una sola semana."
        : "") +
      ` Las 4 semanas más altas juntas fueron ${hgNum(100 * last.s.top4Share, 0)} % de la campaña.`,
  );
}

// ---- todo junto ---------------------------------------------------------------------------
function hgRenderAll() {
  hgSyncSegs();
  hgRenderKg();
  hgRenderRend();
  hgRenderVar();
  hgRenderPeak();
}

function hgSyncSegs() {
  document.querySelectorAll("[data-hgseg]").forEach((seg) => {
    const group = seg.dataset.hgseg;
    seg.querySelectorAll("[data-v]").forEach((b) => {
      const on = b.dataset.v === HG_UI[group];
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  });
  // En «¿Cuándo se cosecha?» los botones de campaña no mandan (se muestran todas las campañas completas).
  const timing = HG_UI.time === "timing";
  ["campaignChips", "campaignChipsHelp"].forEach((id) => {
    const el = $(id);
    if (el) el.style.display = timing ? "none" : "";
  });
  const help = $("histTimeHelp");
  if (help) {
    help.textContent = {
      week: "Cada línea es una campaña. Cuanto más alta está la línea, más kilos se cosecharon esa semana.",
      accum:
        "Cada línea es una campaña, de 0 % a 100 % de lo cosechado. Cuanto antes sube la línea, más temprano se cosechó.",
      timing:
        "Cada barra va desde que se cosechó el primer 10 % hasta el 90 %; el rombo marca la mitad. Barra más a la izquierda = campaña más temprana.",
    }[HG_UI.time];
  }
  const kgHelp = $("histKgHelp");
  if (kgHelp) {
    kgHelp.textContent =
      HG_UI.kg === "variety"
        ? "Cada columna es una campaña, partida por variedad: se ve cuánto aportó cada una. Arriba va el total."
        : "Cada columna es una campaña. Arriba van los kilos y cuánto cambió frente a la campaña anterior (▲ subió, ▼ bajó).";
  }
  const unit = $("histUnitLabel");
  if (unit && timing)
    unit.textContent =
      "Semana en que se llega al 10 %, 50 % y 90 % de la campaña";
}

function initHistoricoGraficos() {
  document.querySelectorAll("[data-hgseg]").forEach((seg) => {
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("[data-v]");
      if (!b) return;
      const group = seg.dataset.hgseg;
      if (
        !HG_VIEWS[group].includes(b.dataset.v) ||
        HG_UI[group] === b.dataset.v
      )
        return;
      HG_UI[group] = b.dataset.v;
      hgSaveUi();
      if (group === "time") renderHistoryChart();
      else hgRenderKg();
      hgSyncSegs();
    });
  });
  const sel = $("histVarCamp");
  if (sel)
    sel.addEventListener("change", () => {
      HG_UI.varCamp = sel.value;
      hgRenderVar();
    });
}

// CÓDIGO QUE ANTES VIVÍA EN app.js y solo usa este bloque (resumen de productividad, gráfico de curvas por semana, campaña en curso).
// Este archivo se carga bajo demanda (loadHistoricoGraficos en app.js), así que todo esto tampoco pesa mientras el bloque está oculto.
// Preferir el histórico real (state.historyProductivity, del archivo de "Histórico de
// cosecha") sobre el presupuesto (DATA.histProductivity, vía productivityRows()) cuando el
// primero trae datos: el presupuesto normalmente solo trae 1-2 campañas de proyección, así que
// "mejor/peor/rango" ahí casi siempre da el mismo valor repetido (no hay nada que comparar). Con
// varios años reales (ej. 11 campañas de BI_Cosecha2.xlsx) esos 4 números sí dicen algo.
function productivitySummaryRows() {
  const fromLedger = historyFiltered(
    historyEnriched().ledger,
    (r) => r.t_ha != null,
  );
  if (fromLedger.length) return { rows: fromLedger, source: "histórico" };
  return {
    rows: productivityRows().filter((r) => r.t_ha != null),
    source: "presupuesto",
  };
}

// Campaña que todavía no termina (la real de hoy): su histórico llega solo hasta la semana de hoy,
// así que NO se compara como si estuviera completa (ni en promedios, ni en totales, ni en "mejor/peor").
function campaignInProgress(c) {
  return String(c) === currentCampaignLabel();
}

const MONTH_FULL_ES = {
  Ene: "enero",
  Feb: "febrero",
  Mar: "marzo",
  Abr: "abril",
  May: "mayo",
  Jun: "junio",
  Jul: "julio",
  Ago: "agosto",
  Sep: "septiembre",
  Oct: "octubre",
  Nov: "noviembre",
  Dic: "diciembre",
};
const monthFull = (m) => MONTH_FULL_ES[m] || m;

// "¿Cuánto rinde cada hectárea?" — textos en palabras simples (nada de "t/ha" suelto), letra grande,
// y sin la campaña en curso, que arrastraría el promedio hacia abajo (su cosecha va a medias).
// El rendimiento de una campaña es kg ÷ hectáreas de TODOS sus bloques (como el ACUMULADO de la matriz y el gráfico de
// hectáreas y rendimiento), no el promedio de los t/ha de cada bloque: un bloque de media hectárea no pesa como uno de 50.
function renderProductivitySummary() {
  const el = $("productivitySummary");
  const y = hgYieldModel();
  const withTha = y.camps.filter((c) => c.tha != null);
  const a = withTha.filter((c) => !c.inProgress);
  const excluded =
    y.source === "histórico" && a.length < withTha.length
      ? currentCampaignLabel()
      : null;

  if (!a.length) {
    if (el)
      el.innerHTML =
        '<p class="reading">No hay productividad histórica para esta selección.</p>';
    return;
  }

  const best = [...a].sort((x, z) => z.tha - x.tha)[0];
  const worst = [...a].sort((x, z) => x.tha - z.tha)[0];
  const overall =
    a.reduce((s2, c) => s2 + c.kg, 0) /
    1000 /
    a.reduce((s2, c) => s2 + c.ha, 0);
  const n = a.length;
  const unit = "<em>toneladas por hectárea</em>";

  if (el) {
    el.innerHTML = `
      <div class="summary-item"><small>Rendimiento promedio</small><strong>${f1(overall)} ${unit}</strong></div>
      <div class="summary-item good"><small>▲ Mejor campaña</small><strong>${best.camp} · ${f1(best.tha)} ${unit}</strong></div>
      <div class="summary-item low"><small>▼ Campaña más baja</small><strong>${worst.camp} · ${f1(worst.tha)} ${unit}</strong></div>
      <p class="reading">Calculado con ${n} campaña${n === 1 ? "" : "s"} ${y.source === "histórico" ? "completas del histórico" : "del presupuesto"}: kilos ÷ hectáreas de todos los bloques.${excluded ? ` No incluye la campaña ${excluded}: todavía no termina.` : ""}${n < 3 ? ' Con tan pocas campañas, "mejor" y "más baja" dicen poco todavía.' : ""}</p>
    `;
  }
}

function renderHistoryChart() {
  // Tercera vista, «¿Cuándo se cosecha?»: otro dibujo (barras por campaña), vive en historicoGraficos.js.
  if (HG_UI.time === "timing") {
    hgRenderTiming();
    return;
  }
  const accum = HG_UI.time === "accum";
  const byCamp = hgKgByWeek();
  let ordered = Object.entries(byCamp).sort(
    (a, b) => campaignOrder(a[0]) - campaignOrder(b[0]),
  );

  // Eje de semanas de corrido, de donde empieza la cosecha a donde termina (cruzando el cambio de
  // año), como el Excel: la ventana cubre todas las campañas a la vista. Va ANTES del acumulado:
  // el % acumulado se suma en este orden, así empieza en 0 % y termina en 100 %.
  const ax = weekAxis(weekWindow(ordered.map(([, y]) => y)), null);
  // Cada punto se llama "Semana 38 · Sep" (se ve en el globo al pasar el mouse); en el eje solo se
  // escribe el MES, donde empieza cada mes — la gente piensa en meses, no en números de semana.
  const x = ax.labels.map((l) => {
    const [sw, mo] = l.split("\n");
    return `Semana ${sw.replace("S", "")} · ${mo}`;
  });
  ordered = ordered.map(([c, y]) => [c, ax.rot(y)]);
  const raw = ordered.map(([c, y]) => [c, y.slice()]); // kg por semana, sin acumular (frase de lectura)
  const spans = ordered.map(([, y]) => {
    const t = trimZeroEnds(y);
    return t.map((v) => v != null);
  }); // semanas con dato de cada campaña
  if ($("histWeekRange")) {
    $("histWeekRange").textContent = ax.win.empty
      ? "—"
      : `De ${monthFull(months[ax.win.idx[0]])} a ${monthFull(months[ax.win.idx[ax.win.len - 1]])}${ax.breakAt ? " (sigue en el año siguiente)" : ""}`;
  }
  if (accum) ordered = ordered.map(([c, y]) => [c, hgCumulativePct(y)]);
  if ($("histUnitLabel"))
    $("histUnitLabel").textContent = accum
      ? "Avance de la campaña (%)"
      : "Kilos cosechados por semana (kg)";
  const tr = hgHistorySeries(ordered, spans, x);

  renderDynamicChart("histChart", {
    xBold: true,
    type: "line",
    categories: x,
    breakAt: ax.breakAt ? x[ax.labels.indexOf(ax.breakAt)] : null,
    series: tr,
    unit: accum ? "%" : "kg",
    decimals: accum ? 1 : 0,
    legendPos: "top",
    readable: true,
    xLabelInterval: 0,
    xLabelFormatter: (v, k) =>
      k === 0 || hgMonthOf(x[k - 1]) !== hgMonthOf(v) ? hgMonthOf(v) : "",
    emptyText: tr.length
      ? null
      : "No hay histórico semanal en la base para mostrar curvas de referencia",
  });
  hgHistoryReading(ordered, raw, spans, x);
}

// El mes de un punto del eje ("Semana 38 · Sep" -> "Sep").
function hgMonthOf(v) {
  return String(v).split("· ")[1] || "";
}

// Kilos por semana (52 posiciones) de cada campaña activa del historial filtrado.
function hgKgByWeek() {
  const by = {};
  filteredHistory()
    .filter((r) => state.activeCampaigns.has(r.campaign) && r.week !== null)
    .forEach((r) => {
      const k = r.campaign;
      if (!by[k]) by[k] = Array(52).fill(0);
      const i = campaignWeekToIndex(r.week);
      if (i === null || i < 0 || i >= 52) return;
      by[k][i] += r.kg || 0;
    });
  return by;
}

// Avance acumulado en % de una campaña (de 0 % a 100 %).
function hgCumulativePct(y) {
  const total = y.reduce((a, b) => a + b, 0);
  let running = 0;
  return y.map((v) => {
    running += v;
    return total ? (running / total) * 100 : 0;
  });
}

// Una línea por campaña (la en curso va punteada y con su nombre: su línea se corta en la última semana con dato) y el promedio de las completas.
function hgHistorySeries(ordered, spans, x) {
  const colorMap = campaignColorMap([...state.activeCampaigns]);
  const tr = ordered.map(([c, y], i) => {
    const enCurso = campaignInProgress(c);
    return {
      name: enCurso ? `${c} (en curso)` : c,
      data: y.map((v, k) => (spans[i][k] ? v : null)),
      color: colorMap[c],
      dash: enCurso ? "dash" : "solid",
      width: 3,
      markers: false,
    };
  });

  // El promedio usa solo campañas COMPLETAS: la que está en curso lo arrastraría hacia abajo.
  const complete = ordered.filter(([c]) => !campaignInProgress(c));
  if (complete.length > 1) {
    const avg = Array(x.length)
      .fill(0)
      .map(
        (_, k) =>
          complete.reduce((s2, z) => s2 + (z[1][k] || 0), 0) / complete.length,
      );
    tr.push({
      name: "Promedio de las campañas completas",
      data: avg,
      color: "#555",
      dash: "dot",
      width: 2.5,
      markers: false,
    });
  }
  return tr;
}

// Frase de lectura (en palabras): lo que el gráfico dice, sin tener que adivinarlo.
function hgHistoryReading(ordered, raw, spans, x) {
  const weekText = (k) =>
    `semana ${x[k].split(" · ")[0].replace("Semana ", "")} (${monthFull(hgMonthOf(x[k]))})`;
  const lastByCamp = {};
  ordered.forEach(([c], i) => {
    const lastIdx = spans[i].lastIndexOf(true);
    if (lastIdx >= 0) lastByCamp[c] = weekText(lastIdx);
  });
  const reading = $("histReading");
  if (reading) {
    const parts = [];
    const finished = raw.filter(([c]) => !campaignInProgress(c));
    if (finished.length) {
      const [c, y] = finished[finished.length - 1];
      const total = y.reduce((a, b) => a + b, 0);
      const pk = Math.max(...y);
      if (total > 0)
        parts.push(
          `La campaña ${c} tuvo su semana más alta en la ${weekText(y.indexOf(pk))}: ${fmt(pk)} kg. En toda la campaña se cosecharon ${fmt(total)} kg.`,
        );
    }
    const cur = raw.find(([c]) => campaignInProgress(c));
    if (cur && lastByCamp[cur[0]]) {
      parts.push(
        `La campaña ${cur[0]} sigue en marcha: hasta la ${lastByCamp[cur[0]]} lleva ${fmt(cur[1].reduce((a, b) => a + b, 0))} kg.`,
      );
    }
    reading.textContent = parts.join(" ");
    reading.style.display = parts.length ? "" : "none";
  }
}

// Bloque completo de gráficos de campaña: chips de campaña, curvas por semana, los cinco gráficos de análisis y el resumen de productividad.
// Lo llama renderHistory (app.js) una vez cargado este archivo.
function hgRenderBlock() {
  const h = filteredHistory();
  const camps = uniq(h.map((r) => r.campaign)).sort(
    (a, b) => campaignOrder(b) - campaignOrder(a),
  );
  if (!state.activeCampaigns.size) {
    // Pocas líneas para leer sin esfuerzo: la campaña más reciente (la en curso, si hay) y las dos anteriores.
    camps.slice(0, 3).forEach((c) => state.activeCampaigns.add(c));
  }

  if ($("campaignChips")) {
    // Con varios años de histórico real (ej. BI_Cosecha2.xlsx trae 11 campañas), marcar cuáles
    // fueron Niño/Niña ayuda a leer por qué una curva se ve más adelantada/atrasada o más baja
    // que las demás, sin tener que adivinarlo mirando solo la forma.
    // De menor a mayor (la más antigua primero); `camps` sigue de mayor a menor solo para elegir
    // las 4 más recientes como selección inicial (arriba).
    // Cada chip activo lleva el color de su línea (así hace de leyenda); el año de clima extremo y la
    // campaña en curso se dicen con palabras, no con emojis ni solo al pasar el mouse.
    const chipColors = campaignColorMap([...state.activeCampaigns]);
    $("campaignChips").innerHTML = [...camps]
      .reverse()
      .map((c) => {
        const on = state.activeCampaigns.has(c);
        const fen = FENOMENO[c]
          ? FENOMENO[c].includes("NIÑA")
            ? "La Niña"
            : "El Niño"
          : "";
        return `
      <button type="button" class="chip${on ? " active" : ""}${fen ? " chip-fenomeno" : ""}" data-camp="${c}" aria-pressed="${on}"${fen ? ` title="Año de ${fen}: clima extremo que cambia la cosecha"` : ""}>${on ? `<span class="chip-dot" style="background:${chipColors[c]}"></span>` : ""}${c}${campaignInProgress(c) ? '<span class="chip-tag">en curso</span>' : ""}${fen ? `<span class="chip-tag">${fen}</span>` : ""}</button>
    `;
      })
      .join("");
    const help = $("campaignChipsHelp");
    if (help) {
      const bits = ["Marca o desmarca las campañas que quieres ver."];
      if (camps.some((c) => campaignInProgress(c)))
        bits.push('"En curso" es la campaña de este año: todavía no termina.');
      if (camps.some((c) => FENOMENO[c]))
        bits.push(
          '"El Niño" y "La Niña" son años de clima extremo que cambian la cosecha.',
        );
      help.textContent = bits.join(" ");
    }
    $("campaignChips")
      .querySelectorAll("[data-camp]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const c = btn.dataset.camp;
          if (state.activeCampaigns.has(c)) state.activeCampaigns.delete(c);
          else state.activeCampaigns.add(c);
          renderHistory();
        });
      });
  }
  renderHistoryChart();
  hgRenderAll();
  renderProductivitySummary();
}
