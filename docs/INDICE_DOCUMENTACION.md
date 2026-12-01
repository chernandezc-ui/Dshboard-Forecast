# Índice de documentación y estado actual

**Proyecto:** Dashboard Presupuesto Arándano (Evergreen V6 EDITABLE) · **Actualizado:** 01/11/2026 (modelo dimensional: DDL, cargador y pruebas — entrada (72) de `CAMBIOS_2026-10-07.md`)

Este documento es el punto de entrada: qué documento sirve para qué, cómo está armado el código, qué se guarda en el navegador, qué está oculto o a medias y qué falta probar. Si algo de aquí contradice a un documento más viejo, **manda este** (y `CAMBIOS_2026-10-07.md` para el detalle de cada cambio).

---

## 1. Qué documento leer para qué

| Documento | Para qué sirve | Estado |
|---|---|---|
| `README_EDITAR.txt` | Archivos, cómo abrir y reglas al editar el código | Vigente |
| **`CAMBIOS_2026-10-07.md`** | Todo lo hecho del 07 al 14/10 en treinta y siete tandas (Escenarios, Gantt, Wish List, matriz de poda, Matriz y Curvas, exportar a Excel, gráficos de campaña, histórico por bloque, tipo de año, Comparar y Consolidado, indicadores del gráfico «Diferencia», resaltado de escenarios) | Vigente |
| `DISENO_WISH_LIST.md` | Diseño de la Wish List (precios, cobertura, PxQ) con un apéndice del efecto de la poda | Vigente |
| `FILTROS_ESTANDAR.md` | Orden estándar de los filtros, cascada, franja de filtros activos, varias campañas | Vigente |
| `HISTORICO_LECTURA_FACIL.md` | Los cuadros de Histórico pensados para leerse sin esfuerzo y «Letra grande» | Vigente (la parte de gráficos de campaña está oculta, ver §4) |
| `GANTT_PODA.md` | Gantt de poda: uso, reglas, archivos | Vigente (la pantalla suelta del menú está oculta; el Gantt de Escenarios sigue) |
| **`CAMBIOS_2026-10-16v2.md`** | Reparto semanal fiel al «Forecast vs Wish List» («Curvas en ejecución», columnas «Transición» e «Inicio Cosecha», bloque con 0 kg), verificación de Sekoya Pop, Sekoya Beauty y Biloxi, «Escenario base» elegible y qué tiene que coincidir al cargar otros datos | **Vigente, lo más reciente** |
| `estandarizar_archivo.py` + `Plantilla_Presupuesto_Estandar_v1.xlsx` | Archivo estandarizado (formato estándar v1): convertidor y plantilla; la hoja LEEME de la plantilla explica cada columna. Detalle en `CAMBIOS_2026-10-16v2.md`, tercera tanda | Vigente |
| **`RESUMEN_DISTRIBUCION_27-28.md`** | Resumen en lenguaje simple: por qué el reparto semanal no cuadraba, con la campaña 27/28 (variedad por variedad, causa de cada bloque, qué decidir) | **Vigente (18/10/2026)** |
| `DIFERENCIA_SIMULADOR_VS_FORECAST_WISHLIST.md` | Por qué la curva semanal no cuadraba con «2026.08.13 Forecast vs Wish List…» y qué datos revisar en ese Excel | Vigente (diagnóstico; el cálculo ya se corrigió) |
| **`CONTEXTO_PARA_AGENTE.md`** | Contexto de la sesión del 16 al 18/10 (reglas, diagnóstico del reparto semanal, cambios y decisiones) | **Vigente, leer primero** |
| `COMPARACION_ARCHIVO_FINAL_2026-10-19.md` | Comparación del dashboard con el archivo final F-PYA.001 V4 (26/27 y 27/28): kg, parámetros y curva semanal, causas de las diferencias y pendientes. Herramientas en `herramientas/comparar_archivo_final/` Incluye la copia «V4» del presupuesto de entrada (`archivos/automatización del forecast_V4.xlsx`). |
| **`RESUMEN_DEL_DIA_2026-10-20.md`** | Todo lo hecho del 19 al 20/10 por tema: colores y nombres fijos (Wish `#203864`, Presupuesto `#FFC000`, Ajuste Sept. 26/27 `#8497B0`), curva semanal sin «Escenario actual», escenarios que solo aplican a su campaña, Gantt por módulo con «Ver variedad», columna «Semana campaña» del Editor, textos ocultos (`?textos`), almacenamiento en IndexedDB y pendientes | **Vigente, lo más reciente** |
| **`RECOMENDACION_ALGORITMO_PREDICCION_2026-10-21.md`** | Pruebas hacia atrás con el BI para elegir un algoritmo de predicción: qué se puede predecir y con qué error, reproyección dentro de la campaña (error del total de 22 % a 13 %) y estimación de 26/27 | Vigente |
| **`INGENIERIA_INVERSA_PRESUPUESTO_2026-10-21.md`** | Mapa de la unidad compartida `3.- Arándano` y de la cadena que lleva de los datos de campo al F-PYA.001 (kg/planta pegado × plantas del censo × curva), con lo verificado y lo pendiente; trae la versión de octubre (17.860 t) y el BI hasta la semana 42 | Vigente |
| `ANALISIS_ANDREA_2026-10-19.md` | Por qué Andrea (ACP M15.4) sale distinto: no existe en 26/27; en 27/28 difieren plantas (6.100 contra 5.300 por ha), condición, formación y curva entre el presupuesto de trabajo y el final V4, y lo que arrastra a 28/29–33/34 |
| `COMPARACION_CURVAS_EJECUCION_2026-10-19.md` (y `.xlsx`) | Curvas de ejecución del Excel de setiembre (Distribución Semanal) contra las del dashboard para 26/27, contrastadas con la cosecha real del BI; incluye las curvas extraídas |
| `herramientas/comparar_archivo_final/crear_copia_sim_curvas.py` | Crea la copia `automatización del forecast_SIM_curvas_sept.xlsx` (26/27 con las curvas de ejecución del Excel de septiembre) para simularla en el dashboard |
| `herramientas/comparar_archivo_final/crear_copia_sim_sept_completa.py` | Deja los kg de cada bloque 26/27 iguales a la proyección de septiembre (variable `SIM_SRC`); genera `automatización del forecast_SIM_sept_completa.xlsx` y `automatización del forecast_V4_andrea_sept.xlsx` (V4_andrea + septiembre) |
| `herramientas/comparar_archivo_final/crear_copia_qali_final.py` | Agrega a una copia las 7 curvas de QALI del archivo final como filas Año 27 de «Curvas en ejecución» (`automatización del forecast_V4_andrea_sept_qali.xlsx`) para que QALI 27/28 sea igual al final |
| `herramientas/comparar_archivo_final/crear_estandar_fpya_nov_27_28.py` | **Presupuesto de noviembre para 27/28 (23/11, entrada 112):** lee el V4 oficial y el F-PYA.001 «Presupuesto Campaña 2027-2028 (32.326 t)», cambia en memoria solo las filas de 27/28 (kg por bloque, poda, curvas y tiempos que faltaban, curvas de Qali) y genera el estándar `archivos/pendiente_de_cargar/Presupuesto_Estandar_2026-11-23.xlsx` (27/28 = 32.326.230 kg). **Aún no cargado en la base real** (faltan el BI y el parquet de podas: ver `PROXIMOS_AVANCES.md` §13). Uso: `python_portable\\python.exe -I docs\\herramientas\\comparar_archivo_final\\crear_estandar_fpya_nov_27_28.py --fpya <F-PYA> --salida <xlsx nuevo> --plantilla <xlsx de plantilla en otra carpeta>` | Vigente |
| `INVESTIGACION_BASE_LOCAL_Y_ESTANDAR_DE_ARCHIVOS.md` | Investigación del 14/10: qué permiten Edge y Chrome con doble clic (medido), motor y persistencia recomendados, estándar de archivos y fases | Vigente (propuesta) |
| `REVISION_ESTANDAR_PARA_SQLITE_2026-10-21.md` + `BOSQUEJO_SQLITE_v3_estandar.sql` + `herramientas/cargar_estandar_a_sqlite.py` | Revisión del archivo estandarizado cargándolo de verdad a SQLite (25 controles, 26/27 = 27.424.008 kg): lo que sirve, lo que obliga a cambiar el esquema (**v3**, que sustituye a la v2) y el formato del archivo, y las hojas que faltan | Vigente (propuesta; decisiones pendientes en el §5) |
| `../cosecha_bi.py` + `../controles_datos.py` + `herramientas/test_cargar_historicos.py` | **El BI de cosecha y las podas en la base (28/10, esquema v5):** `cosecha_bi.py` lee el BI (`BD/*.db` con la tabla `cosecha`, el más reciente) y el parquet de podas, y lo comparten `servidor.py` y `cargar_datos.py`; `controles_datos.py` son los controles de la carga (separados de `cargar_datos.py`). `cargar_datos.py` los lleva a `cosecha_semana` (8.385 filas) y `poda_real` (301 filas, las 3 series) de `datos/dashboard.db`; nuevo `/api/datos/historico`, y `/api/podas` sale de la base si ya está ahí (si no, del parquet). Prueba: 27 comprobaciones contra los endpoints de siempre | Vigente |
| `../trabajo_bd.py` + `../trabajoBD.js` + `herramientas/test_trabajo_bd.py` | **Escenarios, precios, curvas propias y tipo de año en la base (29/10, esquema v7):** con `servidor.py`, los escenarios guardados, los precios del Wish List, las curvas propias, el tipo de año y el escenario elegido como presupuesto también se guardan en `datos/dashboard.db` (`GET/PUT /api/trabajo`) y la página los recupera al abrir aunque el navegador esté vacío; sin servidor todo sigue en el navegador. Los ajustes apuntan al bloque por su clave natural (`rowKey`), el cambio de versión del esquema conserva este trabajo (con respaldo en `datos/respaldo/`). Prueba: 86 comprobaciones. Detalle y límites: entradas (60), (61) y (62) de `CAMBIOS_2026-10-07.md` | Vigente |
| `herramientas/probar_hg_kg.js`, `probar_lista_escenarios.js` | **Pruebas de caracterización del refactor R2 (02/11):** huellas de `hgRenderKg` (22) y la lista de escenarios (30, con lo que hace cada botón); sus `fotos_*.json` son las huellas del código original. |
| `herramientas/probar_gantt_option.js`, `probar_dynamic_chart.js`, `probar_eventos_escenarios.js` | **Pruebas de caracterización del cierre de R2 (04/11):** `ganttChartOption` (948 huellas), `renderDynamicChart` (406 desde el 09/11, entrada 104, que agregó los casos de series nulas; el 09/11, entrada 99, se actualizaron a propósito 53 huellas de globos) y `wireEscenarioEvents` (137; exige ventana de menos de 1100 px); sus `fotos_*.json` son las huellas del código original. |
| `herramientas/probar_curve_for_row.js`, `probar_hg_timing.js`, `probar_eventos_matriz.js`, `probar_init_edit_grid.js` | **Pruebas de caracterización del refactor R6 (04/11):** `curveForRow` (90 huellas), `hgRenderTiming` + `hgRenderPeak` (64), `initMatrizCurvas` (53) e `initEditGrid` (53); sus `fotos_*.json` son las huellas del código original. `groupProgramacionRows` se prueba con `probar_build_programacion.js` (37 huellas sintéticas; es el camino de la carga desde la base. Desde el 04/11, entrada 94, ya no lee Excel). |
| `herramientas/probar_gantt_modelo.js`, `probar_history_chart.js`, `probar_wish_curves.js`, `probar_eventos_wish.js` | **Pruebas de caracterización del refactor R5 (04/11):** `ganttBuildModel` (39 casos, 234 huellas), `renderHistoryChart` (42), `buildWishCurves` (27) y `initWishModule` (69; exige ventana de menos de 1100 px); sus `fotos_*.json` son las huellas del código original. |
| `herramientas/probar_escape_html.js` | **Prueba del escape de HTML (09/11, entrada 98):** textos del Excel tipo `<img onerror=...>` en la tabla de productividad, la biblioteca y la vista previa de curvas, el resumen del presupuesto, el tooltip del kg/planta y los globos de los gráficos, más el lector de hojas con texto de fórmula (`012`). No usa huellas guardadas: comprueba que no se cree ningún elemento ni se ejecute código. |
| `archivados/historico_antiguo/` | **Archivado el 09/11 (entrada 100):** la cadena del lector de «Histórico de cosecha» que se quitó de `app.js` (`buildHistoryFromLedgerRows` y 6 ayudantes) con su prueba `probar_build_history.js` y sus 37 huellas. Desde la base el histórico lo arma `servidor.py`. El `.js` trae cómo volver a pegarla. |
| `REPRODUCCION_AUDITORIA_FASE_1_2026-11-09.md` | **Reproducción de la auditoría EGM, fase 1 (09/11, entrada 101):** cada hallazgo de `../concepts_brief.md` probado contra una copia de la base, con su veredicto y la evidencia. Sin cambios de código. |
| `REPRODUCCION_AUDITORIA_FASES_2_A_4_2026-11-09.md` | **Reproducción de la auditoría EGM, fases 2 a 4 (09/11, entrada 102):** las 20 afirmaciones de `PLAN_REMEDIACION_FASE_2` a `_4` probadas contra una copia de la base, con veredicto y evidencia. Dice cuáles planes no aplicar. Sin cambios de código. |
| `herramientas/probar_curvas_csv.js` | **Prueba de la subida de curvas (09/11, entrada 99):** el lector de CSV con comillas (`parseCsvText`, idéntico al anterior sin comillas), `addCurves` (la curva igual reemplaza a la que hay) y `ocSave` (rechaza una curva repetida). No usa huellas guardadas. |
| `herramientas/probar_gantt_arrastre.js` | **Prueba del arrastre del Gantt (09/11, entrada 103):** gráfico real fuera de pantalla; `ganttEditShowGhost` y el cierre con Escape deben dejar la serie «poda» intacta y mandar zona y ghost a su serie. Falla con el código anterior al arreglo. `probarGanttArrastre()` |
| `herramientas/probar_rotulos_gantt.js` | **Prueba de los rótulos del Gantt (02/11):** recorre el Gantt por todas sus posiciones y comprueba que no haya empresas ni módulos duplicados o encimados. |
| `herramientas/probar_datos_excel.js` | **Prueba del libro «⇩ Datos» (02/11):** el presupuesto y cada escenario suman lo mismo que `aggregate`, el año caliente cambia los kg y exportar no toca los tipos de año rotulados. |
| `herramientas/test_historico_qali.py` | **Prueba de la productividad histórica de QALI (09/11, entrada 105):** `servidor.leer_historico_datos` completa `productividad` con el detalle del Excel donde el BI no trae la empresa y campaña (hoy QALI 19/20–25/26); ACP no se duplica, el semanal queda solo del BI, base v7 sin `detalle_excel` se lee igual. 7 comprobaciones sobre una base temporal; falla sin el arreglo. |
| `herramientas/test_detalle_excel.py` | **Prueba del detalle del Excel en la base (04/11, entradas 95-96):** lectura del F-PYA (huella igual a la del navegador), carga, migración aditiva v7 → v8, API y caso sin archivo (33+ comprobaciones). Corre siempre sobre bases temporales. |
| `archivados/herramientas/probar_datos_servidor.js`, `snapshot_modelo.js`, `probar_render_sim.js`, `probar_libros_excel.js`, `probar_productivity_model.js` y sus `fotos_*.json` | **Archivadas el 04/11 (entrada 94):** dependían de leer o subir el Excel del presupuesto, que se retiró. |
| `../cargar_datos.py` + `../esquema_datos.sql` + `herramientas/test_cargar_datos.py` | **El cargador de datos (28/10):** al iniciar, `servidor.py` lleva `archivos/Presupuesto_Estandar_*.xlsx` (y la matriz de poda del F-PYA.001 si el estándar la trae vacía) a `datos/dashboard.db`, solo si algún archivo cambió (huella), en una transacción con 25 controles; la API de solo lectura es `/api/datos/estado` y `/api/datos/estandar`. `herramientas/cargar_estandar_a_sqlite.py` es ahora una envoltura del mismo cargador. **Fuente oficial desde el 28/10:** `archivos/Presupuesto_Estandar_2026-10-28.xlsx`, generado del V4 `andrea_sept_qali` (el del 16/10 era del forecast original) | Vigente |
| `herramientas/bi_cosecha_a_sqlite.py` | Carga `BI_Cosecha4.xlsx` (unidad compartida) en `BD/BI_Cosecha4.db`: UNA tabla `cosecha` con las 13 columnas del BI, solo cosecha real (sin las «campañas» 2025.3 y 2025.6, que son presupuesto y proyección). La pantalla Histórico la lee sola a través de `servidor.py` | Vigente |
| `IDEA_BASE_MAESTRA_Y_COPIAS_LOCALES.md` | Idea por investigar: base maestra, copia local por analista y comparar al compartir | Idea, sin decidir |
| **`TRASPASO_MODELO_DIMENSIONAL_2026-10-29.md`** | **Para continuar en otra sesión:** estado exacto del modelo dimensional, dónde está cada archivo, cómo rehacer el informe con archify (con las lecciones aprendidas), decisiones abiertas y el siguiente paso | Vigente (D2 sigue abierta) |
| **`MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md`** | **Base nueva estandarizada, solo dimensiones y hechos (sin bronze ni gold), con login y métricas:** **7 dimensiones y 16 hechos** (versión 2). D1 resuelta (login). Informe visual con los 4 ERD: `diagramas/modelo_dimensional.html` | Vigente |
| **`esquema_dimensional.sql`** | **DDL completo del modelo dimensional (01/11/2026):** 7 dimensiones, 16 hechos, 6 vistas de métricas, miembro «Sin dato» (key=0) en cada dimensión, anotado para SQL Server. Decisiones D2–D8 implementadas. Motor: SQLite portable | **Vigente (el código)** |
| **`../cargar_dimensional.py`** | **Cargador dimensional (01/11/2026):** lee `datos/dashboard.db` + `datos/BI_Cosecha4.db` → `datos/dimensional.db`. Idempotente (SHA-256), sin dependencias externas, registra controles en `fact_control_calidad`. `python_portable\python.exe cargar_dimensional.py` | **Vigente (el código)** |
| **`herramientas/test_dimensional.py`** | **Pruebas de la base dimensional (01/11/2026):** 7 bloques (estructura, Sin dato, volúmenes, cifras de negocio, integridad referencial, calidad, vistas). `python_portable\python.exe docs\herramientas\test_dimensional.py` | **Vigente (el código)** |
| `DATOS_PARA_SQLITE_2026-10-28.md` + `diagramas/datos_flujo.html` + `diagramas/datos_modelo.html` | Qué archivos hacen falta para cargar todo el dashboard (3 obligatorios y 1 opcional), el desglose de columnas de cada uno hacia las 19 tablas SQLite, SQLite frente a Parquet, decisiones (BI oficial, `openpyxl`, escenarios y precios en la misma base), lo construido el 28/10 y qué sigue. Los diagramas (archify) están en `diagramas/` y sus fuentes JSON en `diagramas/fuentes/` | Propuesta, sin decidir |
| `ORIGEN_DE_DATOS_PLANTILLA.md` | De dónde sale cada dato y qué preguntar a quien lo genera | Vigente |
| `PROXIMOS_AVANCES.md` | Lista de pendientes por prioridad (A9 = base maestra) | Vigente |
| **`AUDITORIA_CODIGO_2026-10-28.md`** | Revisión de calidad con el Prompt Maestro (`D:\Proyecctos\Backend\Prompt_Maestro_Calidad_Codigo_IA.md`): comprobaciones, limpieza (27 reglas de CSS y 5 ids muertos), funciones largas que crecieron (`renderSim` 524 líneas), estado **CON ADVERTENCIAS** y decisiones R1 a R3 | **Vigente (la más reciente)** |
| `FUENTE_DE_VERDAD_EXCEL_PRESUPUESTO.md` | De dónde sale cada número del Excel del presupuesto | Vigente |
| `Ingenieria_Inversa_Excel_Presupuesto_Cosecha_ACP.md` (en `D:\Proyecctos`, fuera de esta carpeta) | Cómo está hecho el Excel original del presupuesto | Referencia |

