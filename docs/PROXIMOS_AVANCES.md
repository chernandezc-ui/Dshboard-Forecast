# Próximos avances (lista de pendientes)

Reescrita el 29/10/2026, después de la entrada (63) de `CAMBIOS_2026-10-07.md`. Reemplaza a la lista del 12/10 (que llegaba hasta la tanda 16): lo que de aquella ya se hizo se quitó, y lo que sigue vigente está abajo. El punto de entrada de toda la documentación es `INDICE_DOCUMENTACION.md`.

## Cifras de referencia para comprobar cualquier cambio
Archivo oficial `archivos/Presupuesto_Estandar_2026-10-28.xlsx` (generado del V4 `andrea_sept_qali`), 349 bloques, kg por campaña:

| 25/26 | 26/27 | 27/28 | 28/29 | 29/30 |
|---|---|---|---|---|
| 25.478.714 | **18.727.481** | 39.426.876 | 47.208.376 | 59.376.062 |

| 30/31 | 31/32 | 32/33 | 33/34 | Suma |
|---|---|---|---|---|
| 61.726.648 | 71.266.713 | 78.621.466 | 86.539.650 | 488.371.986 |

El control grave del cargador compara cada campaña con la cifra de la hoja «Campañas» del estándar (26/27 = 18.727.481 kg y 27/28 = 32.326.230 kg hoy; ya no hay constante en `cargar_datos.py`). La cifra 27.424.008 kg es del forecast original de julio y **ya no es la oficial**. Las cifras del Histórico (TOTAL finca por campaña, ACUMULADO) cambiaron al pasar a `BI_Cosecha4.db`: hay que volver a medirlas antes de usarlas como control.

## Ya hecho (no repetir)
- La base `datos/dashboard.db`: el servidor carga el presupuesto estándar, el BI de cosecha y las podas al iniciar, y la página los lee sola (entradas 55 a 59).
- Escenarios, precios, curvas propias, tipo de año y escenario base se guardan también en esa base y se recuperan al abrir (entradas 60 a 62).
- Pantalla suelta del Gantt y gráficos de campaña bajo demanda, `index_mapa.html` archivado, histórico grande sin tope (IndexedDB), refactor de `renderSim`, `buildFromProgramacion`, los tres libros de Excel, `productivityModel` y `renderProductivity`.
- Limpieza de la documentación: lo superado está en `archivados/` (entrada 63).

## 1. Tuyo, ahora
- **Resuelto el 29/10:** el BI (`BI_Cosecha4.db`) y el parquet de podas están en `datos/` y el cargador y el servidor ahora también los buscan ahí (entrada 66); simulado el reinicio sobre una copia de tu base: pasa a v7 con cosecha_semana 8.385, poda_real 301 y tus 3 escenarios intactos. Si los devuelves a `BD/` o a `archivos/` también se encuentran. **`esquema_datos.sql` se había perdido y se reconstruyó** (ver abajo): si tenías una copia del original, compárala.
- Reiniciar `iniciar_servidor.bat` y recargar con **Ctrl+F5**. Mientras no, el servidor viejo rechaza curvas, tipo de año y escenario base (avisa «No se pudo guardar en la base del servidor…»; el navegador conserva todo). Al reiniciar, la base pasa sola a la versión 7 conservando tus escenarios, con copia en `datos/respaldo/`.

