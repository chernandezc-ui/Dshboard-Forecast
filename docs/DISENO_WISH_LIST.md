# Diseño: pantalla "Wish List" (deseo comercial vs. presupuesto y escenarios, con precio)

**Proyecto:** Dashboard Presupuesto Arándano (Evergreen V6 EDITABLE)
**Fecha:** 2026-10-05
**Estado:** **IMPLEMENTADO** (2026-10-05) y verificado con los Excel reales en Chrome y Edge. Ver "Registro de implementación" al final.

> **Actualización 12/10/2026 — ya no es una pantalla propia.** El Wish List se unió a Escenarios en una sola pantalla, «Escenarios y Wish List» (ver la décima tanda de `CAMBIOS_2026-10-07.md`). **Siguen vigentes:** la lectura de la hoja «Wish List», el cálculo (wish = kg del bloque × curva de su grupo, OZ BLUE por «Aporte_Licenciatario», cobertura, faltante, exceso), la tabla de precios y el ingreso (precio × cantidad) y el efecto de la poda (apéndice). **Ya no rigen:** la decisión 1 (pantalla propia y botón propio en el menú), la 2 («en esta pantalla no se editan escenarios»: ahora se editan en la misma pantalla), la 4 (filtros propios Campaña/Licenciatario/Condición: ahora una sola barra con los ocho filtros; con otros filtros el wish se reparte en proporción y se avisa) y la descripción de la pantalla de la sección 4. Hoy es la pestaña «Wish List» de esa pantalla (junto a la pestaña «Escenarios»). Lo nuevo: vista «Comparar escenarios» (kilos, precio medio e ingreso), filtros rápidos Condición y Breeder y «agrupar por» Breeder/Condición.

---

## 1. Objetivo

Una pantalla propia, **"Wish List"**, que muestre en una sola vista:

1. El **Wish List** (curva semanal que desea el área comercial).
2. El **presupuesto base** y la curva del **escenario** que se está ajustando en la pantalla *Escenarios* (más los escenarios guardados que se quieran comparar).
3. Un apartado para **introducir el precio** (USD/kg) por semana y condición, para estimar el **ingreso**.

Regla de uso acordada: **todo lo que se mueva en Escenarios se refleja aquí al instante; en esta pantalla no se editan escenarios.**

---

## 2. Qué es el Wish List (hallazgos verificados en los Excel)

### 2.1 La hoja "Wish List" de `automatización del forecast.xlsx`
- 87 filas × (6 columnas de clave + 53 semanas). Sin fórmulas; sin Tabla de Excel; encabezado real en la **fila 2** (la fila 1 solo dice "Año 1"/"Año 2").
- Columnas: `Año` (25…33 = campañas 25/26…33/34), `Criterio` (siempre "WISH LIST"), `Condicion`, `Aporte_Licenciatario`, `Licenciatario_STD`, `Licenciatario_Detallado`, y 53 columnas de semana: 17…52 ("Año 1") y 1…17 ("Año 2").
- **Cada fila suma exactamente 100 %** (87 de 87). Cada valor es **el porcentaje de los kg totales de la campaña de ese grupo (licenciatario × condición) que se desea en esa semana.**
- Licenciatarios STD presentes: HORTIFRUT, OZ BLUE, SEKOYA (detallado NORTH BAY), LIBRE. OZ BLUE viene partido en dos filas detalladas, `OZ ACP` y `OZ UE`, con `Aporte_Licenciatario`:

| Campañas | Condición | OZ ACP | OZ UE |
|---|---|---|---|
| 25/26 – 27/28 | Convencional | 50 % | 50 % |
| 28/29 – 33/34 | Convencional | 70 % | 30 % |
| 26/27 | Orgánico | 100 % | 0 % |
| 27/28 | Orgánico | 50 % | 50 % |
| 28/29 – 33/34 | Orgánico | 70 % | 30 % |

  (En 25/26 no hay filas OZ BLUE Orgánico.) En cada caso los pesos suman 100 %.