| `herramientas/` | Pruebas y herramientas de auditoría, parcheo y comparación (qué hace cada una: `README_EDITAR.txt` y las entradas de `CAMBIOS_2026-10-07.md`) | Vigente |

**Archivados (29/10/2026, en `archivados/`):** documentos que ya se implementaron, se reemplazaron o eran copias; se conservan solo por si hace falta ver cómo se pensó algo. Si un documento vigente cita uno de ellos, lleva el prefijo `archivados/`.
- Copias viejas (sin nada que no esté en el original; en `archivados/`): `CAMBIOS_2026-10-07 (2).md`, `DISENO_WISH_LIST (2).md`. Las copias idénticas de `DOCUMENTACION_Y_PLAN_REESTRUCTURACION` se unificaron en una sola (02/11, entrada 87).
- Resúmenes y traspasos superados por este índice, `CONTEXTO_PARA_AGENTE.md` y `CAMBIOS_2026-10-07.md`: `archivados/RESUMEN_IMPLEMENTADO_Y_PENDIENTE_2026-10-06.md`, `archivados/RESUMEN_PARA_CONTINUAR_2026-10-14.md`, `archivados/RESUMEN_DEL_DIA_2026-10-19.md`, `archivados/DOCUMENTACION_Y_PLAN_REESTRUCTURACION.md` (mapa del 23/09).
- Propuestas ya implementadas: `archivados/PROPUESTA_GANTT_INTERACTIVO_Y_EDITOR_POR_CAMPANA.md`, `archivados/PROPUESTA_UX_LAYOUT_MODULAR_2026-10-19.md`, `superpowers/specs/2026-10-07-escenarios-panel-gantt-cuadro-design.md`.
- Diagnósticos y auditorías con sus correcciones ya hechas (tanda 45 y siguientes): `archivados/FALLOS_Y_AUDITORIA_FORECAST_2026-10-16.md`, `archivados/VERIFICACION_CAMBIOS_Y_DESFASES_2026-10-16.md`, `archivados/AUDITORIA_CODIGO_2026-10-12.md` (la vigente es la del 28/10).
- Base de datos: `archivados/INFORME_BASE_DE_DATOS_LOCAL.md` (propuesta del 05/10, ya hecha), `archivados/BOSQUEJO_SQLITE.md`, `archivados/BOSQUEJO_SQLITE.sql` y `archivados/BOSQUEJO_SQLITE_v2_normalizado.sql` (el esquema vigente es `esquema_datos.sql`), `DEMO_BI_COSECHA_SQLITE_2026-10-21.html` con `herramientas/demo_bi_cosecha_a_sqlite.py` y `herramientas/probar_sqlite_v2.py`.
- Muestras: `Muestra_Excel_Escenarios_con_Gantt.xlsx` y `REVISION_ESTANDAR_PARA_SQLITE_2026-10-21.html` (versión visual del `.md` del mismo nombre).
## 2. Mapa del código