## 2. Pruebas que faltan (no las puede hacer Claude)
1. **Edge y Firefox** (los navegadores de los PCs de la empresa): IndexedDB, el arranque diferido de `app.js` y la sincronización con la base. Todo se probó solo en el navegador integrado (tipo Chrome).
2. **Dos navegadores a la vez** sobre la misma base: hoy gana la última edición y nunca se probó.
3. **Excel real:** abrir los tres libros exportados (Histórico, Escenarios, Wish List) y comprobar que no pide «reparar» y que filas, colores, notas y gráficos se ven bien.
4. **Una persona real** arrastrando podas con el ratón en el Gantt (también la barra agrupada del Gantt por módulo), con la matriz de poda cargada, y viendo el efecto en kg y en la Wish List.
5. **Ctrl+V real desde Excel** en la columna «kg/planta digitado» del Editor (solo se probó con el evento de pegado) y **seleccionar un rango arrastrando** (Tabulator avisa en consola).
6. Pantalla completa (1360 px o más) y «Letra grande» en la tabla del Histórico, y las vistas «Tabla» y «Calendario» del Gantt con «Letra grande».
7. Escenarios guardados antes de ciertos cambios: los que traen kg/planta digitado y poda movida ahora dan digitado × plantas (antes × factor de la matriz); revisar los viejos.

## 3. Decisiones de datos
**Regla (29/10):** todo dato del presupuesto sale de `archivos/automatización del forecast_V4_andrea_sept_qali.xlsx` (hojas Programacion, Curva_Proyectada, Tiempos, Curvas en ejecución y Wish List). Lo que ese archivo dice es lo que vale; los Excel «Forecast vs Wish List» y F-PYA.001 no se usan para decidir datos (el F-PYA solo da la matriz de poda). El archivo no se modifica (md5 `422b845f86d8f477203b286cbbdcbc21`). Comprobado: la base cargada coincide con él: los kg de las 9 campañas, las 9 «Transición», los 220 perfiles de Tiempos y sus curvas.

**Resueltas con lo que dice ese archivo**
| # | Tema | Qué dice el V4 (y por tanto lo que vale) |
|---|---|---|
| E1 | Sekoya Pop: formación | ACP: 23 semanas en todas las podas (Tiempos); y 8 bloques de Sekoya Pop de ACP en 27/28 (Módulos 1, 2, 3, 9.1, 10, 11.1, 11.2 y 14.2) traen «Transición» = 24, que manda sobre Tiempos. Qali: 24 (33 en las podas 8 y 10). No hay nada que decidir: ya está escrito bloque por bloque. |
| E2 | «Inicio Cosecha» a mano (Módulo 9.1 y Módulo 8) | El V4 no tiene columna «Inicio Cosecha» (0 filas); no se aplica. El Módulo 9.1 de 27/28 usa su Transición = 24. Andrea (Módulo 15.4) trae Transición = 25. |
| E3 | Qali | Formación según Tiempos: Sekoya Pop 24, Imperial 24, Nueva Variedad 24, Rocío 23 (sin «Transición» para Qali). Los 21-22 del otro Excel no se usan. En 25/26 hay «Curvas en ejecución» de Qali (7 curvas del Año 25): se usa la curva real. |
| E4 | Curva de ejecución de 26/27 | Trae 40 curvas del Año 26 (más 35 del 25 y 7 del 27); son las oficiales. Qué parte es real o estimada no la separa el archivo: no se toca. |
| E6 | Versión del F-PYA mensual | Es la de setiembre (26/27 = 18.727 t); la de octubre (17.860 t) **no se carga**. La cifra de 26/27 sigue siendo la de la hoja «Campañas». |