### 2.2 Cómo lo usa el Excel original de presupuesto (`2.- F-PYA.001 …xlsx`)
- `Distribución Semanal!O565 = O651/$BJ651 × AVERAGEIFS($BJ$556:$BJ$563, condición, breeder)`: la fila manual de toneladas se **normaliza dividiendo por su propio total** (`$BJ651`) y se **multiplica por el total del presupuesto de ese licenciatario y condición**.
- Por eso el total de la fila `WISH LIST` (`BJ642` = 29,370.24 t) es igual al total del presupuesto (`BJ641` = 29,370.24 t): **el wish cambia solo cuándo, no cuánto.**
- Los grupos sin curva wish (fila "Test Block", `O572 = O563`) se dejan **iguales al presupuesto** (neutros) para no perder volumen.
- Precio en el Excel original: tabla semanal en USD/kg por licenciatario + variedad + condición (`Distribución Semanal!F664:BG678`), promediada en la fila 679 (promedio simple). El forecast **no trae precios**.

### 2.3 Cobertura de los datos reales (forecast vs. wish)
- 70 curvas (campaña × condición × licenciatario STD) tras combinar OZ ACP/OZ UE.
- Cobertura del presupuesto por curvas wish: **100 %** en 26/27 – 33/34; **99.9 %** en 25/26 (faltan 32 t de LIBRE Convencional).
- La hoja trae filas para (32/33 y 33/34, Orgánico, HORTIFRUT) que no tienen toneladas en Programacion: no afectan.
- 15 bloques (695 t entre todas las campañas; 112 t en 26/27) **no tienen curva de cosecha** en el presupuesto, así que su kg semanal es 0 (aviso ya existente en el Simulador).

---

## 3. Decisiones acordadas con el usuario

| # | Decisión |
|---|---|
| 1 | **Pantalla propia** (nuevo botón "Wish List" en el menú, bajo "Escenarios"). |
| 2 | **Mover cosas se hace en Escenarios**; esta pantalla solo refleja (no edita escenarios). |
| 3 | **Precio por semana y condición** (Convencional / Orgánico × 52 semanas), ingreso manual. |
| 4 | **Filtros propios: Campaña, Licenciatario, Condición** (opción A). El wish solo existe por esas tres dimensiones, así que no hay que aproximar por módulo o variedad. |
| 5 | **Fórmula del wish (confirmada por el usuario):** el porcentaje es del **kg total de la campaña** de ese grupo. Ej.: semana 13 con 2.0 % en la campaña 26 → `2 % × kg totales`. |
| 6 | Wish de cada bloque = `kg totales del bloque (presupuesto, Programacion "t") × curva wish de su grupo`. No depende de los ajustes del escenario. |

Interpretación a tener presente: "kg totales" = **kg totales del presupuesto de la campaña** (columna `t` de Programacion). Si algún día se quisiera usar lo realmente cosechado, sería un cambio aparte (ver sección 11).

---

## 4. Experiencia de usuario (la pantalla)

Botón nuevo **"✦ Wish List"** en el menú; título "Wish List y Precio" / subtítulo "Deseo comercial por semana vs. presupuesto y escenarios · ingreso estimado".

1. **Barra de filtros** (mismo estilo de casillas que el resto): Campaña (por defecto la actual del calendario, p. ej. 26/27), Licenciatario, Condición.
2. **6 tarjetas:**
   - *Wish (t)* — total del wish de la selección.
   - *Escenario (t)* — total del escenario actual y su Δ % contra el presupuesto base.
   - *Cobertura del wish (%)* — qué parte del deseo semanal cubre el escenario (con la del presupuesto base al lado).
   - *Semana pico* — del escenario y del wish (ej. "S38 vs S41").
   - *Faltante / Exceso (t)*.
   - *Ingreso estimado (USD)* — del escenario, con su Δ contra el base. Si faltan precios: "—" y aviso.
3. **Gráfico semanal (t/semana):** línea **Wish List** (violeta, discontinua gruesa), **Presupuesto base** (gris punteada), **Escenario actual** (verde con área) y los **escenarios guardados** marcados (con su color). Opción "Mostrar precio": líneas de precio (USD/kg) en un eje derecho.
4. **Chips de escenarios guardados** (arriba del gráfico): marcar/desmarcar cuáles se comparan. Comparten el mismo conjunto (`state.compare`) que Escenarios, con el mismo tope.
5. **Gráfico de brecha por semana:** barras *Escenario actual − Wish* (rojo = falta, verde = sobra).
6. **Tabla "Comparación de escenarios":** filas: Presupuesto base, Escenario actual y cada escenario marcado. Columnas: Total t · Δ % vs base · Cobertura % · Faltante t · Exceso t · Ingreso USD.
7. **Tabla semanal:** Semana · Mes · Wish t · Base t · Escenario t · Brecha t · Precio Conv. · Precio Org. · Ingreso USD (escenario).
8. **Apartado "Precios (USD/kg)":** tabla de 52 filas (Semana, Mes, Convencional, Orgánico), editable estilo hoja de cálculo (pegar desde Excel; doble clic para editar); "Rellenar…" (condición, semana desde/hasta, precio); "Limpiar precios"; "Descargar / Importar precios (.json)". Se guarda solo en el navegador.
9. **Avisos siempre visibles** (nunca se ocultan aproximaciones — ver sección 8).

