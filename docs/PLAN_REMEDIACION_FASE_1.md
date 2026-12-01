# Plan de Remediación Técnica - Fase 1: Ingesta, Parseo y Modelado Base

**Proyecto:** Dashboard Presupuesto Arándano Evergreen V6 (Editable)  
**Fecha:** 2026-11-09  
**Autor:** Auditoría de Calidad Técnica EGM (Elephant & Goldfish Model)  
**Estado:** Documento de especificación de corrección post-auditoría.

---

## 1. Resumen de Diagnóstico

La auditoría técnica sobre la ingesta y modelado de datos reveló que los descuadres de kilos, desaparición de volúmenes en simulaciones y distorsiones temporales se originan en 5 defectos críticos (Blockers) y 4 mayores:

1. **Colapso multitramo con poda mayoritaria (`Winner-Take-All`)**: Al unir varios registros de un mismo bloque con podas distintas, los kilos se suman pero se adopta la poda de mayor volumen, desplazando meses enteros tramos secundarios (ej. 126.6 toneladas en `Qali Q3 Sekoya Pop` podadas en enero forzadas a diciembre).
2. **Omisión de cosechas de QALI en histórico BI**: El cargador asumió que el BI sólo contenía ACP, dejando fuera **15,440,447 kg** históricos.
3. **Curvas no normalizadas y bloques sin curva en ceros**: Los kilos semanales no se normalizan cuando `pctSum != 1.0`, y bloques sin curva registrada pierden el 100% de sus kilos en el simulador (31,688 kg en `ACP I+D`).
4. **Truncamiento de columnas semanales en `datosBD.js`**: `gridEjecucion` y `gridWish` extraen encabezados solo del primer objeto (`curvas[0]`), mutilando semanas cosechadas por otras variedades fuera de esa ventana.
5. **Semanas negativas en `calcularInicioCosecha`**: Podas otoñales (> sem 40) con tiempos de formación cortos retornan números negativos (ej. `-2`), corrompiendo la semana relativa y mutilando la cosecha inicial.

---

## 2. Paso a Paso de Correcciones por Archivo

### Archivo 1: `calendario.js`
#### Problema: Retorno de semanas negativas en podas tardías
* **Ubicación:** Líneas 73–81.
* **Causa:** `calcularInicioCosecha` evalúa `poda > 40 && poda <= 52`, calculando `tiempoFormacion - (52 - poda)`. Si el tiempo de formación es menor a los días restantes del año, el resultado es negativo. Aunque valida `inicio > 52`, **no valida `inicio <= 0`**.
* **Código Actual:**
```javascript
function calcularInicioCosecha(semanaPoda, tiempoFormacion) {
  if (semanaPoda == null || tiempoFormacion == null) return null;
  const poda = normalizeWeek(semanaPoda);
  const inicio =
    poda > 40 && poda <= WEEKS_PER_YEAR
      ? tiempoFormacion - (WEEKS_PER_YEAR - poda)
      : tiempoFormacion + poda;
  return inicio > WEEKS_PER_YEAR ? inicio - WEEKS_PER_YEAR : inicio;
}
```
* **Solución Completa:**
Aplicar aritmética modular sobre el ciclo de 52 semanas:
```javascript
function calcularInicioCosecha(semanaPoda, tiempoFormacion) {
  if (semanaPoda == null || tiempoFormacion == null) return null;
  const poda = normalizeWeek(semanaPoda);
  let inicio =
    poda > 40 && poda <= WEEKS_PER_YEAR
      ? tiempoFormacion - (WEEKS_PER_YEAR - poda)
      : tiempoFormacion + poda;
  while (inicio <= 0) inicio += WEEKS_PER_YEAR;
  while (inicio > WEEKS_PER_YEAR) inicio -= WEEKS_PER_YEAR;
  return inicio;
}
```
* **Verificación:** `calcularInicioCosecha(46, 4)` debe retornar `50` (o semana equivalente en el ciclo), nunca `-2`.

---

