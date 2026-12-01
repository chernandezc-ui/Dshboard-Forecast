# Comparación del dashboard con el archivo final F-PYA.001 (Presupuesto 2027-2028, V4)

Fecha: 19/10/2026. Archivo final: `archivos/1.- F-PYA.001 Presupuesto Campaña 2027-2028 Cultivo Arándano (39,427 t)_2026.09.10_V4.xlsx` (solo lectura; **no se modificó**). Lo que se compara: el dashboard cargado con `archivos/automatización del forecast.xlsx` (16/09/2026), tal como lo usa el usuario.

**Cómo se hizo (reproducible):** `docs/herramientas/comparar_archivo_final/extraer_final.py` lee el archivo final (hojas «Histórico Cosecha», «Distribución Semanal», «Desgloce Semanal», «Curvas y Matrices», «Resumen») y `comparar_en_pagina.js` compara, dentro del dashboard, bloque a bloque (por fundo + módulo + variedad) contra `DATA.rows` (kg, parámetros y curva semanal de las 52 semanas). Para la prueba de «qué pasa si el dashboard usara los parámetros del final» se sobrescribieron **en memoria** (no en ningún Excel) los datos leídos de Programacion de 27/28.

## 1. Qué hojas del archivo final sirven para qué
| Hoja del final | Contiene | Se usó para |
|---|---|---|
| Histórico Cosecha | por módulo y variedad: 26/27 (presupuesto y estimado ajustado) y 27/28 (poda, kg, kg/planta, condición) | totales y kg de **26/27** y **27/28** |
| Distribución Semanal | 27/28 por turno y semana (16 → 15) | curva semanal de **27/28** (ACP y QALI) |
| Curvas y Matrices | por bloque 27/28: semana de poda, **semanas de formación**, inicio de cosecha; matriz de poda | parámetros de 27/28 |
| Desgloce Semanal | proyección V0 (39.520 t), no la V4 | no se usó (es la versión anterior) |

El propio archivo trae las dos versiones de 27/28: **V0 = 39.520 t** (ACP 35.287 t) y **V4 final = 39.427 t** (ACP 35.194 t; QALI 4.232 t).

## 2. Campaña actual 26/27 → coincide
| | Dashboard | Archivo final (presupuesto) | Δ |
|---|---|---|---|
| ACP | 24.700.057 kg | 24.700.057 kg | 0 |
| QALI | 2.723.951 kg | 2.723.951 kg | 0 |
| **Total** | **27.424.008 kg** | **27.424.008 kg** | **0** |

- De los 36 grupos (fundo + módulo + variedad) que se pueden emparejar, **36 tienen exactamente los mismos kg**.
- Semana de poda de 26/27: sin diferencias en los bloques donde el final trae poda (en Magica M4/M5 y en QALI el final deja la poda vacía).
- **Hallazgo:** el archivo final trae además un **estimado ajustado de 26/27 = 23.068.034 kg** (−4.355.974 kg, −15,9 %) porque pone **Magica M6 (2.511.130 kg), M5 (928.128) y M4 (916.716) en 0 kg** en 26/27. El dashboard sigue mostrando el presupuesto (27.424.008). No es un error del dashboard: es otra versión del dato; hay que decidir cuál es la «campaña actual» que se quiere ver.
- **No comparable:** el archivo final no trae la curva semanal de 26/27 (solo totales y poda), así que la forma semanal de 26/27 no se pudo contrastar.

## 3. Campaña siguiente 27/28 → los kg casi coinciden; hay diferencias de parámetros
### 3.1 Totales (dashboard tal como está hoy)
| | Dashboard | Final V4 | Δ |
|---|---|---|---|
| ACP | 35.286.904 | 35.194.493 | +92.411 |
| QALI | 4.232.548 | 4.232.383 | +165 |
| **Total** | **39.519.452** | **39.426.876** | **+92.576 (+0,23 %)** |

