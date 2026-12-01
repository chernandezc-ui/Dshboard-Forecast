// PANTALLA «GANTT DE PODA» SUELTA (hoy oculta del menú) — tabla, calendario, chips de escenarios, exportar PNG
// NO está en el arranque: app.js lo descarga la primera vez que se muestra la pantalla (loadGanttPantalla) y llama a initGanttPantalla().
// El Gantt editable de la pestaña «Escenarios» no depende de este archivo: su modelo, su gráfico y su edición viven en gantt.js.
// Para volver a mostrar la pantalla: quitar `hidden` del botón data-page="gantt" en index.html.
// Orden aquí: pantalla (renderGantt, tabla, chips, PNG), arranque y, al final, la vista Calendario.

function ganttPageActive() {
  const p = $("page-gantt");
  return !!p && p.classList.contains("active");
}

// Por defecto: la campaña real de hoy y sus dos vecinas (anterior y siguiente) — igual que el
// Excel, que muestra 3 podas seguidas por módulo. Solo se fija una vez por presupuesto cargado.
function ganttEnsureDefaults() {
  if (GANTT_UI.inited || !rows.length) return;
  GANTT_UI.inited = true;
  const camps = uniq(rows.map((r) => r.campaign)).sort(
    (a, b) => campaignOrder(a) - campaignOrder(b),
  );
  const cur = closestAvailableCampaign(camps, currentCampaignLabel());
  const i = camps.indexOf(cur);
  if (i < 0) return;
  [camps[i - 1], camps[i], camps[i + 1]]
    .filter(Boolean)
    .forEach((c) => getFilterValue("gCampaign").add(c));
}

// Campaña / Empresa / Sector / Módulo / Variedad / Breeder / Condición / Ingeniero en cascada
// cruzada (cada filtro muestra lo que existe con lo elegido en los demás), con el mismo motor de
// casillas del resto del dashboard.
function ganttFillFilters() {
  cascadeFilters(GANTT_FILTER_FIELDS, rows);
}

// Se llama desde applyDataset (app.js): presupuesto nuevo -> filtros y campañas por defecto de nuevo.
function ganttOnDataset() {
  GANTT_UI.inited = false;
  GANTT_FILTER_FIELDS.forEach((f) => getFilterValue(f.id).clear());
  if (typeof gcalOnDataset === "function") gcalOnDataset();
  if (ganttPageActive()) renderGantt();
}

// VISTA DE TABLA (HTML estilo Excel)
function ganttRenderTable(model) {
  const { posList, items } = model;
  const monthsRow = ganttMonthGroups(posList)
    .map(
      (g) =>
        `<th colspan="${g.to - g.from + 1}" class="g-month">${g.name}</th>`,
    )
    .join("");
  const weeksRow = posList
    .map((p) => `<th class="g-week">${ganttWeekAt(p)}</th>`)
    .join("");
  $("ganttHead").innerHTML = `<tr>
      <th rowspan="2" class="g-s1">Empresa</th><th rowspan="2" class="g-s2">Módulo</th>
      <th rowspan="2" class="g-s3">Variedad</th><th rowspan="2" class="g-s4">Campaña</th>
      <th rowspan="2" class="g-info">Condición</th><th rowspan="2" class="g-info">ha</th>${monthsRow}
    </tr><tr>${weeksRow}</tr>`;

  let html = "";
  items.forEach((it) => {
    if (it.kind === "base") {
      const cells = posList
        .map((_, i) => {
          const s = (it.segs || []).find((g) => i >= g.col && i <= g.colEnd);
          return s
            ? `<td class="g-cell g-poda" style="background:${it.color}" title="${escapeHtml(s.tip)}"></td>`
            : '<td class="g-cell"></td>';
        })
        .join("");
      html += `<tr class="${it.first ? "g-first" : ""}">
        <td class="g-s1">${it.first ? escapeHtml(it.company) : ""}</td>
        <td class="g-s2">${it.first ? escapeHtml(it.module) : ""}</td>
        <td class="g-s3">${it.first ? escapeHtml(it.variety) : ""}</td>
        <td class="g-s4"><span class="g-dot" style="background:${it.color}"></span>${escapeHtml(it.campaign)}</td>
        <td class="g-info">${escapeHtml(it.condition)}</td>
        <td class="g-info">${it.ha}</td>${cells}</tr>`;
    } else {
      const cells = posList
        .map((_, i) =>
          i === it.col
            ? `<td class="g-cell g-poda g-scen" style="background:${it.color}" title="${escapeHtml(it.tip)}">${it.text}</td>`
            : '<td class="g-cell"></td>',
        )
        .join("");
      html += `<tr class="g-sub">
        <td class="g-s1"></td><td class="g-s2"></td><td class="g-s3"></td>
        <td class="g-s4" title="${escapeHtml(it.name)}"><span class="g-arrow">↳</span><span class="g-dot" style="background:${it.color}"></span>${escapeHtml(it.name)}</td>
        <td class="g-info"></td><td class="g-info"></td>${cells}</tr>`;
    }
  });
  $("ganttBody").innerHTML =
    html ||
    `<tr><td colspan="${6 + posList.length}" class="g-empty">No hay bloques para esta selección.</td></tr>`;
}

