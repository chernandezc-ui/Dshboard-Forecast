# Fallos y auditoría del forecast

Fecha: 16/10/2026. Proyecto: Dashboard Presupuesto Arándano Evergreen V6.

> Este documento conserva el diagnóstico anterior a los cambios. La revisión posterior, con el estado actualizado de las correcciones y los desfases restantes, está en [VERIFICACION_CAMBIOS_Y_DESFASES_2026-10-16.md](VERIFICACION_CAMBIOS_Y_DESFASES_2026-10-16.md).

## Alcance

Revisión del código y de los archivos locales. No se han modificado el simulador ni los Excel. Se distingue un fallo reproducible de una limitación del modelo y de una decisión de negocio. La comprobación previa del motor utilizó las tablas extraídas del Excel y las funciones JavaScript reales, sin comprobar visualmente la interfaz.

## 1. Fallo confirmado: rendimiento digitado sobre un bloque con cero kg

- Código: `escenario.js`, función `curveForRow`.
- La fórmula utiliza un multiplicador sobre la curva semanal base. Una curva compuesta por ceros sigue dando cero aunque se digite un rendimiento positivo.
- Caso real: Qali, campaña 25/26, módulo Q3, Sekoya Pop, Convencional. Tiene 341.774,09 plantas y cero kg de forecast.
- A 2 kg/planta, el volumen objetivo sería 683.548,18 kg. El mecanismo actual no genera ese volumen.
- También se reprodujo con un caso controlado de 100 plantas y 2 kg/planta: resultado esperado por volumen 200 kg; resultado del motor 0 kg.
- Una corrección necesita definir una distribución temporal válida para el bloque sin producción, además de calcular el volumen.

## 2. Diferencia de fuentes dentro de Histórico

- `productivityRows()` y las tarjetas de `renderHistoryKpis()` leen el forecast (`DATA.histProductivity`).
- La matriz utiliza también `historyBlockRows()` para campañas que el forecast no contiene.
- Cuando una campaña está en ambos archivos, la matriz prioriza el forecast; no lo sustituye por la ejecución del CSV.
- Ejemplo comparable: ACP 25/26 contiene 24.527.785,99 kg en el forecast y 24.529.779,72 kg en BI_Cosecha2.csv. La diferencia es 1.993,74 kg.
- Es una regla actual del modelo. Puede producir confusión y tarjetas sin datos para campañas que solo existen en el histórico. No se ha cambiado esa regla.

## 3. Limitaciones y dependencias relevantes

### 3.1 Escenarios dependientes de supuestos globales

El JSON de un escenario exporta los ajustes por bloque y sus metadatos. No incluye copias del forecast, matriz de poda, curvas propias, precios ni tipos de año por campaña. Un mismo escenario puede recalcularse distinto si cambian esos componentes. No es una instantánea autónoma de todo el proyecto.

### 3.2 Podas mixtas simplificadas

`buildFromProgramacion()` agrupa por Empresa + Campaña + Módulo + Variedad + Condición. Conserva los tramos para el Gantt, pero calcula la cosecha de todo el bloque con la semana de poda que concentra más kg. Hay dos avisos de este tipo en Sekoya Pop de Qali 26/27. Una conciliación semanal debe revisar esta simplificación.

### 3.3 Sustitución de referencias de poda

Si faltan tiempos o curvas de la semana exacta, se toma una semana cercana y, si hace falta, una referencia lejana de la misma variedad y fundo. En los datos actuales, Sekoya Pop de Qali con poda 21 usa una referencia de semana 10. El cuadre anual de kg no valida por sí solo la distribución agronómica resultante.

### 3.4 Precios compartidos entre campañas

Existe una tabla de 52 precios por condición, sin dimensión de campaña. Al comparar varias campañas se aplica la misma tabla. Es un supuesto actual, no una serie histórica de precios por temporada.

### 3.5 Persistencia en el navegador

El histórico sí se guarda actualmente, junto con el presupuesto y otros componentes, en `localStorage`. Puede perderse al limpiar los datos del navegador y un guardado puede fallar por capacidad. Las tres bases SQLite locales pasaron la comprobación de integridad, pero el dashboard principal no las utiliza.

### 3.6 Lectura de resultados guardados de Excel

El importador consume los resultados almacenados en XML, sin recalcular las fórmulas del libro. Se debe distinguir una fórmula de su último resultado guardado. El importador de forecast exige las hojas y tablas del archivo normalizado.

### 3.7 Fechas de referencia diferentes

