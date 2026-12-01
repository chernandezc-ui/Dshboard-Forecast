// FILTROS — motor genérico de filtros por checkboxes (multi-selección), reutilizado por
// Escenarios (escenario.js) e Histórico (app.js), para no repetir en cada página la misma
// cadena de comparaciones "¿hay algo elegido? ¿la fila coincide con lo elegido?".
//
// Depende de globals ya definidos en app.js: $.
//
// Cada filtro es un <div id="..."> vacío en el HTML (dentro de un .filter-box) que este
// archivo convierte en un botón + panel de checkboxes la primera vez que se le pone contenido
// (fillCheckboxFilter). La selección de cada filtro vive en CHECKBOX_FILTER_STATE (Map id ->
// Set de valores elegidos; Set vacío = "Todos"). Un checkbox marcado/desmarcado dispara un
// evento 'change' nativo que burbujea hasta el <div>, así que el resto del código sigue
// enganchando cambios exactamente igual que antes (`$(id)?.addEventListener('change', ...)`),
// sin enterarse de que ya no es un <select>.
//
// Cada página describe sus filtros como una lista de campos: [{ id, field }], donde `id` es
// el id del filtro en el DOM y `field` es la propiedad de la fila a comparar (normalmente son
// el mismo nombre; se separan por si algún día no coinciden). Con esa lista:
//   - anyFilterActive(fields)      -> ¿hay al menos un filtro con algo elegido?
//   - rowMatchesFilters(row, ...)  -> ¿esta fila coincide con TODOS los filtros con algo
//                                     elegido? (dentro de un mismo filtro, cualquiera de los
//                                     valores marcados cuenta como coincidencia — "O").
//   - filterRows(rows, ...)        -> solo las filas que coinciden (para filtrar/ocultar).
// `extra`, cuando se pasa, es una condición adicional (ej. el Sector del histórico) que se evalúa
// junto con los checkboxes.

const CHECKBOX_FILTER_STATE = new Map();

function getFilterValue(id) {
  if (!CHECKBOX_FILTER_STATE.has(id)) CHECKBOX_FILTER_STATE.set(id, new Set());
  return CHECKBOX_FILTER_STATE.get(id);
}

function isFilterEmpty(id) {
  return getFilterValue(id).size === 0;
}

function updateCheckboxFilterTrigger(id) {
  scheduleFilterStrips();
  const root = $(id);
  if (!root) return;
  const trigger = root.querySelector(".ms-trigger");
  if (!trigger) return;
  const selected = [...getFilterValue(id)];
  if (root.classList.contains("ms-disabled")) {
    trigger.textContent = root.dataset.emptyText || "Sin opciones";
  } else if (!selected.length) {
    trigger.textContent = "Todos";
    trigger.classList.remove("ms-active");
  } else if (selected.length <= 2) {
    trigger.textContent = selected.join(", ");
    trigger.classList.add("ms-active");
  } else {
    trigger.textContent = `${selected.length} seleccionados`;
    trigger.classList.add("ms-active");
  }
  if (!root.classList.contains("ms-disabled"))
    trigger.classList.toggle("ms-active", selected.length > 0);
}

// Crea (una sola vez) el botón + panel dentro de un <div id="{id}"> ya presente en el HTML.
function initCheckboxFilter(id) {
  const root = $(id);
  if (!root || root.dataset.msInit) return;
  root.dataset.msInit = "1";
  root.classList.add("ms-filter");
  root.innerHTML = `
    <button type="button" class="ms-trigger">Todos</button>
    <div class="ms-panel" hidden>
      <div class="ms-panel-list"></div>
      <div class="ms-panel-actions"><button type="button" class="ms-clear">Limpiar selección</button></div>
    </div>
  `;
}

