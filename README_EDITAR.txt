DASHBOARD PRESUPUESTO ARÁNDANO — EVERGREEN V6 (EDITABLE)

La aplicación arranca vacía: no trae datos de fábrica. Todo sale del Excel de forecast
(por ejemplo "automatización del forecast.xlsx") que se sube en "Carga de Datos".

ARCHIVOS
- python_portable/ .......... Python 3.14.5 portable (el «embeddable» oficial de python.org, firmado por la Python Software Foundation) con pyarrow 24.0.0: iniciar_servidor.bat lo usa primero, así el equipo NO necesita tener Python instalado (si la carpeta no está, usa el Python instalado). Para llevar el servidor a otro equipo, copia TODA la carpeta del proyecto con python_portable dentro. Para rehacerla: bajar python-3.14.5-embed-amd64.zip de python.org, descomprimirlo en python_portable/, agregar la línea «Lib\site-packages» a python314._pth y ejecutar «python -m pip install --no-deps --only-binary=:all: --target python_portable/Lib/site-packages pyarrow»
- servidor.py / iniciar_servidor.bat ... servidor local (http://localhost:8791). Además lee las bases SQLite (.db) de la carpeta BD (o la que indiques con --bd, la variable DASHBOARD_BD o un archivo bd_carpeta.txt) y se las entrega a la página (el histórico de cosecha: una base de una sola tabla `cosecha` hecha con docs/herramientas/bi_cosecha_a_sqlite.py desde BI_Cosecha4.xlsx): GET /api/bd/lista y /api/bd/historico (solo lectura) y GET /api/podas (poda real del .parquet de podas; necesita pyarrow)
- historicoVista.js ......... pantalla «Histórico y Productividad» (diseño nuevo): pestañas Visión ejecutiva / Diagnóstico semanal / Explorador detallado, hallazgos verificables y ranking de t/ha por módulo; solo presentación, los cálculos son los de app.js
- historicoBD.js ............ al abrir la página con ese servidor, lee solo el histórico de cosecha de la base más reciente de la carpeta BD (barra «Base de datos» dentro de «Carga de Datos»). Sin servidor no hace nada y el histórico se sube como siempre
- datosBD.js ................ al abrir la página con servidor.py, lee solo el presupuesto estándar de la base del servidor (/api/datos/estandar) y las fechas de siembra y la matriz de poda; barra «Datos del servidor» arriba en «Carga de Datos». Un presupuesto subido a mano no se pisa. Sin servidor no hace nada
- almacen.js ................ almacén de datos grandes en IndexedDB (presupuesto, histórico, escenarios, matriz, curvas): sustituye al tope de 5-10 MB de localStorage; app.js arranca cuando termina de leerlo
- index.html ................ estructura de las pantallas (Escenarios, Wish List, Histórico y Productividad, Matriz y Curvas; el «Gantt de Poda» suelto está oculto del menú por ahora)
- styles.css ................ estilos
- app.js .................... estado global, gráficos, Histórico, Curvas, lectura del Excel, persistencia, arranque
- escenario.js .............. motor del simulador, panel de escenarios y Editor de Ajustes por campaña
- gantt.js .................. Gantt de poda editable por módulo (con «Ver variedad») y su calendario con desglose por módulo
- wishlist.js ............... Wish List, precios e ingreso
- matrizPoda.js ............. matriz de semanas óptimas de poda (factor de rendimiento por variedad y semana de poda): carga, guardado y edición; el efecto en los kg se calcula en escenario.js
- matrizCurvas.js ........... pantalla «Matriz y Curvas»: ver y modificar la matriz de poda y las curvas propias, y el factor de la matriz junto a la curva real
- historicoGraficos.js ...... gráficos de análisis de campañas bajo la matriz de Histórico (cuándo se cosecha, kilos, hectáreas y rendimiento, variedades, pico)
- exportarExcel.js .......... motor para escribir archivos .xlsx de verdad (formato, filtros, gráficos nativos), sin librerías
- exportaciones.js .......... los libros que bajan los botones «Exportar a Excel» (Histórico, Escenarios —con las hojas del Gantt de poda y su calendario—, Wish List, Matriz)
- filtros.js ................ filtros por casillas, cascada entre filtros y "Limpiar filtros"
- podasReal.js .............. poda REAL del histórico de podas (archivo .parquet con «podas» en el nombre, en archivos/ o en la carpeta de bases; solo la serie «Real»): lo lee servidor.py con pyarrow (GET /api/podas) y el Gantt de Escenarios lo muestra con el interruptor «Poda real». Sin servidor o sin pyarrow no hace nada. Opcional: quita su línea <script> de index.html y todo queda como antes
- calendario.js, yieldFallback.js, notificaciones.js ... utilidades compartidas
- compactar.js .............. interruptor «Comprimir» (hoy en la pestaña «Gantt de poda» de Escenarios): hace caber todas las filas en pantalla. Opcional: quita su línea <script> de index.html y el Gantt queda como antes; reutilizable en otras vistas (ver su encabezado)
- echarts.min.js, tabulator.min.js/.css ... librerías (gráficos y tablas editables)
- BI_Cosecha2.csv / .xlsx ... histórico de cosecha de ejemplo (opcional, se sube en "Carga de Datos")
- Fechas_Siembra.xlsx ...... fechas de siembra por módulo y variedad (opcional; da la Edad del cuadro de Histórico)

USO
1. Abre index.html con doble clic (Chrome o Edge) o con el servidor local: iniciar_servidor.bat (o python servidor.py; con --bd "C:
uta" apunta a otra carpeta de bases). Solo con ese servidor el histórico se lee solo de la carpeta BD; con python -m http.server o con doble clic se sube el archivo en "Carga de Datos".
2. "Carga de Datos" → sube el Excel de forecast (hojas Programacion, Curva_Proyectada y Tiempos como
   Tablas de Excel; las hojas "Wish List" y "Curvas en ejecución" son opcionales. Con "Curvas en ejecución",
   los bloques que tienen su curva real se reparten con ella. Programacion acepta además las columnas
   opcionales "Transición" e "Inicio Cosecha").
2b. Opcional: en "Carga de Datos" sube también el Excel del presupuesto original (F-PYA.001) en "Matriz de semanas óptimas
   de poda"; con ella Escenarios y Wish List calculan solos cuántos kg se ganan o pierden al mover la poda (columna «kg/planta calc.»).
3. Los datos se guardan en este navegador. Si TI borra los datos del navegador, hay que volver a subirlos.

AL EDITAR EL CÓDIGO
- Sube el número "?v=" del archivo que cambies en index.html; si no, el navegador muestra la versión vieja.
- Solo gantt.js usa saltos de línea CRLF (y CAMBIOS_2026-10-07.md); el resto, LF (medido el 21/10). Respeta el fin de línea de cada archivo.
- Documentación: empieza por INDICE_DOCUMENTACION.md (qué documento sirve para qué, claves guardadas, lo oculto y lo pendiente); CAMBIOS_*.md es el detalle más reciente.
- Oculto por ahora (se muestra quitando el atributo hidden en index.html): el botón «Gantt de Poda» del menú y los gráficos de campaña bajo la matriz de Histórico (#histAnalytics).

- Presentación: los textos descriptivos largos están ocultos. Para verlos, abrir la página con ?textos al final de la dirección.
- Los datos grandes (presupuesto, histórico, escenarios, matriz, curvas) se guardan en IndexedDB (almacen.js); para borrarlos en una prueba, en la consola: await BigStore.clearAll()
- Después de actualizar archivos, recarga con Ctrl+F5 para no ver versiones viejas.

El Excel original nunca se modifica.
docs/herramientas/snapshot_modelo.js: prueba de caracterización (hash del Gantt, Editor, curva, calendario y Excel de Escenarios). Córrela antes y después de refactorizar y las fotos deben ser iguales (ver CAMBIOS entrada 35).
docs/herramientas/probar_bloqueo_poda_hecha.js: prueba (consola de la página) de que una poda ya hecha según el histórico de podas no se puede mover en el Gantt ni en el Editor.
docs/herramientas/probar_kg_por_mes.js: prueba (consola de la página) de «Kg por mes» en modo Diferencia: la suma de los meses = la pastilla del escenario.
docs/herramientas/probar_ventana_grande.js: prueba (consola de la página) de la ventana grande ⛶: pestañas, escenarios junto a la curva, ventana «fluida» del Gantt y del Editor (cabecera que sube al bajar), Consolidado y que todo vuelva a su sitio al cerrar.
docs/herramientas/probar_poda_real_gantt.js: prueba (consola de la página, con servidor.py y el histórico de podas) de «Poda real» en el Gantt: cada bloque ya podado dibuja su poda real en su fila (también si coincide con el presupuesto), sin filas «↳ Poda real» de más, y con «Poda real» apagada vuelve la barra amarilla.
docs/herramientas/probar_apilado_escenarios.js: prueba (consola de la página, con dos escenarios guardados) del apilado «Diferencia vs escenario», de que la base de la comparación solo se ofrece donde sirve y de que la barra de zoom conserva sus tiradores verdes.
docs/herramientas/audit.js, audit3.js, reach.js: análisis estático (node docs/herramientas/audit.js "<carpeta del proyecto>"); leen todos los .js de la carpeta. Informe y cómo repetirlo: docs/AUDITORIA_CODIGO_2026-10-28.md.
docs/herramientas/css_muerto.js: lista (y con --aplicar quita) las reglas de styles.css cuyas clases ningún HTML/JS puede generar.
docs/herramientas/probar_render_sim.js + fotos_render_sim.json: prueba (consola de la página) de renderSim: 68 combinaciones de la curva semanal; compara con las huellas guardadas. Correr antes y después de tocar renderSim o lo que dibuja la curva.
docs/herramientas/test_css_muerto.js: prueba (node) de css_muerto.js con un proyecto de juguete.
docs/herramientas/probar_build_programacion.js + fotos_build_programacion.json: prueba (consola de la página) de buildFromProgramacion: 41 huellas (2 libros reales de archivos/ y casos armados a mano). Correr antes y después de tocar la lectura de «Programacion».
docs/herramientas/probar_libros_excel.js + fotos_libros_excel.json: prueba (consola de la página) de los tres libros de Excel (Escenarios, Wish List, Histórico): 39 huellas con el reloj congelado. Correr antes y después de tocar exportaciones.js.
docs/herramientas/probar_productivity_model.js + fotos_productivity_model.json: prueba (consola de la página) de productivityModel (matriz de Histórico): 27 huellas, con histórico y siembra inventados y el reloj congelado. Correr antes y después de tocar productivityModel. La misma prueba (fotosRenderProductivity / probarRenderProductivity, con fotos_render_productivity.json: 27 combinaciones, 67 huellas) cubre lo que dibuja renderProductivity; usar una ventana de 1600 px.
cargar_datos.py + esquema_datos.sql: la base datos/dashboard.db es la fuente de verdad y arrancar el servidor NO la toca (desde la entrada 114 de CAMBIOS): los Excel de archivos/ solo entran cuando se pide, con python_portable\python.exe cargar_datos.py [--forzar] o arrancando con --cargar (solo si algún archivo cambió; antes se guarda una versión). Única excepción: el primer uso (sin base con datos) carga solo. servidor.py acepta --cargar, --forzar-carga y --sin-carga (nunca carga). API: /api/datos/estado y /api/datos/estandar. Prueba: python_portable\python.exe docs\herramientas\test_cargar_datos.py
trabajo_bd.py + trabajoBD.js: con servidor.py, los escenarios guardados, los precios del Wish List, las curvas propias, el tipo de año por campaña y el escenario elegido como presupuesto también se guardan en datos/dashboard.db (GET/PUT /api/trabajo) y la página los recupera al abrir; sin servidor siguen solo en el navegador. Al cambiar la versión del esquema (esquema_datos.sql) la base se vuelve a crear conservando ese trabajo, con copia en datos/respaldo/. servidor.py --datos RUTA.db usa otra base para probar sin tocar la tuya. Prueba: python_portable\python.exe docs\herramientas\test_trabajo_bd.py
cosecha_bi.py + controles_datos.py: el cargador (cargar_datos.py) también lleva el BI de cosecha (BD/*.db o datos/*.db con la tabla cosecha; el parquet de podas, en BD/, archivos/ o datos/) y el parquet de podas a datos/dashboard.db (cosecha_semana y poda_real); /api/datos/historico y /api/podas salen de ahí. En la pantalla Histórico, «dashboard.db» es la fuente por defecto; las demás bases siguen en el selector. Prueba: python_portable\python.exe docs\herramientas\test_cargar_historicos.py
