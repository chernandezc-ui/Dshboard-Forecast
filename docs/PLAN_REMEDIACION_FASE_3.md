# Plan de Remediación Técnica - Fase 3: Gantt de Poda, Poda Real y Planificación Interactiva

**Proyecto:** Dashboard Presupuesto Arándano Evergreen V6 (Editable)  
**Fecha:** 2026-11-09  
**Autor:** Auditoría de Calidad Técnica EGM (Elephant & Goldfish Model)  
**Estado:** Documento de especificación de corrección post-auditoría.

---

## 1. Resumen de Diagnóstico

La auditoría técnica sobre la planificación interactiva (`gantt.js`, `ganttPantalla.js`, `podasReal.js`, `compactar.js`) identificó **3 defectos bloqueadores (Blockers) y 7 mayores**:

1. **Desfase crítico de series en Drag & Drop (`gantt.js`)**: Al arrastrar una barra de poda, `ganttEditShowGhost` pasa un array con solo 3 prefijos vacíos `{}`. La serie 3 (barras reales de poda) se sobreescribe con los datos de la zona verde, y la serie 5 (`ghost`) queda vacía. Al soltar el mouse (`finish`), se borran las barras reales de poda hasta que ocurre un redibujado completo.
2. **El filtro de Sector anula todos los bloques del presupuesto**: Los renglones de presupuesto tienen `sector` como `undefined` o `null`. Cuando el usuario filtra por un sector (proveniente de la poda real del BI), la comparación `"undefined" == "6"` falla y **el 100% de los bloques del presupuesto desaparecen de la pantalla**.
3. **Sobreescritura destructiva en módulos multivariedad**: Si un usuario ajusta una variedad individual en modo "Ver variedad" y luego vuelve al modo módulo, cualquier clic posterior en el stepper o input sobreescribe a **todas** las variedades del módulo, destruyendo el trabajo previo.
4. **Crash en `/api/podas` por formateo `%g`**: En `cosecha_bi.py`, módulos con texto (ej. `'I+D'`, `'TEST BLOCK'`) pasan por `'%g' % mod`, arrojando `TypeError: must be real number, not str`, respondiendo con HTTP 500 y desactivando la poda real en todo el sistema.
5. **Borrado de la barra planificada al activar Poda Real**: Al encender el interruptor de poda real, la barra del presupuesto original se oculta (`sinBarra = true`), impidiendo que el usuario pueda comparar visualmente la fecha planificada contra la fecha real.
6. **Creación artificial de hectáreas en el escenario**: Si un bloque tiene tramos sin semana de poda en Excel, el presupuesto suma menos ha, pero al mover la poda en un escenario toma `r.ha_prod`, inflando las hectáreas totales de la campaña.
7. **Colisión de clics en el encabezado flotante (*sticky header*)**: `zr.on('click')` sólo valida `offsetY < 56px`, sin considerar el desplazamiento `headY` al hacer scroll, seleccionando bloques de datos que están debajo del encabezado flotante.

---

## 2. Paso a Paso de Correcciones por Archivo

### Archivo 1: `gantt.js`

#### Problema A: Desfase off-by-one en series de Drag & Drop (`ganttEditShowGhost` y `finish`)
* **Ubicación:** Líneas 2547–2554 y Línea 2662.
* **Causa:** En `ganttSeriesList`, la serie 3 es `"poda"`, la 4 es `"zona"` y la 5 es `"ghost"`. `ganttEditShowGhost` enviaba `{ data: zone }` en el índice 3 y el ghost en el 4.
* **Código Actual:**
```javascript
// gantt.js:2547-2554
chart.setOption({
  series: [
    {},
    {},
    {},
    { data: zone },
    { data: [[d.row, d.col, EVERGREEN_PALETTE[0], String(week)]] },
  ],
});

// gantt.js:2662
chart.setOption({ series: [{}, {}, {}, { data: [] }, { data: [] }] });
```
* **Solución Completa:**
Añadir el objeto vacío `{}` en el índice 3 para preservar intacta la serie `"poda"`:
```javascript
// En ganttEditShowGhost (L2547):
chart.setOption({
  series: [
    {}, // 0: encabezado
    {}, // 1: filas
    {}, // 2: grupos
    {}, // 3: poda (preserva intactas las barras de poda reales)
    { data: zone }, // 4: zona verde
    { data: [[d.row, d.col, EVERGREEN_PALETTE[0], String(week)]] }, // 5: ghost bar punteado
  ],
});

// En finish() (L2662):
chart.setOption({
  series: [
    {}, // 0
    {}, // 1
    {}, // 2
    {}, // 3: NO TOCAR serie poda
    { data: [] }, // 4: limpiar zona
    { data: [] }, // 5: limpiar ghost
  ],
});
```

---

#### Problema B: Selección y ajuste destructivo en módulos multivariedad
* **Ubicación:** Líneas 2481–2513 y Líneas 2169–2174.
* **Causa:** `ganttEditSelectedItem` siempre retornaba el ítem base del módulo completo (`u.k`), aplicando el ajuste a todas las variedades de `it.rs`.
* **Solución Completa:**
Identificar si el elemento seleccionado corresponde a una sub-fila de escenario o variedad individual, y restringir el ajuste solo a esa variedad:
```javascript
function ganttEditSelectedItem() {
  const ui = GANTT_EDIT_UI;
  if (!ui.model || !ui.sel) return null;
  // Primero buscar coincidencia exacta por clave de bloque o variedad:
  const exact = ui.model.items.find((i) => i.key === ui.sel);
  if (exact) return exact;
  return ui.model.items.find((i) => i.kind === "base" && i.key === ui.sel) || null;
}
```

