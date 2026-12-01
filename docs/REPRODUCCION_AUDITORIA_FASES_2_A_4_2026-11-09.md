# Reproducción de la auditoría EGM, fases 2, 3 y 4 (09/11/2026)

Continuación de `REPRODUCCION_AUDITORIA_FASE_1_2026-11-09.md`. Se probó cada afirmación de `PLAN_REMEDIACION_FASE_2.md`, `_3.md` y `_4.md` contra una **copia** de `datos/dashboard.db` (base v7, con la campaña 27/28 rotulada en año caliente, como la tuya), con la página en un servidor de prueba. **No se cambió ningún archivo del proyecto ni se aplicó ningún plan.** Las pruebas que escriben (sincronización de escenarios, ajustes en memoria) se hicieron solo en la copia y en el navegador de prueba.

## Resultado en una línea

De las 20 afirmaciones, **solo una es un defecto real con efecto visible** (fase 3, el Gantt al arrastrar, que ya estaba anotado en tus pendientes). Una es una limitación con aviso (filtro Sector) y una es latente (`%g`). Siete son comportamientos reales: seis están escritos como decisión en el código o en la pantalla y uno (el escenario con varias campañas) queda por decidir. Cinco no se reproducen con tus datos. Dos se refutan: el plan describe al revés lo que hace el código y su arreglo **empeoraría** el sistema (fase 2 punto 6 y fase 4 punto 2). Tres quedaron solo leídas, sin interacción real.

## Fase 2: motor del simulador y persistencia

| # | Afirmación | Veredicto | Evidencia |
|---|---|---|---|
| 1 | `podaKgRatioIn` usa el factor absoluto: mover la poda a una semana mejor baja los kg | **Comportamiento reproducido; es regla escrita** | 158 de 271 bloques con factor en la matriz tienen factor de su poda base distinto de 1 (rango 0,765 a 1). Ejemplo: `25/26 ACP 3 Sekoya Pop`, poda 4 (factor 0,98) movida a la 3 (0,99): la app da −1,0 % (1.974.193 → 1.954.451 kg), y con el factor relativo del plan sería +1,02 %. Pero el comentario de `escenario.js` dice que es la misma cuenta del F-PYA (kg/planta × factor de la poda nueva, sin dividir por el de la original). Falta confirmar con el ingeniero qué hace de verdad el F-PYA. (El ejemplo del plan, 0,80 → 0,90, no es de tus datos.) |
| 2 | `recalculatedCurve` no normaliza y pierde de 2 % a 15 % de kg | **No reproducido** | 5.666 combinaciones de bloque × semana de poda con curva suman 1,0000 (mínimo = máximo = 1). |
| 3 | El editor agrupa sin `condition` y una fila tapa a la otra | **No reproducido** | 0 grupos con dos filas en la misma campaña, módulo y variedad; 349 filas, 349 claves distintas. Un bloque que cambia de condición entre campañas va en columnas de campaña distintas, no se pisa. |
| 4 | `rowKey` no normaliza mayúsculas ni tildes y desvincula escenarios | **No reproducido** | Una sola escritura en los datos (`ACP`, `Qali`, `Convencional`, `Orgánico`). Los 89 ajustes de los 3 escenarios guardados encuentran su bloque (0 sin bloque). |
| 5 | `curveSinMover` anula los kg de un bloque sin curva | **No reproducible; descripción dudosa** | 0 bloques sin curva con kg. Con kg presupuestado y sin curva no hay reparto que conservar; con 0 kg y un kg/planta digitado, el código usa el reparto base (`basePct`). |
| 6 | `TrabajoBD.sincronizar` borra escenarios locales que la base no tiene | **El plan lo describe al revés** | Probado: un escenario local que la base no conoce se **conserva y se sube**; solo se quita uno que la base ya conocía (id en `SEEN_KEY`) y ya no tiene, o sea «borrado desde otro navegador» (así lo dice la cabecera de `trabajoBD.js`). El arreglo propuesto («si la base no lo tiene, conservarlo») **resucitaría escenarios borrados**. Riesgo real, acotado: si restauras la base desde un respaldo viejo, un navegador que ya vio un escenario lo quitará. |
| 7 | La curva base de contraste queda en año neutral contra un escenario en año frío o caliente | **Documentado** | `SIM_YEAR_HELP`: con «Según el Editor» el presupuesto es el Excel (año neutral); con «Neutral» o «Caliente» todo el panel, presupuesto incluido, se calcula en ese año. No se midió numéricamente. |

## Fase 3: Gantt, poda real y planificación