// Exporta TODAS las filas (no solo las visibles) como imagen PNG: se amplía el gráfico, se ve
// completo, se descarga y se restaura la vista de antes.
function ganttExportPng() {
  const chart = CHART_INSTANCES.ganttChart;
  const el = $("ganttChart");
  const model = GANTT_UI.model;
  if (
    !chart ||
    !el ||
    ganttView() !== "chart" ||
    !model ||
    !model.items.length
  ) {
    showToast('Cambia a la vista "Gráfico" para descargar la imagen.', "warn");
    return;
  }
  const lay = ganttLayout(false);
  el.style.height = `${lay.headerH + model.items.length * lay.rowH + 16}px`;
  chart.resize();
  chart.setOption(ganttChartOption(model, { start: 0, end: 100 }), true);
  const url = chart.getDataURL({
    type: "png",
    pixelRatio: 2,
    backgroundColor: "#fff",
  });
  renderGantt(); // vuelve a la vista de siempre (altura, zoom y filas visibles)
  const d = new Date(),
    p = (n) => String(n).padStart(2, "0");
  const a = document.createElement("a");
  a.href = url;
  a.download = `Gantt_Poda_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.png`;
  a.click();
}

// PANTALLA
function renderGantt() {
  const main = $("ganttMain");
  const empty = $("ganttEmpty");
  if (!main || !empty) return;
  if (!rows.length) {
    empty.style.display = "";
    empty.className = "status warn";
    empty.textContent =
      'Sin presupuesto cargado. Se lee del servidor: pulsa «Recargar» en "Carga de Datos" para ver el Gantt de poda.';
    main.style.display = "none";
    return;
  }
  empty.style.display = "none";
  main.style.display = "";

  ganttEnsureDefaults();
  ganttFillFilters();

  const rs = filterRows(rows, GANTT_FILTER_FIELDS);
  const model = ganttBuildModel(rs);
  GANTT_UI.model = model;
  const { camps, color, series, movedBy, sinPoda } = model;

  // Vista activa: se dibuja solo la que se ve (un gráfico en un contenedor oculto mediría 0 px).
  const view = ganttView();
  $("ganttTableWrap").style.display = view === "table" ? "" : "none";
  $("ganttViewChart").classList.toggle("on", view === "chart");
  $("ganttViewTable").classList.toggle("on", view === "table");
  $("ganttViewCal")?.classList.toggle("on", view === "calendar");
  $("ganttExport").style.display = view === "chart" ? "" : "none";
  if ($("ganttCal"))
    $("ganttCal").style.display = view === "calendar" ? "" : "none";
  $("ganttLegend").style.display = view === "calendar" ? "none" : "";
  if (view === "table") {
    $("ganttChart").style.display = "none";
    $("ganttChartEmpty").style.display = "none";
    ganttRenderTable(model);
  } else if (view === "calendar") {
    $("ganttChart").style.display = "none";
    $("ganttChartEmpty").style.display = "none";
    gcalRender(rs);
  } else {
    ganttRenderChart(model);
  }

  // Leyenda: color por campaña + cómo se ve la poda de un escenario.
  $("ganttLegend").innerHTML =
    camps
      .map(
        (c) =>
          `<span class="g-key"><span class="g-swatch" style="background:${color[c]}"></span>Poda ${escapeHtml(c)}</span>`,
      )
      .join("") +
    '<span class="g-key"><span class="g-arrow">↳</span>fila de un escenario: su poda, con +3 / −2 = semanas que movió respecto a la base</span>';

  // Resumen y avisos (nunca se oculta lo que no se pudo dibujar).
  const sel = GANTT_FILTER_FIELDS.map((f) => [...getFilterValue(f.id)])
    .filter((s) => s.length)
    .map((s) => s.join(", "));
  $("ganttTag").textContent =
    `${model.nBlocks} bloque${model.nBlocks === 1 ? "" : "s"} · ${model.nRows} fila${model.nRows === 1 ? "" : "s"}${sel.length ? " · " + sel.join(" · ") : ""}`;

  const notes = [];
  if (!series.length) {
    notes.push({
      cls: "info",
      text: state.scenarios.length
        ? "Marca arriba uno de tus escenarios guardados para ver su poda aquí (o mueve una poda en Escenarios para ver el escenario actual). Ahora se muestra solo la poda base del presupuesto."
        : "Aún no hay escenarios: se muestra la poda base del presupuesto. Mueve una poda en Escenarios, o guarda un escenario, y aparecerá aquí.",
    });
  }
  series.forEach((sr) => {
    const n = movedBy[sr.id];
    notes.push({
      cls: n ? "info" : "warn",
      text: n
        ? `«${escapeHtml(sr.name)}»: mueve la poda en ${n} fila${n === 1 ? "" : "s"} de las que se ven con estos filtros.`
        : `«${escapeHtml(sr.name)}» no mueve ninguna poda de las filas que se ven con estos filtros (puede que solo cambie el kg/planta, o que mueva otras campañas o módulos: revisa los filtros).`,
    });
  });
  if (sinPoda.length) {
    notes.push({
      cls: "warn",
      text: `${sinPoda.length} fila${sinPoda.length === 1 ? "" : "s"} sin semana de poda en "Programacion" — no se pueden dibujar: ${sinPoda.slice(0, 3).map(escapeHtml).join(" · ")}${sinPoda.length > 3 ? " …" : ""}.`,
    });
  }
  ganttRenderChips();
  $("ganttNotes").innerHTML = notes
    .map(
      (n) =>
        `<div class="note ${n.cls}" style="margin-bottom:8px">${n.text}</div>`,
    )
    .join("");
}