**Siguen abiertas (el archivo no las resuelve)**
| # | Pendiente | Qué hay que decidir |
|---|---|---|
| E5 | **Fechas de siembra** | El V4 no trae siembra (viene de `Fechas_Siembra.xlsx`). Faltan 34 bloques y 7 casos sin «Tiempos» (hoy no se estima nada). Solo afecta a la columna Edad y a «Semana campaña» de bloques nuevos. |
| E7 | **Condición anterior al presupuesto** | Supuesto de la tanda 13: la historia anterior al presupuesto lleva la condición de la campaña más antigua del presupuesto. ¿Es correcto? (el BI no trae condición). |
| E8 | **Campaña y Edad** | La etiqueta de campaña cambia el 1 de **abril** (`CAMPAIGN_START_MONTH`) pero la Edad cuenta desde el 1 de **mayo**: en abril, la Edad de la campaña en curso puede no coincidir. |
## 4. Decisiones de pantalla
| # | Pendiente | Qué hay hoy |
|---|---|---|
| A1 | **KPIs del Histórico con las campañas viejas:** ¿las tarjetas de arriba (total, t/ha, kg/planta, crecimiento) deben incluir 16/17 a 24/25? | Solo presupuesto (25/26 en adelante). |
| A4 | **kg/planta base si se reactiva la lógica de 3 niveles** (campaña anterior, propio, promedio de la variedad): con ella activa el base no multiplicaba a las plantas en 23 de 38 bloques. | Pausada (`YIELD_FALLBACK_ENABLED = false` en `yieldFallback.js`). |
| A5 | **«Vigentes primero»** solo ordena y atenúa la tabla del Histórico: ¿también en el Editor de Ajustes u otras tablas? | Solo en Histórico. |
| A6 | **Visto bueno** del selector único «Agrupar por» (con «breeder y condición») y de la pantalla unida sin pestañas. | Sin visto bueno. |
| A8 | **Datos completos** (Sector, Condición y Breeder en el histórico; Sector en el presupuesto): al llegar, repetir la batería de 332 combinaciones de filtros del Histórico y revisar el aviso de «bloques del histórico que no están en el presupuesto». | El BI no trae empresa, condición ni breeder. |
| — | **Columna «Semana campaña»** del Editor: hoy está visible (`GRID_SHOW_REST = true` en `escenario.js`, desde el 26/10); decidir si se queda o se oculta otra vez (`false`). | Visible; en campañas posteriores casi todo es 0. |
| — | **Importar escenario:** ¿conserva el color del archivo? | Recibe el siguiente color libre. |
| — | **Daltónicos:** las celdas verde/rojo de t/ha y kg/planta dependen del color; añadir flechas o palabras. | Solo color. |

## 5. Código
1. **Refactor R2: cerrado** (entradas 90 y 91 de `CAMBIOS`): ninguna función pasa de 120 líneas; R5 (entrada 92) bajó además las de 90 o más: la más larga del proyecto tenía 82 líneas; R6 (entrada 93) dividió las cinco de 81-82 (`initEditGrid`, `hgRenderTiming`, `groupProgramacionRows`, `curveForRow`, `initMatrizCurvas`) y hoy la más larga tiene 78 (`initGanttEdit`; siguen `renderCurveExplorer` 76, `buildBudgetFromSheets` 74 y `wishRenderCompareChart` 74, sin prueba de caracterización todavía). `renderDynamicChart` ya no lanza error con una serie nula (**arreglado el 09/11, entrada 104**). El otro fallo que ya existía (`ganttEditShowGhost` con las series corridas en el arrastre del Gantt) **se arregló el 09/11, entrada 103**; falta solo probarlo a mano con el ratón.
2. **Rastros de «Escenario actual» y «base»:** algunas hojas de las exportaciones a Excel todavía los traen, y la tarjeta «ESCENARIO» de arriba sigue mostrando los kg del escenario actual (en pantalla ya se quitaron).
3. **Código sin uso:** `gridViewScenario` y `gridViewBanner`.
4. **Pruebas de fotos** (`probar_render_sim` y las demás) suponen que no hay matriz ni siembra: antes de correrlas, `podaMatrixClear(); clearSowing();` en la consola, y cargar el archivo de la época de las fotos.

