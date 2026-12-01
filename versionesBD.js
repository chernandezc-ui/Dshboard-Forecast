// VERSIONES Y CORTES DE LA BASE (parquet):
// - Panel en «Carga de Datos» para listar, guardar, renombrar, comparar, ver diferencias, restaurar y eliminar versiones.
// - Selector «Cortes» + toggle «Solo estos cortes» directamente en la barra de Escenarios para comparar dos o más cortes (p. ej. Corte Agosto en línea amarilla vs Corte Noviembre) sin mezclar escenarios.
//   GET /api/versiones · POST /api/versiones {nombre} · POST /api/versiones/<id>/renombrar {nombre}
//   GET /api/versiones/<id>/estandar · GET /api/versiones/<id>/diferencias · POST /api/versiones/<id>/restaurar · DELETE /api/versiones/<id>
const Versiones = (() => {
  const REF_COLOR = "#FFC000"; // línea amarilla oficial de referencia
  const COMPARE_COLORS = ["#0f6a57", "#2f6fed", "#b83280", "#d97706", "#0e9db8"];
  const TIPOS = {
    con_nombre: "corte",
    automatica: "automática",
    danada: "dañada",
  };

  const S = {
    estado: "inicio",
    lista: [],
    seleccionados: [], // ids de cortes seleccionados para comparar
    refId: null, // id del corte elegido como línea amarilla de referencia
    editorCorteId: null, // id del corte actualmente inspeccionado en el Editor de Ajustes
    soloCortes: false, // toggle «Solo estos cortes»
    abierto: false,
    ocupado: false,
    cache: new Map(), // id -> { rows, nombre }
    campVista: null, // campaña actualmente visible (si hay una sola)
  };

  async function pedir(url, opciones = {}) {
    const escribe = opciones.method && opciones.method !== "GET";
    const r = await fetch(url, {
      cache: "no-store",
      ...opciones,
      headers: escribe ? { "Content-Type": "application/json" } : undefined,
    });
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("json"))
      throw Object.assign(new Error("sin servidor"), { sinServidor: true });
    const o = await r.json();
    if (!r.ok)
      throw Object.assign(new Error(o.error || `Error ${r.status}`), {
        codigo: r.status,
      });
    return o;
  }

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
  const msg = (t) => {
    const el = $("versionesMsg");
    if (el) el.textContent = t || "";
  };
  const normTxt = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  // kg por campaña de lo que está cargado actualmente en memoria.
  function kgActuales() {
    const o = {};
    if (typeof rows !== "undefined" && Array.isArray(rows)) {
      rows.forEach((r) => {
        o[r.campaign] = (o[r.campaign] || 0) + (+r.kg || 0);
      });
    }
    return o;
  }

  // Detecta qué versión de la lista coincide con la base cargada actualmente.
  function actualId() {
    const hoy = kgActuales();
    const camps = ["26/27", "27/28"].filter((c) => c in hoy);
    if (!camps.length) return null;
    const match = S.lista.find(
      (v) =>
        !v.danada &&
        v.kg &&
        camps.every((c) => Math.abs((v.kg[c] || 0) - Math.round(hoy[c])) <= 2),
    );
    return match ? match.id : null;
  }

  // Color asignado a cada corte seleccionado: el de referencia lleva amarillo (#FFC000); los demás, paleta de alto contraste.
  function colorDe(id) {
    if (!S.seleccionados.includes(id)) return "#9fb3ac";
    if (id === S.refId) return REF_COLOR;
    const otros = S.seleccionados.filter((x) => x !== S.refId);
    const idx = otros.indexOf(id);
    return COMPARE_COLORS[Math.max(0, idx) % COMPARE_COLORS.length];
  }

  // Asegura que S.refId y S.editorCorteId sean válidos; prioriza «Agosto» cuando está seleccionado (línea amarilla).
  function asegurarRef() {
    if (!S.seleccionados.length) {
      S.refId = null;
      S.editorCorteId = null;
      S.soloCortes = false;
      return;
    }
    if (!S.refId || !S.seleccionados.includes(S.refId)) {
      const ago = S.seleccionados.find((id) => {
        const v = S.lista.find((x) => x.id === id);
        return v && normTxt(v.nombre).includes("agosto");
      });
      S.refId = ago || S.seleccionados[0];
    }
    if (!S.editorCorteId || !S.seleccionados.includes(S.editorCorteId)) {
      S.editorCorteId = S.refId;
    }
  }

  function kgTxt(kg) {
    const camps = Object.keys(kg || {}).sort();
    const vistas = camps.filter((c) => c === "26/27" || c === "27/28");
    return (vistas.length ? vistas : camps.slice(-2))
      .map((c) => `${c}: ${fmt(kg[c])} kg`)
      .join(" · ");
  }

  function tnCorto(kg) {
    if (kg == null) return "—";
    return `${fmt(Math.round(kg / 1000))} t`;
  }

  // Carga (y cachea en memoria) las filas armadas de una versión.
  async function asegurarDatos(id) {
    if (S.cache.has(id)) return S.cache.get(id);
    const v = S.lista.find((x) => x.id === id);
    const d = await pedir(`/api/versiones/${encodeURIComponent(id)}/estandar`);
    const entry = {
      id,
      nombre: v ? v.nombre : id,
      rows: DatosBD.armarPresupuesto(d).data.rows,
    };
    S.cache.set(id, entry);
    return entry;
  }

  const redibujar = () => {
    if (typeof scheduleRenderSim === "function") scheduleRenderSim();
    else if (typeof simCmpBarSync === "function") simCmpBarSync();
    if (typeof renderEditGrid === "function") renderEditGrid();
    if (typeof renderGanttEdit === "function") renderGanttEdit();
  };

  // ------------------------------------------------------------------ Drawer «Versiones de la base»
  function filaDrawer(v, actId) {
    const sel = S.seleccionados.includes(v.id);
    const isAct = v.id === actId;
    const isRef = sel && v.id === S.refId;
    const chips = [
      isAct ? '<span class="versiones-chip actual">actual</span>' : "",
      isRef ? '<span class="versiones-chip ref">línea amarilla</span>' : "",
      `<span class="versiones-chip">${TIPOS[v.tipo] || ""}</span>`,
    ]
      .filter(Boolean)
      .join(" ");
    const botones = v.danada
      ? ""
      : `<button type="button" class="btn ghost" data-acc="comparar">${sel ? "Quitar curva" : "Comparar"}</button>
      <button type="button" class="btn ghost" data-acc="dif">Ver diferencias</button>
      <button type="button" class="btn ghost" data-acc="renombrar">Renombrar</button>
      <button type="button" class="btn ghost" data-acc="restaurar">Restaurar</button>`;
    return `<li class="versiones-fila${sel ? " comparando" : ""}${v.danada ? " danada" : ""}" data-id="${escapeHtml(v.id)}">
      <div class="versiones-info">
        <div class="versiones-head">
          ${sel ? `<span class="versiones-dot" style="background:${colorDe(v.id)}"></span>` : ""}
          <strong>${escapeHtml(v.nombre)}</strong>
          ${chips}
        </div>
        <small>${v.danada ? "No se puede leer: elimínala." : `${cuando(v.creada)} · ${kgTxt(v.kg)}`}</small>
      </div>
      <div class="versiones-acciones">${botones}<button type="button" class="btn ghost" data-acc="eliminar">Eliminar</button></div>
    </li>`;
  }

  function renderDrawer() {
    const caja = $("versionesBd");
    if (!caja) return;
    caja.hidden = ["inicio", "file", "sin-servidor"].includes(S.estado);
    if (caja.hidden) return;
    const actId = actualId();
    $("versionesLista").innerHTML = S.lista.length
      ? S.lista.map((v) => filaDrawer(v, actId)).join("")
      : '<li class="versiones-vacia">Todavía no hay versiones guardadas.</li>';
    $("versionGuardar").disabled = S.ocupado;
    $("versionesLista")
      .querySelectorAll("button")
      .forEach((b) => (b.disabled = S.ocupado));
  }

  // ------------------------------------------------------------------ Barra «Cortes» + Toggle «Solo estos cortes»
  function nombreCorto(nombre) {
    return (
      String(nombre || "")
        .replace(/^corte\s+/i, "")
        .replace(/\s*[·(].*$/, "")
        .trim() || nombre
    );
  }

  function encontrarParAgostoNoviembre() {
    const validas = S.lista.filter((v) => !v.danada);
    const ago = validas.find((v) => normTxt(v.nombre).includes("agosto"));
    const nov = validas.find((v) => normTxt(v.nombre).includes("noviembre"));
    return ago && nov && ago.id !== nov.id ? { ago, nov } : null;
  }

  function renderBarra(camps) {
    const btn = $("verCortesBtn");
    const pop = $("verCortesPop");
    const dd = $("verCortesDd");
    const dots = $("verCortesDots");
    const txt = $("verCortesTxt");
    const cnt = $("verCortesCount");
    const soloInput = $("verSoloCortes");
    const soloWrap = $("verSoloCortesCtl");
    if (!btn || !pop) return;

    if (Array.isArray(camps)) {
      S.campVista = camps.length === 1 ? camps[0] : null;
    }
    const camp = S.campVista;
    const actId = actualId();

    // Resumen en el botón
    const elegidos = S.seleccionados
      .map((id) => S.lista.find((v) => v.id === id))
      .filter(Boolean);
    const ordenados = [...elegidos].sort((a, b) =>
      a.id === S.refId ? -1 : b.id === S.refId ? 1 : 0,
    );

    if (dots) {
      dots.innerHTML = ordenados
        .map(
          (v) =>
            `<span class="wish-dot" style="background:${colorDe(v.id)}"></span>`,
        )
        .join("");
    }
    if (txt) {
      if (!ordenados.length) txt.textContent = "Elegir cortes";
      else if (ordenados.length === 1) txt.textContent = ordenados[0].nombre;
      else if (ordenados.length === 2)
        txt.textContent = `${nombreCorto(ordenados[0].nombre)} vs ${nombreCorto(ordenados[1].nombre)}`;
      else txt.textContent = `${ordenados.length} cortes`;
    }
    if (cnt) {
      cnt.hidden = !ordenados.length;
      cnt.textContent = String(ordenados.length);
    }
    btn.classList.toggle("active", ordenados.length > 0);
    btn.setAttribute("aria-expanded", S.abierto ? "true" : "false");
    if (dd) dd.classList.toggle("open", S.abierto);

    if (soloInput && soloWrap) {
      soloInput.checked = S.soloCortes && ordenados.length > 0;
      soloWrap.classList.toggle("on", soloInput.checked);
    }

    // Contenido del popover
    pop.hidden = !S.abierto;
    if (!S.abierto) return;

    const validas = S.lista.filter((v) => !v.danada);
    const par = encontrarParAgostoNoviembre();
    const filasHtml = validas
      .map((v) => {
        const sel = S.seleccionados.includes(v.id);
        const isRef = sel && v.id === S.refId;
        const isAct = v.id === actId;
        const kgVal = camp && v.kg ? v.kg[camp] : null;
        const meta = camp
          ? `${camp}: ${kgVal != null ? `${fmt(kgVal)} kg (${tnCorto(kgVal)})` : "sin dato"}`
          : kgTxt(v.kg);
        return `<div class="ver-dd-item${sel ? " on" : ""}" data-id="${escapeHtml(v.id)}">
          <label class="ver-dd-check">
            <input type="checkbox" data-pop="toggle" ${sel ? "checked" : ""} aria-label="Incluir ${escapeHtml(v.nombre)}" />
            <span class="versiones-dot" style="background:${sel ? colorDe(v.id) : "#d5e1dc"}"></span>
          </label>
          <div class="ver-dd-main" data-pop="toggle">
            <div class="ver-dd-name">
              <span>${escapeHtml(v.nombre)}</span>
              ${isAct ? '<span class="versiones-chip actual">actual</span>' : ""}
            </div>
            <div class="ver-dd-meta">${escapeHtml(meta)}</div>
          </div>
          <div class="ver-dd-acts">
            ${
              sel
                ? `<button type="button" class="ver-mini-btn${isRef ? " ref-on" : ""}" data-pop="ref" title="Usar como línea amarilla de referencia" aria-pressed="${isRef ? "true" : "false"}">${isRef ? "★ Amarilla" : "★ Ref."}</button>`
                : ""
            }
            ${
              !isAct
                ? `<button type="button" class="ver-mini-btn" data-pop="dif" title="Ver tabla de diferencias bloque por bloque contra lo actual">Dif.</button>`
                : ""
            }
          </div>
        </div>`;
      })
      .join("");

    pop.innerHTML = `<div class="ver-dd-head">
        <strong>Cortes de presupuesto</strong>
        ${camp ? `<span class="ver-dd-camp">Campaña ${escapeHtml(camp)}</span>` : ""}
      </div>
      <div class="ver-dd-list">${filasHtml || '<div class="versiones-vacia" style="padding:8px">Sin cortes guardados.</div>'}</div>
      <div class="ver-dd-foot">
        ${par ? '<button type="button" class="ver-preset-btn" data-pop="preset-ago-nov">27/28: Agosto vs Noviembre</button>' : "<span></span>"}
        <button type="button" class="ver-clear-btn" data-pop="limpiar" ${ordenados.length ? "" : "disabled"}>Limpiar</button>
      </div>
      <p class="ver-dd-hint">Marca los cortes que quieras ver y activa <b>Solo estos cortes</b> para ocultar los demás escenarios. El corte marcado con <b>★ Amarilla</b> es la línea de referencia.</p>`;
  }

  function render() {
    renderDrawer();
    renderBarra();
  }

  // ------------------------------------------------------------------ Operaciones de versiones
  async function cargarLista() {
    S.lista = (await pedir("/api/versiones")).versiones;
    const validIds = new Set(S.lista.filter((v) => !v.danada).map((v) => v.id));
    S.seleccionados = S.seleccionados.filter((id) => validIds.has(id));
    for (const k of S.cache.keys()) {
      if (!validIds.has(k)) S.cache.delete(k);
    }
    asegurarRef();
  }

  async function operar(texto, hacer) {
    S.ocupado = true;
    msg(texto);
    renderDrawer();
    try {
      await hacer();
    } catch (e) {
      showToast(e.message, "err");
    } finally {
      S.ocupado = false;
      msg("");
      render();
    }
  }

  async function guardar() {
    const nombre = ($("versionNombre").value || "").trim();
    if (!nombre) return showToast("Escribe un nombre para la versión.", "warn");
    await operar("Guardando la versión…", async () => {
      await pedir("/api/versiones", {
        method: "POST",
        body: JSON.stringify({ nombre }),
      });
      $("versionNombre").value = "";
      await cargarLista();
      redibujar();
      showToast(`Corte «${nombre}» guardado.`, "ok");
    });
  }

  async function renombrar(id) {
    const v = S.lista.find((x) => x.id === id);
    if (!v) return;
    const nuevo = window.prompt("Nuevo nombre para este corte:", v.nombre);
    if (nuevo === null) return;
    const limpio = nuevo.trim();
    if (!limpio || limpio === v.nombre) return;
    await operar("Renombrando…", async () => {
      await pedir(`/api/versiones/${encodeURIComponent(id)}/renombrar`, {
        method: "POST",
        body: JSON.stringify({ nombre: limpio }),
      });
      if (S.cache.has(id)) S.cache.get(id).nombre = limpio;
      await cargarLista();
      redibujar();
      showToast(`Renombrado a «${limpio}».`, "ok");
    });
  }

  async function restaurar(id) {
    const v = S.lista.find((x) => x.id === id);
    if (!v || !confirmDiscardAdjustments()) return;
    const hoy = kgActuales();
    const lineas =
      Object.keys(v.kg)
        .sort()
        .filter((c) => c in hoy && Math.round(hoy[c]) !== v.kg[c])
        .map((c) => `${c}: ${fmt(hoy[c])} → ${fmt(v.kg[c])} kg`)
        .join("\n") || "Los kg de todas las campañas quedan igual.";
    if (
      !window.confirm(
        `¿Volver a «${v.nombre}»?\n\n${lineas}\n\nTu trabajo (escenarios, precios, curvas propias) no se toca. Antes se hace un respaldo.`,
      )
    )
      return;
    await operar("Restaurando…", async () => {
      await pedir(`/api/versiones/${encodeURIComponent(id)}/restaurar`, {
        method: "POST",
        body: "{}",
      });
      await DatosBD.recargar();
      if (typeof HistBD !== "undefined" && typeof HistBD.recargar === "function") {
        await HistBD.recargar().catch(() => {});
      }
      if (typeof PodasReal !== "undefined" && typeof PodasReal.cargar === "function") {
        await PodasReal.cargar(true).catch(() => {});
      }
      if (typeof ForecastPuente !== "undefined" && typeof ForecastPuente.invalidar === "function") {
        ForecastPuente.invalidar();
      }
      await cargarLista();
      redibujar();
      showToast(`Datos vueltos a «${v.nombre}».`, "ok");
    });
  }

  async function eliminar(id) {
    const v = S.lista.find((x) => x.id === id);
    if (!v || !window.confirm(`¿Eliminar «${v.nombre}»? No se puede deshacer.`)) return;
    await operar("Eliminando…", async () => {
      await pedir(`/api/versiones/${encodeURIComponent(id)}`, {
        method: "DELETE",
        body: "{}",
      });
      S.cache.delete(id);
      await cargarLista();
      redibujar();
      showToast(`Corte «${v.nombre}» eliminado.`, "ok");
    });
  }

  // Activa o desactiva un corte dentro de la comparación
  async function toggleCorte(id, activarSoloSiPar = false) {
    const v = S.lista.find((x) => x.id === id && !x.danada);
    if (!v) return;
    const idx = S.seleccionados.indexOf(id);
    if (idx >= 0) {
      S.seleccionados.splice(idx, 1);
      asegurarRef();
      render();
      return redibujar();
    }
    await operar(`Leyendo «${v.nombre}»…`, async () => {
      await asegurarDatos(id);
      if (!S.seleccionados.includes(id)) S.seleccionados.push(id);
      // Si se agrega Corte Agosto, sugerirlo automáticamente como línea amarilla
      if (normTxt(v.nombre).includes("agosto")) S.refId = id;
      asegurarRef();
      if (activarSoloSiPar && S.seleccionados.length >= 2) S.soloCortes = true;
      redibujar();
    });
  }

  async function comparar(id) {
    await toggleCorte(id, false);
  }

  function elegirRef(id) {
    if (!S.seleccionados.includes(id)) return;
    S.refId = id;
    render();
    redibujar();
  }

  async function presetAgostoNoviembre() {
    const par = encontrarParAgostoNoviembre();
    if (!par) return;
    await operar("Cargando 27/28: Corte Agosto vs Corte Noviembre…", async () => {
      await Promise.all([asegurarDatos(par.ago.id), asegurarDatos(par.nov.id)]);
      // Cambiar automáticamente el filtro de Campaña a 27/28 para comparar los cortes de 27/28
      if (typeof getFilterValue === "function") {
        const sel = getFilterValue("campaign");
        if (sel && !(sel.size === 1 && sel.has("27/28"))) {
          sel.clear();
          sel.add("27/28");
          if (typeof refreshFilters === "function") refreshFilters();
        }
      }
      S.campVista = "27/28";
      S.seleccionados = [par.ago.id, par.nov.id];
      S.refId = par.ago.id; // Agosto 27/28 = línea amarilla
      S.editorCorteId = par.ago.id;
      S.soloCortes = true;
      S.abierto = false;
      redibujar();
      showToast(
        "Campaña 27/28 · Corte Agosto (línea amarilla) vs Corte Noviembre (solo estos cortes).",
        "ok",
      );
    });
  }

  function limpiarComparacion() {
    S.seleccionados = [];
    S.refId = null;
    S.soloCortes = false;
    S.abierto = false;
    render();
    redibujar();
  }

  // ------------------------------------------------------------------ Series para los gráficos de Escenarios
  function disponible() {
    return S.estado === "ok" && S.lista.some((v) => !v.danada);
  }

  function tieneSeleccion() {
    return S.seleccionados.length > 0;
  }

  function soloCortesActivo(camps) {
    if (!S.soloCortes || !S.seleccionados.length) return false;
    if (Array.isArray(camps) && camps.length !== 1) return false;
    return S.seleccionados.some((id) => S.cache.has(id));
  }

  // Calcula la curva semanal de cada corte seleccionado (referencia primero) aplicando los filtros activos.
  function curvasSeleccionadas() {
    const ordenados = [...S.seleccionados]
      .filter((id) => S.cache.has(id))
      .sort((a, b) => (a === S.refId ? -1 : b === S.refId ? 1 : 0));
    const suma = (rs) => simCurveSum(rs, baseCurve);
    return ordenados.map((id) => {
      const entry = S.cache.get(id);
      const v = S.lista.find((x) => x.id === id);
      const arr = suma(filterRows(entry.rows, ESCENARIO_FILTER_FIELDS));
      const total = arr.reduce((s, x) => s + x, 0);
      return {
        id,
        nombre: v ? v.nombre : entry.nombre,
        arr,
        total,
        color: colorDe(id),
        isRef: id === S.refId,
      };
    });
  }

  function etiquetaCorte(item, refTotal) {
    if (item.isRef || refTotal == null) {
      return `${item.nombre} · ${fmt(item.total)} kg${item.isRef ? " (ref.)" : ""}`;
    }
    const delta = item.total - refTotal;
    const pct = refTotal > 0 ? (100 * delta) / refTotal : null;
    const sgn = delta > 0 ? "+" : delta < 0 ? "−" : "";
    const pctTxt = pct == null ? "" : ` · ${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
    return `${item.nombre} · ${fmt(item.total)} kg (${sgn}${fmt(Math.abs(delta))}${pctTxt})`;
  }

  // Series para vista «Curva semanal» (line):
  // - En modo «Solo estos cortes»: líneas sólidas de alto contraste (referencia en amarillo #FFC000, comparados en verde/azul).
  // - En modo normal (superpuesto): líneas punteadas para los cortes seleccionados que difieran de la base actual.
  function seriesLinea(camps, rot, markPeak = false) {
    if (!S.seleccionados.length || !Array.isArray(camps) || camps.length !== 1)
      return [];
    const items = curvasSeleccionadas();
    if (!items.length) return [];

    if (S.soloCortes) {
      const refItem = items.find((x) => x.isRef) || items[0];
      const rotData = items.map((it) => rot(it.arr));
      const peakIdxs = rotData.map((d) => {
        let best = -1,
          bestV = -Infinity;
        for (let i = 0; i < d.length; i++) {
          const v = Number(d[i]);
          if (Number.isFinite(v) && v > bestV) {
            bestV = v;
            best = i;
          }
        }
        return best;
      });
      return items.map((it, idx) => {
        // Evita superposición de rótulos «Pico» cuando dos cortes alcanzan su pico en semanas cercanas
        let peakAlign = null,
          peakOffset = null;
        if (markPeak && items.length >= 2 && peakIdxs[idx] >= 0) {
          const near = peakIdxs.findIndex(
            (p, j) => j !== idx && p >= 0 && Math.abs(p - peakIdxs[idx]) <= 6,
          );
          if (near >= 0) {
            const esIzq =
              peakIdxs[idx] < peakIdxs[near] ||
              (peakIdxs[idx] === peakIdxs[near] && idx < near);
            peakAlign = esIzq ? "right" : "left";
            peakOffset = esIzq ? [-8, -2] : [8, 2];
          }
        }
        return {
          name: etiquetaCorte(it, items.length > 1 ? refItem.total : null),
          data: rotData[idx],
          width: it.isRef ? 3 : 2.75,
          markers: false,
          color: it.color,
          z: it.isRef ? 3 : 4 + idx,
          markPeak: !!markPeak,
          ...(peakAlign ? { peakAlign, peakOffset } : {}),
        };
      });
    }

    // Modo superpuesto: se compara contra la curva base actualmente dibujada
    const actualTotal = simCurveSum(filteredRows(), baseCurve).reduce(
      (s, x) => s + x,
      0,
    );
    const actId = actualId();
    return items
      .filter((it) => it.id !== actId || items.length > 1)
      .map((it, idx) => {
        const delta = it.total - actualTotal;
        const sgn = delta > 0 ? "+" : delta < 0 ? "−" : "";
        return {
          name: `${it.nombre} · ${fmt(it.total)} kg (${sgn}${fmt(Math.abs(delta))} vs actual)`,
          data: rot(it.arr),
          width: 2.5,
          markers: false,
          color: it.isRef ? "#d49b00" : it.color,
          dash: "dot",
          z: 2 + idx,
        };
      });
  }

  // Series para vista «Por mes» y «Diferencia por mes» cuando «Solo estos cortes» está activo.
  function seriesMes(camps, rot, byMonth, diffMode = false) {
    if (!soloCortesActivo(camps)) return null;
    const items = curvasSeleccionadas();
    if (!items.length) return null;
    const refItem = items.find((x) => x.isRef) || items[0];
    const refMes = byMonth(rot(refItem.arr));

    if (!diffMode) {
      return {
        refName: refItem.nombre,
        series: items.map((it) => ({
          name: etiquetaCorte(it, items.length > 1 ? refItem.total : null),
          data: byMonth(rot(it.arr)),
          color: it.color,
          barMaxWidth: 28,
        })),
      };
    }

    const abs = {};
    const series = items
      .filter((it) => it.id !== refItem.id)
      .map((it) => {
        const vals = byMonth(rot(it.arr));
        abs[it.nombre] = vals;
        return {
          name: it.nombre,
          data: vals.map((v, i) => v - refMes[i]),
          color: it.color,
          barMaxWidth: 28,
        };
      });
    return { refName: refItem.nombre, refMes, abs, series };
  }

  // Series para vista «Diferencia semanal» cuando «Solo estos cortes» está activo.
  function seriesDif(camps, rot) {
    if (!soloCortesActivo(camps)) return null;
    const items = curvasSeleccionadas();
    if (!items.length) return null;
    const refItem = items.find((x) => x.isRef) || items[0];
    const series = items
      .filter((it) => it.id !== refItem.id)
      .map((it, idx) => ({
        name: `${it.nombre} vs ${refItem.nombre}`,
        data: rot(it.arr.map((v, i) => v - refItem.arr[i])),
        color: it.color,
        z: 2 + idx,
      }));
    return { refName: refItem.nombre, series };
  }

  // Construye un mapa de ajustes de poda (rowKey -> { targetPrune, targetPruneEnd }) desde las filas de un corte, para que gantt.js pinte sus barras nativamente.
  function overridesGanttDe(corteRows) {
    const out = {};
    if (!Array.isArray(corteRows) || typeof rowKey !== "function") return out;
    corteRows.forEach((r) => {
      if (r.base_prune != null) {
        out[rowKey(r)] = {
          targetPrune: r.base_prune,
          ...(r._pruneEnd != null ? { targetPruneEnd: r._pruneEnd } : {}),
        };
      }
    });
    return out;
  }

  // Contexto unificado de cortes seleccionados para Editor de Ajustes y Gantt de poda.
  function contextoCortes(camps) {
    if (!S.seleccionados.length) return null;
    if (Array.isArray(camps) && camps.length !== 1) return null;
    const ordenados = [...S.seleccionados]
      .filter((id) => S.cache.has(id))
      .sort((a, b) => (a === S.refId ? -1 : b === S.refId ? 1 : 0));
    if (!ordenados.length) return null;
    const camp = Array.isArray(camps) && camps.length === 1 ? camps[0] : S.campVista;
    const actId = actualId();
    const todos = ordenados.map((id) => {
      const entry = S.cache.get(id);
      const v = S.lista.find((x) => x.id === id);
      const kgCamp = camp && v && v.kg ? v.kg[camp] : null;
      return {
        id,
        nombre: v ? v.nombre : entry.nombre,
        color: colorDe(id),
        isRef: id === S.refId,
        esActual: id === actId,
        kgCamp,
        rows: entry.rows,
        overrides: overridesGanttDe(entry.rows),
      };
    });
    const ref = todos.find((x) => x.isRef) || todos[0];
    const comparados = todos.filter((x) => x.id !== ref.id);
    const editorCorte = todos.find((x) => x.id === S.editorCorteId) || ref;
    return {
      solo: soloCortesActivo(camps),
      camp,
      ref,
      comparados,
      todos,
      editorCorte,
    };
  }

  // Series adicionales de cortes para el Gantt cuando «Solo estos cortes» está apagado (modo superpuesto).
  function seriesGanttOverlay(camps) {
    if (!S.seleccionados.length || S.soloCortes) return [];
    const ctx = contextoCortes(camps);
    if (!ctx) return [];
    return ctx.todos
      .filter((c) => !c.esActual)
      .map((c) => ({
        id: `__corte__:${c.id}`,
        name: c.nombre,
        color: c.isRef ? "#d49b00" : c.color,
        overrides: c.overrides,
      }));
  }

  function elegirCorteEditor(id) {
    if (!S.seleccionados.includes(id)) return;
    S.editorCorteId = id;
    if (typeof renderEditGrid === "function") renderEditGrid();
  }

  function salirSoloCortes() {
    if (!S.soloCortes) return;
    S.soloCortes = false;
    render();
    redibujar();
  }

  // Compatibilidad con el antiguo nombre singular
  function serieLinea(camps, rot) {
    const arr = seriesLinea(camps, rot, false);
    return arr.length ? arr[0] : null;
  }

  // ------------------------------------------------------------------ Modal «Ver diferencias»
  let _dif = null;
  let _tabla = null;
  const signo = (n) => (n > 0 ? "+" : n < 0 ? "−" : "");
  const kgFmt = (c) => fmt(c.getValue());
  const haFmt = (c) =>
    c.getValue() == null ? "" : Number(c.getValue()).toFixed(1);
  const COLUMNAS_DIF = [
    { title: "Campaña", field: "campania", width: 105 },
    { title: "Empresa", field: "fundo", width: 90 },
    { title: "Módulo", field: "modulo", width: 90 },
    { title: "Variedad", field: "variedad", minWidth: 160 },
    { title: "Estado", field: "estado", width: 85 },
    { title: "kg corte", field: "kg_version", hozAlign: "right", width: 110, formatter: kgFmt },
    { title: "kg actual", field: "kg_actual", hozAlign: "right", width: 110, formatter: kgFmt },
    {
      title: "Cambio kg",
      field: "delta",
      hozAlign: "right",
      width: 115,
      formatter: (c) => signo(c.getValue()) + fmt(Math.abs(c.getValue())),
    },
    { title: "Poda corte", field: "poda_version", hozAlign: "right", width: 112 },
    { title: "Poda act.", field: "poda_actual", hozAlign: "right", width: 105 },
    { title: "ha corte", field: "ha_version", hozAlign: "right", width: 90, formatter: haFmt },
    { title: "ha act.", field: "ha_actual", hozAlign: "right", width: 90, formatter: haFmt },
  ];

  function abrirDiferencias() {
    $("vdTitle").textContent = `Diferencias: «${_dif.nombre}» contra lo actual`;
    const filasRes = Object.keys(_dif.resumen)
      .map((c) => {
        const r = _dif.resumen[c];
        return `<tr><td>${escapeHtml(c)}</td><td>${fmt(r.version)}</td><td>${fmt(r.actual)}</td><td>${signo(r.delta)}${fmt(Math.abs(r.delta))}</td></tr>`;
      })
      .join("");
    $("vdResumen").innerHTML = `<table class="versiones-res"><thead><tr><th>Campaña</th><th>Corte (kg)</th><th>Actual (kg)</th><th>Cambio (kg)</th></tr></thead><tbody>${filasRes}</tbody></table>
      <p class="drawer-note">Cambio = actual menos corte. «nuevo» = está ahora y no estaba en el corte; «quitado» = estaba y ya no está. Los bloques iguales no salen.</p>`;
    $("versionesDifModal").hidden = false;
    if (_tabla) _tabla.destroy();
    _tabla = new Tabulator("#vdTabla", {
      data: _dif.filas,
      layout: "fitColumns",
      height: "45vh",
      placeholder: "No hay diferencias: el corte y lo actual son iguales.",
      initialSort: [{ column: "delta", dir: "asc" }],
      columns: COLUMNAS_DIF,
    });
  }

  async function verDiferencias(id) {
    const v = S.lista.find((x) => x.id === id);
    await operar("Calculando las diferencias…", async () => {
      const d = await pedir(`/api/versiones/${encodeURIComponent(id)}/diferencias`);
      _dif = { nombre: v ? v.nombre : id, ...d };
      S.abierto = false;
      renderBarra();
      abrirDiferencias();
    });
  }

  async function exportarDiferencias() {
    if (!_dif) return;
    const book = new XlBook({ title: "Diferencias de corte" });
    const sh = book.addSheet("Diferencias");
    sh.set(1, 1, `Diferencias: «${_dif.nombre}» contra lo actual (cambio = actual − corte)`, XL.title);
    xlTable(sh, 3, 1, {
      headers: ["Campaña", "Empresa", "Módulo", "Variedad", "Condición", "Estado", "kg corte", "kg actual", "Cambio kg", "Poda corte", "Poda actual", "ha corte", "ha actual"],
      rows: _dif.filas.map((f) => [f.campania, f.fundo, f.modulo, f.variedad, f.condicion, f.estado, f.kg_version, f.kg_actual, f.delta, f.poda_version, f.poda_actual, f.ha_version, f.ha_actual]),
      formats: ["text", "text", "text", "text", "text", "text", "int", "int", "int", "int", "int", "dec1", "dec1"],
    });
    await book.download(`Diferencias_${_dif.nombre.replace(/[^\w-]+/g, "_")}.xlsx`);
  }

  // ------------------------------------------------------------------ Eventos
  const ACCIONES = { comparar, dif: verDiferencias, renombrar, restaurar, eliminar };

  function wire() {
    $("versionGuardar")?.addEventListener("click", guardar);
    $("vdCerrar")?.addEventListener("click", () => {
      $("versionesDifModal").hidden = true;
    });
    $("vdExcel")?.addEventListener("click", exportarDiferencias);
    $("versionNombre")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") guardar();
    });
    $("versionesLista")?.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-acc]");
      const li = e.target.closest("li[data-id]");
      if (b && li && ACCIONES[b.dataset.acc]) ACCIONES[b.dataset.acc](li.dataset.id);
    });
    $("openDataDrawer")?.addEventListener("click", () => {
      if (S.estado === "ok")
        cargarLista()
          .then(render)
          .catch(() => {});
    });

    // Barra «Cortes»
    $("verCortesBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      S.abierto = !S.abierto;
      renderBarra();
    });
    $("verCortesPop")?.addEventListener("click", (e) => {
      const actEl = e.target.closest("[data-pop]");
      if (!actEl) return;
      const act = actEl.dataset.pop;
      if (act === "preset-ago-nov") return presetAgostoNoviembre();
      if (act === "limpiar") return limpiarComparacion();
      const item = e.target.closest(".ver-dd-item[data-id]");
      if (!item) return;
      const id = item.dataset.id;
      if (act === "toggle") {
        // Evitar doble disparo cuando el clic viene de la etiqueta que envuelve el checkbox
        if (actEl.tagName === "INPUT") toggleCorte(id, false);
        else if (actEl.classList.contains("ver-dd-main")) toggleCorte(id, false);
      } else if (act === "ref") {
        elegirRef(id);
      } else if (act === "dif") {
        verDiferencias(id);
      }
    });
    $("verSoloCortes")?.addEventListener("change", (e) => {
      S.soloCortes = !!e.target.checked && S.seleccionados.length > 0;
      renderBarra();
      redibujar();
    });
    // Acciones desde el banner del Editor de Ajustes y la barra del Gantt de poda
    const onCorteBannerClick = (e) => {
      const edBtn = e.target.closest("[data-ver-editor]");
      if (edBtn) return elegirCorteEditor(edBtn.dataset.verEditor);
      const difBtn = e.target.closest("[data-ver-dif]");
      if (difBtn) return verDiferencias(difBtn.dataset.verDif);
      if (e.target.closest("[data-ver-salir]")) return salirSoloCortes();
    };
    $("gridViewBanner")?.addEventListener("click", onCorteBannerClick);
    $("gEditScenPick")?.addEventListener("click", onCorteBannerClick);
    document.addEventListener("click", (e) => {
      if (S.abierto && !e.target.closest("#verCortesDd")) {
        S.abierto = false;
        renderBarra();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && S.abierto) {
        S.abierto = false;
        renderBarra();
        $("verCortesBtn")?.focus();
      }
    });
  }

  async function init() {
    if (location.protocol === "file:") {
      S.estado = "file";
      return render();
    }
    try {
      await cargarLista();
      S.estado = "ok";
    } catch (e) {
      S.estado = e.sinServidor ? "sin-servidor" : "error";
      console.warn("Versiones de la base no disponibles:", e.message);
    }
    render();
    if (typeof simCmpBarSync === "function") simCmpBarSync();
  }

  return {
    init: () => {
      wire();
      return init();
    },
    estado: () => ({ ...S, cache: undefined }),
    kgActuales,
    disponible,
    tieneSeleccion,
    soloCortesActivo,
    serieLinea,
    seriesLinea,
    seriesMes,
    seriesDif,
    contextoCortes,
    seriesGanttOverlay,
    elegirCorteEditor,
    salirSoloCortes,
    verDiferencias,
    sincronizarBarra: renderBarra,
    presetAgostoNoviembre,
    limpiarComparacion,
  };
})();

Versiones.init();