---

#### Problema C: Conservación de hectáreas en `ganttWeeklyHa`
* **Ubicación:** Líneas 1026–1033.
* **Causa:** Cuando `moved = true`, usaba `+r.ha_prod` en vez de la suma de hectáreas podables de los tramos válidos.
* **Solución Completa:**
```javascript
const moved = tgt != null && (tgt !== ganttBase(r) || end != null);
const baseParts = ganttParts(r);
const haPodable = baseParts.reduce((a, b) => a + (b.ha || 0), 0);
const parts = moved
  ? [{ from: tgt, to: end ?? tgt, ha: haPodable > 0 ? haPodable : (+r.ha_prod || 0) }]
  : baseParts;
```

---

#### Problema D: Colisión de clics en sticky header flotante
* **Ubicación:** Líneas 2678–2689.
* **Causa:** No consideraba `ctx.ui.headY` acumulado al hacer scroll vertical.
* **Solución Completa:**
```javascript
zr.on("click", (e) => {
  if (e.target || !ui.model || Date.now() - ui.endedAt < 300) return;
  const headerLimite = (ui.headY || 0) + ganttLayout(true).headerH;
  if (e.offsetY < headerLimite) return; // Ignora clics dentro del encabezado flotante
  const row = Math.round(chart.convertFromPixel({ yAxisIndex: 0 }, e.offsetY));
  const it = ui.model.items[row];
  if (it && it.key) {
    ui.sel = it.key;
    renderGanttEdit();
  }
});
```

---

### Archivo 2: `escenario.js` y `filtros.js`

#### Problema: Anulación de filas de presupuesto al filtrar por Sector
* **Ubicación:** `escenario.js:378–382` y `filtros.js:191–199`.
* **Causa:** `r.sector` es `undefined` en el presupuesto. Al comparar contra el filtro de sectores, `"undefined"` falla contra el conjunto de sectores del BI.
* **Solución Completa:**
Si un bloque no tiene sector informado (`r.sector == null || r.sector === ""`), incluir la opción `"Sin dato"` o permitir que el filtro no lo descarte si la empresa o módulo no tienen desglose de sectores:
```javascript
// En filtros.js: rowMatchesFilters
if (f.field === "sector") {
  const val = row.sector == null || row.sector === "" ? "Sin dato" : String(row.sector);
  if (f.values.size > 0 && !f.values.has(val) && !f.values.has("Sin dato de Sector")) {
    return false;
  }
}
```

---

### Archivo 3: Backend (`cosecha_bi.py` y `servidor.py`)

#### Problema: Crash en `/api/podas` por formateo `%g` en nombres alfanuméricos
* **Ubicación:** `cosecha_bi.py:84–92` y `servidor.py:139–144`.
* **Causa:** `'%g' % mod` falla si `mod` es `'I+D'`, `'TEST BLOCK'`, etc.
* **Solución Completa:**
```python
def safe_format_code(val):
    if val is None or val == '':
        return ''
    try:
        f = float(val)
        return ('%g' % f) if not f.is_integer() else str(int(f))
    except (ValueError, TypeError):
        return str(val).strip()

# En cosecha_bi.py:
'modulo': 'Q' + safe_format_code(sector) if fundo.upper() == 'QALI' and sector is not None else safe_format_code(mod),
'sector': safe_format_code(sector)
```

---

### Archivo 4: `podasReal.js`

#### Problema: Omisión de condición en clave de coincidencia
* **Ubicación:** Líneas 30–36.
* **Causa:** Bloques con condición *Convencional* y *Orgánico* se bloqueaban mutuamente.
* **Solución Completa:**
Incorporar la condición canónica en la clave:
```javascript
function clave(r) {
  return [
    String(r.company || "").trim().toUpperCase(),
    String(r.campaign || "").trim(),
    String(r.module || "").trim().toUpperCase(),
    clean(r.variety),
    String(r.condition || "").trim().toUpperCase(),
  ].join("|");
}
```

---

## 3. Matriz de Pruebas de Validación Post-Remediación

1. **Prueba de Arrastre ECharts (Drag & Drop):**
   * Arrastrar una barra de poda. Verificar que la barra original permanezca visible, que aparezca el recuadro punteado (*ghost*) con el número de semana sobre el cursor, y que al soltar no desaparezcan las barras del gráfico.
2. **Prueba de Filtro por Sector:**
   * Filtrar por un sector específico. Comprobar que los bloques del presupuesto no se reduzcan a 0 ni se vuelvan grises por error.
3. **Prueba de Módulos Multivariedad:**
   * Mover una variedad en modo "Ver variedad", volver al modo módulo, y verificar que no se sobreescriban las demás variedades al editar.
4. **Prueba de Resistencia en `/api/podas`:**
   * Consultar `/api/podas` con módulos alfanuméricos (`TEST BLOCK`, `I+D`). Verificar respuesta HTTP 200 JSON sin error 500.

