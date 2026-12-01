# Diferencia entre el simulador y «Forecast vs Wish List»

**Fecha:** 16/10/2026 · **Estado:** diagnosticado y **corregido en el simulador** el mismo día (`CAMBIOS_2026-10-16v2.md`):
- El simulador ya usa «Curvas en ejecución».
- Programacion acepta «Transición» e «Inicio Cosecha».
- El bloque con 0 kg ya reparte el kg/planta digitado.

Los datos del §4 y del §5 siguen pendientes de revisar **en los Excel**. Lo que sigue es el diagnóstico tal como se hizo antes del cambio.

**Archivos comparados:**
- **Simulador:** `automatización del forecast.xlsx`, hojas Programacion, Tiempos y Curva_Proyectada.
- **Referencia:** `2026.08.13 Forecast vs Wish List 2025-2033 (Dop. + Dco)_(Base) +(Qali 187).xlsx`, hoja `BD_ARA`, tabla `Proyección_al_2033` (filas 96-444, ACP y Qali).

## 1. Resumen

- **Los totales cuadran.** Los kg por bloque y campaña son iguales en los dos archivos, al kilo, para todas las variedades y campañas. Las ha, el kg/planta, las plantas y la poda de Programacion coinciden con BD_ARA salvo las excepciones del §5.
- **Lo que no cuadra es el reparto por semana o por mes**, es decir, la forma de la curva. Afecta sobre todo a Sekoya Pop, Sekoya Beauty y Biloxi.
- La causa principal no es un error de cálculo del simulador. Los dos libros reparten los kg con **métodos distintos** según la campaña (§2). Además, el libro de referencia tiene celdas escritas a mano en lugar de fórmulas (§4).

## 2. Cómo reparte cada libro los kg por semana

| Campaña | Forecast vs Wish List (`BD_ARA`) | Simulador |
|---|---|---|
| 25/26 ACP | `t ×` una fila de % **pegada como valor** (filas 569-609) | Curva_Proyectada de la variedad y la poda, desplazada según Tiempos |
| 26/27 ACP | `t × AVERAGEIFS(T610:T681, variedad, módulo)`: % **pegados como valor** por módulo | Igual que arriba |
| 27/28 a 33/34 | Fórmula con `Tabla6[Curva]` (variedad + poda + fundo), con inicio de cosecha = poda + `Transición` | Igual de concepto: Curva_Proyectada con inicio = poda + `Semanas_de_Formación` (Tiempos) |
| Qali (varias) | Mezcla de fórmulas, con `Transición` e `Inicio Cosecha` escritos a mano | Igual que ACP |

**Origen de los % pegados de 25/26 y 26/27:** son exactamente los de la hoja **«Curvas en ejecución»** del `automatización del forecast.xlsx`. Las 75 de 78 filas que tienen par en esa hoja son idénticas. Es la curva real ejecutada por módulo. El simulador **no lee esa hoja**: para la línea «ejecución real» usa el histórico `BI_Cosecha2`.

## 3. Prueba: con «Curvas en ejecución» el reparto cuadra

Se repartió el kg de cada bloque ACP con su fila de «Curvas en ejecución» (año + módulo + variedad) y se comparó semana a semana contra `BD_ARA`. La diferencia es la suma de las diferencias absolutas semanales ÷ 2, como % del kg total.

| Campaña | kg ACP | Diferencia con el simulador actual | Diferencia usando «Curvas en ejecución» |
|---|---:|---:|---:|
| 25/26 | 24.499.109 | 36,7 % | **0,01 %** |
| 26/27 | 24.700.057 | 32,8 % | **0,00 %** |

Bloques sin fila en «Curvas en ejecución»: 25/26 Mód 6 Magica y I+D Test Block; 26/27 Mód 9.1 Imperial.

### Toneladas por mes, 26/27

| Variedad | | ABR | MAY | JUN | JUL | AGO | SET | OCT | NOV | DIC | ENE | FEB | MAR | Total |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sekoya Pop | Simulador | 0 | 103 | 560 | 2.311 | 2.087 | 1.612 | 989 | 567 | 173 | 74 | 10 | 2 | 8.489 |
| | Forecast vs WL | 0 | 37 | 328 | 1.027 | 1.792 | 2.075 | 1.596 | 1.138 | 364 | 102 | 26 | 3 | 8.489 |
| Sekoya Beauty | Simulador | 3 | 0 | 0 | 11 | 105 | 259 | 164 | 121 | 103 | 71 | 11 | 10 | 859 |
| | Forecast vs WL | 2 | 0 | 0 | 284 | 236 | 98 | 33 | 50 | 84 | 52 | 11 | 10 | 859 |
| Biloxi | Simulador | 0 | 0 | 17 | 77 | 316 | 1.058 | 438 | 291 | 186 | 84 | 26 | 0 | 2.492 |
| | Forecast vs WL | 0 | 0 | 7 | 414 | 872 | 490 | 152 | 175 | 251 | 101 | 31 | 0 | 2.492 |

### Toneladas por mes, 25/26