## 6. Datos y archivo estándar
1. `Matriz_Poda` del estándar sigue **vacía**: hoy el cargador la saca del F-PYA.001 número 8. Sin ese archivo en `archivos/`, mover la poda no cambia kg.
2. Hojas por agregar al estándar: `Meta` (versión del presupuesto y fecha de corte), `Campañas` (fenómeno, tipo de año y kg de control, que hoy está en el código) e `Ingenieros` (hoy fijo en `MODULE_ENGINEER`). Detalle y cambios de formato (módulo como texto, columna `Fundo` en «Curvas en ejecución», una sola fila de encabezado en Wish List) en `REVISION_ESTANDAR_PARA_SQLITE_2026-10-21.md`.
3. Curvas en ejecución sin bloque en el presupuesto (25/26 Test Block y Q5 Sekoya Pop; 26/27 Módulo 12 Mega Early y Mega Gem): ¿se borran o se dejan?
4. El BI no distingue empresa (se asume ACP), condición ni breeder; Qali no tiene historia en él. Desde el 09/11 (entrada 105) la productividad anual de Qali 19/20 a 24/25 sale del detalle del Excel (`servidor.py`); **falta su reparto semanal** (curvas por semana): decidir si hay otra fuente o se acepta que empiece en 25/26. Si el BI llega a traer Qali, revisar `bloque('ACP', …)` en `cargar_datos.py` (`cosecha`).
5. Los diagramas `diagramas/datos_flujo.html` y `datos_modelo.html` no incluyen `poda_real`, el flujo del BI ni las tablas de trabajo (se regeneran desde `diagramas/fuentes/`).

## 7. Mejoras e ideas grandes (sin empezar)
1. **Reproyección dentro de la campaña** (recomendada en `RECOMENDACION_ALGORITMO_PREDICCION_2026-10-21.md`): baja el error del total de 22 % a 13 %. Mostrarla como un escenario más («Reproyección») con una banda de incertidumbre. Sin aprendizaje automático.
2. **Estimar el rendimiento con Fenología** (brotes × yemas × flor × peso × % aprovechable): correlación 0,85 en una muestra de 9 casos. Necesita fenología de campañas anteriores y confirmar qué es «Semana 15» y por qué «% aprovechable» es fijo. Mapa de las fuentes en `INGENIERIA_INVERSA_PRESUPUESTO_2026-10-21.md`.
3. **Reacción del precio al volumen**, cuando haya histórico de precios (hoy solo cambian los kg).
4. **Gráficos de campaña en el Excel de Histórico** (hoy exporta la tabla, el resumen por campaña y los datos).
5. **Base maestra compartida con copias por analista y comparación entre personas** (`IDEA_BASE_MAESTRA_Y_COPIAS_LOCALES.md`). El primer paso ya existe: el trabajo de la persona vive en `datos/dashboard.db`. Falta decidir cómo se comparte y que cada elemento (no la lista entera) tenga versión; hoy la última edición gana.

## 8. Documentación
- `CONTEXTO_PARA_AGENTE.md` y las secciones 2 a 7 de `INDICE_DOCUMENTACION.md` se refrescaron el 29/10 (versiones, saltos de línea, cifras y receta de prueba); volver a medirlas cuando cambien los `.js`.
- A tu criterio, mover o borrar `ANALISIS_ANDREA`, `COMPARACION_*` y `DIFERENCIA_SIMULADOR_VS_FORECAST_WISHLIST` (análisis puntuales ya aplicados), y decidir sobre `FUENTE_DE_VERDAD_EXCEL_PRESUPUESTO` y `ORIGEN_DE_DATOS_PLANTILLA`.

## 9. Cómo retomar
1. Elegir de la sección 3 las decisiones que se toman primero (E1 a E3 son las que más cambian números).
2. Probar sin tocar tu base: `python_portable\python.exe servidor.py --datos <copia de datos\dashboard.db> --puerto 8799 --sin-navegador`, y limpiar lo guardado del navegador al terminar con `await BigStore.clearAll()` en la consola.
3. Pruebas de la base: `python_portable\python.exe docs\herramientas\test_trabajo_bd.py`, `test_cargar_datos.py`, `test_cargar_historicos.py` y `test_podas.py`.
4. Anotar cada tanda nueva al final de `CAMBIOS_2026-10-07.md` (siguiente: entrada 64) y subir el `?v=` del archivo cambiado en `index.html`.

