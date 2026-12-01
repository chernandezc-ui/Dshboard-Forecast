# Reproducción de los hallazgos de la auditoría EGM, fase 1 (09/11/2026)

Qué es: se intentó reproducir, contra una **copia** de `datos/dashboard.db` (base v7 del 09/11, sin tipo de año) y con la página en un servidor de prueba, cada afirmación del resumen de `concepts_brief.md`. **No se cambió ningún archivo del proyecto** y no se aplicó ningún plan de remediación. Cifras de la copia: 349 bloques, 220 perfiles de curva, 81 curvas en ejecución, 87 filas de Wish List, 8.385 filas de cosecha del BI.

## Resultado en una línea

Ningún bloqueante explica hoy un descuadre de kilos: los kg del presupuesto cuadran al kilo (349 de 349 bloques con el reparto semanal igual a su kg, y las 9 campañas del presupuesto también; 26/27 = 18.727.481 kg = base oficial). Dos mecanismos existen pero afectan a muy pocos kg (1 y 2); tres son latentes (3, 4 y 5): el código tiene el hueco, pero los datos actuales no lo activan. La única pérdida real es de **historia de QALI** (2).

## Los 5 bloqueantes

| # | Afirmación | Veredicto | Evidencia |
|---|---|---|---|
| 1 | Una poda escalonada se reparte con la semana del tramo de más kg | **Mecanismo confirmado; impacto menor al descrito** | `resolveProgramacionGroups` elige la poda de mayor kg (confirmado). Solo 2 bloques de toda la base tienen más de una semana de poda: `26/27 Qali Q3 Sekoya Pop Convencional` (1.075,76 t en la semana 51 y 126,655 t en la 2: 10,5 % del bloque) y `26/27 Qali Q2 Sekoya Pop Orgánico` (50.922 kg; su segundo tramo es de 0 t, sin efecto). Las semanas 51 y 2 están a **3 semanas** en el ciclo de 52, no a un año: con la curva proyectada el inicio de cosecha sería la semana 23 (poda 51) o la 26 (poda 2) y el pico la 35 o la 38. Además ese bloque se reparte con **«Curvas en ejecución»** (`curva_base = "ejecucion"`), cuya curva no depende de la poda. |
| 2 | Se pierden 15.440.447 kg de QALI (19/20 a 25/26) porque el cargador asume que el BI es de ACP | **Cifra real, causa distinta** | `detalle_excel` (Excel) trae 15.440.448 kg de QALI en 19/20–25/26 (416.882 en 19/20, 1.293.648, 2.491.882, 3.244.317, 3.347.587, 3.695.203 y 950.929 en 25/26). El BI cargado (`cosecha_semana`) tiene 22 módulos, **todos de ACP y ninguno `Q*`**, y sus totales por campaña coinciden con los de ACP del Excel en 7 de 10 campañas (p. ej. 19/20: 5.115.378; en 16/17, 17/18 y 21/22 el BI trae algo menos). O sea: el BI cargado **no trae QALI**; no es que se le asigne a ACP. Consecuencia real: el Histórico de la app no tiene QALI antes de 25/26. `bloque('ACP', ...)` (`cargar_datos.py`, función `cosecha`) sí es un valor fijo que mandaría un futuro BI con QALI a ACP. `cosecha_bi.py:284` no existe (el archivo es más corto): la cita apunta a `cargar_datos.py`. El BI fuente (`BI_Cosecha4.db`) no está en el proyecto: no se pudo ver si trae una columna de empresa. |
| 3 | Curvas sin normalizar y bloques sin curva pierden kilos | **No reproducido (latente)** | 220 de 220 perfiles suman 1 (±0,001); 81 de 81 curvas en ejecución y 87 de 87 filas de Wish List también (controles del cargador); 349 de 349 bloques con el reparto semanal = kg; 0 bloques sin curva propia con kg. El ejemplo citado, `25/26 ACP I+D Test Block` (31.688 kg), **sí tiene curva** (poda 52, formación 24, curva proyectada) y su reparto suma 31.688. Es cierto que `buildProgramacionBlock` no re-normaliza, y que un bloque sin curva queda en ceros, pero eso es decisión documentada con aviso en la ventana de calidad de datos. |
| 4 | `gridEjecucion` y `gridWish` toman las semanas solo de la primera fila | **No reproducido (latente)** | `datosBD.js` lo hace así, pero las 81 curvas en ejecución traen las mismas 51 semanas y las 87 filas de Wish List las mismas 52: nada se pierde. (La semana 16 falta en todas las curvas en ejecución porque el Excel original tiene el encabezado 17–52 y 1–15; no es un fallo.) Si algún día una fila trae otras semanas, se perderían. |
| 5 | `calcularInicioCosecha` da semanas negativas | **Mecanismo confirmado; los datos no lo activan** | `calcularInicioCosecha(45, 2)` = −5, `(50, 1)` = −1, `(51, 1)` = 0. Con inicio −2, `calcularSemanaRelativa` da 53–55 para las semanas 50–52 en vez de 1–3 (esas semanas no repartirían). Pero los 220 tiempos de formación reales van de 21 a 27 semanas: con poda > 40 el inicio queda ≥ 10. De 271 bloques con inicio calculado, 0 salen ≤ 0. |