| Variedad | | ABR | MAY | JUN | JUL | AGO | SET | OCT | NOV | DIC | ENE | FEB | MAR | Total |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sekoya Pop | Simulador | 0 | 0 | 67 | 672 | 1.695 | 2.046 | 259 | 90 | 168 | 80 | 0 | 0 | 5.077 |
| | Forecast vs WL | 0 | 0 | 20 | 526 | 1.332 | 1.553 | 747 | 492 | 241 | 131 | 34 | 0 | 5.077 |
| Sekoya Beauty | Simulador | 0 | 0 | 14 | 188 | 324 | 316 | 138 | 91 | 54 | 0 | 0 | 0 | 1.125 |
| | Forecast vs WL | 1 | 0 | 13 | 177 | 212 | 269 | 109 | 139 | 135 | 46 | 12 | 12 | 1.125 |
| Biloxi | Simulador | 0 | 2 | 25 | 257 | 289 | 672 | 1.111 | 604 | 198 | 214 | 124 | 0 | 3.497 |
| | Forecast vs WL | 0 | 4 | 47 | 319 | 543 | 1.014 | 455 | 490 | 394 | 186 | 45 | 0 | 3.497 |

## 4. De 27/28 en adelante: datos a revisar en el Excel

Aquí los dos libros usan el mismo método. Sekoya Beauty cuadra exacto, y Biloxi también salvo en un bloque. Las diferencias vienen de datos, no de la fórmula.

**a) Sekoya Pop: 1 semana de diferencia en el tiempo de formación**
- `Forecast vs Wish List`: la tabla `Transición_Curvas` dice **24** semanas.
- `automatización del forecast`: la hoja Tiempos (ACP, todas las podas) dice **23** (= 52 − 29).
- Resultado: en el simulador toda la curva de Sekoya Pop ACP sale **una semana antes**, con los mismos kg y la misma forma. Ejemplo: 27/28 Mód 3, pico en la semana 31 en el simulador y 32 en el Excel.
- **A decidir:** cuál de los dos valores es el correcto, y corregir el otro archivo. Biloxi (23/23) y Sekoya Beauty (24/24) coinciden.

**b) Celdas de `Inicio Cosecha` escritas a mano en `BD_ARA`, en vez de fórmula**

| Fila | Campaña | Bloque | Poda | Fórmula daría | Valor escrito |
|---|---|---|---:|---:|---:|
| 165 | 27/28 | ACP Mód 8 Biloxi Orgánico | 2 | 25 | **24** |
| 166 | 27/28 | ACP Mód 9.1 Sekoya Pop Convencional | 1 | 25 | **28** |
| 224 | 28/29 | ACP Mód 15.7 Nueva Variedad Orgánico | 1 | 25 | 24 |
| 307 | 31/32 | ACP Mód 10 Nueva Variedad Orgánico | 3 | 27 | 27 |

**c) `Transición` escrita a mano en `BD_ARA`** (el resto usa `AVERAGEIFS(Transición_Curvas…)`)
- Magica ACP: 30 (26/27) y 27 (27/28 en adelante). Andrea Mód 15.4: 33. Imperial 9.2, Test Block y Madeira en 26/27.
- **Qali:** todas sus filas llevan `Transición` e `Inicio Cosecha` escritos a mano, de 21 a 24 según el año. La hoja Tiempos del simulador dice 24 para Sekoya Pop QALI. Por eso Qali Sekoya Pop sale 1 o 2 semanas corrida.

## 5. Otras diferencias de datos entre los dos libros

| Bloque | Programacion (simulador) | BD_ARA |
|---|---|---|
| 25/26 ACP Mód 1 y 2 Sekoya Pop | Poda 2 | Poda vacía (usa Instalación 2 + Transición 22 = inicio 24) |
| 25/26 Qali Q3 Sekoya Pop | Poda 21 | Poda vacía |
| 26/27 Qali Q2 Sekoya Pop Orgánico | Podas 0 y 2 | Podas 2 y vacía |
| 27/28 I+D Test Block | 146.911 kg | 51.334 kg |
| 32/33 Mód 14 Nueva Variedad | 1.322.170 kg | 1.291.614 kg |
| 33/34 Mód 14 Nueva Variedad | 2.313.797 kg | 2.260.324 kg |
| Nueva Variedad Mód 19 (29/30 a 33/34) y Mód 20 (31/32 a 33/34) | Existen | No existen |
| 25/26 Mód 6 Magica Orgánico y 26/27 Mód 9.1 Imperial | No existen | Existen |

## 6. Si más adelante se decide cambiar el cálculo

No se hizo; queda como opción:
- Leer la hoja «Curvas en ejecución» al subir el forecast y, en las campañas que la tengan (hoy 25/26 y 26/27), usarla como curva base del bloque (año + módulo + variedad) en lugar de Curva_Proyectada.
- Al mover la poda de un bloque así, desplazar esa curva las semanas que se movió, como ya se hace con las curvas propias.
- Subir `BUDGET_PARSER_VERSION` en `app.js`, porque cambia cómo se interpreta el archivo.
- El total Base (27.424.008 kg en 26/27) no cambiaría; solo su reparto semanal.

## 7. Cómo se hizo la comparación

Con Python y openpyxl, leyendo los valores guardados de los dos libros:
1. Se replicó el motor del simulador: `buildFromProgramacion` en `app.js`, y `calcularInicioCosecha` y `calcularSemanaRelativa` en `calendario.js`.
2. Se comparó semana a semana contra las columnas Sem 17 a Sem 17 del año siguiente de `BD_ARA`, plegadas a 52 semanas.
3. Para los meses se usó la tabla de semanas por mes del Excel (ABR = semanas 14-18).
