DASHBOARD PRESUPUESTO ARÁNDANO — EVERGREEN V6 (EDITABLE)

La aplicación arranca vacía: no trae datos de fábrica. Todo sale del Excel de forecast
(por ejemplo "automatización del forecast.xlsx") que se sube en "Carga de Datos".

ARCHIVOS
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
- exportaciones.js .......... los libros que bajan los botones «Exportar a Excel» (Histórico, Escenarios, Wish List, Matriz)
- filtros.js ................ filtros por casillas, cascada entre filtros y "Limpiar filtros"
- calendario.js, yieldFallback.js, notificaciones.js ... utilidades compartidas
- echarts.min.js, tabulator.min.js/.css ... librerías (gráficos y tablas editables)
- BI_Cosecha2.csv / .xlsx ... histórico de cosecha de ejemplo (opcional, se sube en "Carga de Datos")
- Fechas_Siembra.xlsx ...... fechas de siembra por módulo y variedad (opcional; da la Edad del cuadro de Histórico)

USO
1. Abre index.html con doble clic (Chrome o Edge) o con un servidor local (python -m http.server 8791).
2. "Carga de Datos" → sube el Excel de forecast (hojas Programacion, Curva_Proyectada y Tiempos como
   Tablas de Excel; las hojas "Wish List" y "Curvas en ejecución" son opcionales. Con "Curvas en ejecución",
   los bloques que tienen su curva real se reparten con ella. Programacion acepta además las columnas
   opcionales "Transición" e "Inicio Cosecha").
2b. Opcional: en "Carga de Datos" sube también el Excel del presupuesto original (F-PYA.001) en "Matriz de semanas óptimas
   de poda"; con ella Escenarios y Wish List calculan solos cuántos kg se ganan o pierden al mover la poda (columna «kg/planta calc.»).
3. Los datos se guardan en este navegador. Si TI borra los datos del navegador, hay que volver a subirlos.

AL EDITAR EL CÓDIGO
- Sube el número "?v=" del archivo que cambies en index.html; si no, el navegador muestra la versión vieja.
- app.js y gantt.js usan saltos de línea CRLF; el resto, LF. Respétalos.
- Documentación: empieza por INDICE_DOCUMENTACION.md (qué documento sirve para qué, claves guardadas, lo oculto y lo pendiente); CAMBIOS_*.md es el detalle más reciente.
- Oculto por ahora (se muestra quitando el atributo hidden en index.html): el botón «Gantt de Poda» del menú y los gráficos de campaña bajo la matriz de Histórico (#histAnalytics).

- Presentación: los textos descriptivos largos están ocultos. Para verlos, abrir la página con ?textos al final de la dirección.
- Los datos grandes (presupuesto, histórico, escenarios, matriz, curvas) se guardan en IndexedDB (almacen.js); para borrarlos en una prueba, en la consola: await BigStore.clearAll()
- Después de actualizar archivos, recarga con Ctrl+F5 para no ver versiones viejas.

El Excel original nunca se modifica.
