# Plan de Remediación Técnica - Fase 4: Wish List, Módulo Financiero y Exportación a Excel

**Proyecto:** Dashboard Presupuesto Arándano Evergreen V6 (Editable)  
**Fecha:** 2026-11-09  
**Autor:** Auditoría de Calidad Técnica EGM (Elephant & Goldfish Model)  
**Estado:** Documento de especificación de corrección post-auditoría.

---

## 1. Resumen de Diagnóstico

La auditoría técnica sobre la capa comercial, financiera y de exportación binaria (`wishlist.js`, `exportarExcel.js`, `exportaciones.js`, `escenario.js`) identificó **6 defectos bloqueadores (Blockers) y 6 mayores**:

1. **Anulación destructiva de ingresos semanales por condición (`wishWeekRevenue`)**:
   Al calcular el ingreso semanal sumando Convencional y Orgánico, si una condición tiene precio y la otra tiene `null`, la condición sin precio **borra a `null` todo el ingreso de la semana**, eliminando cientos de miles de dólares de la gráfica de diferencia financiera (`simDrawDiffUsd`).
2. **Corrupción de gráficos OpenXML por discrepancia de `ptCount` (`exportarExcel.js`)**:
   En `<strCache>` y `<numCache>`, el atributo `<ptCount val="${vals.length}"/>` emite 52 puntos, pero el mapeo omite los valores nulos o no finitos. Al tener menos hijos `<pt>` que el número declarado en `ptCount`, **Microsoft Excel detecta el archivo como dañado** y muestra el cartel de *"Reparar libro corrupto"*.
3. **Omisión del escenario activo sin guardar en el libro "⇩ Datos" (`exportaciones.js`)**:
   La exportación masiva "⇩ Datos" sólo lee `state.scenarios` guardados y el presupuesto original, ignorando `state.overrides` (los cambios activos en pantalla), produciendo un archivo de Excel que contradice los números mostrados en el dashboard.
4. **Falsa caída del 100% en ingresos por desplazamiento a semanas sin precio**:
   Si un bloque presupuestado en una semana con precio ($5.00/kg) se desplaza a una semana donde aún no se ha digitado precio, el escenario acumula los kilos en `kgSin` ($0 USD) y calcula $\Delta \text{USD} = -\$50,000$ ($-100\%$), simulando una pérdida financiera total irreal.
5. **Apagado silencioso del escenario en vista multicampaña**:
   En `simWishModel`, si se seleccionan 2 o más campañas (`multi === true`), `c.focusId` se fuerza a `null`, haciendo que la pestaña Wish List **ignore las podas del escenario y muestre siempre los datos del Presupuesto base** sin notificar al usuario.
6. **Una única tabla de precios para todas las campañas (Sin dimensión temporal)**:
   `WISH_PRICES` es un arreglo estático plano de 52 semanas compartido globalmente. Editar los precios de la campaña 26/27 sobreescribe y altera retroactivamente las valorizaciones de campañas históricas (24/25, 25/26) y proyecciones futuras (hasta 32/33).

---

## 2. Paso a Paso de Correcciones por Archivo

### Archivo 1: `wishlist.js`

#### Problema A: Conservación de ingresos en semanas con precios parciales (`wishWeekRevenue`)
* **Ubicación:** Líneas 935–947.
* **Causa:** `if (p == null) out[i] = null;` borra el acumulado positivo si una segunda condición no tiene precio.
* **Código Actual:**
```javascript
function wishWeekRevenue(c, which) {
  const out = Array(52).fill(0);
  Object.entries(wishSeriesByCond(c, which)).forEach(([cond, arr]) => {
    const price = wishPriceArray(cond);
    arr.forEach((kg, i) => {
      if (!(kg > 0)) return;
      const p = price ? price[i] : null;
      if (p == null) out[i] = null;
      else if (out[i] != null) out[i] += kg * p;
    });
  });
  return out;
}
```
* **Solución Completa:**
Acumular los ingresos de las condiciones que sí tienen precio sin anular el total de la semana:
```javascript
function wishWeekRevenue(c, which) {
  const out = Array(52).fill(null);
  Object.entries(wishSeriesByCond(c, which)).forEach(([cond, arr]) => {
    const price = wishPriceArray(cond);
    arr.forEach((kg, i) => {
      if (!(kg > 0)) return;
      const p = price ? price[i] : null;
      if (p != null) {
        out[i] = (out[i] == null ? 0 : out[i]) + kg * p;
      }
    });
  });
  return out;
}
```

---

#### Problema B: Soporte de precios por campaña en `WISH_PRICES`
* **Ubicación:** Líneas 60 y 351–354.
* **Causa:** Arreglo unidimensional de 52 semanas compartido entre todas las campañas.
* **Solución Completa:**
Estructurar los precios indexados por campaña: `WISH_PRICES[campania][condicion][semana]`. Al solicitar precios para una campaña, caer al conjunto estándar solo si la campaña no tiene precios propios cargados:
```javascript
function wishPriceArray(cond, camp) {
  if (!WISH_PRICES) return null;
  const cKey = camp || _weekDetailCamp || (state && state.campaign);
  if (WISH_PRICES[cKey] && WISH_PRICES[cKey][cond]) {
    return WISH_PRICES[cKey][cond];
  }
  return WISH_PRICES[cond] || null;
}
```

---

### Archivo 2: `exportarExcel.js`