El dashboard tiene la versión **V0** (39.520 t), no la V4. Los 92.576 kg se explican **completos** (30 de 35 grupos tienen los mismos kg):
- **Andrea M15.4:** −92.800 kg. El final usa 307.400 plantas; Programacion trae 353.800 (× 2 kg/planta).
- Imperial M14.2: −395 kg y Milagro M14.2: +6 kg (diferencias de plantas, 8.701 vs 8.853 y 394 vs 392).
- QALI MQ3 Sekoya Pop: +165 kg (es el residuo que queda después de aplicar lo anterior).

### 3.2 Parámetros distintos (causa de las curvas)
| Qué | Dashboard | Final | Efecto |
|---|---|---|---|
| **Semanas de formación de Sekoya Pop** | 23 (hoja Tiempos) | **24** | la cosecha de los 8 bloques de Sekoya Pop ACP (10.112.514 kg: M1, M2, M3, M9.1, M10, M11.1, M11.2, M14.2) **empieza una semana antes** en el dashboard; la forma de la curva es idéntica (residuo 0 % desplazándola 1 semana) |
| **Semanas de formación de Andrea M15.4** | 33 | **25** | curva distinta |
| **Condición de Magica M15.1** (4.304.160 kg) | Convencional | **Orgánico** | cambia el reparto convencional/orgánico |
| **Condición de Andrea M15.4** | Convencional | **Orgánico** | idem |
| Condición de Magica M4 y M5 | Orgánico | «Orgánico» en Histórico Cosecha pero «**Convencional** OZ BLUE» en Distribución Semanal | **inconsistencia dentro del archivo final**; pendiente de aclarar |
| Semana de poda | — | — | **sin diferencias** en los 32 bloques comparables (de 76 en la tabla del final; el resto son bloques de test e incubadora) |

Esto responde a la duda pendiente «Sekoya Pop 23 vs 24»: **el archivo final usa 24**.

### 3.3 Curva semanal de 27/28
- Dashboard tal como está: la curva total difiere un **2,61 %** de los kg entre semanas (≈ 2,05 millones de kg corridos de semana); el **pico es la misma semana (38)**; la mayor diferencia en una semana es de 113,7 t (semana 27). 16 de 35 grupos tienen la curva idéntica; 19 difieren: los 8 de Sekoya Pop (semana de formación), Andrea, los 7 de QALI, Imperial y Milagro M14.2 (por plantas, menos de 1 %) y el grupo «Test Block / viveros varios».
- **Prueba clave:** al aplicar en memoria los parámetros del final a 27/28 (formación de Sekoya Pop y Andrea, condición y plantas de M15.1/M15.4), el dashboard da **39.427.041 kg (Δ +165 kg frente a 39.426.876)** y en **ACP, 26 de 28 grupos quedan con la curva semanal exacta** (diferencia < 5 kg en total por grupo): el motor de cálculo reproduce las curvas del archivo final cuando recibe los mismos parámetros. ACP total: mismos kg (35.194.493) y el 0,78 % de diferencia que queda sale solo de Andrea y del grupo de viveros varios.
- **Lo que no coincide aun con los parámetros del final:**
  - **Andrea M15.4:** misma semana de inicio (21) pero distinta forma: el dashboard usa la curva «proyectada» (pico 44), el final una curva más ancha (pico 46). Es diferencia de la **tabla de curvas**, no del cálculo.
  - **«Test Block / viveros varios»:** el final lo reparte por variedad y el dashboard lo agrupa en «Test Block»; los kg totales del grupo coinciden (1.289.096 kg) pero la curva no se puede comparar uno a uno.
  - **QALI (7 grupos, 4,23 millones de kg):** la curva difiere ≈ 8 % de sus kg y el pico cae en la semana 37 (dashboard) frente a la 39 (final). El archivo final **no trae parámetros de QALI** (poda ni formación), así que la causa no se puede ver ahí; sale de la fuente de curvas de QALI.

## 4. Otras verificaciones
- La **matriz de poda** del archivo final se carga tal cual en el dashboard: 300 filas, 12 variedades, semanas de poda 46–18, 3 tipos de año; quedan **sin matriz** Test Block, Andrea y Nueva Variedad.
- Sumas internas del final: Distribución Semanal = 39.426.876 kg = V4; Desgloce Semanal = 39.519.676 kg = V0 (no mezclar).