### Archivo 2: `datosBD.js`
#### Problema: Truncamiento de semanas en curvas de ejecución y Wish List
* **Ubicación:** Líneas 49–87 (`gridEjecucion` y `gridWish`).
* **Causa:** `const sem = SEMANAS(curvas[0]);` asume que la primera curva contiene todas las semanas del año. Si la primera variedad sólo cosecha en semanas 25–35, las columnas 1–24 y 36–52 se descartan para todas las variedades restantes.
* **Código Actual:**
```javascript
const SEMANAS = (o) =>
  Object.keys(o.semanas)
    .map(Number)
    .sort((a, b) => a - b);
function gridEjecucion(curvas) {
  const sem = SEMANAS(curvas[0]);
  return [
    ["Año", "Módulo", "Variedad", ...sem],
    ...curvas.map((c) => [
      c["Año"],
      c["Módulo"],
      c.Variedad,
      ...sem.map((s) => c.semanas[s]),
    ]),
  ];
}
```
* **Solución Completa:**
Extraer la unión de todas las semanas presentes en el conjunto completo de curvas:
```javascript
function obtenerTodasLasSemanas(curvas) {
  const sSet = new Set();
  curvas.forEach((c) => {
    if (c.semanas) {
      Object.keys(c.semanas).forEach((s) => sSet.add(Number(s)));
    }
  });
  return [...sSet].sort((a, b) => a - b);
}

function gridEjecucion(curvas) {
  if (!curvas || !curvas.length) return [];
  const sem = obtenerTodasLasSemanas(curvas);
  return [
    ["Año", "Módulo", "Variedad", ...sem],
    ...curvas.map((c) => [
      c["Año"],
      c["Módulo"],
      c.Variedad,
      ...sem.map((s) => (c.semanas && c.semanas[s] != null ? c.semanas[s] : null)),
    ]),
  ];
}

function gridWish(wish) {
  if (!wish || !wish.length) return [];
  const sem = obtenerTodasLasSemanas(wish);
  return [
    ["Año", "Tipo", "Calibre", ...sem],
    ...wish.map((w) => [
      w["Año"],
      w.Tipo,
      w.Calibre,
      ...sem.map((s) => (w.semanas && w.semanas[s] != null ? w.semanas[s] : null)),
    ]),
  ];
}
```
* **Verificación:** Una variedad que coseche en semana 10 y otra en semana 48 deben mantener ambas columnas presentes en la grilla generada.

---

### Archivo 3: `app.js`
#### Problema A: Curvas con suma != 1.0 y pérdida de kilos en bloques sin curva
* **Ubicación:** Líneas 3826–3834 (`buildProgramacionBlock`).
* **Causa:** `weekly = pct.map(p => p * g.kg)` asume que `pct.reduce(...)` es exactamente `1.0`. Si suma `0.94`, se pierde el 6% de los kilos del bloque. Si no tiene curva (`pctSum === 0`), `weekly` queda en ceros y el bloque se desvanece de las simulaciones.
* **Solución Completa:**
1. Re-normalizar los porcentajes si la curva suma un valor positivo:
```javascript
let normalizedPct = pct;
if (pctSum > 0 && Math.abs(pctSum - 1.0) > 0.0001) {
  normalizedPct = pct.map((p) => p / pctSum);
}
```
2. Si el bloque no tiene curva (`pctSum === 0`) pero tiene `g.kg > 0`, no descartarlo en ceros: generar una distribución sintética basada en la duración estándar de cosecha o advertir explícitamente sin vaciar el bloque del modelo de simulación.

#### Problema B: Colapso de bloques multitramo con podas distintas
* **Ubicación:** Líneas 3495–3507 y 3646–3650 (`groupProgramacionRows` y `resolveProgramacionGroups`).
* **Causa:** Al agrupar únicamente por `[fundo, campaign, modulo, variedad, condicion]`, se fuerza una única semana de poda por bloque (`porKg[0][0]`).
* **Solución Completa:**
Incluir la semana de poda en la clave de bloque cuando los tramos tienen podas distintas, o ponderar y calcular sub-bloques independientes:
```javascript
// La clave de bloque preserva tramos con podas operativas distintas:
const key = [f.fundo, f.campaign, f.modulo, f.variedad, f.condicion, f.poda ?? ''].join('|');
```
*Alternativa conservadora de interfaz:* Si el Gantt exige 1 fila por módulo/variedad, calcular internamente el vector `weekly` como la suma de las distribuciones semanales de cada tramo antes de colapsar la presentación. De ese modo, las 126 t de enero se reparten en enero y las 1,075 t de diciembre en diciembre, sin alterar los kilos ni la curva biológica.