// Casillas de los escenarios guardados: marcan/desmarcan el MISMO conjunto (state.compare) que
// usan Escenarios y Wish List, con el mismo tope — se repinta Escenarios para que no quede desfasado.
function ganttRenderChips() {
  const el = $("ganttChips");
  if (!el) return;
  if (!state.scenarios.length) {
    el.innerHTML =
      '<span class="note" style="padding:5px 8px">Aún no hay escenarios guardados — guárdalos en "Escenarios" para verlos aquí.</span>';
    return;
  }
  el.innerHTML = state.scenarios
    .map((s) => {
      const on = state.compare.has(s.id);
      const color = s.color || EVERGREEN_PALETTE[1];
      return `<label class="wish-chip${on ? " on" : ""}" title="Marcar para ver su poda en el Gantt (el mismo conjunto que en Escenarios)"><input type="checkbox" data-gscen="${escapeHtml(s.id)}" ${on ? "checked" : ""}><span class="scenario-dot" style="background:${color}"></span>${escapeHtml(s.name)}</label>`;
    })
    .join("");
}

// Botones, filtros y redibujo de la pantalla suelta; lo llama loadGanttPantalla (app.js) cuando termina de cargar este archivo.
function initGanttPantalla() {
  GANTT_FILTER_FIELDS.forEach((f) =>
    $(f.id)?.addEventListener("change", renderGantt),
  );
  $("ganttChips")?.addEventListener("change", (e) => {
    const input = e.target.closest("[data-gscen]");
    if (!input) return;
    const id = input.dataset.gscen;
    if (input.checked) {
      if (state.compare.size >= SCENARIO_COMPARE_LIMIT) {
        input.checked = false;
        showToast(
          `Ya tienes ${SCENARIO_COMPARE_LIMIT} escenarios comparándose a la vez — desmarca uno para agregar otro.`,
          "warn",
        );
        return;
      }
      state.compare.add(id);
    } else {
      state.compare.delete(id);
    }
    renderScenarios();
    renderSim();
    renderGantt();
  });
  $("ganttViewChart")?.addEventListener("click", () => {
    GANTT_UI.view = "chart";
    renderGantt();
  });
  $("ganttViewTable")?.addEventListener("click", () => {
    GANTT_UI.view = "table";
    renderGantt();
  });
  $("ganttViewCal")?.addEventListener("click", () => {
    GANTT_UI.view = "calendar";
    renderGantt();
  });
  if (typeof gcalInit === "function") gcalInit();
  $("ganttExport")?.addEventListener("click", ganttExportPng);
  let _ganttPageResizeTimer = null;
  window.addEventListener("resize", () => {
    if (!ganttPageActive() || ganttView() !== "chart" || !GANTT_UI.model) return;
    clearTimeout(_ganttPageResizeTimer);
    _ganttPageResizeTimer = setTimeout(() => {
      if (ganttPageActive() && ganttView() === "chart" && GANTT_UI.model)
        ganttRenderChart(GANTT_UI.model);
    }, 150);
  });
}

