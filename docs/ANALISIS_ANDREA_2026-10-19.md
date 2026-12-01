# Análisis de Andrea (ACP M15.4): por qué sus kg y su curva salen distintos

Fecha: 19/10/2026. Solo análisis: **no se cambió código ni ningún Excel**. Se compararon `archivos/automatización del forecast.xlsx` (lo que carga el dashboard), `archivos/2026.08.13 Forecast vs Wish List … .xlsx` (de donde nace), el archivo final `1.- F-PYA.001 … V4.xlsx` y `BI_Cosecha2.xlsx`.

## 1. «Campaña actual» (26/27): Andrea no existe
En **ningún archivo** hay Andrea en 25/26 ni en 26/27: Programacion empieza en 27/28 (Año 27), el histórico BI no trae Andrea (0 filas) y la hoja «Histórico Cosecha» del final tiene Andrea solo en 27/28. Su primera campaña es **27/28**; todo lo de abajo es de 27/28 (asumo que es la que se está viendo).

## 2. Qué dice cada archivo para 27/28
| | Dashboard (automatización, V0) | Archivo final (V4) |
|---|---|---|
| Condición | Convencional | **Orgánico** |
| Plantas | **353.800** (= 58 ha × 6.100, fórmula `ha*6100`) | **307.400** (58 ha × 5.300 plantas/ha, hoja Conteo) |
| kg/planta | 2 | 2 |
| **kg** | **707.600** | **614.800** (−92.800, −13,1 %) |
| t/ha | 12,2 | 10,6 |
| Semana de poda | 12 | 12 |
| Semanas de formación (transición) | 33 (hoja Tiempos) | **25** |
| Inicio de cosecha | semana 45 | **semana 37** |
| Semanas de cosecha | 19 (Tiempos) | **27** (inicio 37, fin 11) |
| Curva semanal | 19 semanas, pico 17,7 % en la semana relativa 8 | **27 semanas**, forma distinta (pico 7,9 % en la relativa 10 y una segunda joroba al final) |
| Pico semanal | semana 52, **125 t** | semana 46, **49 t** |
| Plantación | sin fecha (Fechas_Siembra no trae Andrea; Edad en blanco) | 02/03/2023 (Conteo) |

## 3. Causas (comprobadas)
1. **Plantas:** el presupuesto de trabajo calcula las plantas de M15 con **6.100 plantas/ha** (misma fórmula que Magica M15.1, que sí es 6.100/ha en el final). Andrea tiene **5.300/ha** en el final. Por eso kg = plantas × 2 sale 92,8 t más. (Los otros kg del bloque no tienen otra causa: kg/planta es 2 en los dos.)
2. **Condición:** el presupuesto de trabajo (y el Forecast vs Wish List de agosto de donde nace) trae Convencional; el final trae **Orgánico** en Histórico Cosecha, Conteo y Distribución. Cambia el reparto convencional/orgánico y el Wish List.
3. **Formación:** la hoja Tiempos del presupuesto de trabajo dice 33 semanas para Andrea con poda 12 (es lo único que trae); el final usa **25** (hoja «Curvas y Matrices»: poda 12 + 25 = inicio 37).
4. **Curva:** la hoja `Curva_Proyectada` del presupuesto de trabajo trae una curva **vieja** de Andrea (19 semanas). El final trae en «Curvas y Matrices» **otra curva de Andrea de 27 semanas** (poda 12), y la distribución semanal del final coincide con ella exactamente (diferencia 0). No es un error del motor del dashboard: al darle los parámetros del final reproduce todas las demás curvas (tanda 49), y para Andrea le falta esa curva nueva.
5. **Sin matriz de poda:** la matriz (también en el final) no trae Andrea; por eso el Editor muestra «—» en «kg/plt calc.», mover su poda solo la corre de semana (los kg no cambian) y el tipo de año no le afecta.
6. **Edad:** `Fechas_Siembra.xlsx` no trae Andrea (ni M15.4), así que la Edad sale en blanco.