| # | Afirmación | Veredicto | Evidencia |
|---|---|---|---|
| 1 | `ganttEditShowGhost` y `finish` escriben una serie corrida | **Reproducido (defecto real)** | Series del gráfico: 0 encabezado, 1 filas, 2 grupos, 3 poda, 4 zona, 5 ghost. Con el gráfico real: tras `ganttEditShowGhost`, «poda» pasa de 26 a 4 elementos (recibe la zona), «zona» recibe el fantasma y «ghost» queda en 0. Tras soltar, `finish` deja «poda» en 0; `renderGanttEdit` la repone (26). Es el desfase que ya tenías anotado; el arreglo del plan (agregar un `{}` en la posición 3) coincide con lo observado. |
| 2 | El filtro Sector deja en 0 los bloques del presupuesto | **Reproducido (limitación con aviso)** | Ningún bloque del presupuesto trae sector (0 de 349). El filtro ofrece sectores de la poda real (p. ej. 3 y 9); al elegir el 3 quedan 0 de 38 filas del presupuesto. La pantalla de Carga de Datos ya avisa «el filtro Sector queda sin datos en Escenarios, Gantt e Histórico» cuando el Excel no trae Sector. |
| 3 | Editar la fila de un módulo sobrescribe todas sus variedades | **Solo leído** | `ganttEditSet` aplica el cambio a todas las variedades de la fila (`it.rs.forEach`) dentro de un `undoBatch`: es lo que significa mover la fila del módulo, con «deshacer». No se probó con interacción real. |
| 4 | `/api/podas` falla con 500 por `'%g' % mod` con módulos de texto | **Latente** | `poda_normalizada` lanza `TypeError` con `'I+D'`, `'TEST BLOCK'` o un módulo/sector de texto (reproducido). Pero la poda real de tu base solo tiene módulos numéricos y `Q1`–`Q5`, y `/api/podas` responde 200 (25.523 bytes) por el camino SQL, que no usa `%g`. Solo fallaría si un parquet trajera un módulo en texto. |
| 5 | Al activar Poda real se oculta la barra planificada | **Solo leído; parece intencional** | `sinBarra` solo vale cuando la poda ya está «hecha» y existe la real; el comentario dice «la poda ya hecha lleva la poda real, no la barra del presupuesto». |
| 6 | Mover una poda infla las hectáreas | **No reproducido** | Las ha del presupuesto (20.074,73) son iguales a la suma de las ha de los tramos con poda en los 349 bloques. |
| 7 | El clic sobre el encabezado flotante selecciona bloques | **No reproducido (requiere interacción)** | Solo leído: el encabezado es una serie dibujada y un clic sobre su forma llega con `e.target` y sale antes de ese manejador. |

## Fase 4: Wish List, finanzas y exportación

| # | Afirmación | Veredicto | Evidencia |
|---|---|---|---|
| 1 | `wishWeekRevenue` da `null` cuando una condición no tiene precio | **Mecanismo reproducido; es regla escrita y no ocurre hoy** | Semana 25 con 20.000 kg Convencional a $5 y 5.000 kg Orgánico sin precio: la función devuelve `null` (el plan espera 100.000). El comentario dice «nunca se asume 0». Los precios reales están completos: 52 de 52 semanas, en las dos condiciones, a 5,00. |
| 2 | `ptCount` incorrecto corrompe los gráficos al exportar | **Refutado** | En tus propios Excel (creados con Microsoft Excel) hay 320 cachés de gráfico y **67 tienen menos `<pt>` que su `ptCount`** (dispersos, p. ej. 51 puntos con `ptCount` 53); **ninguno** tiene un `idx` mayor o igual que `ptCount`. Es el formato normal de Excel. El arreglo del plan (contar solo los `<pt>` presentes) produciría `idx` ≥ `ptCount`, que sí es inválido. No se pudo abrir en Excel un libro exportado (sigue pendiente de tu lado). |
| 3 | «⇩ Datos» ignora el escenario activo sin guardar | **Reproducido por código; documentado** | `exportaciones.js` lo dice dos veces: «el escenario actual sin guardar no entra» y la nota del propio libro («guárdalo para exportarlo»). El punto 3b (Wish List sin `focusId` en la exportación) no se probó: no se ejecutó la exportación. |
| 4 | Una poda movida a una semana sin precio da una caída del 100 % | **No ocurre hoy; documentado** | Todas las semanas tienen precio. La ayuda de la vista dice que las semanas con kg y sin precio quedan vacías. |
| 5 | Con varias campañas el escenario se apaga en Wish List | **Reproducido** | Con un ajuste sin guardar: con 1 campaña `focusId` = `__current__`; con 2 (26/27 y 27/28) = `null`, y el modelo del Wish List sale distinto. Falta decidir si se quiere así y si debe avisarse. |
| 6 | Una sola tabla de precios para todas las campañas | **Reproducido; documentado** | La tabla `precio` es (condición, semana, USD/kg), sin campaña, y la ayuda de la pantalla dice «El mismo precio se usa para todas las campañas». |

## Qué queda en pie

1. **Gantt, arrastre de una poda (fase 3 punto 1):** era el único defecto con efecto visible. **Arreglado el 09/11 (entrada 103 de `CAMBIOS`)**: un `{}` más en `ganttEditShowGhost` y en `finish` (`gantt.js`), con la prueba `herramientas/probar_gantt_arrastre.js`. Falta comprobarlo a mano con el ratón.
2. **Decisiones tuyas o del ingeniero:** el factor de poda absoluto (fase 2 punto 1), si el escenario debe verse con varias campañas (fase 4 punto 5) y si el filtro Sector debe ofrecer solo sectores con presupuesto (fase 3 punto 2).
3. **No aplicar** el arreglo de `TrabajoBD` (fase 2 punto 6) ni el de `ptCount` (fase 4 punto 2): empeoran lo que hoy funciona.
4. **Endurecimientos latentes** (no urgentes): `%g` en `poda_normalizada` y los de la fase 1.
5. **Por probar con interacción real:** fase 3 puntos 3, 5 y 7; fase 4 punto 3b.

## Cómo se comprobó

- Copia de la base y servidor `servidor.py --datos <copia> --puerto N --sin-navegador --sin-carga`.
- En la página: `DATA.rows`, `CURVE_TABLE`, `curvaReal`, `podaFactor`, `curveForRow`, `rowKey`, `filteredRows`, `simWishModel` y `wishModel`; el gráfico real del Gantt (`echarts.getInstanceByDom`) con `ganttEditShowGhost`; `TrabajoBD.sincronizar` con escenarios locales de prueba (uno nuevo y uno ya conocido).
- SQL sobre la copia (`precio`, `poda_real`) y Python sobre `cosecha_bi.poda_normalizada` con módulos de texto.
- Excel de `archivos/` en solo lectura para el formato de `ptCount`.
