# Resumen para continuar en otro equipo (cierre del 14/10/2026)

Documento de traspaso: reúne el estado del proyecto, lo hecho en esta sesión, lo pendiente y cómo retomar sin depender de la memoria de esta máquina. Pensado para leerse solo, sin haber visto la conversación. La bitácora completa está en `CAMBIOS_2026-10-07.md` y el índice de documentos en `INDICE_DOCUMENTACION.md`.

> **Actualización 2 (19/10/2026):** cada escenario guardado tiene un botón ☆/★ para usarlo como base. Se probó un ciclo de 53 semanas y **se revirtió por decisión del usuario: el sistema trabaja solo con 52 semanas**. Versiones al 19/10: app 152 · escenario 95 · wishlist 36 · exportaciones 23 · matrizPoda 17 · matrizCurvas 11 · gantt 20 · calendario 7 · styles 126 · historicoGraficos 8. Ver tanda 39 en `CAMBIOS_2026-10-07.md`.

> **Actualización del 19/10/2026:** el 16–18/10 se pegaron en la carpeta cambios hechos en otra sesión (curvas en ejecución como base, columnas «Transición» e «Inicio Cosecha», «Escenario base» elegible, archivo estandarizado v1, parser v3). Se revisaron: **todo lo de las tandas 21–37 sigue vigente** y la Base 26/27 = 27.424.008 kg se mantiene. Versiones nuevas: app 150 · escenario 92 · wishlist 34 · exportaciones 21 · styles 125 (las demás sin cambio). Se corrigió un error mío en la exportación (tanda 38). **Leer primero `CONTEXTO_PARA_AGENTE.md` y luego esta página.** Sobre los ~5.000 kg (§5): lo que diferenciaba a Sekoya y Biloxi era el reparto semanal, ya analizado en `VERIFICACION_CAMBIOS_Y_DESFASES_2026-10-16.md` (quedan decisiones de datos: formación 23 o 24, inicios escritos a mano, Qali). Pendientes nuevos de esa verificación: ejecución real rotada dos veces en el Excel, descomposición por causa con «Escenario base», «Inicio Cosecha» 53 y mover un inicio de 52 a 1. Las versiones de §3 son las del 14/10.

## 1. El proyecto
- **Qué es:** simulador web de presupuesto de arándano (JavaScript puro, sin servidor): Escenarios y Wish List, Gantt de poda, Histórico y productividad, Matriz y curvas, Carga de datos. Carpeta: `Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE`. Se abre con doble clic en `index.html`.
- **Archivos de datos de prueba** (carpeta `archivos/`): `automatización del forecast.xlsx` (presupuesto), `BI_Cosecha2.xlsx` (histórico diario), `Fechas_Siembra.xlsx`; y, un nivel arriba, `Matriz de poda.xlsx` y el Excel maestro `2.- F-PYA.001 Presupuesto Campaña 2026 - 2027 … (29,370 t)…xlsx`.
- **Cifra de control:** la Base 26/27 debe dar **27.424.008 kg**.
- **Servidor para probar:** `.claude/launch.json` define `python -m http.server 8791` (en la carpeta del proyecto). El panel del navegador de Claude guarda en caché el `index.html`: abrir con `?x=N` distinto en cada recarga.

## 2. Reglas de trabajo del usuario (se mantienen)
1. Cambios **quirúrgicos**; analizar primero y preguntar cuando haga falta; lo más crítico primero.
2. **Medir con los archivos reales** antes y después; distinguir hechos de hipótesis; no inventar datos.
3. Conservar los finales de línea de cada archivo: **CRLF** en `app.js`, `escenario.js`, `wishlist.js`, `gantt.js` y `docs/CAMBIOS_2026-10-07.md`; **LF** en el resto.
4. Al editar JS o CSS, subir el `?v=N` en `index.html` (y `historicoGraficos.js?v=` dentro de `app.js`).
5. Documentar cada tanda en `docs/CAMBIOS_2026-10-07.md` y actualizar versiones en `INDICE_DOCUMENTACION.md`.
6. Al terminar pruebas: borrar `acp_*` de `localStorage`, los temporales (`_tmp_matriz.xlsx`, `_cov/`), dejar el visor en tamaño normal y detener el servidor.
7. Cerrar cada trabajo con: **resuelto / pendiente / siguiente paso**. El usuario suele decir «aplica las recomendadas» tras un análisis.

