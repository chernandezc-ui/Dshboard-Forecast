// CALENDARIO — toda la aritmética de "semana de campaña" (1-52), compartida entre app.js y
// escenario.js. Antes vivía repartida entre los dos (circularDiff en escenario.js, el resto en
// app.js) y cada archivo tenía que confiar en que el otro ya se hubiera cargado — un cambio en
// una copia no llegaba a la otra (así se coló el bug de calcularInicioCosecha sin envolver más
// allá de la semana 52). Ahora es un solo lugar, sin depender de $/DATA/state/etc. — funciones
// puras de números.
//
// Convención (verificada con fechas reales durante esta sesión): las semanas de Programación,
// Tiempos y Curva_Proyectada son semanas ISO reales del año calendario (semana 1 = enero, no
// abril) — ej. semana 15 = 6-12 abril, semana 38 = 14-20 septiembre (pico real de cosecha,
// confirmado). Una campaña cruza el cierre de año calendario: sigue contando desde la semana 1
// del año siguiente en vez de "crear" una campaña nueva a mitad de temporada.
//
// Caso especial: algunos años ISO tienen 53 semanas en vez de 52 (~cada 5-6 años — 2015, 2020,
// 2026, 2032...). Este dashboard trabaja con un ciclo fijo de 52 casillas (una por semana), así
// que la semana 53 se funde con la 52 en vez de desbordar la aritmética circular o perderse —
// es una sola semana cada 5-6 años, nunca se pierde kg, solo queda con un poco menos de detalle
// esa semana puntual. Confirmado con datos reales: BI_Cosecha2.xlsx trae 456 filas de la
// campaña 2020 (año de 53 semanas ISO) con Semana=53.

const WEEKS_PER_YEAR = 52;

// Envuelve cualquier semana cruda (0, 53, o el resultado de una suma que se pasó de 52) al
// ciclo fijo de 1-52. Semana 0 se trata como semana 52 (misma equivalencia que ya usaba
// circularDiff antes de este archivo — no es un cambio de comportamiento, solo queda explícito
// acá). Semana 53 se funde con la 52 (ver arriba). Cualquier otro valor se envuelve módulo 52.
function normalizeWeek(w) {
  if (w == null || !isFinite(w)) return null;
  const n = Math.round(w);
  if (n === 53) return 52;
  return ((((n - 1) % WEEKS_PER_YEAR) + WEEKS_PER_YEAR) % WEEKS_PER_YEAR) + 1;
}

// Envoltura circular PURA al ciclo de 1-52: 53 -> 1, 54 -> 2, 0 -> 52... Es la que corresponde a una semana de la escala continua del Excel
// (17-69: 53 es la semana 1 del año siguiente) y a las sumas de desplazamientos. normalizeWeek() en cambio funde la semana ISO 53 OBSERVADA
// con la 52 (el histórico necesita conservar sus kg); no se usa para aritmética de calendario.
function cycleWeek(w) {
  if (w == null || !isFinite(w)) return null;
  return (
    ((((Math.round(w) - 1) % WEEKS_PER_YEAR) + WEEKS_PER_YEAR) %
      WEEKS_PER_YEAR) +
    1
  );
}

// Distancia circular entre dos semanas de un ciclo de 52 (semana 52 y semana 1 están a 1 de
// distancia, no a 51) — la usan closestRegisteredWeek (sustitución de poda) y curveForRow
// (desplazar una curva subida a mano al cambiar la poda).
function circularDiff(target, base) {
  target = normalizeWeek(Number(target));
  base = normalizeWeek(Number(base));
  let d = target - base;
  const half = WEEKS_PER_YEAR / 2;
  while (d > half) d -= WEEKS_PER_YEAR;
  while (d < -half) d += WEEKS_PER_YEAR;
  return d;
}

// Semana de campaña (1-52) -> índice de arreglo (0-51). null si queda fuera de rango.
function campaignWeekToIndex(w) {
  const n = normalizeWeek(w);
  if (n == null) return null;
  const i = n - 1;
  return i >= 0 && i < WEEKS_PER_YEAR ? i : null;
}

// Semana calendario de inicio de cosecha = semana de poda + tiempo de formación (en semanas),
// envolviendo el ciclo de 52 en las dos direcciones:
// - Poda a finales de año (semanas 41-52): la brotación/floración cruza el cierre de año, así
//   que se resta en vez de sumar.
// - El resultado puede pasarse de la semana 52 igual (poda a mitad de año + formación larga):
//   la cosecha arranca ya entrado el año siguiente, se envuelve de vuelta a 1-52.
function calcularInicioCosecha(semanaPoda, tiempoFormacion) {
  if (semanaPoda == null || tiempoFormacion == null) return null;
  const poda = normalizeWeek(semanaPoda);
  const tf = Number(tiempoFormacion);
  if (poda == null || !Number.isFinite(tf)) return null;
  const raw = Math.round(poda + tf);
  const mod = ((raw - 1) % WEEKS_PER_YEAR + WEEKS_PER_YEAR) % WEEKS_PER_YEAR;
  return mod + 1;
}