La etiqueta de campaña cambia en abril (`CAMPAIGN_START_MONTH`), mientras la edad de las plantas se calcula al 1 de mayo (`CAMPAIGN_START_MD`). Es una diferencia de criterios pendiente de confirmar, no una pérdida de kg demostrada.

## 4. Documentación desactualizada

El índice del 07/10 describe comportamientos anteriores: el histórico ya se persiste; Escenarios y Wish List comparten pantalla; la estimación heredada de kg/planta está desactivada; existe selector de tipo de año por campaña; y la carpeta `prueba_viabilidad` sí está presente. La auditoría del Excel F-PYA original corresponde a otra fuente y no demuestra por sí sola el cuadre del forecast actual.

## 5. Verificación previa realizada

- Sintaxis válida de 17 archivos JavaScript principales.
- Forecast: 355 registros de Programacion, agrupados en 349 bloques por campaña; nueve campañas entre 25/26 y 33/34.
- Base 26/27: 27.424.008,24 kg. Sin ajustes, la distribución del escenario coincide con la base.
- 18.096 combinaciones de bloque productivo y semana de poda sin matriz, sin pérdida relevante de volumen dentro de la tolerancia comprobada.
- Mayor diferencia de conciliación semanal por bloque del forecast cargado: inferior a 0,002 kg.
- Histórico: 168.269 registros de datos, 8.155 registros semanales y 359 registros de productividad.
- No se realizó validación visual, arrastre manual ni apertura de exportaciones en Excel real.

## 6. Investigación solicitada: Sekoya Pop, Sekoya Beauty y Biloxi

Fuentes a conciliar:

1. `automatización del forecast.xlsx`.
2. `2026.08.13 Forecast vs Wish List 2025-2033 (Dop. + Dco)_(Base) +(Qali 187).xlsx`.
3. Cálculo base del simulador, sin ajustes ni curvas externas.

### 6.1 Resultado principal

**El descuadre semanal está confirmado y explicado. Los kg anuales de Sekoya Pop, Sekoya Beauty y Biloxi coinciden entre Programacion, el motor base, BD_ARA y el resumen Forecast Arándano. Lo que no coincide es el origen de la distribución semanal y, en varios bloques futuros, el inicio de cosecha.**

Además, **Hoja1 no usa necesariamente los mismos volúmenes que BD_ARA**: calcula toneladas mediante hectáreas y rendimientos específicos. Si la comparación se hizo contra esa hoja, también puede haber diferencias anuales.

La comprobación anterior de conservación de kg no demostraba fidelidad semanal al libro de referencia. Esta auditoría sí compara las semanas de ambos libros, alineadas por número de semana y convertidas a kg.

### 6.2 Alcance y metodología de conciliación

- Se inspeccionaron los valores guardados y las fórmulas XML de los dos libros, sin abrirlos ni recalcularlos en Excel.
- Se extrajeron las tres tablas del archivo normalizado y se ejecutó `buildFromProgramacion()` del código actual, con sus dependencias reales, para obtener la curva base de cada bloque.
- El motor se evaluó sin ajustes, sin curvas externas y sin matriz de poda, para aislar la fidelidad del presupuesto base.
- Se emparejó por Empresa + Campaña + Módulo + Variedad + Condición. Se normalizó la escritura de Empresa para ACP/Qali.
- Se sumaron los registros originales que pertenecían al mismo bloque, sin duplicar el total de un grupo.
- Los valores semanales de BD_ARA están en toneladas: se multiplicaron por 1.000 antes de compararlos con el motor.
- Se alineó la ventana original Sem 17 → Sem 52 → Sem 1 → Sem 17 con las 52 posiciones del simulador. Las columnas repetidas de semana se acumularon; no se comparó simplemente la ues por campaposición izquierda/derecha de las columnas.
- Se revisaron **122 bloqña** de las tres variedades en las nueve campañas. Sus volúmenes anuales coinciden con BD_ARA, con tolerancia de 0,01 kg. También coincide el total anual por empresa, campaña y variedad con Forecast Arándano.
- **101 de esos 122 bloques presentan alguna diferencia semanal superior a 0,01 kg.** No son diferencias explicables por el redondeo de pantalla.

| Campaña | Bloques de las tres variedades | Bloques con diferencia semanal |
|---|---:|---:|
| 25/26 | 14 | 12 |
| 26/27 | 14 | 14 |
| 27/28 | 15 | 12 |
| 28/29 | 15 | 11 |
| 29/30 | 15 | 11 |
| 30/31 | 13 | 11 |
| 31/32 | 12 | 10 |
| 32/33 | 12 | 10 |
| 33/34 | 12 | 10 |
| **Total** | **122** | **101** |