## 3. Estado actual (versiones al 14/10/2026)
`app.js` 148 · `escenario.js` 89 · `wishlist.js` 33 · `exportaciones.js` 19 · `matrizPoda.js` 15 · `matrizCurvas.js` 9 · `gantt.js` 18 · `filtros.js` 18 · `styles.css` 124 · `historicoGraficos.js` 6 (carga bajo demanda) · `ganttPantalla.js` 1 (bajo demanda).
Pestañas de «Escenarios y Wish List»: Editor de Ajustes · Gantt de poda · Brecha y comparación · Precios · **Consolidado** (al final).

## 4. Lo hecho en esta sesión (tandas 21 a 37, una línea cada una)
- **21–31:** Escenarios y Wish List en una sola pantalla; «Agrupar por» único; filtros del Histórico corregidos; filas sin datos en gris y cambio de condición por campaña; modal de ampliación (⛶) para la matriz y los gráficos; Condición/Breeder fieles en precios, gráficos y ejecución real; íconos ⓘ para avisos.
- **32:** los bloques que solo existen en el histórico (Biloxi m1/m2/m3/m6, Kestrell, Rocío m9…) tienen fila propia y salen en los filtros; solo Vivero/Test Block/Incubadora quedan en «Otros bloques». Matriz 66 → 100 filas, totales idénticos.
- **33:** tipo de año por campaña (frío/neutral/caliente, colores pastel) que cambia el factor de la matriz de poda; el kg/planta digitado muestra el base en gris como punto de partida.
- **34:** Brecha y comparación: selector «Comparar» (pastillas), «Diferencias contra», «Brecha contra», matriz de diferencias entre escenarios; se quitaron Cobertura, Faltante, Exceso y Δ kg poda de la tabla en pantalla.
- **35:** pestaña **Consolidado** (antes Detalle semanal) con una columna por curva elegida, Δ contra la referencia, brecha por escenario, ingreso y totales; «Aporte por…» se unió dentro. Ampliable con ⛶.
- **36:** auditoría de código muerto: 0 funciones sin alcanzar; se quitaron restos mínimos.
- **37:** vista única «Diferencia» (kilos / precio) con indicadores dentro del gráfico (aparecen solo cuando hay algo que comparar); el botón $ se eliminó y «Diferencia» quedó al final de los íconos; **resaltar un escenario** ahora muestra sus ajustes en el Editor (solo lectura, con aviso) y filtra su campaña.

