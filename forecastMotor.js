// MOTOR PURO DE SIMULACIÓN ESTRATÉGICA · FORECAST ARÁNDANO (Fase 2)
// Recalcula al instante:
//  1) Cambio de Fase ENOS por campaña (6 fases oficiales según Hoja4)
//  2) Edición en línea de parámetros de maduración y multiplicadores ENOS (Hoja4)
//  3) Encendido/apagado de proyectos opcionales (Recambio "Nueva Variedad" y "+ Terceros";
//     "Qali 187 ha" se controla de forma unificada en el filtro principal)
//
// Regla de oro: nunca muta `dataBase`; si no hay cambios activos, devuelve `dataBase` intacto (0 deriva).
const ForecastMotor = (() => {
  const FASES_ENOS = [
    "Neutro",
    "Niño Moderado",
    "Niño Fuerte",
    "Niño Muy Fuerte",
    "Niña Fuerte",
    "Niña Muy Fuerte",
  ];

  const FASE_COL = {
    Neutro: "f_neutro",
    "Niño Moderado": "f_nino_mod",
    "Niño Fuerte": "f_nino_fuerte",
    "Niño Muy Fuerte": "f_nino_muy_fuerte",
    "Niña Fuerte": "f_nina_fuerte",
    "Niña Muy Fuerte": "f_nina_muy_fuerte",
  };

  // Respaldo de Mix de Variedades (100% / 80% / 70% / 60% / 110%) si faltara en Hoja4
  const FALLBACK_ENOS_SIN_HOJA4 = {
    Neutro: 1.0,
    "Niño Moderado": 0.8,
    "Niño Fuerte": 0.7,
    "Niño Muy Fuerte": 0.6,
    "Niña Fuerte": 1.1,
    "Niña Muy Fuerte": 1.1,
  };

  const COMMERCIAL_MAX_ORD = 33;

  function normClave(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function esFaseBloqueada(fase) {
    const e = normClave(fase);
    return (
      e === "fuerte" ||
      e.startsWith("fuerte (") ||
      e.includes("castigada") ||
      e.includes("bloqueada")
    );
  }

  function campaniasBloqueadas(dataBase) {
    const out = new Set();
    (dataBase?.filas || []).forEach((r) => {
      if (r.version !== "OPERACIONES") return;
      if (esFaseBloqueada(r.fase_enos)) out.add(r.campania);
    });
    return out;
  }

  function variedadesMixActualOAnteriores(dataBase) {
    const bloq = campaniasBloqueadas(dataBase);
    let corteOrd = -1;
    if (bloq.size > 0) {
      corteOrd = Math.max(...Array.from(bloq).map(campOrden));
    } else {
      const ords = (dataBase?.filas || [])
        .filter((r) => r.version === "OPERACIONES")
        .map((r) => campOrden(r.campania))
        .filter((n) => n < 999);
      corteOrd = ords.length ? Math.min(...ords) : -1;
    }
    const out = new Set();
    (dataBase?.filas || []).forEach((r) => {
      if (r.version !== "OPERACIONES") return;
      if (campOrden(r.campania) <= corteOrd) {
        const vn = normClave(r.variedad);
        if (vn) out.add(vn);
      }
    });
    return out;
  }

  function toPosNum(v, fallback) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") {
      return fallback;
    }
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  const EDITABLE_PARAM_FIELDS = new Set([
    "kg_plt_conv",
    "kg_plt_org",
    "plantas_ha",
    "f_neutro",
    "f_nino_mod",
    "f_nino_fuerte",
    "f_nino_muy_fuerte",
    "f_nina_fuerte",
    "f_nina_muy_fuerte",
  ]);
  const SAFE_KEY_BLOCK = new Set(["__proto__", "constructor", "prototype"]);

  function campOrden(c) {
    const m = /^(\d{2})\/(\d{2})$/.exec(String(c || ""));
    return m ? parseInt(m[1], 10) : 999;
  }

  function paramKey(variedad, edad) {
    const edNum = Number(edad);
    const ed =
      edad !== "" && edad != null && Number.isFinite(edNum)
        ? Math.max(1, Math.min(3, Math.round(edNum)))
        : 3;
    return `${normClave(variedad)}|${ed}`;
  }

  function resolverParamHoja4(paramMap, ovMap, fundo, variedad, edad, varsMix) {
    const fn = normClave(fundo);
    const vn = normClave(variedad);
    const candidatos = [];
    if (vn && fn) candidatos.push(paramKey(`${vn} / ${fn}`, edad));
    if (vn) candidatos.push(paramKey(vn, edad));
    if (varsMix && vn && varsMix.has(vn)) {
      candidatos.push(paramKey("mix de variedades", edad));
    }
    candidatos.push(paramKey("nueva variedad", edad));

    for (const k of candidatos) {
      const pRow = paramMap.get(k);
      if (pRow) {
        return { key: k, pRow, pOv: ovMap?.[k] || null };
      }
    }
    const kDir = paramKey(variedad, edad);
    return { key: kDir, pRow: null, pOv: ovMap?.[kDir] || null };
  }

  function normalizarParamKey(rawKey) {
    const str = String(rawKey || "");
    const sep = str.lastIndexOf("|");
    if (sep <= 0) return "";
    const variedad = str.slice(0, sep).trim();
    const edad = str.slice(sep + 1).trim();
    if (!variedad) return "";
    const k = paramKey(variedad, edad);
    return SAFE_KEY_BLOCK.has(k) ? "" : k;
  }

  function crearConfigVacia() {
    return {
      enosPorCampania: {},
      paramOverrides: {},
      proyectos: {
        incluirNuevaVariedad: true,
        tercerosActivo: false,
        tercerosTon: 0,
        tercerosDesde: "27/28",
      },
    };
  }

  function normalizarConfig(cfg) {
    const base = crearConfigVacia();
    if (!cfg || typeof cfg !== "object") return base;
    if (cfg.enosPorCampania && typeof cfg.enosPorCampania === "object") {
      Object.entries(cfg.enosPorCampania).forEach(([c, fase]) => {
        if (
          /^\d{2}\/\d{2}$/.test(c) &&
          !SAFE_KEY_BLOCK.has(c) &&
          FASES_ENOS.includes(fase)
        ) {
          base.enosPorCampania[c] = fase;
        }
      });
    }
    if (cfg.paramOverrides && typeof cfg.paramOverrides === "object") {
      Object.entries(cfg.paramOverrides).forEach(([k, vals]) => {
        if (!vals || typeof vals !== "object" || SAFE_KEY_BLOCK.has(k)) return;
        const normKey = normalizarParamKey(k);
        if (!normKey) return;
        const clean = base.paramOverrides[normKey] || {};
        let any = Object.keys(clean).length > 0;
        Object.entries(vals).forEach(([fld, v]) => {
          if (!EDITABLE_PARAM_FIELDS.has(fld)) return;
          if (v === null || v === "" || typeof v === "boolean") return;
          const num = Number(v);
          if (Number.isFinite(num) && num >= 0) {
            clean[fld] = num;
            any = true;
          }
        });
        if (any) base.paramOverrides[normKey] = clean;
      });
    }
    if (cfg.proyectos && typeof cfg.proyectos === "object") {
      if (cfg.proyectos.incluirNuevaVariedad === false) {
        base.proyectos.incluirNuevaVariedad = false;
      }
      // Terceros deshabilitado por decisión de negocio (se mantiene inactivo por compatibilidad)
      base.proyectos.tercerosActivo = false;
      base.proyectos.tercerosTon = 0;
    }
    return base;
  }

  function tieneCambios(config) {
    if (!config) return false;
    const enosN = Object.keys(config.enosPorCampania || {}).length;
    const paramN = Object.keys(config.paramOverrides || {}).length;
    const p = config.proyectos || {};
    return (
      enosN > 0 ||
      paramN > 0 ||
      p.incluirNuevaVariedad === false ||
      (Boolean(p.tercerosActivo) && Number(p.tercerosTon) > 0)
    );
  }

  function enosBasePorCampania(dataBase) {
    const out = {};
    (dataBase?.filas || []).forEach((r) => {
      if (r.version !== "OPERACIONES") return;
      if (!out[r.campania] && r.fase_enos) out[r.campania] = r.fase_enos;
    });
    return out;
  }

  function fusionarParamEnos(baseParams, paramOverrides) {
    const normOv = {};
    Object.entries(paramOverrides || {}).forEach(([rawK, vals]) => {
      if (!vals || typeof vals !== "object") return;
      const nk = normalizarParamKey(rawK);
      if (!nk) return;
      const clean = normOv[nk] || {};
      Object.entries(vals).forEach(([fld, v]) => {
        if (!EDITABLE_PARAM_FIELDS.has(fld)) return;
        if (v === null || v === "" || typeof v === "boolean") return;
        const num = Number(v);
        if (Number.isFinite(num) && num >= 0) clean[fld] = num;
      });
      if (Object.keys(clean).length) normOv[nk] = clean;
    });

    return (baseParams || []).map((p) => {
      const k = paramKey(p.variedad, p.edad_campania);
      const ov = normOv[k];
      if (!ov || !Object.keys(ov).length) return p;
      const merged = { ...p, ...ov, _editedFields: Object.keys(ov) };
      const plHa = toPosNum(merged.plantas_ha, 0);
      if (ov.kg_plt_conv != null || ov.plantas_ha != null) {
        if (merged.kg_plt_conv != null && Number.isFinite(Number(merged.kg_plt_conv))) {
          merged.t_ha_conv = plHa > 0 ? (Number(merged.kg_plt_conv) * plHa) / 1000 : 0;
        }
      }
      if (ov.kg_plt_org != null || ov.plantas_ha != null) {
        if (merged.kg_plt_org != null && Number.isFinite(Number(merged.kg_plt_org))) {
          merged.t_ha_org = plHa > 0 ? (Number(merged.kg_plt_org) * plHa) / 1000 : 0;
        }
      }
      return merged;
    });
  }

  function calcularCurvaMediaSemanal(dataBase) {
    const acumular = (idSet) => {
      const sums = new Map();
      let total = 0;
      Object.entries(dataBase?.semanasPorFila || {}).forEach(([fid, arr]) => {
        if (!idSet.has(fid)) return;
        (arr || []).forEach(([ord, t]) => {
          const v = Number(t) || 0;
          if (v > 0) {
            sums.set(ord, (sums.get(ord) || 0) + v);
            total += v;
          }
        });
      });
      if (total <= 0) return null;
      return Array.from(sums.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([ord, v]) => [ord, v / total]);
    };

    const filas = dataBase?.filas || [];
    const acpIds = new Set(
      filas
        .filter((r) => {
          const fLow = String(r.fundo || "").toLowerCase();
          return r.version === "OPERACIONES" && fLow !== "qali" && fLow !== "terceros";
        })
        .map((r) => String(r.fila_id)),
    );
    const curvaAcp = acumular(acpIds);
    if (curvaAcp) return curvaAcp;

    // Fallback a todas las filas OPERACIONES (p. ej. solo Qali)
    const allOpIds = new Set(
      filas
        .filter((r) => r.version === "OPERACIONES")
        .map((r) => String(r.fila_id)),
    );
    const curvaAll = acumular(allOpIds);
    if (curvaAll) return curvaAll;

    const firstOrd = dataBase?.semanasCatalogo?.[0]?.orden;
    return [[firstOrd != null ? firstOrd : 24, 1.0]];
  }

  function simularDataset(dataBase, rawConfig) {
    const config = normalizarConfig(rawConfig);
    const baseEnos = enosBasePorCampania(dataBase);
    const bloqueadas = campaniasBloqueadas(dataBase);
    const varsMix = variedadesMixActualOAnteriores(dataBase);

    // Limpiar overrides redundantes o que apunten a una campaña bloqueada ('Fuerte' ya castigada)
    Object.keys(config.enosPorCampania).forEach((c) => {
      if (bloqueadas.has(c) || config.enosPorCampania[c] === baseEnos[c]) {
        delete config.enosPorCampania[c];
      }
    });

    if (!dataBase || !tieneCambios(config)) {
      return {
        data: dataBase,
        configLimpia: config,
        resumen: {
          activo: false,
          deltaComercialT: 0,
          deltaComercialPct: 0,
          deltaHorizonteT: 0,
          porCampania: {},
          bloquesModificados: 0,
          bloquesExcluidos: 0,
          tercerosAgregadoT: 0,
        },
      };
    }

    const effParams = fusionarParamEnos(dataBase.paramEnos, config.paramOverrides);
    const paramMap = new Map();
    effParams.forEach((p) => {
      paramMap.set(paramKey(p.variedad, p.edad_campania), p);
    });

    const porCamp = {};
    const ensureCamp = (c) => {
      if (!porCamp[c]) {
        porCamp[c] = {
          campania: c,
          baseT: 0,
          simT: 0,
          deltaT: 0,
          baseHa: 0,
          simHa: 0,
          baseEnos: baseEnos[c] || "Neutro",
          simEnos: config.enosPorCampania[c] || baseEnos[c] || "Neutro",
        };
      }
      return porCamp[c];
    };

    const newFilas = [];
    const newSems = {};
    const origSems = dataBase.semanasPorFila || {};
    let bloquesModificados = 0;
    let bloquesExcluidos = 0;
    let maxFilaId = 0;
    let curvaMediaCache = null;
    const getCurvaMedia = () => {
      if (!curvaMediaCache) curvaMediaCache = calcularCurvaMediaSemanal(dataBase);
      return curvaMediaCache;
    };

    (dataBase.filas || []).forEach((r) => {
      const fidNum = Number(r.fila_id);
      if (Number.isFinite(fidNum) && fidNum > maxFilaId) maxFilaId = fidNum;
      const fidKey = String(r.fila_id);

      if (r.version !== "OPERACIONES") {
        newFilas.push(r);
        if (origSems[fidKey]) newSems[fidKey] = origSems[fidKey];
        return;
      }

      const cb = ensureCamp(r.campania);
      cb.baseT += Number(r.toneladas) || 0;
      cb.baseHa += Number(r.ha) || 0;

      // Proyecto opcional: Recambio "Nueva Variedad"
      if (
        config.proyectos.incluirNuevaVariedad === false &&
        normClave(r.variedad) === "nueva variedad"
      ) {
        bloquesExcluidos += 1;
        return;
      }

      // Campaña bloqueada ('Fuerte' / base ya castigada): nunca aplicar castigo ni override de rendimiento
      if (bloqueadas.has(r.campania) || esFaseBloqueada(r.fase_enos)) {
        newFilas.push(r);
        if (origSems[fidKey]) newSems[fidKey] = origSems[fidKey];
        cb.simT += toPosNum(r.toneladas, 0);
        cb.simHa += toPosNum(r.ha, 0);
        return;
      }

      const enosOv = config.enosPorCampania[r.campania] || null;
      const edRow =
        r.num_campania != null && r.num_campania !== "" ? r.num_campania : 3;
      const resolved = resolverParamHoja4(
        paramMap,
        config.paramOverrides,
        r.fundo,
        r.variedad,
        edRow,
        varsMix,
      );
      const pOv = resolved.pOv;
      const pRow = resolved.pRow;

      const nuevaFase = enosOv || r.fase_enos;
      const colEnos = Object.prototype.hasOwnProperty.call(FASE_COL, nuevaFase)
        ? FASE_COL[nuevaFase]
        : null;
      const esOrg = String(r.condicion || "").trim().toLowerCase().startsWith("org");
      const editoKgPlt = Boolean(
        pOv &&
          ((esOrg && pOv.kg_plt_org != null) ||
            (!esOrg && pOv.kg_plt_conv != null)),
      );
      const editoPlantasHa = Boolean(pOv && pOv.plantas_ha != null);
      const editoFactorActual = Boolean(pOv && colEnos && pOv[colEnos] != null);

      if (!enosOv && !editoKgPlt && !editoPlantasHa && !editoFactorActual) {
        newFilas.push(r);
        if (origSems[fidKey]) newSems[fidKey] = origSems[fidKey];
        cb.simT += toPosNum(r.toneladas, 0);
        cb.simHa += toPosNum(r.ha, 0);
        return;
      }

      // 1) Rendimiento base kg/planta: solo cambia si el usuario editó kg_plt_conv / kg_plt_org en Hoja4
      let nuevoKgPlt = r.kg_planta;
      if (editoKgPlt) {
        nuevoKgPlt = esOrg ? pOv.kg_plt_org : pOv.kg_plt_conv;
      }

      // 2) Factor de impacto ENOS (estrictamente finito y >= 0, nunca NaN ni 0 por cadena vacía)
      const impOrig = toPosNum(r.impacto, 1.0) || 1.0;
      let nuevoImp = toPosNum(r.impacto, 1.0);
      if (enosOv || editoFactorActual) {
        const candHoja4 =
          pRow && colEnos ? toPosNum(pRow[colEnos], NaN) : NaN;
        if (Number.isFinite(candHoja4)) {
          nuevoImp = candHoja4;
        } else if (Object.prototype.hasOwnProperty.call(FALLBACK_ENOS_SIN_HOJA4, nuevaFase)) {
          nuevoImp = FALLBACK_ENOS_SIN_HOJA4[nuevaFase];
        }
      }

      // 3) Toneladas y t/ha exactos (misma fórmula de BD_ARA, protegiendo filas con kg_planta=0 y plantas_ha)
      const ha = toPosNum(r.ha, 0);
      let plantas = toPosNum(r.plantas, 0);
      let nuevoPlHa = r.plantas_ha;
      if (editoPlantasHa && ha > 0) {
        nuevoPlHa = pOv.plantas_ha;
        plantas = ha * pOv.plantas_ha;
      }
      const origTon = toPosNum(r.toneladas, 0);
      let nuevoKgPltAj = r.kg_planta_ajustado;
      let nuevoTon = origTon;

      const kgNum = toPosNum(nuevoKgPlt, NaN);
      const usarFormulaPlantas =
        Number.isFinite(kgNum) &&
        plantas > 0 &&
        (editoKgPlt || editoPlantasHa || kgNum > 0 || origTon <= 1e-9);

      if (usarFormulaPlantas) {
        nuevoKgPltAj = kgNum * nuevoImp;
        nuevoTon = (nuevoKgPltAj * plantas) / 1000;
      } else if (editoPlantasHa && ha > 0 && plantas === 0) {
        nuevoTon = 0;
        nuevoKgPltAj = Number.isFinite(kgNum) ? kgNum * nuevoImp : 0;
      } else if (editoKgPlt && origTon > 0 && toPosNum(r.kg_planta, 0) > 0 && Number.isFinite(kgNum)) {
        const ratioKg = kgNum / toPosNum(r.kg_planta, 1);
        nuevoTon = origTon * ratioKg * (nuevoImp / impOrig);
        nuevoKgPltAj = kgNum * nuevoImp;
      } else if (origTon > 0) {
        nuevoTon = origTon * (nuevoImp / impOrig);
        if (nuevoKgPltAj != null && Number.isFinite(Number(nuevoKgPltAj))) {
          nuevoKgPltAj = Number(nuevoKgPltAj) * (nuevoImp / impOrig);
        }
      }

      if (!Number.isFinite(nuevoTon) || nuevoTon < 0) nuevoTon = origTon;
      const nuevoTha = ha > 0 ? nuevoTon / ha : r.t_ha;

      const filaSim = {
        ...r,
        fase_enos: nuevaFase,
        kg_planta: nuevoKgPlt,
        impacto: nuevoImp,
        kg_planta_ajustado: nuevoKgPltAj,
        plantas,
        plantas_ha: nuevoPlHa,
        toneladas: nuevoTon,
        t_ha: nuevoTha,
        acumulado: nuevoTon,
        _simulada: true,
      };
      newFilas.push(filaSim);

      if (Math.abs(nuevoTon - origTon) > 0.005 || nuevaFase !== r.fase_enos) {
        bloquesModificados += 1;
      }

      // Escalar curva semanal proporcionalmente (y conservar suma semanal si pasa de 0t a >0t)
      const sems = origSems[fidKey];
      const sumOrigSem = (sems || []).reduce((acc, pair) => acc + (Number(pair[1]) || 0), 0);
      if (sems && sems.length && origTon > 1e-9 && sumOrigSem > 1e-9) {
        const ratio = nuevoTon / origTon;
        newSems[fidKey] = sems.map(([ord, val]) => [ord, (Number(val) || 0) * ratio]);
      } else if (nuevoTon > 1e-9) {
        newSems[fidKey] = getCurvaMedia().map(([ord, pct]) => [ord, nuevoTon * pct]);
      } else {
        newSems[fidKey] = [];
      }

      cb.simT += nuevoTon;
      cb.simHa += ha;
    });

    // Proyecto opcional: + Terceros
    let tercerosAgregadoT = 0;
    if (config.proyectos.tercerosActivo && config.proyectos.tercerosTon > 0) {
      const desdeOrd = campOrden(config.proyectos.tercerosDesde);
      const tAnual = Number(config.proyectos.tercerosTon);
      const share = getCurvaMedia();
      const campsAll = (dataBase.meta?.campanias || []).slice().sort((a, b) => campOrden(a) - campOrden(b));

      campsAll.forEach((c) => {
        if (campOrden(c) < desdeOrd) return;
        maxFilaId += 1;
        const fid = maxFilaId;
        const cb = ensureCamp(c);
        const faseC = config.enosPorCampania[c] || baseEnos[c] || "Neutro";
        const anio = parseInt(c.slice(0, 2), 10) || 27;
        newFilas.push({
          fila_id: fid,
          excel_row: 0,
          anio,
          campania: c,
          campania_raw: `Camp. ${c}`,
          fundo: "Terceros",
          opcion: "OPC",
          modulo: "TER",
          variedad: "Terceros (Opcional)",
          condicion: "Convencional",
          version: "OPERACIONES",
          licenciatario: "TERCEROS",
          licenciatario_std: "TERCEROS",
          ha: 0,
          kg_planta: null,
          fase_enos: faseC,
          impacto: 1.0,
          kg_planta_ajustado: null,
          plantas: 0,
          toneladas: tAnual,
          t_ha: null,
          poda: null,
          instalacion: null,
          transicion: null,
          inicio_cosecha: null,
          fin_cosecha: null,
          acumulado: tAnual,
          validacion_ok: 1,
          plantas_ha: null,
          num_campania: null,
          fecha_siembra: "",
          _simulada: true,
        });
        newSems[String(fid)] = share.map(([ord, pct]) => [ord, tAnual * pct]);
        cb.simT += tAnual;
        tercerosAgregadoT += tAnual;
      });
    }

    // Totales comparativos
    let baseComT = 0;
    let simComT = 0;
    let baseAllT = 0;
    let simAllT = 0;
    Object.values(porCamp).forEach((cb) => {
      cb.deltaT = cb.simT - cb.baseT;
      baseAllT += cb.baseT;
      simAllT += cb.simT;
      if (campOrden(cb.campania) <= COMMERCIAL_MAX_ORD) {
        baseComT += cb.baseT;
        simComT += cb.simT;
      }
    });

    const deltaComercialT = simComT - baseComT;
    const deltaComercialPct = baseComT > 0 ? (deltaComercialT / baseComT) * 100 : 0;

    return {
      data: {
        ...dataBase,
        filas: newFilas,
        semanasPorFila: newSems,
        paramEnos: effParams,
      },
      configLimpia: config,
      resumen: {
        activo: true,
        baseComT,
        simComT,
        deltaComercialT,
        deltaComercialPct,
        baseAllT,
        simAllT,
        deltaHorizonteT: simAllT - baseAllT,
        porCampania: porCamp,
        bloquesModificados,
        bloquesExcluidos,
        tercerosAgregadoT,
      },
    };
  }

  function resumenUniverso(dataBase, dataSim, incluirQali = true) {
    let baseComT = 0;
    let simComT = 0;
    let baseAllT = 0;
    let simAllT = 0;
    const keepRow = (r) => {
      if (!r || r.version !== "OPERACIONES") return false;
      if (!incluirQali && String(r.fundo || "").trim().toLowerCase() === "qali") {
        return false;
      }
      return true;
    };
    (dataBase?.filas || []).forEach((r) => {
      if (!keepRow(r)) return;
      const t = Number(r.toneladas) || 0;
      baseAllT += t;
      if (campOrden(r.campania) <= COMMERCIAL_MAX_ORD) baseComT += t;
    });
    (dataSim?.filas || []).forEach((r) => {
      if (!keepRow(r)) return;
      const t = Number(r.toneladas) || 0;
      simAllT += t;
      if (campOrden(r.campania) <= COMMERCIAL_MAX_ORD) simComT += t;
    });
    const deltaComercialT = simComT - baseComT;
    const deltaComercialPct = baseComT > 0 ? (deltaComercialT / baseComT) * 100 : 0;
    return {
      incluirQali: Boolean(incluirQali),
      baseComT,
      simComT,
      deltaComercialT,
      deltaComercialPct,
      baseAllT,
      simAllT,
      deltaHorizonteT: simAllT - baseAllT,
    };
  }

  return {
    FASES_ENOS,
    FASE_COL,
    FALLBACK_ENOS_SIN_HOJA4,
    normClave,
    esFaseBloqueada,
    campaniasBloqueadas,
    paramKey,
    resolverParamHoja4,
    crearConfigVacia,
    normalizarConfig,
    tieneCambios,
    enosBasePorCampania,
    fusionarParamEnos,
    simularDataset,
    resumenUniverso,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = ForecastMotor;
}