## 5. Qué significa para «¿funciona todo lo que hicimos?»
- **Funciona:** kg de 26/27 exactos; kg de 27/28 explicados completos; la poda base coincide en todos los bloques; el motor de curvas reproduce las curvas del final con los mismos parámetros; la matriz del final se lee sin cambios.
- **No son errores del código, son datos distintos entre `automatización del forecast.xlsx` (V0) y el final V4:** formación de Sekoya Pop y de Andrea, plantas de Andrea, condición de M15.1 y M15.4, y el estimado ajustado de 26/27.
- **Quedan abiertas (decisión del usuario / otra fuente):**
  1. Actualizar los datos de entrada a la V4 (Tiempos de Sekoya Pop = 24, Andrea: formación 25 y 307.400 plantas, condición de M15.1 y M15.4 = Orgánico). Hay dos caminos sin tocar la fórmula: la columna **«Transición»** que ya lee Programacion, o corregir la hoja Tiempos; los Excel los edita el usuario.
  2. Decidir si la «campaña actual» 26/27 es el presupuesto (27.424.008) o el estimado ajustado del final (23.068.034, con Magica M4–M6 en 0).
  3. Aclarar la condición de Magica M4/M5 (inconsistente dentro del final).
  4. Curvas de Andrea y de QALI: confirmar la fuente.
- Limitaciones de esta comparación: no hay curva semanal de 26/27 en el final; el grupo «Test Block» se comparó solo en kg; QALI sin parámetros en el final.

## 6. Copia con los datos de la V4 (`archivos/automatización del forecast_V4.xlsx`)
A pedido del usuario se creó **una copia nueva** y el original queda como estaba («tus datos»):

| Archivo | Qué tiene |
|---|---|
| `automatización del forecast.xlsx` | **sin cambios** (mismo hash que antes; es el de tus datos, V0 de 27/28) |
| `automatización del forecast_V4.xlsx` | copia con los datos de 27/28 del archivo final V4; 26/27 y las demás campañas **no se tocaron** |

**Qué cambia la copia (24 celdas de la hoja Programacion; las demás hojas son idénticas):**
1. **Condición → Orgánico** en ACP M15.1 Magica y ACP M15.4 Andrea.
2. **Plantas** de ACP M15.4 Andrea 353.800 → 307.400 (la fórmula `ha*6100` pasa a `ha*5300`), Imperial M14.2 8.701 → 8.853 y Milagro M14.2 394 → 392.
3. **kg/planta** de QALI Q3 Sekoya Pop 4,440302 → 4,439805 (quita 165 kg; lleva los kg al valor del final).
4. **Columna nueva «Transición»** (la app ya la lee y manda sobre la hoja Tiempos) con las semanas de formación del final solo en 27/28: **Sekoya Pop ACP = 24** (M1, M2, M3, M9.1, M10, M11.1, M11.2, M14.2) y **Andrea = 25**. No se tocó la hoja Tiempos porque cambiaría todas las campañas.
5. El libro pide recalcular al abrirse en Excel (`fullCalcOnLoad`); los valores guardados ya están al día.

**Resultado al cargarla en el dashboard (verificado):**
- 27/28: **39.426.876 kg** (ACP 35.194.493 · QALI 4.232.383) = **exactamente la V4**. 26/27 sigue en **27.424.008**. El total de todas las campañas pasa de 497.161.089 a 497.068.513 (−92.576).
- 34 de 34 grupos comparables con los mismos kg que el final; **26 con la curva semanal exacta** (los 8 de Sekoya Pop, ahora con formación 24).
- Siguen distintos: **Andrea M15.4** (el final usa otra curva; mismos kg) y los **7 grupos de QALI** (curva ≈ 8 % distinta; el final no trae parámetros de QALI). Magica M4/M5: queda Orgánico (como en Histórico Cosecha del final; Distribución Semanal los rotula Convencional).
- **No verificado:** apertura en Excel real (la copia se creó editando el XML; abre con openpyxl y con el dashboard, y las demás partes del archivo son idénticas byte a byte), y no se cambió nada de curvas.

**Reproducir:** `docs/herramientas/comparar_archivo_final/crear_copia_v4.py` (no sobrescribe: se niega si el destino ya existe).