## 10. Pendientes que quedaron el 02/11 (entradas 73 a 85 de CAMBIOS)
**Decisiones tuyas**
1. Packaging del .exe (Tauri 2 con Python local, o cliente delgado contra un servidor alojado): falta decidir si los escenarios son compartidos o por persona y si TI da permiso de nube.
2. Gantt de poda: ¿oculta el Presupuesto cuando se desmarca en «Comparar»? Hoy no.
3. Libro «⇩ Datos»: confirmar si «tiempos» es lo que trae (hoja Tiempos + inicio, pico y fin de cosecha) o si faltan las semanas entre podas y desde la siembra; ¿se agrega el año frío?
4. «Semana campaña» del Editor: confirmar que la última campaña muestre «—» y que las semanas desde la siembra queden solo en el globo de la primera campaña.
5. Selector «Tipo de año»: ¿las tarjetas de cada escenario guardado (lista de la derecha) deben seguirlo? Hoy usan el año del Editor.
6. Histórico: los gráficos por módulo y por variedad siguen en verde/naranja contra el promedio (solo se quitó el color de la matriz).

**Pruebas que faltan**
7. Abrir en Excel real el libro «⇩ Datos» (8 hojas) y los otros tres.
8. Edge y Firefox: selector «Tipo de año», rótulos del Gantt, libro «⇩ Datos».
9. Recalcular `probar_libros_excel.js` y `probar_productivity_model.js` (esta da 27 de 27 distintas, ya antes de quitar la subida de Excel; `snapshot_modelo.js` y `probar_render_sim.js` se archivaron el 04/11 porque subían el Excel): cambiaron a propósito por la columna «Semana campaña» corrida, el kg/planta × matriz (entrada 85) y el selector de año.
10. Arreglar `probar_ventana_grande.js` (falla en «marcar un escenario en la ventana…», ya fallaba antes). **Causa hallada el 11/11 (entrada 109):** la prueba marca la primera casilla sin marcar, y con 26/27 a la vista los tres escenarios guardados (solo cambian 27/28) tienen la casilla deshabilitada; con 27/28 en el filtro pasa. **Hecho el 11/11 (entrada 110):** la prueba pone sola una campaña donde aplique algún escenario y la restaura.
11. Actualizar `probar_apilado_escenarios.js`: exige que la barra «Comparar» esté oculta en el apilado en kilos, pero desde la entrada 77 ahí sale el desplegable «Escenario en vista». Con esa sola línea cambiada (que no se vean «Comparar» ni la base) pasa (entrada 109). **Hecho el 11/11 (entrada 110).**
12. Las pruebas de huellas `curve_for_row`, `lista_escenarios`, `gantt_modelo` y `gantt_option` solo pasan con todas las campañas en año neutral (la base tiene 27/28 en año caliente). **Hecho el 11/11 (entrada 110):** cada una pone el año neutral en memoria mientras calcula y lo restaura.
13. Bloques repetidos que marca AISLOP (9): conviene unir 4 grupos y dejar 5 (plan en la entrada 110). Sin hacer: falta decisión del usuario.
14. Letra de 11 px o menos: 95 reglas en `styles.css`, sin regla general para subir el mínimo; y 21 «—» en `index.html` (16 son el valor vacío de las tarjetas, 4 puntuación, 1 símbolo explicado). Sin hacer: falta decisión del usuario (entrada 110).

**Código y diseño**
11. Gantt: la empresa llega a ~20 px porque su columna es angosta; ensancharla si se quiere más grande.
12. Reiniciar tu `iniciar_servidor.bat` para que tome el arreglo de `servidor.py` (entrada 75).
13. `servidor.py` sirve toda la carpeta del proyecto (datos, docs, código): restringirlo.
14. Quitar `pyarrow` pasando el parquet de podas (3,8 KB) a CSV, si se empaqueta.
15. Revisar ayudas de Histórico y de Matriz y Curvas; regenerar los diagramas `datos_flujo.html` y `datos_modelo.html` (sin poda real ni el flujo del BI).
16. `exportaciones.js` pasó las 900 líneas: partir en archivos por libro.

