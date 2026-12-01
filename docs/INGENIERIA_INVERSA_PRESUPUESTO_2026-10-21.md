# Ingeniería inversa del presupuesto: de los datos de campo al F-PYA.001 (21/10/2026)

Se revisó, solo en lectura, la unidad compartida `G:\Unidades compartidas\Compartido Proyecciones\3.- Arándano` (más de 1.300 archivos) y se rastreó cómo se llega al presupuesto y a la proyección mensual. **No se modificó nada** de la unidad. Lo marcado **(verificado)** salió de abrir el archivo (fórmulas, cabeceras, valores); lo marcado **(inferido)** es lectura de nombres, carpetas y scripts, sin abrir el contenido completo; lo marcado **(no visto)** no se pudo abrir (R, Power BI, modelo de datos).

## 1. La cadena en una página
```
CAMPO (evaluaciones semanales por módulo/turno/válvula)
  Conteo de flores y frutos · Peladas · Pintado de flores · Curva de flores · Ciclos fenológicos (maduración)
  Tasa de crecimiento vegetativo · Fisiología (órganos por planta) · Calidad de poda · Pesos de baya · Calibres
  Censo de plantas (buenas/regulares/malas/muertas, reposiciones, eliminadas)
        │
        ▼  (R / Excel / Power BI: modelo de corrección de conteos NB2, anomalías, maduración)
COSECHA REAL: Reporte de Cosecha Arándano 2016..2026 ──join_cosechas.Rmd──► BI_Cosecha2/3/4
        │                                                     (BI_Cosecha4: 196.521 filas; incluye 2026 hasta el 16/10 y,
        │                                                      como «campañas» 2025.3 y 2025.6, el presupuesto y la proyección de sept.)
        ▼
SEGUIMIENTO DE PRODUCTIVIDAD («Proyección de kg»): por módulo y variedad
  kg/planta = cosecha acumulada + fruta formada;  fruta formada = frutos/planta × peso de baya × % aprovechable
        │  (se pega el kg/planta resultante)
        ▼
F-PYA.001 PROYECCIÓN MENSUAL (una versión por mes: Julio 27.424 t → Agosto 22.007 → Setiembre 18.727 → Octubre 17.860)
  Histórico Cosecha: una columna de kg/planta por versión (pegada)
  Conteo: Kg/Planta = promedio de la versión elegida ; Kg total = Kg/Planta × plantas actuales (censo)
  Distribución Semanal: kg del turno × curva % por variedad y semana de poda (curva pegada) → kg por semana
  Desgloce / Resumen / Cuadro Resumen / Pareto: totales por mes, variedad, condición, breeder
        │
        ▼
Dashboard (este proyecto): `automatización del forecast.xlsx` (derivada del «Forecast vs Wish List») → Escenarios, Gantt de poda, Wish List
```

## 2. Qué hay en cada carpeta (verificado el contenido de los archivos marcados)
| Carpeta (`Campaña 26-27` salvo que se diga) | Qué es | Tamaño / filas |
|---|---|---|
| `Cosecha`, `Histórico de Cosecha` | Reportes de cosecha por año (2016 a 2026) y el seguimiento «Real vs. Proyectado»; `join_cosechas.Rmd` los une en `BI_Cosecha2/3/4` | BI4: 196.521 filas, 13 columnas (campaña, fecha, semana, sector, módulo, turno, válvula, variedad, kg, área, plantas, semana calendario, semana de cosecha) |
| `Conteo de Fruta` | Conteo semanal de botones, flores y bayas por punto de muestreo; `Correccion/` trae el **modelo de corrección de conteos** (binomial negativa, NB2) y su detección de anomalías | `Conteo_de_Fruta_2026.xlsx`: BD de 85.493 filas, 34 columnas; histórico `historico_conteo.xlsx`: 132.059 filas |
| `Conteo de Fruta/Peladas`, `Pintado` | Peladas (frutos reales por planta) y pintado de flores; se contrastan con los conteos | `BD Peladas`, `Peladas_2026` (9,9 MB) |
| `Curva de Flores`, `Fenología Producción`, `Floración` | Seguimiento de la curva de flores, fenología de producción, floración e inducción | `historico_fenologia`: 108.698 filas; `historico_floracion`: 42.054 filas |
| `Maduración` | **Ciclos fenológicos**: por cinta de color, estado del fruto (en evaluación, caído, cosechable, cerrado) y modelo de maduración | `Ciclos fenológicos_2026_V2.xlsm`: BD de 206.745 filas |
| `Tasa de Crecimiento`, `Fenología Vegetativa`, `Fisiología` | Estado vegetativo (tallos, altura, pisos), órganos por planta, fechas de poda por válvula | `Tasa de Crecimiento 2026 - 2027.xlsx`: 228.164 filas; hoja «Fechas Poda General» |
| `Poda` | Evaluación de calidad de poda (tallos por planta, longitud, diámetro, tocones…) | 6.430 filas |
| `Censo` | Balance de plantas (por OC: plantas, reposición, recalce, eliminadas, mortandad), censo final 2026 (23,5 MB) e inventario | `Balance Plantas 2026 … V2 08-09-26.xlsx` |
| `Pesos`, `Calibres` | Peso de baya por semana y módulo (2026 y años anteriores), proyección de pesos por módulo (≈50 hojas) y de calibres por variedad y mes | `Evaluación de pesos_2026.xlsx` (3.004 evaluaciones + 17.222 filas históricas) |
| `Proyección Preliminar, Final, Mensual` | **Las versiones del F-PYA.001 mensual** (30.814 t con Niño, 28.772 t, 27.424 t, 22.868 t con Niño, 22.007 t, 18.727 t, y la nueva de octubre), más `Curvas Características` y `Escenarios` | 33 archivos |
| `Proyección Semanal` | Proyección semanal formalizada (52 archivos; la última, «Sem 44 al 49»), `Seguimiento Productividad`, mapas por semana | `Seguimiento de Productividad y Calidad Campo_2026.xlsx` |
| `Presupuesto` (26-27 y `Campaña 27-28`) | Presupuestos F-PYA.001: 26/27 (26.273 t y 29.370 t) y 27/28 (39.520 t → 39.427 t, versiones V1 a V4) | 1,5 a 1,7 MB cada uno |
| `Data Histórica` | Bases largas ya ordenadas para análisis: censo, conteo, fenología, floración, fisiología, vegetativa, etapas fenológicas | 41 archivos |
| `Dashboard Arándano` | `Dashboard Cosecha.pbix` (92 MB; Power BI) | (no visto) |
| raíz | `Historico de Poda Arándano.xlsx` (Gantt de poda 2024 a 2026), `datos_maestros_cosecha_2026.RData`, `Trabajos Pendientes Equipo Proyecciones` | (RData no visto) |