Sin compilación ni módulos: scripts globales, en este orden de carga (`index.html`). Cada archivo se versiona con `?v=N` (súbelo cuando lo cambies).

| Archivo | Versión | Qué hace | Saltos de línea |
|---|---|---|---|
| `historicoVista.js` | 7 | **Nuevo (21/10):** la pantalla «Histórico y Productividad» con el diseño nuevo (cabecera, filtros, seis indicadores, tres pestañas). Solo presentación: reutiliza los cálculos de `app.js` y los gráficos de `historicoGraficos.js`; suma la superficie y las plantas de los indicadores, «Hallazgos verificables» y el ranking de t/ha por módulo. Se engancha a `renderHistory`. Clave `acp_dashboard_histtab_v1` = pestaña elegida | LF |
| `historicoBD.js` | 6 | **(28/10: v4) Si el servidor ya cargó el BI en su base, `dashboard.db` aparece primero en el selector y es la fuente por defecto (`/api/datos/historico`).** **Nuevo (21/10):** lee solo el histórico de cosecha de una base SQLite de la carpeta local (`BD/`) a través de `servidor.py` (`/api/bd/lista`, `/api/bd/historico`); barra «Base de datos» dentro de «Carga de Datos» (`#histBd`). Se carga justo después de `app.js` | LF |
| `datosBD.js` | 5 | **Nuevo (28/10):** al abrir la página con `servidor.py`, lee solo el presupuesto estándar de la base del servidor (`/api/datos/estado` y `/api/datos/estandar`), lo arma con el mismo código que lee el Excel (`buildBudgetFromSheets` en `app.js`) y rellena fechas de siembra y matriz de poda; barra «Datos del servidor» al inicio de «Carga de Datos» (`#datosBd`). Reglas: se lee si no hay presupuesto, o si el guardado viene del servidor y cambió la huella de los archivos; un presupuesto subido a mano no se pisa. Se carga después de `historicoBD.js`. Prueba: `herramientas/probar_datos_servidor.js` | LF |
| `trabajoBD.js` | 3 | **Nuevo (29/10):** con `servidor.py`, pone de acuerdo el navegador y la base en escenarios, precios, curvas propias, tipo de año y escenario base al arrancar (su `sincronizar()` corre antes de `app.js`, ver el cargador al final de `index.html`) y envía cada cambio (`persistScenarios` en `escenario.js`, `saveWishPricesNow` en `wishlist.js`, `persistCurves` en `app.js`, `podaYearSet` en `matrizPoda.js`, `persistBaseScenario` en `escenario.js`). Sin servidor no hace nada. Se carga después de `almacen.js` | LF |
| `almacen.js` | 2 | **Nuevo (20/10):** almacén de datos grandes en IndexedDB (`BigStore`), con migración desde localStorage; `app.js` se carga recién cuando termina de leerlo | LF |
| `notificaciones.js` | 4 | Avisos, panel de notificaciones, `escapeHtml` | LF |
| `python_portable/` + `iniciar_servidor.bat` | — | Python 3.14.5 portable (107 MB: el «embeddable» oficial con `pyarrow` 24.0.0) que el `.bat` usa primero; sin él usa el Python instalado y, si tampoco hay, avisa. Permite correr `servidor.py` en equipos sin Python (copiar toda la carpeta del proyecto) | Vigente |
| `podasReal.js` | 4 | Poda real del histórico de podas (`.parquet` de `archivos/` o de la carpeta de bases, solo la serie «Real»), que `servidor.py` entrega en `/api/podas` (necesita `pyarrow`): filas «↳ Poda real» bajo cada bloque del presupuesto y las campañas anteriores como filas propias en el Gantt de Escenarios (interruptor «Poda real»). Opcional: quitar su `<script>` lo apaga. Pruebas: `docs/herramientas/test_podas.py` | LF |
| `compactar.js` | 4 | Interruptor «Comprimir» reutilizable (hoy en el Gantt de Escenarios): encoge las filas hasta que caben en pantalla. Opcional: quitar su `<script>` de index.html lo apaga y el Gantt sigue igual. Prueba: `docs/herramientas/test_compactar.js` | LF |
| `filtros.js` | 18 | Filtros por casillas, cascada, franja, «Limpiar filtros» | LF |
| `yieldFallback.js` | 3 | kg/planta estimado cuando falta el dato | LF |
| `calendario.js` | 9 | Aritmética de semanas (ciclo fijo de 52; la semana 53 se funde con la 52), ventana del eje, meses | LF |
| `escenario.js` | 198 | Motor del simulador, Escenarios, Editor de Ajustes (tipo de año, ajustes del escenario resaltado), Consolidado y aporte, «Escenario base» | LF |
| `matrizPoda.js` | 23 | Matriz de semanas óptimas de poda y tipo de año por campaña | LF |
| `matrizCurvas.js` | 17 | Pantalla «Matriz y Curvas» | LF |
| `exportarExcel.js` | 4 | Motor propio para escribir .xlsx | LF |
| `exportaciones.js` | 43 | Los libros de los botones «Exportar a Excel» (el de «⇩ Datos» baja los datos por módulo y variedad de cada escenario en año neutral y caliente; el de Escenarios trae además las hojas «Gantt de poda» y «Calendario de poda» y una columna de poda por escenario en «Detalle por bloque») | LF |
| `historicoGraficos.js` | 14 | Gráficos de campaña (ocultos; **se cargan bajo demanda**, versión dentro de `app.js`) | LF |
| `wishlist.js` | 58 | Wish List, precios, ingreso, comparación entre escenarios (`wishCmpRef`) | LF |
| `gantt.js` | 74 | Gantt de poda editable | LF (medido el 09/11) |
| `ganttPantalla.js` | 2 | Pantalla suelta del Gantt (oculta; **se carga bajo demanda**) | LF |
| `archivados/ganttcal.js` | — | Copia vieja del calendario del Gantt (movida a `archivados/` el 28/10: ningún archivo la cargaba). `package.json` y `package-lock.json` (solo `sqlite3` de npm, sin uso) también están ahí | LF |
| `app.js` | 200 | Estado global, gráficos, Histórico (con bloques que solo están en el histórico), lectura de Excel (parser v5, curvas en ejecución), persistencia | LF |
| `styles.css` | 179 | Estilos (todos los tamaños de letra pasan por `--fs`) | LF |
| `index.html` | — | Estructura de las pantallas | LF |

