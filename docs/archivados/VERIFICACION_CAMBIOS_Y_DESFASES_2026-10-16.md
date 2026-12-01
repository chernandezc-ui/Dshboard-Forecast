# Verificación de cambios y desfases semanales

Fecha: 16/10/2026. Revisión posterior a los cambios del usuario.

## Resultado ejecutivo

Los cambios principales de importación y del bloque con cero kg están implementados y funcionan en las pruebas realizadas. La campaña 26/27 concilia las 52 semanas de los 14 bloques revisados de Sekoya Pop, Sekoya Beauty y Biloxi, incluyendo ACP y Qali.

**No todo quedó resuelto respecto del Excel de referencia.** En las nueve campañas, 46 de los 122 bloques de esas variedades cuadran semanalmente; 76 todavía difieren. Antes de los cambios cuadraban 21 y diferían 101. La mayoría de los desfases restantes responde a diferencias de datos o de fuente de curva que siguen presentes en los Excel.

Se reprodujeron además inconsistencias en la exportación y en el manejo de la semana 53 cuando representa la continuación del ciclo, detalladas abajo. No se modificó el código ni los Excel durante esta verificación.

## 1. Fuentes y versión comprobadas

- Código actual: app v150, escenario v91, wishlist v34, exportaciones v20, calendario v5. Versiones leídas de index.html.
- `BUDGET_PARSER_VERSION = 3`.
- Documento de cambios leído: CAMBIOS_2026-10-16.md.
- Fuente del simulador: automatización del forecast.xlsx.
- Referencia de conciliación: 2026.08.13 Forecast vs Wish List 2025-2033 (Dop. + Dco)_(Base) +(Qali 187).xlsx, hoja BD_ARA.
- Los hashes de ambos Excel siguen siendo los de la auditoría previa. El archivo de automatización guardado en disco no incorporó cambios de datos respecto de esa revisión.
- Programacion sigue teniendo 16 columnas: **no contiene Transición ni Inicio Cosecha**. Por tanto, el soporte nuevo para esas columnas está disponible en el código, pero los ajustes del original no se están proporcionando en el archivo actual.

Hashes SHA-256:

- Automatización: `617ff7b5cbb302249272c3ce89ca7f043268409765e46fdf5dfa5071958e3269`.
- Referencia: `514df033967df71e97a5254ce888ad3a71274469b6606f985ff58bbd8164c4a5`.

El nuevo archivo F-PYA.001 de 27/28 encontrado en la carpeta no sustituye automáticamente estas fuentes: esta conciliación utiliza el Forecast vs Wish List solicitado por el usuario.

## 2. Estado de lo propuesto anteriormente

| Tema | Estado actual | Evidencia |
|---|---|---|
| Leer Curvas en ejecución | Implementado y comprobado | 75 registros leídos, 71 bloques usan curva de ejecución |
| Conservar base mientras no se mueve la poda | Comprobado | Base y escenario sin ajustes tienen valores semanales idénticos |
| Mover una curva de ejecución sin reconstruir su forma | Implementado y comprobado | Las 52 posiciones se desplazan exactamente según el movimiento de poda |
| kg/planta positivo sobre un bloque con cero kg | Corregido y comprobado | Qali Q3 25/26, 2 kg/planta → 683.548,18 kg, también al cambiar la poda |
| Admitir Transición e Inicio Cosecha por bloque | Implementado parcialmente en cuanto a datos reales | Las funciones aceptan las columnas, pero el Excel actual no las trae |
| Migrar lecturas antiguas del presupuesto | Implementado; regla de versión comprobada | Guardados antiguos se reconocen como v2 y la versión actual es v3; no se ejecutó una recarga real del navegador |
| Escenario guardado como base | Implementado; cálculo y referencia comprobados | La base conserva sus ajustes y los nuevos cambios se comparan contra ella |
| Excepción Qali Q2 25/26 | Pendiente para fidelidad al original | Se aplica ejecución aunque la referencia usa Tabla6 |
| Familia Transición_Curvas de Qali Q2 27/28–29/30 | Pendiente | El motor utiliza Curva_Proyectada |
| Tabla Base Semanal exacta | No implementada | Fue una alternativa propuesta; no hay lectura de esa tabla |
| Exportación como captura completa de vista, supuestos e imagen | No implementada | Sigue el reporte de cuatro hojas y gráficos nativos; se detectaron problemas concretos de consistencia |
| Escenario JSON autónomo con datos y supuestos incluidos | No implementado | Sigue exportando ajustes y metadatos |
| Unificación de fuentes de tarjetas y matriz de Histórico | Sin cambio | Las tarjetas usan productivityRows(); la matriz incorpora también histórico |
| SQLite como almacenamiento de la aplicación principal | Sin cambio | Se conserva localStorage; la propuesta SQLite no se ha integrado |
| Precios por campaña | Sin cambio | Una tabla de 52 precios por condición, compartida entre campañas |
| Podas mixtas calculadas por tramo | Sin cambio | Se conserva una poda dominante para el cálculo proyectado |