## 11. Pendientes nuevos del 02/11 (tarde)
**Repartir el dashboard**
1. Lanzador sin ventana negra (un solo ícono: copia la versión nueva, arranca `pythonw.exe` oculto y abre la ventana). Hoy se abre con `iniciar_servidor.bat`.
2. Decidir si la carpeta `Dashboard_Arandano_Para_Repartir` lleva tus escenarios y precios o una base sin ellos.
3. Probar esa carpeta en otra PC y en Edge/Firefox.
4. Compartir escenarios entre las ~10 personas: camino elegido = copia local por persona + carpeta de Drive en el PC; falta decidir cómo se publican y se unen (sin servidor alojado, sin TI).
**Pantalla**
5. Históricos reales (16/17 a 24/25) en el Editor y en el gráfico: esperar los datos; antes decidir qué se quiere ver (curva real sobre la de 26/27, columnas reales en el Editor, o solo poder elegir esas campañas).
6. Marcar en el Editor los bloques cuyo kg/planta digitado anula la matriz.
7. Que en el Editor solo crezcan las columnas de números cuando sobra ancho (hoy crecen todas).
**Limpieza**
8. Decidir qué hacer con `BD/Presupuesto_25-26_26-27_*.db` (ya borrados si los quitaste) y con `automatización del forecast_V4.xlsx` de la raíz.

## 12. Resueltos el 02/11 (decisiones del usuario)
Históricos reales en el Editor: ya no se necesitan. Gantt oculta el presupuesto con la casilla sin marcar (hecho). «Tiempos» del libro «⇩ Datos», «Semana campaña» y las semanas desde la siembra: confirmados tal como están. Tarjetas de escenarios siguen el tipo de año (hecho). Gráfico del Histórico por variedad sin colores contra el promedio (hecho). Ver la entrada 88 de CAMBIOS.

## Pendientes tras las entradas 94 a 96 (04/11)
1. **Arrancar `servidor.py` una vez** para que la base real migre sola a v8 (crea `datos/respaldo/dashboard_antes_de_v8_*.db`, añade `detalle_excel` con 247 filas y no toca nada más). No hace falta que `archivos/` tenga el estandarizado.
2. **`archivos/` ya no tiene `Presupuesto_Estandar_*.xlsx`, ni el BI de cosecha ni el parquet de podas** (la base los cargó el 29/10). Mientras no estén, la base no se recarga (bien). Si se vuelve a poner un estandarizado distinto **sin** el BI y el parquet, la recarga completa deja vacías `cosecha_semana` y `poda_real` (el respaldo `antes_de_carga` conserva la anterior). Decidir si el cargador debe conservar esas dos tablas cuando falta su fuente.
3. **Hecho (09/11, entrada 100):** se quitó `buildHistoryFromLedgerRows` y su cadena de `app.js` (263 líneas); quedó archivada con su prueba en `docs/archivados/historico_antiguo/`.
4. **Rehacer contra la base** las pruebas archivadas `probar_productivity_model` y `probar_libros_excel` (hoy no hay cobertura de `productivityModel`/`renderProductivity`/libros de Excel con fotos); con la base cargada hay siembra y matriz, así que sus huellas serán nuevas.
5. **Curvas propias:** su subida (`curveFile`) se conservó a propósito (es una forma de capturar datos nuevos que luego se guardan en la base); quitarla es decisión del usuario.
6. Los demás pendientes de `PROXIMOS_AVANCES.md` siguen igual (funciones de 70-78 líneas sin prueba, `probar_ventana_grande.js`, Edge/Firefox).

