# Recomendación de algoritmo de predicción — pruebas con los datos (21/10/2026)

Se probó con `archivos/BI_Cosecha2.xlsx` (168.269 filas diarias por válvula, **solo ACP**, campañas 2016 a 2026; la 2026 llega a la semana 38) y con el presupuesto `automatización del forecast_V4_andrea_sept_qali.xlsx`. Todas las pruebas son «hacia atrás»: se predice una campaña ya cerrada usando solo lo anterior. No se cambió ningún archivo ni código.

## 1. Lo que hay y lo que no hay
- **Hay:** kg por día, válvula, módulo y variedad; plantas y área por válvula; 10 campañas completas (la primera con 254 t, la última con 24.530 t: la finca se fue ampliando), 357 combinaciones módulo-variedad-campaña; semana de poda y formación (Tiempos) para 25/26 y 26/27.
- **No hay:** clima ni ninguna variable externa; QALI (el BI no lo trae); más de ~50 bloques por campaña. Con 10 campañas y 184 observaciones útiles de rendimiento, **un modelo de aprendizaje automático (árboles, redes) se sobreajustaría**: no se recomienda.

## 2. Qué se puede predecir y qué tan bien (resultados de las pruebas)
| Qué | Resultado | Lectura |
|---|---|---|
| **Cuándo empieza la cosecha** de un bloque, conociendo su poda | Inicio real − (poda + formación de Tiempos): mediana 0 semanas, error medio 0,9 (25/26) y 1,4 (26/27); el 94 % y 86 % dentro de ±2 semanas | **Ya está resuelto**: la lógica actual del dashboard funciona |
| **Forma semanal** (en qué semana cae cada kg), con el inicio conocido y una plantilla por variedad | 35,8 % de los kg caen en otra semana | Es el segundo error grande; mejora poco con más historia |
| **Rendimiento antes de la campaña** (kg por bloque): persistencia del año anterior, variedad × edad o mezcla | Error ponderado de 44 a 47 % por bloque en las tres formas, con sesgo de −17 % (subestiman: la finca madura); 2023 se sobreestimó en 50 % | Con lo que hay, **no se puede mejorar el presupuesto de rendimiento con un modelo**: el efecto del año (clima) manda |
| **Efecto del año** | El rendimiento por planta de toda la finca cambia de un año a otro: 2022 = 2,45 kg/planta, 2023 = 1,56 (−36 %), 2025 = 2,82 | No se explica con el historial; el «tipo de año» (Niño/Niña) no separa los años de forma clara con solo 4 casos |
| **Corrección dentro de la campaña** (lo que más sirve) | Ver §3 | Baja el error del total de 22 % a 13 % |

## 3. Lo que sí funciona: reproyección dentro de la campaña
Idea: no adivinar el rendimiento del año, **leerlo de lo que ya se cosechó**. Con el avance de cada bloque se corrige el resto de la campaña.
1. Para cada bloque ya iniciado: `acumulado a la fecha ÷ % que la variedad lleva cosechado a esa altura` (el % sale de las campañas anteriores, **alineado al inicio del propio bloque**, no al calendario: alinear por calendario da errores de 100 % o más porque la fecha de inicio cambia hasta 7 semanas entre años).
2. **Mezcla con lo que se esperaba:** `total estimado = ya cosechado + lo que falta × (kg/planta del año anterior × plantas)`.
3. **Efecto del año:** se calcula una sola cifra para toda la finca, `real a la fecha ÷ esperado a la fecha`, y se aplica a lo que falta.

Prueba (ACP, corte en la semana 38, por campaña):
| Campaña | Real (t) | Error con la mezcla simple | Error con el efecto del año |
|---|---|---|---|
| 2021 | 10.409 | −12 % | +38 % |
| 2022 | 17.858 | −17 % | −1 % |
| 2023 | 12.982 | +35 % | −7 % |
| 2024 | 14.209 | −25 % | −19 % |
| 2025 | 22.099 | −22 % | −1 % |
| **Error medio absoluto** | | **22 %** | **13 %** |

Los dos peores casos son campañas con muy poco avance a esa fecha (2021: 29 % cosechado; 2024: 9 %), donde cualquier método falla; con más avance el error baja.

**Aplicado hoy a 26/27 (24 bloques de ACP con dato del año anterior, 6.251 t cosechadas al corte):** factor del año = 0,70 (se cosecha un 30 % menos de lo que daba el rendimiento de 2025); total estimado ≈ **15.900 t**, contra 20.000 t con la mezcla simple y 22.700 t si se hubiera mantenido el rendimiento de 2025. Es coherente con la proyección de septiembre (ACP 16.620 t) y contradice el presupuesto de agosto (ACP 24.700 t). Cifra de orientación, no de entrega: solo cubre esos 24 bloques y el error esperado es de ±13 a 22 %.

## 4. Recomendación
1. **No** meter aprendizaje automático. Con este historial no mejora y no se podría explicar.
2. **Implementar la reproyección dentro de la campaña (§3)**, que es explicable, usa solo datos que ya se cargan (histórico del BI, plantas y presupuesto) y se prueba hacia atrás como arriba. Detalles de diseño:
   - Por bloque y variedad, con el % acumulado de la variedad alineado al inicio del bloque; para bloques que aún no empiezan, mantener el presupuesto con su inicio de poda + formación.
   - Un factor del año para toda la finca (y, si hay datos, uno por breeder o por condición), acotado entre 0,3 y 3, que se recalcula cada semana.
   - **Mostrar siempre una banda**, no una cifra sola: ±13 % con avance suficiente y ±20 a 25 % con poco avance, según el error de las pruebas.
   - Mostrarlo como un escenario más («Reproyección») al lado del Presupuesto, sin tocarlo.
