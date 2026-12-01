# Dshboard-Forecast

## Nota técnica: Pico en la semana 52 (Campaña 26/27 · Corte Noviembre)

El pico en la **semana 52** de la curva verde (**Corte Noviembre · campaña 26/27**) es artificial: ocurre porque **el año 2026 tiene 53 semanas ISO y el dashboard suma la semana 53 dentro de la semana 52** (junta 2 semanas completas en un solo punto).

### 1. Qué dice realmente el Excel de Noviembre vs. lo que muestra el gráfico

En la hoja `Resumen` (fila 81, *Proyección Global Cerro Prieto*) de `archivos/10.- F-PYA.001 Proyección Mensual Cosecha Global Cultivo Arándano (16,448 t)_(26.11.13) ACP + QALI_Noviembre.xlsx`, la curva **no tiene ningún pico** y baja suavemente:

| Semana | Excel Noviembre (real) | Dashboard · Corte Noviembre | Dashboard · Corte Agosto (Setiembre) |
|---|---:|---:|---:|
| **S50** | 333,648 kg | 333,648 kg | 432,336 kg |
| **S51** | 256,139 kg | 256,139 kg | 380,171 kg |
| **S52** | **221,507 kg** | **386,965 kg** *(S52 + S53)* | 347,458 kg |
| **S53** | **165,459 kg** | *(fusionada en S52)* | *(no existía en Setiembre)* |
| **S01 (2027)** | 101,040 kg | 101,040 kg | 280,342 kg |
| **S02 (2027)** | 63,997 kg | 63,997 kg | 222,843 kg |

Exactamente: **`221,506.6 + 165,458.6 = 386,965.2 kg`** (coincide al decimal con lo graficado en S52).

### 2. Dónde se produce la fusión S53 → S52

El dashboard usa un calendario fijo de **52 semanas** y, para no perder kilos de la semana 53, la suma en la semana 52 en dos lugares:

1. **Al estandarizar / generar `Curvas en ejecución`** (`estandarizar_archivo.py`, líneas 252–255):
   `week_idx.setdefault(52 if int(v) == 53 else int(v), []).append(i)`
   *(En `archivos/Presupuesto_Estandar_2026-12-01.xlsx` la hoja `Curvas en ejecución` ya trae solo 52 columnas con el % de S52+S53 sumado en `52`; por ejemplo, M8 Biloxi pasa de `2.05%` en S51 a `4.14%` en S52, y M7 Ventura de `7.22%` a `11.35%`.)*
2. **En el motor del frontend** (`calendario.js`, líneas 14–32, y `app.js`, líneas 3460–3488):
   `normalizeWeek(53)` devuelve `52` por diseño (`if (n === 53) return 52;`).

### 3. Por qué la curva amarilla (Corte Agosto) NO tiene el pico

El corte anterior de 26/27 viene de `archivos/8.- F-PYA.001 Proyección Mensual Cosecha Global Cultivo Arándano (18,727 t)_(26.09.30) ACP + QALI_Setiembre.xlsx`, cuya hoja `Desgloce Semanal` **no tenía columna 53** (pasaba directo `52 → 1 → 2`), por lo que no se sumaron dos semanas en S52. *(Como efecto secundario, a partir de S01 de 2027 la curva amarilla y la verde están desfasadas 1 semana entre sí.)*

### 4. Decisión vigente (Opción B)

- Se mantiene el **eje fijo de 52 semanas** sin modificar el motor ni perder kilos de la campaña.
- En años calendario ISO de 53 semanas (como **2026**, campaña `26/27`), la casilla de **S52** agrupa **S52 + S53**.