Estados vacíos: sin presupuesto → "Sube un presupuesto…"; presupuesto sin hoja Wish List (incluye presupuestos guardados antes de este cambio) → "El Excel cargado no trae la hoja «Wish List». Vuelve a subir el Excel de forecast."; selección sin bloques → mensaje claro.

---

## 5. Datos: lectura de la hoja

**Dónde:** dentro de `buildBudgetFromEntries()` (app.js), que usan tanto la carga normal del presupuesto como la carga combinada. Hoja **opcional**: se busca por nombre que contenga "wish" (sin acentos/mayúsculas). Si no existe, `data.wish = null` y el resto sigue igual.

**Lector propio** (la hoja no es Tabla y el encabezado está en la fila 2): se usa `parseSheetGridXml` y se leen las filas por posición:
- Fila 2: nombres de columna A–F (`Año`, `Criterio`, `Condicion`, `Aporte_Licenciatario`, `Licenciatario_STD`, `Licenciatario_Detallado`) y desde la columna G los **números de semana**.
- Filas 3…: se usan solo las filas con `Criterio` = "WISH LIST" (sin importar mayúsculas); las demás se cuentan y se ignoran.

**Construcción de curvas** (función pura `buildWishCurves(grid)`):
1. Clave del grupo: `año | condición sin acentos en minúscula | licenciatario STD sin acentos en minúscula`.
2. Cada semana de la fila se ubica en su casilla con `campaignWeekToIndex(semana)` (1–52 → 0–51). La semana 17 aparece dos veces (inicio y final de la ventana de 53 columnas): ambas casillas se **suman**; en los datos reales nunca hay valor en las dos a la vez.
3. `curva[clave][i] += Aporte × porcentaje[i]` (mezcla ponderada por `Aporte_Licenciatario`; para HORTIFRUT, SEKOYA y LIBRE el aporte es 100 % y la curva queda igual).
4. Al final: si la suma de aportes del grupo no es ≈ 100 % (±0.1 %) o la curva no suma ≈ 100 %, se **normaliza** (dividir por su total, igual que el Excel) y se registra un aviso. Si el total es 0, la curva se descarta con aviso.
5. Resultado en `DATA.wish = { curves: { clave: number[52] }, labels: { clave: {year, condition, licenciatario} }, stats: {…} }`. Al ir dentro de `DATA` se guarda **junto con el presupuesto** en el navegador sin tocar `persistBudget`. `emptyDataset()` agrega `wish: null`.

`stats.wish` (para "Carga de Datos"): filas leídas, curvas, campañas cubiertas, grupos con aviso, grupos del presupuesto sin curva.

---

## 6. Cálculos (funciones puras en `wishlist.js`)

Todo en kg internamente; se muestra en toneladas (igual que el Simulador).

**Bloques de la selección:** `filterRows(rows, WISH_FILTER_FIELDS)` (Campaña, Licenciatario, Condición). Se calcula **por condición** (Convencional, Orgánico, otras si existieran) para poder aplicar el precio correcto y luego se suma.

**Wish de un bloque `r`:**
- `año = parseInt(r.campaign)`; clave = `año | cond | lic`.
- Con curva: `wish[i] = r.kg × curva[i]` (`r.kg` = kg totales del presupuesto del bloque).
- Sin curva: **neutro** — `wish[i] = r.weekly[i]` (igual que el presupuesto) y el bloque queda marcado `sinWish` para el aviso.

**Base:** `aggregate(rs).base`. **Escenario actual:** `aggregate(rs).cur` (usa `state.overrides`). **Guardados:** `aggregate(rs, s).cur` por cada `s` de `state.compare`. Son las funciones que ya usa el Simulador, sin cambios.

