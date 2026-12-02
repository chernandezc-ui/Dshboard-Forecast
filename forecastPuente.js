// VISTA · CORTES ACUMULATIVOS EN PARQUET Y PUENTE PROCESO -> FORECAST (ARÁNDANO)
// Vive en la 5ta subpestaña del módulo Forecast Arándano (#page-forecast [data-fcpane="cortes"]).
// - No duplica matemáticas de Escenarios: lee directamente rows, weeks, state, SOWING, curveForRow y podaEfectiva.
// - El puente solo publica los bloques que un escenario cambió (extraerBloquesProceso); nunca el Wish List ni bloques sin ajustes.
// - Nunca escribe en datos/dashboard.db: todas las mutaciones van a /api/forecast/* (5 Parquets fijos).
const ForecastPuente = (() => {
  const DEC = 2;
  const S = {
    wired: false,
    ocupado: false,
    modoAct: "puente", // 'puente' | 'excel'
    cortes: [],
    corteActivoId: null,
    resumenAlmacen: null,
    errorCortes: "",
    // Estado Puente Proceso -> Forecast
    puenteCamp: "",
    puenteFuente: "__presupuesto__",
    puenteFiltroEstado: "cambios", // 'todos' | 'cambios' | 'solo_fc'
    puentePayload: null,
    puentePrev: null,
    puenteAviso: "",
    // Estado Carga Excel
    excelNombre: "",
    excelBase64: "",
    excelBytes: 0,
    excelModo: "merge_selectivo",
    excelPrev: null,
    // Estado Comparador de Cortes
    diffCorteId: null,
    diffCamp: "",
    diffSoloCambios: true,
    diffData: null,
  };

  let _fileSeq = 0;
  let _exportando = false;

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
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return String(iso).slice(0, 16).replace("T", " ");
    return d.toLocaleString("es-PE", {
      dateStyle: "short",
      timeStyle: "short",
      hour12: false,
    });
  };

  const toast = (msg, tipo = "ok") => {
    if (typeof showToast === "function") showToast(msg, tipo);
  };

  const $p = (id) => document.getElementById(id);

  // ------------------------------------------------------- Puente: extracción desde Escenarios
  function campaniasProceso() {
    if (typeof rows === "undefined" || !Array.isArray(rows) || !rows.length) {
      return [];
    }
    const set = new Set();
    rows.forEach((r) => {
      const c = String(r.campaign || "").trim();
      if (/^\d{2}\/\d{2}$/.test(c)) set.add(c);
    });
    return Array.from(set).sort(
      (a, b) => parseInt(a.slice(0, 2), 10) - parseInt(b.slice(0, 2), 10),
    );
  }

  function fuentesProceso() {
    const baseLbl =
      typeof baseLabel === "function" ? baseLabel() : "Presupuesto base";
    const list = [
      { id: "__presupuesto__", label: `Presupuesto activo (${baseLbl})` },
      { id: "__actual__", label: "Escenario actual (ajustes en pantalla)" },
    ];
    if (typeof state !== "undefined" && Array.isArray(state.scenarios)) {
      // Un escenario «Forecast» no es fuente: no tiene ajustes y publicarlo mandaría el presupuesto de Escenarios con su etiqueta
      state.scenarios.filter((sc) => !ForecastEscenario.es(sc)).forEach((sc) => {
        list.push({
          id: sc.id,
          label: `Escenario guardado: ${sc.name}`,
        });
      });
    }
    return list;
  }

  // Solo los bloques que la fuente CAMBIÓ en la campaña (poda movida o kg/planta digitado). Los demás no se mandan: el Forecast los conserva tal
  // cual vienen de BD_ARA, y sin ningún cambio no hay nada que publicar. Hasta 27/28 se calculan con la matriz de poda en año neutral (ver
  // previsualizarPuenteClick); desde 28/29 sin ella: ahí solo vale la matriz ENOS del Forecast, que el servidor aplica al publicar
  // (forecast_cortes._normalizar_puente_payload). El Wish List no se publica: el de Escenarios es el del presupuesto, sin cambios.
  function extraerBloquesProceso(campania, fuenteId) {
    if (!Array.isArray(rows) || !rows.length) {
      throw new Error(
        "No hay presupuesto cargado en «Escenarios y Wish List». Abre esa pantalla o recarga los datos del servidor primero.",
      );
    }
    const campRows = rows.filter((r) => String(r.campaign || "").trim() === campania);
    if (!campRows.length) {
      throw new Error(`No hay bloques de la campaña ${campania} en «Escenarios y Wish List».`);
    }
    const esPropia = fuenteId === "__presupuesto__" || fuenteId === "__actual__";
    const scObj = esPropia ? null : state.scenarios.find((s) => s.id === fuenteId) || null;
    if (!esPropia && !scObj) {
      throw new Error("El escenario seleccionado ya no existe. Vuelve a elegirlo.");
    }
    const srcOv =
      fuenteId === "__actual__"
        ? state.overrides || {}
        : scObj
          ? scObj.overrides || {}
          : baseScenario()?.overrides || {}; // el presupuesto: el del Excel no tiene ajustes; uno elegido como presupuesto, los suyos
    const fuenteNombre =
      fuenteId === "__presupuesto__" ? baseLabel() : fuenteId === "__actual__" ? "Escenario actual" : scObj.name;
    const cambia = (r, o) => !!o && ((o.targetPrune != null && o.targetPrune !== r.base_prune) || o.targetYield != null);

    const filasOp = [];
    campRows.forEach((r) => {
      const ov = srcOv[rowKey(r)];
      if (!cambia(r, ov)) return;
      const keep = [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana];
      let curveKg;
      try {
        curveKg = curveForRow(r, ov, true); // desde 28/29 la matriz de poda ya da factor 1 (podaConMatriz, matrizPoda.js)
      } finally {
        [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana] = keep;
      }
      const semanasT = {};
      let sumKg = 0;
      curveKg.slice(0, weeks.length).forEach((v, i) => {
        const kg = Number(v) || 0;
        if (kg > 0) {
          sumKg += kg;
          const isoW = String(weeks[i]);
          semanasT[isoW] = (semanasT[isoW] || 0) + kg / 1000;
        }
      });
      const it = SOWING && SOWING.items ? SOWING.items.get(sowingKey(r.company, r.module, r.variety)) : null;
      const poda = podaEfectiva(r, ov);
      filasOp.push({
        fundo: String(r.company || "").trim(),
        modulo: String(r.module || "").trim(),
        variedad: String(r.variety || "").trim(),
        condicion: String(r.condition || "Convencional").trim() || "Convencional",
        licenciatario: String(r.licenciatario || r.breeder || "").trim(),
        ha: +(Number(r.ha_prod) || 0).toFixed(8),
        plantas: +(Number(r.plants) || 0).toFixed(6),
        toneladas: +(sumKg / 1000).toFixed(8),
        poda: poda != null && Number.isFinite(Number(poda)) ? Math.round(Number(poda)) : null,
        fecha_siembra: it?.iso || "",
        semanas: Object.fromEntries(Object.entries(semanasT).map(([k, v]) => [k, +v.toFixed(8)])),
      });
    });
    if (!filasOp.length) {
      throw new Error(
        `«${fuenteNombre}» no cambia ningún bloque de la campaña ${campania} (ni poda ni kg/planta): no hay nada que publicar y el Forecast se queda como está.`,
      );
    }
    return {
      campania,
      fuente_nombre: fuenteNombre,
      alcance_version: "OPERACIONES",
      conservar_bloques_solo_forecast: true,
      filas_operaciones: filasOp,
    };
  }

  // ------------------------------------------------------- Utilidades de estado & red
  async function cargarCortes() {
    S.errorCortes = "";
    try {
      const res = await ForecastBD.listarCortes();
      S.cortes = res.cortes || [];
      S.corteActivoId = res.corteActivoId || null;
      S.resumenAlmacen = res.resumenAlmacen || null;
      if (S.diffCorteId && !S.cortes.some((c) => c.corte_id === S.diffCorteId)) {
        S.diffCorteId = null;
        S.diffData = null;
      }
    } catch (e) {
      S.errorCortes = e.message || "No se pudo consultar el historial de cortes.";
      S.cortes = [];
    }
  }

  async function conBloqueo(fn) {
    if (S.ocupado) return;
    S.ocupado = true;
    renderUI();
    try {
      await fn();
    } catch (e) {
      toast(e.message || "Ocurrió un error en la operación.", "err");
    } finally {
      S.ocupado = false;
      renderUI();
    }
  }

  async function refrescarTodoForecast() {
    ForecastBD.invalidarCache();
    await cargarCortes();
    if (
      typeof ForecastView !== "undefined" &&
      typeof ForecastView.recargar === "function"
    ) {
      await ForecastView.recargar();
    }
  }

  function leerArchivoBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        const idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () =>
        reject(new Error("No se pudo leer el archivo seleccionado."));
      reader.readAsDataURL(file);
    });
  }

  // ------------------------------------------------------- Acciones del usuario
  async function previsualizarPuenteClick() {
    const camp = $p("fcpPuenteCamp")?.value || S.puenteCamp;
    const fuente = $p("fcpPuenteFuente")?.value || S.puenteFuente;
    S.puenteCamp = camp;
    S.puenteFuente = fuente;
    await conBloqueo(async () => {
      if (!camp) {
        throw new Error("Selecciona una campaña cargada en Escenarios.");
      }
      // El tipo de año de Escenarios (frío/caliente) no entra al Forecast: se publica en año neutral (sí cuentan las podas movidas y los kg
      // digitados); el clima del Forecast es su fase ENOS. Antes, una campaña rotulada «caliente» llegaba castigada como dato real (27/28, 30/11).
      const payload = podaConTipoDeAnio(PODA_YEAR_TYPE, () => extraerBloquesProceso(camp, fuente));
      const yi = podaYearIdx(camp);
      const avisoAnio =
        yi === PODA_YEAR_TYPE
          ? ""
          : `En Escenarios la campaña ${camp} está como «${PODA_YEAR_TYPES[yi].label}»: el puente la publica en año neutral (el clima del Forecast es su fase ENOS).`;
      S.puenteAviso = avisoAnio;
      const prev = await ForecastBD.previsualizarPuente(payload);
      S.puentePayload = payload;
      S.puentePrev = prev;
      toast(
        `Comparación lista para Campaña ${camp}: ${prev.resumen.bloques_modificados} modificados, ${prev.resumen.bloques_nuevos} nuevos.`,
        "ok",
      );
    });
    const pv = $p("fcpPreviewSection");
    if (pv) pv.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function confirmarPuenteClick() {
    if (!S.puentePayload || !S.puentePrev) return;
    // Leer inputs ANTES de conBloqueo() porque renderUI() destruye y recrea el DOM
    const nombreCorte = ($p("fcpPuenteNombre")?.value || "").trim();
    const motivo = ($p("fcpPuenteMotivo")?.value || "").trim();
    await conBloqueo(async () => {
      const body = {
        ...S.puentePayload,
        nombre_corte: nombreCorte,
        motivo,
      };
      const res = await ForecastBD.aplicarPuente(body);
      S.puentePayload = null;
      S.puentePrev = null;
      S.puenteAviso = "";
      S.diffCorteId = null;
      S.diffData = null;
      await refrescarTodoForecast();
      toast(
        `Campaña ${res.campania} publicada en Forecast («${res.corte?.nombre || "Nuevo corte"}»).`,
        "ok",
      );
    });
  }

  async function previsualizarExcelClick() {
    if (!S.excelBase64) {
      toast("Primero selecciona un archivo Excel (.xlsx) con hoja BD_ARA.", "warn");
      return;
    }
    const modo =
      document.querySelector('input[name="fcpExcelModo"]:checked')?.value ||
      S.excelModo ||
      "merge_selectivo";
    S.excelModo = modo;
    await conBloqueo(async () => {
      const prev = await ForecastBD.previsualizarExcel({
        nombre_archivo: S.excelNombre,
        contenido_base64: S.excelBase64,
        modo,
      });
      S.excelPrev = prev;
      if (!prev.valido) {
        toast(prev.errores?.[0] || "El archivo Excel no pasó la validación.", "err");
      } else {
        toast(
          `Excel validado (${prev.filasArchivo} filas): ${prev.campaniasActualizadas.length} actualizadas, ${prev.campaniasNuevas.length} nuevas.`,
          "ok",
        );
      }
    });
    const pv = $p("fcpPreviewSection");
    if (pv) pv.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function confirmarExcelClick() {
    if (!S.excelBase64 || !S.excelPrev?.valido) return;
    // Leer inputs ANTES de conBloqueo() porque renderUI() destruye y recrea el DOM
    const nombreCorte = ($p("fcpExcelNombre")?.value || "").trim();
    const motivo = ($p("fcpExcelMotivo")?.value || "").trim();
    await conBloqueo(async () => {
      const res = await ForecastBD.aplicarExcel({
        nombre_archivo: S.excelNombre,
        contenido_base64: S.excelBase64,
        modo: S.excelModo,
        nombre_corte: nombreCorte,
        motivo,
      });
      S.excelPrev = null;
      S.excelBase64 = "";
      S.excelNombre = "";
      S.excelBytes = 0;
      S.diffCorteId = null;
      S.diffData = null;
      await refrescarTodoForecast();
      toast(
        `Forecast actualizado desde Excel («${res.corte?.nombre || "Nuevo corte"}»).`,
        "ok",
      );
    });
  }

  async function guardarOficialClick() {
    const inpN = $p("fcpCorteNombre");
    const inpM = $p("fcpCorteMotivo");
    const nombre = (inpN?.value || "").trim();
    const motivo = (inpM?.value || "").trim();
    if (!nombre) {
      toast("Escribe un nombre para el corte oficial (ej. Cierre Nov 26/27).", "warn");
      inpN?.focus();
      return;
    }
    await conBloqueo(async () => {
      const res = await ForecastBD.guardarCorteOficial(nombre, motivo);
      await refrescarTodoForecast();
      toast(`Corte oficial «${res.corte?.nombre || nombre}» guardado.`, "ok");
    });
  }

  async function compararCorteClick(corteId, campania = "") {
    await conBloqueo(async () => {
      const data = await ForecastBD.diferenciasCorte(corteId, campania);
      S.diffCorteId = corteId;
      S.diffCamp = campania;
      S.diffData = data;
    });
    const compEl = $p("fcpCompareSection");
    if (compEl) compEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function restaurarCorteClick(corteId, nombre) {
    const ok = window.confirm(
      `¿Restaurar el Forecast al corte «${nombre}»?\n\nEl estado actual quedará respaldado en el historial y podrás volver si lo necesitas.`,
    );
    if (!ok) return;
    await conBloqueo(async () => {
      const res = await ForecastBD.restaurarCorte(corteId);
      S.diffCorteId = null;
      S.diffData = null;
      S.puentePayload = null;
      S.puentePrev = null;
      S.puenteAviso = "";
      S.excelPrev = null;
      await refrescarTodoForecast();
      toast(
        `Forecast restaurado a «${res.restauradoDe?.nombre || nombre}».`,
        "ok",
      );
    });
  }

  // Lleva el corte a Escenarios y Wish List como escenario de solo lectura (forecastEscenario.js): se guarda solo la referencia, no los datos.
  async function crearEscenarioClick(corteId) {
    const corte = S.cortes.find((c) => c.corte_id === corteId);
    if (!corte) return;
    const sugerido =
      typeof ForecastEscenario.nombreSugerido === "function"
        ? ForecastEscenario.nombreSugerido(corte)
        : String(corte.nombre || corte.corte_id);
    const elegido = window.prompt(
      "Nombre con el que pasará este corte a Escenarios y Wish List:",
      sugerido,
    );
    if (elegido === null) return;
    await conBloqueo(async () => {
      const sc = await ForecastEscenario.crearDesdeCorte(corte, elegido.trim());
      if (!sc) {
        toast("Ese corte ya tiene su escenario en Escenarios y Wish List.", "warn");
        return;
      }
      toast(
        `Escenario «${sc.name}» creado en Escenarios y Wish List y marcado en «Comparar».${corte.tipo === "automatico" ? " Es un corte automático: el sistema puede podarlo; guárdalo como oficial si lo quieres conservar." : ""}`,
        "ok",
      );
    });
  }

  async function eliminarCorteClick(corteId, nombre) {
    const ok = window.confirm(
      `¿Eliminar definitivamente el corte «${nombre}» y compactar los 5 archivos Parquet?`,
    );
    if (!ok) return;
    await conBloqueo(async () => {
      await ForecastBD.eliminarCorte(corteId);
      ForecastEscenario.quitarCorte(corteId); // su escenario en Escenarios ya no tendría datos
      if (S.diffCorteId === corteId) {
        S.diffCorteId = null;
        S.diffData = null;
      }
      await cargarCortes();
      toast(`Corte «${nombre}» eliminado y Parquet compactado.`, "ok");
    });
  }

  async function exportarComparacionExcel() {
    if (_exportando || !S.diffData || typeof XlBook !== "function") return;
    _exportando = true;
    const d = S.diffData;
    const book = new XlBook({ title: "Comparacion Cortes Forecast" });

    const sh1 = book.addSheet("Resumen_Campanias");
    sh1.set(
      1,
      1,
      `Comparación de Cortes · «${d.corte.nombre}» vs Activo «${d.activo.nombre}»`,
      XL.title,
    );
    xlTable(sh1, 3, 1, {
      headers: [
        "Campaña",
        "Corte (t)",
        "Actual (t)",
        "Δ t",
        "Corte (ha)",
        "Actual (ha)",
        "Δ ha",
        "Wish List Actual (t)",
      ],
      rows: (d.porCampania || []).map((r) => [
        r.campania,
        r.t_corte,
        r.t_actual,
        r.delta_t,
        r.ha_corte,
        r.ha_actual,
        r.delta_ha,
        r.wl_actual > 0 ? r.wl_actual : null,
      ]),
      formats: ["text", "dec2", "dec2", "dec2", "dec2", "dec2", "dec2", "dec2"],
    });

    const sh2 = book.addSheet("Diferencias_Bloques");
    sh2.set(1, 1, "Diferencias Bloque por Bloque (OPERACIONES)", XL.title);
    const bloques = S.diffSoloCambios
      ? (d.bloques || []).filter((b) => b.estado !== "igual")
      : d.bloques || [];
    xlTable(sh2, 3, 1, {
      headers: [
        "Campaña",
        "Fundo",
        "Condición",
        "Módulo",
        "Variedad",
        "Estado",
        "Corte (t)",
        "Actual (t)",
        "Δ t",
        "Corte (ha)",
        "Actual (ha)",
        "Δ ha",
      ],
      rows: bloques.map((b) => [
        b.campania,
        b.fundo,
        b.condicion,
        b.modulo,
        b.variedad,
        String(b.estado || "").toUpperCase(),
        b.t_base,
        b.t_nuevo,
        b.delta_t,
        b.ha_base,
        b.ha_nuevo,
        b.delta_ha,
      ]),
      formats: [
        "text",
        "text",
        "text",
        "text",
        "text",
        "text",
        "dec2",
        "dec2",
        "dec2",
        "dec2",
        "dec2",
        "dec2",
      ],
    });

    const safeCid = String(d.corte?.corte_id || "corte")
      .replace(/[^A-Za-z0-9_-]/g, "_")
      .slice(0, 20);
    const fname = `Comparacion_Forecast_${safeCid}.xlsx`;
    try {
      await book.download(fname);
      toast(`Comparación exportada: ${fname}`, "ok");
    } catch (e) {
      toast(`No se pudo exportar Excel: ${e.message}`, "err");
    } finally {
      _exportando = false;
    }
  }

  // ------------------------------------------------------- Render Helpers
  const ESTADO_META = {
    modificado: { lbl: "MODIFICADO", cls: "fcp-st-mod" },
    nuevo: { lbl: "NUEVO", cls: "fcp-st-new" },
    solo_forecast_conservado: { lbl: "SIN CAMBIO (SE CONSERVA)", cls: "fcp-st-keep" },
    solo_forecast_eliminado: { lbl: "ELIMINADO", cls: "fcp-st-del" },
    quitado: { lbl: "QUITADO", cls: "fcp-st-del" },
    igual: { lbl: "IGUAL", cls: "fcp-st-eq" },
  };

  const ORIGEN_LBL = {
    migracion_v1: "Migración inicial",
    excel_completo: "Excel completo",
    excel_parcial: "Excel parcial",
    puente_proceso: "Puente Escenarios",
    manual: "Manual",
    restauracion: "Restauración",
  };

  function badgeEstado(est) {
    const key = String(est || "");
    const m = Object.prototype.hasOwnProperty.call(ESTADO_META, key)
      ? ESTADO_META[key]
      : { lbl: key.toUpperCase(), cls: "fcp-st-eq" };
    return `<span class="fcp-st-badge ${m.cls}">${esc(m.lbl)}</span>`;
  }

  function deltaClass(v) {
    if (v == null || Math.abs(Number(v)) < 0.005) return "fcp-delta-zero";
    return Number(v) > 0 ? "fcp-delta-pos" : "fcp-delta-neg";
  }

  function renderPuentePreviewCard() {
    if (!S.puentePrev) return "";
    const r = S.puentePrev.resumen;
    const allDiff = S.puentePrev.filasDiff || [];
    const filtrados = allDiff.filter((b) => {
      if (S.puenteFiltroEstado === "cambios") return b.estado !== "igual" && b.estado !== "solo_forecast_conservado";
      if (S.puenteFiltroEstado === "solo_fc")
        return b.estado.startsWith("solo_forecast");
      return true;
    });
    return `
      <div class="card panel fcp-card fcp-preview-full" id="fcpPreviewSection">
        <div class="fcp-prev-head">
          <div>
            <h2>Previsualización del Puente · Campaña ${esc(S.puentePrev.campania)}</h2>
            <p class="fcp-sub-block">Fuente: <strong>${esc(S.puentePrev.fuenteNombre)}</strong> · Revisa las diferencias bloque por bloque antes de confirmar.</p>
          </div>
          <div class="fcp-filter-pills" role="group" aria-label="Filtrar bloques de comparación">
            <button type="button" class="fcp-pill${S.puenteFiltroEstado === "cambios" ? " on" : ""}" data-pfilter="cambios">Solo cambios (${allDiff.filter((x) => x.estado !== "igual" && x.estado !== "solo_forecast_conservado").length})</button>
            <button type="button" class="fcp-pill${S.puenteFiltroEstado === "solo_fc" ? " on" : ""}" data-pfilter="solo_fc">Se conservan (${Number(r.bloques_solo_forecast) || 0})</button>
            <button type="button" class="fcp-pill${S.puenteFiltroEstado === "todos" ? " on" : ""}" data-pfilter="todos">Todos (${allDiff.length})</button>
          </div>
        </div>

        ${S.puenteAviso ? `<p class="fcp-note-warn">${esc(S.puenteAviso)}</p>` : ""}

        <div class="fcp-prev-kpis">
          <div class="fcp-pkpi"><small>FORECAST ACTUAL</small><strong>${fmtDec(r.t_forecast)} t</strong><span>${fmtDec(r.ha_forecast)} ha</span></div>
          <div class="fcp-pkpi"><small>RESULTADO FINAL</small><strong>${fmtDec(r.t_resultado_final)} t</strong><span>${fmtDec(r.ha_resultado_final)} ha</span></div>
          <div class="fcp-pkpi"><small>DIFERENCIA (Δ)</small><strong class="${deltaClass(r.delta_t)}">${fmtSigned(r.delta_t)} t</strong><span class="${deltaClass(r.delta_ha)}">${fmtSigned(r.delta_ha)} ha</span></div>
          <div class="fcp-pkpi"><small>BLOQUES</small><strong>${Number(r.bloques_modificados) || 0} mod · ${Number(r.bloques_nuevos) || 0} nuevos</strong><span>${Number(r.bloques_solo_forecast) || 0} se conservan · ${Number(r.bloques_iguales) || 0} igual</span></div>
        </div>

        <div class="fc-excel-wrap fcp-diff-wrap">
          <table class="fc-xl-table fcp-diff-table">
            <thead>
              <tr>
                <th class="fc-th-left">FUNDO</th>
                <th class="fc-th-left">CONDICIÓN</th>
                <th class="fc-th-center">MÓD.</th>
                <th class="fc-th-left">VARIEDAD</th>
                <th class="fc-th-center">ESTADO</th>
                <th>FORECAST (T)</th>
                <th>RESULTADO (T)</th>
                <th>Δ T</th>
                <th>Δ HA</th>
                <th>KG/PLT</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtrados.length
                  ? filtrados
                      .map(
                        (b) => `<tr>
                    <td class="fc-td-left fc-td-fundo">${esc(b.fundo)}</td>
                    <td class="fc-td-left">${esc(b.condicion)}</td>
                    <td class="fc-td-center fc-td-mod">${esc(b.modulo || "—")}</td>
                    <td class="fc-td-left fc-td-var">${esc(b.variedad)}</td>
                    <td class="fc-td-center">${badgeEstado(b.estado)}</td>
                    <td>${fmtDec(b.t_base)}</td>
                    <td><strong>${fmtDec(b.t_nuevo)}</strong></td>
                    <td class="${deltaClass(b.delta_t)}"><strong>${fmtSigned(b.delta_t)}</strong></td>
                    <td class="${deltaClass(b.delta_ha)}">${fmtSigned(b.delta_ha)}</td>
                    <td>${b.kpl_nuevo != null ? fmtDec(b.kpl_nuevo) : "—"}</td>
                  </tr>`,
                      )
                      .join("")
                  : `<tr><td colspan="10" class="fcp-empty-td">No hay bloques en esta categoría de filtro.</td></tr>`
              }
            </tbody>
          </table>
        </div>

        <div class="fcp-confirm-grid">
          <div class="fcp-field">
            <label for="fcpPuenteNombre">Nombre de corte oficial (opcional)</label>
            <input id="fcpPuenteNombre" type="text" maxlength="80" placeholder="Vacío = corte automático (ej. Cierre 26/27 Nov)" />
          </div>
          <div class="fcp-field">
            <label for="fcpPuenteMotivo">Motivo / nota (opcional)</label>
            <input id="fcpPuenteMotivo" type="text" maxlength="200" placeholder="Ej. Ajuste de podas y rendimientos aprobados" />
          </div>
        </div>

        <div class="fcp-actions-row">
          <button type="button" class="btn primary" id="fcpPuenteConfirmar" ${S.ocupado || r.sin_cambios ? "disabled" : ""} ${r.sin_cambios ? 'title="El resultado es igual al Forecast vigente: no hay nada que publicar"' : ""}>Confirmar y publicar al Forecast</button>
          <button type="button" class="btn ghost" id="fcpPuenteCancelar" ${S.ocupado ? "disabled" : ""}>Cancelar</button>
          <span class="fcp-safe-note">El corte actual se conserva en el historial para restaurar si lo necesitas.</span>
        </div>
      </div>
    `;
  }

  function renderPuentePane() {
    const camps = campaniasProceso();
    const fuentes = fuentesProceso();
    if (!camps.includes(S.puenteCamp)) {
      S.puenteCamp = camps.includes("26/27")
        ? "26/27"
        : camps[0] || "";
    }
    if (!fuentes.some((f) => f.id === S.puenteFuente)) {
      S.puenteFuente = "__presupuesto__";
    }

    const sinDatosProceso = camps.length === 0;

    return `
      <div class="fcp-form">
        <p class="fcp-help">
          Publica una campaña trabajada en <strong>Escenarios y Wish List</strong> hacia el Forecast plurianual. Primero compara bloque por bloque; nada cambia hasta que confirmes.
        </p>
        ${
          sinDatosProceso
            ? `<div class="fcp-note-warn">
                Todavía no hay campañas cargadas en <strong>Escenarios y Wish List</strong>. Abre esa pantalla (o recarga la base del servidor) y vuelve aquí para sincronizar.
              </div>`
            : `<div class="fcp-form-grid">
                <div class="fcp-field">
                  <label for="fcpPuenteCamp">Campaña a publicar</label>
                  <select id="fcpPuenteCamp" ${S.ocupado ? "disabled" : ""}>
                    ${camps
                      .map(
                        (c) =>
                          `<option value="${esc(c)}"${c === S.puenteCamp ? " selected" : ""}>Campaña ${esc(c)}</option>`,
                      )
                      .join("")}
                  </select>
                </div>
                <div class="fcp-field">
                  <label for="fcpPuenteFuente">Escenario o presupuesto origen</label>
                  <select id="fcpPuenteFuente" ${S.ocupado ? "disabled" : ""}>
                    ${fuentes
                      .map(
                        (f) =>
                          `<option value="${esc(f.id)}"${f.id === S.puenteFuente ? " selected" : ""}>${esc(f.label)}</option>`,
                      )
                      .join("")}
                  </select>
                </div>
              </div>
              <p class="fcp-tiny-note">Solo se publican los bloques que el escenario <strong>cambió</strong> (poda movida o kg/planta digitado); los demás y el Wish List se quedan como vienen de BD_ARA. Hasta 27/28 cuenta la matriz de poda (en año neutral); desde 28/29 solo la matriz ENOS del Forecast.</p>
              <div class="fcp-actions-row">
                <button type="button" class="btn primary" id="fcpPuentePrevisualizar" ${S.ocupado ? "disabled" : ""}>Comparar antes de publicar</button>
              </div>`
        }
      </div>
    `;
  }

  function renderExcelPreviewCard() {
    if (!S.excelPrev) return "";
    const p = S.excelPrev;
    if (!p.valido) {
      return `
        <div class="card panel fcp-card fcp-preview-full fcp-prev-err" id="fcpPreviewSection">
          <strong>No se pudo validar el archivo Excel</strong>
          <ul>${(p.errores || []).map((e) => `<li>${esc(e)}</li>`).join("")}</ul>
        </div>
      `;
    }
    const todas = [
      ...(p.campaniasActualizadas || []).map((x) => ({ ...x, _tipo: "ACTUALIZAR" })),
      ...(p.campaniasNuevas || []).map((x) => ({ ...x, _tipo: "NUEVA" })),
    ];
    return `
      <div class="card panel fcp-card fcp-preview-full" id="fcpPreviewSection">
        <div class="fcp-prev-head">
          <div>
            <h2>Previsualización de Carga Excel · ${esc(p.nombreArchivo)}</h2>
            <p class="fcp-sub-block">${Number(p.filasArchivo) || 0} filas válidas · ${p.actualizaHoja4 ? "Incluye parámetros Hoja4" : "Conserva Hoja4 actual"}</p>
          </div>
        </div>
        <div class="fc-excel-wrap fcp-diff-wrap">
          <table class="fc-xl-table fcp-diff-table">
            <thead>
              <tr>
                <th class="fc-th-center">CAMPAÑA</th>
                <th class="fc-th-center">ACCIÓN</th>
                <th class="fc-th-left">VERSIONES</th>
                <th>ANTES (T)</th>
                <th>DESPUÉS (T)</th>
                <th>Δ T</th>
                <th>Δ HA</th>
                <th>WISH LIST FINAL (T)</th>
              </tr>
            </thead>
            <tbody>
              ${todas
                .map(
                  (c) => `<tr>
                <td class="fc-td-center"><strong>${esc(c.campania)}</strong></td>
                <td class="fc-td-center"><span class="fcp-st-badge ${c._tipo === "NUEVA" ? "fcp-st-new" : "fcp-st-mod"}">${c._tipo}</span></td>
                <td class="fc-td-left">${esc((c.versiones || []).join(", "))}</td>
                <td>${fmtDec(c.t_antes)}</td>
                <td><strong>${fmtDec(c.t_despues)}</strong></td>
                <td class="${deltaClass(c.delta_t)}"><strong>${fmtSigned(c.delta_t)}</strong></td>
                <td class="${deltaClass(c.delta_ha)}">${fmtSigned(c.delta_ha)}</td>
                <td>${c.wl_despues > 0 ? fmtDec(c.wl_despues) : "—"}</td>
              </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
        ${
          p.campaniasConservadas?.length
            ? `<p class="fcp-meta-line"><strong>Conservadas sin cambios (${p.campaniasConservadas.length}):</strong> ${esc(p.campaniasConservadas.join(", "))}</p>`
            : ""
        }
        ${
          p.campaniasEliminadas?.length
            ? `<p class="fcp-note-warn"><strong>Modo reemplazo total:</strong> saldrán del Forecast activo las campañas ${esc(p.campaniasEliminadas.join(", "))} (se guardará respaldo automático previo).</p>`
            : ""
        }
        <div class="fcp-confirm-grid">
          <div class="fcp-field">
            <label for="fcpExcelNombre">Nombre de corte oficial (opcional)</label>
            <input id="fcpExcelNombre" type="text" maxlength="80" placeholder="Vacío = corte automático" />
          </div>
          <div class="fcp-field">
            <label for="fcpExcelMotivo">Motivo / nota (opcional)</label>
            <input id="fcpExcelMotivo" type="text" maxlength="200" placeholder="Ej. Incorporación de campaña 40/41" />
          </div>
        </div>
        <div class="fcp-actions-row">
          <button type="button" class="btn primary" id="fcpExcelConfirmar" ${S.ocupado ? "disabled" : ""}>Confirmar carga al Forecast</button>
          <button type="button" class="btn ghost" id="fcpExcelCancelar" ${S.ocupado ? "disabled" : ""}>Cancelar</button>
        </div>
      </div>
    `;
  }

  function renderExcelPane() {
    return `
      <div class="fcp-form">
        <p class="fcp-help">
          Sube el Excel completo de Forecast o un archivo parcial con hoja <code>BD_ARA</code> para actualizar campañas existentes o <strong>agregar campañas nuevas</strong> (ej. <code>40/41</code>). Solo se procesa cultivo <strong>Arándano</strong>.
        </p>
        <div class="fcp-file-box">
          <label for="fcpExcelFile" class="fcp-file-label">Archivo Excel (.xlsx / .xlsm)</label>
          <input id="fcpExcelFile" type="file" accept=".xlsx,.xlsm" ${S.ocupado ? "disabled" : ""} />
          ${
            S.excelNombre
              ? `<span class="fcp-file-picked">Seleccionado: <strong>${esc(S.excelNombre)}</strong> (${(S.excelBytes / 1024).toFixed(0)} KB)</span>`
              : ""
          }
        </div>
        <div class="fcp-radios" role="radiogroup" aria-label="Modo de carga de Excel">
          <label class="fcp-radio-card${S.excelModo === "merge_selectivo" ? " on" : ""}">
            <input type="radio" name="fcpExcelModo" value="merge_selectivo" ${S.excelModo === "merge_selectivo" ? "checked" : ""} ${S.ocupado ? "disabled" : ""} />
            <div>
              <strong>Merge selectivo (recomendado)</strong>
              <small>Reemplaza solo las campañas/versiones presentes en el archivo, agrega nuevas campañas y conserva las demás + Wish List intactos.</small>
            </div>
          </label>
          <label class="fcp-radio-card${S.excelModo === "reemplazar_todo" ? " on" : ""}">
            <input type="radio" name="fcpExcelModo" value="reemplazar_todo" ${S.excelModo === "reemplazar_todo" ? "checked" : ""} ${S.ocupado ? "disabled" : ""} />
            <div>
              <strong>Reemplazar todo el Forecast</strong>
              <small>Sustituye todo el horizonte por el archivo cargado (crea respaldo automático antes).</small>
            </div>
          </label>
        </div>
        <div class="fcp-actions-row">
          <button type="button" class="btn primary" id="fcpExcelPrevisualizar" ${S.ocupado || !S.excelBase64 ? "disabled" : ""}>Previsualizar archivo</button>
        </div>
      </div>
    `;
  }

  function renderHistorialCard() {
    const alm = S.resumenAlmacen;
    const almTxt = alm
      ? `${alm.archivosParquet} Parquets fijos · ${alm.oficiales} oficiales · ${alm.automaticos}/${alm.maxAutomaticos} auto`
      : "5 Parquets fijos (zstd)";

    const listaHtml = S.errorCortes
      ? `<p class="fcp-note-warn">${esc(S.errorCortes)}</p>`
      : S.cortes.length === 0
        ? `<p class="fcp-help">Todavía no hay cortes registrados en <code>datos/forecast/</code>.</p>`
        : `<ul class="fcp-cut-list">
            ${S.cortes
              .map((c) => {
                const activo = Boolean(c.es_activo);
                const compOn = S.diffCorteId === c.corte_id;
                const camps = c.campanias_tocadas || [];
                const campsLbl =
                  camps.length > 4
                    ? `${camps[0]}–${camps[camps.length - 1]} (${camps.length} camp.)`
                    : camps.join(", ") || "—";
                return `<li class="fcp-cut-item${activo ? " is-active" : ""}${compOn ? " is-comparing" : ""}">
                  <div class="fcp-cut-main">
                    <div class="fcp-cut-top">
                      <strong>${esc(c.nombre)}</strong>
                      <div class="fcp-cut-badges">
                        ${activo ? '<span class="fcp-badge fcp-badge-active">ACTIVO</span>' : ""}
                        <span class="fcp-badge ${c.tipo === "oficial" ? "fcp-badge-oficial" : "fcp-badge-auto"}">${c.tipo === "oficial" ? "OFICIAL" : "AUTO"}</span>
                        <span class="fcp-badge fcp-badge-orig">${esc(Object.prototype.hasOwnProperty.call(ORIGEN_LBL, c.origen) ? ORIGEN_LBL[c.origen] : c.origen)}</span>
                      </div>
                    </div>
                    <div class="fcp-cut-meta">
                      <span>${esc(fmtFecha(c.creado_en))}</span>
                      <span>·</span>
                      <span>25/26–33/34: <b>${fmtDec(c.total_comercial_t)} t</b></span>
                      <span>·</span>
                      <span>Horizonte: <b>${fmtDec(c.total_horizonte_t)} t</b></span>
                      <span>·</span>
                      <span>${Number(c.num_filas) || 0} filas</span>
                    </div>
                    <div class="fcp-cut-sub">
                      <span>Campañas tocadas: ${esc(campsLbl)}</span>
                      ${c.motivo ? `<span> · ${esc(c.motivo)}</span>` : ""}
                    </div>
                  </div>
                  <div class="fcp-cut-actions">
                    ${
                      ForecastEscenario.existe(c.corte_id)
                        ? '<span class="fcp-active-hint" title="Ya está en la lista de escenarios de Escenarios y Wish List">✓ En Escenarios</span>'
                        : `<button type="button" class="btn ghost fcp-btn-sm" data-acc="escenario" data-id="${esc(c.corte_id)}" title="Agregar este corte como escenario de solo lectura en Escenarios y Wish List, para compararlo en los gráficos sin restaurarlo" ${S.ocupado ? "disabled" : ""}>Crear escenario</button>`
                    }
                    ${
                      activo
                        ? '<span class="fcp-active-hint">En pantalla</span>'
                        : `<button type="button" class="btn ghost fcp-btn-sm" data-acc="comparar" data-id="${esc(c.corte_id)}" ${S.ocupado ? "disabled" : ""}>${compOn ? "Comparando" : "Comparar"}</button>
                           <button type="button" class="btn ghost fcp-btn-sm" data-acc="restaurar" data-id="${esc(c.corte_id)}" data-nombre="${esc(c.nombre)}" ${S.ocupado ? "disabled" : ""}>Restaurar</button>
                           <button type="button" class="btn ghost fcp-btn-sm fcp-btn-danger" data-acc="eliminar" data-id="${esc(c.corte_id)}" data-nombre="${esc(c.nombre)}" ${S.ocupado ? "disabled" : ""}>Eliminar</button>`
                    }
                  </div>
                </li>`;
              })
              .join("")}
          </ul>`;

    return `
      <div class="card panel fcp-card">
        <div class="fc-pane-head">
          <h2>Historial de Cortes (Parquet Acumulativo)</h2>
          <span class="tag fcp-storage-tag" title="Todos los cortes viven particionados por corte_id dentro de 5 archivos Parquet fijos comprimidos con zstd">${esc(almTxt)}</span>
        </div>
        <div class="fcp-save-bar">
          <input id="fcpCorteNombre" type="text" maxlength="80" placeholder="Nombre del corte (ej. Cierre Nov 26/27)" aria-label="Nombre de corte oficial" ${S.ocupado ? "disabled" : ""} />
          <button type="button" class="btn primary" id="fcpGuardarOficial" ${S.ocupado ? "disabled" : ""}>+ Guardar corte oficial</button>
          <input id="fcpCorteMotivo" class="fcp-save-motivo" type="text" maxlength="200" placeholder="Motivo o nota opcional (ej. Ajuste aprobado con Gerencia)…" aria-label="Motivo del corte oficial" ${S.ocupado ? "disabled" : ""} />
        </div>
        <p class="fcp-tiny-note">Los cortes <strong>oficiales</strong> nunca se borran solos; el sistema conserva hasta 5 cortes automáticos inactivos y compacta automáticamente los 5 archivos Parquet.</p>
        ${listaHtml}
      </div>
    `;
  }

  function renderComparadorCard() {
    if (!S.diffData) return "";
    const d = S.diffData;
    const campOrd = (c) => {
      const m = /^(\d{2})\/(\d{2})$/.exec(String(c || ""));
      return m ? parseInt(m[1], 10) : 999;
    };
    const allCamps = Array.from(
      new Set([
        ...(d.corte?.campanias_totales || []),
        ...(d.activo?.campanias_totales || []),
      ]),
    ).sort((a, b) => campOrd(a) - campOrd(b));
    const bloquesAll = d.bloques || [];
    const bloques = S.diffSoloCambios
      ? bloquesAll.filter((b) => b.estado !== "igual")
      : bloquesAll;

    return `
      <div class="card panel fcp-card fcp-compare-card" id="fcpCompareSection">
        <div class="fc-pane-head">
          <div>
            <h2>Comparador de Cortes</h2>
            <p class="fcp-sub-block">
              Base: <strong>${esc(d.corte.nombre)}</strong> (${esc(fmtFecha(d.corte.creado_en))})
              &nbsp;→&nbsp;
              Activo: <strong>${esc(d.activo.nombre)}</strong>
            </p>
          </div>
          <div class="fcp-compare-tools">
            <select id="fcpDiffCamp" aria-label="Filtrar campaña en comparación">
              <option value="">Todas las campañas</option>
              ${allCamps
                .map(
                  (c) =>
                    `<option value="${esc(c)}"${c === S.diffCamp ? " selected" : ""}>Campaña ${esc(c)}</option>`,
                )
                .join("")}
            </select>
            <label class="fcp-check-inline">
              <input type="checkbox" id="fcpDiffSoloCambios" ${S.diffSoloCambios ? "checked" : ""} />
              <span>Solo cambios (${bloquesAll.filter((x) => x.estado !== "igual").length})</span>
            </label>
            <button type="button" class="btn ghost fcp-btn-sm" id="fcpDiffExport">Exportar Excel</button>
            <button type="button" class="btn ghost fcp-btn-sm" id="fcpDiffCerrar">Cerrar</button>
          </div>
        </div>

        <h3 class="fcp-subh3">Resumen por campaña</h3>
        <div class="fc-excel-wrap fcp-diff-wrap" style="margin-bottom:14px">
          <table class="fc-xl-table fcp-diff-table">
            <thead>
              <tr>
                <th class="fc-th-center">CAMPAÑA</th>
                <th>CORTE (T)</th>
                <th>ACTUAL (T)</th>
                <th>Δ T</th>
                <th>CORTE (HA)</th>
                <th>ACTUAL (HA)</th>
                <th>Δ HA</th>
                <th>WISH LIST ACTUAL (T)</th>
              </tr>
            </thead>
            <tbody>
              ${(d.porCampania || [])
                .map(
                  (r) => `<tr>
                <td class="fc-td-center"><strong>${esc(r.campania)}</strong></td>
                <td>${fmtDec(r.t_corte)}</td>
                <td><strong>${fmtDec(r.t_actual)}</strong></td>
                <td class="${deltaClass(r.delta_t)}"><strong>${fmtSigned(r.delta_t)}</strong></td>
                <td>${fmtDec(r.ha_corte)}</td>
                <td>${fmtDec(r.ha_actual)}</td>
                <td class="${deltaClass(r.delta_ha)}">${fmtSigned(r.delta_ha)}</td>
                <td>${r.wl_actual > 0 ? fmtDec(r.wl_actual) : "—"}</td>
              </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>

        <h3 class="fcp-subh3">Detalle bloque por bloque (${bloques.length} de ${bloquesAll.length})</h3>
        <div class="fc-excel-wrap fcp-diff-wrap">
          <table class="fc-xl-table fcp-diff-table">
            <thead>
              <tr>
                <th class="fc-th-center">CAMP.</th>
                <th class="fc-th-left">FUNDO</th>
                <th class="fc-th-left">CONDICIÓN</th>
                <th class="fc-th-center">MÓD.</th>
                <th class="fc-th-left">VARIEDAD</th>
                <th class="fc-th-center">ESTADO</th>
                <th>CORTE (T)</th>
                <th>ACTUAL (T)</th>
                <th>Δ T</th>
                <th>Δ HA</th>
              </tr>
            </thead>
            <tbody>
              ${
                bloques.length
                  ? bloques
                      .map(
                        (b) => `<tr>
                    <td class="fc-td-center">${esc(b.campania)}</td>
                    <td class="fc-td-left fc-td-fundo">${esc(b.fundo)}</td>
                    <td class="fc-td-left">${esc(b.condicion)}</td>
                    <td class="fc-td-center fc-td-mod">${esc(b.modulo || "—")}</td>
                    <td class="fc-td-left fc-td-var">${esc(b.variedad)}</td>
                    <td class="fc-td-center">${badgeEstado(b.estado)}</td>
                    <td>${fmtDec(b.t_base)}</td>
                    <td><strong>${fmtDec(b.t_nuevo)}</strong></td>
                    <td class="${deltaClass(b.delta_t)}"><strong>${fmtSigned(b.delta_t)}</strong></td>
                    <td class="${deltaClass(b.delta_ha)}">${fmtSigned(b.delta_ha)}</td>
                  </tr>`,
                      )
                      .join("")
                  : `<tr><td colspan="10" class="fcp-empty-td">Los dos cortes son idénticos para los filtros seleccionados.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderUI() {
    const root = $p("fcCortesRoot");
    if (!root) return;

    const previewCardHtml =
      S.modoAct === "puente"
        ? renderPuentePreviewCard()
        : renderExcelPreviewCard();

    root.innerHTML = `
      <div class="fcp-grid">
        <div class="card panel fcp-card">
          <div class="fc-pane-head">
            <h2>Actualizar Forecast Arándano</h2>
            <div class="fcp-mode-tabs" role="tablist" aria-label="Origen de actualización del Forecast">
              <button type="button" class="fcp-mode-btn${S.modoAct === "puente" ? " on" : ""}" role="tab" aria-selected="${S.modoAct === "puente" ? "true" : "false"}" data-fcpmode="puente">Desde Escenarios y Wish List</button>
              <button type="button" class="fcp-mode-btn${S.modoAct === "excel" ? " on" : ""}" role="tab" aria-selected="${S.modoAct === "excel" ? "true" : "false"}" data-fcpmode="excel">Desde Excel (.xlsx)</button>
            </div>
          </div>
          ${S.modoAct === "puente" ? renderPuentePane() : renderExcelPane()}
        </div>
        ${renderHistorialCard()}
      </div>
      ${previewCardHtml}
      ${renderComparadorCard()}
    `;
  }

  function wireEventsOnce() {
    if (S.wired) return;
    const root = $p("fcCortesRoot");
    if (!root) return;
    S.wired = true;

    root.addEventListener("click", (e) => {
      if (S.ocupado) return;
      const modeBtn = e.target.closest("[data-fcpmode]");
      if (modeBtn) {
        S.modoAct = modeBtn.dataset.fcpmode;
        renderUI();
        return;
      }

      const pFilter = e.target.closest("[data-pfilter]");
      if (pFilter) {
        S.puenteFiltroEstado = pFilter.dataset.pfilter;
        renderUI();
        return;
      }

      const accBtn = e.target.closest("[data-acc]");
      if (accBtn) {
        const acc = accBtn.dataset.acc;
        const cid = accBtn.dataset.id;
        const nom = accBtn.dataset.nombre || cid;
        if (acc === "comparar") compararCorteClick(cid, "");
        else if (acc === "restaurar") restaurarCorteClick(cid, nom);
        else if (acc === "eliminar") eliminarCorteClick(cid, nom);
        else if (acc === "escenario") crearEscenarioClick(cid);
        return;
      }

      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.id === "fcpPuentePrevisualizar") previsualizarPuenteClick();
      else if (btn.id === "fcpPuenteConfirmar") confirmarPuenteClick();
      else if (btn.id === "fcpPuenteCancelar") {
        S.puentePrev = null;
        S.puentePayload = null;
        S.puenteAviso = "";
        renderUI();
      } else if (btn.id === "fcpExcelPrevisualizar") previsualizarExcelClick();
      else if (btn.id === "fcpExcelConfirmar") confirmarExcelClick();
      else if (btn.id === "fcpExcelCancelar") {
        S.excelPrev = null;
        renderUI();
      } else if (btn.id === "fcpGuardarOficial") guardarOficialClick();
      else if (btn.id === "fcpDiffExport") exportarComparacionExcel();
      else if (btn.id === "fcpDiffCerrar") {
        S.diffCorteId = null;
        S.diffData = null;
        renderUI();
      }
    });

    root.addEventListener("change", async (e) => {
      const t = e.target;
      if (!t) return;
      if (t.id === "fcpPuenteCamp") {
        S.puenteCamp = t.value;
        S.puentePrev = null;
        S.puentePayload = null;
        renderUI();
      } else if (t.id === "fcpPuenteFuente") {
        S.puenteFuente = t.value;
        S.puentePrev = null;
        S.puentePayload = null;
        renderUI();
      } else if (t.name === "fcpExcelModo") {
        S.excelModo = t.value;
        S.excelPrev = null;
        renderUI();
      } else if (t.id === "fcpExcelFile") {
        if (S.ocupado) return;
        const mySeq = ++_fileSeq;
        const file = t.files?.[0];
        S.excelPrev = null;
        if (!file) {
          S.excelNombre = "";
          S.excelBase64 = "";
          S.excelBytes = 0;
          renderUI();
          return;
        }
        if (file.size > 18 * 1024 * 1024) {
          toast("El archivo excede 18 MB (límite del servidor local).", "err");
          S.excelNombre = "";
          S.excelBase64 = "";
          S.excelBytes = 0;
          t.value = "";
          renderUI();
          return;
        }
        try {
          const b64 = await leerArchivoBase64(file);
          if (mySeq !== _fileSeq) return;
          S.excelNombre = file.name;
          S.excelBytes = file.size;
          S.excelBase64 = b64;
        } catch (err) {
          if (mySeq !== _fileSeq) return;
          toast(err.message, "err");
          S.excelNombre = "";
          S.excelBase64 = "";
          S.excelBytes = 0;
        }
        renderUI();
      } else if (t.id === "fcpDiffCamp" && S.diffCorteId) {
        if (S.ocupado) return;
        compararCorteClick(S.diffCorteId, t.value);
      } else if (t.id === "fcpDiffSoloCambios") {
        if (S.ocupado) return;
        S.diffSoloCambios = t.checked;
        renderUI();
      }
    });
  }

  function invalidar() {
    S.puentePayload = null;
    S.puentePrev = null;
    S.puenteAviso = "";
    if ($p("fcCortesRoot")?.innerHTML) {
      renderUI();
    }
  }

  async function render() {
    wireEventsOnce();
    await cargarCortes();
    renderUI();
  }

  return { render, invalidar };
})();
