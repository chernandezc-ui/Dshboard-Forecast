// VISTA · SIMULADOR ESTRATÉGICO (Opción A + B: Conmutador Global Oficial/Simulador + Drawer Laboratorio en Vivo)
// Opera sobre ForecastMotor (cálculo puro) y ForecastBD (/api/forecast/escenarios) sin tocar los cortes Parquet.
const ForecastSimulador = (() => {
  const DEC = 2;
  const S = {
    wired: false,
    cargadoEsc: false,
    ocupado: false,
    habilitado: false, // Apagado por defecto: Vista Oficial protegida
    drawerAbierto: false, // Independiente de habilitado para ocultar/ver tablas completas sin perder la simulación
    drawerTab: "enos", // 'enos' | 'proyectos' | 'escenarios'
    popoverAbierto: false,
    confirmAccion: null, // 'desactivar' | null
    escenarios: [],
    escenarioActivoId: null,
    escenarioNombre: "",
    escenarioSnapshot: null, // Firma JSON de la última configuración guardada/aplicada
    qaliAlActivar: true,
    draftNombre: "",
    draftDesc: "",
    subtabActual: "resumen",
    prevFocus: null,
    editandoHoja4: false,
    ctx: null, // { baseData, simData, config, resumen, camps, incluirQali, onChange, onToggleQali, onGoSim, onGoHoja4 }
  };

  let _syncSeq = 0;
  let _resizeTimer1 = null;
  let _resizeTimer2 = null;

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const fmtDec = (n, d = DEC) =>
    n == null || !Number.isFinite(Number(n))
      ? "—"
      : Number(n).toLocaleString("en-US", {
          minimumFractionDigits: d,
          maximumFractionDigits: d,
        });

  const fmtSigned = (n, d = DEC) => {
    if (n == null || !Number.isFinite(Number(n))) return "—";
    const v = Number(n);
    const r = Math.abs(v) < 0.005 ? 0 : v;
    return `${r > 0 ? "+" : ""}${fmtDec(r, d)}`;
  };

  const fmtFecha = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return isNaN(d)
      ? String(iso).slice(0, 16).replace("T", " ")
      : d.toLocaleString("es-PE", {
          dateStyle: "short",
          timeStyle: "short",
          hour12: false,
        });
  };

  const toast = (m, t = "ok") => {
    if (typeof showToast === "function") showToast(m, t);
  };

  const $s = (id) => document.getElementById(id);

  function enosToneClass(fase) {
    const e = String(fase || "").toLowerCase();
    if (e.includes("niña")) return "fcs-tone-nina";
    if (e.includes("muy fuerte")) return "fcs-tone-nino-mf";
    if (e.includes("niño fuerte")) return "fcs-tone-nino-f";
    if (e.includes("moderado")) return "fcs-tone-nino-mod";
    if (
      e.includes("castigada") ||
      e.includes("bloqueada") ||
      e.includes("revisar") ||
      e === "fuerte"
    ) {
      return "fcs-tone-rev";
    }
    return "fcs-tone-neutro";
  }

  function deltaClass(v) {
    if (v == null || Math.abs(Number(v)) < 0.005) return "fcp-delta-zero";
    return Number(v) > 0 ? "fcp-delta-pos" : "fcp-delta-neg";
  }

  function clonarConfig(cfg) {
    return JSON.parse(JSON.stringify(cfg || ForecastMotor.crearConfigVacia()));
  }

  function firmaActual(cfg, incluirQali) {
    const c = ForecastMotor.normalizarConfig(cfg);
    return JSON.stringify({
      e: Object.keys(c.enosPorCampania)
        .sort()
        .map((k) => [k, c.enosPorCampania[k]]),
      p: Object.keys(c.paramOverrides)
        .sort()
        .map((k) => [k, c.paramOverrides[k]]),
      pr: {
        nv: c.proyectos.incluirNuevaVariedad !== false,
        ta: Boolean(c.proyectos.tercerosActivo),
        tt: Number(c.proyectos.tercerosTon) || 0,
        td: c.proyectos.tercerosDesde || "27/28",
        q: Boolean(incluirQali),
      },
    });
  }

  function getLiveDelta(ctx) {
    if (!ctx?.baseData || !ctx?.simData) {
      return {
        incluirQali: true,
        deltaComercialT: 0,
        deltaComercialPct: 0,
        deltaHorizonteT: 0,
      };
    }
    if (typeof ForecastMotor.resumenUniverso === "function") {
      return ForecastMotor.resumenUniverso(
        ctx.baseData,
        ctx.simData,
        ctx.incluirQali !== false,
      );
    }
    return {
      incluirQali: ctx.incluirQali !== false,
      deltaComercialT: Number(ctx.resumen?.deltaComercialT) || 0,
      deltaComercialPct: Number(ctx.resumen?.deltaComercialPct) || 0,
      deltaHorizonteT: Number(ctx.resumen?.deltaHorizonteT) || 0,
    };
  }

  function tieneCambiosActivos(ctx = S.ctx) {
    if (!ctx) return false;
    return Boolean(
      ctx.resumen?.activo ||
        S.editandoHoja4 ||
        ctx.incluirQali !== S.qaliAlActivar,
    );
  }

  function tieneCambiosSinGuardar(ctx = S.ctx) {
    if (!ctx || !tieneCambiosActivos(ctx)) return false;
    if (!S.escenarioActivoId || !S.escenarioSnapshot) return true;
    return firmaActual(ctx.config, ctx.incluirQali) !== S.escenarioSnapshot;
  }

  function scheduleChartResize() {
    clearTimeout(_resizeTimer1);
    clearTimeout(_resizeTimer2);
    _resizeTimer1 = setTimeout(() => {
      if (typeof resizeAllCharts === "function") resizeAllCharts();
    }, 30);
    _resizeTimer2 = setTimeout(() => {
      if (typeof resizeAllCharts === "function") resizeAllCharts();
    }, 240);
  }

  async function cargarEscenarios(forzar = false) {
    if (S.cargadoEsc && !forzar) return;
    try {
      const res = await ForecastBD.listarEscenarios();
      S.escenarios = res.escenarios || [];
    } catch {
      S.escenarios = [];
    } finally {
      S.cargadoEsc = true;
    }
  }

  function emitirCambio(nuevaConfig, opts = {}) {
    if (!S.ctx?.onChange) return;
    if (!opts.mantenerId) {
      S.escenarioActivoId = null;
      S.escenarioNombre = "";
      S.escenarioSnapshot = null;
    }
    S.ctx.onChange(nuevaConfig, {
      escenarioId: S.escenarioActivoId,
      escenarioNombre: S.escenarioNombre,
    });
  }

  function activarSimulador(opts = {}) {
    if (!S.ctx) return;
    S.popoverAbierto = false;
    S.qaliAlActivar = S.ctx.incluirQali !== false;
    S.habilitado = true;
    S.drawerAbierto = true;
    if (typeof setDataDrawer === "function") setDataDrawer(false);

    if (opts.escenario) {
      aplicarEscenarioInterno(opts.escenario, true);
      return;
    }

    syncVisualState(S.ctx);
    renderModeDock(S.ctx);
    renderBanner(S.ctx.resumen, S.subtabActual);
    renderDrawer(S.ctx);
    syncHoja4Buttons(S.ctx);
    if (S.subtabActual === "rend") {
      renderHoja4Body(S.ctx.simData?.paramEnos, S.ctx.config?.paramOverrides);
    }
    scheduleChartResize();
    toast("Modo Simulación activado.", "ok");
  }

  function desactivarInmediato(mensajeToast) {
    S.popoverAbierto = false;
    S.habilitado = false;
    S.drawerAbierto = false;
    S.editandoHoja4 = false;
    S.escenarioActivoId = null;
    S.escenarioNombre = "";
    S.escenarioSnapshot = null;
    S.draftNombre = "";
    S.draftDesc = "";
    const ctx = S.ctx;
    if (!ctx) return;

    const cambioQali = ctx.incluirQali !== S.qaliAlActivar;
    if (cambioQali) ctx.onToggleQali?.(S.qaliAlActivar, true);
    if (ctx.resumen?.activo || cambioQali) {
      emitirCambio(ForecastMotor.crearConfigVacia());
    } else {
      syncVisualState(ctx);
      renderModeDock(ctx);
      renderBanner(ctx.resumen, S.subtabActual);
      renderDrawer(ctx);
      syncHoja4Buttons(ctx);
      if (S.subtabActual === "rend") {
        renderHoja4Body(ctx.simData?.paramEnos, ctx.config?.paramOverrides);
      }
    }
    scheduleChartResize();
    toast(
      mensajeToast || "Vista Oficial restablecida (corte protegido).",
      "ok",
    );
  }

  function solicitarDesactivar() {
    if (!S.habilitado || !S.ctx) return;
    S.popoverAbierto = false;
    if (!tieneCambiosActivos(S.ctx)) {
      desactivarInmediato("Modo Oficial restablecido.");
      return;
    }
    abrirExitModal();
  }

  function setDrawerOpen(open) {
    const next = Boolean(open) && S.habilitado;
    if (next && typeof setDataDrawer === "function") setDataDrawer(false);
    const changed = S.drawerAbierto !== next;
    S.drawerAbierto = next;
    if (S.ctx) {
      syncVisualState(S.ctx);
      renderModeDock(S.ctx);
      renderBanner(S.ctx.resumen, S.subtabActual);
      renderDrawer(S.ctx);
      if (changed) scheduleChartResize();
    }
  }

  function onPageHide() {
    S.popoverAbierto = false;
    if (S.drawerAbierto) {
      S.drawerAbierto = false;
      syncVisualState(S.ctx);
      if (S.ctx) {
        renderModeDock(S.ctx);
        renderDrawer(S.ctx);
      }
    } else if (S.ctx) {
      renderModeDock(S.ctx);
    }
  }

  function aplicarEscenarioInterno(found, recienActivado = false) {
    if (!found || !S.ctx) return;
    const cfg = ForecastMotor.normalizarConfig(found.config);
    const nextQali =
      found.config?.proyectos &&
      typeof found.config.proyectos.incluirQali === "boolean"
        ? found.config.proyectos.incluirQali
        : S.ctx.incluirQali;

    S.escenarioActivoId = found.escenario_id;
    S.escenarioNombre = found.nombre;
    S.escenarioSnapshot = firmaActual(cfg, nextQali);

    if (
      found.config?.proyectos &&
      typeof found.config.proyectos.incluirQali === "boolean"
    ) {
      S.ctx.onToggleQali?.(found.config.proyectos.incluirQali, true);
    }
    emitirCambio(cfg, { mantenerId: true });
    if (recienActivado) scheduleChartResize();
    toast(
      recienActivado
        ? `Simulador activado con «${found.nombre}».`
        : `Escenario «${found.nombre}» aplicado al Forecast.`,
      "ok",
    );
  }

  // ------------------------------------------------------- Estado Visual Global (Página + Botón Exportar)
  function syncVisualState(ctx) {
    const page = $s("page-forecast");
    const hasEdits = Boolean(S.habilitado && ctx?.resumen?.activo);
    const drawerOn = Boolean(S.habilitado && S.drawerAbierto);

    if (page) {
      page.classList.toggle("fcs-sim-active", S.habilitado);
      page.classList.toggle("fcs-sim-modified", hasEdits);
      page.classList.toggle("fcs-drawer-open", drawerOn);
    }

    const drawer = $s("fcSimDrawer");
    if (drawer) {
      const tb = document.querySelector(".topbar");
      if (tb) {
        const h = Math.ceil(tb.getBoundingClientRect().height);
        if (h > 0) drawer.style.setProperty("--fcs-topbar-h", `${h}px`);
      }
      drawer.classList.toggle("open", drawerOn);
      drawer.setAttribute("aria-hidden", String(!drawerOn));
    }

    const backdrop = $s("fcSimDrawerBackdrop");
    if (backdrop) {
      backdrop.hidden = !drawerOn;
    }

    // Botón Exportar Excel -> Exportar Simulación cuando hay cambios simulados activos
    const expBtn = $s("fcExportBtn");
    if (expBtn) {
      expBtn.classList.toggle("fcs-export-sim", hasEdits);
      const lbl = hasEdits ? "Exportar Simulación" : "Exportar Excel";
      const wantTitle = hasEdits
        ? "Exportar Excel con la simulación activa (no modifica tu corte oficial)"
        : "Exportar resumen, matriz, parámetros ENOS y alertas a Excel (.xlsx)";
      if (expBtn.dataset.fcsExpState !== (hasEdits ? "sim" : "off")) {
        expBtn.dataset.fcsExpState = hasEdits ? "sim" : "off";
        expBtn.title = wantTitle;
        expBtn.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-download" /></svg> ${lbl}`;
      }
    }
  }

  function syncHoja4Buttons(ctx) {
    const btnEdit = $s("fcHoja4EditBtn");
    const btnResetH4 = $s("fcHoja4ResetBtn");
    const paramEditsCount = Object.keys(ctx?.config?.paramOverrides || {}).length;

    if (btnEdit) {
      btnEdit.hidden = false;
      if (!S.habilitado) {
        btnEdit.classList.remove("active");
        btnEdit.setAttribute("aria-pressed", "false");
        btnEdit.textContent = "Editar en Simulador";
        btnEdit.title = "Activar el Simulador Estratégico para editar parámetros de Hoja4";
      } else {
        btnEdit.classList.toggle("active", S.editandoHoja4);
        btnEdit.setAttribute("aria-pressed", S.editandoHoja4 ? "true" : "false");
        btnEdit.textContent = S.editandoHoja4
          ? "Terminar edición Hoja4"
          : "Editar parámetros Hoja4";
        btnEdit.title = "Activar o cerrar edición en línea de la tabla Hoja4";
      }
    }
    if (btnResetH4) {
      btnResetH4.hidden = !S.habilitado || paramEditsCount === 0;
    }
  }

  // ------------------------------------------------------- Opción A: Conmutador Global + Popover Anclado
  function renderModeDock(ctx) {
    const dock = $s("fcSimModeDock");
    if (!dock) return;

    const nEsc = S.escenarios.length;
    const hasEdits = Boolean(S.habilitado && ctx?.resumen?.activo);
    const badgeOff =
      !S.habilitado && nEsc > 0
        ? `<span class="fcs-mode-count" title="${nEsc} escenario${nEsc === 1 ? "" : "s"} guardado${nEsc === 1 ? "" : "s"}">${nEsc}</span>`
        : "";
    const liveDot = S.habilitado
      ? `<span class="fcs-live-dot${hasEdits ? " is-mod" : ""}" aria-hidden="true"></span>`
      : "";

    const panelBtnHtml = S.habilitado
      ? `<button
          type="button"
          id="fcsDrawerToggle"
          class="fcs-panel-toggle${S.drawerAbierto ? " is-open" : ""}"
          aria-expanded="${S.drawerAbierto ? "true" : "false"}"
          aria-controls="fcSimDrawer"
          title="${S.drawerAbierto ? "Ocultar panel lateral (la simulación sigue activa)" : "Abrir panel lateral del simulador"}"
        >
          <svg class="ico" aria-hidden="true"><use href="#i-panel-right" /></svg>
          <span>${S.drawerAbierto ? "Ocultar panel" : "Abrir panel"}</span>
        </button>`
      : "";

    const quickEscHtml =
      S.popoverAbierto && nEsc > 0
        ? `<div class="fcs-pop-saved">
            <span class="fcs-pop-saved-lbl">O abrir con un escenario guardado</span>
            <ul class="fcs-pop-saved-list">
              ${S.escenarios
                .slice(0, 4)
                .map((e) => {
                  const dT = e.resumen?.deltaComercialT;
                  return `<li>
                    <button type="button" class="fcs-pop-scen-btn" data-fcs-pop-load="${esc(e.escenario_id)}">
                      <span class="fcs-pop-scen-name">${esc(e.nombre)}</span>
                      ${
                        dT != null && Number.isFinite(Number(dT))
                          ? `<span class="fcs-pop-scen-delta ${deltaClass(dT)}">${fmtSigned(dT)} t</span>`
                          : ""
                      }
                    </button>
                  </li>`;
                })
                .join("")}
            </ul>
          </div>`
        : "";

    const popoverHtml = S.popoverAbierto
      ? `<div
          id="fcsModePopover"
          class="fcs-popover"
          role="dialog"
          aria-label="Confirmar activación del Simulador Estratégico"
        >
          <div class="fcs-pop-head">
            <strong>Activar Modo Simulación</strong>
          </div>
          <p class="fcs-pop-desc">
            Simula clima ENOS, proyectos opcionales y parámetros Hoja4 en vivo sobre gráficos y tablas. Tus cortes oficiales en Parquet no se modifican.
          </p>
          ${quickEscHtml}
          <div class="fcs-pop-actions">
            <button type="button" id="fcsPopCancel" class="btn ghost fcp-btn-sm">Cancelar</button>
            <button type="button" id="fcsPopConfirm" class="btn primary fcp-btn-sm">Activar simulador</button>
          </div>
        </div>`
      : "";

    dock.innerHTML = `
      <div class="fcs-mode-seg${S.habilitado ? " is-sim" : ""}" role="group" aria-label="Modo de vista Forecast">
        <button
          type="button"
          id="fcsModeOficial"
          class="fcs-mode-btn${!S.habilitado ? " is-selected" : ""}"
          aria-pressed="${!S.habilitado ? "true" : "false"}"
          title="Lectura protegida del corte oficial vigente"
        >
          <svg class="ico" aria-hidden="true"><use href="#i-lock" /></svg>
          <span>Oficial</span>
        </button>
        <button
          type="button"
          id="fcsModeSim"
          class="fcs-mode-btn${S.habilitado ? " is-selected is-sim-on" : ""}"
          aria-pressed="${S.habilitado ? "true" : "false"}"
          aria-haspopup="${S.habilitado ? "false" : "dialog"}"
          aria-expanded="${S.popoverAbierto ? "true" : "false"}"
          title="${S.habilitado ? "Modo Simulación activo" : "Activar simulación estratégica a pedido"}"
        >
          ${liveDot || '<svg class="ico" aria-hidden="true"><use href="#i-sliders" /></svg>'}
          <span>Simulador</span>
          ${badgeOff}
        </button>
      </div>
      ${panelBtnHtml}
      ${popoverHtml}
    `;

    if (S.popoverAbierto) {
      requestAnimationFrame(() => clampPopoverToViewport());
    }
  }

  function clampPopoverToViewport() {
    const pop = $s("fcsModePopover");
    if (!pop) return;
    pop.style.left = "";
    pop.style.right = "0";
    const rect = pop.getBoundingClientRect();
    const pad = 12;
    if (rect.left < pad) {
      const shift = pad - rect.left;
      pop.style.right = `${-shift}px`;
    }
  }

  // ------------------------------------------------------- Render Banner Superior
  function renderBanner(resumen, subtabActual) {
    if (subtabActual) S.subtabActual = subtabActual;
    const el = $s("fcSimBanner");
    if (!el) return;

    const mostrar = Boolean(
      S.habilitado && (resumen?.activo || !S.drawerAbierto),
    );
    if (!mostrar) {
      el.hidden = true;
      el.innerHTML = "";
      return;
    }

    el.hidden = false;
    const live = getLiveDelta(S.ctx);
    const hasEdits = Boolean(resumen?.activo);
    const nom =
      S.escenarioNombre ||
      (hasEdits ? "Borrador sin guardar" : "Simulador listo · sin ajustes");
    const dCom = live.deltaComercialT;
    const pct = live.deltaComercialPct;
    const dCls = deltaClass(dCom);
    const uniTag = live.incluirQali ? "" : " (Solo ACP)";

    const detalles = [];
    if (resumen?.bloquesModificados > 0) {
      detalles.push(`${resumen.bloquesModificados} bloques ENOS/Hoja4`);
    }
    if (resumen?.bloquesExcluidos > 0) {
      detalles.push("sin Nueva Variedad");
    }

    el.classList.toggle("is-clean", !hasEdits);
    el.innerHTML = `
      <div class="fcs-banner-left">
        <span class="fcs-banner-pill${hasEdits ? " is-mod" : ""}">MODO SIMULACIÓN</span>
        <strong>${esc(nom)}</strong>
        ${
          hasEdits
            ? `<span class="fcs-banner-delta ${dCls}">
                Δ 25/26–33/34${uniTag}: <b>${fmtSigned(dCom)} t</b> (${fmtSigned(pct)}%)
              </span>`
            : `<span class="fcs-banner-meta">Sin cambios respecto al corte oficial</span>`
        }
        ${detalles.length ? `<span class="fcs-banner-meta">· ${esc(detalles.join(" · "))}</span>` : ""}
      </div>
      <div class="fcs-banner-actions">
        <button type="button" class="btn ghost fcp-btn-sm" data-fcs-act="toggle-drawer">
          ${S.drawerAbierto ? "Ocultar panel" : "Abrir panel"}
        </button>
        ${
          hasEdits
            ? '<button type="button" class="btn ghost fcp-btn-sm" data-fcs-act="reset-all">Restablecer Base</button>'
            : ""
        }
        <button type="button" class="btn ghost fcp-btn-sm fcp-btn-danger" data-fcs-act="salir-oficial">
          Volver a Oficial
        </button>
      </div>
    `;
  }

  // ------------------------------------------------------- Opción B: Drawer Lateral Laboratorio en Vivo
  function renderDrawer(ctx) {
    const drawer = $s("fcSimDrawer");
    if (!drawer) return;

    if (!S.habilitado || !ctx?.baseData) {
      drawer.innerHTML = "";
      return;
    }

    const prevBody = drawer.querySelector(".fcs-drawer-body");
    const prevScrollTop = prevBody ? prevBody.scrollTop : 0;
    const activeId = document.activeElement?.id || "";
    const activeCamp = document.activeElement?.dataset?.fcsCamp || "";

    const { baseData, simData, config, resumen, camps, incluirQali } = ctx;
    const baseEnos = ForecastMotor.enosBasePorCampania(baseData);
    const allCamps = ForecastBD.campaniasEnHorizonte(baseData, true);
    const paramEditsCount = Object.keys(config.paramOverrides || {}).length;
    const enosEditsCount = Object.keys(config.enosPorCampania || {}).length;
    const hasEdits = Boolean(resumen?.activo);
    const live = getLiveDelta(ctx);
    const uniTag = live.incluirQali ? "25/26–33/34" : "25/26–33/34 · Solo ACP";

    // Totales base y simulados por campaña respetando incluirQali
    const baseTotByCamp = {};
    const simTotByCamp = {};
    let nvTon = 0;
    const nvHaByCamp = {};
    const campSet = new Set(camps);

    (baseData.filas || []).forEach((r) => {
      if (r.version !== "OPERACIONES") return;
      if (!incluirQali && String(r.fundo || "").toLowerCase() === "qali") return;
      baseTotByCamp[r.campania] =
        (baseTotByCamp[r.campania] || 0) + (Number(r.toneladas) || 0);
      if (
        campSet.has(r.campania) &&
        String(r.variedad || "").trim().toLowerCase() === "nueva variedad"
      ) {
        nvTon += Number(r.toneladas) || 0;
        nvHaByCamp[r.campania] =
          (nvHaByCamp[r.campania] || 0) + (Number(r.ha) || 0);
      }
    });
    const nvHaMax = Math.max(0, ...Object.values(nvHaByCamp));

    (simData.filas || []).forEach((r) => {
      if (r.version !== "OPERACIONES") return;
      if (!incluirQali && String(r.fundo || "").toLowerCase() === "qali") return;
      simTotByCamp[r.campania] =
        (simTotByCamp[r.campania] || 0) + (Number(r.toneladas) || 0);
    });

    const proj = config.proyectos || {};
    const projBadge =
      (proj.incluirNuevaVariedad === false ? 1 : 0) +
      (paramEditsCount > 0 ? 1 : 0);
    const bloqueadas = ForecastMotor.campaniasBloqueadas
      ? ForecastMotor.campaniasBloqueadas(baseData)
      : new Set();

    // Contenido de pestaña activa del drawer
    let tabBodyHtml = "";

    if (S.drawerTab === "enos") {
      const rowsHtml = camps
        .map((c) => {
          const bEn = baseEnos[c] || "Neutro";
          const isLocked =
            bloqueadas.has(c) ||
            (ForecastMotor.esFaseBloqueada && ForecastMotor.esFaseBloqueada(bEn));
          const curEn = isLocked ? bEn : config.enosPorCampania?.[c] || bEn;
          const mod = Boolean(
            !isLocked &&
              config.enosPorCampania?.[c] &&
              config.enosPorCampania[c] !== bEn,
          );
          const bT = baseTotByCamp[c] || 0;
          const sT = simTotByCamp[c] || 0;
          const dT = sT - bT;
          const hasDelta = Math.abs(dT) >= 0.01;

          if (isLocked) {
            return `
              <div class="fcs-enos-row fcs-tone-rev is-locked" title="Campaña vigente ya castigada en datos base: bloqueada para no aplicar doble castigo de rendimiento">
                <div class="fcs-er-camp">
                  <span class="fcs-er-dot" aria-hidden="true"></span>
                  <div class="fcs-er-camp-txt">
                    <strong>${esc(c)}</strong>
                    <span class="fcs-lock-tag">BLOQ</span>
                  </div>
                </div>
                <div class="fcs-lock-chip" aria-label="Campaña ${esc(c)} bloqueada: ${esc(bEn)}">
                  <svg class="ico" aria-hidden="true"><use href="#i-lock" /></svg>
                  <span>Fuerte · Base castigada</span>
                </div>
                <div class="fcs-er-vals">
                  <span>${fmtDec(sT, 0)} t</span>
                  <small class="fcp-delta-zero">Protegida</small>
                </div>
              </div>
            `;
          }

          const opts = [];
          if (!ForecastMotor.FASES_ENOS.includes(bEn)) {
            opts.push(
              `<option value="__base__"${!mod ? " selected" : ""}>${esc(bEn)} (Base)</option>`,
            );
          }
          ForecastMotor.FASES_ENOS.forEach((f) => {
            const sel =
              curEn === f && (mod || ForecastMotor.FASES_ENOS.includes(bEn));
            opts.push(
              `<option value="${esc(f)}"${sel ? " selected" : ""}>${esc(f)}${f === bEn ? " (Base)" : ""}</option>`,
            );
          });

          return `
            <div class="fcs-enos-row ${enosToneClass(curEn)}${mod ? " is-mod" : ""}">
              <div class="fcs-er-camp">
                <span class="fcs-er-dot" aria-hidden="true"></span>
                <div class="fcs-er-camp-txt">
                  <strong>${esc(c)}</strong>
                  ${mod ? '<span class="fcs-mod-tag">SIM</span>' : ""}
                </div>
              </div>
              <select
                class="fcs-enos-sel"
                data-fcs-camp="${esc(c)}"
                aria-label="Fase ENOS campaña ${esc(c)}"
              >
                ${opts.join("")}
              </select>
              <div class="fcs-er-vals">
                <span>${fmtDec(sT, 0)} t</span>
                <small class="${hasDelta ? deltaClass(dT) : "fcp-delta-zero"}">${hasDelta ? `${fmtSigned(dT, 0)} t` : "Base"}</small>
              </div>
            </div>
          `;
        })
        .join("");

      tabBodyHtml = `
        <div class="fcs-sec">
          <div class="fcs-sec-head">
            <span class="fcs-sec-lbl">Escenarios climáticos rápidos</span>
          </div>
          <div class="fcs-presets" role="group" aria-label="Escenarios climáticos rápidos">
            <button type="button" class="fcp-pill" data-fcs-preset="base">Base del Corte</button>
            <button type="button" class="fcp-pill" data-fcs-preset="neutro">Todo Neutro</button>
            <button type="button" class="fcp-pill" data-fcs-preset="nino">Niño Fuerte (27–28)</button>
            <button type="button" class="fcp-pill" data-fcs-preset="nina">Niña (27–29)</button>
          </div>
        </div>
        <div class="fcs-sec">
          <div class="fcs-sec-head">
            <span class="fcs-sec-lbl">Fase ENOS por campaña (${camps.length})</span>
            <span class="fcs-sec-hint">Recálculo en vivo</span>
          </div>
          <div class="fcs-enos-list">${rowsHtml}</div>
        </div>
      `;
    } else if (S.drawerTab === "proyectos") {
      tabBodyHtml = `
        <div class="fcs-sec">
          <div class="fcs-sec-head">
            <span class="fcs-sec-lbl">Proyectos opcionales y recambio</span>
          </div>
          <div class="fcs-proj-list">
            <label class="fcs-proj-item">
              <input type="checkbox" id="fcsProjQali" ${incluirQali ? "checked" : ""} />
              <div>
                <strong>Proyecto Qali (187 ha)</strong>
                <small>Sincronizado con el botón superior (ACP + Qali vs Solo ACP).</small>
              </div>
            </label>
            <label class="fcs-proj-item">
              <input type="checkbox" id="fcsProjNv" ${proj.incluirNuevaVariedad !== false ? "checked" : ""} />
              <div>
                <strong>Recambio «Nueva Variedad» (${fmtDec(nvHaMax)} ha · ${fmtDec(nvTon, 0)} t)</strong>
                <small>Activa o excluye los módulos proyectados con Nueva Variedad.</small>
              </div>
            </label>
          </div>
        </div>

        <div class="fcs-sec fcs-sec-sep">
          <div class="fcs-sec-head">
            <span class="fcs-sec-lbl">Parámetros Hoja4 (Columnas Q:AB)</span>
            ${
              paramEditsCount > 0
                ? `<span class="fcs-mod-tag">${paramEditsCount} edit.</span>`
                : ""
            }
          </div>
          <p class="fcs-h4-drawer-desc">
            Edita kg/planta o factores ENOS en la tabla oficial <strong>Hoja4 (Q:AB)</strong> de <strong>Rendimientos y Clima</strong>. Las variedades nuevas sin fila propia (p. ej. Apex ACP) heredan <em>Nueva Variedad</em>.
          </p>
          <div class="fcs-h4-drawer-btns">
            <button type="button" class="btn ghost fcp-btn-sm" data-fcs-act="ir-hoja4">
              <svg class="ico" aria-hidden="true"><use href="#i-edit" /></svg>
              ${S.editandoHoja4 ? "Ver tabla Hoja4 (en edición)" : "Editar tabla Hoja4"}
            </button>
            ${
              paramEditsCount > 0
                ? '<button type="button" class="btn ghost fcp-btn-sm fcp-btn-danger" data-fcs-act="reset-hoja4">Restaurar Hoja4</button>'
                : ""
            }
          </div>
        </div>
      `;
    } else {
      const escListHtml = S.escenarios.length
        ? `<ul class="fcs-scen-list">
            ${S.escenarios
              .map((e) => {
                const on = S.escenarioActivoId === e.escenario_id;
                const dT = e.resumen?.deltaComercialT;
                return `<li class="fcs-scen-item${on ? " is-active" : ""}">
                  <div class="fcs-scen-info">
                    <div class="fcs-scen-title">
                      <strong>${esc(e.nombre)}</strong>
                      ${on ? '<span class="fcp-badge fcp-badge-active">ACTIVO</span>' : ""}
                      ${
                        dT != null && Number.isFinite(Number(dT))
                          ? `<span class="fcs-scen-delta ${deltaClass(dT)}">${fmtSigned(dT)} t</span>`
                          : ""
                      }
                    </div>
                    <small>${esc(fmtFecha(e.actualizado_en || e.creado_en))}${e.descripcion ? ` · ${esc(e.descripcion)}` : ""}</small>
                  </div>
                  <div class="fcs-scen-btns">
                    <button type="button" class="btn ghost fcp-btn-sm" data-fcs-load="${esc(e.escenario_id)}" ${S.ocupado ? "disabled" : ""}>${on ? "Recargar" : "Aplicar"}</button>
                    <button type="button" class="btn ghost fcp-btn-sm fcp-btn-danger" data-fcs-del="${esc(e.escenario_id)}" data-fcs-nom="${esc(e.nombre)}" ${S.ocupado ? "disabled" : ""}>Eliminar</button>
                  </div>
                </li>`;
              })
              .join("")}
          </ul>`
        : `<p class="fcs-empty-msg">Todavía no hay escenarios guardados. Ajusta clima ENOS, proyectos o Hoja4 y guárdalo aquí para reutilizarlo en reuniones.</p>`;

      tabBodyHtml = `
        <div class="fcs-sec">
          <div class="fcs-sec-head">
            <span class="fcs-sec-lbl">Guardar simulación actual</span>
          </div>
          <div class="fcs-save-grid">
            <input id="fcsEscNombre" type="text" maxlength="80" value="${esc(S.draftNombre)}" placeholder="Nombre (ej. Estrés Niño 27/28)" aria-label="Nombre del escenario de Forecast" ${S.ocupado ? "disabled" : ""} />
            <button type="button" class="btn primary fcp-btn-sm" id="fcsEscGuardar" ${S.ocupado ? "disabled" : ""}>Guardar</button>
            <input id="fcsEscDesc" class="fcs-save-desc" type="text" maxlength="240" value="${esc(S.draftDesc)}" placeholder="Nota opcional (ej. Niño Fuerte 27/28 · Solo ACP)…" aria-label="Descripción del escenario" ${S.ocupado ? "disabled" : ""} />
          </div>
        </div>
        <div class="fcs-sec fcs-sec-sep">
          <div class="fcs-sec-head">
            <span class="fcs-sec-lbl">Escenarios guardados</span>
            <span class="tag">${S.escenarios.length}</span>
          </div>
          ${escListHtml}
        </div>
      `;
    }

    const subLabel = S.escenarioNombre
      ? `Escenario: ${S.escenarioNombre}`
      : hasEdits
        ? "Borrador sin guardar · Corte protegido"
        : "Sin ajustes · Corte oficial intacto";

    const impactChips = [];
    if (enosEditsCount > 0) impactChips.push(`${enosEditsCount} camp. ENOS`);
    if (proj.incluirNuevaVariedad === false) impactChips.push("sin Nueva Var.");
    if (paramEditsCount > 0) impactChips.push(`Hoja4 (${paramEditsCount})`);

    drawer.innerHTML = `
      <div class="fcs-drawer-head${hasEdits ? " is-mod" : ""}">
        <div class="fcs-dh-title">
          <strong>Simulador Estratégico</strong>
          <small>${esc(subLabel)}</small>
        </div>
        <button
          type="button"
          class="fcs-dh-close"
          data-fcs-act="hide-drawer"
          title="Ocultar panel manteniendo la simulación activa"
          aria-label="Ocultar panel del simulador"
        >
          ×
        </button>
      </div>

      <div class="fcs-drawer-impact${hasEdits ? " is-mod" : ""}">
        <div class="fcs-di-row">
          <span class="fcs-di-lbl">Impacto ${uniTag}</span>
          <strong class="fcs-di-val ${hasEdits ? deltaClass(live.deltaComercialT) : "fcp-delta-zero"}">
            ${hasEdits ? `${fmtSigned(live.deltaComercialT)} t (${fmtSigned(live.deltaComercialPct)}%)` : "0.00 t (Base)"}
          </strong>
        </div>
        ${
          impactChips.length
            ? `<div class="fcs-di-chips">${impactChips.map((c) => `<span>${esc(c)}</span>`).join("")}</div>`
            : ""
        }
      </div>

      <div class="fcs-drawer-tabs" role="tablist" aria-label="Secciones del Simulador">
        <button type="button" class="fcs-dtab${S.drawerTab === "enos" ? " on" : ""}" role="tab" aria-selected="${S.drawerTab === "enos"}" data-fcs-dtab="enos">
          Clima ENOS${enosEditsCount > 0 ? ` <em>${enosEditsCount}</em>` : ""}
        </button>
        <button type="button" class="fcs-dtab${S.drawerTab === "proyectos" ? " on" : ""}" role="tab" aria-selected="${S.drawerTab === "proyectos"}" data-fcs-dtab="proyectos">
          Proyectos${projBadge > 0 ? ` <em>${projBadge}</em>` : ""}
        </button>
        <button type="button" class="fcs-dtab${S.drawerTab === "escenarios" ? " on" : ""}" role="tab" aria-selected="${S.drawerTab === "escenarios"}" data-fcs-dtab="escenarios">
          Escenarios${S.escenarios.length > 0 ? ` <em>${S.escenarios.length}</em>` : ""}
        </button>
      </div>

      <div class="fcs-drawer-body">${tabBodyHtml}</div>

      <div class="fcs-drawer-foot">
        <button
          type="button"
          class="btn ghost fcp-btn-sm"
          data-fcs-act="reset-all"
          ${!hasEdits || S.ocupado ? "disabled" : ""}
        >
          Restablecer Base
        </button>
        <button
          type="button"
          class="btn ghost fcp-btn-sm fcp-btn-danger"
          data-fcs-act="salir-oficial"
          ${S.ocupado ? "disabled" : ""}
        >
          Volver a Oficial
        </button>
      </div>
    `;

    // Preservar scroll y foco en ediciones rápidas dentro del drawer
    const newBody = drawer.querySelector(".fcs-drawer-body");
    if (newBody && prevScrollTop > 0) newBody.scrollTop = prevScrollTop;
    if (activeCamp) {
      drawer.querySelector(`.fcs-enos-sel[data-fcs-camp="${CSS.escape(activeCamp)}"]`)?.focus?.();
    } else if (activeId && drawer.contains($s(activeId))) {
      $s(activeId)?.focus?.();
    }
  }

  // ------------------------------------------------------- Desactivación Inteligente (Modal solo si hay cambios)
  function abrirExitModal() {
    S.confirmAccion = "desactivar";
    const overlay = $s("fcSimConfirmModal");
    const title = $s("fcSimConfirmTitle");
    const body = $s("fcSimConfirmBody");
    const foot = $s("fcSimConfirmFoot");
    if (!overlay || !title || !body || !foot) return;

    const sinGuardar = tieneCambiosSinGuardar(S.ctx);
    const live = getLiveDelta(S.ctx);
    const hasEdits = Boolean(S.ctx?.resumen?.activo);

    title.textContent = "¿Volver a Vista Oficial?";

    if (sinGuardar) {
      const sugNombre = S.draftNombre || S.escenarioNombre || "";
      body.innerHTML = `
        <p class="fcs-modal-p">
          Tienes ajustes de simulación <strong>sin guardar</strong>${hasEdits ? ` (<strong class="${deltaClass(live.deltaComercialT)}">${fmtSigned(live.deltaComercialT)} t</strong> en 25/26–33/34)` : ""}. Al volver a Oficial se restablecerán los datos del corte vigente.
        </p>
        <div class="fcs-exit-save">
          <label for="fcsExitSaveName" class="fcs-exit-save-lbl">¿Quieres guardar este escenario antes de salir?</label>
          <div class="fcs-exit-save-row">
            <input id="fcsExitSaveName" type="text" maxlength="80" value="${esc(sugNombre)}" placeholder="Nombre del escenario (ej. Niño Fuerte 27/28)" />
            <button id="fcsExitSaveBtn" type="button" class="btn primary fcp-btn-sm">Guardar y salir</button>
          </div>
        </div>
      `;
      foot.innerHTML = `
        <button id="fcSimConfirmCancel" class="btn ghost" type="button">Seguir simulando</button>
        <button id="fcSimConfirmOk" class="btn ghost fcp-btn-danger" type="button">Descartar y volver a Oficial</button>
      `;
    } else {
      body.innerHTML = `
        <p class="fcs-modal-p">
          Tienes aplicado el escenario guardado <strong>«${esc(S.escenarioNombre)}»</strong>. Al volver a Oficial se restaurarán todos los gráficos y cuadros al corte vigente.
        </p>
        <p class="fcs-modal-safe">
          Tu escenario guardado permanece seguro y podrás volver a abrirlo desde el botón <strong>Simulador</strong> cuando lo necesites.
        </p>
      `;
      foot.innerHTML = `
        <button id="fcSimConfirmCancel" class="btn ghost" type="button">Seguir simulando</button>
        <button id="fcSimConfirmOk" class="btn primary" type="button">Volver a Oficial</button>
      `;
    }

    S.prevFocus = document.activeElement;
    overlay.hidden = false;
    $s("fcSimConfirmCancel")?.focus();
  }

  function cerrarExitModal(restaurarFoco = true) {
    S.confirmAccion = null;
    const overlay = $s("fcSimConfirmModal");
    if (overlay) overlay.hidden = true;
    if (restaurarFoco) {
      const target =
        S.prevFocus && document.contains(S.prevFocus)
          ? S.prevFocus
          : $s("fcsModeOficial");
      target?.focus?.();
    }
    S.prevFocus = null;
  }

  async function guardarEscenarioApi(nombre, descripcion) {
    const live = getLiveDelta(S.ctx);
    const dCom = Number(live.deltaComercialT) || 0;
    const dHor = Number(live.deltaHorizonteT) || 0;
    const res = await ForecastBD.guardarEscenario({
      nombre,
      descripcion,
      config: {
        ...S.ctx.config,
        proyectos: {
          ...S.ctx.config.proyectos,
          incluirQali: S.ctx.incluirQali,
        },
      },
      resumen: {
        deltaComercialT: Number.isFinite(dCom) ? Number(dCom.toFixed(4)) : 0,
        deltaHorizonteT: Number.isFinite(dHor) ? Number(dHor.toFixed(4)) : 0,
      },
    });
    await cargarEscenarios(true);
    return res;
  }

  // ------------------------------------------------------- Render Tabla Hoja4 (Lectura / Edición en línea)
  function fmtPct(v) {
    if (v == null || !Number.isFinite(Number(v))) return null;
    const pct = Number(v) * 100;
    const rounded = Math.round(pct);
    if (Math.abs(pct - rounded) < 0.005) return `${rounded}%`;
    return `${fmtDec(pct, 1)}%`;
  }

  function pctToneClass(v) {
    if (v == null || !Number.isFinite(Number(v))) return "";
    const n = Number(v);
    if (n < 0.999) return "fc-pct-low";
    if (n > 1.001) return "fc-pct-high";
    return "fc-pct-eq";
  }

  function allSameVal(grp, field) {
    if (!grp.length) return false;
    const first = grp[0][field];
    return grp.every((r) => {
      const v = r[field];
      if (first == null && v == null) return true;
      if (first == null || v == null) return false;
      return Math.abs(Number(first) - Number(v)) < 1e-6;
    });
  }

  function renderHoja4Body(params, paramOverrides) {
    const tbody = $s("fcParamEnosBody");
    if (!tbody) return;
    const ovMap = paramOverrides || {};

    const grupos = [];
    const byVar = new Map();
    (params || []).forEach((p) => {
      let g = byVar.get(p.variedad);
      if (!g) {
        g = { variedad: p.variedad, rows: [] };
        byVar.set(p.variedad, g);
        grupos.push(g);
      }
      g.rows.push(p);
    });

    const ENOS_FIELDS = [
      { key: "f_neutro", fields: ["f_neutro"], sep: "fc-csep" },
      { key: "f_nino_mod", fields: ["f_nino_mod"], sep: "" },
      { key: "f_nino_fuerte", fields: ["f_nino_fuerte"], sep: "" },
      { key: "f_nino_muy_fuerte", fields: ["f_nino_muy_fuerte"], sep: "" },
      {
        key: "f_nina_fuerte",
        fields: ["f_nina_fuerte", "f_nina_muy_fuerte"],
        sep: "",
      },
    ];

    const renderNumCell = (p, field, val, step = "0.10", max = 15) => {
      const k = ForecastMotor.paramKey(p.variedad, p.edad_campania);
      const edited = Boolean(ovMap[k] && ovMap[k][field] != null);
      const cls = edited ? "fcs-h4-edited" : "";
      if (!S.editandoHoja4) {
        return `<td class="${cls}">${val == null ? '<span class="fc-dash">—</span>' : fmtDec(val)}</td>`;
      }
      if (val == null) {
        return `<td class="${cls}"><span class="fc-dash">—</span></td>`;
      }
      return `<td class="${cls} fcs-h4-cell-in">
        <input type="number" class="fcs-h4-input" step="${step}" min="0" max="${max}"
          data-h4-keys="${esc(JSON.stringify([k]))}" data-h4-fields="${esc(JSON.stringify([field]))}"
          value="${Number(val).toFixed(2)}"
          aria-label="${esc(p.variedad)} Año ${esc(p.edad_campania)} ${esc(field)}" />
      </td>`;
    };

    const renderEnosCell = (grp, p, rowIdx, ef) => {
      const field = ef.key;
      const fields = ef.fields;
      const merged = grp.rows.length > 1 && allSameVal(grp.rows, field);
      if (merged && rowIdx > 0) return "";
      const spanAttr = merged ? ` rowspan="${grp.rows.length}"` : "";
      const targetRows = merged ? grp.rows : [p];
      const keys = targetRows.map((r) =>
        ForecastMotor.paramKey(r.variedad, r.edad_campania),
      );
      const edited = keys.some(
        (k) => ovMap[k] && fields.some((f) => ovMap[k][f] != null),
      );
      const val = p[field];
      const cls = [
        ef.sep,
        merged ? "fc-merged-cell" : "",
        pctToneClass(val),
        edited ? "fcs-h4-edited" : "",
      ]
        .filter(Boolean)
        .join(" ");

      if (!S.editandoHoja4) {
        const txt = fmtPct(val);
        return `<td${spanAttr} class="${cls}">${txt == null ? '<span class="fc-dash">—</span>' : txt}</td>`;
      }
      const pctNum = val == null ? "" : Math.round(Number(val) * 1000) / 10;
      return `<td${spanAttr} class="${cls} fcs-h4-cell-in">
        <span class="fcs-h4-pct-wrap">
          <input type="number" class="fcs-h4-input fcs-h4-input-pct" step="0.1" min="0" max="200"
            data-h4-keys="${esc(JSON.stringify(keys))}" data-h4-fields="${esc(JSON.stringify(fields))}" data-h4-pct="1"
            value="${pctNum}"
            aria-label="${esc(p.variedad)} ${merged ? "todos los años" : `Año ${esc(p.edad_campania)}`} ${esc(field)} (%)" />
          <span class="fcs-pct-suf">%</span>
        </span>
      </td>`;
    };

    const htmlRows = [];
    grupos.forEach((grp, gIdx) => {
      const altCls = gIdx % 2 === 1 ? "fc-param-alt" : "";
      const mergePlHa = grp.rows.length > 1 && allSameVal(grp.rows, "plantas_ha");

      grp.rows.forEach((p, rIdx) => {
        const isFirst = rIdx === 0;
        const trCls = `${altCls}${isFirst && gIdx > 0 ? " fc-var-sep" : ""}`.trim();
        const varCell = isFirst
          ? `<td rowspan="${grp.rows.length}" class="fc-td-left fc-param-var"><strong>${esc(p.variedad)}</strong></td>`
          : "";
        let plCell = "";
        if (!mergePlHa || isFirst) {
          const spanPl = mergePlHa ? ` rowspan="${grp.rows.length}"` : "";
          const plCls = mergePlHa ? "fc-merged-cell" : "";
          plCell = `<td${spanPl} class="${plCls}">${p.plantas_ha == null ? "—" : Math.round(p.plantas_ha).toLocaleString("en-US")}</td>`;
        }
        const enosCells = ENOS_FIELDS.map((ef) =>
          renderEnosCell(grp, p, rIdx, ef),
        ).join("");

        htmlRows.push(`<tr class="${trCls}">
          ${varCell}
          <td class="fc-td-center"><span class="fc-age-chip">Año ${esc(p.edad_campania)}</span></td>
          ${plCell}
          ${renderNumCell(p, "kg_plt_conv", p.kg_plt_conv, "0.10", 15)}
          <td>${p.t_ha_conv == null ? '<span class="fc-dash">—</span>' : fmtDec(p.t_ha_conv)}</td>
          ${renderNumCell(p, "kg_plt_org", p.kg_plt_org, "0.10", 15)}
          <td>${p.t_ha_org == null ? '<span class="fc-dash">—</span>' : fmtDec(p.t_ha_org)}</td>
          ${enosCells}
        </tr>`);
      });
    });

    tbody.innerHTML = htmlRows.join("");
  }

  // ------------------------------------------------------- Eventos (delegación limpia una sola vez)
  function wireOnce() {
    if (S.wired) return;
    S.wired = true;

    // 1) Conmutador global + Popover de activación (#fcSimModeDock)
    $s("fcSimModeDock")?.addEventListener("click", (e) => {
      if (!S.ctx || S.ocupado) return;

      if (e.target.closest("#fcsModeSim")) {
        e.stopPropagation();
        if (!S.habilitado) {
          S.popoverAbierto = !S.popoverAbierto;
          renderModeDock(S.ctx);
          if (S.popoverAbierto) $s("fcsPopConfirm")?.focus();
        } else if (!S.drawerAbierto) {
          setDrawerOpen(true);
        }
        return;
      }

      if (e.target.closest("#fcsModeOficial")) {
        e.stopPropagation();
        if (S.popoverAbierto) {
          S.popoverAbierto = false;
          renderModeDock(S.ctx);
          return;
        }
        if (S.habilitado) solicitarDesactivar();
        return;
      }

      if (e.target.closest("#fcsDrawerToggle")) {
        e.stopPropagation();
        setDrawerOpen(!S.drawerAbierto);
        return;
      }

      if (e.target.closest("#fcsPopCancel")) {
        e.stopPropagation();
        S.popoverAbierto = false;
        renderModeDock(S.ctx);
        $s("fcsModeSim")?.focus();
        return;
      }

      if (e.target.closest("#fcsPopConfirm")) {
        e.stopPropagation();
        activarSimulador();
        return;
      }

      const popLoad = e.target.closest("[data-fcs-pop-load]");
      if (popLoad) {
        e.stopPropagation();
        const found = S.escenarios.find(
          (x) => x.escenario_id === popLoad.dataset.fcsPopLoad,
        );
        if (found) activarSimulador({ escenario: found });
        return;
      }

      if (e.target.closest("#fcsModePopover")) {
        e.stopPropagation();
      }
    });

    // Cerrar popover al hacer clic fuera (ignorando nodos desconectados por re-render)
    document.addEventListener("click", (e) => {
      if (!S.popoverAbierto) return;
      const dock = $s("fcSimModeDock");
      const path = typeof e.composedPath === "function" ? e.composedPath() : [];
      if (dock && path.includes(dock)) return;
      if (!e.target?.isConnected) return;
      if (e.target.closest("#fcSimModeDock") || e.target.closest("#fcHoja4EditBtn")) {
        return;
      }
      S.popoverAbierto = false;
      if (S.ctx) renderModeDock(S.ctx);
    });

    // Backdrop del drawer (en <= 1279px)
    $s("fcSimDrawerBackdrop")?.addEventListener("click", () => {
      if (S.drawerAbierto) setDrawerOpen(false);
    });

    // Modal de desactivación inteligente (incluye Guardar y salir en línea)
    $s("fcSimConfirmModal")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target?.id === "fcsExitSaveName") {
        e.preventDefault();
        $s("fcsExitSaveBtn")?.click();
      }
    });

    $s("fcSimConfirmModal")?.addEventListener("click", async (e) => {
      if (e.target === $s("fcSimConfirmModal")) {
        cerrarExitModal(true);
        return;
      }
      if (e.target.closest("#fcSimConfirmCancel")) {
        cerrarExitModal(true);
        return;
      }
      if (e.target.closest("#fcSimConfirmOk")) {
        cerrarExitModal(false);
        desactivarInmediato();
        return;
      }
      if (e.target.closest("#fcsExitSaveBtn")) {
        if (S.ocupado || !S.ctx) return;
        const inp = $s("fcsExitSaveName");
        const nombre = (inp?.value || "").trim();
        if (!nombre) {
          toast("Escribe un nombre para guardar el escenario antes de salir.", "warn");
          inp?.focus();
          return;
        }
        const btn = $s("fcsExitSaveBtn");
        S.ocupado = true;
        if (btn) btn.disabled = true;
        try {
          const res = await guardarEscenarioApi(nombre, S.draftDesc || "");
          cerrarExitModal(false);
          desactivarInmediato(
            `Escenario «${res.escenario.nombre}» guardado. Vista Oficial restablecida.`,
          );
        } catch (err) {
          toast(err.message || "No se pudo guardar el escenario.", "err");
        } finally {
          S.ocupado = false;
          if (btn) btn.disabled = false;
        }
      }
    });

    // Teclado global: Escape (modal -> popover) y Focus Trap dentro del modal
    document.addEventListener("keydown", (e) => {
      if (S.confirmAccion) {
        if (e.key === "Escape") {
          cerrarExitModal(true);
          return;
        }
        if (e.key === "Tab") {
          const modal = $s("fcSimConfirmModal");
          const focusables = modal
            ? Array.from(
                modal.querySelectorAll(
                  'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
                ),
              )
            : [];
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (S.popoverAbierto && e.key === "Escape") {
        S.popoverAbierto = false;
        if (S.ctx) renderModeDock(S.ctx);
        $s("fcsModeSim")?.focus();
      }
    });

    window.addEventListener("resize", () => {
      if (S.popoverAbierto) clampPopoverToViewport();
      if (S.habilitado && S.drawerAbierto) syncVisualState(S.ctx);
    });

    // 2) Eventos del banner superior
    $s("fcSimBanner")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-fcs-act]");
      if (!btn || !S.ctx) return;
      const act = btn.dataset.fcsAct;
      if (act === "toggle-drawer" || act === "ir-sim") {
        setDrawerOpen(!S.drawerAbierto);
      } else if (act === "reset-all") {
        S.escenarioActivoId = null;
        S.escenarioNombre = "";
        S.escenarioSnapshot = null;
        if (S.ctx.incluirQali !== S.qaliAlActivar) {
          S.ctx.onToggleQali?.(S.qaliAlActivar, true);
        }
        emitirCambio(ForecastMotor.crearConfigVacia());
        toast("Simulación restablecida al corte base.", "ok");
      } else if (act === "salir-oficial") {
        solicitarDesactivar();
      }
    });

    // 3) Botones del encabezado de Hoja4
    $s("fcHoja4EditBtn")?.addEventListener("click", () => {
      if (!S.ctx) return;
      if (!S.habilitado) {
        S.popoverAbierto = true;
        renderModeDock(S.ctx);
        const dock = $s("fcSimModeDock");
        dock?.scrollIntoView?.({ behavior: "smooth", block: "center" });
        setTimeout(() => $s("fcsPopConfirm")?.focus(), 120);
        return;
      }
      S.editandoHoja4 = !S.editandoHoja4;
      syncHoja4Buttons(S.ctx);
      renderDrawer(S.ctx);
      renderHoja4Body(S.ctx.simData?.paramEnos, S.ctx.config?.paramOverrides);
    });

    $s("fcHoja4ResetBtn")?.addEventListener("click", () => {
      if (!S.ctx) return;
      const cfg = clonarConfig(S.ctx.config);
      cfg.paramOverrides = {};
      emitirCambio(cfg);
      toast("Parámetros Hoja4 restaurados a los valores del corte.", "ok");
    });

    // Edición en línea de celdas Hoja4
    $s("fcParamEnosBody")?.addEventListener("change", (e) => {
      const inp = e.target.closest(".fcs-h4-input");
      if (!inp || !S.ctx) return;
      let keys = [];
      try {
        const parsed = JSON.parse(inp.dataset.h4Keys || "[]");
        keys = Array.isArray(parsed) ? parsed.filter(Boolean) : [];
      } catch {
        keys = String(inp.dataset.h4Keys || inp.dataset.h4Key || "")
          .split(",")
          .filter(Boolean);
      }
      let fields = [];
      try {
        const parsedF = JSON.parse(inp.dataset.h4Fields || "[]");
        fields = Array.isArray(parsedF) ? parsedF.filter(Boolean) : [];
      } catch {
        fields = [];
      }
      if (!fields.length && inp.dataset.h4Field) fields = [inp.dataset.h4Field];
      const isPct = inp.dataset.h4Pct === "1";
      const maxVal = isPct ? 200 : 15;
      const strVal = String(inp.value ?? "").trim();

      if (strVal === "") {
        const cfg = clonarConfig(S.ctx.config);
        keys.forEach((k) => {
          if (cfg.paramOverrides[k]) {
            fields.forEach((field) => delete cfg.paramOverrides[k][field]);
            if (!Object.keys(cfg.paramOverrides[k]).length) {
              delete cfg.paramOverrides[k];
            }
          }
        });
        emitirCambio(cfg);
        return;
      }

      const rawVal = Number(strVal);
      if (!Number.isFinite(rawVal) || rawVal < 0 || rawVal > maxVal) {
        toast(
          isPct
            ? `Ingresa un porcentaje válido entre 0% y ${maxVal}%.`
            : `Ingresa un valor válido entre 0 y ${maxVal}.`,
          "warn",
        );
        renderHoja4Body(S.ctx.simData?.paramEnos, S.ctx.config?.paramOverrides);
        return;
      }

      const storedVal = isPct ? rawVal / 100 : rawVal;
      const baseMap = new Map(
        (S.ctx.baseData?.paramEnos || []).map((p) => [
          ForecastMotor.paramKey(p.variedad, p.edad_campania),
          p,
        ]),
      );
      const cfg = clonarConfig(S.ctx.config);
      keys.forEach((k) => {
        const baseRow = baseMap.get(k);
        fields.forEach((field) => {
          const baseVal =
            baseRow && baseRow[field] != null && baseRow[field] !== ""
              ? Number(baseRow[field])
              : NaN;
          if (Number.isFinite(baseVal) && Math.abs(storedVal - baseVal) < 1e-6) {
            if (cfg.paramOverrides[k]) {
              delete cfg.paramOverrides[k][field];
              if (!Object.keys(cfg.paramOverrides[k]).length) {
                delete cfg.paramOverrides[k];
              }
            }
          } else {
            if (!cfg.paramOverrides[k]) cfg.paramOverrides[k] = {};
            cfg.paramOverrides[k][field] = storedVal;
          }
        });
      });
      emitirCambio(cfg);
    });

    // 4) Delegación del Drawer Lateral (#fcSimDrawer)
    const drawer = $s("fcSimDrawer");
    if (!drawer) return;

    drawer.addEventListener("input", (e) => {
      if (e.target.id === "fcsEscNombre") S.draftNombre = e.target.value;
      else if (e.target.id === "fcsEscDesc") S.draftDesc = e.target.value;
    });

    drawer.addEventListener("keydown", (e) => {
      if (
        e.key === "Enter" &&
        (e.target?.id === "fcsEscNombre" || e.target?.id === "fcsEscDesc")
      ) {
        e.preventDefault();
        $s("fcsEscGuardar")?.click();
      }
    });

    drawer.addEventListener("change", (e) => {
      if (!S.ctx || S.ocupado) return;
      const t = e.target;

      if (t.classList.contains("fcs-enos-sel")) {
        const camp = t.dataset.fcsCamp;
        const val = t.value;
        const baseEnos = ForecastMotor.enosBasePorCampania(S.ctx.baseData);
        const cfg = clonarConfig(S.ctx.config);
        if (val === "__base__" || val === baseEnos[camp]) {
          delete cfg.enosPorCampania[camp];
        } else {
          cfg.enosPorCampania[camp] = val;
        }
        emitirCambio(cfg);
        return;
      }

      if (t.id === "fcsProjQali") {
        S.ctx.onToggleQali?.(t.checked);
        return;
      }

      if (t.id === "fcsProjNv") {
        const cfg = clonarConfig(S.ctx.config);
        cfg.proyectos.incluirNuevaVariedad = t.checked;
        emitirCambio(cfg);
        return;
      }
    });

    drawer.addEventListener("click", async (e) => {
      if (!S.ctx || S.ocupado) return;

      // Tabs internas del drawer
      const dtab = e.target.closest("[data-fcs-dtab]");
      if (dtab) {
        S.drawerTab = dtab.dataset.fcsDtab;
        renderDrawer(S.ctx);
        return;
      }

      // Acciones generales del drawer
      const actBtn = e.target.closest("[data-fcs-act]");
      if (actBtn) {
        const act = actBtn.dataset.fcsAct;
        if (act === "hide-drawer") {
          setDrawerOpen(false);
        } else if (act === "salir-oficial") {
          solicitarDesactivar();
        } else if (act === "reset-all") {
          S.escenarioActivoId = null;
          S.escenarioNombre = "";
          S.escenarioSnapshot = null;
          if (S.ctx.incluirQali !== S.qaliAlActivar) {
            S.ctx.onToggleQali?.(S.qaliAlActivar, true);
          }
          emitirCambio(ForecastMotor.crearConfigVacia());
          toast("Simulación restablecida al corte base.", "ok");
        } else if (act === "reset-hoja4") {
          const cfg = clonarConfig(S.ctx.config);
          cfg.paramOverrides = {};
          emitirCambio(cfg);
          toast("Parámetros Hoja4 restaurados.", "ok");
        } else if (act === "ir-hoja4") {
          S.editandoHoja4 = true;
          if (window.innerWidth < 1280) setDrawerOpen(false);
          S.ctx.onGoHoja4?.();
          toast("Edición de Hoja4 activada.", "ok");
        }
        return;
      }

      // Presets rápidos ENOS (respetando campañas bloqueadas 'Fuerte · Base castigada')
      const presetBtn = e.target.closest("[data-fcs-preset]");
      if (presetBtn) {
        const p = presetBtn.dataset.fcsPreset;
        const cfg = clonarConfig(S.ctx.config);
        cfg.enosPorCampania = {};
        const allCamps = ForecastBD.campaniasEnHorizonte(S.ctx.baseData, true);
        const bloqueadas = ForecastMotor.campaniasBloqueadas
          ? ForecastMotor.campaniasBloqueadas(S.ctx.baseData)
          : new Set();
        if (p === "neutro") {
          allCamps.forEach((c) => {
            if (!bloqueadas.has(c)) cfg.enosPorCampania[c] = "Neutro";
          });
        } else if (p === "nino") {
          ["27/28", "28/29"].forEach((c) => {
            if (allCamps.includes(c) && !bloqueadas.has(c)) {
              cfg.enosPorCampania[c] = "Niño Fuerte";
            }
          });
        } else if (p === "nina") {
          ["27/28", "28/29", "29/30"].forEach((c) => {
            if (allCamps.includes(c) && !bloqueadas.has(c)) {
              cfg.enosPorCampania[c] = "Niña Fuerte";
            }
          });
        }
        emitirCambio(cfg);
        return;
      }

      // Guardar escenario
      if (e.target.closest("#fcsEscGuardar")) {
        const inpN = $s("fcsEscNombre");
        const inpD = $s("fcsEscDesc");
        const nombre = (inpN?.value || "").trim();
        const descripcion = (inpD?.value || "").trim();
        if (!nombre) {
          toast("Escribe un nombre para guardar el escenario de Forecast.", "warn");
          inpN?.focus();
          return;
        }
        S.draftNombre = nombre;
        S.draftDesc = descripcion;
        S.ocupado = true;
        renderDrawer(S.ctx);
        try {
          const res = await guardarEscenarioApi(nombre, descripcion);
          S.draftNombre = "";
          S.draftDesc = "";
          if (!S.habilitado) return;
          S.escenarioActivoId = res.escenario.escenario_id;
          S.escenarioNombre = res.escenario.nombre;
          S.escenarioSnapshot = firmaActual(S.ctx.config, S.ctx.incluirQali);
          emitirCambio(clonarConfig(S.ctx.config), { mantenerId: true });
          toast(`Escenario de Forecast «${res.escenario.nombre}» guardado.`, "ok");
        } catch (err) {
          toast(err.message || "No se pudo guardar el escenario.", "err");
        } finally {
          S.ocupado = false;
          if (S.ctx) {
            renderModeDock(S.ctx);
            renderDrawer(S.ctx);
          }
        }
        return;
      }

      // Aplicar escenario guardado
      const loadBtn = e.target.closest("[data-fcs-load]");
      if (loadBtn) {
        const found = S.escenarios.find(
          (x) => x.escenario_id === loadBtn.dataset.fcsLoad,
        );
        if (found) aplicarEscenarioInterno(found, false);
        return;
      }

      // Eliminar escenario guardado
      const delBtn = e.target.closest("[data-fcs-del]");
      if (delBtn) {
        const eid = delBtn.dataset.fcsDel;
        const nom = delBtn.dataset.fcsNom || eid;
        if (!window.confirm(`¿Eliminar el escenario guardado «${nom}»?`)) return;
        S.ocupado = true;
        renderDrawer(S.ctx);
        try {
          await ForecastBD.eliminarEscenario(eid);
          if (S.escenarioActivoId === eid) {
            S.escenarioActivoId = null;
            S.escenarioNombre = "";
            S.escenarioSnapshot = null;
          }
          await cargarEscenarios(true);
          if (S.ctx) {
            renderModeDock(S.ctx);
            renderBanner(S.ctx.resumen, S.subtabActual);
          }
          toast(`Escenario «${nom}» eliminado.`, "ok");
        } catch (err) {
          toast(err.message || "No se pudo eliminar el escenario.", "err");
        } finally {
          S.ocupado = false;
          if (S.ctx) renderDrawer(S.ctx);
        }
      }
    });
  }

  function syncContext(ctx, subtabActual) {
    S.ctx = ctx;
    if (subtabActual) S.subtabActual = subtabActual;
  }

  function resetearPorCambioCorte() {
    S.popoverAbierto = false;
    S.escenarioActivoId = null;
    S.escenarioNombre = "";
    S.escenarioSnapshot = null;
    S.editandoHoja4 = false;
    S.draftNombre = "";
    S.draftDesc = "";
  }

  async function sync(ctx, subtabActual) {
    wireOnce();
    const seq = ++_syncSeq;
    S.ctx = ctx;
    if (subtabActual) S.subtabActual = subtabActual;

    syncVisualState(ctx);
    renderModeDock(ctx);
    renderBanner(ctx.resumen, S.subtabActual);
    renderDrawer(ctx);
    syncHoja4Buttons(ctx);
    if (S.subtabActual === "rend") {
      renderHoja4Body(ctx.simData?.paramEnos, ctx.config?.paramOverrides);
    }

    if (!S.cargadoEsc) {
      await cargarEscenarios(false);
      if (seq !== _syncSeq || !S.ctx) return;
      renderModeDock(S.ctx);
      if (S.habilitado) renderDrawer(S.ctx);
    }
  }

  return {
    sync,
    syncContext,
    resetearPorCambioCorte,
    renderBanner,
    renderHoja4Body,
    setDrawerOpen,
    onPageHide,
    getEscenarioNombre: () => S.escenarioNombre,
    isHabilitado: () => S.habilitado,
  };
})();