Librerías incluidas (sin internet): `echarts.min.js`, `tabulator.min.js/.css`.

**Servidor y base (Python, en la raíz):** `servidor.py` (sirve la página y la API), `cargar_datos.py` + `controles_datos.py` + `cosecha_bi.py` (llevan los archivos a la base al iniciar), `trabajo_bd.py` (escenarios, precios, curvas propias, tipo de año y escenario base, y el cambio de versión del esquema sin perder nada) y `esquema_datos.sql` (esquema vigente, versión 7). `estandarizar_archivo.py` convierte un forecast al archivo estándar.

**Carpetas de datos:** `archivos/` (Excel de origen: nunca se modifican; `Presupuesto_Estandar_*.xlsx`, `Fechas_Siembra.xlsx`, el F-PYA.001 de donde sale la matriz de poda, el forecast V4 oficial y el «Forecast vs Wish List»), `datos/` (la base `dashboard.db` y sus copias en `datos/respaldo/`), `BD/` (carpeta de bases con el BI de cosecha; el servidor la busca ahí, en `datos/` o donde diga `--bd`) y `archivados/` (cosas viejas del código). Hoy el BI y el parquet de podas están en `datos/`.

Cálculos compartidos entre la pantalla y el Excel exportado: `productivityModel()` (app.js, tabla de Histórico) y `wishModel()` (wishlist.js). Si cambias uno, cambia también lo que baja a Excel.

