# Filtros estándar y "Limpiar filtros"

**Proyecto:** Dashboard Presupuesto Arándano (Evergreen V6 EDITABLE)
**Fecha:** 2026-10-06
**Estado:** implementado y verificado en el navegador (ver "Verificación").

Este documento deja por escrito el cambio de los filtros: antes vivían en cajones laterales ("Filtros", "Más filtros"); hoy son barras fijas dentro de cada página (así lo describen los comentarios de `escenario.js` y `app.js`; `archivados/DOCUMENTACION_Y_PLAN_REESTRUCTURACION.md` todavía habla de los cajones, que ya no existen en el código).

---

## 1. Orden y nombres estándar

En **todas** las páginas los filtros van en este orden, con estos nombres. Cada página usa los que le corresponden:

| # | Filtro | Campo de la fila | Escenarios | Wish List | Gantt de Poda | Histórico |
|---|---|---|:-:|:-:|:-:|:-:|
| 1 | Campaña | `campaign` | ✓ | ✓ | ✓ | ✓ |
| 2 | Empresa | `company` | ✓ | | ✓ | ✓ |
| 3 | Sector | `sector` | ✓ | | ✓ | ✓ |
| 4 | Módulo | `module` | ✓ | | ✓ | ✓ |
| 5 | Variedad | `variety` | ✓ | | ✓ | ✓ |
| 6 | Condición | `condition` | ✓ | ✓ | ✓ | ✓ |
| 7 | **Breeder** | `licenciatario` | ✓ | ✓ | ✓ | ✓ |
| 8 | Ingeniero | `engineer` | ✓ | | ✓ | |

- **Breeder** es solo el nombre en pantalla de lo que el código llama `licenciatario`: el valor estándar de la columna **"Licenciatario STD"** de Programacion (SEKOYA, HORTIFRUT, OZ BLUE, LIBRE), el mismo que usa Wish List. Los nombres de columna del Excel no cambian.
- **Wish List** se queda con Campaña, Breeder y Condición porque el wish solo existe por esas tres (decisión 4 de `DISENO_WISH_LIST.md`).
- **Ingeniero** va al final, donde exista.
- La definición vive en un solo lugar: `ESCENARIO_FILTER_FIELDS`, `WISH_FILTER_FIELDS`, `GANTT_FILTER_FIELDS` y `HISTORICO_ALL_FILTER_FIELDS` en `filtros.js`.

## 2. Los filtros se afectan entre sí (cascada cruzada)

Cada filtro muestra **solo lo que existe con lo elegido en los demás filtros de su página** (`cascadeFilters`, `filtros.js`):

- Campaña 25/26 → Empresa, Sector, Módulo, Variedad, Breeder y Condición solo muestran lo que tuvo 25/26.
- También al revés: elegir la variedad Magica deja en Campaña solo las campañas donde existe Magica.
- Dentro de un mismo filtro, cualquiera de los valores marcados cuenta ("O"); entre filtros distintos deben cumplirse todos ("Y").
- Si una opción ya marcada deja de existir con los demás filtros (marcaste Sector 3 y tenías la campaña 25/26, que no tiene Sector 3), **se desmarca sola y se avisa** con un mensaje ("Se quitó de la selección porque no existe con los demás filtros: …"), para no dejar una selección que da cero filas.
- Antes: Escenarios, Wish y Gantt solo filtraban hacia la derecha (Campaña limitaba al resto, pero no al revés), y los filtros de **Histórico no se limitaban entre sí**: sus listas salían siempre de todo el presupuesto.

### Histórico
Las listas se calculan sobre **presupuesto + histórico de cosecha** (`historyFacetRecords`, `app.js`):
- Las variedades se unifican sin distinguir mayúsculas (`VENTURA` del histórico = `Ventura` del presupuesto; gana el presupuesto).
- Del histórico solo entran las campañas que también están en el presupuesto: la tabla de productividad y los KPIs salen del presupuesto, y ofrecer campañas que solo existen en el histórico las dejaría vacías.
- Breeder y Condición no vienen en el histórico (`BI_Cosecha2`): esas filas simplemente no aparecen al filtrar por esos datos. Nunca se inventan.
- (El filtro "Solo variedades vigentes" se eliminó el 07/10/2026.)
- Se sigue cumpliendo lo de siempre: Campaña, Breeder y Condición acotan la **tabla de productividad**; el gráfico "Curvas históricas" y el donut responden a Empresa/Sector/Módulo/Variedad.

