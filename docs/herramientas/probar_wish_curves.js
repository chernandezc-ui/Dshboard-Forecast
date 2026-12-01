// Prueba de caracterización de buildWishCurves (wishlist.js): lee la grilla de la hoja «Wish List» y devuelve { curves, labels, stats } (curvas semanales normalizadas, rótulos y avisos).
// Es una función pura sobre la grilla: para cada caso arma una grilla sintética y calcula una huella (hash) del resultado completo (curvas, rótulos, contadores, avisos y error).
// Casos: hoja bien formada (2 años × 2 condiciones × 2 licenciatarios, filas «WishList» y de otro criterio); sin columna «Criterio»; encabezado fuera de las 10 primeras filas; columnas obligatorias que faltan;
// año vacío o no numérico; condición o licenciatario vacío; aporte inválido (negativo, texto) y aporte 0,5 + 0,5 (varias partes con el detalle); curva que no suma 100 % (se normaliza) y que suma 0 (se descarta);
// la semana 17 al inicio y al final de las 53 columnas; semanas fuera de rango o con decimales; celdas en texto; solo «Licenciatario_Detallado»; sin columna de aporte; grilla vacía y con filas nulas.
// Se corre ANTES y DESPUÉS de tocar buildWishCurves. Uso (consola de la página, servidor en marcha):
//   (0, eval)(await (await fetch('/docs/herramientas/probar_wish_curves.js')).text()); await probarWishCurves()
//   fotosWishCurves()      // solo calcula (para guardar un archivo nuevo)
function fotosWishCurves() {
  const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const hash = o => { const s = JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(9) : (v === undefined ? '__undef' : (Number.isNaN(v) ? '__nan' : v)))); return fnv(s) + ':' + s.length; };

  const SEMANAS = [...Array.from({ length: 36 }, (_, i) => 17 + i)]; // 17..52, y luego se repite hacia el 17 (ventana de 53 columnas)
  const ventana = [...SEMANAS, ...Array.from({ length: 17 }, (_, i) => 1 + i)].slice(0, 53);
  const cab = (extra = {}) => ['Año', 'Criterio', 'Condicion', 'Aporte_Licenciatario', 'Licenciatario_STD', 'Licenciatario_Detallado', ...ventana].map((v, i) => (v in extra ? extra[v] : v));
  // fila: año, criterio, condición, aporte, std, detallado, y el % de cada semana (por defecto reparte 100 % parejo entre 10 semanas)
  const reparto = (desde, n, total = 1) => ventana.map((_, i) => (i >= desde && i < desde + n ? total / n : 0));
  const fila = (anio, crit, cond, aporte, std, det, pct) => [anio, crit, cond, aporte, std, det, ...(pct || reparto(2, 10))];
  const hoja = (...filas) => [['', '', '', '', '', '', 'Año 1', 'Año 2'], cab(), ...filas];
  const casos = {
    'bien formada': hoja(
      fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG', reparto(2, 10)), fila(2026, 'WishList', 'Organico', 1, 'IFG', 'IFG', reparto(5, 8)),
      fila(2026, 'WishList', 'Convencional', 1, 'Fall Creek', 'FC', reparto(0, 12)), fila(2027, 'WishList', 'Convencional', 1, 'IFG', 'IFG', reparto(3, 9)),
      fila(2026, 'Presupuesto', 'Convencional', 1, 'IFG', 'IFG', reparto(1, 5)), fila(2027, 'WishList', 'Orgánico', 1, 'Fall Creek', 'FC', reparto(8, 6))
    ),
    'sin columna criterio': [cab({ Criterio: 'Otra' }), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')],
    'encabezado fuera de las 10 primeras': [...Array.from({ length: 11 }, () => ['x']), cab(), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')],
    'encabezado en la fila 10': [...Array.from({ length: 9 }, () => ['x']), cab(), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')],
    'sin columna de ano': [cab({ 'Año': 'Anyo' }), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')],
    'sin columna de condicion': [cab({ Condicion: 'Cond' }), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')],
    'sin licenciatarios': [cab({ Licenciatario_STD: 'a', Licenciatario_Detallado: 'b' }), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')],
    'sin semanas': [['Año', 'Criterio', 'Condicion', 'Licenciatario_STD'], [2026, 'WishList', 'Convencional', 'IFG']],
    'ano vacio o texto': hoja(fila('', 'WishList', 'Convencional', 1, 'IFG', 'IFG'), fila('abc', 'WishList', 'Convencional', 1, 'IFG', 'IFG'), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')),
    'condicion o licenciatario vacio': hoja(fila(2026, 'WishList', '', 1, 'IFG', 'IFG'), fila(2026, 'WishList', 'Convencional', 1, '', ''), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')),
    'aporte invalido': hoja(fila(2026, 'WishList', 'Convencional', -1, 'IFG', 'IFG'), fila(2026, 'WishList', 'Organico', 'xx', 'IFG', 'IFG'), fila(2026, 'WishList', 'Organico', 1, 'IFG', 'IFG')),
    'aporte 0.5 y 0.5 (partes)': hoja(fila(2026, 'WishList', 'Convencional', 0.5, 'IFG', 'IFG A', reparto(2, 10)), fila(2026, 'WishList', 'Convencional', 0.5, 'IFG', 'IFG B', reparto(4, 10))),
    'aporte en blanco': hoja(fila(2026, 'WishList', 'Convencional', '', 'IFG', 'IFG')),
    'aporte cero': hoja(fila(2026, 'WishList', 'Convencional', 0, 'IFG', 'IFG')),
    'no suma 100': hoja(fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG', reparto(2, 10, 0.8)), fila(2027, 'WishList', 'Convencional', 1, 'IFG', 'IFG', reparto(2, 10, 1.3))),
    'suma cero': hoja(fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG', reparto(2, 10, 0)), fila(2027, 'WishList', 'Convencional', 1, 'IFG', 'IFG')),
    'semana 17 repetida': hoja(fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG', ventana.map((w, i) => (w === 17 ? 0.25 : (w === 30 ? 0.5 : (w === 40 ? 0.25 : 0)))))),
    'semanas fuera de rango y decimales': [['Año', 'Criterio', 'Condicion', 'Licenciatario_STD', 0, 1.4, 53, 54, 20, 'x'], [2026, 'WishList', 'Convencional', 'IFG', 0.1, 0.2, 0.3, 0.2, 0.2, 0.9]],
    'celdas en texto': hoja(fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG', ventana.map((w, i) => (i >= 2 && i < 12 ? '0.1' : '')))),
    'solo detallado': [['Año', 'Criterio', 'Condicion', 'Licenciatario_Detallado', 20, 21, 22], [2026, 'WishList', 'Convencional', 'Fall Creek', 0.5, 0.25, 0.25]],
    'sin columna aporte': [['Año', 'Criterio', 'Condicion', 'Licenciatario_STD', 20, 21], [2026, 'WishList', 'Convencional', 'IFG', 0.5, 0.5]],
    'sin columna criterio exigida pero con otra': [['Año', 'Condicion', 'Licenciatario_STD', 'Criterio', 20, 21], [2026, 'Convencional', 'IFG', 'WishList', 0.5, 0.5], [2026, 'Convencional', 'IFG', 'Real', 0.5, 0.5]],
    'filas nulas y cortas': hoja(null, undefined, [2026], fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG')),
    'grilla vacia': [],
    'grilla de una fila': [cab()],
    'std y detallado distintos': hoja(fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'Otro detalle'), fila(2026, 'WishList', 'Convencional', 1, '', 'Fall Creek')),
    'mismo grupo dos filas sin aporte': hoja(fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG', reparto(2, 5)), fila(2026, 'WishList', 'Convencional', 1, 'IFG', 'IFG', reparto(10, 5)))
  };
  const fotos = {};
  for (const [nombre, grid] of Object.entries(casos)) {
    let r; try { r = buildWishCurves(grid); } catch (e) { r = 'ERR ' + e.message; }
    fotos[nombre] = hash(r);
  }
  return fotos;
}

async function probarWishCurves() {
  const fotos = fotosWishCurves();
  const guardadas = await (await fetch('/docs/herramientas/fotos_wish_curves.json', { cache: 'no-store' })).json();
  const dif = [...new Set([...Object.keys(fotos), ...Object.keys(guardadas)])].filter(k => fotos[k] !== guardadas[k]);
  if (dif.length) throw new Error(`FALLA: ${dif.length} de ${Object.keys(guardadas).length} huellas cambiaron:\n  ${dif.join('\n  ')}`);
  return `buildWishCurves: ${Object.keys(guardadas).length} huellas idénticas a las guardadas`;
}