### 6.3 Causa A: la hoja Curvas en ejecución existe, pero el importador la ignora

El archivo `automatización del forecast.xlsx` incluye **Curvas en ejecución**, rango usado A1:BB76:

- Encabezados: Año, Módulo, Variedad y las semanas calendario.
- 75 registros correspondientes a los años 25 y 26.
- Los porcentajes están definidos por módulo, variedad y año. Son una fuente diferente de Curva_Proyectada, cuyas claves son fundo, variedad, semana de poda y semana relativa.

`buildBudgetFromEntries()` en `app.js` lee Programacion, Curva_Proyectada, Tiempos y opcionalmente Wish List. **No lee Curvas en ejecución.**

El Excel de referencia utiliza porcentajes específicos de campaña y módulo en estas campañas. Ejemplos de sus fórmulas:

- `BD_ARA!T125`: toneladas del bloque multiplicadas por un AVERAGEIFS sobre T610:T681, filtrado por variedad y módulo.
- `BD_ARA!T133`: el mismo patrón para Biloxi del módulo 8.
- `BD_ARA!T144`: el mismo patrón para Sekoya Beauty del módulo 11.2.

Las matrices correspondientes están en las filas 610, 618 y 629. Sus valores se encuentran también en Curvas en ejecución, filas 37, 45 y 55, respectivamente.

El simulador reconstruye en cambio la cosecha de esos bloques con la curva proyectada y la formación. Por eso el total anual cuadra, pero las semanas cambian mucho.

#### Evidencia concreta de la campaña 26/27, ACP

| Variedad y módulo | Semana | Referencia original (kg) | Simulador actual (kg) | Diferencia simulador − original (kg) |
|---|---:|---:|---:|---:|
| Sekoya Pop, M1 | 32 | 32.000,00 | 91.108,91 | +59.108,91 |
| Biloxi, M8 | 38 | 52.587,66 | 249.407,19 | +196.819,53 |
| Sekoya Beauty, M11.2 | 30 | 84.515,19 | 3.028,18 | −81.487,01 |

Localizadores de evidencia:

| Caso | Celda original, en toneladas | Porcentaje en automatización |
|---|---|---|
| Sekoya Pop M1, semana 32 | BD_ARA!AI125 = 32 | Curvas en ejecución!S37 = 3,0227513044588794 % |
| Biloxi M8, semana 38 | BD_ARA!AO133 = 52,5876595664 | Curvas en ejecución!Y45 = 2,7237769728386105 % |
| Sekoya Beauty M11.2, semana 30 | BD_ARA!AG144 = 84,51518800000002 | Curvas en ejecución!Q55 = 11,674392436353191 % |

Porcentajes que aplica el motor actual en esas mismas semanas: 8,6062363 %, 12,9180415 % y 0,41829393349797533 %, respectivamente. **No son los porcentajes base que utiliza el Excel original para esos bloques.**

#### Prueba de causalidad

En una comprobación aislada, se multiplicó el kg de cada bloque por su curva de Curvas en ejecución. No se cambió el código de la aplicación.

- Los **14 bloques de las tres variedades en 26/27**, incluyendo ACP y Qali, concilian todas sus semanas con el Excel original. La mayor diferencia residual fue menor que 0,000000001 kg.
- Los **12 bloques de ACP de las tres variedades en 25/26** también concilian con esa fuente, con la misma precisión.
- Existe una excepción que impide aplicar la hoja a ciegas a todos los registros: Qali Q2 Sekoya Pop 25/26. El original usa Tabla6 en su fila 383, no la matriz de ejecución; el motor actual ya coincide con esa fila. La curva de ejecución de la fila 33 produciría una diferencia máxima semanal de 3.787,85 kg.
- Qali Q3 25/26 tiene cero kg; su comparación semanal es cero independientemente de la curva.

**Conclusión de esta causa:** faltó trasladar al importador la selección de la fuente de curva por bloque y campaña. La información principal para 26/27 ya está dentro del archivo de automatización.

### 6.4 Causa B: la formación de Sekoya Pop no es la misma en ambos archivos

Para ACP, Tiempos del archivo normalizado utiliza **23 semanas de formación para Sekoya Pop**. El original utiliza **24** en Transición_Curvas.

- Automatización: `Tiempos!A135:D135` identifica ACP, Sekoya Pop, poda 2 y formación 23.
- Original: `BD_ARA!T549:U549` contiene Sekoya Pop y transición 24.
- Original: `BD_ARA!P157` consulta Transición_Curvas y devuelve 24.
- Original: `BD_ARA!N157` = 2 y `Q157` = 26 para Sekoya Pop M1 27/28.
- Motor: poda 2 + formación 23 = inicio 25.