// Semana relativa de cosecha (1 = primera semana de cosecha, 2 = segunda...) para una semana
// calendario dada, según cuándo arrancó la cosecha.
//
// El arreglo de 52 casillas es un ciclo que se repite cada campaña (no un año calendario
// aislado): una poda de mitad de año con una formación larga (ej. poda semana 15 + 22 semanas
// de formación = inicio semana 37) puede seguir cosechando bastante después de la semana 52,
// lo que en este ciclo fijo se ve como continuar en las semanas 1, 2, 3... (el "año siguiente"
// del mismo ciclo, mismas casillas). Antes, para cualquier semana ANTERIOR al inicio se asumía
// "todavía no empezó" (0) — pero para una cosecha que arrancó a mitad de año esas semanas bajas
// no son "antes de empezar", son la cola de la cosecha que ya venía del ciclo anterior. Se
// detectó con datos reales: Malibu/Sekoya Beauty (poda semana 15, ~22-24 semanas de formación)
// tenían curvas registradas hasta la semana relativa 30, pero el ciclo de 52 solo alcanzaba a
// aplicar hasta la semana relativa ~16 antes de este cambio — perdiendo ~45% del kg real de esos
// bloques (nunca se repartía en ninguna semana, no es que se calculara mal: simplemente no había
// forma de llegar a esa semana relativa dentro de un solo paso 1..52).
// Envolver así nunca inventa reparto donde no lo había: si la curva registrada no llega tan lejos
// (la mayoría de variedades con formación corta), obtenerPorcentajeCurva() sigue devolviendo 0
// para esa semana relativa igual que antes.
function calcularSemanaRelativa(semanaCal, inicioCosecha) {
  if (semanaCal === inicioCosecha) return 1;
  if (semanaCal > inicioCosecha) return 1 + (semanaCal - inicioCosecha);
  return 1 + (semanaCal + WEEKS_PER_YEAR - inicioCosecha);
}

// Busca, dentro de las semanas REALMENTE registradas (en Tiempos o en Curva_Proyectada), la más
// cercana a una semana objetivo — hasta `maxDistance` semanas de distancia circular (por
// defecto 3), en cualquier dirección. En empate exacto, gana la semana anterior (más antigua).
// Devuelve null si ninguna candidata cae dentro de esa distancia.
function closestRegisteredWeek(availableWeeks, target, maxDistance = 3) {
  let best = null;
  availableWeeks.forEach((w) => {
    const d = circularDiff(w, target); // negativo = w es anterior a target
    const dist = Math.abs(d);
    if (dist > maxDistance) return;
    if (!best || dist < best.dist || (dist === best.dist && d < best.d)) {
      best = { week: w, dist, d };
    }
  });
  return best ? best.week : null;
}

// VENTANA DEL EJE DE SEMANAS (para los gráficos y tablas semanales)
// Los arreglos semanales del dashboard son un ciclo de 52 casillas (índice 0 = semana 1). Una
// campaña cosecha de corrido a través del cierre de año (ej. desde la semana 20 hasta la semana
// 14 del año siguiente): dibujada de la semana 1 a la 52, la cola de la cosecha quedaba al
// principio y la curva se veía partida en dos. Igual que el Excel (hoja "Distribución Semanal":
// semanas 16 → 52 → 1 → 15, de corrido), el eje arranca donde empieza la actividad y termina donde
// acaba, y cruza el cambio de año.
//
// weekWindow(arrays): busca la racha MÁS LARGA de semanas sin ningún dato (en círculo) en todos
// los arreglos que se van a mostrar; el eje empieza justo después de esa racha y termina justo
// antes. Nunca recorta datos (una semana con cualquier valor > eps queda dentro). Si hay datos
// en las 52 semanas (no hay hueco), se corta en la semana más baja. Con empate de rachas gana la
// primera. Devuelve { start, len, idx, wraps, gap, empty } donde idx = índices (0-51) en el orden
// en que se dibujan.
function weekWindow(arrays, eps = 1e-6) {
  const n = WEEKS_PER_YEAR;
  const has = Array(n).fill(false);
  const tot = Array(n).fill(0);
  (arrays || []).forEach((a) => {
    if (!a) return;
    for (let i = 0; i < n; i++) {
      const v = Math.abs(+a[i] || 0);
      tot[i] += v;
      if (v > eps) has[i] = true;
    }
  });
  const all = Array.from({ length: n }, (_, i) => i);
  if (!has.some(Boolean))
    return { start: 0, len: n, idx: all, wraps: false, gap: 0, empty: true };

  let gap = 0,
    gapStart = -1;
  for (let s = 0; s < n; s++) {
    if (has[s] || !has[(s - 1 + n) % n]) continue; // s = primera semana vacía de una racha
    let len = 0;
    while (len < n && !has[(s + len) % n]) len++;
    if (len > gap) {
      gap = len;
      gapStart = s;
    }
  }
  let start, len;
  if (gap > 0) {
    start = (gapStart + gap) % n;
    len = n - gap;
  } else {
    start = tot.indexOf(Math.min(...tot));
    len = n;
  }
  return {
    start,
    len,
    idx: Array.from({ length: len }, (_, k) => (start + k) % n),
    wraps: start + len > n,
    gap,
    empty: false,
  };
}

// Ayudas de las vistas de gráfico (Escenarios y Wish List) sobre arreglos ya puestos en el orden de la ventana de semanas:
// meses del eje en orden ([{ name, from, to }] sobre la ventana, un mes por tramo seguido) y suma de un arreglo por esos tramos.
function weekMonthGroups(win) {
  const groups = [];
  win.idx.forEach((wi, pos) => {
    const m = months[wi],
      last = groups[groups.length - 1];
    if (last && last.name === m) last.to = pos;
    else groups.push({ name: m, from: pos, to: pos });
  });
  return groups;
}

function sumByGroups(arr, groups) {
  return groups.map((g) => {
    let acc = 0;
    for (let q = g.from; q <= g.to; q++) acc += +arr[q] || 0;
    return acc;
  });
}

// Los valores de un arreglo de 52 semanas, en el orden de la ventana. `keepNull` conserva los
// vacíos (precios sin dato) en vez de volverlos 0.
function rotateWeeks(arr, win, keepNull = false) {
  return win.idx.map((i) => {
    const v = arr ? arr[i] : null;
    return keepNull ? (v == null ? null : v) : +v || 0;
  });
}