## 3. Conciliación de Sekoya Pop, Sekoya Beauty y Biloxi

Se compararon las 52 posiciones semanales de cada bloque, emparejando empresa, campaña, módulo, variedad y condición. Se usaron las funciones actuales del motor JavaScript, con los valores de los Excel. Los kg de BD_ARA se convirtieron desde toneladas. Tolerancia para declarar igualdad: 0,01 kg por semana.

| Campaña | Bloques | Exactos | Una semana antes | Una semana después | Otros desfases o curvas diferentes |
|---|---:|---:|---:|---:|---:|
| 25/26 | 14 | 13 | 0 | 0 | 1 |
| 26/27 | 14 | 14 | 0 | 0 | 0 |
| 27/28 | 15 | 3 | 7 | 1 | 4 |
| 28/29 | 15 | 4 | 8 | 2 | 1 |
| 29/30 | 15 | 4 | 8 | 0 | 3 |
| 30/31 | 13 | 2 | 8 | 0 | 3 |
| 31/32 | 12 | 2 | 7 | 0 | 3 |
| 32/33 | 12 | 2 | 7 | 0 | 3 |
| 33/34 | 12 | 2 | 7 | 0 | 3 |
| **Total** | **122** | **46** | **52** | **3** | **21** |

El desplazamiento se verificó comparando los arreglos completos bajo rotación circular, no solo mirando el pico. Un bloque con la misma forma adelantada una semana aparece en «Una semana antes».

### 3.1 Sekoya Pop ACP: formación 23 frente a 24

- Automatización, Tiempos!D135: 23 semanas para ACP/Sekoya Pop/poda 2; la misma regla aparece en las demás podas de esa variedad y empresa.
- Referencia, BD_ARA!U549: 24 semanas en Transición_Curvas.
- **52 bloques futuros de ACP son desplazamientos exactos de una semana hacia antes**, desde 27/28 a 33/34.
- Ejemplo ACP M3 27/28: inicio 20 en el motor frente a 21 en el original; pico 31 frente a 32. El volumen anual coincide.
- Un bloque adicional de Sekoya Pop ACP tiene además un inicio explícito diferente: se detalla en 3.3.

La documentación nueva indica que se decidió conservar el dato del forecast y reportar la diferencia. La verificación confirma ese comportamiento. No es una prueba de que 23 o 24 sea el valor agronómico correcto; confirma que las fuentes siguen siendo distintas.

### 3.2 Biloxi ACP M8 27/28: una semana después

- Poda 2, formación 23: el motor calcula inicio 25.
- BD_ARA!Q165: inicio 24 escrito explícitamente, sin fórmula.
- Resultado: la curva del simulador es la misma forma **una semana después**. Pico 38 en el simulador frente a 37 en el original.
- La diferencia máxima semanal del bloque es 103.905,37 kg. El total anual coincide.
- El importador ya puede recibir Inicio Cosecha, pero Programacion todavía no contiene ese valor.

### 3.3 Sekoya Pop ACP M9.1 27/28: cuatro semanas antes

- Poda 1, formación 23: el motor calcula inicio 24.
- BD_ARA!Q166: inicio explícito 28.
- Resultado: curva **cuatro semanas antes**, no solo una. Pico 34 frente a 38.
- Diferencia máxima semanal: 141.070,68 kg. El volumen anual coincide.

Esto matiza la frase «cada bloque de Sekoya Pop sale una semana antes» de la documentación: ese bloque es una excepción.

### 3.4 Sekoya Pop Qali