El simulador adelanta una semana ese bloque. Esta discrepancia de formación aparece en **53 bloques futuros de Sekoya Pop de ACP** entre 27/28 y 33/34.

En Qali también hay diferencias: la automatización utiliza 24 en varios casos, mientras el original trae 22 o 23. En los registros futuros revisados se encontraron 20 filas originales con 22 frente a 24 y cuatro con 23 frente a 24. Estas cantidades son filas originales, no necesariamente bloques únicos, porque un bloque puede venir dividido.

Esto es una inconsistencia de los supuestos entre fuentes. La auditoría demuestra qué valor reproduce el libro de referencia; no determina de forma independiente qué duración es la agronómicamente correcta.

### 6.5 Causa C: inicios de cosecha explícitos que el archivo normalizado no conserva

Aunque se igualaran las semanas de formación, dos bloques futuros no se reproducen usando exclusivamente Poda + Formación:

| Bloque 27/28 | Poda | Formación original | Suma esperada | Inicio guardado en el original |
|---|---:|---:|---:|---:|
| ACP M8 Biloxi | 2 | 23 | 25 | **24**, BD_ARA!Q165 |
| ACP M9.1 Sekoya Pop | 1 | 24 | 25 | **28**, BD_ARA!Q166 |

Q165 y Q166 contienen valores explícitos, sin fórmula. Sus distribuciones semanales utilizan esos inicios. No se puede afirmar que sean errores agronómicos: pueden ser ajustes deliberados. Lo confirmado es que **el simulador no conserva ese ajuste de origen** y calcula otro inicio.

### 6.6 Causa D: Qali Q2 usa una familia de curvas diferente en tres campañas

Para Sekoya Pop Orgánico de Qali Q2 en 27/28, 28/29 y 29/30, el original no usa Tabla6 como la mayor parte de las proyecciones.

- Filas 399–400, 407–408 y 415–416 de BD_ARA.
- La fórmula semanal utiliza `VLOOKUP(..., Transición_Curvas[], ...)` y selecciona la columna Sem relativa.
- El simulador utiliza Curva_Proyectada por fundo y semana de poda.

Por eso corregir solamente el inicio de cosecha no elimina todo el descuadre de esos tres bloques. Hay que conservar también la familia de curva utilizada por el original.

#### Prueba conjunta para las campañas futuras

Se reprodujeron de forma aislada las reglas de los registros originales: su inicio de cosecha y, según la fórmula de cada fila, Tabla6 o Transición_Curvas. Se respetaron los registros separados antes de agregarlos.

**Los 94 bloques futuros de las tres variedades, entre 27/28 y 33/34, conciliaron todas sus semanas**, con diferencia máxima residual de aproximadamente 0,0000000000582 kg.

Esto explica también los 75 bloques futuros que discrepaban en el motor actual. Las comprobaciones se hicieron sobre los resultados guardados de los archivos, sin aplicar cambios al simulador.

### 6.7 Los porcentajes de Curva_Proyectada no están corruptos respecto de Tabla6

Se compararon los **6.295 registros**, campo por campo, con las filas 540–6834 de Tabla6 en BD_ARA:

- Variedad.
- Curva.
- Item / Sem Cosecha.
- Sector.
- Sem_Poda / Sem Poda.
- Fundo.

**Resultado: cero diferencias.** No se encontró una alteración general de los porcentajes al copiar esa tabla. El problema es utilizar esa fuente en bloques donde el Excel aplica otra curva, otra formación o un inicio ajustado.

### 6.8 Si se compara contra Hoja1, también difieren los supuestos anuales

Hoja1 tiene cálculos de hectáreas × t/ha, con supuestos propios. No es una copia idéntica del detalle BD_ARA.

Ejemplos de 26/27, ACP, en toneladas:

| Grupo | BD_ARA / Forecast Arándano / simulador | Hoja1 | Diferencia Hoja1 − detalle |
|---|---:|---:|---:|
| Sekoya Pop + Sekoya Beauty | 7.720,4160902 | 8.682,928 | +962,5119098 |
| Biloxi | 2.492,140736 | 2.152,5 | −339,640736 |

La procedencia de los valores de Hoja1 es explícita:

- `O7 = M7 × N7 = 208,7 ha × 25,7 t/ha = 5.363,59 t`.
- `O12 = M12 × N12 = 125,4 ha × 26,47 t/ha = 3.319,338 t`.
- `O5 = O7 + O12 = 8.682,928 t`, para Sekoya Pop & Beauty.
- `O72 = M72 × N72 = 172,2 ha × 12,5 t/ha = 2.152,5 t`, para Biloxi.
- `O65 = O67 + O72 = 2.152,5 t`.

Por tanto, si el total se compara contra Hoja1, la afirmación «son los mismos datos» no se cumple para estos supuestos. No se cambió ninguna cifra de esa hoja ni se declaró cuál debe prevalecer.

### 6.9 Qué quedó descartado como causa principal

- Conversión general incorrecta de toneladas a kg en las tres variedades: los volúmenes anuales coinciden.
- Redondeo de pantalla: hay diferencias de decenas o cientos de miles de kg en algunas semanas.
- Alteración de la tabla de porcentajes proyectados: los 6.295 registros coinciden con Tabla6.
- Efecto de la matriz de poda o de un escenario guardado: el descuadre se reprodujo en la base limpia, sin esos componentes.
- Simple desplazamiento de columnas por la ventana de campaña: se alinearon las semanas antes de medir las diferencias.

### 6.10 Corrección propuesta, todavía no aplicada

El cambio debería conservar **la base semanal de origen** y separar esa base del cálculo de una poda modificada.

1. Incorporar al importador la curva de ejecución por año/módulo/variedad cuando corresponda, validando la empresa y la excepción Qali Q2 25/26. No sustituir a ciegas todas las curvas porque exista una fila en esa hoja.
2. Transportar los tiempos e inicios reales del bloque cuando el objetivo es reproducir este Excel: incluir Formación, Inicio Cosecha y origen de curva en la entrada normalizada, con capacidad de conservar ajustes por campaña y módulo.
3. Conservar el caso Transición_Curvas de Qali Q2 en las tres campañas indicadas, o transportar directamente su curva base semanal.
4. Mantener la distribución base mientras no haya un ajuste. Al mover la poda, recalcular el escenario con una regla explícita, mostrando si se usa una proyección diferente de la base.
5. Verificar contra el original los 122 bloques y sus 52 semanas, además de comparar los kg anuales.

**Alternativa más simple para evitar reconstruir todas las excepciones del Excel:** añadir al archivo normalizado una tabla de Base Semanal, con Empresa, Campaña, Módulo, Variedad, Condición, Semana y Kg, extraída de los resultados originales. El simulador la usaría como base exacta; Curva_Proyectada y Tiempos seguirían sirviendo para los cambios de escenario. Esta alternativa es una propuesta, no una implementación realizada.

Cambiar únicamente 23 por 24 en Tiempos no resolvería las curvas de ejecución omitidas, los inicios explícitos, las curvas alternativas ni los supuestos diferentes de Hoja1.

### 6.11 Trazabilidad de los archivos revisados

SHA-256 de las copias examinadas:

- Automatización: `617ff7b5cbb302249272c3ce89ca7f043268409765e46fdf5dfa5071958e3269`.
- Referencia original: `514df033967df71e97a5254ce888ad3a71274469b6606f985ff58bbd8164c4a5`.

La copia `automatización del forecast (1).xlsx` tiene el mismo SHA-256 que `automatización del forecast.xlsx` en esta revisión. Ningún Excel fue modificado.

## 7. Prioridad de atención

| Prioridad | Hallazgo | Clasificación |
|---|---|---|
| Alta | Se omite Curvas en ejecución y se reconstruye una base semanal distinta en 25/26–26/27 | Fallo de fidelidad de importación confirmado |
| Alta | No se conservan formación, inicios explícitos y familia de curva usados por el original | Diferencia confirmada entre modelos y contrato de entrada insuficiente |
| Alta | Un bloque de cero kg no genera volumen al digitar kg/planta positivo | Fallo reproducible del motor |
| Media | Comparar contra Hoja1 mezcla supuestos anuales diferentes | Diferencia de fuente confirmada, no error automático del simulador |
| Media | Tarjetas y matriz de Histórico tienen distinta cobertura de fuentes | Comportamiento confirmado con potencial de confusión |
| Media | Escenarios no contienen todos los supuestos necesarios para reproducirse de forma autónoma | Limitación de persistencia y portabilidad |
| Media | Podas mixtas se reducen a una sola semana para calcular | Simplificación del modelo |
| Media | Persistencia ligada al navegador | Limitación operativa |
| Baja | Documentación anterior describe una versión distinta | Documentación desactualizada |

Estado final de esta revisión: causas identificadas y comprobadas numéricamente; informe creado. **No se han corregido todavía el código ni los libros.**