#### Problema: Corrupción de gráficos DrawingML por `ptCount` inconsistente
* **Ubicación:** Líneas 477–480.
* **Causa:** Declara `<ptCount val="${vals.length}"/>` pero filtra los valores nulos, generando un XML con menos elementos `<pt>` que los declarados en el contador.
* **Código Actual:**
```javascript
const strCache = (vals) =>
  `<strCache><ptCount val="${vals.length}"/>${vals.map((v, i) => (v == null ? "" : `<pt idx="${i}"><v>${xlEsc(v)}</v></pt>`)).join("")}</strCache>`;
const numCache = (vals, fmt) =>
  `<numCache><formatCode>${xlEsc(fmt || "General")}</formatCode><ptCount val="${vals.length}"/>${vals.map((v, i) => (typeof v === "number" && isFinite(v) ? `<pt idx="${i}"><v>${v}</v></pt>` : "")).join("")}</numCache>`;
```
* **Solución Completa:**
Contar exactamente los elementos válidos generados para que `ptCount` coincida con la cantidad real de etiquetas `<pt>`:
```javascript
const strCache = (vals) => {
  const pts = vals
    .map((v, i) => (v == null ? null : `<pt idx="${i}"><v>${xlEsc(v)}</v></pt>`))
    .filter(Boolean);
  return `<strCache><ptCount val="${pts.length}"/>${pts.join("")}</strCache>`;
};

const numCache = (vals, fmt) => {
  const pts = vals
    .map((v, i) =>
      typeof v === "number" && isFinite(v)
        ? `<pt idx="${i}"><v>${v}</v></pt>`
        : null,
    )
    .filter(Boolean);
  return `<numCache><formatCode>${xlEsc(fmt || "General")}</formatCode><ptCount val="${pts.length}"/>${pts.join("")}</numCache>`;
};
```

---

#### Problema B: Sanitización de comillas simples en nombres de hojas
* **Ubicación:** Línea 87.
* **Causa:** Excel prohíbe que el nombre de una pestaña comience o termine con comilla simple (`'`).
* **Solución Completa:**
```javascript
let base = String(name)
  .replace(/[[\]:*?/\\]/g, " ")
  .replace(/\s+/g, " ")
  .trim()
  .replace(/^'+|'+$/g, "") // Elimina comillas simples al inicio o fin
  .slice(0, 31) || "Hoja";
```

---

### Archivo 3: `exportaciones.js`

#### Problema A: Inclusión del escenario activo en "⇩ Datos"
* **Ubicación:** Líneas 2194–2204.
* **Causa:** Solo exporta `state.scenarios` guardados.
* **Solución Completa:**
Si `state.overrides` tiene ajustes activos sin guardar, inyectar el escenario en edición:
```javascript
const scens = [
  { name: unico("Presupuesto (Excel)"), ov: {}, camps: null, excel: true },
];

if (state.overrides && Object.keys(state.overrides).length > 0) {
  scens.push({
    id: "__current__",
    name: unico("Escenario en Edición (Actual)"),
    ov: state.overrides,
    camps: null,
  });
}

scens.push(
  ...state.scenarios
    .filter((s) => !isExcelScenario(s))
    .map((s) => ({
      id: s.id,
      name: unico(s.name),
      ov: s.overrides || {},
      camps: scenarioCampaigns(s),
    })),
);
```

---

#### Problema B: Inclusión del escenario activo en la exportación de Wish List
* **Ubicación:** Línea 1448.
* **Causa:** `wishModel(rs, _weekDetailCamp)` se invoca sin pasar el `focusId`.
* **Solución Completa:**
```javascript
// Obtener el ID del escenario enfocado en la vista activa:
const focusId = state.highlightScenario || (state.scenarios && state.scenarios[0] ? state.scenarios[0].id : null);
const m = wishModel(rs, _weekDetailCamp, focusId);
```

---

### Archivo 4: `escenario.js`

#### Problema: Habilitación de escenario enfocado en vista multicampaña
* **Ubicación:** Líneas 1072–1083 (`simWishModel`).
* **Causa:** `c.focusId = multi ? null : ...` descarta el escenario si hay más de 1 campaña seleccionada.
* **Solución Completa:**
Mantener el escenario enfocado para que aplique sus podas y ajustes en cada campaña correspondiente:
```javascript
function simWishModel(c) {
  const { rs } = c;
  const hl0 = state.highlightScenario;
  c.focusId = hl0 && state.scenarios && state.scenarios.some((s) => s.id === hl0) ? hl0 : null;
  c.wm = rs.length ? wishModel(rs, _weekDetailCamp, c.focusId) : null;
}
```

---

## 3. Matriz de Pruebas de Validación Post-Remediación

1. **Prueba de Cero Pérdida en Ingresos Mixtos:**
   * Configurar semana 25 con 20,000 kg Convencional ($5.00/kg) y 5,000 kg Orgánico sin precio. Verificar que la semana reporte exactamente $100,000 USD en vez de `null` o $0.
2. **Prueba de Integridad en Microsoft Excel (Sin Reparación):**
   * Exportar el libro de Escenarios con gráficos de barras y líneas. Abrir el archivo en Microsoft Excel y comprobar que abra de forma limpia sin alertas de *"reparación de registros corruptos"*.
3. **Prueba de Exportación Fiel en "⇩ Datos":**
   * Realizar un ajuste de poda en el Simulador sin hacer clic en "Guardar escenario". Exportar "⇩ Datos" y verificar que el archivo contenga la columna *"Escenario en Edición (Actual)"* reflejando exactamente los kilos modificados.
4. **Prueba de Aislamiento de Precios por Campaña:**
   * Modificar el precio de la semana 30 en 26/27. Verificar que la campaña 27/28 conserve sus propios precios sin sobreescritura global.