**Indicadores** de una serie `S` contra el wish `W` (52 semanas):
- `Total = ΣS`; `Δ % vs base = ΣS/Σbase − 1`.
- `Cobertura = Σ min(Sᵢ, Wᵢ) / ΣW` (vacío si `ΣW = 0`).
- `Faltante = Σ max(0, Wᵢ − Sᵢ)`; `Exceso = Σ max(0, Sᵢ − Wᵢ)`.
- `Pico` = semana y valor del máximo de `S` (y del `W`).
- `Brecha semanal = Sᵢ − Wᵢ`.
- `Ingreso = Σᵢ Σ_cond kg(cond, i) × precio(cond, i)` en USD. Semanas con kg > 0 y sin precio: **no suman** y se cuentan (`semanasSinPrecio`, `kgSinPrecio`) para el aviso. Una celda vacía **nunca** se trata como 0.

**Consecuencia declarada:** como el wish usa los kg totales y el Base/Escenario solo los kg que están repartidos por semana, **los kg sin repartir (bloques sin curva de cosecha, o con curva incompleta) cuentan en el wish pero no en la oferta**. En los datos actuales son 2 bloques sin curva y ninguna curva incompleta (26/27: 112 t). Aparecen como faltante y se avisa. La cifra del aviso se calcula como `Σ kg totales − Σ kg repartidos por semana` de la selección.

---

## 7. Precio

- Estructura: `state.prices = { "Convencional": number|null [52], "Orgánico": number|null [52] }`, guardado en `localStorage` bajo `acp_dashboard_prices_v1`, **independiente del presupuesto** (no se borra al recargar el Excel).
- Edición: Tabulator en modo hoja de cálculo (mismos ajustes del Editor de Ajustes: rango, copiar/pegar, doble clic para editar, editor numérico sin spinner `numericTextEditor`). Valores aceptados: vacío o número entre 0 y 100; coma decimal permitida; lo demás se rechaza.
- "Rellenar…": aplica un precio a una condición entre dos semanas. "Limpiar precios": pide confirmación.
- "Descargar / Importar precios (.json)": respaldo y traslado (patrón ya usado por los escenarios). **Importante porque TI borra los datos del navegador.** (La solución definitiva será el archivo de proyecto / base de datos local ya propuesta en `archivados/INFORME_BASE_DE_DATOS_LOCAL.md`.)
- Un solo precio por semana y condición para **todas las campañas** (v1). La estructura permite separarlo por campaña más adelante.

---

## 8. Avisos y casos borde (siempre visibles, nunca ocultar aproximaciones)

| Situación | Qué se muestra |
|---|---|
| Grupo del presupuesto sin curva wish (hoy: 32 t LIBRE Convencional en 25/26) | "N t de «LIBRE · Convencional» no tienen curva Wish List para 25/26: se muestran igual que el presupuesto." |
| OZ BLUE en la selección | "OZ BLUE se arma combinando OZ ACP y OZ UE según el Aporte (p. ej. 70 % / 30 %)." |
| kg sin repartir por semana (hoy 112 t en 26/27, por 2 bloques sin curva de cosecha) | "X t del presupuesto no están repartidos por semana (bloques sin curva de cosecha o con curva incompleta): cuentan en el Wish pero no en Base/Escenario, por eso aparecen como faltante." |
| Escenario igual al base | "Aún no hay ajustes en Escenarios: el escenario actual es igual al presupuesto." |
| Faltan precios | "Faltan precios en N semanas con cosecha: el ingreso es parcial (X t sin precio)." |
| Varias campañas marcadas | "Estás sumando varias campañas en el mismo eje de 52 semanas." |
| Curva wish con aportes/total ≠ 100 % | Aviso en "Carga de Datos" indicando el grupo y que se normalizó. |
| Licenciatario o condición vacíos (presupuestos .csv) | Sin curva → neutro con aviso; sin precio → ingreso parcial. |
| Presupuesto guardado antes de este cambio | Mensaje de volver a subir el Excel (no se inventa nada). |

---

## 9. Integración técnica (cambios puntuales, sin reescribir)

