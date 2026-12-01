# Resumen del día — 19/10/2026

Todo lo hecho hoy, en orden de pedido. El detalle técnico de cada tanda (38 a 75) está en `CAMBIOS_2026-10-07.md`; aquí va el resumen para leer rápido, qué archivos nuevos hay y qué queda pendiente.

**Reglas que se mantuvieron:** los Excel originales de `archivos/` no se modifican (solo se crean copias nuevas; `automatización del forecast.xlsx` conserva su hash `617ff7b5cbb30224`); el `?v=N` de `index.html` sube con cada cambio de JS/CSS; CRLF en `app.js`, `escenario.js`, `wishlist.js`, `gantt.js` y `CAMBIOS`; al terminar cada prueba se limpió `localStorage`, se paró el servidor y se restauró el tamaño de ventana.

**Versiones al cierre:** `app.js` 161 · `escenario.js` 121 · `gantt.js` 28 · `wishlist.js` 38 · `exportaciones.js` 27 · `matrizCurvas.js` 13 · `calendario.js` 8 · `styles.css` 153.

## 1. Diseño y uso de la pantalla Escenarios (tandas 41 a 54)
- Vista **«Lado a lado»** (gráfico a la izquierda, un solo módulo a la vez a la derecha, divisor movible, 70/30 de inicio) como vista predeterminada; menú lateral que se oculta con un botón; aviso de cambios sin guardar más sutil y junto a lo que se modifica; eje de semanas legible.
- El Editor solo dibuja las campañas elegidas y deja fijas Empresa, Módulo, Variedad y Breeder; orden Poda · kg/plt ppto · kg/plt calc. · kg/plt digitado · kg; misma altura que el Gantt; la línea del base más oscura; «Agrupar por» solo donde aplica; fenómeno de Niño/Niña +1.
- Corrección de 6 fallos de exportación y calendario de `VERIFICACION_CAMBIOS_Y_DESFASES_2026-10-16.md`.

## 2. Matriz de poda, tipo de año y desempeño (tandas 55 a 59)
- El **tipo de año** ahora sí cambia el kg/plt calculado: `kg = kg ppto × factor(poda elegida, año de la campaña) ÷ factor(poda base, año neutral)`.
- Vista **«Desempeño por campaña»** (kg, kg/plt o t/ha) y su gráfico también en Histórico.
- Pestaña **«Semanas de transición»** en Matriz y Curvas.
- **Desglose «+»** en la matriz de Histórico (Poda, Sem. de campaña, Condición) comparado con el Excel de presupuesto.

## 3. Comparación con los archivos finales (tandas 49 a 52 y 60 a 66)
- **Archivo final V4 (10/09):** 26/27 coincide con el dashboard; 27/28 con diferencias en Andrea, Imperial/Milagro y QALI Q3. Copia `automatización del forecast_V4.xlsx`.
- **Andrea (ACP M15.4):** plantas 6.100 contra 5.300/ha, Orgánico, formación 33→25 y curva de 19→27 semanas. Copia `…_V4_andrea.xlsx` con su curva y 27 semanas de cosecha (27/28 = 614.800 kg, pico semana 46, 0 kg de diferencia contra el final).
- **Excel de septiembre (18.727 t):** es otra proyección (cosecha real hasta la semana 38 + proyección nueva), no el presupuesto del dashboard; estructura igual, kg distintos. Decisión del usuario: **26/27 = septiembre**. Copia `…_V4_andrea_sept.xlsx` (26/27 = 18.727.481 kg, igual al Excel; las demás campañas idénticas a V4_andrea).
- **QALI 27/28:** el final trae 7 curvas pegadas por sector y variedad (sin poda ni formación); el dashboard difería en el 8 % de los kg. Decisión del usuario: **igual al Excel**. Copia **`…_V4_andrea_sept_qali.xlsx`** (el archivo de trabajo recomendado): 0 kg de diferencia semana a semana. Cambio de código: el aviso «sin curva de ejecución» es por campaña y fundo.
- **Breeder:** «SEKOYA» se muestra como «NORTH BAY» (también en la hoja Wish List).

