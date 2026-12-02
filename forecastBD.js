// CAPA DE DATOS · FORECAST ARÁNDANO (Fase 1 · MVP)
// Lee desde GET /api/forecast/datos (Parquet -> SQLite propio datos/forecast_arandano.db)
// y mantiene totalmente aislado el presupuesto/escenarios actuales.
const ForecastBD = (() => {
  const COMMERCIAL_CUTOFF = "33/34";
  const KEY_SEP = "\u0000";
  const s = (v) => String(v ?? "");
  const canonFundo = (v) => {
    const t = s(v).trim();
    const low = t.toLowerCase();
    if (low === "acp") return "ACP";
    if (low === "qali") return "Qali";
    if (low === "terceros") return "Terceros";
    return t;
  };
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  let _cache = null;
  let _loading = null;
  let _gen = 0;

  async function cargar(forzar = false, corteId = null) {
    if (!corteId && _cache && !forzar) return _cache;
    if (!corteId && _loading && !forzar) return _loading;
    const myGen = corteId ? -1 : ++_gen;
    const url = corteId
      ? `/api/forecast/datos?corte_id=${encodeURIComponent(corteId)}`
      : "/api/forecast/datos";
    const req = fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.disponible) {
          throw new Error(
            data.error ||
              "No se encontró la base Parquet de Forecast Arándano.",
          );
        }
        if (!corteId && myGen === _gen) {
          _cache = data;
          globalThis.document?.dispatchEvent(new CustomEvent("forecast:activo", { detail: data })); // Escenarios muestra el corte activo como escenario «Forecast» (forecastEscenario.js); sin DOM (pruebas Node) no hay a quién avisar
        }
        return data;
      })
      .finally(() => {
        if (!corteId && myGen === _gen) _loading = null;
      });
    if (!corteId) _loading = req;
    return req;
  }

  function invalidarCache() {
    _gen += 1;
    _cache = null;
    _loading = null;
  }

  async function pedirJson(url, opts = {}) {
    const metodo = (opts.method || "GET").toUpperCase();
    const escribe = metodo !== "GET";
    const res = await fetch(url, {
      cache: "no-store",
      ...opts,
      method: metodo,
      headers: escribe
        ? { "Content-Type": "application/json", ...(opts.headers || {}) }
        : opts.headers,
    });
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("json")) {
      throw Object.assign(
        new Error("El servidor local no respondió JSON (verifica que servidor.py esté ejecutándose)."),
        { sinServidor: true, status: res.status },
      );
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw Object.assign(new Error(data.error || `Error HTTP ${res.status}`), {
        status: res.status,
        data,
      });
    }
    return data;
  }

  const listarCortes = () => pedirJson("/api/forecast/cortes");

  const guardarCorteOficial = (nombre, motivo = "") =>
    pedirJson("/api/forecast/cortes", {
      method: "POST",
      body: JSON.stringify({ nombre, motivo }),
    });

  const diferenciasCorte = (corteId, campania = "") => {
    const q = campania ? `?campania=${encodeURIComponent(campania)}` : "";
    return pedirJson(
      `/api/forecast/cortes/${encodeURIComponent(corteId)}/diferencias${q}`,
    );
  };

  const restaurarCorte = (corteId) =>
    pedirJson(`/api/forecast/cortes/${encodeURIComponent(corteId)}/restaurar`, {
      method: "POST",
      body: "{}",
    });

  const eliminarCorte = (corteId) =>
    pedirJson(`/api/forecast/cortes/${encodeURIComponent(corteId)}`, {
      method: "DELETE",
      body: "{}",
    });

  const previsualizarExcel = (payload) =>
    pedirJson("/api/forecast/cargar/previsualizar", {
      method: "POST",
      body: JSON.stringify(payload),
    });

  const aplicarExcel = (payload) =>
    pedirJson("/api/forecast/cargar/aplicar", {
      method: "POST",
      body: JSON.stringify(payload),
    });

  const previsualizarPuente = (payload) =>
    pedirJson("/api/forecast/puente/previsualizar", {
      method: "POST",
      body: JSON.stringify(payload),
    });

  const aplicarPuente = (payload) =>
    pedirJson("/api/forecast/puente/aplicar", {
      method: "POST",
      body: JSON.stringify(payload),
    });

  const listarEscenarios = () => pedirJson("/api/forecast/escenarios");

  const guardarEscenario = (payload) =>
    pedirJson("/api/forecast/escenarios", {
      method: "POST",
      body: JSON.stringify(payload),
    });

  const eliminarEscenario = (escenarioId) =>
    pedirJson(`/api/forecast/escenarios/${encodeURIComponent(escenarioId)}`, {
      method: "DELETE",
      body: "{}",
    });

  function campOrden(c) {
    const m = /^(\d{2})\/(\d{2})$/.exec(String(c || ""));
    return m ? parseInt(m[1], 10) : 999;
  }

  function campaniasEnHorizonte(data, extendido) {
    const all = Array.from(
      new Set((data?.meta?.campanias || []).map((c) => s(c).trim()).filter(Boolean)),
    ).sort((a, b) => campOrden(a) - campOrden(b));
    if (extendido) return all;
    const maxOrd = campOrden(COMMERCIAL_CUTOFF);
    return all.filter((c) => campOrden(c) <= maxOrd);
  }

  function filtrarOperaciones(data, filtros) {
    const camps = new Set(campaniasEnHorizonte(data, filtros.extendido));
    const fFundo = filtros.fundo ? canonFundo(filtros.fundo).toLowerCase() : "";
    return (data?.filas || []).filter((r) => {
      if (r.version !== "OPERACIONES") return false;
      const camp = s(r.campania).trim();
      if (!camps.has(camp)) return false;
      const fundoC = canonFundo(r.fundo);
      if (!filtros.incluirQali && fundoC.toLowerCase() === "qali") return false;
      if (fFundo && fundoC.toLowerCase() !== fFundo) return false;
      if (filtros.condicion && s(r.condicion).trim() !== filtros.condicion) return false;
      if (filtros.variedad && s(r.variedad).trim() !== filtros.variedad) return false;
      if (filtros.licenciatario && s(r.licenciatario_std).trim() !== filtros.licenciatario) return false;
      if (filtros.modulo && s(r.modulo).trim() !== filtros.modulo) return false;
      if (filtros.enos && s(r.fase_enos).trim() !== filtros.enos) return false;
      return true;
    });
  }

  function filtrarWishList(data, filtros) {
    const camps = new Set(campaniasEnHorizonte(data, filtros.extendido));
    return (data?.filas || []).filter((r) => {
      if (r.version !== "COMERCIAL") return false;
      if (!camps.has(s(r.campania).trim())) return false;
      if (filtros.condicion && s(r.condicion).trim() !== filtros.condicion) return false;
      if (filtros.licenciatario && s(r.licenciatario_std).trim() !== filtros.licenciatario) return false;
      return true;
    });
  }

  function opcionesFiltros(data) {
    const ops = (data?.filas || []).filter((r) => r.version === "OPERACIONES");
    const uniqSort = (fn) =>
      Array.from(new Set(ops.map(fn).map((x) => s(x).trim()).filter(Boolean))).sort((a, b) =>
        String(a).localeCompare(String(b), "es", { numeric: true }),
      );
    return {
      fundos: uniqSort((r) => canonFundo(r.fundo)),
      condiciones: uniqSort((r) => r.condicion),
      variedades: uniqSort((r) => r.variedad),
      licenciatarios: uniqSort((r) => r.licenciatario_std),
      modulos: uniqSort((r) => r.modulo),
      enos: uniqSort((r) => r.fase_enos),
    };
  }

  function resumenPorCampania(data, ops, wls, filtros) {
    const camps = campaniasEnHorizonte(data, filtros.extendido);
    const byCamp = new Map();
    camps.forEach((c) => {
      byCamp.set(c, {
        campania: c,
        acpT: 0,
        qaliT: 0,
        tercerosT: 0,
        ofertaT: 0,
        tonConHa: 0,
        tonConPl: 0,
        wlT: 0,
        ha: 0,
        plantas: 0,
        enos: "",
        varHa: Object.create(null),
      });
    });

    ops.forEach((r) => {
      const b = byCamp.get(s(r.campania).trim());
      if (!b) return;
      const ton = num(r.toneladas);
      const ha = num(r.ha);
      const pl = num(r.plantas);
      const fLow = canonFundo(r.fundo).toLowerCase();
      if (fLow === "qali") b.qaliT += ton;
      else if (fLow === "terceros") b.tercerosT += ton;
      else b.acpT += ton;
      b.ofertaT += ton;
      b.ha += ha;
      b.plantas += pl;
      if (ha > 0) {
        b.tonConHa += ton;
        const vName = s(r.variedad || "Sin variedad").trim() || "Sin variedad";
        b.varHa[vName] = (b.varHa[vName] || 0) + ha;
      }
      if (pl > 0) b.tonConPl += ton;
      if (!b.enos && r.fase_enos) b.enos = r.fase_enos;
    });

    wls.forEach((r) => {
      const b = byCamp.get(s(r.campania).trim());
      if (!b) return;
      b.wlT += num(r.toneladas);
    });

    const serie = camps.map((c) => {
      const b = byCamp.get(c);
      b.tHa = b.ha > 0 ? b.tonConHa / b.ha : 0;
      b.kgPlt = b.plantas > 0 ? (b.tonConPl * 1000) / b.plantas : 0;
      return b;
    });

    const totalT = serie.reduce((acc, x) => acc + x.ofertaT, 0);
    const totalTonConHa = serie.reduce((acc, x) => acc + x.tonConHa, 0);
    const totalTonConPl = serie.reduce((acc, x) => acc + x.tonConPl, 0);
    const totalHaSum = serie.reduce((acc, x) => acc + x.ha, 0);
    const totalPlSum = serie.reduce((acc, x) => acc + x.plantas, 0);
    const peak = serie.reduce(
      (best, x) => (x.ofertaT > best.ofertaT ? x : best),
      { campania: "—", ofertaT: 0, enos: "" },
    );
    const first = serie[0] || { ha: 0, campania: "—" };
    const last = serie[serie.length - 1] || { ha: 0, campania: "—" };

    // Cobertura WL solo en campañas con Wish List (> 0)
    const wlSerie = serie.filter((x) => x.wlT > 0);
    const wlTotalT = wlSerie.reduce((acc, x) => acc + x.wlT, 0);
    const ofertaEnWlT = wlSerie.reduce((acc, x) => acc + x.ofertaT, 0);
    const coberturaPct = wlTotalT > 0 ? (ofertaEnWlT / wlTotalT) * 100 : null;

    return {
      camps,
      serie,
      kpis: {
        totalT,
        promAnualT: serie.length ? totalT / serie.length : 0,
        peakCamp: peak.campania,
        peakT: peak.ofertaT,
        peakEnos: peak.enos,
        haFin: last.ha,
        haDelta: last.ha - first.ha,
        campFin: last.campania,
        campIni: first.campania,
        tHaProm: totalHaSum > 0 ? totalTonConHa / totalHaSum : 0,
        kgPltProm: totalPlSum > 0 ? (totalTonConPl * 1000) / totalPlSum : 0,
        wlTotalT,
        ofertaEnWlT,
        coberturaPct,
        brechaWlT: ofertaEnWlT - wlTotalT,
        tieneSinWl: serie.some((x) => x.wlT === 0 && x.ofertaT > 0),
      },
    };
  }

  function matrizForecast(ops, camps) {
    const groups = new Map();
    ops.forEach((r) => {
      const fundo = s(r.fundo);
      const condicion = s(r.condicion);
      const modulo = s(r.modulo);
      const variedad = s(r.variedad);
      const key = [fundo, condicion, modulo, variedad].join(KEY_SEP);
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          fundo,
          condicion,
          modulo,
          variedad,
          licenciatario: s(r.licenciatario_std),
          byCamp: {},
        };
        groups.set(key, g);
      }
      const c = g.byCamp[r.campania] || { ha: 0, t: 0, plantas: 0, tonConHa: 0, tonConPl: 0 };
      const ha = num(r.ha);
      const ton = num(r.toneladas);
      const pl = num(r.plantas);
      c.ha += ha;
      c.t += ton;
      c.plantas += pl;
      if (ha > 0) c.tonConHa += ton;
      if (pl > 0) c.tonConPl += ton;
      g.byCamp[r.campania] = c;
    });

    const rows = Array.from(groups.values()).sort(
      (a, b) =>
        a.fundo.localeCompare(b.fundo, "es") ||
        a.condicion.localeCompare(b.condicion, "es") ||
        a.modulo.localeCompare(b.modulo, "es", { numeric: true }) ||
        a.variedad.localeCompare(b.variedad, "es"),
    );

    return rows.map((g) => {
      const out = {
        fundo: g.fundo,
        condicion: g.condicion,
        modulo: g.modulo,
        variedad: g.variedad,
        licenciatario: g.licenciatario,
        total_t: 0,
        _raw: g.byCamp,
      };
      camps.forEach((c) => {
        const d = g.byCamp[c];
        if (!d) {
          out[`t_${c}`] = null;
          out[`ha_${c}`] = null;
          out[`tha_${c}`] = null;
          out[`kpl_${c}`] = null;
          return;
        }
        out.total_t += d.t;
        out[`t_${c}`] = d.t;
        out[`ha_${c}`] = d.ha;
        out[`tha_${c}`] = d.ha > 0 ? d.tonConHa / d.ha : null;
        out[`kpl_${c}`] = d.plantas > 0 ? (d.tonConPl * 1000) / d.plantas : null;
      });
      return out;
    });
  }

  function cuadroRendimientos(ops, camps) {
    const groups = new Map();
    ops.forEach((r) => {
      const fundo = s(r.fundo);
      const variedad = s(r.variedad);
      const condicion = s(r.condicion);
      const modulo = s(r.modulo);
      const key = [fundo, variedad, condicion, modulo].join(KEY_SEP);
      let g = groups.get(key);
      if (!g) {
        g = {
          fundo,
          variedad,
          condicion,
          modulo,
          plantas_ha: r.plantas_ha,
          fecha_siembra: r.fecha_siembra,
          byCamp: {},
        };
        groups.set(key, g);
      }
      if (!g.fecha_siembra && r.fecha_siembra) g.fecha_siembra = r.fecha_siembra;
      if (!g.plantas_ha && r.plantas_ha) g.plantas_ha = r.plantas_ha;
      const ton = num(r.toneladas);
      const ha = num(r.ha);
      const pl = num(r.plantas);
      const prev = g.byCamp[r.campania];
      if (!prev) {
        g.byCamp[r.campania] = {
          t: ton,
          ha,
          plantas: pl,
          tonConHa: ha > 0 ? ton : 0,
          tonConPl: pl > 0 ? ton : 0,
          numCamp: r.num_campania,
          impacto: r.impacto,
        };
      } else {
        prev.t += ton;
        prev.ha += ha;
        prev.plantas += pl;
        if (ha > 0) prev.tonConHa += ton;
        if (pl > 0) prev.tonConPl += ton;
        if (r.num_campania != null) prev.numCamp = r.num_campania;
      }
    });

    return Array.from(groups.values())
      .sort(
        (a, b) =>
          a.fundo.localeCompare(b.fundo, "es") ||
          a.variedad.localeCompare(b.variedad, "es") ||
          a.modulo.localeCompare(b.modulo, "es", { numeric: true }),
      )
      .map((g) => {
        const out = {
          fundo: g.fundo,
          variedad: g.variedad,
          condicion: g.condicion,
          modulo: g.modulo,
          plantas_ha: g.plantas_ha != null ? g.plantas_ha : null,
          fecha_siembra: g.fecha_siembra || "—",
        };
        camps.forEach((c) => {
          const d = g.byCamp[c];
          if (!d) {
            out[`tha_${c}`] = null;
            out[`kpl_${c}`] = null;
            out[`edad_${c}`] = null;
            return;
          }
          out[`tha_${c}`] = d.ha > 0 ? d.tonConHa / d.ha : null;
          out[`kpl_${c}`] = d.plantas > 0 ? (d.tonConPl * 1000) / d.plantas : null;
          out[`edad_${c}`] = d.numCamp != null ? d.numCamp : null;
        });
        return out;
      });
  }

  function distribucionSemanal(data, ops, wls, campania) {
    const cat = data?.semanasCatalogo || [];
    const semMap = data?.semanasPorFila || {};
    const campTarget = s(campania).trim();
    const n = cat.length;
    const acp = new Array(n).fill(0);
    const qali = new Array(n).fill(0);
    const terceros = new Array(n).fill(0);
    const wl = new Array(n).fill(0);
    const ordenIdx = new Map(cat.map((it, i) => [it.orden, i]));

    ops
      .filter((r) => s(r.campania).trim() === campTarget)
      .forEach((r) => {
        const arr = semMap[String(r.fila_id)] || [];
        const fLow = canonFundo(r.fundo).toLowerCase();
        arr.forEach(([ord, val]) => {
          const i = ordenIdx.get(ord);
          if (i == null) return;
          const v = num(val);
          if (fLow === "qali") qali[i] += v;
          else if (fLow === "terceros") terceros[i] += v;
          else acp[i] += v;
        });
      });

    wls
      .filter((r) => s(r.campania).trim() === campTarget)
      .forEach((r) => {
        const arr = semMap[String(r.fila_id)] || [];
        arr.forEach(([ord, val]) => {
          const i = ordenIdx.get(ord);
          if (i == null) return;
          wl[i] += num(val);
        });
      });

    const total = acp.map((v, i) => v + qali[i] + terceros[i]);
    return {
      etiquetas: cat.map((s) => (s.etiqueta === "Sem 17 (fin)" ? "S17₂" : `S${s.num}`)),
      acp,
      qali,
      terceros,
      total,
      wl,
      tieneWl: wl.some((v) => v > 0),
    };
  }

  function calcCellStats(acc) {
    if (!acc || (!acc.count && acc.ha === 0 && acc.t === 0)) return null;
    const tonConHa = acc.tonConHa != null ? acc.tonConHa : (acc.ha > 0 ? acc.t : 0);
    const tonConPl = acc.tonConPl != null ? acc.tonConPl : (acc.plantas > 0 ? acc.t : 0);
    return {
      ha: acc.ha,
      t: acc.t,
      tonConHa,
      tonConPl,
      tha: acc.ha > 0 ? tonConHa / acc.ha : null,
      kpl: acc.plantas > 0 ? (tonConPl * 1000) / acc.plantas : null,
      plantas: acc.plantas,
      edad: acc.numCamp ?? null,
    };
  }

  function sumCampBuckets(items, camps) {
    const out = {};
    let totalT = 0;
    camps.forEach((c) => {
      let ha = 0,
        t = 0,
        plantas = 0,
        tonConHa = 0,
        tonConPl = 0,
        hasAny = false;
      items.forEach((it) => {
        const d = it.byCamp[c];
        if (!d) return;
        hasAny = true;
        const dHa = d.ha || 0;
        const dT = d.t || 0;
        const dPl = d.plantas || 0;
        ha += dHa;
        t += dT;
        plantas += dPl;
        tonConHa += d.tonConHa != null ? d.tonConHa : (dHa > 0 ? dT : 0);
        tonConPl += d.tonConPl != null ? d.tonConPl : (dPl > 0 ? dT : 0);
      });
      if (hasAny) {
        totalT += t;
        out[c] = {
          ha,
          t,
          plantas,
          tonConHa,
          tonConPl,
          tha: ha > 0 ? tonConHa / ha : null,
          kpl: plantas > 0 ? (tonConPl * 1000) / plantas : null,
        };
      } else {
        out[c] = null;
      }
    });
    return { byCamp: out, total_t: totalT };
  }

  function matrizExcelJerarquica(ops, wls, camps, searchQuery = "") {
    const q = s(searchQuery).trim().toLowerCase();
    const groups = new Map();
    ops.forEach((r) => {
      const fundo = canonFundo(r.fundo);
      const condicion = s(r.condicion).trim();
      const modulo = s(r.modulo).trim();
      const variedad = s(r.variedad).trim();
      const camp = s(r.campania).trim();
      const key = [fundo.toLowerCase(), condicion.toLowerCase(), modulo.toLowerCase(), variedad.toLowerCase()].join(KEY_SEP);
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          fundo,
          condicion,
          modulo,
          variedad,
          licenciatario: s(r.licenciatario_std).trim(),
          byCampRaw: {},
        };
        groups.set(key, g);
      }
      const c = g.byCampRaw[camp] || { ha: 0, t: 0, plantas: 0, tonConHa: 0, tonConPl: 0, count: 0 };
      const ha = num(r.ha);
      const ton = num(r.toneladas);
      const pl = num(r.plantas);
      c.ha += ha;
      c.t += ton;
      c.plantas += pl;
      if (ha > 0) c.tonConHa += ton;
      if (pl > 0) c.tonConPl += ton;
      c.count += 1;
      g.byCampRaw[camp] = c;
    });

    const fundoOrder = (f) => {
      const low = String(f || "").toLowerCase();
      if (low === "acp") return 0;
      if (low === "qali") return 1;
      return 2;
    };
    const condOrder = (c) => {
      const low = String(c || "").toLowerCase();
      if (low.startsWith("conv")) return 0;
      if (low.startsWith("org")) return 1;
      return 2;
    };

    let detailRows = Array.from(groups.values())
      .map((g) => {
        const byCamp = {};
        let totalT = 0;
        camps.forEach((c) => {
          const st = calcCellStats(g.byCampRaw[c]);
          byCamp[c] = st;
          if (st) totalT += st.t;
        });
        return {
          fundo: g.fundo,
          condicion: g.condicion,
          modulo: g.modulo,
          variedad: g.variedad,
          licenciatario: g.licenciatario,
          byCamp,
          total_t: totalT,
        };
      })
      .sort(
        (a, b) =>
          fundoOrder(a.fundo) - fundoOrder(b.fundo) ||
          a.fundo.localeCompare(b.fundo, "es") ||
          condOrder(a.condicion) - condOrder(b.condicion) ||
          a.condicion.localeCompare(b.condicion, "es") ||
          a.modulo.localeCompare(b.modulo, "es", { numeric: true }) ||
          a.variedad.localeCompare(b.variedad, "es"),
      );

    if (q) {
      detailRows = detailRows.filter((r) =>
        `${r.fundo} ${r.condicion} ${r.modulo} ${r.variedad} ${r.licenciatario}`
          .toLowerCase()
          .includes(q),
      );
    }

    // Agrupar jerárquicamente: Fundo -> Condición -> filas + subtotales
    const fundosMap = new Map();
    detailRows.forEach((r) => {
      if (!fundosMap.has(r.fundo)) fundosMap.set(r.fundo, new Map());
      const cMap = fundosMap.get(r.fundo);
      if (!cMap.has(r.condicion)) cMap.set(r.condicion, []);
      cMap.get(r.condicion).push(r);
    });

    const fundos = [];
    fundosMap.forEach((cMap, fundoName) => {
      const condiciones = [];
      const fundoAllRows = [];
      cMap.forEach((rowsList, condName) => {
        fundoAllRows.push(...rowsList);
        condiciones.push({
          id: `${fundoName}|${condName}`,
          fundo: fundoName,
          condicion: condName,
          rows: rowsList,
          subtotal: sumCampBuckets(rowsList, camps),
        });
      });
      fundos.push({
        id: fundoName,
        fundo: fundoName,
        condiciones,
        subtotal: sumCampBuckets(fundoAllRows, camps),
      });
    });

    const totalOferta = sumCampBuckets(detailRows, camps);

    // Sección separada Wish List (Comercial) - igual que filas 87-97 del Excel, sin sumar a Oferta
    const wlGroups = new Map();
    (wls || []).forEach((r) => {
      const cond = s(r.condicion);
      const variedad = s(r.variedad || r.licenciatario_std);
      const key = [cond, variedad].join(KEY_SEP);
      let g = wlGroups.get(key);
      if (!g) {
        g = {
          fundo: "Wish List",
          condicion: cond,
          modulo: "—",
          variedad,
          licenciatario: s(r.licenciatario_std),
          byCampRaw: {},
        };
        wlGroups.set(key, g);
      }
      const c = g.byCampRaw[r.campania] || { ha: 0, t: 0, plantas: 0, count: 0 };
      c.t += num(r.toneladas);
      c.count += 1;
      g.byCampRaw[r.campania] = c;
    });

    let wlRows = Array.from(wlGroups.values())
      .map((g) => {
        const byCamp = {};
        let totalT = 0;
        camps.forEach((c) => {
          const raw = g.byCampRaw[c];
          if (raw && raw.count) {
            byCamp[c] = { ha: null, t: raw.t, tha: null, kpl: null, plantas: 0 };
            totalT += raw.t;
          } else {
            byCamp[c] = null;
          }
        });
        return {
          fundo: g.fundo,
          condicion: g.condicion,
          modulo: g.modulo,
          variedad: g.variedad,
          licenciatario: g.licenciatario,
          byCamp,
          total_t: totalT,
        };
      })
      .sort(
        (a, b) =>
          condOrder(a.condicion) - condOrder(b.condicion) ||
          a.variedad.localeCompare(b.variedad, "es"),
      );

    if (q) {
      wlRows = wlRows.filter((r) =>
        `${r.fundo} ${r.condicion} ${r.variedad} ${r.licenciatario}`
          .toLowerCase()
          .includes(q),
      );
    }

    const wlCondMap = new Map();
    wlRows.forEach((r) => {
      if (!wlCondMap.has(r.condicion)) wlCondMap.set(r.condicion, []);
      wlCondMap.get(r.condicion).push(r);
    });
    const wlCondiciones = [];
    wlCondMap.forEach((rowsList, condName) => {
      wlCondiciones.push({
        id: `WL|${condName}`,
        fundo: "Wish List",
        condicion: condName,
        rows: rowsList,
        subtotal: sumCampBuckets(rowsList, camps),
      });
    });
    const totalWishList = sumCampBuckets(wlRows, camps);

    // Brecha = Oferta - Wish List por campaña (solo donde haya WL > 0)
    const brechaByCamp = {};
    let brechaTotalT = 0;
    camps.forEach((c) => {
      const ofT = totalOferta.byCamp[c]?.t ?? 0;
      const wlT = totalWishList.byCamp[c]?.t ?? 0;
      if (wlT > 0) {
        const diff = ofT - wlT;
        brechaByCamp[c] = { ha: null, t: diff, tha: null, kpl: null };
        brechaTotalT += diff;
      } else {
        brechaByCamp[c] = null;
      }
    });

    return {
      totalCombinaciones: detailRows.length,
      fundos,
      totalOferta,
      wishList: {
        tieneDatos: wlRows.length > 0 && totalWishList.total_t > 0,
        condiciones: wlCondiciones,
        total: totalWishList,
        brecha: { byCamp: brechaByCamp, total_t: brechaTotalT },
      },
    };
  }

  function cuadroRendimientosExcel(ops, camps) {
    const groups = new Map();
    ops.forEach((r) => {
      const fundo = canonFundo(r.fundo);
      const variedad = s(r.variedad).trim();
      const condicion = s(r.condicion).trim();
      const modulo = s(r.modulo).trim();
      const camp = s(r.campania).trim();
      const key = [fundo.toLowerCase(), variedad.toLowerCase(), condicion.toLowerCase(), modulo.toLowerCase()].join(KEY_SEP);
      let g = groups.get(key);
      if (!g) {
        g = {
          fundo,
          variedad,
          condicion,
          modulo,
          plantas_ha: r.plantas_ha,
          fecha_siembra: r.fecha_siembra,
          byCampRaw: {},
        };
        groups.set(key, g);
      }
      if (!g.fecha_siembra && r.fecha_siembra) g.fecha_siembra = r.fecha_siembra;
      if (!g.plantas_ha && r.plantas_ha) g.plantas_ha = r.plantas_ha;
      const prev = g.byCampRaw[camp] || {
        t: 0,
        ha: 0,
        plantas: 0,
        tonConHa: 0,
        tonConPl: 0,
        numCamp: null,
        count: 0,
      };
      const ton = num(r.toneladas);
      const ha = num(r.ha);
      const pl = num(r.plantas);
      prev.t += ton;
      prev.ha += ha;
      prev.plantas += pl;
      if (ha > 0) prev.tonConHa += ton;
      if (pl > 0) prev.tonConPl += ton;
      prev.count += 1;
      if (r.num_campania != null) prev.numCamp = r.num_campania;
      g.byCampRaw[camp] = prev;
    });

    const fundoOrder = (f) => {
      const low = String(f || "").toLowerCase();
      if (low === "acp") return 0;
      if (low === "qali") return 1;
      return 2;
    };

    const rows = Array.from(groups.values())
      .map((g) => {
        const byCamp = {};
        camps.forEach((c) => {
          byCamp[c] = calcCellStats(g.byCampRaw[c]);
        });
        return {
          fundo: g.fundo,
          variedad: g.variedad,
          condicion: g.condicion,
          modulo: g.modulo,
          plantas_ha: g.plantas_ha != null ? g.plantas_ha : null,
          fecha_siembra: g.fecha_siembra || "—",
          byCamp,
        };
      })
      .sort(
        (a, b) =>
          fundoOrder(a.fundo) - fundoOrder(b.fundo) ||
          a.fundo.localeCompare(b.fundo, "es") ||
          a.variedad.localeCompare(b.variedad, "es") ||
          a.condicion.localeCompare(b.condicion, "es") ||
          a.modulo.localeCompare(b.modulo, "es", { numeric: true }),
      );

    const byFundo = new Map();
    rows.forEach((r) => {
      if (!byFundo.has(r.fundo)) byFundo.set(r.fundo, []);
      byFundo.get(r.fundo).push(r);
    });
    const fundos = [];
    byFundo.forEach((list, fundoName) => {
      fundos.push({
        fundo: fundoName,
        rows: list,
        subtotal: sumCampBuckets(list, camps),
      });
    });

    return {
      totalFilas: rows.length,
      fundos,
      totalGeneral: sumCampBuckets(rows, camps),
    };
  }

  return {
    cargar,
    ultimo: () => _cache,
    invalidarCache,
    listarCortes,
    guardarCorteOficial,
    diferenciasCorte,
    restaurarCorte,
    eliminarCorte,
    previsualizarExcel,
    aplicarExcel,
    previsualizarPuente,
    aplicarPuente,
    listarEscenarios,
    guardarEscenario,
    eliminarEscenario,
    campaniasEnHorizonte,
    filtrarOperaciones,
    filtrarWishList,
    opcionesFiltros,
    resumenPorCampania,
    matrizForecast,
    matrizExcelJerarquica,
    cuadroRendimientos,
    cuadroRendimientosExcel,
    distribucionSemanal,
  };
})();