## 4. Lo que arrastra a las campañas siguientes
El presupuesto de trabajo repite el mismo bloque en 28/29 a 33/34 (kg/planta 4 y luego 6, con las mismas 353.800 plantas, Convencional y la misma curva). Si la densidad real sigue siendo 5.300/ha, esas campañas están sobrestimadas por el mismo −13,1 %: 1.415.200 → 1.229.600 kg en 28/29 (−185.600) y 2.122.800 → 1.844.400 en cada una de 29/30 a 33/34 (−278.400 cada una; **−1.577.600 kg en total**). El final no cubre esas campañas, así que no hay dato para contrastarlas.

## 5. Qué se ha corregido y qué no
- La **copia `automatización del forecast_V4.xlsx`** (tanda 50) ya trae: plantas 307.400, Orgánico y transición 25 → **kg 614.800 y el inicio en la semana 37**, iguales al final.
- **Falta en esa copia: la curva de 27 semanas de Andrea** (sigue la de 19 en `Curva_Proyectada`), por eso su forma semanal todavía no coincide con la del final.
- Las campañas 28/29 en adelante no se tocaron.

## 6. Qué hay que decidir
1. Si se agrega a la copia V4 la curva de 27 semanas de Andrea (y, si hace falta, la formación 25 en la hoja Tiempos).
2. Si la densidad de 5.300 plantas/ha y el Orgánico valen también para 28/29–33/34.
3. Si se agrega Andrea a `Fechas_Siembra.xlsx` (02/03/2023) para que tenga Edad.

## 7. Revisión de la curva y de la distribución semanal (seguimiento)
- **El dashboard no calcula mal:** la distribución semanal de Andrea 27/28 del presupuesto de trabajo (707.600 kg, pico de **125.438 kg en la semana 52**) es **idéntica semana a semana** a la del Excel de agosto (`BD_ARA`, el «original» del que nace): 45: 1,4 t · 46: 5,7 · 47: 12,6 · 48: 33,2 · 49: 43,1 · 50: 75,5 · 51: 93,3 · **52: 125,4** · 1: 92,9 …
- **Lo que cambió es el dato:** el archivo final V4 trae para Andrea otra curva (27 semanas, poda 12, en «Curvas y Matrices») y menos plantas; su distribución da **614.800 kg con pico de 48.844 kg en la semana 46** (menos de la mitad).
- **En la hoja Tiempos la formación es 52 − semanas de cosecha** (fórmula): con 19 semanas de cosecha da 33 y con las 27 del final da 25.
- **Corrección:** `automatización del forecast_V4_andrea.xlsx` (copia nueva; la `_V4.xlsx` estaba abierta en Excel y no se pudo reemplazar) = copia V4 + la **curva de 27 semanas de Andrea** en `Curva_Proyectada` (19 filas actualizadas y 8 nuevas; la curva suma 1) + **27 semanas de cosecha** en `Tiempos` (formación 25). Generada con `docs/herramientas/comparar_archivo_final/crear_copia_v4.py` (variable `V4_DESTINO` para elegir el nombre).
- **Verificado en el dashboard con esa copia:** Andrea 27/28 = 614.800 kg, Orgánico, 307.400 plantas, inicio en la semana 37, 27 semanas con kg, pico de 48.844 kg en la semana 46 y **diferencia de 0 kg contra la distribución del final en las 27 semanas**.
- **Efecto en las demás campañas de Andrea:** la curva y las semanas de cosecha son por variedad, así que 28/29 a 33/34 también pasan a 27 semanas con inicio en la semana 37 (sus kg no cambian: 1.415.200 y 2.122.800; siguen Convencional y con 353.800 plantas; picos de 112 a 169 t). Siguen pendientes la densidad y la condición de esas campañas (sección 6).