## 3. Qué se guarda en el navegador (IndexedDB y `localStorage`)

> **Desde el 20/10, los datos grandes viven en IndexedDB** (`almacen.js`, `BigStore`): `acp_dashboard_budget_v1`, `budget_src_v1`, `hist_v1`, `exceldetail_v1`, `podamatrix_v1`, `scenarios_v1` y `curves_v1`. Se migran solos desde localStorage la primera vez. Sin IndexedDB todo cae a localStorage como antes. Para borrar todo en una prueba: `await BigStore.clearAll()` en la consola. Las demás claves de la tabla siguen en localStorage. El histórico (`hist_v1`) ahora sí se guarda sin fallar por falta de espacio.

| Clave | Qué guarda | La borra «Borrar datos cargados» |
|---|---|---|
| `acp_dashboard_budget_v1` | El presupuesto leído (filas, curvas, tiempos, Wish List) | Sí |
| `acp_dashboard_budget_src_v1` | Copia del Excel original (base64) para releerlo si la lectura quedó vieja | Sí |
| `acp_dashboard_scenarios_v1` | Escenarios guardados | No (son trabajo de la persona) |
| `acp_dashboard_histbd_v1` | Base `.db` elegida para el histórico y su huella (nombre, fecha y tamaño): si cambia, la página la vuelve a leer sola | No |
| `acp_dashboard_basescen_v1` | Escenario guardado elegido como «Presupuesto» con la estrella (vacío = el presupuesto del Excel) | No |
| `acp_dashboard_sowing_v1` | Fechas de siembra (da la columna Edad) | Sí |
| `acp_dashboard_prices_v1` | Precios de la Wish List | No |
| `acp_dashboard_podamatrix_v1` | Matriz de poda, con lo subido (`orig`) y lo editado | Sí |
| `acp_dashboard_curves_v1` | Curvas propias | No (se quitan con la × o «Eliminar») |
| `acp_dashboard_simview_v1` | Vista elegida del gráfico de Escenarios | — |
| `acp_dashboard_simdiffmode_v1` | Modo del gráfico «Diferencia» (kilos o precio) | — |
| `acp_dashboard_yeartypes_v1` | Tipo de año (frío/caliente) de las campañas que no son neutrales | No |
| `acp_dashboard_histview_v1` | Vistas elegidas de los gráficos de campaña (hoy ocultos) | — |
| `acp_dashboard_bigtext_v1` | «Letra grande» encendida o no | — |