## 3. Cómo se llega al número del presupuesto (verificado en `…Octubre.xlsx`, 14 hojas, sin vínculos externos)
1. **Conteo (turno por turno):** `Kg/Planta = AVERAGEIFS(Histórico Cosecha!FT, variedad, módulo)`; `Kg Total = Kg/Planta × Plantación Actual`; `Plantación Actual = plantas buenas + regulares + malas` (del censo, valores pegados); `Ha en Producción = ha si Kg/Planta > 0`; `Edad = (HOY − fecha de siembra)/365`. Las clases de planta, la fecha de siembra, las ha y el vivero son constantes.
2. **Histórico Cosecha:** por módulo y variedad, kg/t por ha/kg por planta de cada campaña (16/17 a 25/26, **valores pegados**) y **una columna de kg/planta por versión de la proyección** (Julio, Julio con Niño, Agosto, Setiembre, Octubre, y «Octubre – Poda Sem 3»): ahí están los números **pegados** que mueven todo (p. ej. M1 Sekoya Pop: 3,80 → 3,23 → 2,40 → 2,33). Los kg de cada versión son `kg/planta × plantas del bloque` (fórmula `=FT10*$AA10` en la de octubre).
3. **Fenología:** `kg/planta = brotes × yemas × flor × peso × % aprovechable / 1000` y `% cumplimiento = kg/planta fenología ÷ proyección` (la «proyección» es el mismo kg/planta de Histórico Cosecha). **Es un chequeo del presupuesto, no lo alimenta.**
4. **Curvas y Matrices:** `AVERAGEIFS` sobre el histórico según semana de poda y el factor de la matriz (año frío/neutral/caliente) para elegir la curva; la tabla de curvas por variedad, sector y semana de poda es de valores pegados.
5. **Distribución Semanal:** para cada turno, `kg de la semana = AVERAGEIFS(curva % de su variedad y sector) × kg del turno` (25.431 fórmulas); la tabla «Distribución porcentual» con las curvas es de valores pegados.
6. **Desgloce, Resumen, Cuadro Resumen, Pareto:** sumas (`SUMIFS` sobre Conteo) por mes, variedad, condición y breeder. **Wishlist y Calibres** son constantes (0 fórmulas).

**Lo que significa:** el presupuesto es, en esencia, `kg/planta (un número pegado por módulo-variedad y por versión) × plantas vivas (censo) × curva semanal (pegada)`. Todo lo demás es agregación. La inteligencia está en cómo se obtiene ese kg/planta.

## 4. De dónde sale el kg/planta (verificado y comprobado con números)
La hoja «Proyección de kg» de `Seguimiento de Productividad y Calidad Campo_2026.xlsx` (actualizada a la semana 30, proyección hasta la 39) calcula por módulo y variedad:
- `fruta formada (kg/planta) = frutos por planta × peso de baya ÷ 1000 × % aprovechable` (frutos por planta, de los conteos; peso de baya, de las evaluaciones de peso; % aprovechable supuesto: 0,8 o 0,85) y `kg/planta total = cosecha acumulada + fruta formada`.
- Su columna «Proyección Julio» **coincide exactamente** con la columna de Julio de Histórico Cosecha en el F-PYA en **18 de 22** módulos-variedad (M1: 3,80; M2: 3,55); en 4 difiere (M3: 4,04 contra 4,75; Ventura M7: 1,40 contra 3,50; Biloxi M8: 2,66 contra 3,20; Atlas Blue: 1,33 contra 3,50). Ahí se confirma el empalme.

