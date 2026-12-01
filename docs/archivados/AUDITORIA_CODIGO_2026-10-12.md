# Auditoría del código (12/10/2026): qué se encontró, qué se limpió y qué falta decidir

> **Actualización 28/10/2026:** la revisión más reciente es `AUDITORIA_CODIGO_2026-10-28.md`. Los scripts de este documento (§4) ya están en `docs/herramientas/` (`audit.js`, `audit3.js`, `reach.js`) y leen todos los `.js` de la carpeta.

Revisión de todo el sistema (14 archivos JS propios ≈ 12.400 líneas, `index.html` 848 líneas, `styles.css` 614 líneas). Se hizo en tres pasos: **análisis estático** (sin dependencias, scripts propios), **rastreo en ejecución** (copia instrumentada del código que cuenta qué funciones se ejecutan mientras se recorre la aplicación con los archivos reales) y **limpieza verificada** (cada cambio se comparó contra el comportamiento anterior). El resultado corto: el código está **limpio**; había poco que quitar y casi nada roto. Lo grande que queda es código dormido a propósito (módulos ocultos) y es decisión tuya.

## 1. Lo que se midió

| Revisión | Resultado |
|---|---|
| Declaraciones de primer nivel (funciones y constantes) | 627; **1 sin usar** (`podaSameFactors`) |
| Funciones muertas en cadena (solo las usa otra función muerta, sin contar comentarios) | 0 más |
| Nombres declarados dos veces (choque en el espacio global, los scripts no son módulos) | 0 |
| Eventos enganchados dos veces al mismo elemento | 0 |
| Ids que el JS busca y no existen en `index.html` | 0 |
| `console.log`, `debugger`, `TODO`, `FIXME` | 0 |
| Funciones con el cuerpo idéntico | 0 (sí había 4 «escapadores» de HTML casi iguales y 3 formas de descargar un archivo, ver §2) |
| Variables locales declaradas y nunca leídas | 1 real (`nSaved` en `exportaciones.js`) |
| Ramas imposibles (`if (false)`, `|| true`) | 0 |
| Parámetro sin usar | 1 (`campaign` en `gcalEliminations`, a propósito: ver §3) |
| Reglas de CSS repetidas con el mismo selector | 42 grupos, 102 declaraciones pisadas |
| Clases de CSS que ningún HTML/JS usa | 1 (`.acc-switch`, 9 reglas) y `.active-filter-row`, que solo usaba un contenedor vacío |

**Rastreo en ejecución:** se instrumentaron 430 funciones (4 con firma de varias líneas no se pudieron) y se recorrieron las 4 pantallas, todos los modos y pestañas, el Editor (poda, kg/planta digitado, pegado), el Gantt, escenarios (guardar, copia, comparar, duplicar, descargar, importar, eliminar), precios, curvas propias, matriz de poda, filtros, cajón de datos, plantillas y los cuatro botones de Excel, con el presupuesto, el histórico (`BI_Cosecha2.xlsx`), las fechas de siembra y la matriz reales. **391 funciones se ejecutaron y 39 no**; en ninguna carga hubo errores.

Las 39 que no se ejecutaron:

| Grupo | Funciones | Por qué |
|---|---|---|
| Gráficos de campaña ocultos | 19 de `historicoGraficos.js` (todas) y, en `app.js`, `renderHistoryChart`, `renderProductivitySummary`, `productivitySummaryRows` | `#histAnalytics` tiene el atributo `hidden`: el módulo no se dibuja (ver §3, D1) |
| Cascada de 3 niveles pausada | `yieldEstimateTooltip` | Con `YIELD_FALLBACK_ENABLED = false` nada es «estimado» |
| Presupuesto guardado con lector viejo | `refreshStaleBudget`, `loadBudgetSource`, `persistedParserVersion` | Solo corren al abrir con un presupuesto guardado por una versión anterior |
| Archivo combinado con hoja de histórico | `readSheetObjects` | El forecast de prueba no trae la hoja `Historico_Cosecha` |
| Interacción que el recorrido automático no hace | `hideDataQualityModal` (botón/Esc/clic fuera), `ganttEditShowGhost`/`ganttEditWhyNot` (arrastre), `undoReset`, `ocFundo`, `ocRealPoints`, `ocDelete`, `mcEditCurve`, `podaMatrixFromObjects`, `podaMatrixResetVariety`, `podaMatrixResetAll`, `wishMergeMetrics` (varias campañas) | Tienen quien las llame; son ramas de uso que no se simularon (el arrastre real con ratón y «Deshacer» sí se probaron a mano el 12/10) |