> **Desde el 29/10, con `servidor.py`,** `acp_dashboard_scenarios_v1`, `acp_dashboard_prices_v1`, `acp_dashboard_curves_v1` y `acp_dashboard_yeartypes_v1` además se copian a `datos/dashboard.db` (tablas `escenario`, `escenario_ajuste`, `precio`, `curva_propia`, `curva_propia_semana` y `tipo_anio`) y, al abrir, la base manda (ver `trabajoBD.js`). La clave `acp_dashboard_trabajo_visto_v1` (localStorage) guarda los ids de escenarios que la base ya conoció; `acp_dashboard_curves_at_v1` y `acp_dashboard_yeartypes_at_v1`, y `acp_dashboard_basescen_at_v1`, la hora de la última edición de las curvas, del tipo de año y del escenario base (gana la copia más reciente). Borrar los datos del navegador ya no pierde escenarios, precios, curvas ni tipo de año si el servidor está corriendo.

**Histórico:** desde el 20/10 se guarda en IndexedDB (antes fallaba por el tope de localStorage). Si TI borra los datos del navegador se pierde todo lo de la tabla. Con el servidor, escenarios, precios, curvas propias, tipo de año y escenario base también están en `datos/dashboard.db`. Los escenarios se pueden respaldar en .json; la matriz, en Excel (el mismo archivo se vuelve a subir).