// Puebla (o repuebla) las opciones de un filtro-checkbox, conservando la selección previa si
// sigue existiendo en la lista nueva. `opts.emptyText` es el mensaje cuando no hay ninguna
// opción disponible (ej. "Sin dato de Sector en este presupuesto").
function fillCheckboxFilter(id, vals, opts = {}) {
  initCheckboxFilter(id);
  const root = $(id);
  if (!root) return;

  const selected = getFilterValue(id);
  const valsStr = vals.map(String);
  [...selected].forEach((v) => {
    if (!valsStr.includes(v)) selected.delete(v);
  });

  const list = root.querySelector(".ms-panel-list");
  if (!vals.length) {
    root.classList.add("ms-disabled");
    root.dataset.emptyText = opts.emptyText || "Sin opciones";
    root.title = root.dataset.emptyText;
    list.innerHTML = `<div class="ms-empty">${root.dataset.emptyText}</div>`;
  } else {
    root.classList.remove("ms-disabled");
    root.removeAttribute("title");
    delete root.dataset.emptyText;
    list.innerHTML = vals
      .map((v) => {
        const vStr = String(v);
        const checked = selected.has(vStr) ? "checked" : "";
        const vEsc = vStr.replace(/"/g, "&quot;");
        const labelEsc = vStr.replace(/</g, "&lt;");
        return `<label class="ms-option"><input type="checkbox" value="${vEsc}" ${checked}><span>${labelEsc}</span></label>`;
      })
      .join("");
  }
  updateCheckboxFilterTrigger(id);
}

// Enganche único (delegado) para todos los filtros-checkbox de la app: abrir/cerrar el panel,
// marcar/desmarcar un valor, y "Limpiar selección". Se llama una sola vez al arrancar.
function wireCheckboxFilters() {
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest(".ms-filter .ms-trigger");
    if (trigger) {
      const root = trigger.closest(".ms-filter");
      if (root.classList.contains("ms-disabled")) return;
      const panel = root.querySelector(".ms-panel");
      const wasOpen = !panel.hidden;
      document.querySelectorAll(".ms-filter .ms-panel").forEach((p) => {
        p.hidden = true;
        p.style.left = "";
        p.style.right = "";
      });
      panel.hidden = wasOpen;
      // El contenedor de la página recorta overflow horizontal (para que tablas anchas no
      // empujen scroll de página) — si el panel abierto se saldría por la derecha, se ancla
      // por el lado derecho del filtro en vez de por el izquierdo.
      if (!panel.hidden) {
        const rect = panel.getBoundingClientRect();
        if (rect.right > window.innerWidth - 12) {
          panel.style.left = "auto";
          panel.style.right = "0";
        }
      }
      return;
    }
    const clearBtn = e.target.closest(".ms-clear");
    if (clearBtn) {
      const root = clearBtn.closest(".ms-filter");
      const set = getFilterValue(root.id);
      if (!set.size) return;
      set.clear();
      root.querySelectorAll(".ms-option input").forEach((cb) => {
        cb.checked = false;
      });
      updateCheckboxFilterTrigger(root.id);
      root.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    if (!e.target.closest(".ms-filter")) {
      document.querySelectorAll(".ms-filter .ms-panel").forEach((p) => {
        p.hidden = true;
      });
    }
  });

  // Captura (no burbuja): tiene que correr ANTES que los listeners 'change' que el resto del
  // código ya engancha directo sobre el <div id="..."> del filtro (ej. renderHistory) — esos
  // vuelven a pintar la lista de checkboxes (fillCheckboxFilter), y si el Set todavía no
  // tuviera el valor recién marcado, ese repintado lo mostraría sin marcar.
  document.addEventListener(
    "change",
    (e) => {
      const input = e.target.closest(".ms-filter .ms-option input");
      if (!input) return;
      const root = input.closest(".ms-filter");
      const set = getFilterValue(root.id);
      if (input.checked) set.add(input.value);
      else set.delete(input.value);
      updateCheckboxFilterTrigger(root.id);
    },
    true,
  );

  setupFilterStrips();
}

function readFilterValues(fields) {
  return fields.map((f) => ({ field: f.field, values: getFilterValue(f.id) }));
}

function anyFilterActive(fields) {
  return readFilterValues(fields).some((f) => f.values.size > 0);
}

// Dentro de un mismo filtro, cualquiera de los valores marcados cuenta como coincidencia
// ("O"); entre filtros distintos, todos los que tengan algo marcado deben coincidir ("Y").
function rowMatchesFilters(row, fields, extra) {
  const active = readFilterValues(fields);
  return (
    active.every(
      (f) => f.values.size === 0 || f.values.has(String(row[f.field])),
    ) &&
    (!extra || extra(row))
  );
}

function filterRows(rows, fields, extra) {
  return rows.filter((r) => rowMatchesFilters(r, fields, extra));
}

