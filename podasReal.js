// PODA REAL — el histórico de podas (.parquet que lee servidor.py en /api/podas; solo la serie «Real») para el Gantt de poda.
// Cada registro: { company, campaign 'AA/BB', module, variety, sector, year (anio_poda), week (sem_poda) }. Un bloque (campaña + módulo + variedad) puede traer varios registros
// (p. ej. los lotes 1 y 2 de un sector de QALI): una sola semana si coinciden, o un rango de la primera a la última poda (cronológicas, con su año) si no. Dos usos en el Gantt (gantt.js):
//  - ajustes(): para los bloques del presupuesto que tienen poda real en esa campaña, un «escenario» de solo comparar ({ rowKey: { targetPrune, targetPruneEnd } }): filas «↳ Poda real».
//  - filas(): los bloques que el presupuesto no tiene en esa campaña (campañas anteriores, módulos que ya no están), con el mismo formato que sus filas y marcadas `_real`.
// Sin servidor, sin pyarrow o sin archivo no hace nada y el Gantt queda como siempre. Para apagarlo: quitar su <script> de index.html (gantt.js comprueba que exista).
const PodasReal = (() => {
  const S = { filas: [], archivo: null, error: null };
  let cache = null;

  async function cargar() {
    if (location.protocol === "file:") return;
    try {
      const r = await fetch("/api/podas", { cache: "no-store" });
      if (!(r.headers.get("content-type") || "").includes("json")) return; // servidor estático: no hay API
      const o = await r.json();
      if (!r.ok) {
        S.error = o.error;
        return;
      }
      S.filas = o.filas;
      S.archivo = o.archivo;
      S.error = null;
      cache = null;
    } catch (e) {
      S.error = e.message;
    }
  }

  const clave = (r) =>
    [
      String(r.company).toUpperCase(),
      r.campaign,
      String(r.module),
      clean(r.variety),
    ].join("|");
  const cuando = (f) => f.year * 100 + f.week; // orden cronológico de un registro

  function armar() {
    if (cache && cache.rows === rows && cache.filas === S.filas) return cache;
    const ppto = new Map(); // empresa|campaña|módulo|variedad -> filas del presupuesto
    const bloque = new Map(); // empresa|módulo|variedad -> escritura de la variedad, condiciones y breeders que tiene en todo el presupuesto
    rows.forEach((r) => {
      const k = clave(r),
        b = [
          String(r.company).toUpperCase(),
          String(r.module),
          clean(r.variety),
        ].join("|");
      if (!ppto.has(k)) ppto.set(k, []);
      ppto.get(k).push(r);
      if (!bloque.has(b))
        bloque.set(b, {
          variety: r.variety,
          conds: new Set(),
          lics: new Set(),
        });
      const e = bloque.get(b);
      if (r.condition) e.conds.add(r.condition);
      if (r.licenciatario) e.lics.add(r.licenciatario);
    });
    const grupos = new Map(); // un bloque = un grupo: su primera y su última poda
    S.filas.forEach((f) => {
      const g = grupos.get(clave(f));
      if (!g) grupos.set(clave(f), { f, ini: f, fin: f });
      else {
        if (cuando(f) < cuando(g.ini)) g.ini = f;
        if (cuando(f) > cuando(g.fin)) g.fin = f;
      }
    });
    const empresa = new Map(); // MAYÚSCULAS -> como la escribe el presupuesto (el histórico trae «QALI», el presupuesto «Qali»): en el filtro sale una sola
    rows.forEach((r) => {
      if (!empresa.has(String(r.company).toUpperCase()))
        empresa.set(String(r.company).toUpperCase(), r.company);
    });
    const ajustes = {},
      anios = {},
      aniosFin = {},
      hechas = {},
      nuevas = [];
    grupos.forEach((g, k) => {
      const { f, ini, fin } = g;
      const rango = cuando(ini) !== cuando(fin); // semanas distintas: de la primera a la última poda
      const h = {
        week: ini.week,
        year: ini.year,
        weekEnd: fin.week,
        yearEnd: fin.year,
      };
      const mias = ppto.get(k);
      if (mias) {
        mias.forEach((r) => {
          const rk = rowKey(r);
          hechas[rk] = h;
          anios[rk] = h.year;
          aniosFin[rk] = h.yearEnd;
          ajustes[rk] = {
            targetPrune: h.week,
            targetPruneEnd: rango ? h.weekEnd : null,
            targetYield: null,
          };
        });
        return;
      }
      const b = bloque.get(
        [
          String(f.company).toUpperCase(),
          String(f.module),
          clean(f.variety),
        ].join("|"),
      );
      nuevas.push({
        company: empresa.get(String(f.company).toUpperCase()) ?? f.company,
        campaign: f.campaign,
        module: f.module,
        variety: b ? b.variety : f.variety,
        sector: f.sector,
        condition: b && b.conds.size === 1 ? [...b.conds][0] : "",
        licenciatario: b && b.lics.size === 1 ? [...b.lics][0] : "",
        engineer: engineerForModule(f.module),
        base_prune: h.week,
        ha_prod: 0,
        ha_sown: 0,
        plants: 0,
        kg: 0,
        weekly: Array(52).fill(0),
        _real: true,
        _anioPoda: h.year,
        ...(rango ? { _pruneEnd: h.weekEnd, _anioFin: h.yearEnd } : {}),
      });
    });
    cache = { rows, filas: S.filas, ajustes, anios, aniosFin, hechas, nuevas };
    return cache;
  }

  // Poda ya hecha de un bloque del presupuesto (por su rowKey): { week, year, weekEnd, yearEnd } (weekEnd/yearEnd = la última poda) o null. Es lo que bloquea mover esa poda en el Gantt y en el Editor.
  const hecha = (key) => armar().hechas[key] || null;

  // «semana 3 de 2025» o, si el bloque se podó en varias semanas, «semanas 3 a 4 de 2025» («semana 51 de 2025 a semana 2 de 2026» si cruza de año).
  const texto = (h) =>
    h.yearEnd === h.year && h.weekEnd === h.week
      ? `semana ${h.week} de ${h.year}`
      : h.yearEnd === h.year
        ? `semanas ${h.week} a ${h.weekEnd} de ${h.year}`
        : `semana ${h.week} de ${h.year} a semana ${h.weekEnd} de ${h.yearEnd}`;

  return {
    S,
    cargar,
    hecha,
    texto,
    ajustes: () => armar().ajustes,
    anios: () => armar().anios,
    aniosFin: () => armar().aniosFin,
    filas: () => armar().nuevas,
  };
})();