## 4. Lo que está oculto «por ahora»

| Qué | Dónde está | Cómo volver a mostrarlo |
|---|---|---|
| Pantalla «Gantt de Poda» del menú | `index.html`, botón `data-page="gantt"` con `hidden` | Quitar el atributo `hidden` del botón. El Gantt de la pestaña de Escenarios no depende de ella |
| Textos descriptivos largos (avisos de datos, ayudas, lecturas, notas) | `styles.css` (última regla `html:not(.show-help)`) | Abrir la página con `?textos` al final de la dirección |
| Selector «Apilada / Lado a lado» | `index.html`, `.view-seg` y `.slb-lbl` con `hidden` | Quitar el atributo `hidden`; además `_simLayoutPref` en `escenario.js` ya no lee la preferencia guardada |

## 5. Decisiones que conviene recordar

- **El Base nunca cambia:** sin ajustes, el escenario es igual al presupuesto del Excel (comprobado con 18.727.481 kg de 26/27, el oficial desde el 19/10; los 27.424.008 kg eran del forecast original).
- **No se inventan datos:** sin factor en la matriz, el kg no cambia («sin factor»); una variedad sin curva avisa; el kg/planta estimado se marca con *.
- **Efecto de la poda en el kg:** `kg nuevo = kg × f(poda nueva) ÷ f(poda del presupuesto)`, año neutral. Solo cambian los kg, **no el precio** (no hay histórico de precios para estimar esa reacción).
- **Campaña en curso:** la 26/27 no se compara como si estuviera completa.
- **Rendimiento de una campaña:** kilos ÷ hectáreas de todos los bloques (como el ACUMULADO de la matriz), no el promedio de los t/ha de cada bloque.
- **Las semanas** son semanas ISO del año calendario (semana 1 = enero); la 53 se funde con la 52. Los meses siguen la tabla del Excel (ABR = semanas 14-18).
- **Excel original:** nunca se modifica.
- **Trabajo de la persona (29/10):** escenarios, precios, curvas propias, tipo de año y escenario base se guardan también en datos/dashboard.db; al abrir manda la base y, en lo que se reemplaza entero (precios, curvas, tipo de año, escenario base), gana lo editado más recientemente. El datos/dashboard.db no se borra ni se recrea: el cambio de versión conserva ese trabajo (	rabajo_bd.py).
- **Nombres y colores (20/10):** Presupuesto `#FFC000`, Wish List `#203864`, 26/27 = «Ajuste Sept. 26/27» `#8497B0`; con la estrella, el presupuesto toma el color del escenario elegido. El Wish List de la curva solo es de 27/28.
- **Escenario actual:** ya no se dibuja en gráficos ni tablas; los cambios se ven al guardar un escenario. Un escenario guardado solo aplica a las campañas donde cambió algo.
- **Semana campaña (Editor):** semanas entre la poda de la campaña anterior y la de esta = semanas ISO reales entre las dos podas (`isoWeeksBetween`; un año = 52 semanas, o 53 si entre las dos hay 2026 o 2032; el año de cada poda sale de `ganttYear`); lo que pasa del año se muestra el total corrido (69) y el globo lo desglosa («1 año (52 semanas) + 17 del otro año»); el globo trae las fechas y los días (× 7). Desde el 26/10 es de poda a poda (ya no mide descanso/traslape ni usa «Tiempos» ni la curva); **se mueve al editar podas a mano (desde el 26/10, entrada 31 de `CAMBIOS_2026-10-07.md`)**: usa la poda vigente de cada campaña (la editada, la del escenario que se ve o, si no hay, la del presupuesto); la columna está visible (`GRID_SHOW_REST = true`), siempre en positivo (rojo = traslape); en bloques nuevos, desde la siembra (solo si ≤ 52 semanas).