## 4 bis. Investigación de la base de datos local (solo documentos, sin cambiar la app)
- `INVESTIGACION_BASE_LOCAL_Y_ESTANDAR_DE_ARCHIVOS.md`: **medido en Edge 155 y Chrome 155 abriendo la página como `file://`**: contexto seguro, selectores de archivo del sistema disponibles, IndexedDB funciona (cuota ≈ 10,7 GB), WebAssembly desde bytes incrustados funciona; **no** se pueden leer archivos locales con `fetch` (el `.wasm` debe ir en base64 dentro de la página) y OPFS da error. Recomendación: sql.js con el `.wasm` incrustado + copia automática en IndexedDB + el `.db` como copia real (guardado con el selector, o descarga versionada como plan B). **No se descargó ni probó sql.js.** Sin verificar: política de TI sobre los selectores, persistencia del permiso entre sesiones, peso del motor.
- `BOSQUEJO_SQLITE.md` + `BOSQUEJO_SQLITE_v2_normalizado.sql`: **modelo normalizado** (maestros: fundo, módulo con ingeniero, variedad + alias, breeder, campaña, bloque; relación bloque × campaña con condición y breeder; hechos: tramos del presupuesto, cosecha semanal, perfil + curva, Wish List, matriz de poda, precios; escenarios y control). Probado con los archivos reales: 355 + 6.295 + 220 + 8.155 + 50 + 300 filas; 26/27 = 27.424.008 kg; 169 bloques (66 en presupuesto, 39 solo histórico, 64 vivero/test). La versión 1 (`BOSQUEJO_SQLITE.sql`, una tabla por archivo) queda solo para comparar.
- `IDEA_BASE_MAESTRA_Y_COPIAS_LOCALES.md`: idea **por investigar**: memoria persistente, base maestra, copia local por analista y comparar al compartir (caminos A–D).
- **Hallazgos de datos** (en el forecast): 6 claves repetidas en Programacion (Qali Q2/Q3 Sekoya Pop; legítimas, se suman); `Qali` en Programacion contra `QALI` en Curva_Proyectada y Tiempos; 28 filas con `camp.` en minúscula; módulo mezclado entre número y texto; 18 celdas de curva vacías (Qali, Sekoya Pop, poda 10); **8** combinaciones fundo + variedad + poda sin curva exacta (todas tienen una a ≤ 3 semanas; una primera medición dio 24 por comparar `Qali` con `QALI`, ya corregida); 72 nombres de variedad entre todos los archivos (15 en el presupuesto).

## 5. Verificación abierta: diferencia de ~5.000 kg con el Excel del usuario
- El usuario reportó ~5.000 kg de diferencia entre su presupuesto en Excel y el dashboard (pantalla **Escenarios, kg del presupuesto**) en Sekoya Pop, Sekoya Beauty y Biloxi. **No se pudo ubicar: falta la cifra de su Excel.**
- **Verificado:** con `automatización del forecast.xlsx`, para cada variedad y campaña, el kg del presupuesto (toneladas × 1000) = suma de la curva semanal = total de Escenarios = matriz del Histórico, y toneladas × 1000 = kg/planta × plantas = t/ha × ha. La tabla `Tabla4` cubre las 355 filas de la hoja. **No hay un bug que pierda kg en la lectura.**
- **Cifras 26/27 del dashboard:** Sekoya Pop 8.488.906 · Sekoya Beauty 859.448 (SEKOYA junto 9.348.354) · Biloxi 2.492.141 · total 27.424.008.
- El Excel maestro `F-PYA.001` (13/11/2025, 29.370 t) es **otra versión**: difiere en cientos de miles de kg por variedad (Sekoya Pop 9.091.237 y Biloxi 2.233.327 en su hoja Resumen), no en ~5.000.
- **Para cerrarlo:** que el usuario pase variedad, campaña, condición y las dos cifras (dashboard y Excel), o el nombre del Excel con el que compara. Causas aún no descartadas: otra versión del forecast, redondeo en su Excel, condición o campaña distintas, o que su Excel tome una sola de las filas repetidas de Qali.

