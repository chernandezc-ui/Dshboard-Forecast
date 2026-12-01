// Prueba de caracterización de curveForRow (escenario.js): la curva semanal (52 valores) de un bloque con los ajustes de un escenario.
// Para filas reales del presupuesto (una por campaña+variedad, hasta 40) y variantes sintéticas de ellas (sin kg pero con % base, sin plantas, curva real «ejecucion», sin curva propia) calcula una
// huella (hash) del resultado con 14 juegos de ajustes (sin ajustes, kg/planta digitado, poda movida ±, poda lejana, poda sin cambio, poda + kg, rango de poda), con y sin el efecto de la matriz de poda
// (conPoda true/false), más las marcas que la función deja en la fila (_sinCurvaParaPoda, _edicionPodaSustituta, _edicionPodaLejana).
// Además prueba filas con una curva propia cargada por el usuario (modo relativo y absoluto, por módulo, por empresa, general y desactivada) sustituyendo state.curves (se restaura al final).
// Se corre ANTES y DESPUÉS de tocar curveForRow. Uso (consola de la página, servidor en marcha, presupuesto cargado):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_curve_for_row.js', {cache:'no-store'})).text()); await probarCurveForRow()
//   fotosCurveForRow()      // solo calcula (para guardar un archivo nuevo)
// Calcula con todas las campañas en año neutral (PODA_YEAR_BY_CAMPAIGN vacío: lo pone y lo restaura sola, en memoria) y con la matriz de poda de datos/.
// Límites: las filas salen del presupuesto estándar de archivos/ y la matriz de poda de datos/; si cambian, las huellas se vuelven a tomar con el código original.
function fotosCurveForRow() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const canon = o => JSON.stringify(o, (k, v) => (typeof v === 'function' ? '[fn]' : (typeof v === 'number' ? +v.toFixed(6) : (v === undefined ? '__undef' : v))));
  const hash = o => { const s = canon(o); return fnv(s) + ':' + s.length; };

  const vistas = new Set();
  const muestra = [];
  for (const r of rows) {
    const k = r.campaign + '|' + r.variety;
    if (vistas.has(k) || r.base_prune == null || !(+r.kg > 0) || !(r.weekly && r.weekly.length)) continue;
    vistas.add(k);
    muestra.push(r);
    if (muestra.length >= 40) break;
  }
  const ciclo = n => ((n - 1) % 52 + 52) % 52 + 1;
  const juegos = r => {
    const b = r.base_prune;
    return [
      {}, { targetYield: 1.5 }, { targetYield: 0 }, { targetPrune: ciclo(b + 3) }, { targetPrune: ciclo(b - 5) }, { targetPrune: ciclo(b + 20) },
      { targetPrune: b }, { targetPrune: b, targetYield: 2 }, { targetPrune: ciclo(b + 1), targetYield: 3 }, { targetPrune: ciclo(b + 1), targetPruneEnd: ciclo(b + 4) },
      { targetPrune: 1 }, { targetPrune: 52 }, { targetYield: null, targetPrune: null }, { targetPrune: ciclo(b + 26) }
    ];
  };
  const marcas = r => [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana];
  const corre = r => {
    const out = [];
    for (const o of juegos(r)) {
      for (const conPoda of [true, false]) {
        delete r._sinCurvaParaPoda; delete r._edicionPodaSustituta; delete r._edicionPodaLejana;
        out.push([curveForRow(r, o, conPoda), marcas(r)]);
      }
    }
    out.push([curveForRow(r, juegos(r)[3]), marcas(r)]); // sin tercer argumento (conPoda = true) y marcas heredadas de la llamada anterior
    return out;
  };

  const fotos = {};
  const guardado = state.curves, anio = { ...PODA_YEAR_BY_CAMPAIGN };
  const poneAnio = o => { Object.keys(PODA_YEAR_BY_CAMPAIGN).forEach(k => delete PODA_YEAR_BY_CAMPAIGN[k]); Object.assign(PODA_YEAR_BY_CAMPAIGN, o); }; // solo en memoria (no podaYearSet: escribe en el navegador y la base)
  try {
    poneAnio({}); // todas las campañas en año neutral
    state.curves = [];
    muestra.forEach((r, i) => {
      const p0 = r.weekly.map(Number).map(v => v / (+r.kg || 1));
      const sinKg = { ...r, kg: 0, weekly: Array(52).fill(0), plants: 4000 };
      fotos[`fila ${i} ${r.campaign} ${r.variety} ${r.company} ${r.module}`] = hash([
        corre({ ...r }), corre({ ...r, plants: 0 }), corre({ ...r, plants: 5000 }), corre({ ...r, _sinCurvaPropia: true }),
        corre({ ...r, tiempo_formacion: null }), corre({ ...r, inicio_cosecha: ciclo((r.inicio_cosecha ?? r.base_prune + 20)) }), corre({ ...r, base_prune: null })
      ]);
      fotos[`fila ${i} sin kg y curva ejecucion`] = hash([
        corre({ ...sinKg, base_pct: p0.slice(0, 52) }), corre({ ...sinKg, base_pct: null }),
        corre({ ...r, curva_base: 'ejecucion', base_pct: p0.slice(0, 52), plants: 3000 }), corre({ ...r, curva_base: 'ejecucion', kg: 0, weekly: [], base_pct: null })
      ]);
    });

    const r0 = muestra[0], r1 = muestra[Math.min(1, muestra.length - 1)];
    const pts = (...v) => v.map(([week, value]) => ({ week, value }));
    const rel = pts([-4, 0.05], [0, 0.2], [3, 0.4], [8, 0.25], [60, 0.1]); // el último cae después de la semana 52: se envuelve
    const abs = pts([20, 0.1], [24, 0.3], [30, 0.35], [40, 0.15], [52, 0.1], [60, 0.05], [0, 0.02], [53, 0.01]);
    const curva = (extra) => ({ enabled: true, variety: r0.variety, company: r0.company, module: r0.module, mode: 'absolute', points: abs, ...extra });
    const sets = {
      'absoluta del modulo': [curva({})],
      'relativa del modulo': [curva({ mode: 'relative', points: rel })],
      'por empresa': [curva({ module: undefined })],
      'por empresa relativa': [curva({ module: undefined, mode: 'relative', points: rel })],
      'general': [curva({ company: undefined, module: undefined })],
      'general relativa': [curva({ company: undefined, module: undefined, mode: 'relative', points: rel })],
      'desactivada': [curva({ enabled: false })],
      'otra variedad': [curva({ variety: 'OTRA' })],
      'modulo, empresa y general': [curva({ points: pts([30, 1]) }), curva({ module: undefined, points: pts([31, 1]) }), curva({ company: undefined, module: undefined, points: pts([32, 1]) })],
      'sin puntos': [curva({ points: [] })]
    };
    for (const [nombre, cs] of Object.entries(sets)) {
      state.curves = cs;
      fotos[`curva ${nombre}`] = hash([r0, r1].flatMap(r => [
        corre({ ...r, plants: 3500 }), corre({ ...r, kg: 0, weekly: Array(52).fill(0), base_pct: null, plants: 3500 }), corre({ ...r, base_prune: null })
      ]));
    }
  } finally {
    state.curves = guardado; poneAnio(anio);
  }
  return fotos;
}

async function probarCurveForRow() {
  const base = await (await fetch('/docs/herramientas/fotos_curve_for_row.json', { cache: 'no-store' })).json();
  const ahora = fotosCurveForRow();
  const claves = new Set([...Object.keys(base), ...Object.keys(ahora)]);
  const dif = [...claves].filter(k => base[k] !== ahora[k]);
  console.log(dif.length ? `FALLA: ${dif.length} de ${claves.size} huellas distintas` : `OK: ${claves.size} de ${claves.size} huellas idénticas`);
  if (dif.length) { console.log(dif.slice(0, 20).map(k => `${k}: ${base[k]} -> ${ahora[k]}`).join('\n')); throw new Error('curveForRow cambió'); }
  return `OK ${claves.size}`;
}