// CALENDARIO DE PODA — tercera vista del Gantt de Poda ("Gráfico" · "Tabla" · "Calendario")
// Lo mismo que el Gantt, pero contado semana por semana y en palabras: qué módulos se podan esa
// semana, cuántas ha son y cuántas van acumuladas del total de la campaña. Arriba, una tarjeta
// dice qué toca ESTA semana (o cuál es la próxima poda) con la barra de avance.
//
// Todo sale de la PROGRAMACIÓN (hoja "Programacion" del Excel de forecast): es lo planeado, no lo
// que ya se podó en campo — así se rotula en pantalla. Solo lectura, como el resto del Gantt: si hay
// un escenario seleccionado se calcula con la poda de ese escenario.
//
// Reglas:
//   - Una campaña a la vez (varias campañas en el mismo calendario mezclarían años distintos).
//   - Las semanas son semanas ISO reales (igual que el resto del dashboard); las semanas > 40
//     son del año anterior al de la campaña, así que cada semana tiene su fecha real (lunes-domingo).
//   - Poda de varias semanas (inicio → fin, ej. 42 → 44): el bloque aparece en cada semana del tramo
//     y sus ha se reparten parejo entre esas semanas (el Excel no dice cuánto se poda cada semana;
//     se avisa en pantalla). Un bloque con tramos en semanas distintas cuenta cada tramo donde cae.
//
// Depende de globals de gantt.js / app.js / escenario.js: $, rows, state, rowKey, fHa, fmt, uniq,
// campaignOrder, closestAvailableCampaign, normalizeWeek, ganttPos, ganttWeekAt, ganttYear, ganttBase,
// ganttParts, ganttTarget, ganttSeries, escapeHtml, GANTT_AXIS_START.

const GCAL_UI = { campaign: null, scenario: "", open: new Set(), model: null };
const GCAL_MONTHS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];
const GCAL_MONTHS_FULL = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
const GCAL_DAYS = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];
const GCAL_DAY_MS = 86400000;

// FECHAS (semanas ISO)
function gcalIsoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + 3); // jueves de esa semana
  const y = t.getUTCFullYear();
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const week =
    1 +
    Math.round(
      ((t - jan4) / GCAL_DAY_MS - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7,
    );
  return { year: y, week };
}

// Lunes de la semana ISO `week` del año `year`.
function gcalMonday(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  return new Date(
    jan4.getTime() +
      ((week - 1) * 7 - ((jan4.getUTCDay() + 6) % 7)) * GCAL_DAY_MS,
  );
}

function gcalRangeLabel(mon) {
  const sun = new Date(mon.getTime() + 6 * GCAL_DAY_MS);
  const m1 = GCAL_MONTHS[mon.getUTCMonth()],
    m2 = GCAL_MONTHS[sun.getUTCMonth()];
  return mon.getUTCMonth() === sun.getUTCMonth()
    ? `${mon.getUTCDate()}–${sun.getUTCDate()} ${m1} ${sun.getUTCFullYear()}`
    : `${mon.getUTCDate()} ${m1}–${sun.getUTCDate()} ${m2} ${sun.getUTCFullYear()}`;
}