## 6. Pendientes y decisiones abiertas
- **Diferencia de ~5.000 kg:** esperar las cifras (sección 5).
- **«Data warehouse»:** el usuario mencionó que existía y pidió replicarlo en SQLite; **nunca pasó su esquema** y no hay nada en los documentos ni en la memoria. Necesito: el esquema (`CREATE TABLE`, diagrama o lista de tablas), una exportación de datos o acceso.
- **Base local (fases propuestas):** prototipo aislado en Edge/Chrome de la empresa → plantilla `Datos_Dashboard.xlsx` y cargador → capa de acceso (las pantallas no cambian) → escritura (escenarios, precios, tipo de año, matriz) → compartir y comparar. Primero: probar los selectores de archivo en una PC restringida.
- **Decidir:** equivalencias de variedad (`FCM15 - 005- 2022` / `2023`, `EUREKA SONRISE` / `SUNRISE`…); qué significa la columna «Instalación» del forecast; si la base reemplaza a `localStorage` o solo exporta/importa un `.db`.
- **Del `PROXIMOS_AVANCES.md`:** A3 (historia anterior al presupuesto usa la condición más antigua del bloque), A8 (repetir la batería de filtros cuando lleguen datos completos), D5 (copias `docs/respaldo…` y `BD/*.db`), D7 (funciones largas: `renderSim` 441 líneas).
- **Sin probar:** Edge y Firefox; abrir los Excel exportados en Excel real; la columna Δ precio con precios reales; el aspecto exacto en pantalla de lo más reciente (el panel de pruebas oculto no deja tomar capturas fiables: se midió por geometría).
- **Aviso de Tabulator** en consola («frozen column … selectRange») al pintar el Editor de Ajustes: es de la librería, no rompe nada; arreglarlo cambiaría el Editor.

## 7. Cómo retomar
1. Abrir la carpeta del proyecto, leer `docs/INDICE_DOCUMENTACION.md` y `docs/PROXIMOS_AVANCES.md`.
2. Levantar el servidor (`.claude/launch.json`) y abrir `http://localhost:8791/?x=1`.
3. Para probar con datos reales: en la consola del navegador, descargar cada archivo con `fetch('/archivos/…')`, armar un `File`, ponerlo en el `<input type=file>` (`budgetFile`, `histFile`, `sowingFile`, `podaMatrixFile` con una copia de `Matriz de poda.xlsx` como `_tmp_matriz.xlsx`) y lanzar su evento `change`. **Cada llamada del navegador debe durar menos de 45 s**: cargar el histórico en una llamada aparte.
4. Verificar siempre contra números conocidos: Base 26/27 = 27.424.008 kg; con un escenario de prueba, comparar antes y después (firmas o totales).
5. Parchear con `docs/herramientas/patchlib.py` (respeta CRLF/LF y falla si el texto a cambiar no es único).

## 8. Herramientas guardadas en `docs/herramientas/`
| Archivo | Para qué |
|---|---|
| `patchlib.py` | Parchear archivos del proyecto con `Patch(nombre).rep(viejo, nuevo)` / `.between(...)` / `.save()` sin romper los finales de línea |
| `audit.js`, `audit3.js` | Auditoría estática: declaraciones sin uso, ids y clases huérfanas, variables locales sin leer (`node audit.js <carpeta del proyecto>`) |
| `reach.js` | Funciones inalcanzables desde el arranque (grafo de referencias) |
| `css_dedupe.js` | Declaraciones CSS pisadas por reglas posteriores (modo seguro; `--apply` aplica) |
| `instrument.js` | Crea `_cov/` (copia instrumentada) para ver qué funciones se ejecutan de verdad; borrar `_cov/` al terminar |
| `resumen_historico.py` | Resume `BI_Cosecha2.csv` (diario) a un CSV semanal de 8.155 filas (el CSV original ya no está en el proyecto; hay que exportarlo del `.xlsx`) |
| `probar_sqlite_v2.py` | Carga los archivos reales en el modelo normalizado y comprueba totales (necesita `Historico_resumen.csv` junto al script) |
| `sondeo_navegador.html` + `sondeo_cdp.js` | Sondeo de capacidades del navegador abriendo la página como `file://` en Edge/Chrome reales (por DevTools). El panel de pruebas de Claude **no sirve** para esto: convierte `file://` en `data:` |

## 9. Memoria de Claude (claude-mem)
En la máquina original quedaron las memorias n.º 6 a 14 del proyecto «Proyecctos» (tandas, base de datos, estándar de archivos, auditoría, verificación de los 5.000 kg). Son locales a ese equipo y exigen haber hecho `/login`: **por eso este documento es la copia portable**. En el otro equipo, indicar la ruta de esta carpeta y este archivo al empezar.
