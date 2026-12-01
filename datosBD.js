// DATOS ESTÁNDAR DESDE LA BASE DEL SERVIDOR (datos/dashboard.db, que servidor.py llena con archivos/Presupuesto_Estandar_*.xlsx)
// El servidor local entrega, de solo lectura:
//   GET /api/datos/estado     → qué se cargó en la base y cuándo (con la huella de los archivos de origen)
//   GET /api/datos/estandar   → las hojas del presupuesto con las columnas del Excel + fechas de siembra, matriz de poda y el detalle del Excel (F-PYA)
//   GET /api/datos/detalle_excel → solo ese detalle (se pide aparte cuando el presupuesto guardado ya está al día)
// Al abrir la página se lee solo, sin subir nada, y se arma el presupuesto con el mismo código que lee el Excel (buildBudgetFromSheets).
// Reglas de cuándo se lee solo:
//   · no hay presupuesto en el navegador → se lee el del servidor;
//   · el presupuesto del navegador ya viene del servidor y los archivos cambiaron (otra huella) o la lectura se actualizó → se vuelve a leer;
//   · el presupuesto se subió a mano desde un archivo → NO se pisa: la barra lo avisa y deja «Usar los del servidor».
// Las fechas de siembra y la matriz de poda siguen la misma idea: se llenan si están vacías o si ya venían del servidor; una matriz con ediciones a mano nunca se pisa.
// Sin servidor (la página abierta con doble clic o con `python -m http.server`) o sin datos cargados, la barra no aparece / avisa y todo sigue como antes.
// Depende de app.js (buildBudgetFromSheets, applyDataset, persistBudget, SOWING…), wishlist.js y matrizPoda.js, que se cargan antes.
const DatosBD = (() => {
  const PREFIX = "BD · "; // el nombre con que se guardan las fechas de siembra y la matriz leídas del servidor
  const S = {
    estado: "inicio",
    error: "",
    origen: null,
    cargado: null,
    aviso: "",
  };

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

  async function getJson(url) {
    const r = await fetch(url, { cache: "no-store" });
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("json"))
      throw Object.assign(new Error("sin servidor"), { sinServidor: true }); // un servidor estático devuelve HTML o 404: no hay API
    const o = await r.json();
    if (!r.ok)
      throw Object.assign(new Error(o.error || `Error ${r.status}`), {
        sinDatos: r.status === 404,
      });
    return o;
  }

  // Las hojas que se leen como cuadrícula de celdas (encabezado con las semanas como números), igual que cuando vienen del Excel.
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
      huella: d.origen.huella,
    });
    return result;
  }

  // Fechas de siembra y matriz de poda: solo si están vacías o ya venían del servidor (la matriz, además, sin ediciones a mano). Devuelve qué dejó sin tocar.
  function aplicarComplementos(d, forzar) {
    const nombre = PREFIX + d.origen.archivo;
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
        podaMatrixSet(records, PREFIX + (d.origen.matriz || d.origen.archivo));
    }
    return sin;
  }

  // Detalle del Excel de presupuesto (F-PYA, hoja «Histórico Cosecha»): alimenta el desglose «+» de la tabla de productividad. No se guarda en el navegador:
  // se lee de la base cada vez que se abre la página (por eso iniciar() lo pide aparte cuando el presupuesto ya está al día).
  function aplicarDetalle(filas, archivo) {
    xdetSet(filas, archivo ? PREFIX + archivo : null, Date.now());
    renderProductivity();
  }

  async function cargar({ aviso = true, forzar = false } = {}) {
    S.estado = "cargando";
    render();
    try {
      const d = await getJson("/api/datos/estandar");
      const result = armarPresupuesto(d);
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
      clearBudgetSource(); // no hay Excel subido del que releer: el servidor es la fuente
      renderBudgetSummary(result.stats);
      const sin = aplicarComplementos(d, forzar);
      aplicarDetalle(d.detalle_excel, d.origen.detalle);
      S.origen = d.origen;
      S.cargado = result.stats;
      S.estado = "ok";
      S.error = "";
      S.aviso = sin.length
        ? `Se dejaron como estaban: ${sin.join(" y ")}.`
        : "";
      const st = $("budgetStatus");
      if (st) {
        st.className = "status ok";
        st.textContent = `Presupuesto leído del servidor (${d.origen.archivo}): ${fmt(result.stats.blocks)} bloques, ${fmt(result.stats.totalKg)} kg.`;
      }
      if (aviso)
        showToast(
          `Presupuesto leído del servidor: ${fmt(result.stats.blocks)} bloques, ${fmt(result.stats.totalKg)} kg.${S.aviso ? " " + S.aviso : ""}`,
          saved ? "ok" : "warn",
        );
      if (!saved)
        showToast(
          "Leído, pero no se pudo guardar en este navegador — se volverá a leer del servidor al recargar.",
          "warn",
        );
      showDataQualityModal(result.stats, savedAt);
    } catch (e) {
      S.estado = "error";
      S.error = e.message;
      if (aviso)
        showToast(
          "No se pudo leer el presupuesto del servidor: " + e.message,
          "err",
        );
    }
    render();
  }

  // El presupuesto guardado se calculó con una lectura anterior y no hay servidor para releerlo: se avisa igual que con un Excel sin copia.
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
    let est;
    try {
      est = await getJson("/api/datos/estado");
    } catch (e) {
      S.estado = e.sinServidor
        ? "sin-servidor"
        : e.sinDatos
          ? "sin-datos"
          : "error";
      S.error = e.message;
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
    // Solo vale lo guardado si vino de este servidor, con esta base y con la lectura actual; cualquier otra cosa se vuelve a leer de la base.
    const al_dia =
      guardado?.stats?.origen === "servidor" &&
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
      console.warn("No se pudo leer el detalle del Excel de la base:", e.message); // la tabla de productividad sigue sin el desglose del Excel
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
      txt =
        "El servidor todavía no tiene datos cargados: carga uno con «python_portable/python.exe cargar_datos.py» (con Presupuesto_Estandar_*.xlsx en la carpeta archivos/) y recarga la página; mira la consola de la carga si falló.";
      cls = "warn";
    } else {
      const c = S.cargado || {};
      txt = `Presupuesto leído del servidor (${c.fileName || o.archivo}): ${fmt(c.blocks)} bloques · base del ${cuando(o.cargado)}. Se vuelve a leer solo cuando cambia la base (una carga nueva o una versión restaurada).${S.aviso ? " " + S.aviso : ""}`;
    }
    bar.className = "hist-bd " + cls;
    $("datosBdTxt").textContent = txt;
    const b = $("datosBdBtn");
    b.hidden = S.estado === "sin-datos";
    b.textContent = btn;
    b.disabled = S.estado === "cargando";
  }

  function wire() {
    $("datosBdBtn")?.addEventListener("click", async () => {
      if (!confirmDiscardAdjustments()) return;
      await iniciar({ forzar: true });
    });
    // Al entrar a Carga de Datos, la barra se repinta con lo último guardado.
    $("openDataDrawer")?.addEventListener("click", () => {
      const p = loadPersistedBudget();
      if (p?.stats) S.cargado = p.stats;
      render();
    });
  }

  return {
    init: () => {
      wire();
      return iniciar();
    },
    recargar: () => iniciar({ forzar: true }),
    armarPresupuesto, // versionesBD.js arma con él el presupuesto de una versión para compararlo (no toca nada guardado)
    estado: () => ({ ...S }),
  };
})();

DatosBD.init();