| Archivo | Cambio |
|---|---|
| **`wishlist.js` (nuevo)** | `buildWishCurves`, cálculo del wish y de los indicadores, render de la pantalla (tarjetas, gráficos, tablas, chips), tabla de precios y su guardado. Depende de globals ya existentes: `$`, `rows`, `DATA`, `state`, `aggregate`, `filterRows`, `getFilterValue`, `fillCheckboxFilter`, `renderDynamicChart`, `weeks`, `months`, `fmt`, `f1`, `uniq`, `campaignOrder`, `currentCampaignLabel`, `closestAvailableCampaign`, `campaignWeekToIndex`, `showToast`, `numericTextEditor`, `renderScenarios`, `renderSim`. Se carga después de `escenario.js` y antes de `app.js`. |
| `app.js` | (a) `buildBudgetFromEntries`: leer la hoja y poner `data.wish` + `stats.wish`. (b) `emptyDataset`: `wish: null`. (c) `setHeader`: título de la pantalla. (d) Manejador de pestañas: al entrar a `wish` → `renderWish()` y redibujar la tabla de precios; al volver a `sim` → `renderScenarios(); renderSim();` para sincronizar los escenarios marcados. (e) `applyDataset`: refrescar filtros de la pantalla. (f) `renderBudgetSummary`: una línea con el estado del Wish List. (g) `renderDynamicChart`: **eje derecho opcional** (`series[].axis = 'right'`, `rightAxisLabel`, formateador por serie) sin cambiar el comportamiento de los demás gráficos. |
| `index.html` | Botón de menú, `<section id="page-wish">`, 3 contenedores de filtro, y el `<script src="wishlist.js">`; subir las versiones de `app.js` y `styles.css`. |
| `filtros.js` | `WISH_FILTER_FIELDS` = `wCampaign`, `wLicenciatario`, `wCondition` (mismo motor genérico que usan Escenarios e Histórico). |
| `styles.css` | Unas pocas reglas (barra de filtros de 3 columnas, chips, colores de brecha). |
| `escenario.js` | **No se modifica.** Solo se llaman sus funciones. |

Notas técnicas verificadas: ECharts 5.5.0 (admite `yAxisIndex` y `valueFormatter` por serie); `aggregate()` ya acepta un subconjunto de filas y un escenario guardado; `SCENARIO_COMPARE_LIMIT` = 4.

---

## 10. Verificación (con los Excel reales, en el navegador, antes de dar algo por terminado)

**Lectura**
- 87 filas → **70 curvas**; todas suman 100 % tras la mezcla; cero avisos de normalización con los datos actuales.
- Comparación independiente (Python con openpyxl) de al menos 5 curvas completas, incluida una de OZ BLUE (70/30) y otra de 28/29 Orgánico.

**Cálculo — valores de referencia (26/27, sin filtros extra, sin ajustes)**
- Wish total ≈ **27,424 t** (= Σ `t` de Programacion 26/27); Base total ≈ **27,312 t**; diferencia **112 t** (bloques sin curva de cosecha).
- Pico Base **S38 ≈ 1,483 t**; pico Wish **S38 ≈ 1,107 t**; cobertura ≈ **78 %**.
- 27/28: pico Wish **S41 ≈ 1,445 t** frente a Base S38 ≈ 2,231 t.
- 25/26: se muestra el aviso de 32 t sin curva wish.
- Invariante: para cada campaña, Wish total = Σ `t` de los bloques **con** curva wish + Σ kg repartidos de los bloques neutros (±0.01 t). En 26/27 (todos los bloques tienen curva wish) = Σ `t` de Programacion. En 25/26 los 2 bloques neutros (LIBRE Convencional, 32 t) no tienen reparto semanal, así que el Wish queda en ≈ 25,447 t.

**Reflejo de escenarios**
- Mover una semana de poda en Escenarios → abrir Wish List: la curva del escenario cambia; la del wish **no**.
- Marcar un escenario guardado en Wish List → aparece marcado en Escenarios (y al revés).
- Después de visitar Wish List, las notas del Simulador siguen correctas.

**Precio**
- Cargar precios de prueba; el ingreso coincide con un cálculo independiente (Σ kg × precio).
- Celda vacía no suma; el aviso cuenta bien las semanas sin precio.
- Recargar la página: precios y curvas wish siguen ahí. Descargar → borrar → importar: quedan iguales.

**Regresión**
- El gráfico de Escenarios y de Histórico se ven y funcionan igual (por el eje derecho opcional).
- Sin errores en consola; revisar en pantalla ancha y angosta.

---

## 11. Fuera de alcance (a propósito, para no inflar esta versión)