// Campaña cuya poda se está haciendo (o se hará) hoy: la poda de las semanas ≥ 41 es del año
// calendario anterior al de la campaña, así que en octubre ya toca la campaña del año siguiente.
function gcalSeasonCampaign(now) {
  const { year, week } = gcalIsoWeek(now);
  const ano = week >= GANTT_AXIS_START ? year + 1 : year;
  return `${String(ano % 100).padStart(2, "0")}/${String((ano + 1) % 100).padStart(2, "0")}`;
}

// MODELO
// Tramos que un bloque tiene en esta vista: los del presupuesto, o —si el escenario le cambia la
// poda— el bloque completo en la semana del escenario (un escenario mueve el bloque entero).
function gcalPartsOf(r, overrides) {
  const tgt = overrides ? ganttTarget(r, overrides) : null;
  if (tgt != null && tgt !== ganttBase(r))
    return {
      parts: [{ from: tgt, to: tgt, ha: +r.ha_prod || 0 }],
      moved: true,
    };
  return { parts: ganttParts(r), moved: false };
}

// Semana por semana (por posición en el eje 41→40). Devuelve { map: pos -> { items }, total, ranges, moved }.
function gcalWeeks(rsC, overrides) {
  const map = new Map();
  let total = 0,
    ranges = 0,
    moved = 0;
  rsC.forEach((r) => {
    const { parts, moved: mv } = gcalPartsOf(r, overrides);
    if (mv) moved++;
    parts.forEach((p) => {
      const p0 = ganttPos(p.from);
      const p1 = Math.max(p0, ganttPos(p.to));
      const n = p1 - p0 + 1;
      if (n > 1) ranges++;
      total += p.ha;
      for (let pos = p0; pos <= p1; pos++) {
        if (!map.has(pos)) map.set(pos, { items: [] });
        map
          .get(pos)
          .items.push({
            r,
            ha: p.ha / n,
            haTramo: p.ha,
            from: p.from,
            to: p.to,
            multi: n > 1,
            moved: mv,
          });
      }
    });
  });
  return { map, total, ranges, moved };
}

const gcalNat = (a, b) =>
  String(a ?? "").localeCompare(String(b ?? ""), "es", { numeric: true });

function gcalModulesLabel(items) {
  const mods = [...new Set(items.map((i) => String(i.r.module)))].sort(gcalNat);
  return mods.join(", ");
}

// Arma todo lo que se dibuja: filas por semana (con fecha real, estado respecto a hoy y acumulado).
function gcalBuild(rs, campaign, scenario, now) {
  const rsC = rs.filter((r) => r.campaign === campaign);
  const base = gcalWeeks(rsC, null);
  const scen = scenario ? gcalWeeks(rsC, scenario.overrides) : null;
  const main = scen || base;
  const posSet = new Set([
    ...main.map.keys(),
    ...(scen ? base.map.keys() : []),
  ]);

  const t0 = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const sum = (list) => list.reduce((a, i) => a + i.ha, 0);
  let acc = 0;
  const outRows = [...posSet]
    .sort((a, b) => a - b)
    .map((pos) => {
      const week = ganttWeekAt(pos);
      const year = ganttYear(campaign, week);
      const mon = gcalMonday(year, week);
      const monMs = mon.getTime(),
        sunMs = monMs + 6 * GCAL_DAY_MS;
      const items = (main.map.get(pos) || { items: [] }).items
        .slice()
        .sort(
          (a, b) =>
            gcalNat(a.r.module, b.r.module) ||
            gcalNat(a.r.variety, b.r.variety),
        );
      const ha = sum(items);
      acc += ha;
      return {
        pos,
        week,
        year,
        mon,
        range: gcalRangeLabel(mon),
        status: sunMs < t0 ? "past" : monMs <= t0 ? "now" : "future",
        items,
        ha,
        acc,
        nBlocks: new Set(items.map((i) => rowKey(i.r))).size,
        mods: gcalModulesLabel(items),
        baseHa: scen ? sum((base.map.get(pos) || { items: [] }).items) : null,
      };
    });

  const total = main.total;
  const accToday = outRows
    .filter((r) => r.status !== "future")
    .reduce((a, r) => a + r.ha, 0);

  // Avisos: lo que no se pudo dibujar o se asumió (nunca se oculta).
  const sinPoda = rsC.filter((r) => !ganttParts(r).length);
  const dividida = rsC.filter((r) => ganttParts(r).length > 1).length;
  const sinArea = rsC.reduce(
    (a, r) =>
      a +
      Math.max(
        0,
        (r.prune_parts || []).length -
          (r.prune_parts && r.prune_parts.length ? ganttParts(r).length : 0),
      ),
    0,
  );
  return {
    campaign,
    scenario,
    rows: outRows,
    total,
    accToday,
    sinPoda,
    dividida,
    sinArea,
    ranges: main.ranges,
    moved: scen ? scen.moved : 0,
    today: now,
    nBlocks: rsC.length,
  };
}

