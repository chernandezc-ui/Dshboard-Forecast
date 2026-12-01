// TRABAJO DE LA PERSONA EN LA BASE DEL SERVIDOR (escenarios, precios del Wish List, curvas propias, tipo de año y escenario elegido como presupuesto)
// Con servidor.py, los escenarios guardados, los precios, las curvas propias, el tipo de año y el escenario elegido como presupuesto también viven en datos/dashboard.db (GET/PUT /api/trabajo, trabajo_bd.py). El navegador sigue guardando
// su copia (IndexedDB / localStorage) y la página funciona igual sin servidor: la base es el respaldo compartido, no un requisito.
//  - TrabajoBD.sincronizar(): se llama UNA vez al arrancar, antes de app.js (ver el cargador de index.html). Nunca lanza error ni demora más de unos segundos.
//      Escenarios: manda la base; si este navegador tiene escenarios que la base no conoce (y que no borraste desde otro navegador) o una versión más reciente de
//      alguno, se suben (el id del escenario no cambia nunca). Un escenario que ya estaba en la base y ya no está = lo borraste en otro navegador: se quita aquí.
//      Precios, curvas propias, tipo de año y escenario base: se reemplazan enteros y gana lo editado más recientemente (cada uno con su fecha: savedAt de los precios; las otras,
//      las claves *_at_v1 que este módulo escribe al guardar). Los elementos de esas listas no tienen id, así que no se mezclan uno a uno como los escenarios.
//  - TrabajoBD.guardarEscenarios(lista) / guardarPrecios(precios, savedAt) / guardarCurvas(lista) / guardarTiposAnio(mapa): las llaman persistScenarios (escenario.js),
//      saveWishPricesNow (wishlist.js), persistCurves (app.js) y podaYearSet (matrizPoda.js);
//      envían a la base con un pequeño retraso (varios cambios seguidos = un solo envío) y también al cerrar la pestaña. Si el envío falla, el navegador conserva su copia
//      y se avisa una vez; el siguiente cambio vuelve a intentarlo.
// Sin servidor (doble clic o servidor estático), o con una base de otra versión, no hace nada.
const TrabajoBD = (() => {
  const URL = "/api/trabajo";
  const SCEN_KEY = "acp_dashboard_scenarios_v1",
    PRICES_KEY = "acp_dashboard_prices_v1";
  const SEEN_KEY = "acp_dashboard_trabajo_visto_v1"; // ids de los escenarios que la base ya conoció (para distinguir «nuevo aquí» de «borrado en otro navegador»)
  const CURVES_KEY = "acp_dashboard_curves_v1",
    YEARS_KEY = "acp_dashboard_yeartypes_v1"; // la misma clave que usan app.js (BigStore) y matrizPoda.js (localStorage)
  const CURVES_AT = "acp_dashboard_curves_at_v1",
    YEARS_AT = "acp_dashboard_yeartypes_at_v1"; // cuándo (ms) se editaron por última vez en este navegador
  const BASE_KEY = "acp_dashboard_basescen_v1",
    BASE_AT = "acp_dashboard_basescen_at_v1"; // escenario elegido como «Presupuesto» (la estrella; escenario.js) y cuándo se eligió
  const PRICE_KEYS = ["convencional", "organico"];
  const DELAY_MS = 300;
  let activo = false,
    enVuelo = false,
    timer = 0,
    avisado = false,
    ultimoError = "";
  let pendiente = {};

  const leerJSON = (texto, porDefecto) => {
    try {
      const v = JSON.parse(texto);
      return v == null ? porDefecto : v;
    } catch {
      return porDefecto;
    }
  };
  const lsGet = (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  const lsSet = (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sin espacio o bloqueado: no es grave */
    }
  };
  const ids = (lista) => lista.map((s) => s.id);
  const normPrecios = (p) => {
    const o = {};
    PRICE_KEYS.forEach((k) => {
      const a = p && Array.isArray(p[k]) ? p[k].slice(0, 52) : [];
      while (a.length < 52) a.push(null);
      o[k] = a;
    });
    return o;
  };
  const hayPrecio = (p) =>
    PRICE_KEYS.some((k) => (p?.[k] || []).some((v) => v != null));
  const hayAlgo = (c) =>
    !!(
      c &&
      (c.escenarios ||
        c.precios ||
        c.curvas ||
        c.tiposAnio ||
        "escenarioBase" in c)
    ); // escenarioBase puede ser '' (= volver al Excel)
  const lsDel = (k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* noop */
    }
  };
  // ¿Qué hacer con una cosa que se reemplaza entera? Gana lo editado más recientemente; la base sin escritura previa recibe lo local (si hay algo).
  const quienGana = (hayLocal, localAt, baseAt) =>
    baseAt == null
      ? hayLocal
        ? "subir"
        : "nada"
      : localAt > baseAt
        ? "subir"
        : localAt < baseAt
          ? "bajar"
          : "nada";

  async function pedir(opciones, ms) {
    const ctl = new AbortController(),
      t = setTimeout(() => ctl.abort(), ms);
    try {
      return await fetch(URL, {
        ...opciones,
        signal: ctl.signal,
        cache: "no-store",
      });
    } finally {
      clearTimeout(t);
    }
  }

  // Manda a la base lo pendiente (o `forzado`); en una sola petición. true si quedó guardado.
  async function enviar(forzado, keepalive = false) {
    const cuerpo = forzado || pendiente;
    if (!forzado) pendiente = {};
    if (!hayAlgo(cuerpo)) return true;
    try {
      const r = await pedir(
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cuerpo),
          keepalive,
        },
        8000,
      );
      if (!r.ok) {
        const msg =
          (await r.json().catch(() => ({}))).error || `HTTP ${r.status}`;
        const err = new Error(msg);
        err.status = r.status;
        throw err;
      }
      if (cuerpo.escenarios)
        lsSet(SEEN_KEY, JSON.stringify(ids(cuerpo.escenarios)));
      ultimoError = "";
      avisado = false;
      return true;
    } catch (e) {
      ultimoError = String(e.message || e);
      // No reencolar indefinidamente rechazos de validación 4xx (evita veneno eterno HTTP 400)
      const esRechazoCliente =
        e.status === 400 || e.status === 413 || e.status === 422;
      if (!forzado && !esRechazoCliente)
        pendiente = { ...cuerpo, ...pendiente }; // lo que no salió por red/5xx se reintenta con el siguiente cambio
      console.warn(
        "No se pudo guardar el trabajo en la base del servidor:",
        ultimoError,
      );
      if (!avisado && typeof showToast === "function") {
        avisado = true;
        showToast(
          esRechazoCliente
            ? `El servidor rechazó el guardado (${ultimoError}). Revisa los datos importados.`
            : "No se pudo guardar en la base del servidor; tus cambios siguen en este navegador. Se reintenta con el próximo cambio.",
          "err",
        );
      }
      return false;
    }
  }

  async function vaciar(keepalive = false) {
    if (enVuelo && !keepalive) return;
    if (keepalive && enVuelo) {
      return enviar(null, true);
    }
    enVuelo = true;
    try {
      await enviar(null, keepalive);
    } finally {
      enVuelo = false;
    }
    if (hayAlgo(pendiente)) programar();
  }
  function programar() {
    clearTimeout(timer);
    timer = setTimeout(vaciar, DELAY_MS);
  }

  return {
    // Al arrancar: deja el navegador y la base de acuerdo (ver arriba). Devuelve un resumen para las pruebas.
    async sincronizar() {
      let t;
      try {
        const r = await pedir({}, 4000);
        if (!r.ok) return { activo: false };
        t = await r.json();
      } catch {
        return { activo: false };
      } // sin servidor, o servidor viejo sin esta ruta
      if (!t || !t.disponible) return { activo: false, motivo: t && t.motivo };
      const subir = {},
        resumen = { activo: true, escenarios: 0, nuevosEnBase: 0, quitados: 0 };
      // Escenarios
      const locales = leerJSON(BigStore.getItem(SCEN_KEY), []);
      const delServidor = Array.isArray(t.escenarios) ? t.escenarios : [];
      const conocidos = new Set(
        t.escenariosActualizado == null ? [] : leerJSON(lsGet(SEEN_KEY), []),
      ); // base sin escritura previa: todo lo local es nuevo
      const localPorId = new Map(
        Array.isArray(locales)
          ? locales.filter((s) => s && s.id).map((s) => [s.id, s])
          : [],
      );
      const enBase = new Set(ids(delServidor));
      let cambioLocal = false;
      const fusion = delServidor.map((s) => {
        const l = localPorId.get(s.id);
        if (l && (l.updatedAt || 0) > (s.updatedAt || 0)) {
          cambioLocal = true;
          return l;
        } // aquí se editó y no llegó a la base
        return s;
      });
      localPorId.forEach((l, id) => {
        if (!enBase.has(id) && !conocidos.has(id)) {
          fusion.push(l);
          cambioLocal = true;
          resumen.nuevosEnBase++;
        }
      });
      resumen.quitados = [...localPorId.keys()].filter(
        (id) => !enBase.has(id) && conocidos.has(id),
      ).length;
      if (cambioLocal) subir.escenarios = fusion;
      if (cambioLocal || JSON.stringify(fusion) !== JSON.stringify(locales))
        BigStore.setItem(SCEN_KEY, JSON.stringify(fusion));
      if (!cambioLocal) lsSet(SEEN_KEY, JSON.stringify(ids(fusion)));
      resumen.escenarios = fusion.length;
      // Precios: gana el más reciente
      const lp = leerJSON(lsGet(PRICES_KEY), null);
      const sUpd = t.preciosActualizado;
      if (
        lp &&
        hayPrecio(lp.prices) &&
        (sUpd == null || (lp.savedAt || 0) > sUpd)
      ) {
        subir.precios = normPrecios(lp.prices);
        subir.preciosActualizado = lp.savedAt || Date.now();
      } else if (sUpd != null && !(lp && (lp.savedAt || 0) >= sUpd)) {
        lsSet(
          PRICES_KEY,
          JSON.stringify({
            version: 1,
            savedAt: sUpd,
            prices: normPrecios(t.precios),
          }),
        );
      }
      // Curvas propias
      const lc = leerJSON(BigStore.getItem(CURVES_KEY), []),
        lcAt = Number(lsGet(CURVES_AT)) || 0;
      const accC = quienGana(
        Array.isArray(lc) && lc.length > 0,
        lcAt,
        t.curvasActualizado,
      );
      if (accC === "subir") {
        subir.curvas = lc;
        subir.curvasActualizado = lcAt || Date.now();
        lsSet(CURVES_AT, String(subir.curvasActualizado));
      } else if (accC === "bajar") {
        BigStore.setItem(CURVES_KEY, JSON.stringify(t.curvas || []));
        lsSet(CURVES_AT, String(t.curvasActualizado));
      }
      resumen.curvas = accC;
      // Tipo de año por campaña (lo lee matrizPoda.js al cargar el script: si cambia aquí, se vuelve a leer)
      const ly = leerJSON(lsGet(YEARS_KEY), {}),
        lyAt = Number(lsGet(YEARS_AT)) || 0;
      const accY = quienGana(
        Object.keys(ly || {}).length > 0,
        lyAt,
        t.tiposAnioActualizado,
      );
      if (accY === "subir") {
        subir.tiposAnio = ly;
        subir.tiposAnioActualizado = lyAt || Date.now();
        lsSet(YEARS_AT, String(subir.tiposAnioActualizado));
      } else if (accY === "bajar") {
        lsSet(YEARS_KEY, JSON.stringify(t.tiposAnio || {}));
        lsSet(YEARS_AT, String(t.tiposAnioActualizado));
        if (typeof podaYearsReload === "function") podaYearsReload();
      }
      resumen.tiposAnio = accY;
      // Escenario elegido como presupuesto (la estrella): lo lee escenario.js (loadBaseScenario) al arrancar, después de esto
      const lb = lsGet(BASE_KEY) || "",
        lbAt = Number(lsGet(BASE_AT)) || 0;
      const accB = quienGana(!!lb, lbAt, t.escenarioBaseActualizado);
      if (accB === "subir") {
        subir.escenarioBase = lb;
        subir.escenarioBaseActualizado = lbAt || Date.now();
        lsSet(BASE_AT, String(subir.escenarioBaseActualizado));
      } else if (accB === "bajar") {
        if (t.escenarioBase) lsSet(BASE_KEY, t.escenarioBase);
        else lsDel(BASE_KEY);
        lsSet(BASE_AT, String(t.escenarioBaseActualizado));
      }
      resumen.escenarioBase = accB;
      activo = true;
      if (hayAlgo(subir)) resumen.subido = await enviar(subir);
      return resumen;
    },
    guardarEscenarios(lista) {
      if (!activo) return;
      pendiente.escenarios = lista;
      programar();
    },
    guardarPrecios(precios, savedAt) {
      if (!activo) return;
      pendiente.precios = normPrecios(precios);
      pendiente.preciosActualizado = savedAt || Date.now();
      programar();
    },
    // Las curvas y el tipo de año llevan su fecha de edición aunque no haya servidor: así, si luego lo hay, se sabe cuál copia es la más reciente.
    guardarCurvas(lista) {
      const ahora = Date.now();
      lsSet(CURVES_AT, String(ahora));
      if (!activo) return;
      pendiente.curvas = lista;
      pendiente.curvasActualizado = ahora;
      programar();
    },
    guardarTiposAnio(mapa) {
      const ahora = Date.now();
      lsSet(YEARS_AT, String(ahora));
      if (!activo) return;
      pendiente.tiposAnio = mapa;
      pendiente.tiposAnioActualizado = ahora;
      programar();
    },
    guardarEscenarioBase(id) {
      const ahora = Date.now();
      lsSet(BASE_AT, String(ahora));
      if (!activo) return;
      pendiente.escenarioBase = id || "";
      pendiente.escenarioBaseActualizado = ahora;
      programar();
    },
    estado: () => ({
      activo,
      enVuelo,
      pendiente: Object.keys(pendiente),
      ultimoError,
    }),
    // Para las pruebas y para cerrar la pestaña: envía ahora lo que haya pendiente.
    async vaciarYa(keepalive = false) {
      clearTimeout(timer);
      while (enVuelo && !keepalive) await new Promise((r) => setTimeout(r, 20));
      return vaciar(keepalive);
    },
  };
})();

// Al cerrar o ocultar la pestaña se manda lo que esté pendiente (keepalive deja terminar la petición); si no cabe o falla, el navegador conserva su copia.
window.addEventListener("pagehide", () => {
  const e = TrabajoBD.estado();
  if (e.activo && e.pendiente.length) TrabajoBD.vaciarYa(true);
});