## 4. Escenarios, colores y Gantt (tandas 67 a 75)
- **Color por escenario:** el «Escenario actual» lleva desde el inicio el color que tendrá al guardarse (`nextScenarioColor` / `currentScenarioColor`); no se repiten colores; el selector de color también repinta el Gantt.
- **Clic en el nombre = solo resaltar**; **«Modificar» (lápiz) = editar**. El aviso de «ajustes sin guardar» compara contra el escenario abierto (antes contra el base, por eso salía siempre).
- **Duplicar** deja la copia en edición. En el Gantt, al modificar un escenario su fila lleva su nombre y color y no se agrega una fila repetida.
- **Gantt de poda:** tarjeta de la poda compacta; teclado ← → (Mayús = 4 semanas) y Esc; clic en el número de una semana la resalta (franja, barras contorneadas, calendario y aviso); interruptor **«Ver todo»** (lo que no está en el filtro, en gris oscuro).
- **Calendario de poda** bajo el Gantt: **una sola tabla** para todas las campañas, con selector ha / % de la campaña / % acumulado, Δ ha, total y un resumen del avance programado hasta hoy (lo planeado, no el avance de campo).
- **Curva:** el globo del pico pasó a un círculo con rótulo «Pico … · S38».
- **KPI «Rendimiento (kg/planta)»** (reemplaza «Pico semanal»): `Σ kg del escenario ÷ Σ plantas` de los bloques con plantas y filtros activos; al lado, en una línea y con su color, el de cada escenario comparado (hasta 4). Ejemplo con los datos: 27/28 = 39.426.876 kg ÷ 12.451.986 plantas = 3,17.

## 5. Archivos nuevos
| Archivo | Qué es |
|---|---|
| `archivos/automatización del forecast_V4.xlsx` | Original + datos de 27/28 del final V4 (Excel lo volvió a guardar: su tamaño y hash cambiaron) |
| `archivos/automatización del forecast_V4_andrea.xlsx` | V4 + curva y semanas de Andrea |
| `archivos/automatización del forecast_V4_andrea_sept.xlsx` | V4_andrea + 26/27 de septiembre |
| **`archivos/automatización del forecast_V4_andrea_sept_qali.xlsx`** | **Todo lo anterior + QALI 27/28 igual al final (archivo de trabajo)** |
| `archivos/automatización del forecast_SIM_curvas_sept.xlsx`, `…_SIM_sept_completa.xlsx` | Copias intermedias de la simulación de septiembre (se pueden borrar) |
| `docs/COMPARACION_CURVAS_EJECUCION_2026-10-19.xlsx` / `.md` | Curvas de septiembre contra las del dashboard, diagnóstico y simulación |
| `docs/ANALISIS_ANDREA_2026-10-19.md`, `docs/COMPARACION_ARCHIVO_FINAL_2026-10-19.md` | Análisis de Andrea y comparación con el final V4 |
| `docs/herramientas/comparar_archivo_final/` | `extraer_final.py`, `comparar_en_pagina.js`, `crear_copia_v4.py`, `comparar_curvas_ejecucion.py`, `crear_copia_sim_curvas.py`, `crear_copia_sim_sept_completa.py`, `crear_copia_qali_final.py` |

## 6. Pendiente
- Abrir las copias nuevas en Excel real y confirmar que no piden reparar (`V4` ya se abrió y se guardó; faltan `V4_andrea`, `_sept` y `_sept_qali`).
- Borrar las copias intermedias `SIM_*` cuando se confirme el archivo de trabajo.
- Andrea 28/29 a 33/34 (5.300 plantas/ha y Orgánico) y su fecha de siembra en `Fechas_Siembra.xlsx`.
- Los 12 bloques de 26/27 que septiembre deja con el kg del presupuesto y los 24 que baja: confirmar si es decisión de operaciones.
- QALI: el final no trae poda ni formación; hoy usa las curvas pegadas del final. Si se quiere calcularla desde parámetros hay que pedirlos.
- Sin verificar a mano: arrastre real de poda con el ratón, línea de la matriz en la tarjeta de poda (sin matriz cargada en las pruebas) y el aspecto en un monitor de 1920 px.
- Limpieza opcional: código dormant `gridViewScenario` / `gridViewBanner`; mostrar la versión de la app en el menú lateral.