// DIBUJO
const gcalPct = (a, t) => (t > 0 ? Math.round((100 * a) / t) : 0);
const gcalPctTxt = (a, t) =>
  a > 0 && gcalPct(a, t) === 0 ? "<1" : String(gcalPct(a, t));

function gcalStatusChip(st) {
  if (st === "now") return '<span class="gcal-chip now">● Esta semana</span>';
  if (st === "past") return '<span class="gcal-chip past">✓ Ya pasó</span>';
  return '<span class="gcal-chip future">Pendiente</span>';
}

function gcalProgBar(acc, total, big) {
  return `<span class="gcal-prog${big ? " big" : ""}" aria-hidden="true"><span style="width:${Math.min(100, total > 0 ? (100 * acc) / total : 0).toFixed(1)}%"></span></span>`;
}

function gcalDetailHtml(row) {
  const li = row.items.map((it) => {
    const r = it.r;
    const extra = [];
    if (it.multi)
      extra.push(
        `↔ poda de las semanas ${it.from} a ${it.to}: esta semana se cuenta la parte proporcional (${fHa(it.ha)} de ${fHa(it.haTramo)} ha)`,
      );
    if (it.moved)
      extra.push(
        `movida por el escenario (antes: semana ${ganttBase(r) ?? "—"})`,
      );
    return `<li><b>Mód ${escapeHtml(r.module)}</b> · ${escapeHtml(r.variety)} · ${escapeHtml(r.condition || "—")} · <b>${fHa(it.ha)} ha</b>${r.company && r.company !== "ACP" ? ` · ${escapeHtml(r.company)}` : ""}${extra.length ? `<small> — ${extra.join(" · ")}</small>` : ""}</li>`;
  });
  return `<ul class="gcal-det-list">${li.join("") || "<li>Sin podas esta semana.</li>"}</ul>`;
}

function gcalRenderTable(model) {
  const withScen = !!model.scenario;
  $("gcalHead").innerHTML =
    `<tr><th>Estado</th><th>Semana</th><th>Fechas</th><th>Qué se poda (módulos)</th><th>Bloques</th><th>ha esa semana</th>${withScen ? "<th>ha del presupuesto</th>" : ""}<th>Van (acumulado)</th></tr>`;
  const cols = withScen ? 8 : 7;
  $("gcalBody").innerHTML =
    model.rows
      .map((row) => {
        const open = GCAL_UI.open.has(row.pos);
        const hasMulti = row.items.some((i) => i.multi);
        const diff = withScen && Math.abs(row.ha - row.baseHa) >= 0.05;
        return `<tr class="gcal-row ${row.status}" data-gcal-pos="${row.pos}" tabindex="0" role="button" aria-expanded="${open}" title="Clic para ver qué bloques son">
      <td>${gcalStatusChip(row.status)}</td>
      <td class="gcal-wk">S${row.week}</td>
      <td>${escapeHtml(row.range)}</td>
      <td class="gcal-mods">${row.mods ? escapeHtml(row.mods) : '<span class="gcal-none">—</span>'}${hasMulti ? ' <span title="Poda de varias semanas">↔</span>' : ""}</td>
      <td class="gcal-n">${row.nBlocks}</td>
      <td class="gcal-ha${diff ? " changed" : ""}">${fHa(row.ha)}</td>
      ${withScen ? `<td class="gcal-ha gcal-base">${fHa(row.baseHa)}</td>` : ""}
      <td class="gcal-acc">${gcalProgBar(row.acc, model.total)}<span class="gcal-acc-txt"><b>${fmt(row.acc)}</b> de ${fmt(model.total)} ha · ${gcalPctTxt(row.acc, model.total)}%</span></td>
    </tr>
    <tr class="gcal-det" data-gcal-det="${row.pos}"${open ? "" : " hidden"}><td colspan="${cols}">${gcalDetailHtml(row)}</td></tr>`;
      })
      .join("") ||
    `<tr><td colspan="${cols}" class="gcal-empty">Esta campaña no tiene podas programadas con los filtros actuales.</td></tr>`;
}

