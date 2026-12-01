// VISTA OPERATE MODE · GENERADOR PLURIANUAL DESDE CATASTRO (Fase 2)
// Conecta con /api/forecast/catastro/* (motor canónico Python + 7 guardrails)
const ForecastGenerador = (() => {
  const CAMPANIAS_FUTURAS = [
    "28/29",
    "29/30",
    "30/31",
    "31/32",
    "32/33",
    "33/34",
    "34/35",
    "35/36",
    "36/37",
    "37/38",
    "38/39",
    "39/40",
  ];

  const TIPOS_EVENTO = [
    { id: "EXPANSION", label: "Expansión", desc: "Nueva superficie en módulo existente o nuevo" },
    { id: "RECAMBIO", label: "Recambio", desc: "Reemplazo total o parcial de variedad (con barbecho opcional)" },
    { id: "CAMBIO_CONDICION", label: "Cambio condición", desc: "Paso de Convencional ↔ Orgánico" },
    { id: "BARBECHO", label: "Barbecho", desc: "Descanso productivo (0 t) por 1–3 campañas" },
    { id: "RETIRO", label: "Retiro", desc: "Baja definitiva total o parcial de un bloque" },
  ];

  const ST = {
    initialized: false,
    loading: false,
    busyAction: "",
    planes: [],
    selectedPlanId: "__espejo__",
    plan: null, // plan editable en memoria
    espejoResumen: null,
    preview: null, // respuesta de /previsualizar o derivado de /espejo
    errorGuardrail: null, // { mensaje, detalles: [] }
    dirty: false,
    filtroTipo: "TODOS",
    busquedaEv: "",
    busquedaCat: "",
    vistaDerecha: "campanias", // 'campanias' | 'diff' | 'catastro'
    mostrarFormEvento: false,
    formTipo: "RECAMBIO",
    modalPublicarAbierto: false,
    baseDataRef: null,
  };

  let _chart = null;
  let _chartEl = null;
  let _wiredEsc = false;

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const fmtDec = (n, d = 1) =>
    n == null || !Number.isFinite(Number(n))
      ? "—"
      : Number(n).toLocaleString("en-US", {
          minimumFractionDigits: d,
          maximumFractionDigits: d,
        });

  const fmtSigned = (n, d = 1, suf = "") => {
    if (n == null || !Number.isFinite(Number(n))) return "—";
    const v = Number(n);
    const sign = v > 0 ? "+" : "";
    return `${sign}${fmtDec(v, d)}${suf}`;
  };

  function toastMsg(msg, tipo = "ok") {
    if (typeof showToast === "function") {
      showToast(msg, tipo === "err");
      return;
    }
    const el = document.getElementById("toast");
    if (el) {
      el.textContent = msg;
      el.classList.add("show");
      clearTimeout(el._t);
      el._t = setTimeout(() => el.classList.remove("show"), 3200);
    }
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    let data = {};
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      const err = new Error(data.error || `Error HTTP ${res.status}`);
      err.status = res.status;
      err.detalles = Array.isArray(data.detalles) ? data.detalles : [];
      throw err;
    }
    return data;
  }

  function clonar(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function resetearPorCambioCorte() {
    ST.initialized = false;
    ST.preview = null;
    ST.espejoResumen = null;
    ST.errorGuardrail = null;
    ST.dirty = false;
    if (_chart) {
      _chart.dispose();
      _chart = null;
      _chartEl = null;
    }
  }

  async function inicializar() {
    if (ST.loading) return;
    ST.loading = true;
    ST.errorGuardrail = null;
    renderUI();
    try {
      const [plRes, espRes] = await Promise.all([
        apiJson("/api/forecast/catastro/planes"),
        apiJson("/api/forecast/catastro/espejo?desde=28/29&hasta=39/40"),
      ]);
      ST.planes = Array.isArray(plRes.planes) ? plRes.planes : [];
      ST.espejoResumen = espRes.resumen || null;
      ST.selectedPlanId = "__espejo__";
      ST.plan = clonar(espRes.plan);
      ST.plan.nombre = "Plan Base (desde Catastro 27/28)";
      ST.dirty = false;
      ST.initialized = true;
      // Preview inicial automático para tener tabla, diff y gráfico con Wish List desde el primer segundo
      await ejecutarPrevisualizacion(true);
    } catch (e) {
      ST.errorGuardrail = {
        mensaje: e.message || "No se pudo inicializar el Generador Catastral.",
        detalles: e.detalles || [],
      };
    } finally {
      ST.loading = false;
      renderUI();
    }
  }

  async function cargarModoEspejo() {
    if (!ST.plan) return;
    const desde = ST.plan.desde_campania || "28/29";
    const hasta = ST.plan.hasta_campania || "39/40";
    ST.busyAction = "espejo";
    ST.errorGuardrail = null;
    renderUI();
    try {
      const espRes = await apiJson(
        `/api/forecast/catastro/espejo?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`
      );
      ST.espejoResumen = espRes.resumen || null;
      ST.selectedPlanId = "__espejo__";
      ST.plan = clonar(espRes.plan);
      ST.dirty = false;
      await ejecutarPrevisualizacion(true);
      toastMsg(
        `Modo Espejo sincronizado (${fmtSigned(espRes.resumen?.delta_pct_total, 2, "%")} vs corte activo)`
      );
    } catch (e) {
      ST.errorGuardrail = { mensaje: e.message, detalles: e.detalles || [] };
    } finally {
      ST.busyAction = "";
      renderUI();
    }
  }

  async function ejecutarPrevisualizacion(silencioso = false) {
    if (!ST.plan) return;
    ST.busyAction = "preview";
    ST.errorGuardrail = null;
    if (!silencioso) renderUI();
    try {
      const res = await apiJson("/api/forecast/catastro/previsualizar", {
        method: "POST",
        body: JSON.stringify({ plan: ST.plan, permitir_campania_operativa: false }),
      });
      ST.preview = res;
      if (!silencioso) {
        toastMsg(
          `Previsualización lista: ${fmtDec(res.resumen?.t_generada_total, 0)} t (${fmtSigned(res.resumen?.delta_pct_total, 2, "%")})`
        );
      }
    } catch (e) {
      ST.errorGuardrail = { mensaje: e.message, detalles: e.detalles || [] };
      if (!silencioso) toastMsg("Revisa las alertas de Guardrails", "err");
    } finally {
      ST.busyAction = "";
      renderUI();
    }
  }

  async function guardarPlanActual() {
    if (!ST.plan) return;
    const nombreIn = document.getElementById("fcgPlanNombre");
    const nombre = (nombreIn ? nombreIn.value : ST.plan.nombre || "").trim();
    if (!nombre) {
      toastMsg("Escribe un nombre para guardar el plan.", "err");
      nombreIn?.focus();
      return;
    }
    ST.plan.nombre = nombre;
    ST.busyAction = "guardar";
    ST.errorGuardrail = null;
    renderUI();
    try {
      const payload = clonar(ST.plan);
      if (ST.selectedPlanId === "__espejo__") {
        delete payload.plan_id;
      }
      const res = await apiJson("/api/forecast/catastro/planes", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const plRes = await apiJson("/api/forecast/catastro/planes");
      ST.planes = Array.isArray(plRes.planes) ? plRes.planes : [];
      ST.plan = clonar(res.plan);
      ST.selectedPlanId = res.plan.plan_id;
      ST.dirty = false;
      toastMsg(`Plan «${res.plan.nombre}» guardado (JSON + SQLite).`);
    } catch (e) {
      ST.errorGuardrail = { mensaje: e.message, detalles: e.detalles || [] };
    } finally {
      ST.busyAction = "";
      renderUI();
    }
  }

  async function eliminarPlanActual() {
    if (ST.selectedPlanId === "__espejo__") return;
    const target = ST.planes.find((p) => p.plan_id === ST.selectedPlanId);
    if (!target) return;
    ST.busyAction = "eliminar";
    renderUI();
    try {
      await apiJson(`/api/forecast/catastro/planes/${encodeURIComponent(target.plan_id)}`, {
        method: "DELETE",
      });
      const plRes = await apiJson("/api/forecast/catastro/planes");
      ST.planes = Array.isArray(plRes.planes) ? plRes.planes : [];
      toastMsg(`Plan «${target.nombre}» eliminado.`);
      await cargarModoEspejo();
    } catch (e) {
      ST.errorGuardrail = { mensaje: e.message, detalles: e.detalles || [] };
      ST.busyAction = "";
      renderUI();
    }
  }

  async function confirmarPublicacion() {
    if (!ST.plan) return;
    const nomEl = document.getElementById("fcgPubNombre");
    const motEl = document.getElementById("fcgPubMotivo");
    const nombreCorte = (nomEl ? nomEl.value : "").trim();
    const motivo = (motEl ? motEl.value : "").trim();
    ST.busyAction = "publicar";
    ST.errorGuardrail = null;
    renderUI();
    try {
      const res = await apiJson("/api/forecast/catastro/publicar", {
        method: "POST",
        body: JSON.stringify({
          plan: ST.plan,
          permitir_campania_operativa: false,
          nombre_corte: nombreCorte,
          motivo,
        }),
      });
      ST.modalPublicarAbierto = false;
      ST.dirty = false;
      toastMsg(`Corte «${res.corte?.nombre || "Generador"}» publicado con respaldo automático.`);
      if (typeof ForecastView !== "undefined" && typeof ForecastView.recargar === "function") {
        await ForecastView.recargar();
      }
      await inicializar();
    } catch (e) {
      ST.modalPublicarAbierto = false;
      ST.errorGuardrail = { mensaje: e.message, detalles: e.detalles || [] };
      toastMsg("No se publicó: revisa los guardrails.", "err");
    } finally {
      ST.busyAction = "";
      renderUI();
    }
  }

  function obtenerVariedadesDisponibles() {
    const set = new Set(["Nueva Variedad", "Sekoya Pop", "Sekoya Beauty", "Magica", "Apex", "Rocio", "Biloxi", "Atlas Blue"]);
    (ST.plan?.catastro || []).forEach((b) => {
      if (b.variedad) set.add(b.variedad);
    });
    (ST.baseDataRef?.param_enos || []).forEach((p) => {
      if (p.variedad && !p.variedad.includes("/") && p.variedad !== "Mix de Variedades") {
        set.add(p.variedad);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "es"));
  }

  function agregarEventoDesdeForm(form) {
    const fd = new FormData(form);
    const tipo = String(fd.get("tipo") || ST.formTipo).toUpperCase();
    const campania = String(fd.get("campania") || ST.plan.desde_campania || "29/30");
    const estado = String(fd.get("estado") || "aprobado");
    const nota = String(fd.get("nota") || "").trim();
    const evId = `ev-ui-${Date.now().toString(36)}`;
    const ev = { evento_id: evId, tipo, campania, estado, nota };

    if (tipo === "EXPANSION") {
      ev.fundo = String(fd.get("fundo") || "ACP").trim();
      ev.modulo = String(fd.get("modulo") || "").trim();
      ev.variedad = String(fd.get("variedad") || "Nueva Variedad").trim();
      ev.condicion = String(fd.get("condicion") || "Convencional");
      ev.ha = Number(fd.get("ha"));
      if (!ev.modulo || !Number.isFinite(ev.ha) || ev.ha <= 0) {
        toastMsg("Indica módulo y hectáreas válidas (> 0) para la expansión.", "err");
        return;
      }
    } else {
      ev.bloque_origen = String(fd.get("bloque_origen") || "").trim();
      if (!ev.bloque_origen) {
        toastMsg("Selecciona un bloque de origen del catastro.", "err");
        return;
      }
      if (tipo === "RECAMBIO") {
        const haRaw = String(fd.get("ha") || "").trim();
        if (haRaw) ev.ha = Number(haRaw);
        ev.variedad = String(fd.get("variedad") || "Nueva Variedad").trim();
        ev.condicion = String(fd.get("condicion") || "Convencional");
        ev.barbecho_campanias = Number(fd.get("barbecho_campanias") || 0);
      } else if (tipo === "CAMBIO_CONDICION") {
        ev.condicion = String(fd.get("condicion") || "Orgánico");
      } else if (tipo === "BARBECHO") {
        ev.barbecho_campanias = Number(fd.get("barbecho_campanias") || 1);
      } else if (tipo === "RETIRO") {
        const haRaw = String(fd.get("ha") || "").trim();
        if (haRaw) ev.ha = Number(haRaw);
      }
    }

    ST.plan.eventos = ST.plan.eventos || [];
    ST.plan.eventos.push(ev);
    ST.dirty = true;
    ST.mostrarFormEvento = false;
    ejecutarPrevisualizacion(false);
  }

  function badgeTipoHtml(tipo) {
    const map = {
      EXPANSION: { cls: "fcg-ev-exp", txt: "Expansión" },
      RECAMBIO: { cls: "fcg-ev-rec", txt: "Recambio" },
      CAMBIO_CONDICION: { cls: "fcg-ev-cond", txt: "Condición" },
      BARBECHO: { cls: "fcg-ev-barb", txt: "Barbecho" },
      RETIRO: { cls: "fcg-ev-ret", txt: "Retiro" },
    };
    const m = map[tipo] || { cls: "", txt: tipo };
    return `<span class="fcg-ev-badge ${m.cls}">${esc(m.txt)}</span>`;
  }

  function describirEvento(ev) {
    if (ev.tipo === "EXPANSION") {
      return `<strong>${esc(ev.fundo)} Mód ${esc(ev.modulo)}</strong> · ${esc(ev.variedad)} (${esc(ev.condicion)}) · <b>+${fmtDec(ev.ha, 2)} ha</b>`;
    }
    const partes = String(ev.bloque_origen || "").split("|");
    const lbl = partes.length >= 4 ? `${partes[0]} Mód ${partes[1]} · ${partes[2]} (${partes[3]})` : ev.bloque_origen;
    if (ev.tipo === "RECAMBIO") {
      const haTxt = ev.ha != null ? `${fmtDec(ev.ha, 2)} ha → ` : "Total → ";
      const barb = ev.barbecho_campanias ? ` · ${ev.barbecho_campanias}c barbecho` : "";
      return `<strong>${esc(lbl)}</strong> · ${haTxt}<b>${esc(ev.variedad)}</b> (${esc(ev.condicion)})${barb}`;
    }
    if (ev.tipo === "CAMBIO_CONDICION") {
      return `<strong>${esc(lbl)}</strong> → <b>${esc(ev.condicion)}</b>`;
    }
    if (ev.tipo === "BARBECHO") {
      return `<strong>${esc(lbl)}</strong> · ${ev.barbecho_campanias || 1} campaña(s) sin cosecha`;
    }
    if (ev.tipo === "RETIRO") {
      const haTxt = ev.ha != null ? `-${fmtDec(ev.ha, 2)} ha` : "Retiro total";
      return `<strong>${esc(lbl)}</strong> · <b>${haTxt}</b>`;
    }
    return esc(lbl);
  }

  function renderFormEventoHtml() {
    if (!ST.mostrarFormEvento || !ST.plan) return "";
    const tipo = ST.formTipo;
    const cat = ST.plan.catastro || [];
    const vars = obtenerVariedadesDisponibles();
    const campsOpts = CAMPANIAS_FUTURAS.filter(
      (c) => c >= (ST.plan.desde_campania || "28/29") && c <= (ST.plan.hasta_campania || "39/40")
    );
    const campDef = campsOpts[0] || "28/29";

    const bloqueOpts = cat
      .map(
        (b) =>
          `<option value="${esc(b.bloque_id)}">${esc(b.fundo)} Mód ${esc(b.modulo)} · ${esc(b.variedad)} (${esc(b.condicion)}) — ${fmtDec(b.ha, 1)} ha</option>`
      )
      .join("");
    const varOpts = vars.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");

    let camposTipo = "";
    if (tipo === "EXPANSION") {
      camposTipo = `
        <div class="fcg-fgrid">
          <label>Fundo
            <select name="fundo"><option value="ACP">ACP</option><option value="Qali">Qali</option></select>
          </label>
          <label>Módulo
            <input type="text" name="modulo" placeholder="Ej. 19" required />
          </label>
          <label>Variedad
            <select name="variedad">${varOpts}</select>
          </label>
          <label>Condición
            <select name="condicion"><option value="Convencional">Convencional</option><option value="Orgánico">Orgánico</option></select>
          </label>
          <label>Hectáreas (ha)
            <input type="number" name="ha" step="0.1" min="0.1" placeholder="Ej. 45.0" required />
          </label>
        </div>`;
    } else if (tipo === "RECAMBIO") {
      camposTipo = `
        <div class="fcg-fgrid">
          <label class="fcg-span2">Bloque origen
            <select name="bloque_origen">${bloqueOpts}</select>
          </label>
          <label>Variedad destino
            <select name="variedad">${varOpts}</select>
          </label>
          <label>Condición destino
            <select name="condicion"><option value="Convencional">Convencional</option><option value="Orgánico">Orgánico</option></select>
          </label>
          <label>Hectáreas (vacío = total)
            <input type="number" name="ha" step="0.1" min="0.1" placeholder="Todo el bloque" />
          </label>
          <label>Barbecho (camp.)
            <select name="barbecho_campanias"><option value="0">0 (inmediato)</option><option value="1">1 campaña</option><option value="2">2 campañas</option></select>
          </label>
        </div>`;
    } else if (tipo === "CAMBIO_CONDICION") {
      camposTipo = `
        <div class="fcg-fgrid">
          <label class="fcg-span2">Bloque origen
            <select name="bloque_origen">${bloqueOpts}</select>
          </label>
          <label>Nueva condición
            <select name="condicion"><option value="Orgánico">Orgánico</option><option value="Convencional">Convencional</option></select>
          </label>
        </div>`;
    } else if (tipo === "BARBECHO") {
      camposTipo = `
        <div class="fcg-fgrid">
          <label class="fcg-span2">Bloque origen
            <select name="bloque_origen">${bloqueOpts}</select>
          </label>
          <label>Duración (campañas)
            <select name="barbecho_campanias"><option value="1">1 campaña</option><option value="2">2 campañas</option><option value="3">3 campañas</option></select>
          </label>
        </div>`;
    } else if (tipo === "RETIRO") {
      camposTipo = `
        <div class="fcg-fgrid">
          <label class="fcg-span2">Bloque origen
            <select name="bloque_origen">${bloqueOpts}</select>
          </label>
          <label>Hectáreas (vacío = total)
            <input type="number" name="ha" step="0.1" min="0.1" placeholder="Retiro total" />
          </label>
        </div>`;
    }

    return `
      <form id="fcgNewEventForm" class="fcg-ev-form">
        <div class="fcg-ev-form-head">
          <strong>Nuevo evento de campo</strong>
          <button type="button" class="btn ghost fcg-btn-xs" data-fcg-act="closeForm">Cancelar</button>
        </div>
        <div class="fcg-fgrid">
          <label>Tipo de evento
            <select name="tipo" id="fcgFormTipo">
              ${TIPOS_EVENTO.map((t) => `<option value="${t.id}" ${t.id === tipo ? "selected" : ""}>${esc(t.label)}</option>`).join("")}
            </select>
          </label>
          <label>Campaña efectiva
            <select name="campania">
              ${campsOpts.map((c) => `<option value="${c}" ${c === campDef ? "selected" : ""}>${c}</option>`).join("")}
            </select>
          </label>
          <label>Estado (Guardrail G5)
            <select name="estado">
              <option value="aprobado">Aprobado (entra al cálculo)</option>
              <option value="propuesto">Propuesto (solo si se activa)</option>
            </select>
          </label>
        </div>
        ${camposTipo}
        <div class="fcg-ev-form-foot">
          <input type="text" name="nota" placeholder="Nota o sustento técnico (opcional)" maxlength="120" />
          <button type="submit" class="btn primary fcg-btn-sm">Agregar y previsualizar</button>
        </div>
      </form>
    `;
  }

  function renderTablaDerechaHtml() {
    if (ST.vistaDerecha === "catastro") {
      const q = ST.busquedaCat.trim().toLowerCase();
      const cat = (ST.plan?.catastro || []).filter((b) => {
        if (!q) return true;
        return `${b.fundo} ${b.modulo} ${b.variedad} ${b.condicion}`.toLowerCase().includes(q);
      });
      return `
        <div class="fcg-subsearch">
          <input type="search" id="fcgCatSearch" value="${esc(ST.busquedaCat)}" placeholder="Filtrar catastro por fundo, módulo o variedad…" aria-label="Filtrar catastro" />
          <span class="tag">${cat.length} bloques</span>
        </div>
        <div class="fc-table-wrap fcg-tbl-wrap">
          <table class="fcg-tbl">
            <thead>
              <tr>
                <th>Fundo</th><th>Mód.</th><th>Variedad</th><th>Condición</th>
                <th class="num">Ha</th><th class="num">Plt/ha</th><th class="num">Edad</th><th>Siembra</th>
              </tr>
            </thead>
            <tbody>
              ${cat
                .map(
                  (b) => `
                <tr>
                  <td>${esc(b.fundo)}</td>
                  <td>${esc(b.modulo)}</td>
                  <td><strong>${esc(b.variedad)}</strong></td>
                  <td>${esc(b.condicion)}</td>
                  <td class="num">${fmtDec(b.ha, 2)}</td>
                  <td class="num">${fmtDec(b.plantas_ha, 0)}</td>
                  <td class="num">${b.num_campania_base ?? "—"}</td>
                  <td class="num">${esc(b.fecha_siembra || "—")}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    }

    if (ST.vistaDerecha === "diff") {
      const diffs = (ST.preview?.filasDiff || []).filter((d) => d.estado !== "igual");
      if (!diffs.length) {
        return `<div class="fcg-empty">Sin diferencias de bloques frente al corte activo en el horizonte seleccionado.</div>`;
      }
      return `
        <div class="fc-table-wrap fcg-tbl-wrap">
          <table class="fcg-tbl">
            <thead>
              <tr>
                <th>Camp.</th><th>Estado</th><th>Fundo · Mód.</th><th>Variedad</th>
                <th class="num">Ha Base</th><th class="num">Ha Gen.</th><th class="num">Base (t)</th><th class="num">Gen. (t)</th><th class="num">Δ t</th>
              </tr>
            </thead>
            <tbody>
              ${diffs
                .slice(0, 80)
                .map((d) => {
                  const clsDelta = d.delta_t > 0.1 ? "fcg-pos" : d.delta_t < -0.1 ? "fcg-neg" : "";
                  return `
                  <tr>
                    <td class="num">${esc(d.campania)}</td>
                    <td><span class="fcg-diff-pill fcg-d-${esc(d.estado)}">${esc(d.estado)}</span></td>
                    <td>${esc(d.fundo)} Mód ${esc(d.modulo)}</td>
                    <td><strong>${esc(d.variedad)}</strong> <small>(${esc(d.condicion)})</small></td>
                    <td class="num">${fmtDec(d.ha_base, 1)}</td>
                    <td class="num">${fmtDec(d.ha_nuevo, 1)}</td>
                    <td class="num">${fmtDec(d.t_base, 1)}</td>
                    <td class="num">${fmtDec(d.t_nuevo, 1)}</td>
                    <td class="num ${clsDelta}"><strong>${fmtSigned(d.delta_t, 1)}</strong></td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
          ${diffs.length > 80 ? `<p class="fcg-more-note">Mostrando los 80 bloques con mayor impacto de ${diffs.length} cambios.</p>` : ""}
        </div>`;
    }

    // Por campaña (default)
    const rows = ST.preview?.porCampania || [];
    if (!rows.length) {
      return `<div class="fcg-empty">Pulsa <b>Previsualizar</b> para calcular la proyección plurianual por campaña.</div>`;
    }
    return `
      <div class="fc-table-wrap fcg-tbl-wrap">
        <table class="fcg-tbl">
          <thead>
            <tr>
              <th>Camp.</th><th class="num">Ha Base</th><th class="num">Ha Gen.</th><th class="num">Δ Ha</th>
              <th class="num">Base (t)</th><th class="num">Gen. (t)</th><th class="num">Δ t</th><th class="num">Δ %</th><th class="num">Wish List (t)</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                const clsD = r.delta_t > 1 ? "fcg-pos" : r.delta_t < -1 ? "fcg-neg" : "";
                return `
                <tr>
                  <td class="num"><strong>${esc(r.campania)}</strong></td>
                  <td class="num">${fmtDec(r.ha_base, 1)}</td>
                  <td class="num">${fmtDec(r.ha_generada, 1)}</td>
                  <td class="num">${fmtSigned(r.delta_ha, 2)}</td>
                  <td class="num">${fmtDec(r.t_base, 0)}</td>
                  <td class="num"><strong>${fmtDec(r.t_generada, 0)}</strong></td>
                  <td class="num ${clsD}">${fmtSigned(r.delta_t, 0)}</td>
                  <td class="num ${clsD}"><strong>${fmtSigned(r.delta_pct, 2, "%")}</strong></td>
                  <td class="num">${r.wl_t > 0 ? fmtDec(r.wl_t, 0) : "—"}</td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderChart() {
    const el = document.getElementById("fcGenChart");
    if (!el || typeof echarts === "undefined") return;
    const rows = ST.preview?.porCampania || [];
    if (!rows.length) return;

    if (_chart && _chartEl !== el) {
      _chart.dispose();
      _chart = null;
    }
    if (!_chart) {
      _chart = echarts.init(el);
      _chartEl = el;
    }

    const camps = rows.map((r) => r.campania);
    const baseT = rows.map((r) => Math.round(r.t_base));
    const genT = rows.map((r) => Math.round(r.t_generada));
    const wlT = rows.map((r) => (r.wl_t > 0 ? Math.round(r.wl_t) : null));
    const hasWl = wlT.some((v) => v != null);

    const series = [
      {
        name: "Corte Activo (Base)",
        type: "bar",
        barMaxWidth: 22,
        itemStyle: { color: "#b7ccc3", borderRadius: [4, 4, 0, 0] },
        data: baseT,
      },
      {
        name: "Proyección Generador",
        type: "bar",
        barMaxWidth: 22,
        itemStyle: { color: "#0b5a4b", borderRadius: [4, 4, 0, 0] },
        data: genT,
      },
    ];
    if (hasWl) {
      series.push({
        name: "Wish List Comercial",
        type: "line",
        smooth: false,
        symbolSize: 7,
        lineStyle: { color: "#c97a10", width: 2.5, type: "dashed" },
        itemStyle: { color: "#c97a10" },
        data: wlT,
      });
    }

    const esMovil = (el.clientWidth || window.innerWidth) < 460;

    _chart.setOption(
      {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          valueFormatter: (v) => (v == null ? "—" : `${Number(v).toLocaleString("en-US")} t`),
        },
        legend: {
          top: 0,
          left: esMovil ? 0 : undefined,
          right: esMovil ? undefined : 8,
          itemWidth: esMovil ? 14 : 20,
          itemGap: esMovil ? 8 : 12,
          textStyle: { fontSize: esMovil ? 10 : 11, color: "#2d4a40" },
        },
        grid: {
          left: esMovil ? 42 : 56,
          right: esMovil ? 10 : 18,
          top: esMovil ? 56 : 36,
          bottom: esMovil ? 38 : 28,
        },
        xAxis: {
          type: "category",
          data: camps,
          axisLabel: {
            color: "#355348",
            fontSize: esMovil ? 10 : 11,
            rotate: esMovil ? 35 : 0,
          },
        },
        yAxis: {
          type: "value",
          axisLabel: {
            color: "#4a665c",
            fontSize: 10.5,
            formatter: (v) => `${Math.round(v / 1000)}k`,
          },
          splitLine: { lineStyle: { color: "#e6efeb" } },
        },
        series,
      },
      true
    );
    setTimeout(() => _chart && _chart.resize(), 40);
  }

  function renderUI() {
    const root = document.getElementById("fcGeneradorRoot");
    if (!root) return;

    if (ST.loading && !ST.plan) {
      root.innerHTML = `<div class="card panel fcg-loading">Cargando catastro base y Modo Espejo desde Parquet…</div>`;
      return;
    }

    const plan = ST.plan;
    const cat = plan?.catastro || [];
    const evs = plan?.eventos || [];
    const totalHaCat = cat.reduce((s, b) => s + Number(b.ha || 0), 0);
    const evAprob = evs.filter((e) => (e.estado || "aprobado") === "aprobado").length;
    const evProp = evs.length - evAprob;

    const prevRes = ST.preview?.resumen;
    const brechaWl = ST.preview?.brechaWishList || [];
    const campsDeficit = brechaWl.filter((b) => b.brecha_t < -1).length;

    const busy = Boolean(ST.busyAction);
    const canDeletePlan = ST.selectedPlanId !== "__espejo__";

    // Filtrar eventos visibles
    const qEv = ST.busquedaEv.trim().toLowerCase();
    const evsVisibles = evs
      .map((ev, idx) => ({ ev, idx }))
      .filter(({ ev }) => {
        if (ST.filtroTipo !== "TODOS" && ev.tipo !== ST.filtroTipo) return false;
        if (!qEv) return true;
        const txt = `${ev.campania} ${ev.tipo} ${ev.fundo || ""} ${ev.modulo || ""} ${ev.variedad || ""} ${ev.bloque_origen || ""} ${ev.nota || ""}`.toLowerCase();
        return txt.includes(qEv);
      })
      .sort((a, b) => String(a.ev.campania).localeCompare(String(b.ev.campania)));

    const planOpts = [
      `<option value="__espejo__" ${ST.selectedPlanId === "__espejo__" ? "selected" : ""}>Modo Espejo · Auto desde Corte Activo</option>`,
      ...ST.planes.map(
        (p) =>
          `<option value="${esc(p.plan_id)}" ${ST.selectedPlanId === p.plan_id ? "selected" : ""}>${esc(p.nombre)} (${p.eventos?.length || 0} ev.)</option>`
      ),
    ].join("");

    const modalHtml = ST.modalPublicarAbierto
      ? `
      <div id="fcgPubModal" class="modal-overlay">
        <div class="modal-box fcg-pub-modal" role="dialog" aria-modal="true" aria-labelledby="fcgPubTitle">
          <div class="modal-head">
            <strong id="fcgPubTitle">Publicar proyección como nuevo Corte</strong>
          </div>
          <div class="modal-body fcg-pub-body">
            <p class="fcs-modal-safe">
              <strong>Guardrail G7 activo:</strong> Se creará un respaldo automático del corte actual antes de publicar. Las campañas protegidas (<b>26/27</b> y <b>27/28</b>) y el <b>Wish List Comercial</b> permanecen intactos.
            </p>
            <label class="fcg-pub-field">Nombre del corte oficial (si se deja vacío se guarda como automático)
              <input id="fcgPubNombre" type="text" maxlength="80" value="${esc((plan?.nombre || "Plan Catastro").slice(0, 60))}" placeholder="Ej. Oficial Recambio 28/29–39/40" />
            </label>
            <label class="fcg-pub-field">Motivo / sustento de la publicación
              <input id="fcgPubMotivo" type="text" maxlength="200" placeholder="Ej. Recambio varietal Mód 16–18 aprobado por Gerencia" />
            </label>
          </div>
          <div class="modal-foot fcs-modal-foot">
            <button type="button" class="btn ghost" data-fcg-act="closePub">Cancelar</button>
            <button type="button" class="btn primary" data-fcg-act="confirmPub" ${busy ? "disabled" : ""}>
              ${ST.busyAction === "publicar" ? "Publicando…" : "Confirmar publicación"}
            </button>
          </div>
        </div>
      </div>`
      : "";

    root.innerHTML = `
      <div class="fcg-shell">
        <!-- BARRA OPERATIVA DE PLAN Y HORIZONTE -->
        <div class="card panel fcg-bar">
          <div class="fcg-bar-top">
            <div class="fcg-bar-title">
              <span class="fcg-eyebrow">OPERATE MODE · MOTOR CANÓNICO PYTHON</span>
              <h2>Generador Plurianual desde Catastro</h2>
            </div>
            <div class="fcg-bar-actions">
              <button type="button" class="btn ghost fcg-btn-sm" data-fcg-act="espejo" ${busy ? "disabled" : ""} title="Reconstruir catastro y eventos desde el corte activo y medir fidelidad">
                ${ST.busyAction === "espejo" ? "Sincronizando…" : "Modo Espejo"}
              </button>
              <button type="button" class="btn ghost fcg-btn-sm" data-fcg-act="preview" ${busy ? "disabled" : ""}>
                ${ST.busyAction === "preview" ? "Calculando…" : "Previsualizar"}
              </button>
              <button type="button" class="btn primary fcg-btn-sm" data-fcg-act="openPub" ${busy || !ST.preview || ST.errorGuardrail ? "disabled" : ""}>
                Publicar como Corte
              </button>
            </div>
          </div>

          <div class="fcg-bar-controls">
            <label class="fcg-ctl fcg-ctl-plan">
              <span>Plan catastral</span>
              <select id="fcgPlanSelect" aria-label="Seleccionar plan catastral">${planOpts}</select>
            </label>
            <label class="fcg-ctl fcg-ctl-name">
              <span>Nombre del plan</span>
              <input id="fcgPlanNombre" type="text" maxlength="80" value="${esc(plan?.nombre || "")}" placeholder="Nombre para guardar plan" />
            </label>
            <label class="fcg-ctl fcg-ctl-sm">
              <span>Desde</span>
              <select id="fcgDesde" aria-label="Campaña de inicio">
                ${CAMPANIAS_FUTURAS.map((c) => `<option value="${c}" ${c === (plan?.desde_campania || "28/29") ? "selected" : ""}>${c}</option>`).join("")}
              </select>
            </label>
            <label class="fcg-ctl fcg-ctl-sm">
              <span>Hasta</span>
              <select id="fcgHasta" aria-label="Campaña final">
                ${CAMPANIAS_FUTURAS.map((c) => `<option value="${c}" ${c === (plan?.hasta_campania || "39/40") ? "selected" : ""}>${c}</option>`).join("")}
              </select>
            </label>
            <label class="fcg-check" title="Guardrail G5: por defecto los eventos en estado 'propuesto' se excluyen del cálculo">
              <input type="checkbox" id="fcgIncluirProp" ${plan?.incluir_propuestos ? "checked" : ""} />
              <span>Incluir propuestos (G5)</span>
            </label>
            <div class="fcg-plan-btns">
              <button type="button" class="btn ghost fcg-btn-sm" data-fcg-act="guardar" ${busy ? "disabled" : ""}>
                ${ST.busyAction === "guardar" ? "Guardando…" : "Guardar plan"}
              </button>
              ${
                canDeletePlan
                  ? `<button type="button" class="btn ghost fcg-btn-sm fcg-btn-danger" data-fcg-act="eliminar" ${busy ? "disabled" : ""}>Eliminar</button>`
                  : ""
              }
            </div>
          </div>
        </div>

        <!-- ALERTA DE GUARDRAILS (SI HAY ERROR 422) -->
        ${
          ST.errorGuardrail
            ? `
          <div class="fcg-guardrail-err" role="alert">
            <div class="fcg-gr-head">
              <strong>Validación bloqueada por Guardrail</strong>
              <button type="button" class="btn ghost fcg-btn-xs" data-fcg-act="clearErr">Cerrar</button>
            </div>
            <p>${esc(ST.errorGuardrail.mensaje)}</p>
            ${
              ST.errorGuardrail.detalles.length
                ? `<ul>${ST.errorGuardrail.detalles.slice(0, 8).map((d) => `<li>${esc(d)}</li>`).join("")}</ul>`
                : ""
            }
          </div>`
            : ""
        }

        <!-- KPIs DE ESTADO -->
        <div class="fcg-kpis">
          <div class="card kpi fcg-kpi">
            <small>Catastro base (${esc(plan?.campania_ancla || "27/28")})</small>
            <strong>${cat.length} bloques · ${fmtDec(totalHaCat, 1)} ha</strong>
            <span class="fc-kpi-sub">Ancla protegida · 26/27 y 27/28 intactas</span>
          </div>
          <div class="card kpi fcg-kpi">
            <small>Eventos de campo</small>
            <strong>${evAprob} aprob. ${evProp ? `· ${evProp} prop.` : ""}</strong>
            <span class="fc-kpi-sub">${plan?.incluir_propuestos ? "Incluyendo propuestos (G5)" : "Solo aprobados activos (G5)"}</span>
          </div>
          <div class="card kpi fcg-kpi">
            <small>Proyección (${esc(plan?.desde_campania || "28/29")}–${esc(plan?.hasta_campania || "39/40")})</small>
            <strong>${prevRes ? `${fmtDec(prevRes.t_generada_total, 0)} t` : "—"}</strong>
            <span class="fc-kpi-sub">${
              prevRes
                ? `Δ ${fmtSigned(prevRes.delta_t_total, 0, " t")} (${fmtSigned(prevRes.delta_pct_total, 2, "%")}) vs corte activo`
                : "Sin previsualizar"
            }</span>
          </div>
          <div class="card kpi fcg-kpi">
            <small>Guardrails &amp; Fidelidad Espejo</small>
            <strong>${ST.errorGuardrail ? "Revisar alerta" : "7/7 Guardrails OK"}</strong>
            <span class="fc-kpi-sub">${
              ST.espejoResumen
                ? `Espejo: ${fmtSigned(ST.espejoResumen.delta_pct_total, 2, "%")} · L1 ${fmtDec(ST.espejoResumen.error_semanal_l1_pct, 2)}%`
                : `${campsDeficit} camp. bajo Wish List`
            }</span>
          </div>
        </div>

        <!-- LAYOUT OPERATIVO EN 2 COLUMNAS -->
        <div class="fcg-grid">
          <!-- IZQUIERDA: TIMELINE DE EVENTOS DE CAMPO -->
          <div class="card panel fcg-col-ev">
            <div class="fcg-sec-head">
              <div>
                <h3>Eventos de Campo (${evsVisibles.length})</h3>
                <p class="fcg-sec-sub">Expansiones, recambios, cambios de condición, barbechos y retiros</p>
              </div>
              <button type="button" class="btn primary fcg-btn-sm" data-fcg-act="toggleForm">
                ${ST.mostrarFormEvento ? "Cerrar formulario" : "+ Nuevo evento"}
              </button>
            </div>

            ${renderFormEventoHtml()}

            <div class="fcg-ev-tools">
              <div class="fcg-chips" role="group" aria-label="Filtrar por tipo de evento">
                <button type="button" class="fcg-chip ${ST.filtroTipo === "TODOS" ? "on" : ""}" data-fcg-tipo="TODOS">Todos</button>
                ${TIPOS_EVENTO.map(
                  (t) =>
                    `<button type="button" class="fcg-chip ${ST.filtroTipo === t.id ? "on" : ""}" data-fcg-tipo="${t.id}">${esc(t.label)}</button>`
                ).join("")}
              </div>
              <input type="search" id="fcgEvSearch" value="${esc(ST.busquedaEv)}" placeholder="Buscar módulo, variedad o campaña…" aria-label="Buscar eventos" />
            </div>

            <div class="fcg-ev-list">
              ${
                evsVisibles.length
                  ? evsVisibles
                      .map(({ ev, idx }) => {
                        const esProp = (ev.estado || "aprobado") === "propuesto";
                        return `
                        <div class="fcg-ev-item ${esProp ? "is-prop" : ""}">
                          <div class="fcg-ev-main">
                            <div class="fcg-ev-meta">
                              <span class="fcg-ev-camp">${esc(ev.campania)}</span>
                              ${badgeTipoHtml(ev.tipo)}
                              ${esProp ? `<span class="fcg-prop-pill">Propuesto</span>` : ""}
                            </div>
                            <div class="fcg-ev-desc">${describirEvento(ev)}</div>
                            ${ev.nota ? `<small class="fcg-ev-nota">${esc(ev.nota)}</small>` : ""}
                          </div>
                          <div class="fcg-ev-acts">
                            <button type="button" class="btn ghost fcg-btn-xs" data-fcg-toggle-est="${idx}" title="Cambiar entre Aprobado y Propuesto (G5)">
                              ${esProp ? "Aprobar" : "Proponer"}
                            </button>
                            <button type="button" class="btn ghost fcg-btn-xs fcg-btn-danger" data-fcg-del-ev="${idx}" aria-label="Eliminar evento">✕</button>
                          </div>
                        </div>`;
                      })
                      .join("")
                  : `<div class="fcg-empty">No hay eventos que coincidan con el filtro actual.</div>`
              }
            </div>
          </div>

          <!-- DERECHA: IMPACTO ECHARTS + TABLAS DE INSPECCIÓN -->
          <div class="card panel fcg-col-viz">
            <div class="fcg-sec-head">
              <div>
                <h3>Impacto Proyectado vs Corte Activo</h3>
                <p class="fcg-sec-sub">Toneladas anuales · Wish List Comercial intacto (Guardrail G6)</p>
              </div>
              ${
                ST.dirty
                  ? `<span class="fcg-dirty-tag">Cambios sin guardar</span>`
                  : `<span class="tag">Sincronizado</span>`
              }
            </div>

            <div id="fcGenChart" class="fcg-chart"></div>

            <div class="fcg-subtabs" role="tablist" aria-label="Detalle del generador">
              <button type="button" class="fcg-stab ${ST.vistaDerecha === "campanias" ? "on" : ""}" role="tab" aria-selected="${ST.vistaDerecha === "campanias"}" data-fcg-vtab="campanias">
                Resumen por Campaña
              </button>
              <button type="button" class="fcg-stab ${ST.vistaDerecha === "diff" ? "on" : ""}" role="tab" aria-selected="${ST.vistaDerecha === "diff"}" data-fcg-vtab="diff">
                Diff de Bloques (${(ST.preview?.filasDiff || []).filter((d) => d.estado !== "igual").length})
              </button>
              <button type="button" class="fcg-stab ${ST.vistaDerecha === "catastro" ? "on" : ""}" role="tab" aria-selected="${ST.vistaDerecha === "catastro"}" data-fcg-vtab="catastro">
                Catastro Base (${cat.length})
              </button>
            </div>

            ${renderTablaDerechaHtml()}
          </div>
        </div>
      </div>
      ${modalHtml}
    `;

    wireEvents(root);
    renderChart();
  }

  function wireEvents(root) {
    if (!_wiredEsc) {
      _wiredEsc = true;
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && ST.modalPublicarAbierto) {
          ST.modalPublicarAbierto = false;
          renderUI();
        }
      });
    }

    root.querySelectorAll("[data-fcg-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.fcgAct;
        if (act === "espejo") cargarModoEspejo();
        else if (act === "preview") ejecutarPrevisualizacion(false);
        else if (act === "guardar") guardarPlanActual();
        else if (act === "eliminar") eliminarPlanActual();
        else if (act === "clearErr") {
          ST.errorGuardrail = null;
          renderUI();
        } else if (act === "toggleForm") {
          ST.mostrarFormEvento = !ST.mostrarFormEvento;
          renderUI();
        } else if (act === "closeForm") {
          ST.mostrarFormEvento = false;
          renderUI();
        } else if (act === "openPub") {
          ST.modalPublicarAbierto = true;
          renderUI();
        } else if (act === "closePub") {
          ST.modalPublicarAbierto = false;
          renderUI();
        } else if (act === "confirmPub") {
          confirmarPublicacion();
        }
      });
    });

    root.querySelector("#fcgPlanSelect")?.addEventListener("change", (e) => {
      const pid = e.target.value;
      if (pid === "__espejo__") {
        cargarModoEspejo();
        return;
      }
      const found = ST.planes.find((p) => p.plan_id === pid);
      if (found) {
        ST.selectedPlanId = pid;
        ST.plan = clonar(found);
        ST.dirty = false;
        ejecutarPrevisualizacion(false);
      }
    });

    root.querySelector("#fcgPlanNombre")?.addEventListener("input", (e) => {
      if (ST.plan) {
        ST.plan.nombre = e.target.value;
        ST.dirty = true;
      }
    });

    root.querySelector("#fcgDesde")?.addEventListener("change", (e) => {
      if (!ST.plan) return;
      ST.plan.desde_campania = e.target.value;
      if (ST.plan.hasta_campania < ST.plan.desde_campania) {
        ST.plan.hasta_campania = ST.plan.desde_campania;
      }
      ST.dirty = true;
      ejecutarPrevisualizacion(false);
    });

    root.querySelector("#fcgHasta")?.addEventListener("change", (e) => {
      if (!ST.plan) return;
      ST.plan.hasta_campania = e.target.value;
      if (ST.plan.desde_campania > ST.plan.hasta_campania) {
        ST.plan.desde_campania = ST.plan.hasta_campania;
      }
      ST.dirty = true;
      ejecutarPrevisualizacion(false);
    });

    root.querySelector("#fcgIncluirProp")?.addEventListener("change", (e) => {
      if (!ST.plan) return;
      ST.plan.incluir_propuestos = Boolean(e.target.checked);
      ST.dirty = true;
      ejecutarPrevisualizacion(false);
    });

    root.querySelector("#fcgFormTipo")?.addEventListener("change", (e) => {
      ST.formTipo = e.target.value;
      renderUI();
    });

    root.querySelector("#fcgNewEventForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      agregarEventoDesdeForm(e.target);
    });

    root.querySelectorAll("[data-fcg-tipo]").forEach((b) => {
      b.addEventListener("click", () => {
        ST.filtroTipo = b.dataset.fcgTipo;
        renderUI();
      });
    });

    root.querySelector("#fcgEvSearch")?.addEventListener("input", (e) => {
      ST.busquedaEv = e.target.value;
      renderUI();
      const inp = document.getElementById("fcgEvSearch");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    root.querySelector("#fcgCatSearch")?.addEventListener("input", (e) => {
      ST.busquedaCat = e.target.value;
      renderUI();
      const inp = document.getElementById("fcgCatSearch");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    root.querySelectorAll("[data-fcg-toggle-est]").forEach((b) => {
      b.addEventListener("click", () => {
        const idx = Number(b.dataset.fcgToggleEst);
        const ev = ST.plan?.eventos?.[idx];
        if (!ev) return;
        ev.estado = (ev.estado || "aprobado") === "propuesto" ? "aprobado" : "propuesto";
        ST.dirty = true;
        ejecutarPrevisualizacion(false);
      });
    });

    root.querySelectorAll("[data-fcg-del-ev]").forEach((b) => {
      b.addEventListener("click", () => {
        const idx = Number(b.dataset.fcgDelEv);
        if (!ST.plan?.eventos || idx < 0 || idx >= ST.plan.eventos.length) return;
        ST.plan.eventos.splice(idx, 1);
        ST.dirty = true;
        ejecutarPrevisualizacion(false);
      });
    });

    root.querySelectorAll("[data-fcg-vtab]").forEach((b) => {
      b.addEventListener("click", () => {
        ST.vistaDerecha = b.dataset.fcgVtab;
        renderUI();
      });
    });
  }

  function render(baseData) {
    if (baseData) ST.baseDataRef = baseData;
    if (!ST.initialized) {
      inicializar();
      return;
    }
    renderUI();
  }

  function resize() {
    if (_chart) {
      renderChart();
    }
  }

  return {
    render,
    resize,
    resetearPorCambioCorte,
  };
})();