## 2. Lo que se limpió (todo verificado)

| Qué | Dónde | Detalle |
|---|---|---|
| **Una sola función para escapar HTML** | `filtros.js`, `gantt.js`, `ganttcal.js`, `wishlist.js` | Había `filterEsc`, `ganttEsc`, `wishEsc` y `escapeHtml` idénticas salvo la comilla simple. Quedó `escapeHtml` (`notificaciones.js`): 59 usos renombrados. Efecto: la comilla simple ahora también se escapa (`&#39;`), que es más seguro y se ve igual. |
| **Una sola función para descargar archivos** | `notificaciones.js` (`downloadBlob`), `app.js`, `exportarExcel.js` | CSV, JSON y Excel repetían el mismo bloque «crear enlace, clic, liberar». Ahora pasan por `downloadBlob` (libera el enlace a los 2 s, no al instante). |
| **Totales del Histórico calculados una vez** | `app.js`, `productivityModel` | La matriz acumulaba sus propios totales mientras `productivityTotals` hacía lo mismo para las tarjetas. Ahora la matriz usa `productivityTotals` (≈25 líneas menos y se quitó `totalHa`, que nadie leía). |
| **Código sin uso** | `matrizPoda.js`, `exportaciones.js` | `podaSameFactors` y la variable `nSaved`. |
| **HTML y CSS sin uso** | `index.html`, `styles.css` | El contenedor vacío `#historyFilterTags` (ningún JS lo llenaba) y `.active-filter-row`; nueve reglas de `.acc-switch` (un interruptor que ya no existe); un comentario que citaba una clase inexistente. |
| **CSS repetido** | `styles.css` | 102 declaraciones que otra regla posterior con el mismo selector y contexto ya pisaba, y 19 reglas que quedaron enteras vacías: 63.573 → 61.193 bytes (−3,7 %). El script demuestra que el efecto final por selector es el mismo (se respeta `!important`). |
| **Error de la consola: «No matching column found: week»** | `matrizCurvas.js` | El título de la columna «Semana» de las curvas propias se cambiaba antes de que la tabla terminara de construirse, así que fallaba en silencio y el título inicial no se aplicaba. Ahora se aplica cuando la tabla está construida (`ocWeekTitle`). |
| **Avisos de Tabulator «headerSort con selectableRangeColumns»** | `escenario.js` | Las dos columnas ocultas de orden del Editor (`_rank`, `_ord`) no desactivaban la ordenación del encabezado y generaban 2 avisos por cada reconstrucción. Quedan solo los 2 avisos de Tabulator por las columnas congeladas, que no se pueden evitar. |

**Cómo se comprobó que nada cambió:**
- **Cálculos del Histórico:** 5 casos de filtro (todas, 26/27, Orgánico, Biloxi, módulo 4) comparados antes/después con kg, t/ha, kg/planta, totales, «otros» y hectáreas: **idénticos**.
- **Los tres libros de Excel** (Histórico, Escenarios, Wish List; 11 hojas) comparados celda a celda (sin la marca de hora): **idénticos**.
- **Descargas:** CSV, JSON y Excel funcionan con `downloadBlob`.
- **Estilos calculados:** con el mismo DOM y la hoja anterior contra la nueva, en 6 pantallas (Editor, Histórico, Wish, Matriz y Curvas, Calendario del Gantt, cajón de datos) y ≈18.000 elementos cada una: **0 diferencias**.
- **Interfaz:** los únicos cambios visibles son los esperados: el contenedor eliminado y 2 flechas de orden ocultas menos en el Editor.
- Sin errores en consola en toda la prueba. Las copias de seguridad previas estaban en el espacio temporal de la sesión (no quedan en el proyecto).