**Qué tan bien le fue (22 módulos-variedad con dato en ambos archivos):** el modelo de la semana 30 daba, en mediana, **1,19 veces** la proyección vigente de octubre (la fruta formada era el 47 % del total); el presupuesto de Julio era, en mediana, **1,58 veces** la proyección de octubre. Es decir: el modelo por componentes sobrestimó, pero **mucho menos** que el presupuesto; los módulos sin cosecha aún (M10 especiales) no cambiaron. La proyección de octubre no es cosecha real: es la estimación más reciente del equipo.

## 5. Lo nuevo que apareció (y que el dashboard aún no usa)
- **Versión de octubre** del F-PYA mensual (`9.- … (XX,XXX t)_(20.10.30)`): ACP **15.752 t** + QALI 2.108 t = **17.860 t** (setiembre: 18.727 t). Con «Propuesta Poda»: ACP 16.480 t → 18.588 t. El dashboard usa setiembre.
- **`BI_Cosecha4`**: la cosecha real de 2026 llega al **16/10 (semana 42): 9.853 t** (el dashboard tiene hasta la semana 38: 7.586 t).
- **Proyección semanal** vigente («Sem 44 al 49») y el presupuesto de 27/28 en V4 con fecha 20/10 (puede diferir de la copia local del 10/09).
- El equipo ya tiene en su lista de trabajo (verificado en `Trabajos Pendientes…`): integrar un modelo de seis semanas con árboles y XGBoost, variables meteorológicas, nutricionales y agronómicas, el modelo de maduración, calibres y pesos por módulo, las curvas de producción (características, Niño) y la automatización del forecast y del ajuste diario. Coincide con la recomendación del análisis de predicción.

## 6. Qué datos servirían para predecir (y de dónde sacarlos)
| Señal | Archivo | Filas | Para qué |
|---|---|---|---|
| Flores y bayas por planta y fase, por semana, módulo, turno y válvula | `historico_conteo.xlsx`, `Conteo_de_Fruta_2026.xlsx` | 132.059 / 85.493 | Frutos por planta antes de la cosecha (base del kg/planta) |
| Estado de maduración por cinta | `Ciclos fenológicos_2026_V2.xlsm` (BD) | 206.745 | Cuándo madura lo que ya está formado → forma semanal |
| Floración, inducción, órganos por planta | `historico_floracion`, `historico_fisiologia_resumen` | 42.054 / 1.252 | Potencial del año |
| Vegetativo (tallos, altura) y calidad de poda | `historico_vegetativa_resumen`, `Evaluacion Calidad de Poda` | 4.442 / 6.430 | Efecto de la poda sobre la producción |
| Peso de baya y calibres | `Evaluación de pesos`, `Proyección Calibres` | 3.004 + 17.222 | Convertir frutos en kg (el eslabón más sensible) |
| Plantas vivas por clase | `Historico_Censo`, `Balance Plantas 2026` | 4.461 | Denominador del kg/planta |
| Cosecha real por turno y día | `BI_Cosecha4` | 196.521 | Verdad terreno y progreso semanal |
| Poda real por válvula | `Tasa de Crecimiento` (Fechas Poda General), `Historico de Poda` | 1.600 / 1.021 | Inicio de cosecha (poda + formación) |

## 7. Pendiente de confirmar (no se pudo ver)
- **De dónde salen exactamente los kg/planta de setiembre y octubre** (valores con muchos decimales, p. ej. 2,330295…): el empalme de Julio está verificado, pero los de setiembre y octubre se pegan desde otra corrida del modelo (probablemente el mismo seguimiento actualizado, o un script de R); **no se encontró el archivo** en lo que se abrió.
- El contenido de `datos_maestros_cosecha_2026.RData`, de `Dashboard Cosecha.pbix` y de los modelos `.rds` (R no está instalado aquí; solo se leyeron los `.Rmd`).
- Qué significa «Semana 15» en la hoja Fenología y por qué `% aprovechable` es un supuesto fijo (0,8 / 0,85).
- Qué versión del F-PYA es «la del presupuesto» para cada campaña cuando hay varias (V1 a V4, Julio a Octubre).

## 8. Siguientes pasos propuestos
1. Cargar en el dashboard la versión de octubre y el `BI_Cosecha4` (cosecha real a la semana 42) y repetir la reproyección dentro de la campaña con el dato nuevo.
2. Armar una tabla única por módulo, variedad y semana (conteo, peso, floración, maduración, cosecha, plantas) con los archivos de `Data Histórica` y probar hacia atrás qué tanto mejora la predicción frente al kg/planta pegado.
3. Calibrar el modelo por componentes (`% aprovechable` por variedad) con la cosecha real de 2025 y 2026, que hoy es un supuesto fijo y es donde más se sobrestima.