3. **Mejorar la forma semanal** (el 36 % que cae en otra semana) con curvas de ejecución reales por bloque cuando existan, como ya se hizo con la proyección de septiembre.
4. **Datos que habría que conseguir para predecir mejor antes de la campaña:** clima de la finca (temperatura y horas de frío por semana), semana real de poda por bloque de años anteriores, y el BI de QALI. Sin esas variables el rendimiento del año no es predecible.

## 5. Límites de estas pruebas
- Solo ACP; QALI no tiene histórico en el BI.
- Pocas campañas: un solo año raro (2023) mueve mucho los promedios.
- El corte de la semana 38 se tomó igual en todas las campañas; la fecha de inicio cambia mucho entre años, por eso el avance a ese corte varía de 9 % a 59 %.
- Los 24 bloques de 26/27 son los que tenían el rendimiento de 2025 para compararse.
- No se probó con datos de otro fundo ni con más de un corte por campaña (se podría repetir el análisis cada semana).

## 6. Ampliación: los datos que ya están en el Excel de presupuesto (revisión del mismo día)
Las pruebas de arriba usan solo el histórico del BI, y ahí el efecto del año no se puede explicar. El Excel del presupuesto (`1.- F-PYA.001 … V4` y `8.- F-PYA.001 … Setiembre`) trae justo las variables que faltan:
| Hoja | Qué trae | Para qué sirve |
|---|---|---|
| **Fenología** | Por módulo y variedad: brotes productivos por planta (2025 y 2026), yemas por brote, flor por yema, peso de baya, % aprovechable, kg/planta resultante, proyección del presupuesto, % de cumplimiento y estado (inducción, floración…) | **Predecir el rendimiento del año** antes y durante la campaña |
| **Conteo** | Por turno: ha, plantas, plantas/ha, fecha de siembra, edad, condición, vivero, kg/planta, peso de fruta, órganos por planta, **plantas buenas / regulares / malas / muertas** y kg/planta de cada clase | Rendimiento ponderado por calidad de planta y pérdida de plantas |
| **Censo Plantas** | ha y plantas por módulo de 2016 a 2026 | Historia de las plantas vivas (no solo las del presupuesto) |
| **Calibres** | Peso de fruta y distribución de calibres por semana, variedad y condición (2026) | Tamaño de fruta y mezcla comercial |
| **Histórico Cosecha** | Por bloque y campaña: poda, semana de campaña, condición, kg, t/ha, kg/planta, con los años de fenómeno Niño/Niña marcados | Historial con la poda real de cada año |
| **matriz / Curvas y Matrices** | Factor por semana de poda y tipo de año; curvas por variedad, sector y semana de poda | Ya se usan en el dashboard |

**Prueba con Fenología (2025, ya cerrada):** kg/planta = brotes × yemas × flor × peso × % aprovechable. Con los componentes medidos antes de la cosecha se estimó el rendimiento de 9 módulos-variedad y se comparó con lo cosechado:
- Correlación con lo real: **0,85**; error ponderado **18 %**; sobrestima en una mediana de 11 %.
- La «Proyección» del presupuesto para esos mismos módulos: correlación **0,44** y error **39 %**.
Es una muestra chica (9 casos, un solo año) y no basta para prometer nada, pero es la única señal con la que el efecto del año deja de ser una incógnita. Para 26/27 la hoja trae los mismos componentes con los brotes de 2026.

**Recomendación con estos datos (de más a menos valor):**
1. **Capa de rendimiento por componentes de fruta** (Fenología): estimar kg/planta por bloque con los componentes de cada medición, calibrado por variedad con un factor `real ÷ estimado` (hoy ≈ 0,9) que se aprende campaña a campaña y se contrae hacia 1 cuando hay pocos datos. Es un modelo explicable, no una caja negra.
2. **Capa de plantas:** kg = Σ (plantas de cada clase × kg/planta de esa clase) con el Conteo, y plantas vivas del Censo en vez de las plantas del presupuesto.
3. **Capa de calendario:** inicio = poda real + formación (ya funciona con ±1 semana); forma semanal con las curvas de ejecución reales cuando existan.
4. **Capa de corrección en la campaña:** la reproyección de §3, combinando el estimado por componentes (lo que se esperaba) con lo ya cosechado, con más peso a lo cosechado a medida que avanza la campaña (el peso es el % de la curva que ya se cosechó).
5. **Algoritmo:** regresión con contracción (modelo jerárquico por variedad y bloque) y bandas de incertidumbre calibradas con las pruebas hacia atrás; **no** árboles ni redes hasta tener al menos 4 o 5 campañas de componentes por bloque. Se calcula en Python con `pandas` y `numpy` (ya están instalados), sin dependencias nuevas.

**Lo que habría que conseguir o confirmar:**
- **Fenología de campañas anteriores** (2016 a 2024) con la semana de cada medición: hoy solo hay columnas de 2025 y 2026, y sin historia no se puede calibrar bien.
- Qué mide exactamente «Actualizado a la Semana 15» (en qué semana se toma cada componente) y qué es «% Aprovechable» (0,8 en todos los casos: ¿es un supuesto fijo?).
- Las hojas del Excel que «jalan de la BD»: la fuente de esas tablas (en un esquema largo: bloque × campaña × semana) permitiría armar un conjunto de datos único; es el paso que da la base para repetir las pruebas cada semana (ver `archivados/INFORME_BASE_DE_DATOS_LOCAL.md` y `archivados/BOSQUEJO_SQLITE_v2_normalizado.sql`).
- Clima de la finca (temperatura y horas de frío por semana) para explicar los brotes y la floración del año siguiente.
