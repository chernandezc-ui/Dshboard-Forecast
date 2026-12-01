// HISTÓRICO DESDE UNA BASE SQLITE DE UNA CARPETA LOCAL
// El servidor local (servidor.py, el de iniciar_servidor.bat) lee los .db de una carpeta (por defecto BD/) y le entrega a la página el histórico de cosecha:
//   GET /api/bd/lista        → los .db de la carpeta y qué trae cada uno
//   GET /api/bd/historico    → state.history y state.historyProductivity de un .db (por defecto, el más reciente)
// Además, si el servidor ya cargó el BI en su base (datos/dashboard.db, la carga de cargar_datos.py), esa base aparece primero en la lista como «dashboard.db» (/api/datos/historico) y es la que se
// elige por defecto; las demás siguen disponibles en el selector. Al abrir la página se lee solo, sin subir nada. Se admiten dos tipos de .db: el del BI de cosecha (UNA tabla `cosecha`, un registro por día y válvula;
// docs/herramientas/bi_cosecha_a_sqlite.py) y la «instantánea» que guardaba la propia página (tabla app_payload).
// Reglas de cuándo se lee solo:
//   · no hay histórico en el navegador → se lee la base;
//   · el histórico del navegador ya viene de una base y esa base cambió (otro archivo, otra fecha u otro tamaño) → se vuelve a leer;
//   · el navegador guarda un histórico de un archivo subido a mano en una versión anterior → NO se pisa: la barra lo avisa y deja «Usar la BD» (ya no hay subida de archivos de histórico).
// Sin servidor (la página abierta con doble clic, o con `python -m http.server`) no hay API: la barra no aparece y no se puede leer el histórico.
// Depende de app.js (state, persistHistory, loadPersistedHistory, renderHistory, norm, breederLabel, engineerForModule), que se carga antes.
const HistBD = (() => {
  const KEY = "acp_dashboard_histbd_v1"; // { pick: nombre del .db que se leyó, sig: huella de esa base, elegida: la que la persona escogió en el selector (si escogió alguna) }
  const PREFIX = "BD · "; // el nombre con que se guarda el histórico leído de una base (persistHistory)
  const S = {
    estado: "inicio",
    lista: null,
    pick: null,
    error: "",
    cargada: null,
  };

  const guardado = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "null") || {};
    } catch (_) {
      return {};
    }
  };
  const guardar = (o) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(o));
    } catch (_) {
      /* solo se pierde la comodidad */
    }
  };
  const sigOf = (a) => `${a.nombre}|${a.modificado}|${a.bytes}`;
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
  const validos = () =>
    S.lista ? S.lista.archivos.filter((a) => a.valido) : [];

  async function getJson(url) {
    const r = await fetch(url, { cache: "no-store" });
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("json"))
      throw Object.assign(new Error("sin servidor"), { sinServidor: true }); // un servidor estático devuelve HTML o 404: no hay API
    const o = await r.json();
    if (!r.ok) throw new Error(o.error || `Error ${r.status}`);
    return o;
  }

  // El histórico con la forma que espera la página (la misma que armaba el lector de archivo ya retirado, docs/archivados/historico_antiguo): textos recortados, breeder con su etiqueta e ingeniero por módulo.
  const fila = (r) => ({
    company: norm(r.company) || "ACP",
    campaign: r.campaign,
    module: norm(r.module),
    variety: norm(r.variety),
    licenciatario: breederLabel(r.licenciatario) || "",
    condition: norm(r.condition) || "",
    sector: norm(r.sector) || null,
    week: Number(r.week),
    kg: Number(r.kg),
    engineer: engineerForModule(norm(r.module)),
  });
  const prodFila = (p) => ({
    company: norm(p.company) || "ACP",
    campaign: p.campaign,
    module: norm(p.module),
    variety: norm(p.variety),
    licenciatario: breederLabel(p.licenciatario) || "",
    condition: norm(p.condition) || "",
    sector: norm(p.sector) || null,
    kg: Number(p.kg),
    t_ha: p.t_ha == null ? null : Number(p.t_ha),
    kg_plant: p.kg_plant == null ? null : Number(p.kg_plant),
  });

  async function cargar(a, { aviso = true } = {}) {
    S.estado = "cargando";
    S.pick = a.nombre;
    render();
    try {
      const d = await getJson(
        a.tipo === "datos"
          ? "/api/datos/historico"
          : "/api/bd/historico?archivo=" + encodeURIComponent(a.nombre),
      );
      const rows = d.filas
        .map(fila)
        .filter(
          (r) => r.variety && Number.isFinite(r.week) && Number.isFinite(r.kg),
        );
      if (!rows.length) throw new Error("La base no trae filas de histórico.");
      state.history = rows;
      state.historyProductivity = d.productividad.map(prodFila);
      state.activeCampaigns = new Set();
      persistHistory(PREFIX + d.archivo.nombre);
      guardar({ ...guardado(), pick: d.archivo.nombre, sig: sigOf(d.archivo) });
      S.cargada = d.archivo;
      S.estado = "ok";
      S.error = "";
      renderHistory();
      if (typeof reportHistoryUnmatched === "function")
        reportHistoryUnmatched();
      if (typeof scheduleRenderSim === "function") scheduleRenderSim(); // Escenarios usa el histórico (curva de ejecución real, sectores)
      const camps = uniq(rows.map((r) => r.campaign));
      const st = $("histStatus");
      if (st) {
        st.className = "status ok";
        st.textContent = `Histórico leído de la base «${d.archivo.nombre}» (carpeta local): ${fmt(rows.length)} filas · ${camps.length} campaña(s).`;
      }
      if (aviso)
        showToast(
          `Histórico leído de la base «${d.archivo.nombre}»: ${fmt(rows.length)} filas, ${camps.length} campañas.`,
          "ok",
        );
    } catch (e) {
      S.estado = "error";
      S.error = e.message;
      if (aviso) showToast("No se pudo leer la base: " + e.message, "err");
    }
    render();
  }

  async function iniciar({ forzar = false } = {}) {
    if (location.protocol === "file:") {
      S.estado = "file";
      render();
      return;
    }
    try {
      S.lista = await getJson("/api/bd/lista");
      const c = await getJson("/api/datos/estado").then(
        (e) => e.ultima_carga,
        () => null,
      ); // el BI ya cargado en la base del servidor (firma estable: la fecha de la carga, no la del archivo)
      if (c && c.tablas && c.tablas.cosecha_semana) {
        S.lista.archivos.unshift({
          nombre: "dashboard.db",
          tipo: "datos",
          valido: true,
          modificado: c.cargado,
          bytes: c.tablas.cosecha_semana,
          filas: c.tablas.cosecha_semana,
          campanias: c.historico_campanias,
          origen: c.bi,
        });
      }
    } catch (e) {
      S.estado = e.sinServidor ? "sin-servidor" : "error";
      S.error = e.message;
      render();
      return;
    }
    const v = validos();
    if (!v.length) {
      S.estado = "sin-bd";
      render();
      return;
    }
    const g = guardado();
    const a =
      v.find((x) => x.nombre === S.pick) ||
      v.find((x) => x.nombre === g.elegida) ||
      v[0];
    S.pick = a.nombre;
    const p = loadPersistedHistory();
    const deBD = !!(p && String(p.fileName || "").startsWith(PREFIX));
    if (forzar || !state.history.length || (deBD && g.sig !== sigOf(a))) {
      await cargar(a);
      return;
    }
    S.cargada = a;
    S.estado = deBD ? "ok" : "manual";
    render();
  }

  function render() {
    const bar = $("histBd");
    if (!bar) return;
    const oculto = ["file", "sin-servidor", "inicio"].includes(S.estado);
    bar.hidden = oculto;
    if (oculto) return;
    const v = validos();
    const a = S.cargada;
    const p = loadPersistedHistory();
    let txt = "",
      cls = "ok",
      btn = "Recargar";
    if (S.estado === "cargando") {
      txt = "Leyendo la base…";
      cls = "warn";
    } else if (S.estado === "error") {
      txt = `No se pudo leer la base: ${S.error}`;
      cls = "err";
    } else if (S.estado === "sin-bd") {
      txt = `No hay una base con histórico en la carpeta «${S.lista ? S.lista.carpeta : ""}». Copia un .db ahí y pulsa Recargar.`;
      cls = "warn";
    } else if (S.estado === "manual") {
      txt = `El histórico de esta página viene del archivo «${(p && p.fileName) || "subido a mano"}». La carpeta tiene la base «${S.pick}» (${cuando(a.modificado)}).`;
      cls = "warn";
      btn = "Usar la BD";
    } else {
      const camps =
        a.campanias && a.campanias.length
          ? ` · ${a.campanias[0]} a ${a.campanias[a.campanias.length - 1]}`
          : "";
      txt = `Histórico leído de la base «${a.nombre}»: ${fmt(a.filas)} filas${camps} · base del ${cuando(a.modificado)}. Se vuelve a leer sola cuando la base cambia.`;
    }
    bar.className = "hist-bd " + cls;
    $("histBdTxt").textContent = txt;
    const sel = $("histBdSel");
    sel.hidden = v.length < 2;
    sel.innerHTML = v
      .map(
        (x) =>
          `<option value="${escapeHtml(x.nombre)}"${x.nombre === S.pick ? " selected" : ""}>${escapeHtml(x.nombre)} · ${cuando(x.modificado)}</option>`,
      )
      .join("");
    const b = $("histBdBtn");
    b.textContent = btn;
    b.disabled = S.estado === "cargando";
  }

  function wire() {
    $("histBdBtn")?.addEventListener("click", async () => {
      if (S.estado === "manual") {
        const a = validos().find((x) => x.nombre === S.pick);
        if (a) await cargar(a);
        return;
      }
      await iniciar({ forzar: true });
    });
    $("histBdSel")?.addEventListener("change", async (e) => {
      const a = validos().find((x) => x.nombre === e.target.value);
      if (a) {
        guardar({ ...guardado(), elegida: a.nombre });
        await cargar(a);
      }
    });
    // Al entrar a Histórico se vuelve a pintar la barra (el histórico guardado pudo ser de un archivo subido a mano en una versión anterior).
    document.querySelectorAll('[data-page="history"]').forEach((b) =>
      b.addEventListener("click", () => {
        if (S.estado === "ok" && S.cargada) {
          const p = loadPersistedHistory();
          if (p && !String(p.fileName || "").startsWith(PREFIX))
            S.estado = "manual";
        } else if (S.estado === "manual") {
          const p = loadPersistedHistory();
          if (p && String(p.fileName || "").startsWith(PREFIX)) S.estado = "ok";
        }
        render();
      }),
    );
  }

  return {
    init: () => {
      wire();
      return iniciar();
    },
    recargar: () => iniciar({ forzar: true }),
    estado: () => ({ ...S }),
  };
})();

HistBD.init();