## 3. Franja de filtros activos y "Limpiar filtros"

Debajo de cada barra de filtros hay una **franja** (`renderFilterStrip`, `filtros.js`):

- Muestra los filtros activos como **fichas** (Campaña 26/27, Variedad Magica…). La ✕ de una ficha quita solo ese filtro.
- **✕ Limpiar filtros (n)**: quita todos los filtros **de esa página**. Los filtros de otras páginas son independientes y no se tocan. Queda desactivado cuando no hay filtros.
- **▲ Ver filtros**: sube a la barra completa.
- La franja **se queda fija bajo la barra superior** al bajar por la página (en Escenarios el Editor de Ajustes queda unos 1.300 px más abajo que los filtros: antes había que subir y bajar cada vez). En pantallas medianas (≤ 1180 px) las fichas van en una sola línea con desplazamiento; en celular (≤ 680 px) la franja no es fija.
- Con Campaña en "Todos" (o con varias marcadas) las campañas **no se apilan**: ver la sección 8.

Lo que **no** hace "Limpiar filtros":
- No toca los ajustes de escenario (`state.overrides`) ni los escenarios guardados. Es distinto de "Restablecer todo" del Editor de Ajustes, que sí borra ajustes. Al limpiar en Escenarios el mensaje lo recuerda.
- No toca el selector "Mostrando" de los KPIs ni las campañas marcadas en el gráfico de curvas históricas: son selecciones de vista, no filtros.

## 4. Sector: de dónde sale

El Excel de forecast **no traía Sector**; solo existía en el histórico `BI_Cosecha2.csv`. Cruzado por módulo cubriría 18 de los 34 módulos del presupuesto ("Vivero" cae en 5 sectores y se perdería al recargar). Por eso se decidió:

> **Columna `Sector` dentro de la Tabla de `Programacion`** (opcional), para los filtros Sector de Escenarios, Gantt e Histórico (Wish List no tiene Sector).

- Se lee en `buildFromProgramacion` (`app.js`). Si un mismo bloque trae más de un Sector, se usa el de mayor kg y se avisa en la ventana "Revisión de datos del presupuesto" (igual que la poda).
- Se guarda junto con el presupuesto en el navegador. Un presupuesto guardado antes de este cambio no tiene Sector: el filtro muestra "Sin dato de Sector".
- Al cargar un Excel, "Carga de Datos" dice si trae Sector y para cuántos bloques.
- Para activarlo: en Excel, escribe `Sector` en el encabezado de la columna inmediatamente a la derecha de la tabla de `Programacion` (la Tabla se expande sola) y llena el sector de cada bloque (los sectores que ya conoce el histórico son 3, 4, 5, 6, 8 y 9).
- Los bloques sin Sector no aparecen al filtrar por Sector.
- Pendiente: en Histórico, el filtro Sector sobre la **tabla de productividad** cruza por módulo con los Sectores de `Programacion` (`historySectorAccept`); sin la columna, elegir un Sector deja la tabla sin filas (ya era así antes de este cambio).

## 5. Otro arreglo (Editor de Ajustes)

`editGridBuildData` (`escenario.js`) no pasaba `engineer` a las filas del editor. Como el editor decide qué filas son editables con los mismos filtros que el resto, **con el filtro Ingeniero activo ninguna fila quedaba editable** (por lectura del código). Ahora pasa `sector` e `engineer`: con Ingeniero "Giselle Tixe" quedan 5 filas editables y con Sector 6, 27 (datos de prueba).

## 6. Archivos tocados

| Archivo | Cambio |
|---|---|
| `filtros.js` (v10) | `cascadeFilters`, franja de filtros activos, `clearFilterGroup`, `FILTER_GROUPS`, listas estándar de campos. |
| `index.html` | Barras reordenadas, Sector y Breeder en las 4 páginas, 3 filtros nuevos en Gantt (Sector, Breeder, Condición), franjas, nota de la columna Sector en Carga de Datos. |
| `styles.css` (v61) | Grillas de 8 columnas, estilos de la franja, `.content{overflow-x:clip}` (con `hidden` solo, `position:sticky` no funciona). |
| `escenario.js` (v38) | `refreshFilters` con cascada cruzada; filtro de Sector/Ingeniero en el editor; columna "Breeder"; varias campañas (sección 8); tarjetas de impacto que siguen al filtro. |
| `wishlist.js` (v10), `gantt.js` (v10) | Cascada cruzada; indicadores de Wish por campaña. |
| `app.js` (v106) | Sector de Programacion, `historyFacetRecords`/`historyFilters`, resumen de carga. |