// CASCADA CRUZADA — cada filtro de un grupo (una página) muestra SOLO lo que existe con lo elegido
// en los DEMÁS filtros del grupo, no solo en los que tiene a la izquierda. Elegir Campaña 25/26
// deja en Empresa/Sector/Módulo/Variedad/Breeder/Condición únicamente lo que tuvo esa campaña; y
// elegir una Variedad deja en Campaña solo las campañas donde esa variedad existe.
//
// `fields`: [{ id, field, emptyText?, sort? }] (sort: 'campaign' ordena por campaignOrder).
// `records`: las filas contra las que se calculan las opciones (para Histórico, presupuesto +
// histórico ya unificados). `opts.get(row, field)` permite leer el valor de otra forma.
// Una opción ya marcada que deja de existir (ej. marcaste Variedad X y luego cambiaste a una
// campaña donde X no existe) se desmarca sola, para no dejar una selección que da cero filas; se
// repite hasta que nada más cambie. Devuelve { id: [valores] }.
function cascadeFilters(fields, records, opts = {}) {
  const get = opts.get || ((r, f) => r[f.field]);
  const sel = {};
  fields.forEach((f) => {
    sel[f.id] = getFilterValue(f.id);
  });
  const matches = (r, skipId) =>
    fields.every(
      (f) =>
        f.id === skipId || !sel[f.id].size || sel[f.id].has(String(get(r, f))),
    );

  let options = {};
  const dropped = [];
  for (let pass = 0; pass <= fields.length; pass++) {
    options = {};
    fields.forEach((f) => {
      const seen = new Map();
      records.forEach((r) => {
        if (!matches(r, f.id)) return;
        const v = get(r, f);
        if (v !== null && v !== undefined && String(v) !== "")
          seen.set(String(v), v);
      });
      options[f.id] = [...seen.values()];
    });
    let pruned = false;
    fields.forEach((f) => {
      const valid = new Set(options[f.id].map(String));
      [...sel[f.id]].forEach((v) => {
        if (!valid.has(v)) {
          sel[f.id].delete(v);
          dropped.push(`${filterLabelOf(f.id)} ${v}`);
          pruned = true;
        }
      });
    });
    if (!pruned) break;
  }
  // Nunca se quita una selección en silencio: se avisa qué se desmarcó y por qué.
  if (dropped.length && opts.notify !== false) {
    showToast(
      `Se quitó de la selección porque no existe con los demás filtros: ${dropped.join(", ")}.`,
      "info",
    );
  }

  const byName = (x, y) =>
    String(x).localeCompare(String(y), "es", { numeric: true });
  const byCampaign = (x, y) =>
    campaignOrder(x) - campaignOrder(y) || byName(x, y);
  fields.forEach((f) => {
    options[f.id].sort(f.sort === "campaign" ? byCampaign : byName);
    fillCheckboxFilter(f.id, options[f.id], { emptyText: f.emptyText });
  });
  return options;
}

// FRANJA DE FILTROS ACTIVOS + "LIMPIAR FILTROS" — una por página, justo debajo de la barra de
// filtros (ver FILTER_GROUPS, más abajo). Muestra lo que está filtrado como fichas (cada una se
// puede quitar con la ✕), el botón "Limpiar filtros" (todos los filtros de ESA página; los de
// otras páginas son independientes y no se tocan) y un acceso a la barra completa. Se queda fija
// bajo la barra superior al bajar por la página, para no tener que subir a cambiar un filtro.
// Limpiar filtros NO toca los ajustes de escenario (state.overrides): son datos, no filtros.

function filterLabelOf(id) {
  const lab = $(id)?.closest(".filter-box")?.querySelector("label");
  return lab ? lab.textContent.trim() : id;
}

function activeFilterEntries(key) {
  return FILTER_GROUPS[key].fields
    .map((f) => ({
      id: f.id,
      label: filterLabelOf(f.id),
      values: [...getFilterValue(f.id)],
    }))
    .filter((e) => e.values.length);
}

