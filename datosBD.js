// DATOS DEL SERVIDOR — Fuente Principal Unificada:
// · Por defecto («forecast»): usa `datos/forecast_arandano.db` (corte activo vía GET /api/forecast/datos)
//   como fuente principal de bloques para TODA la página (Forecast, Escenarios y Wish List, Editor de Ajustes y Gantt de Poda),
//   heredando silenciosamente de `datos/dashboard.db` (GET /api/datos/estandar) solo los complementos auxiliares:
//   Matriz de Poda, Curva Proyectada/Tiempos (para recalcular curvas al mover podas), Wish List detallado, Histórico/Fechas de siembra y Sector/Ingeniero.
// · Opcional («estandar»): permite volver temporalmente al Presupuesto Estándar F-PYA (`datos/dashboard.db`) desde Carga de Datos.
// · Si cambia o se publica un corte en Forecast (evento `forecast:activo`), actualiza automáticamente Escenarios, Editor y Gantt.
const DatosBD = (() => {
  const PREFIX = "BD · ";
  const STORAGE_FUENTE = "datos_fuente_principal";
  const S = {
    estado: "inicio",
    fuente: (() => {
      try {
        return localStorage.getItem(STORAGE_FUENTE) === "estandar"
          ? "estandar"
          : "forecast";
      } catch (_) {
        return "forecast";
      }
    })(),
    corteActivoId: null,
    corteActivoHuella: null,
    error: "",
    origen: null,
    cargado: null,
    aviso: "",
  };

  let _cargandoForecastSync = false;

  const cuando = (iso) => {
    const d = new Date(iso);
    return isNaN(d)
      ? ""
      : d.toLocaleString("es-PE", {
          dateStyle: "short",
          timeStyle: "short",
          hour12: false,
        });
  };

  const normClave = (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  async function getJson(url) {
    const r = await fetch(url, { cache: "no-store" });
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("json"))
      throw Object.assign(new Error("sin servidor"), { sinServidor: true });
    const o = await r.json();
    if (!r.ok)
      throw Object.assign(new Error(o.error || `Error ${r.status}`), {
        sinDatos: r.status === 404,
      });
    return o;
  }

  const SEMANAS = (o) =>
    Object.keys(o.semanas)
      .map(Number)
      .sort((a, b) => a - b);

  function gridEjecucion(curvas) {
    const sem = SEMANAS(curvas[0]);
    return [
      ["Año", "Módulo", "Variedad", ...sem],
      ...curvas.map((c) => [
        c["Año"],
        c["Módulo"],
        c.Variedad,
        ...sem.map((s) => c.semanas[s]),
      ]),
    ];
  }

  function gridWish(filas) {
    const sem = SEMANAS(filas[0]);
    return [
      [
        "Año",
        "Criterio",
        "Condicion",
        "Aporte_Licenciatario",
        "Licenciatario_STD",
        "Licenciatario_Detallado",
        ...sem,
      ],
      ...filas.map((f) => [
        f["Año"],
        f.Criterio,
        f.Condicion,
        f.Aporte_Licenciatario,
        f.Licenciatario_STD,
        f.Licenciatario_Detallado,
        ...sem.map((s) => f.semanas[s]),
      ]),
    ];
  }

  function armarPresupuesto(d) {
    const nombre = d.origen.archivo;
    const result = buildBudgetFromSheets(
      {
        programacionRows: d.programacion,
        curveRows: d.curva_proyectada,
        tiemposRows: d.tiempos,
        ejecucion: d.curvas_ejecucion.length
          ? {
              name: "Curvas en ejecución (servidor)",
              grid: () => gridEjecucion(d.curvas_ejecucion),
            }
          : null,
        wish: d.wish_list.length
          ? (blocks) =>
              wishFromGrid(
                gridWish(d.wish_list),
                "Wish List (servidor)",
                blocks,
              )
          : null,
      },
      nombre,
    );
    if (!result.data.rows.length)
      throw new Error("La base no trae bloques en Programacion.");
    Object.assign(result.stats, {
      origen: "servidor",
      fuente: "estandar",
      huella: d.origen.huella,
    });
    return result;
  }

  // Construye el dataset completo de Escenarios, Editor de Ajustes y Gantt directamente desde
  // `forecast_arandano.db` (corte activo), enriquecido silenciosamente con catálogos auxiliares de `dashboard.db`.
  function armarPresupuestoDesdeForecast(fcData, estandarAux) {
    const corte = fcData?.corteActivo || {};
    const nombreCorte = corte.nombre || "Corte activo";
    const fileName =
      typeof ForecastEscenario !== "undefined" &&
      typeof ForecastEscenario.nombreSugerido === "function"
        ? ForecastEscenario.nombreSugerido(corte)
        : nombreCorte;
    const numPorOrden = new Map(
      (fcData?.semanasCatalogo || []).map((s) => [Number(s.orden), Number(s.num)]),
    );

    // 1. Catálogos auxiliares desde dashboard.db (si existe): curvas de poda, tiempos, sector y breeder canónico
    let curveTable = {};
    let tiemposLookup = {};
    let histProductivity = [];
    let productivityBase = [];
    const sectorPorBloque = new Map();
    const licPorVariedad = new Map();

    if (estandarAux) {
      try {
        tiemposLookup = buildTiemposLookup(estandarAux.tiempos || []);
      } catch (_) {}
      try {
        curveTable = buildCurveTableFromForecastRows(
          estandarAux.curva_proyectada || [],
          { sector: [] },
        );
      } catch (_) {}
      if (Array.isArray(estandarAux.programacion) && estandarAux.programacion.length) {
        try {
          histProductivity = buildHistProductivityFromProgramacion(
            estandarAux.programacion,
          );
          productivityBase = buildProductivityBaseFromProgramacion(
            estandarAux.programacion,
          );
        } catch (_) {}
        estandarAux.programacion.forEach((p) => {
          const fn = normClave(pick(p, ["Fundo"]));
          const md = normClave(pick(p, ["Mód", "Modulo", "Módulo"]));
          const vr = normClave(pick(p, ["Variedad"]));
          const sec = norm(pick(p, ["Sector"]));
          const lic = breederLabel(pick(p, ["Licenciatario STD", "Licenciatario"]));
          if (sec && fn && md && vr) {
            const k3 = `${fn}|${md}|${vr}`;
            if (!sectorPorBloque.has(k3)) sectorPorBloque.set(k3, sec);
            const k2 = `${fn}|${md}`;
            if (!sectorPorBloque.has(k2)) sectorPorBloque.set(k2, sec);
          }
          if (lic && vr) {
            if (!licPorVariedad.has(vr)) licPorVariedad.set(vr, new Set());
            licPorVariedad.get(vr).add(lic);
          }
        });
      }
    }

    const canonLic = (f) => {
      const vr = normClave(f.variedad);
      const set = licPorVariedad.get(vr);
      if (set && set.size === 1) return [...set][0];
      return breederLabel(f.licenciatario_std || f.licenciatario || "");
    };

    const canonFundo = (raw) => {
      const s = String(raw || "").trim();
      const l = s.toLowerCase();
      if (l === "acp" || l.includes("agricola cerro prieto")) return "ACP";
      if (l === "qali" || l.includes("qali")) return "Qali";
      return s;
    };

    // 2. Agrupar filas OPERACIONES por (company, campaign, module, variety, condition)
    const grupos = new Map();
    const semsPorFila = fcData?.semanasPorFila || {};

    (fcData?.filas || []).forEach((f) => {
      if (f.version !== "OPERACIONES") return;
      const company = canonFundo(f.fundo);
      const campaign = normalizeCampaignLabel(f.campania);
      const module = String(f.modulo ?? "").trim();
      const variety = String(f.variedad ?? "").trim();
      const condition = String(f.condicion ?? "").trim();
      if (!company || !campaign || !variety) return;

      const key = [
        normClave(company),
        normClave(campaign),
        normClave(module),
        normClave(variety),
        normClave(condition),
      ].join("|");

      let g = grupos.get(key);
      if (!g) {
        const fn = normClave(company);
        const md = normClave(module);
        const vr = normClave(variety);
        g = {
          company,
          campaign,
          module,
          variety,
          condition,
          licenciatario: canonLic(f),
          sector:
            sectorPorBloque.get(`${fn}|${md}|${vr}`) ||
            sectorPorBloque.get(`${fn}|${md}`) ||
            "",
          engineer: typeof engineerForModule === "function" ? engineerForModule(module) : "",
          ha_sown: 0,
          ha_prod: 0,
          plants: 0,
          kg: 0,
          base_prune: null,
          tiempo_formacion: null,
          inicio_cosecha: null,
          weekly: Array(52).fill(0),
          _podaKg: new Map(),
          _parts: new Map(),
          _faseEnos: f.fase_enos || "",
          _impactoEnos: f.impacto != null ? Number(f.impacto) : null,
          _kgPltNeutro: f.kg_planta != null ? Number(f.kg_planta) : null,
          _edadCampania: f.num_campania != null ? Number(f.num_campania) : null,
          _fechaSiembra: f.fecha_siembra || "",
        };
        grupos.set(key, g);
      }

      const ha = Number(f.ha) || 0;
      const plants = Number(f.plantas) || 0;
      const kg = (Number(f.toneladas) || 0) * 1000;
      g.ha_sown += ha;
      g.ha_prod += ha;
      g.plants += plants;
      g.kg += kg;

      if (f.transicion != null && g.tiempo_formacion == null) {
        g.tiempo_formacion = Number(f.transicion);
      }
      if (f.inicio_cosecha != null && g.inicio_cosecha == null) {
        const ic = Number(f.inicio_cosecha);
        g.inicio_cosecha = ic > 0 ? cycleWeek(ic) : null;
      }
      if (f.poda != null) {
        const pw = normalizeWeek(Number(f.poda));
        g._podaKg.set(pw, (g._podaKg.get(pw) || 0) + (kg || ha || 1));
        const part = g._parts.get(pw) || { week: pw, to: pw, ha: 0, kg: 0 };
        part.ha += ha;
        part.kg += kg;
        g._parts.set(pw, part);
      }

      (semsPorFila[String(f.fila_id)] || []).forEach(([orden, ton]) => {
        const wNum = numPorOrden.get(Number(orden));
        if (wNum >= 1 && wNum <= 52) {
          g.weekly[wNum - 1] += (Number(ton) || 0) * 1000;
        }
      });
    });

    const newRows = [...grupos.values()].map((g) => {
      if (g._podaKg.size) {
        const porKg = [...g._podaKg.entries()].sort((a, b) => b[1] - a[1]);
        g.base_prune = porKg[0][0];
      }
      const prune_parts = [...g._parts.values()].sort(
        (a, b) => ganttPos(a.week) - ganttPos(b.week),
      );
      delete g._podaKg;
      delete g._parts;

      const sumW = g.weekly.reduce((a, b) => a + b, 0);
      // Si el bloque trae toneladas en fila pero sin desglose semanal, evita quedar vacío en el gráfico
      if (sumW <= 1e-6 && g.kg > 0 && g.inicio_cosecha != null) {
        const idx = Math.max(0, Math.min(51, g.inicio_cosecha - 1));
        g.weekly[idx] = g.kg;
      }

      return {
        ...g,
        prune_parts,
        curva_base: sumW > 0 ? "proyectada" : null,
        base_pct: null,
        _fuenteForecast: true,
        _sinCurvaPropia: sumW <= 1e-6 && g.kg <= 1e-6,
        _podaSustituta: false,
        _podaSustitutaLejana: false,
        _tiempoWeekUsada: g.base_prune,
        _curvaWeekUsada: g.base_prune,
      };
    });

    if (!newRows.length) {
      throw new Error("El corte activo de Forecast Arándano no tiene bloques OPERACIONES.");
    }

    // 3. Wish List unificado: mantiene desglose Breeder/Condición de dashboard.db para campañas cubiertas (25/26–27/28)
    // y completa campañas futuras (28/29–33/34+) directamente desde las filas COMERCIAL del corte activo de forecast_arandano.db.
    let wishRead = null;
    try {
      const wishFilas = Array.isArray(estandarAux?.wish_list)
        ? estandarAux.wish_list.slice()
        : [];
      const aniosCubiertos = new Set(
        wishFilas.map((w) => Number(w["Año"])).filter((n) => Number.isFinite(n)),
      );
      const mapLicWish = (raw) => {
        const s = norm(raw);
        if (!s) return "";
        if (/^oz\b/i.test(s)) return "OZ BLUE";
        return breederLabel(s);
      };
      let agregadasFc = 0;
      (fcData?.filas || []).forEach((f) => {
        if (f.version !== "COMERCIAL") return;
        const yr = parseInt(String(f.campania || ""), 10);
        if (!Number.isFinite(yr) || aniosCubiertos.has(yr)) return;
        const licStd = mapLicWish(f.licenciatario_std || f.licenciatario);
        const cond = norm(f.condicion);
        if (!licStd || !cond) return;
        const semObj = {};
        for (let w = 1; w <= 52; w++) semObj[w] = 0;
        let sumKg = 0;
        (semsPorFila[String(f.fila_id)] || []).forEach(([orden, ton]) => {
          const wNum = numPorOrden.get(Number(orden));
          if (wNum >= 1 && wNum <= 52) {
            const kg = (Number(ton) || 0) * 1000;
            semObj[wNum] += kg;
            sumKg += kg;
          }
        });
        if (sumKg <= 1e-6) return;
        wishFilas.push({
          Año: yr,
          Criterio: "Forecast",
          Condicion: cond,
          Aporte_Licenciatario: Number(f.toneladas) > 0 ? Number(f.toneladas) : sumKg / 1000,
          Licenciatario_STD: licStd,
          Licenciatario_Detallado: norm(f.licenciatario_std || f.licenciatario) || licStd,
          semanas: semObj,
        });
        agregadasFc++;
      });
      if (wishFilas.length) {
        const origenWl = agregadasFc
          ? "Wish List (unificado · BD + Forecast 28/29+)"
          : "Wish List (servidor)";
        wishRead = wishFromGrid(gridWish(wishFilas), origenWl, newRows);
      }
    } catch (e) {
      console.warn("No se pudo leer Wish List unificado:", e);
    }

    const huellaFc = `forecast:${corte.corte_id || "activo"}:${corte.huella || ""}|aux:${estandarAux?.origen?.huella || ""}`;

    return {
      data: {
        weeks: DATA.weeks,
        months: DATA.months,
        rows: newRows,
        paramEnos: fcData.paramEnos || [],
        histProductivity,
        productivityBase,
        wish: wishRead ? wishRead.wish : null,
      },
      curveTable,
      podaMeta: tiemposLookup,
      stats: {
        fileName,
        origen: "servidor",
        fuente: "forecast",
        corteId: corte.corte_id || null,
        corteNombre: nombreCorte,
        huella: huellaFc,
        programacionRows: newRows.length,
        blocks: newRows.length,
        curvePoints: estandarAux?.curva_proyectada?.length || 0,
        tiemposRows: estandarAux?.tiempos?.length || 0,
        histRows: histProductivity.length,
        totalKg: newRows.reduce((a, r) => a + (+r.kg || 0), 0),
        campanas: uniq(newRows.map((r) => r.campaign)),
        sinPoda: [],
        sinCurva: [],
        curvaSector: [],
        sustituto: [],
        lejana: [],
        podaConflicto: [],
        podaRango: [],
        sectorConflicto: [],
        sectorBlocks: newRows.filter((r) => r.sector).length,
        manual: [],
        ejecucion: null,
        histWarning: null,
        wish: wishRead ? wishRead.stats : null,
      },
    };
  }

  function aplicarComplementos(d, forzar) {
    if (!d) return [];
    const nombre = PREFIX + (d.origen?.archivo || "servidor");
    const sin = [];
    const siembra = parseSowingRows(d.fechas_siembra);
    if (siembra.size) {
      if (
        !SOWING.items.size ||
        forzar ||
        String(SOWING.fileName || "").startsWith(PREFIX)
      ) {
        SOWING = {
          fileName: nombre,
          savedAt: Date.now(),
          items: siembra,
        };
        persistSowing();
        renderSowingStatus();
        renderHistory();
      } else sin.push("fechas de siembra");
    }
    const records = podaMatrixFromObjects(d.matriz_poda);
    if (records) {
      const propia =
        podaMatrixLoaded() &&
        !String(PODA_MATRIX.fileName || "").startsWith(PREFIX);
      if (
        (podaMatrixLoaded() && podaMatrixEditedCount() > 0) ||
        (propia && !forzar)
      )
        sin.push("matriz de poda");
      else
        podaMatrixSet(records, PREFIX + (d.origen?.matriz || d.origen?.archivo || "servidor"));
    }
    return sin;
  }

  function aplicarDetalle(filas, archivo) {
    if (!filas) return;
    xdetSet(filas, archivo ? PREFIX + archivo : null, Date.now());
    renderProductivity();
  }

  async function cargar({ aviso = true, forzar = false, fcDataPre = null } = {}) {
    S.estado = "cargando";
    render();
    try {
      let result = null;
      let aux = null;

      if (S.fuente === "forecast") {
        let fcData = fcDataPre;
        try {
          if (!fcData) fcData = await getJson("/api/forecast/datos");
        } catch (eFc) {
          console.warn("Forecast no disponible; usando Presupuesto Estándar:", eFc.message);
          S.fuente = "estandar";
        }
        try {
          aux = await getJson("/api/datos/estandar");
        } catch (_) {
          aux = null;
        }
        if (S.fuente === "forecast" && fcData) {
          result = armarPresupuestoDesdeForecast(fcData, aux);
          S.corteActivoId = fcData.corteActivo?.corte_id || null;
          S.corteActivoHuella = fcData.corteActivo?.huella || null;
          S.origen = {
            archivo: `forecast_arandano.db (${result.stats.corteNombre})`,
            cargado: fcData.corteActivo?.creado_en || aux?.origen?.cargado || new Date().toISOString(),
            huella: result.stats.huella,
          };
        }
      }

      if (!result) {
        const d = aux || (await getJson("/api/datos/estandar"));
        aux = d;
        result = armarPresupuesto(d);
        S.origen = d.origen;
      }

      const savedAt = Date.now();
      applyDataset(result, savedAt);
      const saved = persistBudget(
        {
          data: result.data,
          curveTable: result.curveTable,
          podaMeta: result.podaMeta,
        },
        result.stats,
        savedAt,
      );
      clearBudgetSource();
      renderBudgetSummary(result.stats);
      const sin = aplicarComplementos(aux, forzar);
      if (aux) aplicarDetalle(aux.detalle_excel, aux.origen?.detalle);

      if (typeof ForecastEscenario !== "undefined" && typeof ForecastEscenario.sincronizar === "function") {
        ForecastEscenario.sincronizar();
        if (typeof renderScenarios === "function") renderScenarios();
      }

      S.cargado = result.stats;
      S.estado = "ok";
      S.error = "";
      S.aviso = sin.length ? `Se dejaron como estaban: ${sin.join(" y ")}.` : "";
      const st = $("budgetStatus");
      if (st) {
        st.className = "status ok";
        st.textContent =
          S.fuente === "forecast"
            ? `Fuente principal: Forecast Arándano (${result.stats.corteNombre}) — ${fmt(result.stats.blocks)} bloques, ${fmt(result.stats.totalKg)} kg.`
            : `Presupuesto leído del servidor (${aux?.origen?.archivo || ""}): ${fmt(result.stats.blocks)} bloques, ${fmt(result.stats.totalKg)} kg.`;
      }
      if (aviso) {
        showToast(
          S.fuente === "forecast"
            ? `Forecast Arándano cargado como fuente principal (${result.stats.corteNombre}): ${fmt(result.stats.blocks)} bloques.`
            : `Presupuesto Estándar cargado: ${fmt(result.stats.blocks)} bloques, ${fmt(result.stats.totalKg)} kg.`,
          saved ? "ok" : "warn",
        );
      }
      if (S.fuente === "estandar") {
        showDataQualityModal(result.stats, savedAt);
      }
    } catch (e) {
      S.estado = "error";
      S.error = e.message;
      if (aviso)
        showToast("No se pudieron leer los datos del servidor: " + e.message, "err");
    }
    render();
  }

  function sinServidorConGuardado() {
    if (_budgetStale && _persistedBudget?.stats?.origen === "servidor")
      refreshStaleBudget(true);
  }

  async function iniciar({ forzar = false } = {}) {
    if (location.protocol === "file:") {
      S.estado = "file";
      sinServidorConGuardado();
      render();
      return;
    }

    let est = null;
    try {
      est = await getJson("/api/datos/estado");
    } catch (e) {
      if (e.sinServidor) {
        S.estado = "sin-servidor";
        S.error = e.message;
        sinServidorConGuardado();
        render();
        return;
      }
    }

    // Si la fuente principal es Forecast, verificar su corte activo contra la caché local
    if (S.fuente === "forecast") {
      _cargandoForecastSync = true;
      try {
        const fcData = await getJson("/api/forecast/datos");
        const corte = fcData?.corteActivo || {};
        const huellaEsp = `forecast:${corte.corte_id || "activo"}:${corte.huella || ""}|aux:${est?.ultima_carga?.huella || ""}`;
        S.corteActivoId = corte.corte_id || null;
        S.corteActivoHuella = corte.huella || null;
        S.origen = {
          archivo: `forecast_arandano.db (${corte.nombre || "Corte activo"})`,
          cargado: corte.creado_en || est?.ultima_carga?.cargado,
          huella: huellaEsp,
        };
        const p = loadPersistedBudget();
        const guardado = p?.payload?.data ? p : null;
        const al_dia =
          guardado?.stats?.origen === "servidor" &&
          guardado?.stats?.fuente === "forecast" &&
          guardado.stats.huella === huellaEsp &&
          persistedParserVersion(guardado) === BUDGET_PARSER_VERSION;
        if (forzar || !al_dia) {
          await cargar({ aviso: forzar, forzar, fcDataPre: fcData });
          return;
        }
        if (DATA && !DATA.paramEnos && fcData.paramEnos) {
          DATA.paramEnos = fcData.paramEnos;
        }
        S.cargado = guardado.stats;
        S.estado = "ok";
        render();
        if (typeof ForecastEscenario !== "undefined" && typeof ForecastEscenario.sincronizar === "function") {
          ForecastEscenario.sincronizar();
          if (typeof renderScenarios === "function") renderScenarios();
        }
        try {
          const x = await getJson("/api/datos/detalle_excel");
          aplicarDetalle(x.filas, x.archivo);
        } catch (_) {}
        return;
      } catch (eFc) {
        console.warn("No se pudo leer /api/forecast/datos al iniciar; usando estándar:", eFc.message);
        S.fuente = "estandar";
      } finally {
        _cargandoForecastSync = false;
      }
    }

    if (!est) {
      S.estado = "sin-datos";
      S.error = "No hay datos en el servidor.";
      sinServidorConGuardado();
      render();
      return;
    }

    const huella = est.ultima_carga?.huella;
    S.origen = {
      archivo: est.ultima_carga?.archivo,
      cargado: est.ultima_carga?.cargado,
      huella,
    };
    const p = loadPersistedBudget();
    const guardado = p?.payload?.data ? p : null;
    const al_dia =
      guardado?.stats?.origen === "servidor" &&
      (guardado?.stats?.fuente || "estandar") === "estandar" &&
      guardado.stats.huella === huella &&
      persistedParserVersion(guardado) === BUDGET_PARSER_VERSION;
    if (forzar || !al_dia) {
      await cargar({ forzar });
      return;
    }
    S.cargado = guardado.stats;
    S.estado = "ok";
    render();
    try {
      const x = await getJson("/api/datos/detalle_excel");
      aplicarDetalle(x.filas, x.archivo);
    } catch (e) {
      console.warn("No se pudo leer el detalle del Excel de la base:", e.message);
    }
  }

  function render() {
    const bar = $("datosBd");
    if (!bar) return;
    const oculto = ["file", "sin-servidor", "inicio"].includes(S.estado);
    bar.hidden = oculto;
    if (oculto) return;
    let txt = "",
      cls = "ok",
      btn = "Recargar";
    const o = S.origen || {};
    if (S.estado === "cargando") {
      txt = "Leyendo los datos del servidor…";
      cls = "warn";
    } else if (S.estado === "error") {
      txt = `No se pudo leer los datos del servidor: ${S.error}`;
      cls = "err";
    } else if (S.estado === "sin-datos") {
      txt = "El servidor todavía no tiene datos cargados.";
      cls = "warn";
    } else {
      const c = S.cargado || {};
      if (S.fuente === "forecast") {
        txt = `Fuente principal: Forecast Arándano (${c.corteNombre || "Corte activo"}) · ${fmt(c.blocks)} bloques · ${cuando(o.cargado)}. Edita podas en Gantt o ajustes en Escenarios sobre el Forecast.${S.aviso ? " " + S.aviso : ""}`;
      } else {
        txt = `Presupuesto Estándar (${c.fileName || o.archivo}): ${fmt(c.blocks)} bloques · base del ${cuando(o.cargado)}.${S.aviso ? " " + S.aviso : ""}`;
      }
    }
    bar.className = "hist-bd " + cls;
    $("datosBdTxt").textContent = txt;
    const sel = $("datosFuenteSel");
    if (sel) {
      sel.value = S.fuente;
      sel.disabled = S.estado === "cargando";
    }
    const b = $("datosBdBtn");
    b.hidden = S.estado === "sin-datos";
    b.textContent = btn;
    b.disabled = S.estado === "cargando";
  }

  function cambiarFuente(nuevaFuente) {
    const val = nuevaFuente === "estandar" ? "estandar" : "forecast";
    if (val === S.fuente) return;
    if (typeof confirmDiscardAdjustments === "function" && !confirmDiscardAdjustments()) {
      const sel = $("datosFuenteSel");
      if (sel) sel.value = S.fuente;
      return;
    }
    S.fuente = val;
    try {
      localStorage.setItem(STORAGE_FUENTE, val);
    } catch (_) {}
    cargar({ aviso: true, forzar: true });
  }

  function wire() {
    $("datosBdBtn")?.addEventListener("click", async () => {
      if (!confirmDiscardAdjustments()) return;
      await iniciar({ forzar: true });
    });
    $("datosFuenteSel")?.addEventListener("change", (e) => {
      cambiarFuente(e.target.value);
    });
    $("openDataDrawer")?.addEventListener("click", () => {
      const p = loadPersistedBudget();
      if (p?.stats) S.cargado = p.stats;
      render();
    });
    // Si el usuario cambia o publica un corte activo en Forecast Arándano, refresca toda la página
    document.addEventListener("forecast:activo", (e) => {
      if (S.fuente !== "forecast" || _cargandoForecastSync) return;
      const fcData = e.detail;
      const cid = fcData?.corteActivo?.corte_id || null;
      const hue = fcData?.corteActivo?.huella || null;
      if (!cid || (cid === S.corteActivoId && hue === S.corteActivoHuella)) return;
      _cargandoForecastSync = true;
      cargar({ aviso: true, forzar: true, fcDataPre: fcData }).finally(() => {
        _cargandoForecastSync = false;
      });
    });
  }

  return {
    init: () => {
      wire();
      return iniciar();
    },
    recargar: () => iniciar({ forzar: true }),
    cambiarFuente,
    fuenteActual: () => S.fuente,
    armarPresupuesto,
    armarPresupuestoDesdeForecast,
    estado: () => ({ ...S }),
  };
})();

DatosBD.init();