- Editar las curvas wish dentro de la página.
- Sugerencias automáticas de qué poda mover para acercarse al wish.
- Precio por campaña, por licenciatario o por variedad.
- Vista acumulada (% acumulado de la campaña).
- Usar los kg realmente cosechados como base del wish (la hoja "Curvas en ejecución" del mismo Excel parece traer ejecución real por módulo y variedad; se revisa aparte).
- Persistencia más robusta (archivo de proyecto / SQLite): ver `archivados/INFORME_BASE_DE_DATOS_LOCAL.md`. Para el archivo estandarizado se agregarán las hojas `Wish_List` y `Precios`.

---

## 12. Supuestos por defecto pendientes de visto bueno

| # | Supuesto | Estado |
|---|---|---|
| A | "Aporte_Licenciatario" son los pesos para combinar OZ ACP y OZ UE dentro de OZ BLUE. | Por confirmar |
| B | Un grupo sin curva wish se muestra neutro (igual al presupuesto) y con aviso. | Por confirmar |
| C | "Kg totales de la campaña" = kg totales del presupuesto (Programacion `t`) de ese grupo; el wish no cambia al mover el escenario. | Confirmado en la forma; la lectura "presupuesto" por confirmar |
| D | Un solo precio semanal por condición para todas las campañas. | Por confirmar |

---

## 13. Registro de implementación (2026-10-05)

### Archivos tocados
| Archivo | Cambio |
|---|---|
| `wishlist.js` **(nuevo, v5)** | Lectura de la hoja, cálculo, pantalla, chips, tablas y panel de precios. |
| `app.js` (v93) | `buildBudgetFromEntries` lee la hoja (si falla, el presupuesto se carga igual); `emptyDataset` con `wish: null`; aviso en el resumen de carga y en la ventana de calidad de datos; título de la pantalla; render al entrar a la pestaña; `wishOnDataset()` en `applyDataset`; `initWishModule()` al arrancar; eje derecho opcional en `renderDynamicChart`. |
| `index.html` | Botón "✦ Wish List", `<section id="page-wish">`, nota en "Carga de Datos", script y versiones. |
| `filtros.js` (v7) | `WISH_FILTER_FIELDS` (Campaña, Licenciatario, Condición). |
| `styles.css` (v51) | Reglas de la pantalla (al final del archivo). |
| `escenario.js` (v30) | **Un arreglo extra, no previsto en el diseño** (ver abajo). |

### Diferencias respecto al diseño
- La tarjeta "Faltante / Exceso" quedó como **"Faltante"** (valor principal) con los "sobran X t" debajo.
- Los **chips** de escenarios guardados repintan Escenarios (`renderScenarios` + `renderSim`) al marcar/desmarcar; no hizo falta tocar el manejador de pestañas para volver a Escenarios.
- Colores de las líneas de precio: dorado y café (a propósito distintos de los de los escenarios).
- La nota de OZ BLUE indica campaña y condición de cada mezcla (p. ej. "OZ BLUE 26/27 Convencional: OZ ACP 50% + OZ UE 50%").
- La tabla de precios escucha **`dataChanged`** (no `cellEdited`) y espera a que termine el evento antes de sincronizar: el pegado por rango de Tabulator actualiza las filas con `row.updateData()`, que no dispara `cellEdited`.

### Arreglo extra en Escenarios (error que ya existía)
Al **pegar** (Ctrl+V desde Excel) un valor en "Semana poda" o "kg/planta" del Editor de Ajustes, la celda mostraba el valor nuevo pero **no se creaba el ajuste** (`state.overrides` no cambiaba, y el gráfico y los KPIs tampoco). Misma causa que arriba. Se agregó un manejador de `clipboardPasted` en `escenario.js` (junto a `cellEdited`) que valida igual que el editor (solo filas editables con el filtro actual, poda 1–52, kg/planta ≥ 0), restaura las columnas de solo lectura y aplica el ajuste. Verificado: poda pegada → ajuste creado y KPI "Pico" cambia (474.7 → 386.9 t); valores fuera de rango o texto → se rechazan; coma decimal → se acepta; pegar el valor base → el ajuste desaparece; fila fuera del filtro → se ignora.

