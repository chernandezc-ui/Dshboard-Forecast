# Origen de cada dato (para armar el archivo único y automatizar la carga)

Hecho el 12/10/2026. Sirve para **consultar con quien genera cada dato** antes de armar la plantilla `Datos_Dashboard.xlsx`. Lo que está en las columnas «Hoy» sale de los archivos y del código de este proyecto (verificado); lo demás está en blanco o marcado **por confirmar**: no lo supongo.

Cómo usarlo: llena las tres últimas columnas de la tabla 1 y contesta las preguntas de la sección 2. Con eso se puede definir qué hoja del archivo único se alimenta de qué sistema, quién la entrega y cada cuánto.

## 1. Los datos, de un vistazo

| # | Dato | Hoy está en | Qué alimenta en el dashboard | Quién lo genera | De qué sistema o archivo | Cada cuánto |
|---|---|---|---|---|---|---|
| 1 | Presupuesto por bloque y campaña | `automatización del forecast.xlsx`, hoja `Programacion` (tabla `Tabla4`, 355 filas) | Escenarios, Gantt, Wish List, Histórico (campañas 25/26 en adelante), la Base 26/27 | | | |
| 2 | Curva de cosecha por variedad y semana de poda | mismo archivo, hoja `Curva_Proyectada` (`Tabla6`, 6.295 filas) | La forma semanal de la cosecha de cada bloque | | | |
| 3 | Tiempos de formación y cosecha | mismo archivo, hoja `Tiempos` (`Tabla2`, 220 filas) | Cuándo empieza y cuánto dura la cosecha de cada bloque | | | |
| 4 | Wish List (demanda comercial) | mismo archivo, hoja `Wish List` (sin tabla, 89 filas) | Línea del wish, cobertura y faltante en «Escenarios y Wish List» | | | |
| 5 | Histórico de cosecha | `BI_Cosecha2.csv` (12,5 MB, 168.269 registros por día y válvula) | Campañas 16/17 a 24/25 del Histórico, curvas históricas, «Otros bloques», TOTAL finca | | | |
| 6 | Fechas de siembra | `Fechas_Siembra.xlsx` (50 filas) | La Edad de cada campaña en el Histórico | | | |
| 7 | Matriz de poda | `Matriz de poda.xlsx` (300 filas); también dentro del Excel maestro, hoja `Curvas y Matrices`, tabla `Tabla5` | Cuánto cambian los kg al mover la semana de poda | | | |
| 8 | Precios USD/kg | Se digitan en la app (se guardan en el navegador) | Ingreso y precio medio de escenarios y Wish List | | | |
| 9 | Ingeniero de cada módulo | **Dentro del código** (`MODULE_ENGINEER`, `app.js`) | Filtro y agrupación «Ingeniero» | | | |
| 10 | Parámetros fijos | **Dentro del código** (ver sección 3) | Rótulo de campaña, fenómenos climáticos, tipo de año de la matriz | | | |
| 11 | Control de totales | No existe todavía | Comparar lo leído con lo oficial (Base 26/27 = 27.424.008 kg) | | | |

## 2. Qué columnas usa el dashboard y qué preguntar

### 1. Programacion (presupuesto)
- **Columnas que lee:** Campaña (viene como «Camp. 25/26»), Fundo, Mód, Variedad, Condición, ha, Plantas, t (toneladas; el dashboard usa kg = t × 1000), Poda (semana), Licenciatario STD. **Opcionales que hoy no vienen:** Sector y Poda fin.
- **Reglas:** una fila por Fundo + Módulo + Variedad + Condición + Campaña. Si un bloque trae más de una poda o más de un sector, el dashboard avisa y elige la de más kg.
- **Preguntar:**
  - ¿Es una salida del Excel maestro (`F-PYA.001`) o de otro sistema? ¿Quién la actualiza y con qué versión del presupuesto?
  - ¿De dónde salen ha, Plantas y t (proyección agronómica)? ¿Cambian durante la campaña?
  - ¿Se puede agregar la columna Sector? ¿Y Poda fin, para podas en dos tramos?
  - **Diferencia por aclarar:** el nombre del Excel maestro dice «29,370 t» y la Base del dashboard (del forecast) es 27.424 t. ¿Son versiones distintas? ¿Cuál es la cifra oficial?

### 2. Curva_Proyectada
- **Columnas:** Variedad, Curva (fracción de la cosecha de esa semana), Item (semana de la curva), Sem_Poda, Fundo; opcional Sector.
- **Preguntar:** ¿quién la calcula (en `Curvas de Produccion Organizadas.xlsx` hay una columna «Origen: Interpolado»)? ¿Cuándo se recalcula? ¿Hay curvas por Sector en uso?

### 3. Tiempos
- **Columnas:** Fundo, Variedad, Sem_Poda, Semanas_de_Formación, Semanas_de_Cosecha (también trae Semana_Campaña, que el dashboard no usa).
- **Preguntar:** ¿de dónde salen las semanas de formación y de cosecha? ¿Quién las valida?

### 4. Wish List
- **Estructura:** filas por Año × Condición × Licenciatario, con Aporte_Licenciatario y una columna por semana (17 en adelante).
- **Preguntar:** ¿quién lo entrega (comercial)? ¿En qué unidad está? ¿Cada cuánto cambia? ¿Es opcional en cada actualización?