function gcalRenderNow(model) {
  const { rows, total, accToday, today, campaign, scenario } = model;
  const now = rows.find((r) => r.status === "now");
  const next = rows.find((r) => r.status === "future");
  const last = [...rows].reverse().find((r) => r.status === "past");
  const iso = gcalIsoWeek(today);
  const hoy = `Hoy es ${GCAL_DAYS[today.getDay()]} ${today.getDate()} de ${GCAL_MONTHS_FULL[today.getMonth()]} de ${today.getFullYear()} · semana ${iso.week}`;
  const pre = scenario
    ? `<span class="gcal-badge">Escenario «${escapeHtml(scenario.name)}»</span> `
    : "";
  let title, body;
  const line = (r) =>
    `Módulos <b>${escapeHtml(r.mods)}</b> · ${r.nBlocks} bloque${r.nBlocks === 1 ? "" : "s"} · <b>${fHa(r.ha)} ha</b>`;
  if (!rows.length || total <= 0) {
    title = "No hay podas programadas para esta campaña";
    body = "Con los filtros actuales no hay bloques con semana de poda.";
  } else if (now) {
    title = `${pre}Esta semana se poda · semana ${now.week} (${escapeHtml(now.range)})`;
    body = line(now);
  } else if (next) {
    const semanas = Math.max(
      1,
      Math.round(
        (next.mon.getTime() -
          Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
          (7 * GCAL_DAY_MS),
      ),
    );
    title = `${pre}Esta semana no hay podas programadas`;
    body = `Próxima poda: <b>semana ${next.week}</b> (${escapeHtml(next.range)}), en ${semanas} semana${semanas === 1 ? "" : "s"} · ${line(next)}`;
  } else {
    title = `${pre}La poda programada de la campaña ${escapeHtml(campaign)} ya terminó`;
    body = last
      ? `Última poda: semana ${last.week} (${escapeHtml(last.range)}) · ${line(last)}`
      : "";
  }
  $("gcalNow").innerHTML = `
    <div class="gcal-now-main">
      <div class="gcal-now-today">${escapeHtml(hoy)}</div>
      <div class="gcal-now-title">${title}</div>
      <div class="gcal-now-body">${body}</div>
    </div>
    <div class="gcal-now-prog">
      <div class="gcal-now-big"><b>${fmt(accToday)}</b> de ${fmt(total)} ha <span>(${gcalPctTxt(accToday, total)}%)</span></div>
      ${gcalProgBar(accToday, total, true)}
      <div class="gcal-now-cap">programadas hasta hoy, campaña ${escapeHtml(campaign)} · es lo planeado en la programación, <b>no</b> el avance real de campo</div>
    </div>`;
}

function gcalRenderNotes(model) {
  const n = [];
  if (model.scenario) {
    n.push(
      model.moved
        ? {
            cls: "info",
            text: `«${escapeHtml(model.scenario.name)}» mueve ${model.moved} bloque${model.moved === 1 ? "" : "s"} de esta campaña. Un escenario mueve el bloque completo a la semana elegida.`,
          }
        : {
            cls: "warn",
            text: `«${escapeHtml(model.scenario.name)}» no mueve ninguna poda de esta campaña con estos filtros (puede que solo cambie el kg/planta, o que mueva otras campañas o módulos): el calendario es igual al del presupuesto.`,
          },
    );
  }
  if (model.ranges)
    n.push({
      cls: "info",
      text: `${model.ranges} tramo${model.ranges === 1 ? "" : "s"} de poda abarca${model.ranges === 1 ? "" : "n"} varias semanas (marcados con ↔): las ha se reparten parejo entre esas semanas porque el Excel no dice cuánto se poda cada una.`,
    });
  if (model.dividida)
    n.push({
      cls: "info",
      text: `${model.dividida} bloque${model.dividida === 1 ? " tiene" : "s tienen"} su poda partida en semanas distintas según "Programacion": cada parte se cuenta en su semana.`,
    });
  if (model.sinArea)
    n.push({
      cls: "info",
      text: `${model.sinArea} renglón${model.sinArea === 1 ? "" : "es"} de "Programacion" sin área ni kg (≈0 ha) no se cuenta${model.sinArea === 1 ? "" : "n"}.`,
    });
  if (model.sinPoda.length) {
    const ej = model.sinPoda
      .slice(0, 3)
      .map((r) => `${r.company} ${r.module} ${r.variety}`)
      .join(" · ");
    n.push({
      cls: "warn",
      text: `${model.sinPoda.length} bloque${model.sinPoda.length === 1 ? "" : "s"} sin semana de poda en "Programacion" no aparece${model.sinPoda.length === 1 ? "" : "n"} en el calendario: ${escapeHtml(ej)}${model.sinPoda.length > 3 ? " …" : ""}.`,
    });
  }
  $("gcalNotes").innerHTML = n
    .map(
      (x) =>
        `<div class="note ${x.cls}" style="margin-bottom:8px">${x.text}</div>`,
    )
    .join("");
}

function gcalRender(rs) {
  if (!$("ganttCal")) return;
  const camps = uniq(rs.map((r) => r.campaign)).sort(
    (a, b) => campaignOrder(a) - campaignOrder(b),
  );
  const now = new Date();
  const selC = $("gcalCampaign"),
    selS = $("gcalScenario");
  if (!camps.length) {
    GCAL_UI.model = null;
    selC.innerHTML = "";
    $("gcalNow").innerHTML =
      '<div class="status warn">No hay bloques para esta selección. Cambia los filtros de arriba.</div>';
    ["gcalNotes", "gcalHead", "gcalBody"].forEach((id) => {
      $(id).innerHTML = "";
    });
    return;
  }
  if (!camps.includes(GCAL_UI.campaign)) {
    GCAL_UI.campaign =
      closestAvailableCampaign(camps, gcalSeasonCampaign(now)) ||
      camps[camps.length - 1];
  }
  selC.innerHTML = camps
    .map(
      (c) =>
        `<option value="${escapeHtml(c)}"${c === GCAL_UI.campaign ? " selected" : ""}>${escapeHtml(c)}${c === gcalSeasonCampaign(now) ? " (poda de hoy)" : ""}</option>`,
    )
    .join("");

  const series = ganttSeries();
  if (GCAL_UI.scenario && !series.some((s) => s.id === GCAL_UI.scenario))
    GCAL_UI.scenario = "";
  selS.innerHTML =
    '<option value="">Presupuesto (lo programado)</option>' +
    series
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}"${s.id === GCAL_UI.scenario ? " selected" : ""}>Escenario «${escapeHtml(s.name)}»</option>`,
      )
      .join("");

  const model = gcalBuild(
    rs,
    GCAL_UI.campaign,
    series.find((s) => s.id === GCAL_UI.scenario) || null,
    now,
  );
  GCAL_UI.model = model;
  gcalRenderNow(model);
  gcalRenderNotes(model);
  gcalRenderTable(model);
}