## 6. Pendiente y sin probar
La lista vigente (pruebas que faltan, decisiones de datos y de pantalla, refactor de funciones largas, ideas grandes) está en **`PROXIMOS_AVANCES.md`**; aquí solo lo que más conviene no olvidar:
- Nunca se probó en **Edge ni Firefox** (los navegadores de la empresa), ni con **dos navegadores** sobre la misma base, ni los `.xlsx` exportados en **Excel real**, ni el arrastre con el ratón en el Gantt por módulo.
- Decisiones de datos: Sekoya Pop, Qali, los «Inicio Cosecha» y la versión del F-PYA **ya están resueltos** (el 29/10 se decidió que todo dato del presupuesto sale del V4 `andrea_sept_qali`; detalle en `PROXIMOS_AVANCES.md`, sección 3). Siguen abiertas las fechas de siembra de 34 bloques, la condición anterior al presupuesto y abril contra mayo en la Edad.
- La etiqueta de campaña cambia el 1 de **abril** pero la Edad cuenta desde el 1 de **mayo**.

## 7. Cómo se prueba (receta usada)

1. Con tu base intacta: `python_portable\python.exe servidor.py --datos <copia de datos\dashboard.db> --puerto 8799 --sin-navegador` y abrir `http://localhost:8799`. (El 8791 es el servidor del usuario; `preview_start dashboard` lo levanta con `python`.) Con datos reales ya cargados por el servidor no hace falta subir nada a mano; sin servidor, en «Carga de Datos» se suben el presupuesto, el histórico y `Fechas_Siembra.xlsx`.
2. Comprobar con las cifras de referencia de `PROXIMOS_AVANCES.md` (26/27 = 18.727.481 kg, 349 bloques).
3. Pruebas automáticas: las de la base con `python_portable\python.exe docs\herramientas\test_trabajo_bd.py` (y `test_cargar_datos.py`, `test_cargar_historicos.py`, `test_podas.py`); las de la página en la consola (`probar_*.js`, `snapshot_modelo.js`; ver `README_EDITAR.txt`). Las pruebas de fotos suponen que no hay matriz ni siembra (`podaMatrixClear(); clearSowing();`).
4. Al terminar, limpiar lo guardado del navegador con `await BigStore.clearAll()` en la consola, parar el servidor de prueba y borrar la copia de la base.

| `../versiones_bd.py` + `../lectura_estandar.py` + `../versionesBD.js` + `../versiones.css` + `herramientas/test_versiones_bd.py` + `herramientas/probar_versiones.js` | **Versiones de la base en parquet (entrada 113):** copias de lo cargado en `datos/versiones/` (una automática al terminar cada carga o restauración, las últimas 5, y las que se guardan con nombre) para conservar el histórico, comparar (curva y tabla de diferencias), restaurar y eliminar. Diseño y plan en `superpowers/specs/` y `superpowers/plans/`. CLI: `python_portable\python.exe versiones_bd.py --listar` | Vigente |