#### Problema C: Sensibilidad de caja en `fundoVariedadKey`
* **Ubicación:** Líneas 1002 y 3248.
* **Causa:** `fundo.toUpperCase()` pero `variedad` se mantiene tal cual.
* **Solución Completa:**
```javascript
function fundoVariedadKey(fundo, variedad) {
  return `${(fundo || "").trim().toUpperCase()}|${(variedad || "").trim().toUpperCase()}`;
}
```

---

### Archivo 4: `escenario.js`
#### Problema: Discontinuidad en el multiplicador de matriz de poda (`podaKgRatioIn`)
* **Ubicación:** Líneas 79–94.
* **Causa:** Multiplica por el factor absoluto de la matriz de la nueva poda, en lugar de la razón de cambio respecto a la poda presupuestada original: `ratio = factorNueva / factorBase`.
* **Solución Completa:**
```javascript
function podaKgRatioIn(r, podaNueva, podaBase, matriz) {
  if (!matriz || podaNueva == null || podaBase == null) return 1.0;
  const fBase = factorMatriz(matriz, r.fundo, r.variety, podaBase) || 1.0;
  const fNueva = factorMatriz(matriz, r.fundo, r.variety, podaNueva) || 1.0;
  return fBase > 0 ? fNueva / fBase : 1.0;
}
```

---

### Archivo 5: Backend (`cargar_datos.py`, `cosecha_bi.py`, `esquema_datos.sql`)
#### Problema A: 15.44M kg de QALI faltantes en `cosecha_bi.py`
* **Ubicación:** `cosecha_bi.py:284` y `cargar_datos.py:284`.
* **Solución:** Ajustar la lectura de `BI_Cosecha4.xlsx` o tabla `cosecha` para no descartar o forzar `empresa = 'ACP'`, integrando la columna de empresa o fundo que discrimina a QALI.

#### Problema B: Crash en años de 4 dígitos en `camp_de_anio`
* **Ubicación:** `cargar_datos.py:69-70`.
* **Solución Completa:**
```python
def camp_de_anio(a):
    y = int(a)
    y = y - 2000 if y >= 2000 else y
    return f'{y:02d}/{(y + 1) % 100:02d}'
```

#### Problema C: Alineación de selección de poda en `v_presupuesto_bloque`
* **Ubicación:** `esquema_datos.sql:281-285`.
* **Solución:** En `v_presupuesto_bloque`, agrupar y sumar por `poda_semana` antes de calcular el `ROW_NUMBER() OVER (ORDER BY SUM(toneladas) DESC)` para coincidir con la lógica del frontend.

---

## 3. Matriz de Pruebas de Validación Post-Remediación

1. **Prueba de Bloque Multitramo (`Qali Q3 Sekoya Pop`):**
   * Verificar que la curva de cosecha de 26/27 muestre el volumen cosechado tanto en las semanas correspondientes a la poda de diciembre como a las de enero, sumando exactamente 1,202,415 kg.
2. **Prueba de Cero Pérdida (`stats.totalKg` vs `sum(weekly)`):**
   * Comprobar que en todos los bloques `Math.abs(r.kg - r.weekly.reduce((a,b)=>a+b, 0)) < 0.01`.
3. **Prueba de Podas Otoñales:**
   * Ejecutar poda 46 con 4 semanas de formación y verificar que el inicio de cosecha sea una semana válida entre 1 y 52 (sin números negativos).
4. **Prueba de Grillas de Semanas en `datosBD.js`:**
   * Cargar base con curvas disjuntas y verificar que no se trunque ninguna semana entre 1 y 52.