// Presupuesto nuevo: se vuelve a elegir la campaña de hoy y se cierran los detalles.
function gcalOnDataset() {
  GCAL_UI.campaign = null;
  GCAL_UI.scenario = "";
  GCAL_UI.open = new Set();
  GCAL_UI.model = null;
}

function gcalInit() {
  $("gcalCampaign")?.addEventListener("change", (e) => {
    GCAL_UI.campaign = e.target.value;
    GCAL_UI.open = new Set();
    renderGantt();
  });
  $("gcalScenario")?.addEventListener("change", (e) => {
    GCAL_UI.scenario = e.target.value;
    renderGantt();
  });
  const toggle = (tr) => {
    const pos = +tr.dataset.gcalPos;
    const det = $("gcalBody").querySelector(`[data-gcal-det="${pos}"]`);
    const open = !GCAL_UI.open.has(pos);
    if (open) GCAL_UI.open.add(pos);
    else GCAL_UI.open.delete(pos);
    tr.setAttribute("aria-expanded", String(open));
    if (det) det.hidden = !open;
  };
  $("gcalBody")?.addEventListener("click", (e) => {
    const tr = e.target.closest("tr.gcal-row");
    if (tr) toggle(tr);
  });
  $("gcalBody")?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const tr = e.target.closest("tr.gcal-row");
    if (tr) {
      e.preventDefault();
      toggle(tr);
    }
  });
}
