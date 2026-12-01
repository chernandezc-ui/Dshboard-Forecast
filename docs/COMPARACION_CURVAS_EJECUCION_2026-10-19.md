# Curvas de ejecución: Excel de setiembre (30/09) contra el dashboard (26/27)

Fecha: 19/10/2026. Solo lectura de los Excel: **no se cambió código ni ningún archivo del usuario**. Libro con todo el detalle: `docs/COMPARACION_CURVAS_EJECUCION_2026-10-19.xlsx` (hojas Resumen, Comparación, Curvas nuevas, Curvas actuales y «Nuevas en formato dashboard»). Script: `docs/herramientas/comparar_archivo_final/comparar_curvas_ejecucion.py`.

## Qué son y dónde están
- **Excel nuevo** (`8.- F-PYA.001 Proyección Mensual Cosecha Global … ACP + QALI_Setiembre.xlsx`): en la hoja «Distribución Semanal», la tabla «**Distribución porcentual**» (filas 306 en adelante; sector, módulo, variedad y 52 semanas, de la 16 a la 15) trae **71 curvas por bloque** (64 de ACP, 7 de QALI) que suman 100 %. Son valores pegados (no fórmulas). Con ellas la hoja calcula la distribución de cada turno: promedio de la curva × kg del turno.
- **Dashboard (actual):** hoja «Curvas en ejecución» de `automatización del forecast.xlsx`, Año 26 = campaña 26/27: **40 curvas** (38 bloques de ACP y los grupos «Test Block»).

## Resultado
| | |
|---|---|
| Bloques en las dos fuentes | **38** (31 de ACP + 7 de QALI) |
| Solo en el Excel nuevo | 33 (Test Block e Incubadora por variedad; el dashboard los agrupa como «Test Block») |
| **Curvas idénticas** | **0**: en la mediana, **25 %** de los kg de un bloque cae en otra semana |
| Curva total (con los kg del presupuesto de 26/27) | pico en la **semana 33** (1.361 t) con las nuevas contra la **semana 43** (1.441 t) con las del dashboard; 2.802 t de 27.311 t (10 %) cambian de semana |

**Cuál se parece a lo cosechado:** se comparó la forma de las semanas 16 a 38 (lo ya cosechado) con la cosecha real del BI (`BI_Cosecha2.xlsx`, hasta el 19/09, semana 38) en los **27 bloques de ACP** que tienen datos:
- **Excel nuevo:** distancia a lo real **0,000** (mediana; máximo 0,005): reproduce la cosecha real.
- **Dashboard:** distancia **0,160** (mediana; máximo 0,36): no la reproduce.
- El Excel nuevo está más cerca de lo real en **27 de 27**.

Ejemplo, Rocío M13.1: el pico real fue la semana 30 (19,1 % de lo cosechado hasta ahora); la curva nueva lo trae en la 30 (13,6 % de la campaña) y la del dashboard en la 45 (7,1 %).

## Lectura y límites
- En las curvas nuevas, lo ya cosechado (semanas 16 a ~38) es **real** y el resto (semanas 39 a 52) es **proyección** del Excel; el dashboard tiene proyección en las dos. QALI no se pudo contrastar con lo real (el BI es solo de ACP).
- La parte proyectada de las curvas nuevas tampoco coincide con la del dashboard (misma diferencia media), pero no hay cosecha real contra qué medirla todavía.
- **Observación aparte (no analizada):** el Excel nuevo es la proyección de setiembre de **18.727 t** (ACP 16,62 millones de kg y QALI 2,11 millones de kg); el dashboard tiene para 26/27 **27.424 t** (ACP 24,70 y QALI 2,72 millones). Las curvas son porcentajes y no dependen de esa diferencia de kg.
- La hoja «Nuevas en formato dashboard» del libro trae las curvas de los 38 bloques con las mismas columnas que «Curvas en ejecución» (Año 26, módulo, variedad, semanas 17 a 52 y 1 a 15) por si se quieren pegar en la automatización; no se pegaron.

## Decisión pendiente
Si se reemplazan las curvas de 26/27 de la hoja «Curvas en ejecución» (en una copia, como la V4) por las nuevas, y qué hacer con los kg de 26/27 (18.727 t de setiembre contra el presupuesto de 27.424 t).

## Simulación en el dashboard con las curvas de septiembre (26/27)
Copia nueva `archivos/automatización del forecast_SIM_curvas_sept.xlsx` (script `crear_copia_sim_curvas.py`): igual que `automatización del forecast.xlsx` (el original conserva su hash) pero con las **38 curvas de 26/27** reemplazadas por las del Excel de septiembre; los 2 grupos «Test Block» (M10 e I+D), que no están en septiembre, conservan la suya. Se cargó con el mismo lector que usa el dashboard (`readBudgetWorkbook`) y se comparó contra la carga del original.