### 5. Histórico de cosecha
- **Columnas del BI actual:** Campaña (año de inicio, ej. 2016), Fecha, Semana, Sector, Módulo, Turno, Válvula, Variedad, Kg Total, Área, Plantas, SemCal, Semana Cosecha. **No trae Empresa ni Condición ni Licenciatario.**
- **Formato resumido propuesto:** Empresa, Campaña, Módulo, Variedad, Condición, Licenciatario, Sector, Semana, Kg, Ha_Productivas, Plantas_Productivas (probado: 8.155 filas, 0,4 MB, mismos resultados que el BI original).
- **Preguntar:**
  - ¿De qué sistema sale el BI? ¿Cada cuánto se actualiza y hasta qué fecha llega la campaña en curso (26/27 es parcial)?
  - ¿Existe historia de Qali? Hoy todo se asume ACP.
  - ¿Se puede sacar Condición y Licenciatario por bloque? Sin ellos, 5 bloques cambian de condición entre campañas y no se sabe a cuál pertenece la historia vieja.
  - Área y Plantas por válvula: ¿son las de esa campaña o las de hoy? (Se usa la última medida de cada válvula.)
  - ¿El Kg Total incluye descarte o solo exportable?
  - ¿La Semana es la ISO real del calendario?

### 6. Fechas de siembra
- **Columnas:** Fundo, Módulo, Variedad, Siembra (fecha). Si un módulo-variedad se repite, se usa la primera.
- **Preguntar:** ¿de dónde salen? ¿Hay replantes o siembras parciales en un mismo módulo y variedad (más de una fecha)? ¿Quién la actualiza?

### 7. Matriz de poda
- **Columnas:** Variedad, Semana, Año Frío, Año Neutral, Año Caliente (factor de rendimiento de cada semana de poda; el dashboard usa **Año Neutral**).
- **Preguntar:** ¿quién define los factores (agronomía)? ¿Cada cuánto se revisan? ¿Qué tipo de año se espera para 26/27 y quién lo decide?

### 8. Precios
- **Forma:** USD/kg por semana (1–52) y condición (Convencional, Orgánico); hoy son únicos, no por campaña.
- **Preguntar:** ¿quién los define (comercial)? ¿Cambian por campaña? ¿Cada cuánto? ¿Deben ir en el archivo o los sigue digitando cada persona?

### 9. Ingeniero de cada módulo
- **Hoy en el código:** módulos 1–3 Ing. Junior Ramos; 4–7 y 12 Ing. Javier Callirgos; 8, 9 y 11 Ing. Giselle Tixe; 10, 13 y 14 Ing. Tomas Liza. Los submódulos (9.1, 13.2…) heredan el del número entero. Módulos 15–20, I+D y Q1–Q5 de Qali quedan «Sin ingeniero asignado».
- **Preguntar:** ¿quién mantiene esta asignación? ¿Hay un maestro (RR. HH. / campo)? ¿Quién corresponde a los módulos sin asignar? Conviene pasarlo a una hoja `Ingenieros` para no editar el código cada vez.

### 10. Control de totales
- **Idea:** hoja `Control` con los kg esperados por campaña y la fecha de corte; el dashboard avisa si lo leído no coincide.
- **Preguntar:** ¿cuál es la fuente de la cifra oficial por campaña y quién la valida?

## 3. Parámetros que hoy están fijos en el código
| Parámetro | Valor hoy | Dónde |
|---|---|---|
| Inicio de la campaña para el rótulo | Abril | `CAMPAIGN_START_MONTH` (`app.js`) |
| Inicio de campaña para la Edad | 1 de mayo | `CAMPAIGN_START_MD` (`app.js`) |
| Fenómenos climáticos por campaña | 17/18 Niño · 20/21 Niña · 23/24 Niño · 24/25 Niño (las cuatro marcas de la fila «FENÓMENO» de «Histórico Cosecha» del Excel de presupuesto) | `FENOMENO` (`app.js`) |
| Tipo de año de la matriz de poda | Neutral por defecto (`PODA_YEAR_TYPE`, `matrizPoda.js`); cada campaña se rotula en el Editor de Ajustes (frío / neutral / caliente) y se guarda en el navegador | `PODA_YEAR_TYPE`, `podaYearIdx` (`matrizPoda.js`) |
| Cascada de 3 niveles de kg/planta | Pausada | `YIELD_FALLBACK_ENABLED` (`yieldFallback.js`) |

**Pregunta:** ¿el 1 de abril o el 1 de mayo es el inicio real de campaña? Hoy la etiqueta usa abril y la Edad usa mayo.

## 4. Qué se hace con las respuestas
1. Cada hoja del archivo único se asocia a su sistema, su dueño y su frecuencia (tabla 1).
2. Se define la plantilla `Datos_Dashboard.xlsx` con las hojas de la sección 2 (más `Ingenieros` y `Parametros` si se decide sacarlos del código).
3. Se amplía el lector del archivo combinado y se prueba cargando solo ese archivo contra las cifras de referencia de `PROXIMOS_AVANCES.md`.