## 13. Pendientes tras la entrada 112 (23/11/2026, presupuesto de noviembre para 27/28)
1. **Hecho el 23/11 (11:05):** el estándar de noviembre está cargado en la base real (el archivo ahora está en `archivos/`). Era: **cargar `Presupuesto_Estandar_2026-11-23.xlsx` en la base real.** Hace falta que el cargador no vacíe el histórico: o se ponen `BI_Cosecha4.db` y el parquet de podas en `datos/` o `archivos/`, o se cambia `cargar_datos.py` para conservar `cosecha_semana` y `poda_real` cuando falta su fuente (decisión del usuario; es el pendiente 2 del 04/11). Después: mover el archivo a `archivos/`, reiniciar `iniciar_servidor.bat` y comprobar 27/28 = 32.326.230 kg.
2. **26/27 del F-PYA de noviembre (17.403.694 kg) contra el de septiembre (18.727.481, hoja «Campañas» del estándar):** decidir si cambia la cifra oficial (se cambia con `--control 26/27=…` al generar el estándar). En el archivo, Qali Q1 repite el mismo kg en Apex y Rocío (451.092) y en Sekoya Pop e Imperial (34.128): parece valor copiado (unas 485 t de más).
3. **Qali Q1 en 27/28:** el F-PYA no trae poda de Qali; Apex y Sekoya Pop quedaron con la poda de las filas que reemplazaron (2 y 1), y su reparto semanal sale de la Distribución Semanal. **ACP Mód. 14.2 Imperial y Milagro** (11 t): el F-PYA los poda en la semana 4 pero no trae su curva; se dejó la poda 11 del V4.
4. **No revisado:** campañas 28/29 a 33/34 (la «Semana campaña» de sus bloques depende de la poda de 27/28), Wish List 27/28 (no cambió), el histórico nuevo de Qali Q1 Apex del F-PYA de noviembre (no está en `archivos/`, así que `detalle_excel` sigue con el de septiembre) y el aviso de que el «Resumen» de noviembre dice 32.315 t y el detalle 32.326 t (11 t en ACP).
5. El F-PYA de noviembre ya no trae los módulos 7.2 Biloxi y Ventura que sí estaban en septiembre.
6. **Si se pone el F-PYA de noviembre en `archivos/`:** el cargador lo tomará como el F-PYA más nuevo (por nombre y fecha) para matriz y detalle; `read_detalle` no reconoce los grupos «27/28 Ppto Ago/Nov» y sí cargaría su grupo 26/27 (que difiere del presupuesto).

## 14. Pendientes tras la entrada 113 (versiones de la base en parquet)
1. **Hecho el 23/11 (11:05):** puesta en marcha en la base real (ver la entrada de CAMBIOS). Era: **puesta en marcha en la base real** (con el servidor cerrado): `python_portable\python.exe versiones_bd.py --guardar-actual "Ppto Ago 27/28 (septiembre)"`, copiar `archivos/pendiente_de_cargar/Presupuesto_Estandar_2026-11-23.xlsx` a `archivos/` y correr `python_portable\python.exe cargar_datos.py`. Esperado: 27/28 = 32.326.230 kg, 8.385 filas de cosecha, 301 podas, 247 de detalle. Esto cierra el punto 1 de la sección 13.
2. Fuera del alcance de la primera entrega: comparar **dos versiones entre sí** (hoy solo versión contra lo actual), restaurar **una sola tabla** o **restaurar también el trabajo**.
3. La curva de comparación sale con **una** campaña a la vista y sin tipo de año; con varias campañas no se dibuja.
4. Sin papelera: eliminar una versión es definitivo.
5. Probar en Edge y en Excel real el libro «Diferencias_…xlsx» (solo se comprobó que se genera sin errores).
6. `versiones_bd.py` pasa de 440 líneas (aislop avisa «archivo grande»): si crece, separar la conversión desde la base y las diferencias en un módulo aparte.

7. **Botón «Cargar archivo…»** junto a «Versiones» (hoy cargar un Excel nuevo es por línea de comandos: `python_portable\python.exe cargar_datos.py`). Opcional, a pedido.