## Los 6 hallazgos «mayores»

| # | Afirmación | Veredicto |
|---|---|---|
| 6 | La vista SQL y el frontend eligen distinta poda en bloques multitramo | **No reproducido:** de los 2 bloques multitramo, la vista (`ROW_NUMBER` por toneladas) y `app.js` (suma por semana) eligen la misma poda (51 y 2). |
| 7 | `podaKgRatioIn` usa el factor absoluto, no el relativo | **Decisión documentada:** el comentario de `escenario.js` dice que es la misma cuenta del F-PYA original (kg/planta × factor de la poda nueva, sin dividir por el de la original). Conviene confirmarlo con el ingeniero; no se probó numéricamente. |
| 8 | `v_historico_bloque` anula 24,53 M kg de 25/26 | **Por diseño:** una campaña que ya tiene presupuesto usa el presupuesto, no el BI. 25/26: presupuesto 25.478.715 kg (ACP 24.527.786 + Qali 950.929) frente a 24.529.780 del BI; la diferencia es QALI, que el BI no trae (ver 2). El control (`v_control`) solo verifica 26/27 y da diferencia 0. |
| 9 | Los sectores secundarios se pierden (el que gana por kg) | **No aplica hoy:** ningún bloque de Programacion trae sector (0 de 0). |
| 10 | `fundoVariedadKey` es sensible a mayúsculas | **No reproducido:** 0 bloques sin clave exacta en las curvas y 0 variedades escritas con otra caja. |
| 11 | `camp_de_anio` falla con años de 4 dígitos | **Función confirmada, datos no:** `camp_de_anio(2026)` da `2026/27`, pero todas las campañas de la base y del Wish List están en formato `AA/BB`. |

## Qué queda en pie

1. **Falta la historia de QALI** (15,44 M kg entre 19/20 y 25/26) en el Histórico y en las curvas reales: depende de que el BI la traiga o de decidir otra fuente (en el Excel solo hay el total por bloque y campaña, no el reparto semanal). Es el único hallazgo con efecto visible hoy. **Arreglado en parte el 09/11 (entrada 105):** la productividad anual de QALI (kg, t/ha, kg/planta por bloque y campaña) ya sale del detalle del Excel; sigue faltando el reparto **semanal** (curvas por semana) porque el Excel no lo trae.
2. **Antes de aplicar cualquier plan,** pedir el ejemplo concreto del descuadre que se ve (pantalla, cifra mostrada y cifra esperada): lo medido no lo explica.
3. Los tres hallazgos latentes (3, 4, 5, y 11) son endurecimientos posibles, no urgentes; se activarían solo con datos de otra forma.
4. Falta reproducir las fases 2, 3 y 4 de la auditoría (`PLAN_REMEDIACION_FASE_2` a `_4`), que no se leyeron.

## Cómo se comprobó (para repetirlo)

- Copia de la base con `copy` y servidor con `servidor.py --datos <copia> --puerto N --sin-navegador --sin-carga`; nada contra `datos/dashboard.db`.
- SQL sobre la copia: `programacion_tramo` + `bloque_campania` + `modulo` + `fundo` (tramos y podas), `cosecha_semana` y `detalle_excel` (kg por empresa y campaña), vistas `v_historico_bloque` y `v_control`.
- En la página: `DATA.rows` (reparto semanal vs `kg`), `CURVE_TABLE` y `PODA_META` (sumas y tiempos), `/api/datos/estandar` (semanas por fila), y las funciones `calcularInicioCosecha` y `calcularSemanaRelativa` llamadas con los casos del documento.
- Excel original en solo lectura (hoja «Curvas en ejecución» de `automatización del forecast_V4...xlsx`) para la semana 16.
