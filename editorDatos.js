// PESTAÑA DEDICADA · GESTIÓN DE DATOS (FORECAST -> BD DIRECTA SIN EXCEL)
// Permite editar bloques de campo, clima ENOS por campaña y parámetros Hoja4 Q:AB
// directamente desde el navegador y guardar como un nuevo Corte en forecast_arandano.db
// (con respaldo automático y sincronización inmediata hacia Escenarios, Gantt y Forecast).
const EditorDatos = (() => {
  const FASES_ENOS = [
    "Neutro",
    "Niño Moderado",
    "Niño Fuerte",
    "Niño Muy Fuerte",
    "Niña Fuerte",
  ];

  const S = {
    loaded: false,
    loading: false,
    saving: false,
    data: null, // respuesta /api/forecast/datos
    subtab: "bloques", // 'bloques' | 'enos' | 'hoja4' | 'wishlist'
    filtros: {
      campania: "27/28",
      fundo: "",
      variedad: "",
      condicion: "",
      q: "",
    },
    wlCampania: "28/29",
    // Cambios pendientes en memoria (no tocan BD hasta pulsar Guardar)
    cambiosFilas: new Map(), // fila_id -> { ha, plantas_ha, kg_planta, poda, condicion, ... }
    nuevasFilas: [], // [{ _tmpId, campania, fundo, modulo, variedad, condicion, licenciatario_std, ha, plantas_ha, kg_planta, poda, num_campania }]
    eliminarIds: new Set(), // Set(fila_id)
    enosPorCamp: new Map(), // campania -> fase_enos
    paramCambios: new Map(), // "variedad_norm|edad" -> { variedad, edad_campania, ... }
    cambiosWishList: new Map(), // fila_id (COMERCIAL) -> toneladas
    aplicarHoja4ABloques: false,
    mostrarFormNuevo: false,
    mostrarFormMasivo: false,
    masivo: {
      camps: new Set(["28/29"]),
      fundo: "",
      variedad: "",
      condicion: "",
      campo: "kg_planta",
      valor: "",
    },
    modalGuardar: false,
    errorMsg: "",
  };

  let _wiredEsc = false;

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const normK = (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const fmtDec = (n, d = 1) =>
    n == null || !Number.isFinite(Number(n))
      ? "—"
      : Number(n).toLocaleString("en-US", {
          minimumFractionDigits: d,
          maximumFractionDigits: d,
        });

  const esProtegida = (camp, fase) => {
    const c = String(camp || "").trim();
    if (c === "26/27" || c === "25/26") return true;
    const fl = String(fase || "").toLowerCase();
    return fl.includes("castigada") || fl.includes("bloqueada");
  };

  function contarCambios() {
    return (
      S.cambiosFilas.size +
      S.nuevasFilas.length +
      S.eliminarIds.size +
      S.enosPorCamp.size +
      S.paramCambios.size +
      S.cambiosWishList.size
    );
  }

  function limpiarPendientes() {
    S.cambiosFilas.clear();
    S.nuevasFilas = [];
    S.eliminarIds.clear();
    S.enosPorCamp.clear();
    S.paramCambios.clear();
    S.cambiosWishList.clear();
    S.aplicarHoja4ABloques = false;
    S.errorMsg = "";
  }

  function toast(msg, tipo = "ok") {
    if (typeof showToast === "function") showToast(msg, tipo);
  }

  // Factor ENOS vigente para una fila considerando ediciones pendientes en Hoja4 / Clima ENOS
  function resolverFactorEnos(fila, faseEfectiva) {
    if (esProtegida(fila.campania, fila.fase_enos)) {
      return fila.impacto != null ? Number(fila.impacto) : 1.0;
    }
    const params = S.data?.paramEnos || [];
    const edad = Math.min(Math.max(Number(fila.num_campania) || 3, 1), 3);
    const vn = normK(fila.variedad);
    const fn = normK(fila.fundo);
    const getParam = (vKey) => {
      const base = params.find(
        (p) => normK(p.variedad) === vKey && Number(p.edad_campania) === edad,
      );
      if (!base) return null;
      const ov = S.paramCambios.get(`${vKey}|${edad}`);
      return ov ? { ...base, ...ov } : base;
    };
    const pRow =
      getParam(`${vn} / ${fn}`) ||
      getParam(vn) ||
      getParam("mix de variedades") ||
      getParam("nueva variedad");
    if (!pRow) return fila.impacto != null ? Number(fila.impacto) : 1.0;
    const mapCol = {
      Neutro: "f_neutro",
      "Niño Moderado": "f_nino_mod",
      "Niño Fuerte": "f_nino_fuerte",
      "Niño Muy Fuerte": "f_nino_muy_fuerte",
      "Niña Fuerte": "f_nina_fuerte",
      "Niña Muy Fuerte": "f_nina_fuerte",
    };
    const col = mapCol[faseEfectiva] || "f_neutro";
    return pRow[col] != null ? Number(pRow[col]) : 1.0;
  }

  function calcularFilaEfectiva(f) {
    const fid = Number(f.fila_id);
    const ov = S.cambiosFilas.get(fid) || {};
    const fase = S.enosPorCamp.has(f.campania) && !esProtegida(f.campania, f.fase_enos)
      ? S.enosPorCamp.get(f.campania)
      : f.fase_enos || "Neutro";
    const ha = ov.ha !== undefined ? Number(ov.ha) : Number(f.ha) || 0;
    const plantas_ha =
      ov.plantas_ha !== undefined ? Number(ov.plantas_ha) : Number(f.plantas_ha) || 0;
    const kg_planta =
      ov.kg_planta !== undefined ? Number(ov.kg_planta) : Number(f.kg_planta) || 0;
    const poda = ov.poda !== undefined ? ov.poda : f.poda;
    const condicion = ov.condicion !== undefined ? ov.condicion : f.condicion;
    const editada = S.cambiosFilas.has(fid);
    const cambioEnos = S.enosPorCamp.has(f.campania) || S.paramCambios.size > 0;
    const impacto =
      editada || cambioEnos
        ? resolverFactorEnos({ ...f, condicion }, fase)
        : f.impacto != null
          ? Number(f.impacto)
          : 1.0;
    const plantas = ha * plantas_ha;
    const ton =
      editada || cambioEnos
        ? (kg_planta * impacto * plantas) / 1000
        : Number(f.toneladas) || 0;
    const t_ha = ha > 0 ? ton / ha : 0;
    return {
      ...f,
      ha,
      plantas_ha,
      kg_planta,
      poda,
      condicion,
      fase_enos: fase,
      impacto,
      toneladas: ton,
      t_ha,
      _editada: editada,
    };
  }

  async function cargar(forzar = false) {
    if (S.loading) return;
    S.loading = true;
    S.errorMsg = "";
    render();
    try {
      S.data = await ForecastBD.cargar(forzar);
      S.loaded = true;
      const camps = (S.data?.meta?.campanias || []).slice();
      if (!camps.includes(S.filtros.campania)) {
        S.filtros.campania = camps.includes("27/28")
          ? "27/28"
          : camps[camps.length - 1] || "";
      }
    } catch (e) {
      S.errorMsg = e.message || "No se pudo leer forecast_arandano.db.";
    } finally {
      S.loading = false;
      render();
    }
  }

  async function guardarEnBD() {
    if (S.saving || contarCambios() === 0) return;
    const nom = ($("edPubNombre")?.value || "").trim();
    const mot = ($("edPubMotivo")?.value || "").trim();
    S.saving = true;
    S.errorMsg = "";
    render();
    try {
      const payload = {
        cambiosFilas: [...S.cambiosFilas.entries()].map(([fila_id, ov]) => ({
          fila_id,
          ...ov,
        })),
        nuevasFilas: S.nuevasFilas.map(({ _tmpId, ...rest }) => rest),
        eliminarFilaIds: [...S.eliminarIds],
        enosPorCampania: Object.fromEntries(S.enosPorCamp.entries()),
        paramEnosCambios: [...S.paramCambios.values()],
        cambiosWishList: [...S.cambiosWishList.entries()].map(([fila_id, toneladas]) => ({
          fila_id,
          toneladas,
        })),
        aplicarHoja4ABloques: !!S.aplicarHoja4ABloques,
        nombre_corte: nom,
        motivo: mot,
      };
      const res = await fetch("/api/forecast/editor/guardar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Error HTTP ${res.status}`);

      limpiarPendientes();
      S.modalGuardar = false;
      toast(
        `Guardado en BD (${json.corte?.nombre || "Nuevo corte"}): ${json.detalle}. Respaldo automático creado.`,
        "ok",
      );
      // Recargar ForecastBD -> dispara evento 'forecast:activo' -> actualiza Escenarios, Gantt y Forecast automáticamente
      S.data = await ForecastBD.cargar(true);
      if (typeof ForecastView !== "undefined" && typeof ForecastView.recargar === "function") {
        ForecastView.recargar();
      }
    } catch (e) {
      S.modalGuardar = false;
      S.errorMsg = e.message || "No se pudieron guardar los cambios.";
      toast(S.errorMsg, "err");
    } finally {
      S.saving = false;
      render();
    }
  }

  function renderSubBloques(ops) {
    const camp = S.filtros.campania;
    const camps = S.data?.meta?.campanias || [];
    const fundos = [...new Set(ops.map((x) => x.fundo).filter(Boolean))].sort();
    const variedades = [...new Set(ops.map((x) => x.variedad).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "es"),
    );
    const q = S.filtros.q.trim().toLowerCase();

    const filtradas = ops
      .filter((f) => {
        if (S.eliminarIds.has(Number(f.fila_id))) return false;
        if (camp && f.campania !== camp) return false;
        if (S.filtros.fundo && f.fundo !== S.filtros.fundo) return false;
        if (S.filtros.variedad && f.variedad !== S.filtros.variedad) return false;
        if (S.filtros.condicion && f.condicion !== S.filtros.condicion) return false;
        if (q) {
          const txt = `${f.fundo} ${f.modulo} ${f.variedad} ${f.condicion} ${f.licenciatario_std || ""}`.toLowerCase();
          if (!txt.includes(q)) return false;
        }
        return true;
      })
      .map(calcularFilaEfectiva);

    const nuevasEnCamp = S.nuevasFilas.filter((n) => !camp || n.campania === camp);
    const protegidaCamp = esProtegida(camp, filtradas[0]?.fase_enos);

    const formNuevoHtml = S.mostrarFormNuevo
      ? `
      <form id="edNewBlockForm" class="ed-new-form">
        <div class="ed-new-head">
          <strong>Agregar nuevo bloque a campaña ${esc(camp || "28/29")}</strong>
          <button type="button" class="btn ghost ed-btn-xs" data-ed-act="closeNew">Cancelar</button>
        </div>
        <div class="ed-new-grid">
          <label>Campaña
            <select name="campania">
              ${camps
                .filter((c) => !esProtegida(c, ""))
                .map((c) => `<option value="${esc(c)}" ${c === (protegidaCamp ? "28/29" : camp) ? "selected" : ""}>${esc(c)}</option>`)
                .join("")}
            </select>
          </label>
          <label>Fundo
            <select name="fundo"><option value="ACP">ACP</option><option value="Qali">Qali</option></select>
          </label>
          <label>Módulo
            <input type="text" name="modulo" placeholder="Ej. 19" required />
          </label>
          <label>Variedad
            <input type="text" name="variedad" list="edVarList" placeholder="Ej. Nueva Variedad" required />
            <datalist id="edVarList">${variedades.map((v) => `<option value="${esc(v)}">`).join("")}</datalist>
          </label>
          <label>Condición
            <select name="condicion"><option value="Convencional">Convencional</option><option value="Orgánico">Orgánico</option></select>
          </label>
          <label>Hectáreas (ha)
            <input type="number" name="ha" step="0.1" min="0.1" placeholder="25.0" required />
          </label>
          <label>Plantas / ha
            <input type="number" name="plantas_ha" step="10" min="100" value="6100" required />
          </label>
          <label>kg / plt (neutro)
            <input type="number" name="kg_planta" step="0.05" min="0" value="2.5" required />
          </label>
          <label>Poda (sem.)
            <input type="number" name="poda" min="1" max="52" value="10" />
          </label>
        </div>
        <div class="ed-new-foot">
          <button type="submit" class="btn primary ed-btn-sm">Agregar a lista pendiente</button>
        </div>
      </form>`
      : "";

    const formMasivoHtml = S.mostrarFormMasivo
      ? (() => {
          const campsEd = camps.filter((c) => !esProtegida(c, ""));
          const matched = ops.filter((f) => {
            if (S.eliminarIds.has(Number(f.fila_id))) return false;
            if (esProtegida(f.campania, f.fase_enos)) return false;
            if (!S.masivo.camps.has(f.campania)) return false;
            if (S.masivo.fundo && f.fundo !== S.masivo.fundo) return false;
            if (S.masivo.variedad && f.variedad !== S.masivo.variedad) return false;
            if (S.masivo.condicion && f.condicion !== S.masivo.condicion) return false;
            return true;
          });
          const stepMap = { kg_planta: "0.05", plantas_ha: "10", poda: "1" };
          const phMap = { kg_planta: "Ej. 3.20", plantas_ha: "Ej. 6100", poda: "1–52" };
          return `
      <form id="edBulkForm" class="ed-bulk-form">
        <div class="ed-new-head">
          <strong>Edición masiva en múltiples campañas (≥ 27/28)</strong>
          <button type="button" class="btn ghost ed-btn-xs" data-ed-act="closeBulk">Cerrar</button>
        </div>
        <div class="ed-bulk-camps" role="group" aria-label="Campañas destino">
          ${campsEd
            .map(
              (c) => `
            <label class="ed-bulk-chip">
              <input type="checkbox" data-ed-bulk-camp="${esc(c)}" ${S.masivo.camps.has(c) ? "checked" : ""} />
              <span>${esc(c)}</span>
            </label>`,
            )
            .join("")}
        </div>
        <div class="ed-new-grid">
          <label>Fundo
            <select id="edBulkFundo">
              <option value="">Todos</option>
              ${fundos.map((x) => `<option value="${esc(x)}" ${x === S.masivo.fundo ? "selected" : ""}>${esc(x)}</option>`).join("")}
            </select>
          </label>
          <label>Variedad
            <select id="edBulkVar">
              <option value="">Todas</option>
              ${variedades.map((x) => `<option value="${esc(x)}" ${x === S.masivo.variedad ? "selected" : ""}>${esc(x)}</option>`).join("")}
            </select>
          </label>
          <label>Condición
            <select id="edBulkCond">
              <option value="">Todas</option>
              <option value="Convencional" ${S.masivo.condicion === "Convencional" ? "selected" : ""}>Convencional</option>
              <option value="Orgánico" ${S.masivo.condicion === "Orgánico" ? "selected" : ""}>Orgánico</option>
            </select>
          </label>
          <label>Campo a modificar
            <select id="edBulkCampo">
              <option value="kg_planta" ${S.masivo.campo === "kg_planta" ? "selected" : ""}>kg/plt Neutro</option>
              <option value="plantas_ha" ${S.masivo.campo === "plantas_ha" ? "selected" : ""}>Plt/ha</option>
              <option value="poda" ${S.masivo.campo === "poda" ? "selected" : ""}>Semana de poda</option>
            </select>
          </label>
          <label>Nuevo valor
            <input id="edBulkVal" type="number" step="${stepMap[S.masivo.campo] || "0.05"}" min="${S.masivo.campo === "poda" ? "1" : "0"}" ${S.masivo.campo === "poda" ? 'max="52"' : ""} value="${esc(S.masivo.valor)}" placeholder="${phMap[S.masivo.campo] || ""}" required />
          </label>
        </div>
        <div class="ed-bulk-foot">
          <span>Coinciden <strong>${matched.length}</strong> bloque(s) en <strong>${S.masivo.camps.size}</strong> campaña(s) seleccionada(s).</span>
          <button type="submit" class="btn primary ed-btn-sm" ${matched.length === 0 ? "disabled" : ""}>Aplicar a pendientes</button>
        </div>
      </form>`;
        })()
      : "";

    return `
      <div class="card panel ed-panel">
        <div class="ed-tools">
          <label class="ed-fctl"><span>Campaña</span>
            <select id="edCampSel">
              ${camps.map((c) => `<option value="${esc(c)}" ${c === camp ? "selected" : ""}>${esc(c)}${esProtegida(c, "") ? " (Protegida)" : ""}</option>`).join("")}
            </select>
          </label>
          <label class="ed-fctl"><span>Fundo</span>
            <select id="edFundoSel">
              <option value="">Todos</option>
              ${fundos.map((x) => `<option value="${esc(x)}" ${x === S.filtros.fundo ? "selected" : ""}>${esc(x)}</option>`).join("")}
            </select>
          </label>
          <label class="ed-fctl"><span>Variedad</span>
            <select id="edVarSel">
              <option value="">Todas</option>
              ${variedades.map((x) => `<option value="${esc(x)}" ${x === S.filtros.variedad ? "selected" : ""}>${esc(x)}</option>`).join("")}
            </select>
          </label>
          <label class="ed-fctl"><span>Condición</span>
            <select id="edCondSel">
              <option value="">Todas</option>
              <option value="Convencional" ${S.filtros.condicion === "Convencional" ? "selected" : ""}>Convencional</option>
              <option value="Orgánico" ${S.filtros.condicion === "Orgánico" ? "selected" : ""}>Orgánico</option>
            </select>
          </label>
          <label class="ed-fctl ed-fctl-q"><span>Buscar</span>
            <input id="edSearchIn" type="search" value="${esc(S.filtros.q)}" placeholder="Módulo, variedad, breeder…" />
          </label>
          <button type="button" class="btn ghost ed-btn-sm" data-ed-act="toggleBulk">
            ${S.mostrarFormMasivo ? "Cerrar masivo" : "Edición masiva"}
          </button>
          <button type="button" class="btn primary ed-btn-sm" data-ed-act="toggleNew">
            ${S.mostrarFormNuevo ? "Cerrar" : "+ Nuevo bloque"}
          </button>
        </div>

        ${
          protegidaCamp
            ? `<div class="ed-prot-note">La campaña <strong>${esc(camp)}</strong> está protegida (base histórica/castigada) y es de solo lectura. Elige <b>27/28</b> o superior para editar.</div>`
            : ""
        }

        ${formMasivoHtml}
        ${formNuevoHtml}

        <div class="fc-table-wrap ed-tbl-wrap">
          <table class="ed-tbl">
            <thead>
              <tr>
                <th>Fundo</th><th>Mód.</th><th>Variedad</th><th>Condición</th>
                <th class="num">Ha</th><th class="num">Plt/ha</th><th class="num">kg/plt Neutro</th>
                <th class="num">Poda</th><th class="num">ENOS</th><th class="num">Toneladas</th><th class="num">t/ha</th><th></th>
              </tr>
            </thead>
            <tbody>
              ${nuevasEnCamp
                .map((n) => {
                  const ton = ((n.kg_planta || 0) * (n.ha || 0) * (n.plantas_ha || 0)) / 1000;
                  return `
                  <tr class="ed-row-new">
                    <td>${esc(n.fundo)}</td>
                    <td><strong>${esc(n.modulo)}</strong></td>
                    <td><strong>${esc(n.variedad)}</strong> <span class="ed-pill-new">Nuevo</span></td>
                    <td>${esc(n.condicion)}</td>
                    <td class="num">${fmtDec(n.ha, 2)}</td>
                    <td class="num">${fmtDec(n.plantas_ha, 0)}</td>
                    <td class="num">${fmtDec(n.kg_planta, 2)}</td>
                    <td class="num">S${esc(n.poda || "—")}</td>
                    <td class="num">Auto</td>
                    <td class="num"><strong>${fmtDec(ton, 1)}</strong></td>
                    <td class="num">${n.ha > 0 ? fmtDec(ton / n.ha, 1) : "—"}</td>
                    <td><button type="button" class="btn ghost ed-btn-xs ed-danger" data-ed-del-new="${esc(n._tmpId)}" aria-label="Quitar bloque nuevo">✕</button></td>
                  </tr>`;
                })
                .join("")}
              ${filtradas
                .map((r) => {
                  const fid = Number(r.fila_id);
                  const dis = esProtegida(r.campania, r.fase_enos) ? "disabled" : "";
                  return `
                  <tr class="${r._editada ? "ed-row-edited" : ""}">
                    <td>${esc(r.fundo)}</td>
                    <td>${esc(r.modulo)}</td>
                    <td><strong>${esc(r.variedad)}</strong></td>
                    <td>
                      <select class="ed-in-sel" data-ed-fid="${fid}" data-ed-fld="condicion" ${dis} aria-label="Condición">
                        <option value="Convencional" ${r.condicion === "Convencional" ? "selected" : ""}>Convencional</option>
                        <option value="Orgánico" ${r.condicion === "Orgánico" ? "selected" : ""}>Orgánico</option>
                      </select>
                    </td>
                    <td class="num"><input class="ed-in-num" type="number" step="0.1" min="0" value="${Number(r.ha).toFixed(2)}" data-ed-fid="${fid}" data-ed-fld="ha" ${dis} aria-label="Hectáreas" /></td>
                    <td class="num"><input class="ed-in-num ed-w-md" type="number" step="10" min="0" value="${Math.round(r.plantas_ha)}" data-ed-fid="${fid}" data-ed-fld="plantas_ha" ${dis} aria-label="Plantas por hectárea" /></td>
                    <td class="num"><input class="ed-in-num" type="number" step="0.05" min="0" value="${Number(r.kg_planta).toFixed(2)}" data-ed-fid="${fid}" data-ed-fld="kg_planta" ${dis} aria-label="kg por planta neutro" /></td>
                    <td class="num"><input class="ed-in-num ed-w-xs" type="number" step="1" min="1" max="52" value="${r.poda != null ? r.poda : ""}" data-ed-fid="${fid}" data-ed-fld="poda" ${dis} aria-label="Semana de poda" /></td>
                    <td class="num"><span class="ed-enos-mini">${Math.round((r.impacto || 1) * 100)}%</span></td>
                    <td class="num"><strong>${fmtDec(r.toneladas, 1)}</strong></td>
                    <td class="num">${fmtDec(r.t_ha, 1)}</td>
                    <td>${
                      dis
                        ? ""
                        : `<button type="button" class="btn ghost ed-btn-xs ed-danger" data-ed-del-fid="${fid}" title="Retirar bloque" aria-label="Retirar bloque">✕</button>`
                    }</td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function renderSubEnos(ops) {
    const camps = S.data?.meta?.campanias || [];
    const cards = camps
      .map((c) => {
        const filasC = ops.filter((f) => f.campania === c && !S.eliminarIds.has(Number(f.fila_id)));
        const faseBase = filasC[0]?.fase_enos || "Neutro";
        const prot = esProtegida(c, faseBase);
        const faseAct = S.enosPorCamp.has(c) && !prot ? S.enosPorCamp.get(c) : faseBase;
        const tonBase = filasC.reduce((a, f) => a + (Number(f.toneladas) || 0), 0);
        const tonAct = filasC.reduce((a, f) => a + calcularFilaEfectiva(f).toneladas, 0);
        const delta = tonAct - tonBase;
        const editada = S.enosPorCamp.has(c);
        return `
        <div class="card ed-enos-card ${editada ? "ed-row-edited" : ""} ${prot ? "is-prot" : ""}">
          <div class="ed-enos-head">
            <strong>Campaña ${esc(c)}</strong>
            ${prot ? `<span class="ed-prot-pill">Protegida</span>` : editada ? `<span class="ed-pill-new">Modificada</span>` : ""}
          </div>
          ${
            prot
              ? `<div class="ed-enos-locked">${esc(faseBase)}</div>`
              : `<select class="ed-enos-sel" data-ed-enos-camp="${esc(c)}" aria-label="Fase ENOS campaña ${esc(c)}">
                  ${FASES_ENOS.map((fa) => `<option value="${esc(fa)}" ${fa === faseAct ? "selected" : ""}>${esc(fa)}</option>`).join("")}
                </select>`
          }
          <div class="ed-enos-tot">
            <span>${fmtDec(tonAct, 0)} t</span>
            ${Math.abs(delta) > 0.5 ? `<small class="${delta > 0 ? "fcg-pos" : "fcg-neg"}">${delta > 0 ? "+" : ""}${fmtDec(delta, 0)} t</small>` : `<small>Sin cambios</small>`}
          </div>
        </div>`;
      })
      .join("");

    return `
      <div class="card panel ed-panel">
        <div class="ed-sec-intro">
          <h3>Escenario Climático ENOS por Campaña</h3>
          <p>Al cambiar una campaña, el sistema recalcula automáticamente todos sus bloques usando los factores oficiales de <b>Hoja4 Q:AB</b> (sin matriz de poda desde 27/28 y sin modo frío/caliente).</p>
        </div>
        <div class="ed-enos-grid">${cards}</div>
      </div>`;
  }

  function renderSubHoja4() {
    const params = S.data?.paramEnos || [];
    const pctVal = (v) => (v == null ? "" : +(Number(v) * 100).toFixed(1));
    return `
      <div class="card panel ed-panel">
        <div class="ed-sec-intro">
          <h3>Parámetros Oficiales Hoja4 (Q:AB)</h3>
          <p>Edita densidades, kg/planta neutro y multiplicadores climáticos ENOS (%) directamente. Al guardar se recalculan todas las campañas activas (excepto 26/27 protegida).</p>
          <label class="ed-chk-prop" style="display:inline-flex;align-items:center;gap:8px;margin-top:8px;font-size:13px;cursor:pointer;">
            <input type="checkbox" id="edPropHoja4Chk" ${S.aplicarHoja4ABloques ? "checked" : ""} />
            <span>Propagar nuevos <b>kg/plt</b> y <b>Plt/ha</b> editados a los bloques futuros (<b>≥ 28/29</b>) al guardar</span>
          </label>
        </div>
        <div class="fc-table-wrap ed-tbl-wrap">
          <table class="ed-tbl ed-h4-tbl">
            <thead>
              <tr>
                <th>Perfil / Variedad</th><th class="center">Edad</th>
                <th class="num">Plt/ha</th><th class="num">kg Conv</th><th class="num">kg Org</th>
                <th class="center">Neutro %</th><th class="center">Niño Mod %</th>
                <th class="center">Niño Fuerte %</th><th class="center">Niño Muy F. %</th><th class="center">Niña F. %</th>
              </tr>
            </thead>
            <tbody>
              ${params
                .map((p) => {
                  const key = `${normK(p.variedad)}|${Number(p.edad_campania)}`;
                  const ov = S.paramCambios.get(key) || {};
                  const cur = { ...p, ...ov };
                  const edCls = S.paramCambios.has(key) ? "ed-row-edited" : "";
                  return `
                  <tr class="${edCls}">
                    <td><strong>${esc(p.variedad)}</strong></td>
                    <td class="center">Año ${esc(p.edad_campania)}</td>
                    <td class="num"><input class="ed-in-num ed-w-md" type="number" step="10" min="0" value="${cur.plantas_ha ?? ""}" data-ed-pvar="${esc(p.variedad)}" data-ed-ped="${p.edad_campania}" data-ed-pfld="plantas_ha" /></td>
                    <td class="num"><input class="ed-in-num" type="number" step="0.05" min="0" value="${cur.kg_plt_conv ?? ""}" data-ed-pvar="${esc(p.variedad)}" data-ed-ped="${p.edad_campania}" data-ed-pfld="kg_plt_conv" /></td>
                    <td class="num"><input class="ed-in-num" type="number" step="0.05" min="0" value="${cur.kg_plt_org ?? ""}" data-ed-pvar="${esc(p.variedad)}" data-ed-ped="${p.edad_campania}" data-ed-pfld="kg_plt_org" /></td>
                    <td class="center"><input class="ed-in-num ed-in-pct" type="number" step="0.5" min="0" max="200" value="${pctVal(cur.f_neutro)}" data-ed-pvar="${esc(p.variedad)}" data-ed-ped="${p.edad_campania}" data-ed-pfld="f_neutro" data-ed-pct="1" /></td>
                    <td class="center"><input class="ed-in-num ed-in-pct" type="number" step="0.5" min="0" max="200" value="${pctVal(cur.f_nino_mod)}" data-ed-pvar="${esc(p.variedad)}" data-ed-ped="${p.edad_campania}" data-ed-pfld="f_nino_mod" data-ed-pct="1" /></td>
                    <td class="center"><input class="ed-in-num ed-in-pct" type="number" step="0.5" min="0" max="200" value="${pctVal(cur.f_nino_fuerte)}" data-ed-pvar="${esc(p.variedad)}" data-ed-ped="${p.edad_campania}" data-ed-pfld="f_nino_fuerte" data-ed-pct="1" /></td>
                    <td class="center"><input class="ed-in-num ed-in-pct" type="number" step="0.5" min="0" max="200" value="${pctVal(cur.f_nino_muy_fuerte)}" data-ed-pvar="${esc(p.variedad)}" data-ed-ped="${p.edad_campania}" data-ed-pfld="f_nino_muy_fuerte" data-ed-pct="1" /></td>
                    <td class="center"><input class="ed-in-num ed-in-pct" type="number" step="0.5" min="0" max="200" value="${pctVal(cur.f_nina_fuerte)}" data-ed-pvar="${esc(p.variedad)}" data-ed-ped="${p.edad_campania}" data-ed-pfld="f_nina_fuerte" data-ed-pct="1" /></td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function renderSubWishList(wls) {
    const campsWl = [...new Set(wls.map((w) => w.campania).filter(Boolean))].sort((a, b) => {
      const na = parseInt(a, 10) || 0;
      const nb = parseInt(b, 10) || 0;
      return na - nb;
    });
    if (campsWl.length && !campsWl.includes(S.wlCampania)) {
      S.wlCampania = campsWl.includes("28/29")
        ? "28/29"
        : campsWl[campsWl.length - 1];
    }
    const camp = S.wlCampania;
    const prot = esProtegida(camp, "");
    const filas = wls
      .filter((w) => !camp || w.campania === camp)
      .sort((a, b) =>
        `${a.condicion}|${a.licenciatario_std}`.localeCompare(
          `${b.condicion}|${b.licenciatario_std}`,
          "es",
        ),
      );
    const totBase = filas.reduce((a, w) => a + (Number(w.toneladas) || 0), 0);
    const totAct = filas.reduce((a, w) => {
      const fid = Number(w.fila_id);
      return a + (S.cambiosWishList.has(fid) ? Number(S.cambiosWishList.get(fid)) : Number(w.toneladas) || 0);
    }, 0);
    const delta = totAct - totBase;

    return `
      <div class="card panel ed-panel">
        <div class="ed-sec-intro">
          <h3>Wish List Comercial por Campaña</h3>
          <p>Edita las metas anuales comerciales (toneladas) por condición y licenciatario. Al guardar, el backend reescala proporcionalmente las 53 semanas de cada fila y actualiza <b>Forecast</b> y <b>Escenarios y Wish List</b> (28/29 en adelante).</p>
        </div>
        <div class="ed-toolbar">
          <div class="ed-filters">
            <label class="ed-fld">Campaña Wish List
              <select id="edWlCampSel">
                ${campsWl
                  .map(
                    (c) =>
                      `<option value="${esc(c)}" ${c === camp ? "selected" : ""}>${esc(c)}${esProtegida(c, "") ? " (protegida)" : ""}</option>`,
                  )
                  .join("")}
              </select>
            </label>
          </div>
          <div class="ed-wl-tot">
            <span>Total ${esc(camp)}: <strong>${fmtDec(totAct, 1)} t</strong></span>
            ${
              Math.abs(delta) > 0.05
                ? ` <small class="${delta > 0 ? "fcg-pos" : "fcg-neg"}">(${delta > 0 ? "+" : ""}${fmtDec(delta, 1)} t)</small>`
                : ""
            }
          </div>
        </div>
        ${
          prot
            ? `<div class="ed-prot-note">El Wish List de la campaña <strong>${esc(camp)}</strong> está protegido (≤ 26/27). Elige <b>27/28</b> o superior para editar.</div>`
            : ""
        }
        <div class="fc-table-wrap ed-tbl-wrap">
          <table class="ed-tbl">
            <thead>
              <tr>
                <th>Campaña</th>
                <th>Condición</th>
                <th>Licenciatario STD</th>
                <th class="num">Base (t)</th>
                <th class="num">Meta Anual (t)</th>
                <th class="num">Δ (t)</th>
              </tr>
            </thead>
            <tbody>
              ${
                filas.length
                  ? filas
                      .map((w) => {
                        const fid = Number(w.fila_id);
                        const baseT = Number(w.toneladas) || 0;
                        const editada = S.cambiosWishList.has(fid);
                        const actT = editada ? Number(S.cambiosWishList.get(fid)) : baseT;
                        const dT = actT - baseT;
                        return `
                        <tr class="${editada ? "ed-row-edited" : ""}">
                          <td>${esc(w.campania)}</td>
                          <td>${esc(w.condicion)}</td>
                          <td><strong>${esc(w.licenciatario_std || w.licenciatario || "—")}</strong></td>
                          <td class="num">${fmtDec(baseT, 1)}</td>
                          <td class="num">
                            <input class="ed-in-num ed-w-md" type="number" step="10" min="0"
                              value="${actT.toFixed(1)}"
                              data-ed-wl-fid="${fid}"
                              ${prot ? "disabled" : ""}
                              aria-label="Meta anual Wish List ${esc(w.condicion)} ${esc(w.licenciatario_std)}" />
                          </td>
                          <td class="num">${
                            Math.abs(dT) > 0.05
                              ? `<span class="${dT > 0 ? "fcg-pos" : "fcg-neg"}">${dT > 0 ? "+" : ""}${fmtDec(dT, 1)}</span>`
                              : "—"
                          }</td>
                        </tr>`;
                      })
                      .join("")
                  : `<tr><td colspan="6" style="text-align:center;opacity:.7;padding:18px;">No hay filas COMERCIAL en esta campaña.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function construirResumenImpactoHtml(ops, wls) {
    const items = [];
    if (S.cambiosFilas.size) items.push(`${S.cambiosFilas.size} bloque(s) de campo editado(s)`);
    if (S.nuevasFilas.length) items.push(`${S.nuevasFilas.length} bloque(s) nuevo(s)`);
    if (S.eliminarIds.size) items.push(`${S.eliminarIds.size} bloque(s) retirado(s)`);
    if (S.enosPorCamp.size) {
      const detalle = [...S.enosPorCamp.entries()].map(([c, f]) => `${c} → ${f}`).join(", ");
      items.push(`Clima ENOS: ${detalle}`);
    }
    if (S.paramCambios.size) items.push(`${S.paramCambios.size} fila(s) de Parámetros Hoja4 editada(s)`);
    if (S.cambiosWishList.size) items.push(`${S.cambiosWishList.size} fila(s) de Wish List Comercial editada(s)`);

    // Delta neto de toneladas por campaña (OPERACIONES y Wish List)
    const deltaOp = new Map();
    ops.forEach((f) => {
      const fid = Number(f.fila_id);
      const baseT = Number(f.toneladas) || 0;
      const actT = S.eliminarIds.has(fid) ? 0 : calcularFilaEfectiva(f).toneladas;
      const d = actT - baseT;
      if (Math.abs(d) > 0.05) deltaOp.set(f.campania, (deltaOp.get(f.campania) || 0) + d);
    });
    S.nuevasFilas.forEach((n) => {
      const ton = ((n.kg_planta || 0) * (n.ha || 0) * (n.plantas_ha || 0)) / 1000;
      if (ton > 0.05) deltaOp.set(n.campania, (deltaOp.get(n.campania) || 0) + ton);
    });
    const deltaWl = new Map();
    wls.forEach((w) => {
      const fid = Number(w.fila_id);
      if (!S.cambiosWishList.has(fid)) return;
      const d = Number(S.cambiosWishList.get(fid)) - (Number(w.toneladas) || 0);
      if (Math.abs(d) > 0.05) deltaWl.set(w.campania, (deltaWl.get(w.campania) || 0) + d);
    });

    const campOrden = (c) => parseInt(String(c || ""), 10) || 999;
    [...deltaOp.entries()]
      .sort((a, b) => campOrden(a[0]) - campOrden(b[0]))
      .forEach(([c, d]) => {
        if (Math.abs(d) > 0.05) {
          items.push(`Oferta ${c}: ${d > 0 ? "+" : ""}${fmtDec(d, 1)} t`);
        }
      });
    [...deltaWl.entries()]
      .sort((a, b) => campOrden(a[0]) - campOrden(b[0]))
      .forEach(([c, d]) => {
        if (Math.abs(d) > 0.05) {
          items.push(`Wish List ${c}: ${d > 0 ? "+" : ""}${fmtDec(d, 1)} t`);
        }
      });

    if (!items.length) return "";
    return `
      <div class="ed-impact-box" id="edSaveImpactSummary">
        <strong>Resumen de impacto antes de guardar</strong>
        <ul class="ed-impact-list">
          ${items.map((txt) => `<li>${esc(txt)}</li>`).join("")}
        </ul>
      </div>`;
  }

  function render() {
    const root = document.getElementById("edDatosRoot");
    if (!root) return;

    if (S.loading && !S.data) {
      root.innerHTML = `<div class="card panel fcg-loading">Cargando datos de forecast_arandano.db…</div>`;
      return;
    }
    if (!S.data) {
      root.innerHTML = `<div class="card panel fcg-loading">${esc(S.errorMsg || "Sin datos cargados.")}</div>`;
      return;
    }

    const ops = (S.data.filas || []).filter((f) => f.version === "OPERACIONES");
    const wls = (S.data.filas || []).filter((f) => f.version === "COMERCIAL");
    const nCambios = contarCambios();
    const corteNom = S.data?.corteActivo?.nombre || "Corte activo";
    const campAct = S.filtros.campania;
    const filasCamp = ops
      .filter((f) => (!campAct || f.campania === campAct) && !S.eliminarIds.has(Number(f.fila_id)))
      .map(calcularFilaEfectiva);
    const haCamp =
      filasCamp.reduce((a, f) => a + f.ha, 0) +
      S.nuevasFilas.filter((n) => !campAct || n.campania === campAct).reduce((a, n) => a + (n.ha || 0), 0);
    const tonCamp =
      filasCamp.reduce((a, f) => a + f.toneladas, 0) +
      S.nuevasFilas
        .filter((n) => !campAct || n.campania === campAct)
        .reduce((a, n) => a + ((n.kg_planta || 0) * (n.ha || 0) * (n.plantas_ha || 0)) / 1000, 0);

    const modalHtml = S.modalGuardar
      ? `
      <div class="modal-overlay" id="edSaveModal">
        <div class="modal-box fcg-pub-modal" role="dialog" aria-modal="true" aria-labelledby="edSaveTitle">
          <div class="modal-head"><strong id="edSaveTitle">Guardar cambios en forecast_arandano.db</strong></div>
          <div class="modal-body fcg-pub-body">
            <p class="fcs-modal-safe">
              Se creará un <strong>respaldo automático</strong> del corte actual y un <strong>corte nuevo</strong> con tus ${nCambios} cambio(s). Al terminar se actualizan automáticamente <b>Forecast</b>, <b>Escenarios</b> y <b>Gantt de poda</b>.
            </p>
            ${construirResumenImpactoHtml(ops, wls)}
            ${
              S.paramCambios.size > 0
                ? `<label style="display:flex;align-items:center;gap:8px;font-size:13px;margin:4px 0 8px;cursor:pointer;">
                    <input type="checkbox" id="edPropHoja4ModalChk" ${S.aplicarHoja4ABloques ? "checked" : ""} />
                    <span>Propagar también nuevos <b>kg/plt</b> y <b>Plt/ha</b> de Hoja4 a bloques futuros (≥ 28/29)</span>
                  </label>`
                : ""
            }
            <label class="fcg-pub-field">Nombre del corte (opcional · si se deja vacío se guarda como automático)
              <input id="edPubNombre" type="text" maxlength="80" placeholder="Ej. Ajuste Campo ${esc(campAct)}" />
            </label>
            <label class="fcg-pub-field">Motivo del cambio (opcional)
              <input id="edPubMotivo" type="text" maxlength="200" placeholder="Ej. Actualización de ha y fase ENOS desde Gestión de Datos" />
            </label>
          </div>
          <div class="modal-foot fcs-modal-foot">
            <button type="button" class="btn ghost" data-ed-act="closeSave">Cancelar</button>
            <button type="button" class="btn primary" data-ed-act="confirmSave" ${S.saving ? "disabled" : ""}>
              ${S.saving ? "Guardando…" : "Confirmar y guardar"}
            </button>
          </div>
        </div>
      </div>`
      : "";

    let cuerpo = "";
    if (S.subtab === "bloques") cuerpo = renderSubBloques(ops);
    else if (S.subtab === "enos") cuerpo = renderSubEnos(ops);
    else if (S.subtab === "wishlist") cuerpo = renderSubWishList(wls);
    else cuerpo = renderSubHoja4();

    root.innerHTML = `
      <div class="ed-shell">
        <div class="card panel ed-topbar">
          <div>
            <span class="fcg-eyebrow">EDICIÓN DIRECTA EN NAVEGADOR · SIN EXCEL NI SQL</span>
            <h2>Gestión de Datos · ${esc(corteNom)}</h2>
          </div>
          <div class="ed-top-actions">
            ${
              nCambios > 0
                ? `<span class="fcg-dirty-tag">${nCambios} cambio(s) sin guardar</span>`
                : `<span class="tag">Sin cambios pendientes</span>`
            }
            <a class="btn ghost ed-btn-sm" id="edExportXlsxBtn" href="/api/forecast/exportar-xlsx" download title="Descargar el corte activo completo en formato Excel (.xlsx)">Exportar .xlsx</a>
            <button type="button" class="btn ghost ed-btn-sm" data-ed-act="discard" ${nCambios === 0 || S.saving ? "disabled" : ""}>Descartar</button>
            <button type="button" class="btn primary ed-btn-sm" data-ed-act="openSave" ${nCambios === 0 || S.saving ? "disabled" : ""}>Guardar en BD (Nuevo Corte)</button>
          </div>
        </div>

        ${
          S.errorMsg
            ? `<div class="fcg-guardrail-err" role="alert"><strong>No se pudo completar la operación:</strong> ${esc(S.errorMsg)}</div>`
            : ""
        }

        <div class="ed-kpis">
          <div class="card kpi ed-kpi">
            <small>Campaña en edición</small>
            <strong>${esc(campAct || "Todas")}</strong>
            <span class="fc-kpi-sub">${filasCamp.length} bloques activos</span>
          </div>
          <div class="card kpi ed-kpi">
            <small>Superficie (${esc(campAct)})</small>
            <strong>${fmtDec(haCamp, 1)} ha</strong>
            <span class="fc-kpi-sub">Con cambios pendientes aplicados</span>
          </div>
          <div class="card kpi ed-kpi">
            <small>Volumen proyectado (${esc(campAct)})</small>
            <strong>${fmtDec(tonCamp, 0)} t</strong>
            <span class="fc-kpi-sub">${haCamp > 0 ? `${fmtDec(tonCamp / haCamp, 1)} t/ha` : "—"} · Solo ENOS</span>
          </div>
          <div class="card kpi ed-kpi">
            <small>Protección y Respaldo</small>
            <strong>26/27 &amp; Wish List OK</strong>
            <span class="fc-kpi-sub">Respaldo automático al guardar</span>
          </div>
        </div>

        <div class="ed-tabs" role="tablist" aria-label="Secciones de Gestión de Datos">
          <button type="button" class="fc-subtab ${S.subtab === "bloques" ? "active" : ""}" role="tab" aria-selected="${S.subtab === "bloques"}" data-ed-tab="bloques">
            Bloques de Campo
          </button>
          <button type="button" class="fc-subtab ${S.subtab === "enos" ? "active" : ""}" role="tab" aria-selected="${S.subtab === "enos"}" data-ed-tab="enos">
            Clima ENOS por Campaña
          </button>
          <button type="button" class="fc-subtab ${S.subtab === "hoja4" ? "active" : ""}" role="tab" aria-selected="${S.subtab === "hoja4"}" data-ed-tab="hoja4">
            Parámetros Hoja4 (ENOS)
          </button>
          <button type="button" class="fc-subtab ${S.subtab === "wishlist" ? "active" : ""}" role="tab" aria-selected="${S.subtab === "wishlist"}" data-ed-tab="wishlist">
            Wish List Comercial
          </button>
        </div>

        ${cuerpo}
      </div>
      ${modalHtml}
    `;

    wireEvents(root);
  }

  function wireEvents(root) {
    if (!_wiredEsc) {
      _wiredEsc = true;
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && S.modalGuardar) {
          S.modalGuardar = false;
          render();
        }
      });
    }

    root.querySelectorAll("[data-ed-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        S.subtab = b.dataset.edTab;
        render();
      });
    });

    root.querySelectorAll("[data-ed-act]").forEach((b) => {
      b.addEventListener("click", () => {
        const a = b.dataset.edAct;
        if (a === "discard") {
          limpiarPendientes();
          toast("Cambios pendientes descartados.", "info");
          render();
        } else if (a === "openSave") {
          S.modalGuardar = true;
          render();
        } else if (a === "closeSave") {
          S.modalGuardar = false;
          render();
        } else if (a === "confirmSave") {
          guardarEnBD();
        } else if (a === "toggleNew") {
          S.mostrarFormNuevo = !S.mostrarFormNuevo;
          if (S.mostrarFormNuevo) S.mostrarFormMasivo = false;
          render();
        } else if (a === "closeNew") {
          S.mostrarFormNuevo = false;
          render();
        } else if (a === "toggleBulk") {
          S.mostrarFormMasivo = !S.mostrarFormMasivo;
          if (S.mostrarFormMasivo) S.mostrarFormNuevo = false;
          render();
        } else if (a === "closeBulk") {
          S.mostrarFormMasivo = false;
          render();
        }
      });
    });

    root.querySelector("#edCampSel")?.addEventListener("change", (e) => {
      S.filtros.campania = e.target.value;
      render();
    });
    root.querySelector("#edFundoSel")?.addEventListener("change", (e) => {
      S.filtros.fundo = e.target.value;
      render();
    });
    root.querySelector("#edVarSel")?.addEventListener("change", (e) => {
      S.filtros.variedad = e.target.value;
      render();
    });
    root.querySelector("#edCondSel")?.addEventListener("change", (e) => {
      S.filtros.condicion = e.target.value;
      render();
    });
    root.querySelector("#edSearchIn")?.addEventListener("input", (e) => {
      S.filtros.q = e.target.value;
      render();
      const inp = document.getElementById("edSearchIn");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    root.querySelector("#edNewBlockForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const varTxt = String(fd.get("variedad") || "").trim();
      const ops = (S.data?.filas || []).filter((f) => f.version === "OPERACIONES");
      const matchVar = ops.find((f) => normK(f.variedad) === normK(varTxt) && f.licenciatario_std);
      const podaNum = Math.round(Number(fd.get("poda") || 10));
      const item = {
        _tmpId: `n-${Date.now().toString(36)}`,
        campania: String(fd.get("campania") || "28/29"),
        fundo: String(fd.get("fundo") || "ACP"),
        modulo: String(fd.get("modulo") || "").trim(),
        variedad: varTxt,
        condicion: String(fd.get("condicion") || "Convencional"),
        licenciatario_std: matchVar ? matchVar.licenciatario_std : "LIBRE",
        ha: Number(fd.get("ha")),
        plantas_ha: Number(fd.get("plantas_ha")),
        kg_planta: Number(fd.get("kg_planta")),
        poda: podaNum,
        num_campania: 1,
      };
      if (
        !item.modulo ||
        !item.variedad ||
        !Number.isFinite(item.ha) ||
        item.ha <= 0 ||
        !Number.isFinite(item.plantas_ha) ||
        item.plantas_ha <= 0 ||
        !Number.isFinite(item.kg_planta) ||
        item.kg_planta < 0 ||
        !Number.isFinite(item.poda) ||
        item.poda < 1 ||
        item.poda > 52
      ) {
        toast("Verifica módulo, variedad, ha > 0, plantas/ha > 0, kg/plt >= 0 y poda entre 1 y 52.", "err");
        return;
      }
      S.nuevasFilas.push(item);
      S.filtros.campania = item.campania;
      S.mostrarFormNuevo = false;
      render();
    });

    root.querySelectorAll("[data-ed-fid]").forEach((el) => {
      el.addEventListener("change", () => {
        const fid = Number(el.dataset.edFid);
        const fld = el.dataset.edFld;
        const rawStr = String(el.value ?? "").trim();
        if (fld !== "condicion" && rawStr === "") {
          toast("El campo numérico no puede quedar vacío.", "err");
          render();
          return;
        }
        const val = fld === "condicion" ? rawStr : Number(rawStr);
        if (fld !== "condicion" && (!Number.isFinite(val) || val < 0)) {
          toast("Ingresa un número válido (>= 0).", "err");
          render();
          return;
        }
        if (fld === "poda" && (val < 1 || val > 52 || !Number.isInteger(val))) {
          toast("La semana de poda debe ser un entero entre 1 y 52.", "err");
          render();
          return;
        }
        const baseRow = (S.data?.filas || []).find((x) => Number(x.fila_id) === fid);
        const cur = S.cambiosFilas.get(fid) || {};
        const origVal = baseRow ? baseRow[fld] : undefined;
        const mismo =
          fld === "condicion"
            ? val === origVal
            : origVal != null && Math.abs(Number(val) - Number(origVal)) < 1e-6;
        if (mismo) {
          delete cur[fld];
          if (Object.keys(cur).length === 0) S.cambiosFilas.delete(fid);
          else S.cambiosFilas.set(fid, cur);
        } else {
          cur[fld] = val;
          S.cambiosFilas.set(fid, cur);
        }
        render();
      });
    });

    root.querySelectorAll("[data-ed-del-fid]").forEach((b) => {
      b.addEventListener("click", () => {
        S.eliminarIds.add(Number(b.dataset.edDelFid));
        render();
      });
    });

    root.querySelectorAll("[data-ed-del-new]").forEach((b) => {
      b.addEventListener("click", () => {
        S.nuevasFilas = S.nuevasFilas.filter((n) => n._tmpId !== b.dataset.edDelNew);
        render();
      });
    });

    root.querySelectorAll("[data-ed-enos-camp]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const camp = sel.dataset.edEnosCamp;
        const baseFila = (S.data?.filas || []).find(
          (f) => f.version === "OPERACIONES" && f.campania === camp,
        );
        const baseFase = baseFila?.fase_enos || "Neutro";
        if (sel.value === baseFase) S.enosPorCamp.delete(camp);
        else S.enosPorCamp.set(camp, sel.value);
        render();
      });
    });

    root.querySelectorAll("[data-ed-pfld]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const variedad = inp.dataset.edPvar;
        const edad = Number(inp.dataset.edPed);
        const fld = inp.dataset.edPfld;
        const rawStr = String(inp.value ?? "").trim();
        const raw = Number(rawStr);
        const esPct = inp.dataset.edPct === "1";
        if (rawStr === "" || !Number.isFinite(raw) || raw < 0 || (esPct && raw > 200)) {
          toast(esPct ? "El factor ENOS debe estar entre 0% y 200%." : "Ingresa un número válido (>= 0).", "err");
          render();
          return;
        }
        const val = esPct ? raw / 100 : raw;
        const key = `${normK(variedad)}|${edad}`;
        const cur = S.paramCambios.get(key) || { variedad, edad_campania: edad };
        cur[fld] = Number(val.toFixed(6));
        S.paramCambios.set(key, cur);
        render();
      });
    });

    root.querySelector("#edPropHoja4Chk")?.addEventListener("change", (e) => {
      S.aplicarHoja4ABloques = !!e.target.checked;
    });
    root.querySelector("#edPropHoja4ModalChk")?.addEventListener("change", (e) => {
      S.aplicarHoja4ABloques = !!e.target.checked;
    });

    root.querySelector("#edWlCampSel")?.addEventListener("change", (e) => {
      S.wlCampania = e.target.value;
      render();
    });

    root.querySelectorAll("[data-ed-wl-fid]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const fid = Number(inp.dataset.edWlFid);
        const rawStr = String(inp.value ?? "").trim();
        const val = Number(rawStr);
        if (rawStr === "" || !Number.isFinite(val) || val < 0) {
          toast("Ingresa un volumen válido en toneladas (>= 0).", "err");
          render();
          return;
        }
        const baseRow = (S.data?.filas || []).find((x) => Number(x.fila_id) === fid);
        const baseT = Number(baseRow?.toneladas) || 0;
        if (Math.abs(val - baseT) < 1e-4) S.cambiosWishList.delete(fid);
        else S.cambiosWishList.set(fid, Number(val.toFixed(4)));
        render();
      });
    });

    root.querySelectorAll("[data-ed-bulk-camp]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const c = chk.dataset.edBulkCamp;
        if (chk.checked) S.masivo.camps.add(c);
        else S.masivo.camps.delete(c);
        render();
      });
    });
    root.querySelector("#edBulkFundo")?.addEventListener("change", (e) => {
      S.masivo.fundo = e.target.value;
      render();
    });
    root.querySelector("#edBulkVar")?.addEventListener("change", (e) => {
      S.masivo.variedad = e.target.value;
      render();
    });
    root.querySelector("#edBulkCond")?.addEventListener("change", (e) => {
      S.masivo.condicion = e.target.value;
      render();
    });
    root.querySelector("#edBulkCampo")?.addEventListener("change", (e) => {
      S.masivo.campo = e.target.value;
      render();
    });
    root.querySelector("#edBulkVal")?.addEventListener("input", (e) => {
      S.masivo.valor = e.target.value;
    });
    root.querySelector("#edBulkForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const rawStr = String(S.masivo.valor ?? "").trim();
      const val = Number(rawStr);
      const fld = S.masivo.campo;
      if (rawStr === "" || !Number.isFinite(val) || val < 0) {
        toast("Ingresa un número válido (>= 0).", "err");
        return;
      }
      if (fld === "poda" && (val < 1 || val > 52 || !Number.isInteger(val))) {
        toast("La semana de poda debe ser un entero entre 1 y 52.", "err");
        return;
      }
      const ops = (S.data?.filas || []).filter((f) => f.version === "OPERACIONES");
      let aplicados = 0;
      ops.forEach((f) => {
        const fid = Number(f.fila_id);
        if (S.eliminarIds.has(fid)) return;
        if (esProtegida(f.campania, f.fase_enos)) return;
        if (!S.masivo.camps.has(f.campania)) return;
        if (S.masivo.fundo && f.fundo !== S.masivo.fundo) return;
        if (S.masivo.variedad && f.variedad !== S.masivo.variedad) return;
        if (S.masivo.condicion && f.condicion !== S.masivo.condicion) return;
        const cur = S.cambiosFilas.get(fid) || {};
        const origVal = f[fld];
        if (origVal != null && Math.abs(Number(val) - Number(origVal)) < 1e-6) {
          delete cur[fld];
          if (Object.keys(cur).length === 0) S.cambiosFilas.delete(fid);
          else S.cambiosFilas.set(fid, cur);
        } else {
          cur[fld] = val;
          S.cambiosFilas.set(fid, cur);
        }
        aplicados++;
      });
      toast(`Edición masiva aplicada a ${aplicados} bloque(s) en memoria. Pulsa «Guardar en BD» para confirmar.`, "ok");
      render();
    });
  }

  function init() {
    if (!S.loaded) cargar(false);
    else render();
  }

  document.addEventListener("forecast:activo", (e) => {
    if (e.detail && contarCambios() === 0) {
      S.data = e.detail;
      S.loaded = true;
      const page = document.getElementById("page-editor-datos");
      if (page && page.classList.contains("active")) render();
    }
  });

  return { init, recargar: () => cargar(true) };
})();