function renderFilterStrip(key) {
  const g = FILTER_GROUPS[key];
  const el = $(g.stripId);
  if (!el) return;
  const entries = activeFilterEntries(key);
  const n = entries.length;
  const chip = (label, text, title, attr) =>
    `<span class="fchip" title="${escapeHtml(title)}"><b>${escapeHtml(label)}</b> ${escapeHtml(text)}<button type="button" ${attr} aria-label="Quitar filtro ${escapeHtml(label)}">✕</button></span>`;
  const chips = entries.map((e) =>
    chip(
      e.label,
      e.values.length <= 2
        ? e.values.join(", ")
        : `${e.values.length} seleccionados`,
      e.values.join(", "),
      `data-fclear="${escapeHtml(e.id)}"`,
    ),
  );
  el.innerHTML =
    `<span class="fstrip-chips"><span class="fstrip-label">Filtros</span>` +
    (n
      ? chips.join("")
      : `<span class="fstrip-none">ninguno · se muestran todos los datos</span>`) +
    `</span>` +
    `<button type="button" class="fstrip-btn" data-fscroll title="Subir a la barra de filtros">▲ Ver filtros</button>` +
    `<button type="button" class="fstrip-btn fstrip-clear" data-fclear-all ${n ? "" : "disabled"} title="Quita todos los filtros de esta página">✕ Limpiar filtros${n ? ` (${n})` : ""}</button>`;
}

// Se agrupa en una sola pasada: llenar los 7-8 filtros de una página llama a
// updateCheckboxFilterTrigger() una vez por filtro.
let _filterStripQueued = false;
function scheduleFilterStrips() {
  if (_filterStripQueued || typeof FILTER_GROUPS === "undefined") return;
  _filterStripQueued = true;
  queueMicrotask(() => {
    _filterStripQueued = false;
    Object.keys(FILTER_GROUPS).forEach(renderFilterStrip);
  });
}

// Vacía los filtros indicados (selección + casillas + etiqueta). Devuelve cuántos valores quitó.
function clearFilterIds(ids) {
  let n = 0;
  ids.forEach((id) => {
    const set = getFilterValue(id);
    n += set.size;
    set.clear();
    $(id)
      ?.querySelectorAll(".ms-option input")
      .forEach((cb) => {
        cb.checked = false;
      });
    updateCheckboxFilterTrigger(id);
  });
  return n;
}

// Un solo evento 'change' en el primer filtro del grupo: el manejador de cada página repinta todo
// (y recalcula la cascada) con la selección ya vacía.
function notifyFilterChange(id) {
  $(id)?.dispatchEvent(new Event("change", { bubbles: true }));
}

function clearFilterGroup(key) {
  const g = FILTER_GROUPS[key];
  const ids = g.fields.map((f) => f.id);
  const n = clearFilterIds(ids);
  if (!n) return;
  notifyFilterChange(ids[0]);
  const nAdj =
    typeof state !== "undefined"
      ? Object.keys(state.overrides || {}).length
      : 0;
  showToast(
    `Filtros limpiados (${n}).${key === "sim" && nAdj ? " Tus ajustes de escenario siguen activos." : ""}`,
    "ok",
  );
}

function scrollToFilterBar(key) {
  const bar = document.querySelector(FILTER_GROUPS[key].barSel);
  if (!bar) return;
  const h =
    parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--topbar-h"),
    ) || 68;
  window.scrollTo({
    top: bar.getBoundingClientRect().top + window.scrollY - h - 10,
    behavior: "smooth",
  });
}

function setupFilterStrips() {
  // Alto real de la barra superior (puede crecer si se parte en dos líneas): la franja se pega justo debajo.
  const topbar = document.querySelector(".topbar");
  if (topbar) {
    const set = () =>
      document.documentElement.style.setProperty(
        "--topbar-h",
        topbar.getBoundingClientRect().height + "px",
      );
    set();
    if (window.ResizeObserver) new ResizeObserver(set).observe(topbar);
  }
  document.addEventListener("click", (e) => {
    const strip = e.target.closest(".fstrip");
    if (!strip) return;
    const key = Object.keys(FILTER_GROUPS).find(
      (k) => FILTER_GROUPS[k].stripId === strip.id,
    );
    if (!key) return;
    const one = e.target.closest("[data-fclear]");
    if (one) {
      const id = one.dataset.fclear;
      clearFilterIds([id]);
      notifyFilterChange(id);
      return;
    }
    if (e.target.closest("[data-fclear-all]")) {
      clearFilterGroup(key);
      return;
    }
    if (e.target.closest("[data-fscroll]")) scrollToFilterBar(key);
  });
  scheduleFilterStrips();
}

