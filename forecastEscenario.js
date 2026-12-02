// ESCENARIOS «FORECAST» EN ESCENARIOS Y WISH LIST (solo lectura, sin copiar datos entre bases)
// Un corte del Forecast Arándano entra a la lista de escenarios como uno más: al marcarlo en «Comparar», el gráfico, las tarjetas y el consolidado
// dibujan SUS toneladas semanales tal cual (ya traen su fase ENOS), contra el presupuesto. Hay dos clases:
// - «Forecast (corte activo)»: sigue al corte activo (evento «forecast:activo» de forecastBD.js); aparece solo y no se guarda.
// - «Forecast · <corte>»: se crea desde el Historial de Cortes («Cortes y Puente», forecastPuente.js) para un corte fijo; se guarda SOLO la
//   referencia (corteId) con los demás escenarios y sus datos se leen del Forecast (GET /api/forecast/datos?corte_id=…) al abrir.
// Solo filas OPERACIONES (el Wish List sigue siendo el de Escenarios). Cada bloque se cruza con el de Escenarios por (campaña, fundo, módulo,
// variedad, condición), sin tildes ni mayúsculas; si existe, toma sus campos para que los filtros lo traten igual. Los que solo están en el
// Forecast (p. ej. «Nueva Variedad») también suman (ver filasDe).
const ForecastEscenario = (() => {
  const ID = "__forecast__";
  const COLOR = "#8051b9";
  let activo = null; // payload de /api/forecast/datos del corte activo
  const porCorte = new Map(); // corteId -> payload | { error } | null (leyendo)
  const cache = new WeakMap(); // payload -> { rows, filas } (se rehace si cambia el presupuesto)
  let iniciado = false; // initEscenarioModule ya cargó state.scenarios: desde ahí se puede tocar la lista

  const norm = (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  const clave = (...partes) => partes.map(norm).join("|");
  const claveFila = (r) => clave(r.campaign, r.company, r.module, r.variety, r.condition);
  const es = (s) => !!s && s.system === "forecast";
  const datosDe = (s) => {
    const d = s && s.corteId ? porCorte.get(s.corteId) : activo;
    return d && !d.error ? d : null;
  };

  // Filas de un payload con la forma de las de Escenarios (weekly = kg de las semanas ISO 1..52).
  function filas(datos) {
    if (!datos) return [];
    const c = cache.get(datos);
    if (c && c.rows === rows) return c.filas;
    const numPorOrden = new Map((datos.semanasCatalogo || []).map((s) => [s.orden, s.num]));
    const deEscenarios = new Map();
    const licPorVariedad = new Map(); // el Forecast nombra distinto a algunos breeders (Sekoya Pop: «SEKOYA» vs «NORTH BAY»)
    rows.forEach((r) => {
      const k = claveFila(r);
      if (!deEscenarios.has(k)) deEscenarios.set(k, r);
      const v = norm(r.variety);
      if (!licPorVariedad.has(v)) licPorVariedad.set(v, new Set());
      licPorVariedad.get(v).add(r.licenciatario);
    });
    // Breeder de un bloque que solo está en el Forecast: el que Escenarios usa para su variedad si es uno solo; si no, el del Forecast.
    const licDe = (f) => {
      const s = licPorVariedad.get(norm(f.variedad));
      return s && s.size === 1 ? [...s][0] : f.licenciatario_std || f.licenciatario || "";
    };
    const out = (datos.filas || [])
      .filter((f) => f.version === "OPERACIONES")
      .map((f) => {
        const weekly = Array(52).fill(0);
        (datos.semanasPorFila[String(f.fila_id)] || []).forEach(([orden, t]) => {
          weekly[numPorOrden.get(orden) - 1] += (Number(t) || 0) * 1000; // el catálogo del Forecast solo trae semanas 1..52
        });
        const k = clave(f.campania, f.fundo, f.modulo, f.variedad, f.condicion);
        const e = deEscenarios.get(k);
        return {
          campaign: f.campania,
          company: e ? e.company : f.fundo,
          module: e ? e.module : String(f.modulo ?? ""),
          variety: e ? e.variety : f.variedad,
          condition: e ? e.condition : f.condicion,
          licenciatario: e ? e.licenciatario : licDe(f),
          sector: e ? e.sector : "",
          engineer: e ? e.engineer : "",
          ha_prod: Number(f.ha) || 0,
          plants: Number(f.plantas) || 0,
          weekly,
          _clave: k,
          _cruzada: !!e,
        };
      });
    cache.set(datos, { rows, filas: out });
    return out;
  }

  // Filas del escenario `s` que corresponden al subconjunto `rs` de bloques de Escenarios. Las cruzadas: si su bloque está en rs. Las que solo están
  // en el Forecast: si son de una campaña de rs, pasan los filtros de arriba y el recorte por breeder y/o condición que separa rs de lo filtrado
  // (así el total, el apilado por breeder o condición y el Wish por condición las cuentan una sola vez).
  function filasDe(rs, s) {
    const fc = filas(datosDe(s));
    if (!fc.length || !rs.length) return [];
    const enRs = new Set(rs.map(claveFila));
    const camps = new Set(rs.map((r) => r.campaign));
    const recortes = [["campaign", camps]]; // siempre: solo campañas de rs (34/35+ solo se ven en Forecast)
    let quedan = filteredRows().filter((r) => camps.has(r.campaign));
    const campos = ["licenciatario", "condition"];
    const valsDe = (campo) => new Set(rs.map((r) => r[campo]));
    const corta = (lista, campo, vals) => lista.filter((r) => vals.has(r[campo]));
    // Primero un solo campo que explique rs (un grupo por breeder no se recorta además por su condición por casualidad); si no, los dos.
    const uno = quedan.length > rs.length && campos.find((c) => corta(quedan, c, valsDe(c)).length === rs.length);
    for (const campo of uno ? [uno] : campos) {
      const vals = valsDe(campo);
      const menos = corta(quedan, campo, vals);
      if (menos.length < quedan.length) {
        recortes.push([campo, vals]);
        quedan = menos;
      }
    }
    // Si breeder y condición no explican rs EXACTAMENTE (grupo por variedad o módulo), los bloques solo del Forecast no entran: van al grupo
    // «Solo en el Forecast» del apilado. Con recortes exactos de breeder × condición dos grupos hermanos nunca reclaman el mismo bloque.
    if (quedan.length !== rs.length) return fc.filter((f) => f._cruzada && enRs.has(f._clave));
    const soloForecast = filterRows(
      fc.filter((f) => !f._cruzada),
      ESCENARIO_FILTER_FIELDS,
    ).filter((f) => recortes.every(([campo, vals]) => vals.has(f[campo])));
    return fc.filter((f) => f._cruzada && enRs.has(f._clave)).concat(soloForecast);
  }

  // Lo que aggregate() (escenario.js) devuelve del escenario: curva, ha, y plantas y kg de los bloques con plantas (para el kg/planta).
  function agregado(rs, s) {
    const cur = Array(52).fill(0);
    let ha = 0,
      pl = 0,
      kgPc = 0;
    filasDe(rs, s).forEach((f) => {
      f.weekly.forEach((v, i) => {
        cur[i] += v;
      });
      ha += f.ha_prod;
      if (f.plants > 0) {
        pl += f.plants;
        kgPc += f.weekly.reduce((a, b) => a + b, 0);
      }
    });
    return { cur, ha, pl, kgPc };
  }

  // kg del escenario `s` en el bloque `r` de Escenarios (0 si ese corte no lo tiene).
  const kgDe = (r, s) => {
    const k = claveFila(r);
    return filas(datosDe(s))
      .filter((f) => f._clave === k)
      .reduce((a, f) => a + f.weekly.reduce((x, y) => x + y, 0), 0);
  };

  const campanias = (s) => new Set(filas(datosDe(s)).map((f) => f.campaign));

  // Estado de los datos del escenario: 'listo', 'leyendo' o el texto del error (corte eliminado, servidor caído…).
  function estado(s) {
    if (!s.corteId) return activo ? "listo" : "leyendo";
    const d = porCorte.get(s.corteId);
    return d == null ? "leyendo" : d.error ? d.error : "listo";
  }

  function repintar() {
    renderScenarios();
    renderSim();
  }

  function leerCorte(corteId) {
    porCorte.set(corteId, null);
    ForecastBD.cargar(false, corteId)
      .then((d) => porCorte.set(corteId, d))
      .catch((e) => porCorte.set(corteId, { error: e.message || "No se pudo leer el corte." }))
      .finally(() => iniciado && repintar());
  }

  // Pone (o quita, sin Forecast leído) el escenario del corte activo y manda a leer los cortes fijos guardados. Lo llama initEscenarioModule.
  function sincronizar() {
    iniciado = true;
    state.scenarios
      .filter((s) => es(s) && s.corteId && !porCorte.has(s.corteId))
      .forEach((s) => leerCorte(s.corteId));
    const i = state.scenarios.findIndex((s) => s.id === ID);
    const yaEsBase =
      typeof DatosBD !== "undefined" &&
      typeof DatosBD.fuenteActual === "function" &&
      DatosBD.fuenteActual() === "forecast";
    if (!activo || yaEsBase) {
      if (i >= 0) state.scenarios.splice(i, 1);
      state.compare.delete(ID);
      if (state.highlightScenario === ID) state.highlightScenario = null;
      return;
    }
    const c = activo.corteActivo || {};
    const t = Date.parse(c.creado_en) || Date.now();
    const sc = {
      id: ID,
      name: "Forecast (corte activo)",
      description: `Corte «${c.nombre || "activo"}» del Forecast Arándano: sus toneladas tal cual (solo lectura).`,
      overrides: {},
      color: i >= 0 ? state.scenarios[i].color : COLOR,
      system: "forecast",
      createdAt: t,
      updatedAt: t,
    };
    if (i >= 0) state.scenarios[i] = sc;
    else state.scenarios.push(sc);
  }

  const idDeCorte = (corteId) => `${ID}:${corteId}`;
  const existe = (corteId) => state.scenarios.some((s) => s.id === idDeCorte(corteId));

  // Nombre limpio sugerido al pasar un corte del Forecast a Escenarios (quita prefijos verbosos de Excel/Forecast).
  function nombreSugerido(corte) {
    const raw = String(corte?.nombre || corte?.corte_id || "Corte Forecast")
      .replace(/^Forecast\s*[·\-:]\s*/i, "")
      .trim();
    const mExcel = /^Excel\s*\([^)]*\)\s*[·\-]?\s*(.*)$/i.exec(raw);
    if (mExcel) {
      const suf = (mExcel[1] || "").trim();
      return suf ? `Corte Forecast ${suf}` : "Corte Forecast";
    }
    const mWeb = /^Edici[oó]n\s+Web\s*\([^)]*\)\s*[·\-]?\s*(.*)$/i.exec(raw);
    if (mWeb) {
      const suf = (mWeb[1] || "").trim();
      return suf ? `Edición Forecast ${suf}` : "Edición Forecast";
    }
    return raw.slice(0, 60) || "Corte Forecast";
  }

  // Crea el escenario del corte desde el Historial de Cortes: lo lee, lo agrega a la lista, lo marca en «Comparar» y lo guarda (solo la
  // referencia). Acepta un nombre personalizado opcional; si viene vacío usa nombreSugerido(corte). Devuelve el escenario, o null si ya existía.
  async function crearDesdeCorte(corte, nombrePersonalizado = "") {
    if (existe(corte.corte_id)) return null;
    const d = await ForecastBD.cargar(false, corte.corte_id);
    porCorte.set(corte.corte_id, d);
    const ahora = Date.now();
    const baseName = String(nombrePersonalizado || "").trim().slice(0, 70) || nombreSugerido(corte);
    const sc = {
      id: idDeCorte(corte.corte_id),
      name: scenarioNameFree(baseName),
      description: `Corte ${corte.tipo === "oficial" ? "oficial" : "automático"} del ${String(corte.creado_en || "").slice(0, 10)} del Forecast Arándano: sus toneladas tal cual (solo lectura).`,
      overrides: {},
      color: nextScenarioColor(),
      system: "forecast",
      corteId: corte.corte_id,
      createdAt: ahora,
      updatedAt: ahora,
    };
    state.scenarios.push(sc);
    addToCompareIfRoom(sc.id, true);
    persistScenarios();
    repintar();
    return sc;
  }

  // Al eliminar un corte en el Forecast, su escenario ya no tiene datos: se quita de la lista.
  function quitarCorte(corteId) {
    const id = idDeCorte(corteId);
    if (!state.scenarios.some((s) => s.id === id)) return;
    state.scenarios = state.scenarios.filter((s) => s.id !== id);
    state.compare.delete(id);
    if (state.highlightScenario === id) state.highlightScenario = null;
    porCorte.delete(corteId);
    persistScenarios();
    repintar();
  }

  document.addEventListener("forecast:activo", (e) => {
    activo = e.detail;
    if (!iniciado) return;
    sincronizar();
    repintar();
  });
  document.addEventListener("DOMContentLoaded", () => {
    ForecastBD.cargar().catch(() => {
      // Sin Forecast (sin pyarrow o sin Parquet) no hay escenario del corte activo: Escenarios funciona igual.
    });
  });

  return { ID, es, estado, agregado, kgDe, campanias, sincronizar, existe, nombreSugerido, crearDesdeCorte, quitarCorte };
})();