| 26/27 | Curva actual | Curva de septiembre |
|---|---|---|
| kg totales (Base) | 27.424.008 | 27.424.008 (no cambian: solo cambia la semana) |
| Origen de la curva | 38 de 38 bloques «ejecución» | 38 de 38 bloques «ejecución» |
| Pico semanal (total) | semana 43 · 1.446 t | semana 33 · 1.366 t |
| kg que cambian de semana | | 2.803 t (10,2 %) |
| Forma de la cosecha ya ejecutada (ACP, sem. 20-38) contra el BI real: distancia | 0,100 | **0,024** |

Forma semanal de lo ya cosechado (% del ejecutado sem. 20-38, ACP): la real del BI y la simulada coinciden en todas las semanas (ej. sem. 28: 5,8 % real · 4,4 % actual · 6,2 % septiembre; sem. 34: 8,5 · 11,0 · 8,3).

**Lo que no cuadra no es la curva sino los kg.** Al 19/09 el BI lleva 7.586 t en ACP. Con la curva de septiembre eso sería el 47,2 % del año de ACP en el dashboard (24.700 t) y la simulación muestra 11.661 t en esas semanas; para que la curva de septiembre cuadre con lo real, el total de ACP tendría que ser ≈16.070 t, no 24.700 t. El Excel de septiembre trae 16.620 t en su fila de totales (hipótesis: es ACP; QALI va aparte y completa las 18.727 t, no verificado). Con la curva actual la cuenta daría 18.683 t. Por eso, al cambiar la curva sola, el dashboard queda con **más kg ya ejecutados de los que existen** (11.661 t contra 7.586 t) aunque la forma sí acierte.

Pendiente de decisión: con qué kg trabajar 26/27 (los 27.424 t de la Base o los de septiembre).

## El Excel de septiembre no es el presupuesto del dashboard: es otra proyección (diagnóstico)
Comprobado con el propio Excel («Distribución Semanal», turnos de las filas 10-300):
- **Estructura: sí coincide.** Los 36 bloques de 26/27 que están en los dos tienen los mismos módulos, variedades, hectáreas y condición. Septiembre solo trae además ~34 líneas sueltas de Test Block / Incubadora / Mega (≈110 t) que el dashboard junta en 2 grupos (M10 e I+D, 112 t).
- **Totales de septiembre:** ACP **16.620 t** y QALI **2.108 t** (= 18.727 t). Dashboard (Base): ACP 24.700 t y QALI 2.724 t (= 27.424 t). El archivo final V4 del 10/09 sí coincide con el dashboard en 26/27; el de septiembre (30/09, «Cuadro Resumen» al 15/10) es una proyección posterior.
- **Qué es septiembre:** semanas 16-38 = **cosecha real** (7.586 t en ACP, idéntica al BI) + **proyección nueva** de las semanas 39 a 15 (ACP 9.034 t, QALI 789 t). El dashboard reparte el presupuesto de agosto con curvas que no vienen de lo real.
- **Dónde está la diferencia (36 bloques en común):** lo cosechado hasta la semana 38 fue el 78 % de lo que decía la curva del dashboard (8.868 t contra 11.438 t) y lo que queda por proyectar es el 62 % (9.768 t contra 15.874 t). Por bloque el kg total de septiembre es de 0,12 a 0,87 veces el del dashboard en 24 bloques (los más bajos: Rocío M13.1 y M13.2 ≈0,43, QALI Q1 Rocío 0,27, Imperial M14.2 0,12) y **igual** en 12 (M10 Manila, Malibu, Madeira, Sekoya Beauty y Pop, M11.2 Sekoya Beauty, M7 Ventura, Q3 y Q5 Sekoya Pop, entre otros, que conservan el presupuesto: remanente = presupuesto − real).
- **Simulación completa (corregida):** `archivos/automatización del forecast_SIM_sept_completa.xlsx` (original + septiembre) y `archivos/automatización del forecast_V4_andrea_sept.xlsx` (**V4_andrea + septiembre**; es la que sirve como archivo de trabajo si 26/27 = septiembre). Scripts `crear_copia_sim_curvas.py` (curvas de 26/27; `SIM_BASE` elige la copia de partida) y `crear_copia_sim_sept_completa.py` (kg por bloque; `SIM_SRC`). Los kg/planta de las filas Año 26 se escalan al kg de septiembre y las 36 líneas sueltas (Test Block / Incubadora / Mega) pasan a los 2 grupos del dashboard (M10 14.274 kg, I+D 76.978 kg). Se corrigió un patrón de búsqueda que dejaba sin escalar QALI Q2 Sekoya Pop.
- **Verificado en el dashboard (V4_andrea_sept):** 26/27 = **18.727.481 kg, igual al Excel de septiembre**; semana a semana ACP 20,5 t de diferencia acumulada (peor semana 1,7 t, por la forma de los grupos Test Block) y QALI 0 t; 38 de 38 bloques con curva «ejecución». **Las demás campañas quedan idénticas a V4_andrea** (25/26 y 27/28 a 33/34, sin diferencia en ninguna semana): 27/28 = 39.427 t con Andrea en 614.800 kg.