### Verificación realizada (datos reales: `automatización del forecast.xlsx`)
- **Lectura:** 87 filas → **70 curvas**; avisos de calidad: 1 grupo sin curva wish (LIBRE Convencional 25/26, 32 t).
- **Cálculo independiente (Python/openpyxl, sin usar el código nuevo):** curvas wish de 26/27, 28/29 (mezcla OZ 70/30) y 33/34 coinciden con la pantalla (diferencia máxima 0.0005 kg = redondeo del archivo de comparación).
- **Valores de referencia en pantalla (26/27, sin ajustes):** Wish 27,424 t · Base/Escenario 27,312 t · pico Base S38 1,483.5 t · pico Wish S38 1,107.3 t · cobertura 78 % · 112 t sin repartir. Filtro OZ BLUE: 4,356 t (= Σ `t` de esos bloques); OZ BLUE Orgánico: 2,511 t.
- **Reflejo de escenarios:** mover una poda en Escenarios cambia la curva del escenario y no cambia la del wish ni la del base; el escenario guardado aparece como chip y en la tabla de comparación; tope de 4 escenarios respetado y sincronizado con Escenarios.
- **Precio:** ingreso del presupuesto base (USD 158.1 M con precios de prueba) igual a un cálculo independiente; celda vacía = sin precio (no 0); valores inválidos se rechazan con aviso; coma decimal aceptada; pegado de un rango desde Excel, Supr/Retroceso y edición por teclado funcionan; descargar → limpiar → importar deja los precios idénticos; los precios y las curvas wish sobreviven a recargar la página.
- **Estados vacíos:** sin presupuesto, presupuesto de .csv (sin hoja Wish List) y "Borrar datos cargados".
- **Regresión:** las 4 pantallas cargan sin errores en Chrome y Edge; los gráficos de Escenarios e Histórico siguen con un solo eje; sin desbordamiento horizontal en 390 px de ancho. Rendimiento: ~40 ms por repintado de la pantalla (~60 ms con todas las campañas).
- El único 404 de la consola es `favicon.ico` (el proyecto no tiene uno; no relacionado).

### Pendiente / a tener presente
- Los supuestos A–D de la sección 12 siguen por confirmar (se implementaron con el valor por defecto indicado).
- Los precios se guardan solo en el navegador: como TI borra los datos del navegador, conviene usar "Descargar" para tener respaldo (la solución definitiva es el archivo de proyecto / base local propuesta en `archivados/INFORME_BASE_DE_DATOS_LOCAL.md`).

---

**Cambio de unidad (05/10/2026):** todo el dashboard (Escenarios, Wish List, Histórico) muestra los totales en **kg** en lugar de toneladas. Internamente ya se calculaba en kg; solo cambió la presentación. La productividad se mantiene en **t/ha** (igual que el Excel) y el precio en USD/kg.

---

**Eje de semanas de corrido (05/10/2026):** los gráficos y tablas semanales (Escenarios, Wish List y Curvas históricas) ya no van de la semana 1 a la 52. El eje empieza donde empieza la cosecha y termina donde acaba, cruzando el cambio de año (ej. 26/27: S20 de 2026 → S14 de 2027, 47 semanas), como la hoja "Distribución Semanal" del Excel (semanas 16 → 52 → 1 → 15). Se calcula con `weekWindow()` (`calendario.js`): busca la racha más larga de semanas sin datos y arranca justo después; si hay datos todo el año, corta en la semana más baja. Con cualquier filtro se recalcula; nunca recorta datos. El **presupuesto base ya no se dibuja en los gráficos** (sigue en las tablas y en los KPI). Los meses por semana siguen el Excel (ENE 1-5, FEB 6-9, MAR 10-13, ABR 14-18, MAY 19-22, JUN 23-26, JUL 27-31, AGO 32-35, SET 36-40, OCT 41-44, NOV 45-48, DIC 49-52).

---

**Efecto de la poda en los kg (07/10/2026):** el Wish List suma un panel junto a la curva (escenarios guardados) y avisos en una pastilla «Avisos (n)». Con la matriz de semanas óptimas de poda cargada (`matrizPoda.js`, Año Neutral), al mover una poda en Escenarios los kg se corrigen solos: `kg × f(poda nueva) ÷ f(poda del presupuesto)`, sin controles. El precio no se mueve por ahora (solo cambian los kg). Detalle, justificación con las fórmulas del Excel y verificación: `CAMBIOS_2026-10-07.md` (quinta tanda y su ajuste). Esto cambia el punto 6 de la sección 4 (chips → panel) y agrega la columna «Δ kg poda» a la tabla de comparación.