- **25/26 Q2:** sigue usando la curva de ejecución. El original usa Tabla6; no es un simple corrimiento de una semana. Diferencia máxima semanal: 3.787,85 kg.
- **27/28–29/30 Q2:** permanecen las diferencias de inicio y de familia de curvas: el original usa Transición_Curvas, el simulador Curva_Proyectada.
- **28/29 Q3 y Q5:** una semana después del original, por formación 24 frente a 23.
- **16 bloques futuros de Qali:** dos semanas después del original, por formación 24 frente a 22.

No se debe corregir toda Sekoya Pop aplicando un desplazamiento fijo de una semana: ACP y Qali tienen causas y sentidos diferentes.

### 3.5 Sekoya Beauty

Los 18 bloques por campaña revisados de Sekoya Beauty coinciden semanalmente con la referencia. La incorporación de las curvas de ejecución resolvió las diferencias de 25/26 y 26/27.

## 4. Comprobación más amplia: todas las variedades

Se contrastaron los 349 bloques del simulador con la tabla original:

- 341 bloques tienen contraparte con la misma clave.
- 237 de esos 341 coinciden en todas sus semanas.
- Dos bloques emparejados tienen diferente volumen anual de entrada: ACP M14 Nueva Variedad 32/33 y 33/34, con diferencias de +30.555,58 kg y +53.472,26 kg respectivamente.
- Ocho bloques del simulador no tienen contraparte: Nueva Variedad M19 de 29/30 a 33/34 y M20 de 31/32 a 33/34.
- Dos bloques de la referencia no están en Programacion: Magica ACP M6 25/26 e Imperial ACP M9.1 26/27; ambos tienen cero kg en la referencia.

Estos datos impiden afirmar que todos los totales de todas las variedades sean idénticos entre archivos. Los totales de las tres variedades objeto principal de esta auditoría sí coinciden.

## 5. Fallos reproducidos en la exportación

Estas pruebas ejecutan buildEscenariosBook() y revisan las celdas del libro que construye el exportador. No se basan solo en lectura del código. No se descargó ni abrió un archivo en Excel real.

### 5.1 Resumen y detalle pueden usar escenarios diferentes

- El resumen se calcula con state.overrides, el escenario actual.
- El detalle llama a gridCellModel(), que lee los ajustes del escenario guardado resaltado cuando existe.
- Código: exportaciones.js:366 y escenario.js:1644.
- Reproducción sobre Biloxi M8 26/27: escenario A guardado y elegido como base, 3 kg/planta; escenario actual con 4 kg/planta; resaltar A.
- Resultado del libro: **Resumen = 2.907.664 kg**, **Detalle por bloque = 2.180.748 kg**. Diferencia de 726.916 kg dentro de la misma exportación.
- Sin escenario guardado resaltado, resumen y detalle sí coinciden en esa prueba.

Corrección necesaria: decidir qué escenario se exporta y calcular todas las hojas desde sus mismos ajustes; no reutilizar un modelo de celda que cambia de referencia con el resaltado.

### 5.2 La ejecución real se rota dos veces

- Código: exportaciones.js:313. Se pasa `trimZeroEnds(rot(execArr))` a addCol(), pero addCol() vuelve a ejecutar rot().
- La pantalla realiza una sola rotación.
- Prueba controlada: se suministró como ejecución real exactamente la misma curva de Biloxi M8 26/27. Por tanto, debía coincidir en cada semana.
- Resultado exportado: 28 semanas con valores desalineados. Ejemplo S26: esperado 7.225,22 kg, exportado 48.064,84 kg; S29: esperado 70.088,96 kg, exportado vacío/cero.

Corrección necesaria: rotar una sola vez y conservar la correspondencia entre semana y valor. No es la causa del corrimiento de la base en pantalla, pero sí afecta la serie de ejecución real exportada.

### 5.3 La descomposición de diferencias no se adapta a una base con matriz

- Código: exportaciones.js:329. Calcula las columnas por causa mediante `raw - base` y `cur - raw`.
- La pantalla ya compara cada causa contra la misma causa del escenario base.
- Prueba controlada: factor 1 en poda 2 y 0,8 en poda 10; escenario A con poda 10 elegido como base; escenario actual idéntico a A.
- Resultado total de diferencia: cero, correcto.
- Resultado por causa exportado: **+386.137,78 kg «Por mover la semana»** y **−386.137,78 kg «Por la matriz»**. Ambas deberían ser cero al comparar un escenario consigo mismo.

Corrección necesaria: utilizar también la base sin matriz: movimiento = actual sin matriz − base sin matriz; matriz = (actual − actual sin matriz) − (base − base sin matriz).

