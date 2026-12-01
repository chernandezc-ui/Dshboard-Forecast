// ALMACÉN DE DATOS GRANDES (IndexedDB)
// localStorage tiene un tope fijo por navegador (5 a 10 MB) que ninguna página puede subir: el presupuesto, el histórico de cosecha, la copia del Excel, los
// escenarios y la matriz de poda no cabían juntos. Esas claves viven ahora en IndexedDB (cientos de MB), con la misma forma de uso que localStorage
// (getItem / setItem / removeItem, con texto): se lee todo a memoria al arrancar y cada cambio se escribe en segundo plano.
//  - BigStore.ready: promesa que se cumple cuando ya se leyó todo; app.js se carga recién entonces (ver index.html).
//  - Migración: lo que ya estaba guardado en localStorage con esas claves se pasa solo a IndexedDB la primera vez y se borra de localStorage.
//  - Si IndexedDB no está disponible (navegación privada de algunos navegadores), todo sigue en localStorage como antes.
//  - BigStore.usage(): { bigBytes, localBytes } aproximado, en bytes (texto UTF-16 ≈ 2 bytes por carácter).
// Las demás claves (preferencias chicas, tipo de año, precios, fechas de siembra…) se quedan en localStorage.
const BigStore = (() => {
  const DB_NAME = "acp_dashboard_db",
    STORE = "kv";
  const KEYS = new Set([
    "acp_dashboard_budget_v1",
    "acp_dashboard_budget_src_v1",
    "acp_dashboard_hist_v1",
    "acp_dashboard_exceldetail_v1",
    "acp_dashboard_podamatrix_v1",
    "acp_dashboard_scenarios_v1",
    "acp_dashboard_curves_v1",
  ]);
  const mem = new Map();
  let db = null;

  const idb = () =>
    new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("sin IndexedDB"));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE))
          req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(req.error || new Error("no se pudo abrir IndexedDB"));
      req.onblocked = () => reject(new Error("IndexedDB bloqueada"));
    });
  const tx = (mode, fn) =>
    new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = () =>
        resolve(out && out.result !== undefined ? out.result : undefined);
      t.onerror = t.onabort = () =>
        reject(t.error || new Error("falló la escritura"));
    });

  const ready = (async () => {
    try {
      db = await idb();
      navigator.storage?.persist?.(); // pide que el navegador no borre estos datos si le falta espacio
      await new Promise((resolve, reject) => {
        const t = db.transaction(STORE, "readonly");
        const cur = t.objectStore(STORE).openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) {
            mem.set(c.key, c.value);
            c.continue();
          }
        };
        t.oncomplete = resolve;
        t.onerror = () => reject(t.error);
      });
      // Migración desde localStorage (una sola vez por clave)
      for (const k of KEYS) {
        let v = null;
        try {
          v = localStorage.getItem(k);
        } catch {
          /* sin acceso */
        }
        if (v == null) continue;
        if (!mem.has(k)) {
          mem.set(k, v);
          await tx("readwrite", (s) => s.put(v, k));
        }
        try {
          localStorage.removeItem(k);
        } catch {
          /* noop */
        }
      }
    } catch (e) {
      console.warn(
        "IndexedDB no disponible: los datos grandes se guardan en localStorage.",
        e,
      );
      db = null;
    }
  })();

  const big = (k) => !!db && KEYS.has(k);
  return {
    ready,
    isBig: big,
    getItem(k) {
      if (big(k)) return mem.has(k) ? mem.get(k) : null;
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    setItem(k, v) {
      if (!big(k)) {
        localStorage.setItem(k, v);
        return;
      } // puede lanzar si no cabe, como siempre
      mem.set(k, v);
      tx("readwrite", (s) => s.put(v, k)).catch((e) => {
        console.warn("No se pudo guardar en IndexedDB:", k, e);
        if (typeof showToast === "function")
          showToast(
            "No se pudo guardar en el navegador (¿disco lleno o base bloqueada?). Lo que cambies ahora se perdería al recargar: exporta tu trabajo.",
            "err",
          );
      });
    },
    removeItem(k) {
      if (!big(k)) {
        try {
          localStorage.removeItem(k);
        } catch {
          /* noop */
        }
        return;
      }
      mem.delete(k);
      tx("readwrite", (s) => s.delete(k)).catch(() => {
        /* noop */
      });
    },
    // Borra todo lo guardado (datos grandes y claves acp_dashboard_* de localStorage): para pruebas o «empezar de cero».
    async clearAll() {
      mem.clear();
      if (db) {
        try {
          await tx("readwrite", (s) => s.clear());
        } catch {
          /* noop */
        }
      }
      try {
        Object.keys(localStorage)
          .filter((k) => k.startsWith("acp_dashboard_"))
          .forEach((k) => localStorage.removeItem(k));
      } catch {
        /* noop */
      }
    },
    usage() {
      let bigBytes = 0,
        localBytes = 0;
      mem.forEach((v, k) => {
        bigBytes += 2 * (String(v).length + k.length);
      });
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          localBytes += 2 * (k.length + (localStorage.getItem(k) || "").length);
        }
      } catch {
        /* noop */
      }
      return { bigBytes, localBytes };
    },
  };
})();
