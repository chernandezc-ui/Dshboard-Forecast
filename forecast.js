// VISTA · FORECAST ARÁNDANO (Fase 1 · MVP)
// 4 subvistas: Resumen Plurianual · Matriz Forecast · Rendimientos y ENOS · Distribución Semanal + Alertas
const ForecastView = (() => {
  const STATE = {
    loaded: false,
    baseData: null,
    data: null,
    simConfig:
      typeof ForecastMotor !== "undefined"
        ? ForecastMotor.crearConfigVacia()
        : { enosPorCampania: {}, paramOverrides: {}, proyectos: { incluirNuevaVariedad: true, tercerosActivo: false, tercerosTon: 0, tercerosDesde: "27/28" } },
    simResumen: null,
    subtab: "resumen",
    extendido: false, // false = 25/26–33/34 (por defecto); true = 25/26–39/40
    incluirQali: true, // toggle Qali 187 ha
    metricaMatriz: "excel", // 'excel' (4 col./camp.) | 't' | 'ha' | 'tha' | 'kpl'
    metricaRend: "excel", // 'excel' (4 col./camp.) | 'tha' | 'kpl' | 'edad'
    soloSubtotales: false,
    collapsedGroups: new Set(),
    busquedaMatriz: "",
    campSemanal: "27/28",
    filtros: {
      fundo: "",
      condicion: "",
      variedad: "",
      licenciatario: "",
      modulo: "",
      enos: "",
    },
  };

  let _wired = false;
  let _exportando = false;

  const $fc = (id) => document.getElementById(id);
  const fcEsc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const DEC = 2;
  const fmtInt = (n) =>
    n == null || !Number.isFinite(n)
      ? "—"
      : Math.round(n).toLocaleString("en-US");
  const fmtDec = (n, d = DEC) =>
    n == null || !Number.isFinite(n)
      ? "—"
      : Number(n).toLocaleString("en-US", {
          minimumFractionDigits: d,
          maximumFractionDigits: d,
        });

  const ENOS_COLORS = {
    Neutro: { bg: "#edf5f1", fg: "#1b5e4c", bd: "#c5ded2" },
    "Niña Fuerte": { bg: "#e6f2fb", fg: "#0e5a8a", bd: "#b8d9f2" },
    "Niña Muy Fuerte": { bg: "#dcebfa", fg: "#0a4570", bd: "#9ec9ee" },
    "Niño Moderado": { bg: "#fff5e0", fg: "#8f5400", bd: "#f0d399" },
    "Niño Fuerte": { bg: "#fdebe4", fg: "#a83814", bd: "#f2bfb0" },
    "Niño Muy Fuerte": { bg: "#fbe2e2", fg: "#9b1c1c", bd: "#ebb3b3" },
    "Fuerte (Base castigada)": { bg: "#f4eefb", fg: "#5e3694", bd: "#d4c2ec" },
    "Fuerte (revisar)": { bg: "#f4eefb", fg: "#5e3694", bd: "#d4c2ec" },
  };

  const VAR_PALETTE = [
    "#0b5a4b",
    "#19856a",
    "#2f6fed",
    "#e08e26",
    "#7c5cbf",
    "#249ea0",
    "#d45d48",
    "#5b7a6e",
    "#94a3b8",
  ];

  function enosPillHtml(enos) {
    if (!enos) return '<span class="fc-enos-pill">—</span>';
    const st = Object.prototype.hasOwnProperty.call(ENOS_COLORS, enos)
      ? ENOS_COLORS[enos]
      : ENOS_COLORS.Neutro;
    return `<span class="fc-enos-pill" style="background:${st.bg};color:${st.fg};border-color:${st.bd}">${fcEsc(enos)}</span>`;
  }

  function enosHeaderClass(enos) {
    const e = String(enos || "").toLowerCase();
    if (e.includes("niña")) return "fc-enos-h-nina";
    if (e.includes("muy fuerte")) return "fc-enos-h-nino-mf";
    if (e.includes("niño fuerte")) return "fc-enos-h-nino-f";
    if (e.includes("moderado")) return "fc-enos-h-nino-mod";
    if (e.includes("castigada") || e.includes("bloqueada") || e.includes("revisar") || e === "fuerte") {
      return "fc-enos-h-revisar";
    }
    return "fc-enos-h-neutro";
  }

  function condBadgeHtml(cond) {
    const low = String(cond || "").toLowerCase();
    const cls = low.startsWith("org")
      ? "fc-cond-badge fc-cond-org"
      : low.startsWith("conv")
        ? "fc-cond-badge fc-cond-conv"
        : "fc-cond-badge";
    return `<span class="${cls}">${fcEsc(cond)}</span>`;
  }

  function currentFilterObj() {
    return {
      extendido: STATE.extendido,
      incluirQali: STATE.incluirQali,
      ...STATE.filtros,
    };
  }

  function recalcularSimulacion(reRender = true) {
    if (!STATE.baseData) return;
    if (typeof ForecastMotor !== "undefined") {
      const sim = ForecastMotor.simularDataset(STATE.baseData, STATE.simConfig);
      STATE.data = sim.data;
      STATE.simConfig = sim.configLimpia;
      STATE.simResumen = sim.resumen;
    } else {
      STATE.data = STATE.baseData;
      STATE.simResumen = { activo: false };
    }
    populateSelects();
    if (reRender) render();
  }

  async function init() {
    wireOnce();
    if (STATE.loaded) {
      render();
      return;
    }
    setStatus("Cargando datos de Forecast Arándano (Parquet)…", false);
    try {
      STATE.baseData = await ForecastBD.cargar();
      STATE.loaded = true;
      recalcularSimulacion(false);
      syncHorizonButtons();
      updateSourceMeta();
      render();
    } catch (e) {
      setStatus(`No se pudo cargar el Forecast: ${e.message}`, true);
    }
  }

  async function recargar() {
    setStatus("Actualizando Forecast Arándano…", false);
    try {
      STATE.baseData = await ForecastBD.cargar(true);
      STATE.loaded = true;
      if (typeof ForecastMotor !== "undefined") {
        STATE.simConfig = ForecastMotor.crearConfigVacia();
      }
      if (typeof ForecastSimulador !== "undefined") {
        ForecastSimulador.resetearPorCambioCorte?.();
      }
      if (typeof ForecastGenerador !== "undefined") {
        ForecastGenerador.resetearPorCambioCorte?.();
      }
      recalcularSimulacion(false);
      syncHorizonButtons();
      updateSourceMeta();
      render();
    } catch (e) {
      setStatus(`No se pudo recargar el Forecast: ${e.message}`, true);
    }
  }

  function setStatus(msg, isError) {
    const el = $fc("fcSourceBadge");
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("fc-badge-err", Boolean(isError));
  }

  function updateSourceMeta() {
    const m = STATE.data?.meta || {};
    const ca = STATE.data?.corteActivo || null;
    const el = $fc("fcSourceBadge");
    if (el) {
      el.classList.remove("fc-badge-err");
      const nomRaw = ca?.nombre || m.corte_activo_nombre || m.archivo_origen || "Forecast Arándano";
      const nomShort = nomRaw.length > 42 ? `${nomRaw.slice(0, 41).trimEnd()}…` : nomRaw;
      const pref = /^corte\b/i.test(nomShort) ? "" : "Corte: ";
      el.textContent = `${pref}${nomShort} · ${m.total_filas || 0} filas`;
      el.title = `Origen: ${m.archivo_origen || "—"} | Generado: ${m.generado_en || "—"} | Solo cultivo: ${m.solo_cultivo || "Arándano"}`;
    }
    const alCount = (STATE.data?.alertas || []).length;
    const badge = $fc("fcAlertCount");
    if (badge) {
      badge.textContent = String(alCount);
      badge.hidden = alCount === 0;
    }
  }

  function populateSelects() {
    const opts = ForecastBD.opcionesFiltros(STATE.data);
    const fill = (id, key, items, labelAll) => {
      const sel = $fc(id);
      if (!sel) return;
      const prev = STATE.filtros[key] || "";
      if (prev && !items.includes(prev)) STATE.filtros[key] = "";
      sel.innerHTML =
        `<option value="">${fcEsc(labelAll)}</option>` +
        items
          .map(
            (x) =>
              `<option value="${fcEsc(x)}"${x === STATE.filtros[key] ? " selected" : ""}>${fcEsc(x)}</option>`,
          )
          .join("");
    };
    fill("fcFundo", "fundo", opts.fundos, "Todos");
    fill("fcCondicion", "condicion", opts.condiciones, "Todas");
    fill("fcVariedad", "variedad", opts.variedades, "Todas");
    fill("fcLicenciatario", "licenciatario", opts.licenciatarios, "Todos");
    fill("fcModulo", "modulo", opts.modulos, "Todos");
    fill("fcEnos", "enos", opts.enos, "Todas");
    syncWeeklyCampaignSelect();
  }

  function syncWeeklyCampaignSelect() {
    const sel = $fc("fcSemCamp");
    if (!sel || !STATE.data) return;
    const camps = ForecastBD.campaniasEnHorizonte(STATE.data, STATE.extendido);
    if (!camps.includes(STATE.campSemanal)) {
      STATE.campSemanal = camps.includes("27/28") ? "27/28" : camps[0] || "";
    }
    sel.innerHTML = camps
      .map(
        (c) =>
          `<option value="${fcEsc(c)}"${c === STATE.campSemanal ? " selected" : ""}>Campaña ${fcEsc(c)}</option>`,
      )
      .join("");
  }

  function wireOnce() {
    if (_wired) return;
    _wired = true;

    // Toggle horizonte 25/26–33/34 vs 25/26–39/40
    $fc("fcHorizonBtn")?.addEventListener("click", () => {
      STATE.extendido = !STATE.extendido;
      syncHorizonButtons();
      syncWeeklyCampaignSelect();
      render();
    });

    // Toggle Qali 187 ha
    $fc("fcQaliToggle")?.addEventListener("click", () => {
      STATE.incluirQali = !STATE.incluirQali;
      if (!STATE.incluirQali && STATE.filtros.fundo.toLowerCase() === "qali") {
        STATE.filtros.fundo = "";
        if ($fc("fcFundo")) $fc("fcFundo").value = "";
      }
      syncQaliButton();
      render();
    });

    // Selects de filtros
    [
      ["fcFundo", "fundo"],
      ["fcCondicion", "condicion"],
      ["fcVariedad", "variedad"],
      ["fcLicenciatario", "licenciatario"],
      ["fcModulo", "modulo"],
      ["fcEnos", "enos"],
    ].forEach(([id, key]) => {
      $fc(id)?.addEventListener("change", (e) => {
        STATE.filtros[key] = e.target.value;
        render();
      });
    });

    // Limpiar filtros
    $fc("fcClearFilters")?.addEventListener("click", () => {
      Object.keys(STATE.filtros).forEach((k) => (STATE.filtros[k] = ""));
      STATE.incluirQali = true;
      STATE.busquedaMatriz = "";
      [
        "fcFundo",
        "fcCondicion",
        "fcVariedad",
        "fcLicenciatario",
        "fcModulo",
        "fcEnos",
        "fcMatrixSearch",
      ].forEach((id) => {
        const el = $fc(id);
        if (el) el.value = "";
      });
      syncQaliButton();
      render();
    });

    // Subpestañas
    document.querySelectorAll("#page-forecast .fc-subtab").forEach((btn) => {
      btn.addEventListener("click", () => {
        STATE.subtab = btn.dataset.fctab;
        syncSubtabs();
        renderActivePane();
      });
    });

    // Búsqueda rápida en Matriz
    let _searchT = null;
    $fc("fcMatrixSearch")?.addEventListener("input", (e) => {
      STATE.busquedaMatriz = e.target.value.trim().toLowerCase();
      clearTimeout(_searchT);
      _searchT = setTimeout(() => renderMatriz(), 120);
    });

    // Botón contraer/expandir grupos de la Matriz (solo subtotales vs detalle completo)
    $fc("fcMatrixToggleGroups")?.addEventListener("click", () => {
      STATE.soloSubtotales = !STATE.soloSubtotales;
      STATE.collapsedGroups.clear();
      const btn = $fc("fcMatrixToggleGroups");
      if (btn) {
        btn.classList.toggle("active", STATE.soloSubtotales);
        btn.textContent = STATE.soloSubtotales
          ? "Expandir bloques"
          : "Solo subtotales";
      }
      renderMatriz();
    });

    // Delegación para contraer/expandir un grupo individual en la Matriz Excel
    $fc("fcMatrixTable")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-fcgroup]");
      if (!btn) return;
      const gid = btn.dataset.fcgroup;
      if (STATE.soloSubtotales) {
        STATE.soloSubtotales = false;
        const tbtn = $fc("fcMatrixToggleGroups");
        if (tbtn) {
          tbtn.classList.remove("active");
          tbtn.textContent = "Solo subtotales";
        }
        // Al salir de soloSubtotales, colapsar todos los demás excepto el clickeado
        document
          .querySelectorAll("#fcMatrixTable [data-fcgroup]")
          .forEach((el) => {
            if (el.dataset.fcgroup !== gid)
              STATE.collapsedGroups.add(el.dataset.fcgroup);
          });
      } else if (STATE.collapsedGroups.has(gid)) {
        STATE.collapsedGroups.delete(gid);
      } else {
        STATE.collapsedGroups.add(gid);
      }
      renderMatriz();
    });

    // Selector campaña semanal
    $fc("fcSemCamp")?.addEventListener("change", (e) => {
      STATE.campSemanal = e.target.value;
      renderSemanal();
    });

    // Exportar Excel
    $fc("fcExportBtn")?.addEventListener("click", exportarExcel);

    // Resize debounced para ECharts del módulo (recalcula etiquetas responsivas al cambiar ancho)
    let _rt = null;
    let _lastW = window.innerWidth;
    window.addEventListener("resize", () => {
      const page = $fc("page-forecast");
      if (!page || !page.classList.contains("active")) return;
      clearTimeout(_rt);
      _rt = setTimeout(() => {
        const w = window.innerWidth;
        const crossed = (w <= 768) !== (_lastW <= 768) || (w < 480) !== (_lastW < 480);
        _lastW = w;
        if (crossed) {
          renderActivePane();
        } else {
          if (typeof resizeAllCharts === "function") resizeAllCharts();
          if (typeof ForecastGenerador !== "undefined") ForecastGenerador.resize?.();
        }
      }, 150);
    });

    syncHorizonButtons();
    syncQaliButton();
    syncSubtabs();
  }

  function syncHorizonButtons() {
    const btn = $fc("fcHorizonBtn");
    if (!btn) return;
    const allC = STATE.data ? ForecastBD.campaniasEnHorizonte(STATE.data, true) : [];
    const comC = STATE.data ? ForecastBD.campaniasEnHorizonte(STATE.data, false) : [];
    const ini = allC[0] || "25/26";
    const finAll = allC[allC.length - 1] || "39/40";
    const finCom = comC[comC.length - 1] || finAll;
    const nAll = STATE.data ? allC.length : 15;
    const nCom = STATE.data ? comC.length : 9;
    btn.classList.toggle("active", STATE.extendido);
    btn.setAttribute("aria-pressed", STATE.extendido ? "true" : "false");
    btn.textContent = STATE.extendido
      ? `Horizonte: ${ini} – ${finAll} (${nAll} camp.) · Volver a ${finCom}`
      : `Ver hasta ${finAll} (${nAll} camp.)`;
    const lbl = $fc("fcHorizonTag");
    if (lbl) {
      lbl.textContent = STATE.extendido
        ? `Largo plazo · ${ini} a ${finAll} (${nAll} campañas)`
        : `Comercial · ${ini} a ${finCom} (${nCom} campañas)`;
    }
  }

  function syncQaliButton() {
    const btn = $fc("fcQaliToggle");
    if (!btn) return;
    btn.classList.toggle("active", STATE.incluirQali);
    btn.setAttribute("aria-pressed", STATE.incluirQali ? "true" : "false");
    btn.textContent = STATE.incluirQali
      ? "Qali (187 ha): Incluido"
      : "Qali (187 ha): Excluido (Solo ACP)";
  }

  function syncSubtabs() {
    document.querySelectorAll("#page-forecast .fc-subtab").forEach((b) => {
      const on = b.dataset.fctab === STATE.subtab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll("#page-forecast .fc-pane").forEach((p) => {
      p.classList.toggle("on", p.dataset.fcpane === STATE.subtab);
    });
  }

  function getComputedContext() {
    const f = currentFilterObj();
    const ops = ForecastBD.filtrarOperaciones(STATE.data, f);
    const wls = ForecastBD.filtrarWishList(STATE.data, f);
    const res = ForecastBD.resumenPorCampania(STATE.data, ops, wls, f);
    return { f, ops, wls, res };
  }

  function buildSimCtx(camps) {
    return {
      baseData: STATE.baseData,
      simData: STATE.data,
      config: STATE.simConfig,
      resumen: STATE.simResumen,
      camps,
      incluirQali: STATE.incluirQali,
      onChange: (nuevaConfig) => {
        STATE.simConfig = nuevaConfig;
        recalcularSimulacion(true);
      },
      onToggleQali: (checked, silent = false) => {
        STATE.incluirQali = Boolean(checked);
        if (!STATE.incluirQali && STATE.filtros.fundo.toLowerCase() === "qali") {
          STATE.filtros.fundo = "";
          if ($fc("fcFundo")) $fc("fcFundo").value = "";
        }
        syncQaliButton();
        if (!silent) render();
      },
      onGoSim: () => {
        if (typeof ForecastSimulador !== "undefined") {
          ForecastSimulador.setDrawerOpen?.(true);
        }
      },
      onGoHoja4: () => {
        STATE.subtab = "rend";
        syncSubtabs();
        renderActivePane();
        setTimeout(() => {
          const card = $fc("fcHoja4Card");
          if (card?.scrollIntoView) {
            card.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }, 60);
      },
    };
  }

  function render() {
    if (!STATE.data) return;
    const ctx = getComputedContext();
    renderKpis(ctx);
    renderActivePane(ctx);
  }

  function renderActivePane(ctxArg) {
    if (!STATE.data) return;
    const ctx = ctxArg || getComputedContext();
    if (typeof ForecastSimulador !== "undefined") {
      ForecastSimulador.sync(buildSimCtx(ctx.res.camps), STATE.subtab);
    }
    if (STATE.subtab === "resumen") renderResumenCharts(ctx);
    else if (STATE.subtab === "matriz") renderMatriz(ctx);
    else if (STATE.subtab === "rend") renderRendimientos(ctx);
    else if (STATE.subtab === "semanal") renderSemanal(ctx);
    else if (
      STATE.subtab === "generador" &&
      typeof ForecastGenerador !== "undefined" &&
      typeof ForecastGenerador.render === "function"
    ) {
      ForecastGenerador.render(STATE.baseData);
    } else if (
      STATE.subtab === "cortes" &&
      typeof ForecastPuente !== "undefined" &&
      typeof ForecastPuente.render === "function"
    ) {
      ForecastPuente.render();
    }
    setTimeout(() => {
      if (typeof resizeAllCharts === "function") resizeAllCharts();
    }, 30);
  }

  function renderKpis({ res }) {
    const k = res.kpis;
    const set = (id, v) => {
      const el = $fc(id);
      if (el) el.textContent = v;
    };
    set("fcKpiTotalT", `${fmtDec(k.totalT, DEC)} t`);
    set(
      "fcKpiTotalSub",
      `Promedio ${fmtDec(k.promAnualT, DEC)} t/camp. (${res.camps.length} camp.)`,
    );
    set("fcKpiPeakT", `${fmtDec(k.peakT, DEC)} t`);
    set(
      "fcKpiPeakSub",
      `Campaña ${k.peakCamp}${k.peakEnos ? ` · ${k.peakEnos}` : ""}`,
    );
    set("fcKpiHaFin", `${fmtDec(k.haFin, DEC)} ha`);
    const sign = k.haDelta >= 0 ? "+" : "";
    set(
      "fcKpiHaSub",
      `En ${k.campFin} (${sign}${fmtDec(k.haDelta, DEC)} ha vs ${k.campIni})`,
    );
    set("fcKpiTha", `${fmtDec(k.tHaProm, DEC)} t/ha`);
    set("fcKpiKplSub", `${fmtDec(k.kgPltProm, DEC)} kg/planta ajustado medio`);
    if (k.coberturaPct != null) {
      set("fcKpiWlPct", `${fmtDec(k.coberturaPct, DEC)}%`);
      const bSign = k.brechaWlT >= 0 ? "+" : "";
      set(
        "fcKpiWlSub",
        `Brecha ${bSign}${fmtDec(k.brechaWlT, DEC)} t${k.tieneSinWl ? " (WL hasta 33/34)" : ""}`,
      );
    } else {
      set("fcKpiWlPct", "—");
      set("fcKpiWlSub", "Sin filas de Wish List en selección");
    }
  }

  function renderResumenCharts({ res }) {
    if (typeof getChartInstance !== "function") return;
    const camps = res.camps;
    const serie = res.serie;

    // 1. Gráfico Oferta (ACP + Qali) vs Wish List + etiquetas ENOS
    const ch1 = getChartInstance("fcChartAnnual");
    if (ch1) {
      const enosByCamp = serie.map((x) => x.enos || "");
      const hasQali = serie.some((x) => x.qaliT > 0);
      const hasTerc = serie.some((x) => (x.tercerosT || 0) > 0);
      const hasWl = serie.some((x) => x.wlT > 0);
      const series = [
        {
          name: "ACP",
          type: "bar",
          stack: "oferta",
          barMaxWidth: 38,
          itemStyle: { color: "#0b5a4b", borderRadius: hasQali || hasTerc ? [0, 0, 0, 0] : [4, 4, 0, 0] },
          data: serie.map((x) => Number(x.acpT.toFixed(6))),
        },
      ];
      if (hasQali) {
        series.push({
          name: "Qali (187 ha)",
          type: "bar",
          stack: "oferta",
          barMaxWidth: 38,
          itemStyle: { color: "#2f9e83", borderRadius: hasTerc ? [0, 0, 0, 0] : [4, 4, 0, 0] },
          data: serie.map((x) => Number(x.qaliT.toFixed(6))),
        });
      }
      if (hasTerc) {
        series.push({
          name: "Terceros (Opcional)",
          type: "bar",
          stack: "oferta",
          barMaxWidth: 38,
          itemStyle: { color: "#4f7cac", borderRadius: [4, 4, 0, 0] },
          data: serie.map((x) => Number((x.tercerosT || 0).toFixed(6))),
        });
      }
      if (STATE.simResumen?.activo && STATE.baseData) {
        const baseFilter = { ...currentFilterObj(), enos: "" };
        const baseOps = ForecastBD.filtrarOperaciones(STATE.baseData, baseFilter);
        const baseRes = ForecastBD.resumenPorCampania(STATE.baseData, baseOps, [], baseFilter);
        const baseMap = new Map(baseRes.serie.map((x) => [x.campania, x.ofertaT]));
        series.push({
          name: "Base (sin simular)",
          type: "line",
          smooth: false,
          symbol: "diamond",
          symbolSize: 6,
          lineStyle: { color: "#64748b", width: 2, type: "dotted" },
          itemStyle: { color: "#64748b" },
          data: camps.map((c) => Number((baseMap.get(c) || 0).toFixed(6))),
        });
      }
      if (hasWl) {
        series.push({
          name: "Wish List (Comercial)",
          type: "line",
          smooth: false,
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { color: "#d97706", width: 2.5, type: "dashed" },
          itemStyle: { color: "#d97706", borderColor: "#fff", borderWidth: 1.5 },
          data: serie.map((x) => (x.wlT > 0 ? Number(x.wlT.toFixed(6)) : null)),
        });
      }
      const narrow1 = (ch1.getDom?.().clientWidth || window.innerWidth) < 480;
      ch1.setOption(
        {
          backgroundColor: "transparent",
          tooltip: {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const i = params[0]?.dataIndex ?? 0;
              const en = enosByCamp[i];
              const tot = serie[i]?.ofertaT || 0;
              let html = `<strong>Campaña ${fcEsc(camps[i])}</strong>${en ? ` · <span style="color:#51645c">${fcEsc(en)}</span>` : ""}<br/>`;
              params.forEach((p) => {
                if (p.value == null) return;
                html += `${p.marker} ${fcEsc(p.seriesName)}: <b>${fmtDec(p.value, DEC)} t</b><br/>`;
              });
              html += `<span style="color:#0b5a4b">Total oferta: <b>${fmtDec(tot, DEC)} t</b> (${fmtDec(serie[i]?.tHa, DEC)} t/ha)</span>`;
              return html;
            },
          },
          legend: {
            top: 2,
            left: "center",
            itemWidth: 12,
            itemHeight: 8,
            itemGap: narrow1 ? 10 : 14,
            textStyle: { fontSize: narrow1 ? 11 : 12 },
          },
          grid: {
            left: narrow1 ? 10 : 16,
            right: narrow1 ? 12 : 20,
            top: narrow1 ? 74 : 58,
            bottom: 14,
            containLabel: true,
          },
          xAxis: {
            type: "category",
            data: camps,
            axisLabel: {
              interval: 0,
              rotate: narrow1 ? 45 : camps.length > 10 ? 32 : 0,
              margin: 10,
              fontSize: narrow1 ? 10 : 11,
              color: "#17332b",
            },
          },
          yAxis: {
            type: "value",
            name: "Toneladas (t)",
            nameGap: 14,
            nameTextStyle: { fontSize: 10.5, color: "#465d54", padding: [0, 0, 2, 0] },
            axisLabel: { formatter: (v) => fmtInt(v), fontSize: narrow1 ? 10 : 11 },
            splitLine: { lineStyle: { color: "#edf1ee" } },
          },
          series,
        },
        true,
      );
    }

    // 2. Gráfico Evolución de Hectáreas por Variedad (Top 7 + Otras)
    const ch2 = getChartInstance("fcChartHaVar");
    if (ch2) {
      const varTotals = Object.create(null);
      serie.forEach((b) => {
        Object.entries(b.varHa).forEach(([v, ha]) => {
          varTotals[v] = (varTotals[v] || 0) + ha;
        });
      });
      const sortedVars = Object.entries(varTotals)
        .sort((a, b) => b[1] - a[1])
        .map(([v]) => v);
      const topVars = sortedVars.slice(0, 7);
      const hasOthers = sortedVars.length > 7;
      const names = hasOthers ? [...topVars, "Otras variedades"] : topVars;

      const seriesHa = names.map((vName, idx) => ({
        name: vName,
        type: "bar",
        stack: "ha",
        barMaxWidth: 36,
        itemStyle: { color: VAR_PALETTE[idx % VAR_PALETTE.length] },
        data: serie.map((b) => {
          if (vName !== "Otras variedades") {
            return Number((b.varHa[vName] || 0).toFixed(6));
          }
          const sumOther = Object.entries(b.varHa).reduce(
            (s, [k, val]) => (topVars.includes(k) ? s : s + val),
            0,
          );
          return Number(sumOther.toFixed(6));
        }),
      }));

      const narrow2 = (ch2.getDom?.().clientWidth || window.innerWidth) < 480;
      ch2.setOption(
        {
          backgroundColor: "transparent",
          tooltip: {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const i = params[0]?.dataIndex ?? 0;
              let html = `<strong>Superficie ${fcEsc(camps[i])} · ${fmtDec(serie[i]?.ha, DEC)} ha</strong><br/>`;
              params
                .filter((p) => Number(p.value) > 0)
                .forEach((p) => {
                  html += `${p.marker} ${fcEsc(p.seriesName)}: <b>${fmtDec(p.value, DEC)} ha</b><br/>`;
                });
              return html;
            },
          },
          legend: { bottom: 0, type: "scroll", itemWidth: 11, itemHeight: 8, textStyle: { fontSize: narrow2 ? 10.5 : 11.5 } },
          grid: {
            left: narrow2 ? 10 : 16,
            right: narrow2 ? 12 : 16,
            top: 44,
            bottom: 34,
            containLabel: true,
          },
          xAxis: {
            type: "category",
            data: camps,
            axisLabel: {
              interval: 0,
              rotate: narrow2 ? 45 : camps.length > 10 ? 32 : 0,
              margin: 10,
              fontSize: narrow2 ? 10 : 11,
              color: "#17332b",
            },
          },
          yAxis: {
            type: "value",
            name: "Hectáreas (ha)",
            nameGap: 14,
            nameTextStyle: { fontSize: 10.5, color: "#465d54", padding: [0, 0, 2, 0] },
            axisLabel: { formatter: (v) => fmtInt(v), fontSize: narrow2 ? 10 : 11 },
            splitLine: { lineStyle: { color: "#edf1ee" } },
          },
          series: seriesHa,
        },
        true,
      );
    }

    // 3. Tira de resumen ENOS por campaña en el panel Resumen
    const strip = $fc("fcEnosStrip");
    if (strip) {
      strip.innerHTML = serie
        .map(
          (b) =>
            `<div class="fc-enos-card"><span class="fc-enos-camp">${fcEsc(b.campania)}</span>${enosPillHtml(b.enos)}<strong>${fmtDec(b.ofertaT, DEC)} t</strong><small>${fmtDec(b.ha, DEC)} ha · ${fmtDec(b.tHa, DEC)} t/ha</small></div>`,
        )
        .join("");
    }
  }

  function fmtCellHtml(val, isEmptyDash = true) {
    if (val == null || !Number.isFinite(val)) {
      return isEmptyDash ? '<span class="fc-dash">—</span>' : "";
    }
    return fmtDec(val, DEC);
  }

  function renderMatriz(ctxArg) {
    const { ops, wls, res } = ctxArg || getComputedContext();
    const camps = res.camps;
    const enosByCamp = Object.fromEntries(
      res.serie.map((x) => [x.campania, x.enos]),
    );
    const model = ForecastBD.matrizExcelJerarquica(
      ops,
      wls,
      camps,
      STATE.busquedaMatriz,
    );
    const subCols = [
      { key: "ha", label: "HA" },
      { key: "t", label: "T" },
      { key: "tha", label: "T/HA" },
      { key: "kpl", label: "KG/PLT" },
    ];
    const isExcel = true;
    const showTotalCol = true;
    const totalColsCount = 4 + camps.length * subCols.length + 1;

    const countEl = $fc("fcMatrixCount");
    if (countEl) {
      countEl.textContent = `${model.totalCombinaciones} bloques OPERACIONES · formato jerárquico Excel (Wish List separado abajo)`;
    }

    const host = $fc("fcMatrixTable");
    if (!host) return;
    if (!model.fundos.length) {
      host.innerHTML =
        '<div class="fc-empty-msg">Sin filas para los filtros o búsqueda actual.</div>';
      return;
    }

    const renderDataCells = (byCamp, totalT, isWl = false, isBrecha = false) => {
      let html = "";
      camps.forEach((c) => {
        const d = byCamp[c];
        subCols.forEach((sc, idx) => {
          const sepCls = idx === 0 ? " fc-csep" : "";
          const val = d ? d[sc.key] : null;
          if (isBrecha && sc.key === "t" && val != null) {
            const bCls =
              val > 0.0001
                ? " fc-val-pos"
                : val < -0.0001
                  ? " fc-val-neg"
                  : "";
            const sign = val > 0 ? "+" : "";
            html += `<td class="${sepCls}${bCls}">${sign}${fmtDec(val, DEC)}</td>`;
          } else if (isWl && sc.key !== "t") {
            html += `<td class="${sepCls}"><span class="fc-dash">—</span></td>`;
          } else {
            const strongT = isExcel && sc.key === "t" && val != null ? " fc-col-t" : "";
            html += `<td class="${sepCls}${strongT}">${fmtCellHtml(val)}</td>`;
          }
        });
      });
      if (showTotalCol) {
        if (isBrecha) {
          const bCls =
            totalT > 0.0001
              ? " fc-val-pos"
              : totalT < -0.0001
                ? " fc-val-neg"
                : "";
          const sign = totalT > 0 ? "+" : "";
          html += `<td class="fc-csep fc-col-total${bCls}">${sign}${fmtDec(totalT, DEC)}</td>`;
        } else {
          html += `<td class="fc-csep fc-col-total">${fmtCellHtml(totalT)}</td>`;
        }
      }
      return html;
    };

    const headRow1 = [
      `<th rowspan="2" class="fc-s1 fc-th-left">FUNDO</th>`,
      `<th rowspan="2" class="fc-s2 fc-th-left">CONDICIÓN</th>`,
      `<th rowspan="2" class="fc-s3 fc-th-center">MÓD</th>`,
      `<th rowspan="2" class="fc-s4 fc-th-left">VARIEDAD</th>`,
      ...camps.map((c) => {
        const en = enosByCamp[c] || "";
        const hCls = enosHeaderClass(en);
        return `<th colspan="${subCols.length}" class="fc-csep fc-th-camp ${hCls}"><div class="fc-th-camp-top">CAMP. ${fcEsc(c)}</div>${en ? `<div class="fc-th-camp-enos">${fcEsc(String(en).toUpperCase())}</div>` : ""}</th>`;
      }),
      ...(showTotalCol
        ? [`<th rowspan="2" class="fc-csep fc-th-total">TOTAL (T)</th>`]
        : []),
    ].join("");

    const headRow2 = camps
      .map((c) =>
        subCols
          .map(
            (sc, idx) =>
              `<th class="fc-th-sub${idx === 0 ? " fc-csep" : ""}${isExcel && sc.key === "t" ? " fc-th-sub-t" : ""}">${fcEsc(sc.label)}</th>`,
          )
          .join(""),
      )
      .join("");

    const bodyParts = [];

    model.fundos.forEach((fGrp) => {
      const isQali = fGrp.fundo.toLowerCase() === "qali";
      fGrp.condiciones.forEach((cGrp) => {
        const collapsed =
          STATE.soloSubtotales || STATE.collapsedGroups.has(cGrp.id);
        bodyParts.push(
          `<tr class="fc-row-group">
            <td colspan="4" class="fc-s1 fc-group-cell">
              <button type="button" class="fc-group-btn" data-fcgroup="${fcEsc(cGrp.id)}" aria-expanded="${!collapsed}">
                <span class="fc-chev">${collapsed ? "▸" : "▾"}</span>
                <strong>${fcEsc(fGrp.fundo)}</strong>
                ${condBadgeHtml(cGrp.condicion)}
                <span class="fc-group-cnt">${cGrp.rows.length} bloques</span>
              </button>
            </td>
            <td colspan="${totalColsCount - 4}" class="fc-group-fill"></td>
          </tr>`,
        );

        if (!collapsed) {
          cGrp.rows.forEach((r, idx) => {
            bodyParts.push(
              `<tr class="fc-row-detail${idx % 2 === 1 ? " fc-zebra" : ""}">
                <td class="fc-s1 fc-td-left fc-td-fundo">${fcEsc(r.fundo)}</td>
                <td class="fc-s2 fc-td-left">${condBadgeHtml(r.condicion)}</td>
                <td class="fc-s3 fc-td-center fc-td-mod">${fcEsc(r.modulo)}</td>
                <td class="fc-s4 fc-td-left fc-td-var" title="${fcEsc(r.licenciatario || "")}">${fcEsc(r.variedad)}</td>
                ${renderDataCells(r.byCamp, r.total_t)}
              </tr>`,
            );
          });
        }

        // Subtotal por Condición (Total Convencional / Total Orgánico)
        bodyParts.push(
          `<tr class="fc-row-subcond">
            <td class="fc-s1 fc-td-left">${fcEsc(fGrp.fundo)}</td>
            <td colspan="3" class="fc-s2 fc-td-left">Total ${fcEsc(cGrp.condicion)}</td>
            ${renderDataCells(cGrp.subtotal.byCamp, cGrp.subtotal.total_t)}
          </tr>`,
        );
      });

      // Subtotal por Fundo (Total ACP / Total Qali / Total Terceros)
      bodyParts.push(
        `<tr class="fc-row-subfundo${isQali ? " fc-row-qali" : ""}">
          <td colspan="4" class="fc-s1 fc-td-left">TOTAL ${fcEsc(String(fGrp.fundo || "").toUpperCase())}</td>
          ${renderDataCells(fGrp.subtotal.byCamp, fGrp.subtotal.total_t)}
        </tr>`,
      );
    });

    // GRAN TOTAL OFERTA OPERACIONES (etiqueta fiel a los fundos visibles)
    const fundosVis = model.fundos.map((f) => f.fundo).filter(Boolean);
    const grandLbl =
      fundosVis.length === 1 && fundosVis[0].toLowerCase() === "acp"
        ? "Solo ACP"
        : fundosVis.join(" + ") || "Selección";
    bodyParts.push(
      `<tr class="fc-row-grand">
        <td colspan="4" class="fc-s1 fc-td-left">TOTAL OFERTA OPERACIONES (${fcEsc(grandLbl)})</td>
        ${renderDataCells(model.totalOferta.byCamp, model.totalOferta.total_t)}
      </tr>`,
    );

    // Sección separada Wish List (Comercial · Referencia) — nunca sumada a Oferta
    if (model.wishList.tieneDatos) {
      const wlCollapsed =
        STATE.soloSubtotales || STATE.collapsedGroups.has("WL_ALL");
      bodyParts.push(
        `<tr class="fc-row-wldiv">
          <td colspan="4" class="fc-s1 fc-group-cell">
            <button type="button" class="fc-group-btn fc-group-wl" data-fcgroup="WL_ALL" aria-expanded="${!wlCollapsed}">
              <span class="fc-chev">${wlCollapsed ? "▸" : "▾"}</span>
              <strong>Wish List (Comercial · Referencia)</strong>
            </button>
          </td>
          <td colspan="${totalColsCount - 4}" class="fc-wldiv-note">Separado de la Oferta Operativa (corrige el doble conteo de Total general del Excel)</td>
        </tr>`,
      );

      if (!wlCollapsed) {
        model.wishList.condiciones.forEach((wc) => {
          wc.rows.forEach((r, idx) => {
            bodyParts.push(
              `<tr class="fc-row-detail fc-row-wl-item${idx % 2 === 1 ? " fc-zebra" : ""}">
                <td class="fc-s1 fc-td-left">Wish List</td>
                <td class="fc-s2 fc-td-left">${condBadgeHtml(r.condicion)}</td>
                <td class="fc-s3 fc-td-center"><span class="fc-dash">—</span></td>
                <td class="fc-s4 fc-td-left fc-td-var">${fcEsc(r.variedad)}</td>
                ${renderDataCells(r.byCamp, r.total_t, true)}
              </tr>`,
            );
          });
          bodyParts.push(
            `<tr class="fc-row-subwl">
              <td class="fc-s1 fc-td-left">Wish List</td>
              <td colspan="3" class="fc-s2 fc-td-left">Total ${fcEsc(wc.condicion)} (WL)</td>
              ${renderDataCells(wc.subtotal.byCamp, wc.subtotal.total_t, true)}
            </tr>`,
          );
        });
      }

      bodyParts.push(
        `<tr class="fc-row-totalwl">
          <td colspan="4" class="fc-s1 fc-td-left">TOTAL WISH LIST (COMERCIAL)</td>
          ${renderDataCells(model.wishList.total.byCamp, model.wishList.total.total_t, true)}
        </tr>`,
      );

      bodyParts.push(
        `<tr class="fc-row-brecha">
          <td colspan="4" class="fc-s1 fc-td-left">BRECHA (Oferta − Wish List)</td>
          ${renderDataCells(model.wishList.brecha.byCamp, model.wishList.brecha.total_t, true, true)}
        </tr>`,
      );
    }

    host.innerHTML = `<table class="fc-xl-table fc-xl-matriz${isExcel ? " fc-xl-4col" : ""}">
      <thead>
        <tr>${headRow1}</tr>
        <tr>${headRow2}</tr>
      </thead>
      <tbody>${bodyParts.join("")}</tbody>
    </table>`;
  }

  function renderRendimientos(ctxArg) {
    const { ops, res } = ctxArg || getComputedContext();
    const camps = res.camps;
    const enosByCamp = Object.fromEntries(
      res.serie.map((x) => [x.campania, x.enos]),
    );
    const model = ForecastBD.cuadroRendimientosExcel(ops, camps);
    const isExcel = true;
    const subCols = [
      { key: "kpl", label: "KG/PLT" },
      { key: "tha", label: "T/HA" },
      { key: "t", label: "TONELADAS" },
      { key: "edad", label: "AÑO" },
    ];

    const host = $fc("fcRendTable");
    if (host) {
      if (!model.fundos.length) {
        host.innerHTML =
          '<div class="fc-empty-msg">Sin datos de rendimiento para los filtros actuales.</div>';
      } else {
        const headRow1 = [
          `<th rowspan="3" class="fc-rs1 fc-th-left">FUNDO</th>`,
          `<th rowspan="3" class="fc-rs2 fc-th-left">VARIEDAD</th>`,
          `<th rowspan="3" class="fc-rs3 fc-th-left">CONDICIÓN</th>`,
          `<th rowspan="3" class="fc-rs4 fc-th-center">MÓD</th>`,
          `<th rowspan="3" class="fc-th-num">PLANTAS/HA</th>`,
          `<th rowspan="3" class="fc-th-center">F. SIEMBRA</th>`,
          ...camps.map(
            (c) =>
              `<th colspan="${subCols.length}" class="fc-csep fc-th-rend-camp">CAMP. ${fcEsc(c)}</th>`,
          ),
        ].join("");

        const headRow2 = camps
          .map((c) => {
            const en = enosByCamp[c] || "—";
            return `<th colspan="${subCols.length}" class="fc-csep fc-th-rend-enos ${enosHeaderClass(en)}">${fcEsc(String(en).toUpperCase())}</th>`;
          })
          .join("");

        const headRow3 = camps
          .map(() =>
            subCols
              .map(
                (sc, idx) =>
                  `<th class="fc-th-sub${idx === 0 ? " fc-csep" : ""}${sc.key === "tha" ? " fc-th-sub-t" : ""}">${fcEsc(sc.label)}</th>`,
              )
              .join(""),
          )
          .join("");

        const renderRendCells = (byCamp, isSubtotal = false) =>
          camps
            .map((c) => {
              const d = byCamp[c];
              return subCols
                .map((sc, idx) => {
                  const sepCls = idx === 0 ? " fc-csep" : "";
                  if (!d)
                    return `<td class="${sepCls}"><span class="fc-dash">—</span></td>`;
                  if (sc.key === "edad") {
                    if (isSubtotal || d.edad == null)
                      return `<td class="${sepCls} fc-td-center"><span class="fc-dash">—</span></td>`;
                    return `<td class="${sepCls} fc-td-center"><span class="fc-age-chip">Año ${fcEsc(d.edad)}</span></td>`;
                  }
                  const val = d[sc.key];
                  const hl = isExcel && sc.key === "tha" && val != null ? " fc-col-t" : "";
                  return `<td class="${sepCls}${hl}">${fmtCellHtml(val)}</td>`;
                })
                .join("");
            })
            .join("");

        const bodyParts = [];
        model.fundos.forEach((fGrp) => {
          const isQali = fGrp.fundo.toLowerCase() === "qali";
          let prevVar = null;
          fGrp.rows.forEach((r, idx) => {
            const varBreak = prevVar !== null && prevVar !== r.variedad ? " fc-var-sep" : "";
            prevVar = r.variedad;
            bodyParts.push(
              `<tr class="fc-row-detail${idx % 2 === 1 ? " fc-zebra" : ""}${varBreak}">
                <td class="fc-rs1 fc-td-left fc-td-fundo">${fcEsc(r.fundo)}</td>
                <td class="fc-rs2 fc-td-left fc-td-var">${fcEsc(r.variedad)}</td>
                <td class="fc-rs3 fc-td-left">${condBadgeHtml(r.condicion)}</td>
                <td class="fc-rs4 fc-td-center fc-td-mod">${fcEsc(r.modulo)}</td>
                <td>${fmtCellHtml(r.plantas_ha)}</td>
                <td class="fc-td-center fc-td-date">${fcEsc(r.fecha_siembra)}</td>
                ${renderRendCells(r.byCamp, false)}
              </tr>`,
            );
          });
          bodyParts.push(
            `<tr class="fc-row-subfundo${isQali ? " fc-row-qali" : ""}">
              <td colspan="4" class="fc-rs1 fc-td-left">PROMEDIO / TOTAL ${fcEsc(String(fGrp.fundo || "").toUpperCase())}</td>
              <td colspan="2" class="fc-td-center"><span class="fc-dash">—</span></td>
              ${renderRendCells(fGrp.subtotal.byCamp, true)}
            </tr>`,
          );
        });

        if (model.fundos.length > 1) {
          bodyParts.push(
            `<tr class="fc-row-grand">
              <td colspan="4" class="fc-rs1 fc-td-left">TOTAL / PROMEDIO PONDERADO</td>
              <td colspan="2" class="fc-td-center"><span class="fc-dash">—</span></td>
              ${renderRendCells(model.totalGeneral.byCamp, true)}
            </tr>`,
          );
        }

        host.innerHTML = `<table class="fc-xl-table fc-xl-rend${isExcel ? " fc-xl-4col" : ""}">
          <thead>
            <tr>${headRow1}</tr>
            <tr>${headRow2}</tr>
            <tr>${headRow3}</tr>
          </thead>
          <tbody>${bodyParts.join("")}</tbody>
        </table>`;
      }
    }

    // Tabla Hoja4 interactiva (el Simulador global se sincroniza en render/renderActivePane)
    if (typeof ForecastSimulador !== "undefined") {
      ForecastSimulador.renderHoja4Body?.(STATE.data?.paramEnos, STATE.simConfig?.paramOverrides);
    } else {
      const tbody = $fc("fcParamEnosBody");
      if (tbody) {
        const params = STATE.data?.paramEnos || [];
        tbody.innerHTML = params
          .map(
            (p) => `<tr>
            <td class="fc-td-left"><strong>${fcEsc(p.variedad)}</strong></td>
            <td class="fc-td-center">Camp. ${fcEsc(p.edad_campania)}</td>
            <td>${fmtInt(p.plantas_ha)}</td>
            <td>${fmtCellHtml(p.kg_plt_conv)}</td><td>${fmtCellHtml(p.t_ha_conv)}</td>
            <td>${fmtCellHtml(p.kg_plt_org)}</td><td>${fmtCellHtml(p.t_ha_org)}</td>
            <td class="fc-csep">${fmtCellHtml(p.f_neutro)}</td><td>${fmtCellHtml(p.f_nino_mod)}</td>
            <td>${fmtCellHtml(p.f_nino_fuerte)}</td><td>${fmtCellHtml(p.f_nino_muy_fuerte)}</td>
            <td>${fmtCellHtml(p.f_nina_fuerte)}</td>
          </tr>`,
          )
          .join("");
      }
    }
  }

  function renderSemanal(ctxArg) {
    const { ops, wls } = ctxArg || getComputedContext();
    const sem = ForecastBD.distribucionSemanal(
      STATE.data,
      ops,
      wls,
      STATE.campSemanal,
    );
    const ch =
      typeof getChartInstance === "function"
        ? getChartInstance("fcChartWeekly")
        : null;
    if (ch) {
      const hasQali = sem.qali.some((v) => v > 0);
      const hasTerc = (sem.terceros || []).some((v) => v > 0);
      const series = [
        {
          name: "ACP",
          type: "bar",
          stack: "sem",
          itemStyle: { color: "#0b5a4b" },
          data: sem.acp,
        },
      ];
      if (hasQali) {
        series.push({
          name: "Qali (187 ha)",
          type: "bar",
          stack: "sem",
          itemStyle: { color: "#2f9e83" },
          data: sem.qali,
        });
      }
      if (hasTerc) {
        series.push({
          name: "Terceros (Opcional)",
          type: "bar",
          stack: "sem",
          itemStyle: { color: "#4f7cac" },
          data: sem.terceros,
        });
      }
      series.push({
        name: "Oferta Total",
        type: "line",
        smooth: true,
        showSymbol: false,
        lineStyle: { color: "#123a30", width: 2 },
        data: sem.total,
      });
      if (sem.tieneWl) {
        series.push({
          name: "Wish List",
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { color: "#d97706", width: 2.5, type: "dashed" },
          data: sem.wl,
        });
      }

      const narrowW = (ch.getDom?.().clientWidth || window.innerWidth) < 520;
      ch.setOption(
        {
          backgroundColor: "transparent",
          tooltip: {
            trigger: "axis",
            axisPointer: { type: "cross" },
            formatter: (params) => {
              const lbl = params[0]?.axisValueLabel || "";
              let html = `<strong>Semana ${fcEsc(lbl)} · Campaña ${fcEsc(STATE.campSemanal)}</strong><br/>`;
              params.forEach((p) => {
                if (p.value == null) return;
                html += `${p.marker} ${fcEsc(p.seriesName)}: <b>${fmtDec(p.value, DEC)} t</b><br/>`;
              });
              return html;
            },
          },
          legend: {
            top: 2,
            left: "center",
            itemWidth: 12,
            itemHeight: 8,
            textStyle: { fontSize: narrowW ? 11 : 12 },
          },
          grid: {
            left: narrowW ? 10 : 16,
            right: narrowW ? 12 : 18,
            top: narrowW ? 74 : 58,
            bottom: 16,
            containLabel: true,
          },
          xAxis: {
            type: "category",
            data: sem.etiquetas,
            axisLabel: {
              interval: narrowW ? 3 : 1,
              rotate: narrowW ? 40 : 0,
              fontSize: 10,
            },
          },
          yAxis: {
            type: "value",
            name: "t/semana",
            nameGap: 14,
            nameTextStyle: { fontSize: 10.5, color: "#465d54", padding: [0, 0, 2, 0] },
            axisLabel: { formatter: (v) => fmtInt(v), fontSize: narrowW ? 10 : 11 },
            splitLine: { lineStyle: { color: "#edf1ee" } },
          },
          series,
        },
        true,
      );
    }

    const wlNote = $fc("fcSemWlNote");
    if (wlNote) {
      wlNote.textContent = sem.tieneWl
        ? `Campaña ${STATE.campSemanal}: Oferta semanal ${fmtDec(sem.total.reduce((a, b) => a + b, 0), DEC)} t vs Wish List ${fmtDec(sem.wl.reduce((a, b) => a + b, 0), DEC)} t.`
        : `Campaña ${STATE.campSemanal}: Oferta semanal ${fmtDec(sem.total.reduce((a, b) => a + b, 0), DEC)} t (esta campaña no trae Wish List en el Excel).`;
    }

    // Panel de Alertas de Calidad del Excel
    const alList = $fc("fcAlertsList");
    if (alList) {
      const alertas = STATE.data?.alertas || [];
      alList.innerHTML = alertas
        .map((a) => {
          const sevLow = String(a.severidad || "").toLowerCase().trim();
          const sevCls = /^(alta|revisar|media|aviso|baja|info)$/.test(sevLow) ? sevLow : "info";
          return `<div class="fc-alert-item fc-sev-${sevCls}">
            <div class="fc-alert-head">
              <span class="fc-alert-badge">${fcEsc(String(a.severidad || "").toUpperCase())}</span>
              <strong>${fcEsc(a.categoria)}</strong>
              <span class="fc-alert-ref">${fcEsc(a.hoja)} · ${fcEsc(a.referencia)} (${fcEsc(a.campania)})</span>
            </div>
            <p>${fcEsc(a.detalle)}</p>
          </div>`;
        })
        .join("");
    }
  }

  async function exportarExcel() {
    if (_exportando || !STATE.data || typeof XlBook !== "function") return;
    _exportando = true;
    try {
      const { ops, res } = getComputedContext();
      const camps = res.camps;
      const book = new XlBook({ title: "Forecast Arándano" });

      // Hoja 1: Resumen Plurianual
      const simNom =
        STATE.simResumen?.activo && typeof ForecastSimulador !== "undefined"
          ? ForecastSimulador.getEscenarioNombre() || "Simulación ENOS activa"
          : "Corte base (sin simulación)";
      const sh1 = book.addSheet("Resumen_Plurianual");
      const rangoCamps = camps.length ? `${camps[0]}–${camps[camps.length - 1]}` : "Sin campañas";
      const tieneTerc = res.serie.some((b) => (b.tercerosT || 0) > 0);
      sh1.set(1, 1, "Forecast Arándano · Resumen Plurianual (solo Arándano)", XL.title);
      sh1.set(
        2,
        1,
        `Origen: ${STATE.data.meta?.archivo_origen || "Parquet"} | Escenario: ${simNom} | Horizonte: ${rangoCamps} | Qali 187: ${STATE.incluirQali ? "Incluido" : "Excluido"}`,
        XL.subtitle,
      );
      const sh1Headers = [
        "Campaña",
        "Fase ENOS",
        "ACP (t)",
        "Qali (t)",
        ...(tieneTerc ? ["Terceros (t)"] : []),
        "Total Oferta (t)",
        "Wish List (t)",
        "Brecha vs WL (t)",
        "Superficie (ha)",
        "t/ha",
        "kg/Planta",
      ];
      const sh1Formats = [
        "text",
        "text",
        "dec2",
        "dec2",
        ...(tieneTerc ? ["dec2"] : []),
        "dec2",
        "dec2",
        "dec2",
        "dec2",
        "dec2",
        "dec2",
      ];
      xlTable(sh1, 4, 1, {
        headers: sh1Headers,
        rows: res.serie.map((b) => [
          b.campania,
          b.enos || "—",
          b.acpT,
          b.qaliT,
          ...(tieneTerc ? [b.tercerosT || 0] : []),
          b.ofertaT,
          b.wlT > 0 ? b.wlT : null,
          b.wlT > 0 ? b.ofertaT - b.wlT : null,
          b.ha,
          b.ha > 0 ? b.tHa : null,
          b.plantas > 0 ? b.kgPlt : null,
        ]),
        formats: sh1Formats,
      });

      // Hoja 2: Matriz Forecast (Toneladas)
      const sh2 = book.addSheet("Matriz_Toneladas");
      sh2.set(1, 1, "Matriz Forecast Arándano (Toneladas por Bloque y Campaña)", XL.title);
      const mat = ForecastBD.matrizForecast(ops, camps);
      xlTable(sh2, 3, 1, {
        headers: ["Fundo", "Condición", "Módulo", "Variedad", "Licenciatario", ...camps, "Total (t)"],
        rows: mat.map((r) => [
          r.fundo,
          r.condicion,
          r.modulo,
          r.variedad,
          r.licenciatario,
          ...camps.map((c) => r[`t_${c}`]),
          r.total_t,
        ]),
        formats: ["text", "text", "text", "text", "text", ...camps.map(() => "dec2"), "dec2"],
      });

      // Hoja 3: Parámetros Hoja4 (ENOS · Columnas oficiales Q:AB)
      const sh3 = book.addSheet("Parametros_ENOS");
      sh3.set(1, 1, "Parámetros de Maduración y Clima ENOS (Hoja4 · Q:AB)", XL.title);
      xlTable(sh3, 3, 1, {
        headers: [
          "Variedad",
          "Año",
          "Plantas/ha",
          "kg/Plt Conv",
          "kg/Plt Org",
          "Neutro",
          "Niño Mod.",
          "Niño Fuerte",
          "Niño Muy Fuerte",
          "Niña Fuerte / Muy Fuerte",
        ],
        rows: (STATE.data.paramEnos || []).map((p) => [
          p.variedad,
          p.edad_campania,
          p.plantas_ha,
          p.kg_plt_conv,
          p.kg_plt_org,
          p.f_neutro,
          p.f_nino_mod,
          p.f_nino_fuerte,
          p.f_nino_muy_fuerte,
          p.f_nina_fuerte,
        ]),
        formats: ["text", "int", "int", "dec2", "dec2", "pct", "pct", "pct", "pct", "pct"],
      });

      // Hoja 4: Alertas de Auditoría
      const sh4 = book.addSheet("Alertas_Auditoria");
      sh4.set(1, 1, "Alertas Detectadas en el Excel Fuente (para revisión)", XL.title);
      xlTable(sh4, 3, 1, {
        headers: ["Severidad", "Categoría", "Hoja", "Referencia", "Campaña", "Detalle"],
        rows: (STATE.data.alertas || []).map((a) => [
          a.severidad,
          a.categoria,
          a.hoja,
          a.referencia,
          a.campania,
          a.detalle,
        ]),
        formats: ["text", "text", "text", "text", "text", "text"],
      });

      const suf = camps.length
        ? `${String(camps[0]).slice(0, 2)}-${String(camps[camps.length - 1]).slice(0, 2)}`
        : STATE.extendido
          ? "25-39"
          : "25-33";
      const fname = `Forecast_Arandano_${suf}.xlsx`;
      await book.download(fname);
      if (typeof showToast === "function") {
        showToast(`Excel exportado: ${fname}`, "ok");
      }
    } catch (err) {
      if (typeof showToast === "function") {
        showToast(`No se pudo exportar Excel: ${err.message}`, "err");
      }
    } finally {
      _exportando = false;
    }
  }

  return { init, render, recargar };
})();