// Definición única de qué filtro corresponde a qué propiedad de fila, para que cada página no
// repita su propia lista de ids.
//
// ORDEN ESTÁNDAR en TODAS las páginas: Campaña → Empresa → Sector → Módulo → Variedad → Condición →
// Breeder (y, donde existe, Ingeniero al final). "Breeder" es la etiqueta en pantalla de la
// propiedad `licenciatario` del presupuesto (columna "Licenciatario STD" del Excel). Cada página
// usa los que le corresponden, siempre en este orden. Todos se afectan entre sí (cascadeFilters).
// `sort: 'campaign'` ordena por año de campaña; `emptyText` es lo que se ve cuando no hay dato.
const ESCENARIO_FILTER_FIELDS = [
  { id: "campaign", field: "campaign", sort: "campaign" },
  { id: "company", field: "company" },
  { id: "sector", field: "sector", emptyText: "Sin dato de Sector" },
  { id: "module", field: "module" },
  { id: "variety", field: "variety" },
  { id: "condition", field: "condition", emptyText: "Sin dato de Condición" },
  {
    id: "licenciatario",
    field: "licenciatario",
    emptyText: "Sin dato de Breeder",
  },
  { id: "engineer", field: "engineer" },
];

// Pantalla "Gantt de Poda" (gantt.js): filtros propios, independientes de los de Escenarios.
const GANTT_FILTER_FIELDS = [
  { id: "gCampaign", field: "campaign", sort: "campaign" },
  { id: "gCompany", field: "company" },
  { id: "gSector", field: "sector", emptyText: "Sin dato de Sector" },
  { id: "gModule", field: "module" },
  { id: "gVariety", field: "variety" },
  { id: "gCondition", field: "condition", emptyText: "Sin dato de Condición" },
  {
    id: "gLicenciatario",
    field: "licenciatario",
    emptyText: "Sin dato de Breeder",
  },
  { id: "gEngineer", field: "engineer" },
];

// Pantalla "Histórico y Productividad": los 7 filtros, en el orden estándar. Se calculan sobre
// presupuesto + histórico unificados (ver historyFacetRecords, app.js).
const HISTORICO_ALL_FILTER_FIELDS = [
  { id: "hCampaign", field: "campaign", sort: "campaign" },
  { id: "hCompany", field: "company" },
  { id: "hSector", field: "sector", emptyText: "Sin dato de Sector" },
  { id: "hModule", field: "module" },
  { id: "hVariety", field: "variety" },
  { id: "hCondition", field: "condition", emptyText: "Sin dato de Condición" },
  {
    id: "hLicenciatario",
    field: "licenciatario",
    emptyText: "Sin dato de Breeder",
  },
];

// Subconjunto que usan el gráfico/donut/resumen del histórico de cosecha (state.history).
const HISTORICO_FILTER_FIELDS = [
  { id: "hCompany", field: "company" },
  { id: "hModule", field: "module" },
  { id: "hVariety", field: "variety" },
];

// Una franja de filtros activos (+ "Limpiar filtros") por página: ver renderFilterStrip().
// `barSel` = barra de filtros a la que sube "Ver filtros". «Escenarios y Wish List» comparte una sola barra y una sola franja
// (el Wish List ya no tiene filtros propios: se mide sobre las mismas filas filtradas que Escenarios).
const FILTER_GROUPS = {
  sim: {
    stripId: "fstripSim",
    barSel: ".sim-filterbar",
    fields: ESCENARIO_FILTER_FIELDS,
  },
  gantt: {
    stripId: "fstripGantt",
    barSel: ".gantt-filterbar",
    fields: GANTT_FILTER_FIELDS,
  },
  hist: {
    stripId: "fstripHist",
    barSel: ".history-toolbar",
    fields: HISTORICO_ALL_FILTER_FIELDS,
  },
};

// Para DATA.histProductivity/DATA.productivityBase (calculados del presupuesto vía
// buildHistProductivityFromProgramacion, app.js) — esas filas traen "empresa" (no "company"
// como state.history), y sí traen Licenciatario/Condición (state.history no). Sin Campaña:
// DATA.productivityBase no tiene ese campo (es "el estado actual", no algo por campaña) — la
// tabla de productividad agrega Campaña aparte, solo sobre DATA.histProductivity.
const HISTORICO_PRODUCTIVITY_FILTER_FIELDS = [
  { id: "hCompany", field: "empresa" },
  { id: "hModule", field: "module" },
  { id: "hVariety", field: "variety" },
  { id: "hLicenciatario", field: "licenciatario" },
  { id: "hCondition", field: "condition" },
];