## 6. Fallo de calendario en la continuación del ciclo

### 6.1 Inicio Cosecha 53 se interpreta como 52

- Código: app.js:1933 usa normalizeWeek(inicioRaw).
- normalizeWeek() tiene una regla especial: semana ISO 53 se integra en la 52.
- Pero en la escala continua 17–69 del Excel, 53 representa la semana 1 del año siguiente.
- Prueba: Inicio Cosecha 53 → resultado almacenado 52; esperado 1. Los casos 54 → 2, 66 → 14 y 69 → 17 sí pasan.

### 6.2 Mover un inicio explícito de 52 a 1 no avanza

- Código: escenario.js:48, inicioCosechaFila().
- Prueba: poda base 2, inicio explícito 52; cambiar poda a 3 debe llevar el inicio a 1.
- Resultado actual: 52, porque normalizeWeek(53) vuelve a fusionar 53 con 52.

Corrección necesaria: separar la normalización de una semana ISO observada de la aritmética circular de desplazamientos y de la numeración continua del Excel. No cambiar la regla global de la semana ISO 53 a ciegas, porque el histórico necesita conservar sus kilos.

**Estos dos fallos no explican los desfases de las curvas actuales:** Programacion todavía no trae Inicio Cosecha. Sí afectan la capacidad nueva cuando se usen esas columnas o se crucen esos límites.

## 7. Pruebas que pasaron

- Sintaxis de los 17 archivos JavaScript principales.
- Importación actual: 349 bloques, 71 con curva de ejecución, sin variedades productivas que se queden sin tiempo/curva en esa carga.
- Las 52 posiciones de la base y del escenario sin ajustes son idénticas.
- Qali Q3 25/26 con 2 kg/planta genera 683.548,18 kg con podas 21, 1, 10 y 52.
- 18.096 combinaciones de bloque productivo y poda: sin pérdidas relevantes de volumen; mayor diferencia observada respecto del kg de entrada aproximadamente 0,0185 kg, atribuible a precisión de porcentajes. Para las curvas de ejecución se comprobó además el desplazamiento exacto de las posiciones.
- Biloxi M8 26/27: mover poda de 2 a 10 conserva 1.930.688,90 kg y mueve el pico de 33 a 41.
- Inicio Cosecha 66 se almacena como 14; mover poda de 2 a 6 lleva el inicio a 18.
- Transición opcional 24 manda sobre Tiempos y produce inicio 26 con poda 2.
- Escenario base A con rendimiento 3: Base = Actual = 2.180.748 kg en el bloque de prueba, sin ajustes adicionales.
- Rendimiento actual 4 sobre esa base: base conserva 2.180.748 kg y actual pasa a 2.907.664 kg, con un ajuste adicional.
- La exportación respeta esa base cuando no existe un guardado diferente resaltado.
- La regla de migración reconoce como v2 los guardados antiguos con estadísticas del lector anterior.

## 8. Límites de la verificación

- Se ejecutaron las funciones reales de importación, cálculo y construcción del modelo de exportación en un entorno aislado, con adaptadores mínimos para la selección de filas y referencias de interfaz.
- Se compararon las hojas reales de los archivos guardados. No se verificaron cambios que puedan estar abiertos y sin guardar en Excel.
- No se comprobó el navegador actual ni su localStorage, por lo que no se afirma qué archivo o versión tiene cargado la sesión del usuario.
- No hubo prueba visual, arrastre manual del Gantt, pruebas en Edge/Firefox ni apertura de las exportaciones en Excel real.
- Las comprobaciones de almacenamiento y navegación señaladas por la documentación no se repitieron como acciones de interfaz.

## 9. Orden sugerido de atención

1. Definir el dato que debe prevalecer para cada campaña y bloque, y llevarlo al forecast: 23/24 semanas, inicios explícitos y familia de curva de Qali. No aplicar un desplazamiento global.
2. Corregir las tres inconsistencias de exportación: referencia del detalle, doble rotación y descomposición contra una base con matriz.
3. Separar las reglas de calendario para la semana ISO 53 y la continuación circular 52 → 1.
4. Resolver explícitamente las excepciones Qali Q2 y los datos que difieren entre libros si se exige fidelidad total al original.
5. Repetir las comparaciones afectadas y luego realizar la validación visual/manual pendiente.

Estado: revisión y comprobaciones completadas. Los hallazgos de este informe no se han corregido durante esta verificación.
