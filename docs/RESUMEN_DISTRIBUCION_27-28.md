# Resumen: por qué el reparto semanal no cuadraba (campaña 27/28)

**Fecha:** 18/10/2026 · **Compara:** el simulador (con `automatización del forecast.xlsx`) contra `2026.08.13 Forecast vs Wish List…xlsx`, campaña **27/28** (proyectada).

## En corto

- **Los kilos cuadran exacto:** 39.519.451 kg en los dos archivos, bloque por bloque.
- **Lo que no cuadraba era en qué semana caen.** En 27/28 solo el **2,6 %** de los kilos cae en otra semana. Y las causas **no son de cálculo**: son **un dato distinto entre los dos Excel** y **celdas cambiadas a mano** en el Excel de comparación.
- **11 de las 14 variedades cuadran exacto**, entre ellas Sekoya Beauty, Magica y Rocío. **Sekoya Pop y Biloxi** tienen diferencias, e Imperial una mínima (0,8 %, un bloque de Qali).

## Variedad por variedad (27/28)

| Variedad | Toneladas | Pico (simulador) | Pico (Excel) | Kg en otra semana | ¿Por qué? |
|---|---:|---|---|---:|---|
| Sekoya Pop | 12.684 | sem. 33 | sem. 34 | 8,6 % | Formación 23 contra 24 semanas, más celdas a mano |
| Magica | 9.275 | sem. 38 | sem. 38 | 0 % | Cuadra |
| Rocío | 9.043 | sem. 41 | sem. 41 | 0 % | Cuadra |
| Biloxi | 3.003 | sem. 38 | sem. 37 | 12,2 % | Un bloque con celda a mano |
| Ventura | 1.651 | sem. 43 | sem. 43 | 0 % | Cuadra |
| Sekoya Beauty | 1.021 | sem. 38 | sem. 38 | 0 % | Cuadra |
| Imperial | 845 | sem. 40 | sem. 40 | 0,8 % | Un bloque de Qali con celda a mano |
| Resto (7 variedades) | 1.998 | — | — | 0 % | Cuadran |

Por mes, en toneladas (todo el campo, 27/28):

| | MAY | JUN | JUL | AGO | SET | OCT | NOV | DIC | ENE | FEB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Simulador | 132 | 1.182 | 5.309 | 7.193 | 10.401 | 6.307 | 4.209 | 2.670 | 1.539 | 483 |
| Excel | 73 | 1.037 | 4.800 | 7.384 | 10.782 | 6.487 | 4.185 | 2.618 | 1.550 | 503 |

Las diferencias se concentran entre **mayo y setiembre**. Casi todas vienen de Sekoya Pop, que en el simulador sale una semana antes.

## Qué pasó, bloque por bloque

**1. Sekoya Pop: tus dos Excel dicen cosas distintas.** Es la causa principal.
- La **semana de formación** es lo que tarda desde la poda hasta que empieza la cosecha. Tu forecast (hoja Tiempos) dice **23 semanas**; el Excel de comparación dice **24**.
- Son dos tablas que se llenan por separado y quedaron distintas.
- Resultado: en los 7 bloques de ACP afectados (Mód 1, 2, 3, 10, 11.1, 11.2 y 14.2), **la cosecha sale una semana antes** en el simulador. Son los mismos kilos y la misma forma, corridos una semana. Por eso, en cada uno de esos bloques, entre el 12 y el 13 % de los kg cae en otra semana.

**2. Celdas escritas a mano en el Excel de comparación.** Alguien puso un número encima de la fórmula:
- **Sekoya Pop Mód 9.1:** la cosecha empieza en la **semana 28**, cuando la fórmula daría 25. El pico pasa de la semana 34 a la 38, y es el bloque que más cambia (43 % de sus kg en otra semana).
- **Biloxi Mód 8:** la cosecha empieza en la **semana 24**, cuando la fórmula daría 25. Pico en la semana 37 en vez de la 38 (16 % de sus kg en otra semana).
- **Qali (Q1 Imperial y Sekoya Pop Q2, Q3 y Q5):** la formación está escrita a mano (21-22 semanas, contra 24 en tu forecast). Su cosecha sale 1 a 3 semanas antes en el Excel. Además, Q2 usa otra tabla de curvas.

**3. Lo que NO es la causa en 27/28:** la curva real («Curvas en ejecución»). Esa curva solo existe para 25/26 y 26/27. En 27/28 los dos archivos usan la **misma curva proyectada**, y por eso 11 de las 14 variedades cuadran exacto.

## Un aviso para leer 27/28

En las campañas que ya tienen datos reales (25/26 y 26/27), **la curva proyectada adelanta la cosecha unas 2 a 3 semanas y la concentra más** que lo que pasó en la realidad. La real se estira más hacia octubre, noviembre y diciembre: en 26/27, el pico es la semana 38 con la proyectada y la 43 con la real.

27/28 todavía solo tiene curva proyectada. Así que **es posible que la cosecha real de 27/28 salga más tarde y más repartida** de lo que muestran los dos archivos.

## Qué se hizo en el simulador

1. **Usa la curva real** cuando existe (25/26 y 26/27), igual que el Excel de comparación. En 27/28 en adelante sigue con la proyectada, porque no hay otra.
2. **Columnas opcionales «Transición» e «Inicio Cosecha» en Programacion:** si los ajustes a mano son correctos, se ponen ahí y el simulador los respeta. Probado: con ellas, 27/28 cuadra al 0,1 %.
3. **Arreglado** el bloque que venía en 0 kg y no tomaba el kg/planta digitado.
4. **Escenario base elegible:** cualquier escenario guardado puede ser el punto de partida y la referencia de todas las comparaciones.
5. **Archivo estandarizado:** un solo Excel ordenado con todo (plantilla + convertidor). Da los mismos números.

En ningún momento se modificaron tus Excel.

## Lo que hay que decidir

1. **Sekoya Pop: ¿23 o 24 semanas de formación?** Corregir el Excel que esté mal. Con eso se arreglan los 7 bloques de ACP.
2. **Sekoya Pop Mód 9.1 (semana 28) y Biloxi Mód 8 (semana 24):** ¿son ajustes reales del campo o errores? Si son reales, ponerlos en las columnas nuevas del forecast.
3. **Qali:** ¿su formación de 21-22 semanas es la correcta, o vale la de tu forecast (24)?

Si se resuelven esos tres puntos, 27/28 cuadra al 100 %.