## 3. Lo que falta decidir (no se tocó)

| # | Qué | Tamaño aproximado | Opciones | Recomendación |
|---|---|---|---|---|
| D1 | **HECHO el 12/10 (carga bajo demanda, ver CAMBIOS, decimonovena tanda).** **Gráficos de campaña ocultos** (`#histAnalytics hidden`): `historicoGraficos.js` completo, `renderHistoryChart`, `renderProductivitySummary`, `productivitySummaryRows` (`app.js`), el bloque de `index.html` y su CSS (`.analytics-*`, `.summary-*`, `.chip*`, `.campaign-legend`, `.hg-seg`, `.productivity-card`…) | 604 + 137 líneas de JS, el HTML y bastante CSS; se cargan siempre aunque no se dibujen | (a) dejarlo; (b) cargar `historicoGraficos.js` solo al quitar `hidden`; (c) moverlo a `docs/respaldo…` y quitarlo | (b) o (c) si no se van a mostrar pronto; (a) si es cosa de semanas |
| D2 | **HECHO el 12/10 (carga bajo demanda en `ganttPantalla.js`, ver CAMBIOS, vigésima tanda).** **Pantalla «Gantt de Poda» suelta** (oculta del menú, alcanzable por código) y `ganttcal.js` (336 líneas, Calendario) | 336 líneas | dejar / quitar la pantalla suelta (el Gantt de Escenarios no depende de ella) | Dejar mientras se use el Calendario |
| D3 | **HECHO el 12/10: espacio reservado quitado (cómo volver a agregarlo, en `GANTT_PODA.md`).** **«Eliminación automática de plantas»** incompleta a propósito: `gcalEliminations` devuelve vacío y `GCAL_ELIM.defined = false`; la pantalla dice «próximamente» | 15 líneas de espacio reservado | definir la regla o quitar el espacio reservado | Definir la regla cuando exista (hoy no se inventa nada) |
| D4 | **HECHO el 12/10: movido a `archivados/index_mapa.html`.** **`index_mapa.html`** (visor de mapas KML/KMZ/GeoJSON) | 84 KB | ninguna parte de la app lo enlaza; comparte `styles.css` | Mover a una carpeta aparte si ya no se usa |
| D5 | **Copias**: `docs/respaldo_2026-10-12…` (≈480 KB, 8 archivos anteriores a la unión Wish+Escenarios) y los tres `.db` de `archivos/` (dos tienen exactamente el mismo tamaño) | ≈4 MB en total | conservar / archivar fuera del proyecto | Archivar fuera cuando se dé por buena la unión |
| D6 | **Cascada de 3 niveles de kg/planta**, pausada con `YIELD_FALLBACK_ENABLED = false` | código dormido a propósito en `yieldFallback.js`, `escenario.js` y `app.js` | se queda hasta decidir qué «base» mostrar (`PROXIMOS_AVANCES.md`, A4) | No tocar |
| D7 | **Funciones muy largas** (solo mantenimiento, sin cambiar el comportamiento): `renderSim` 451 líneas, `buildFromProgramacion` 202, `wireEscenarioEvents` 197, `buildEscenariosBook` 194, `renderDynamicChart` 191, `ganttChartOption` 138… | — | dividirlas | Solo con pruebas automáticas; hoy el riesgo supera el beneficio |
| D8 | **22 `catch` vacíos** (casi todos de `localStorage` y tablas aún sin pintar) y el comentario `eslint-disable-line` de `ganttcal.js` (el proyecto no usa ESLint) | — | dejar / escribir el motivo en cada uno | Dejar |

## 4. Cómo repetir esta auditoría
Los scripts de análisis estático (declaraciones sin uso, nombres repetidos, ids, clases de CSS, variables sin usar) y el de poda de CSS son de Node sin dependencias; se escribieron en el espacio temporal de la sesión y **no están en el proyecto**. Si quieres que queden en una carpeta `herramientas/`, se pueden guardar. El rastreo en ejecución se hizo con una copia temporal del código (`_cov/`, ya borrada) donde cada función cuenta sus llamadas.
