// HISTÓRICO Y PRODUCTIVIDAD — la vista nueva (pestañas, hallazgos, ranking por módulo)
// Solo es la presentación de la pantalla «Histórico y Productividad» (diseño nuevo: cabecera, filtros, seis indicadores y tres pestañas). Los datos y
// los cálculos son los de siempre (productivityRows, productivityTotals, historyPerformanceRows, filteredHistory…, de app.js): este archivo no cambia ninguno.
// Lo único nuevo son tres lecturas de esos mismos datos: la superficie y las plantas de los indicadores, la lista «Hallazgos verificables» (reglas
// simples, cada una con su cuenta a la vista) y el ranking de t/ha por módulo. Se engancha a renderHistory (app.js) para repintarse con ella.
// Se carga justo después de app.js (ver el arranque en index.html), antes que historicoBD.js.
const HistView = (() => {
  const TABS = ["expl", "vision", "diag"]; // el Explorador detallado va primero y es la que se abre siempre
  const MIN_HA_MODULE = 3; // módulos con menos hectáreas no entran al ranking (un par de bloques chicos no dice nada)
  const MAX_MODULES = 14;
  const GOOD = "#0b5a4b",
    LOW = "#8fbcae",
    AVG = "#f2b36b";
  let tab = TABS[0];

  const mKg = (v) =>
    v >= 1e6 ? `${(v / 1e6).toFixed(1)} M kg` : `${fmt(Math.round(v))} kg`;
  const selCamp = () => ($("hKpiCampaign") ? $("hKpiCampaign").value : "");
  // Orden de una semana dentro de la campaña (arranca en la semana 17 y cruza el cambio de año).
  const weekPos = (w) => (w >= 17 ? w - 17 : w + 35);

  // ---- pestañas -------------------------------------------------------------
  function setTab(t) {
    if (!TABS.includes(t)) t = TABS[0];
    tab = t;
    document.querySelectorAll("[data-hxtab]").forEach((b) => {
      const on = b.dataset.hxtab === t;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    document
      .querySelectorAll("[data-hxpane]")
      .forEach((p) => p.classList.toggle("on", p.dataset.hxpane === t));
    const page = $("page-history");
    if (page) {
      // en pantallas de 1400 × 800 o más, la Visión ejecutiva y el Explorador se ajustan al alto de la ventana (styles.css)
      page.classList.toggle("hx-vision", t === "vision");
      page.classList.toggle("hx-expl", t === "expl");
    }
    // Un gráfico dibujado con su panel oculto queda a tamaño 0: se ajusta al mostrarlo (y se vuelven a medir los de historicoGraficos.js).
    setTimeout(() => {
      resizeAllCharts();
      if (typeof hgRenderBlock === "function") {
        try {
          hgRenderBlock();
        } catch (e) {
          console.warn(e.message);
        }
      }
      if (t === "vision") renderModuleChart();
    }, 0);
  }

  // ---- cabecera: de dónde salen los datos ----------------------------------------
  function renderSource() {
    const p =
      typeof loadPersistedHistory === "function"
        ? loadPersistedHistory()
        : null;
    const hn = p && p.fileName ? String(p.fileName) : "";
    const hist = state.history.length
      ? hn.startsWith("BD · ")
        ? `base ${hn.slice(4)}`
        : hn || "archivo subido"
      : "sin histórico";
    const bn =
      typeof _persistedBudget !== "undefined" &&
      _persistedBudget &&
      _persistedBudget.stats
        ? _persistedBudget.stats.fileName
        : "";
    const bud =
      DATA.rows && DATA.rows.length ? bn || "cargado" : "sin presupuesto";
    const el = $("hxSource");
    if (el) {
      el.textContent = `Histórico: ${hist} · Presupuesto: ${bud}`;
      el.classList.toggle(
        "none",
        !state.history.length && !(DATA.rows && DATA.rows.length),
      );
    }
    const note = $("hxTabNote");
    if (note)
      note.textContent = state.history.length
        ? `${fmt(state.history.length)} filas semanales de histórico`
        : "Sin histórico cargado";
  }

  // ---- indicadores nuevos (superficie y plantas) ----------------------------------
  function renderKpiExtras() {
    const all = productivityRowsWithHistory();
    const sel = selCamp();
    const pt = productivityTotals(
      sel ? all.filter((r) => r.campaign === sel) : all,
    );
    if ($("hkHa"))
      $("hkHa").textContent = pt.ha > 0 ? fmt(Math.round(pt.ha)) : "—";
    if ($("hkPlants"))
      $("hkPlants").textContent =
        pt.plants > 0 ? fmt(Math.round(pt.plants)) : "—";
    const scope = sel ? `Campaña ${sel}` : "Todas las campañas";
    if ($("hkTotalCap"))
      $("hkTotalCap").textContent =
        `${scope} · ${DATA.rows && DATA.rows.length ? "cosechado y proyectado" : "cosechado"}`;
    if ($("hkHaCap"))
      $("hkHaCap").textContent = pt.sinHa
        ? `${scope} · ${pt.sinHa} bloque${pt.sinHa === 1 ? "" : "s"} sin hectáreas`
        : `${scope} · hectáreas con producción`;
    if ($("hkPlantsCap"))
      $("hkPlantsCap").textContent = pt.sinPl
        ? `${scope} · ${pt.sinPl} bloque${pt.sinPl === 1 ? "" : "s"} sin plantas`
        : `${scope} · plantas con producción`;
    if ($("hkVarCap"))
      $("hkVarCap").textContent = "Kilos de la campaña frente a la anterior";
  }

  // ---- datos de campañas (los mismos del gráfico «Desempeño por campaña») ----------------
  function campStats() {
    const rs = historyPerformanceRows();
    const camps = uniq(rs.map((r) => r.campaign)).sort(
      (a, b) => campaignOrder(a) - campaignOrder(b),
    );
    return camps.map((c) => {
      const t = productivityTotals(rs.filter((r) => r.campaign === c));
      return {
        c,
        ord: campaignOrder(c),
        kg: t.kg,
        tha: t.tha,
        kpl: t.kpl,
        ha: t.ha,
      };
    });
  }
  // Kg del presupuesto de una campaña con los filtros de la pantalla (menos el de Campaña), como el resto de la pantalla.
  function budgetKg(camp) {
    const rows = (DATA.histProductivity || []).filter(
      (r) => r.campaign === camp,
    );
    if (!rows.length) return null;
    const f = filterRows(rows, HISTORICO_PRODUCTIVITY_FILTER_FIELDS, (r) =>
      historySectorAccept(r.empresa, r.module, r.variety),
    ).map(yieldStoredRowOwn);
    return productivityTotals(f).kg || null;
  }

  // ---- hallazgos ---------------------------------------------------------------
  // Reglas simples sobre los datos filtrados de la pantalla. Cada una dice qué se contó, para poder comprobarla a mano.
  function findings() {
    const out = [];
    const stats = campStats();
    const cur = currentCampaignLabel(),
      curOrd = campaignOrder(cur);
    const done = stats.filter((s) => s.ord < curOrd && s.kg > 0);

    if (done.length) {
      const top = done.reduce((a, b) => (b.kg > a.kg ? b : a));
      out.push({
        k: "ok",
        i: "✓",
        t: `${top.c} es la mayor campaña cosechada: ${mKg(top.kg)}`,
        d: `Regla: suma de kg de cada campaña anterior a la en curso (${done.length} campañas con datos).`,
      });
    }
    const withTha = done.filter((s) => s.tha != null);
    if (withTha.length >= 2) {
      const hi = withTha.reduce((a, b) => (b.tha > a.tha ? b : a)),
        lo = withTha.reduce((a, b) => (b.tha < a.tha ? b : a));
      out.push({
        k: "info",
        i: "↗",
        t: `Mejor rendimiento: ${hi.c} con ${f1(hi.tha)} t/ha; el más bajo, ${lo.c} con ${f1(lo.tha)} t/ha`,
        d: "Regla: toneladas ÷ hectáreas de cada campaña completa (cociente de totales, no promedio de bloques).",
      });
    }
    // Avance de la campaña en curso frente al presupuesto
    const hist = filteredHistory();
    const real = hist.filter((r) => r.campaign === cur);
    const realKg = real.reduce((a, r) => a + (+r.kg || 0), 0);
    const budKg = budgetKg(cur);
    if (realKg > 0 && budKg) {
      const last = real.reduce(
        (m, r) => (weekPos(r.week) > weekPos(m) ? r.week : m),
        real[0].week,
      );
      out.push({
        k: realKg / budKg < 0.5 ? "warn" : "info",
        i: "◔",
        t: `${cur} en curso: ${mKg(realKg)} cosechados hasta la semana ${last}, ${((100 * realKg) / budKg).toFixed(1)} % del presupuesto (${mKg(budKg)})`,
        d: "Regla: kg reales del histórico de la campaña ÷ kg del presupuesto de la misma campaña. La campaña sigue abierta: no es un cierre.",
      });
    }
    // Pico de la campaña elegida (o la en curso / la última con datos)
    const campPick = selCamp() || cur;
    const rows = hist.filter((r) => r.campaign === campPick);
    if (rows.length) {
      const byW = new Map();
      rows.forEach((r) =>
        byW.set(r.week, (byW.get(r.week) || 0) + (+r.kg || 0)),
      );
      const tot = [...byW.values()].reduce((a, b) => a + b, 0);
      if (tot > 0) {
        const [pw, pk] = [...byW.entries()].reduce((a, b) =>
          b[1] > a[1] ? b : a,
        );
        out.push({
          k: "info",
          i: "▲",
          t: `Pico de ${campPick}: semana ${pw} con ${mKg(pk)} (${((100 * pk) / tot).toFixed(0)} % de lo cosechado)`,
          d: "Regla: la semana con más kg del histórico de esa campaña (con los filtros de la pantalla).",
        });
      }
    }
    // Módulos de la campaña elegida
    const mods = moduleRows(campPick);
    if (mods.length >= 2) {
      const hi = mods[0],
        lo = mods[mods.length - 1];
      out.push({
        k: "ok",
        i: "≋",
        t: `Módulo ${hi.m} lidera ${campPick} con ${f1(hi.tha)} t/ha; ${lo.m} cierra con ${f1(lo.tha)} t/ha`,
        d: `Regla: t/ha por módulo con al menos ${MIN_HA_MODULE} ha (${mods.length} módulos).`,
      });
    }
    out.push({
      k: "none",
      i: "i",
      t: "Sin inferencia agronómica",
      d: "Las diferencias entre campañas, módulos o variedades no se atribuyen a causas (clima, manejo, edad) que estos datos no miden.",
    });
    return out;
  }

  function renderFindings() {
    const ul = $("hxFindings");
    if (!ul) return;
    const has = state.history.length || (DATA.rows && DATA.rows.length);
    let list = has ? findings() : [];
    if (!list.length || (list.length === 1 && list[0].k === "none")) {
      list = [
        {
          k: "none",
          i: "!",
          t: "Sin conclusiones calculables",
          d: "Carga el histórico y el presupuesto para activar los hallazgos basados en reglas verificables.",
        },
        ...list,
      ];
    }
    ul.innerHTML = list
      .map(
        (x) =>
          `<li class="hx-find k-${x.k}"><span class="hx-find-ico" aria-hidden="true">${x.i}</span><div><b>${escapeHtml(x.t)}</b><span>${escapeHtml(x.d)}</span></div></li>`,
      )
      .join("");
  }

  // ---- ranking de t/ha por módulo -------------------------------------------------
  function moduleRows(camp) {
    const all = productivityRowsWithHistory();
    const rs = camp ? all.filter((r) => r.campaign === camp) : all;
    const by = new Map();
    rs.forEach((r) => {
      const m = norm(r.module);
      if (!m || isNurseryModule(m)) return;
      if (!by.has(m)) by.set(m, []);
      by.get(m).push(r);
    });
    return [...by.entries()]
      .map(([m, list]) => {
        const t = productivityTotals(list);
        return { m, tha: t.tha, ha: t.ha, kg: t.kg };
      })
      .filter((x) => x.tha != null && x.ha >= MIN_HA_MODULE)
      .sort((a, b) => b.tha - a.tha);
  }

  function renderModuleChart() {
    const chart = getChartInstance("hxModuleChart");
    if (!chart) return;
    const camp = selCamp();
    const rows = moduleRows(camp).slice(0, MAX_MODULES);
    if ($("hxModuleSub"))
      $("hxModuleSub").textContent =
        `Ranking por t/ha, no por tamaño del módulo · ${camp ? "campaña " + camp : "todas las campañas"} · módulos con al menos ${MIN_HA_MODULE} ha`;
    const fs = fontScale();
    if (!rows.length) {
      chart.clear();
      chart.setOption(
        {
          graphic: {
            type: "text",
            left: "center",
            top: "middle",
            style: {
              text: "Sin productividad calculable\nCarga producción y superficie por módulo",
              fill: "#6d7f78",
              fontSize: Math.round(12 * fs),
              textAlign: "center",
              lineHeight: Math.round(18 * fs),
            },
          },
        },
        true,
      );
      return;
    }
    const tot = productivityTotals(
      camp
        ? productivityRowsWithHistory().filter((r) => r.campaign === camp)
        : productivityRowsWithHistory(),
    );
    const avg = tot.tha;
    const asc = [...rows].reverse(); // el eje de categorías dibuja de abajo hacia arriba: el primero del ranking queda arriba
    chart.setOption(
      {
        backgroundColor: "transparent",
        animation: false,
        grid: { left: 8, right: 52, top: 26, bottom: 18, containLabel: true },
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: (ps) => {
            const x = rows.find((r) => r.m === ps[0].name);
            return x
              ? `<b>Módulo ${escapeHtml(x.m)}</b><br>${f1(x.tha)} t/ha<br>${fmt(Math.round(x.ha))} ha · ${mKg(x.kg)}`
              : "";
          },
        },
        xAxis: {
          type: "value",
          axisLabel: { color: "#6d7f78", fontSize: Math.round(10 * fs) },
          splitLine: { lineStyle: { color: "#eef2f0" } },
        },
        yAxis: {
          type: "category",
          data: asc.map((r) => r.m),
          axisTick: { show: false },
          axisLine: { lineStyle: { color: "#dbe6e1" } },
          axisLabel: { color: "#26344a", fontSize: Math.round(11 * fs) },
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 16,
            data: asc.map((r) => ({
              value: +r.tha.toFixed(2),
              itemStyle: {
                color: avg != null && r.tha >= avg ? GOOD : LOW,
                borderRadius: [0, 4, 4, 0],
              },
            })),
            label: {
              show: true,
              position: "right",
              color: "#26344a",
              fontSize: Math.round(10 * fs),
              formatter: (p) => Number(p.value).toFixed(1),
            },
            markLine:
              avg != null
                ? {
                    symbol: "none",
                    silent: true,
                    lineStyle: { color: AVG, type: "dashed", width: 1.5 },
                    label: {
                      formatter: `Promedio ${f1(avg)}`,
                      color: "#a16207",
                      fontSize: Math.round(10 * fs),
                    },
                    data: [{ xAxis: +avg.toFixed(2) }],
                  }
                : undefined,
          },
        ],
      },
      true,
    );
  }

  // ---- todo junto ----------------------------------------------------------------
  function render() {
    if (!$("hxFindings")) return;
    renderSource();
    renderKpiExtras();
    renderFindings();
    renderModuleChart();
  }

  function init() {
    document
      .querySelectorAll("[data-hxtab]")
      .forEach((b) =>
        b.addEventListener("click", () => setTab(b.dataset.hxtab)),
      );
    $("hxLoad")?.addEventListener("click", () => $("openDataDrawer")?.click());
    $("hKpiCampaign")?.addEventListener("change", () => {
      renderKpiExtras();
      renderFindings();
      renderModuleChart();
    });
    // Se repinta cada vez que app.js repinta Histórico (filtros, histórico nuevo, cambio de pantalla).
    const base = renderHistory;
    renderHistory = function () {
      const r = base.apply(this, arguments);
      try {
        render();
      } catch (e) {
        console.warn("Histórico: " + e.message);
      }
      return r;
    };
    // Las tarjetas se reparten el alto de la ventana: cuando cambia su tamaño (ventana, barra de la base, letra grande) se vuelven a medir los gráficos.
    if (typeof ResizeObserver === "function") {
      let t = null;
      const ro = new ResizeObserver(() => {
        clearTimeout(t);
        t = setTimeout(resizeAllCharts, 60);
      });
      document
        .querySelectorAll(".hx-pane, #page-history .hx-card")
        .forEach((e) => ro.observe(e));
    }
    setTab(tab);
    renderHistory();
  }

  return { init, setTab, render };
})();

HistView.init();