## 7. Verificación (navegador, Excel base + copia con columna Sector de prueba)

- Cascada de Escenarios (4 escenarios de selección) e Histórico (4, con `BI_Cosecha2.csv` cargado) comparada contra un cálculo independiente de fuerza bruta: **0 diferencias**. Costo de recalcular las listas de Histórico: ~14 ms.
- Franja fija: queda a 68 px (justo bajo la barra superior) con la página desplazada a 600, 700 y 1.400 px.
- "Limpiar filtros" en Escenarios, Wish, Gantt e Histórico; ✕ de ficha; "Ver filtros".
- Celular (375 px), 1.000 px y 1.280 px: sin desbordamiento horizontal.
- Sin errores en consola.
- Nota: "Ver filtros" usa desplazamiento suave; en el panel de pruebas la animación no avanzó (el panel no pinta cuadros), así que ese gesto solo se comprobó por cálculo (destino = arriba de la barra).

---

## 8. Varias campañas a la vista (Escenarios y Wish List)

Cada campaña es una temporada distinta (cosecha de mayo a abril del año siguiente): sus semanas **no se pueden sumar** en un mismo eje. Antes, con "Todos" (9 campañas), Escenarios mostraba un pico semanal de 27.367.728 kg (el pico real más alto de una campaña es 4.628.427 kg, la 33/34) y 20.075 "ha productivas" (la misma plantación contada una vez por campaña; el predio real tiene unas 2.900 ha). Wish List calculaba cobertura/faltante/exceso sobre la suma apilada (faltante 7 % más bajo con las 9 campañas).

### Escenarios (`renderSim`, `renderMultiCampaign` en `escenario.js`)
Con **más de una campaña** a la vista:

| Elemento | Qué muestra |
|---|---|
| Base, Escenario, Δ % | Suma de las N campañas (los kg sí se suman). Rótulo: "kg · suma de N campañas". |
| Ha productivas | **Promedio por campaña**. Rótulo: "ha · promedio de N campañas". |
| Productividad | kg totales ÷ ha totales (promedio ponderado). |
| Pico semanal | El de la campaña más alta, con su nombre ("Semana 38 · Sep · campaña 33/34"). |
| Curva semanal | **Una línea por campaña** (escenario actual), con los colores de Histórico; desde la 9.ª campaña la línea va punteada. |
| Resumen por campaña | Tabla nueva: Base, Escenario, Δ kg, Δ %, pico semanal, semana del pico y ha de cada campaña, más el total. |
| Detalle semanal | De **una** campaña, elegida en un selector (por defecto la campaña real de hoy si está entre las elegidas; si no, la más cercana anterior). |
| Escenarios guardados y "Ejecución real" | No se dibujan (serían N líneas por escenario). Su tarjeta de impacto sí funciona. Se dibujan al dejar una sola campaña. |

Con una sola campaña todo queda exactamente como antes. Un aviso azul sobre el gráfico explica lo que se está viendo.

### Wish List (`wishMergeMetrics` en `wishlist.js`)
Cobertura, faltante, exceso, total y pico se calculan **campaña por campaña y luego se suman**; el pico es el de la campaña más alta. Ejemplo con las 9 campañas: faltante 93.382.419 kg (antes 87.141.000 kg) y cobertura 81 % (antes 82 %). El gráfico, la brecha por semana y el detalle semanal **todavía apilan** las semanas: el aviso lo dice y pide marcar una sola campaña (pendiente, opcional: un selector de campaña para esas tres partes).

### Arreglos que salieron al probar
- La tarjeta de impacto (Δ % y kg) de cada escenario guardado **no se actualizaba al cambiar el filtro**: mostraba el total de la selección anterior (por ejemplo 497 M kg con el filtro en 26/27). Ahora se recalcula en cada cambio de filtro.
- Un cambio que redondea a cero se mostraba "-0.0%"; ahora "0.0%" (`fmtDeltaPct`).

### Verificación
Con el Excel base: 1 campaña (26/27) igual que antes; 2 campañas (pico 2.247.546 kg de la 27/28, no 3.742.235); 9 campañas (pico 4.628.427 kg de la 33/34; promedio 2.230,5 ha). El total de la tabla coincide con los KPI y con la tarjeta del escenario guardado (+0,2 % y 67.049.323 kg con 26/27 + 27/28). Wish: 93.382.419 kg de faltante con las 9 campañas, igual al cálculo independiente campaña por campaña.
