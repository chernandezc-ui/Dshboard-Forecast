# Informe: Base de datos local para el Simulador de Escenarios

**Proyecto:** Dashboard Presupuesto Arándano (Evergreen V6 EDITABLE)
**Estado:** Propuesta para aprobación. No se ha implementado nada de lo propuesto aquí (solo la prueba de viabilidad, que es un archivo aparte).
**Fecha:** 2026-10-05

---

## 1. Resumen ejecutivo

- Hoy el simulador guarda su trabajo en el **navegador (`localStorage`)**: cupo de ~5 MB, se reescribe todo en cada cambio, el **histórico no se guarda**, y **TI borra los datos del navegador**. Por eso hoy hay que volver a subir archivos y se pueden perder ajustes.
- Se propone una **base de datos local SQLite embebida en la página** (sin instalar nada), con un **archivo `.db` como única copia real**, guardado en la carpeta de Google Drive sincronizada.
- Se propone además un **Excel estandarizado de una sola carga** (5 pestañas) que se convierte en esa base de datos una sola vez; después solo se actualizan datos.
- Una **prueba de viabilidad** ya construida funciona en **Chrome y Edge reales con doble clic (`file://`)**, hasta 1 millón de filas, sin instalar nada. Falta probarla en los PCs restringidos de la empresa.
- Se pide **aprobación** del rumbo y de las fases (sección 10) y que se corra la prueba en 1–2 PCs restringidos.

---

## 2. Situación actual y problemas

> Actualización 07/10/2026: sigue siendo una **propuesta no implementada**; hoy no hay SQLite ni IndexedDB, solo `localStorage`.

| # | Problema | Detalle |
|---|---|---|
| 1 | Persistencia débil | Todo se guarda en `localStorage` (presupuesto, copia del Excel, escenarios, fechas de siembra, precios, matriz de poda, curvas propias y vistas elegidas; lista completa en `INDICE_DOCUMENTACION.md`, §3). Límite ~5 MB; cada clave se reescribe como un solo texto. |
| 2 | El histórico no se guarda | `state.history` / `state.historyProductivity` no se persisten: hay que volver a subirlo al recargar. |
| 3 | TI borra datos del navegador | Confirmado por el usuario. Todo lo guardado en el navegador puede desaparecer al cerrar. |
| 4 | `localStorage` compartido | En Chrome y Edge, todos los archivos `file://` comparten el mismo `localStorage`: otro HTML local podría leer o pisar los datos. |
| 5 | Carga por partes | Presupuesto (3 hojas como Tablas de Excel) y histórico se suben por separado. |
| 6 | Histórico demasiado pesado | `BI_Cosecha2.xlsx` (8.6 MB comprimido, **75 MB** de XML, 168,270 filas diarias) hace fallar al navegador al leerlo completo. |
| 7 | Sin forma de llevar el trabajo a otro equipo | Los datos viven atados a un navegador y un PC. |
| 8 | Ediciones estructuradas | Agregar/modificar módulos, variedades y demás datos no tiene un almacenamiento estricto ni optimizado. |

---

## 3. Datos reales medidos

| Dato | Valor |
|---|---|
| Presupuesto (Programacion) | 349 bloques, 497,161,089 kg |
| Histórico BI_Cosecha2 (diario) | 168,270 filas, campañas 2016–2026 |
| Histórico resumido por semana (Campaña+Módulo+Variedad+Sector+Semana) | 8,167 filas (≈20× menos) |
| Hectáreas/plantas por válvula y campaña | 4,529 filas |
| Variedades / Módulos distintos en el histórico | 70 / 22 (incluye un módulo "Vivero") |
| `BI_Cosecha2.csv` | 12.5 MB, 168,270 líneas |

Conclusión: hasta cientos de miles de filas, la escala es manejable. El problema del histórico es leer el **.xlsx** (XML de 75 MB), no la falta de una base de datos.

---

## 4. Archivo estandarizado de una sola carga

> Actualización 16/10/2026: el formato ya se definió e implementó como **formato estándar v1**.
> - **Convertidor:** `estandarizar_archivo.py`.
> - **Plantilla:** `Plantilla_Presupuesto_Estandar_v1.xlsx`.
> - **Datos de hoy:** `Presupuesto_Estandar_2026-10-16.xlsx`.
> - **Hojas:** Fechas_Siembra, LEEME, Programacion, Curva_Proyectada, Tiempos, Curvas en ejecución, Wish List y Matriz_Poda.
> - **Detalle:** `CAMBIOS_2026-10-16.md`, tercera tanda. Lo que sigue en esta sección es la propuesta original.
> - **Pendiente:** las hojas Ingenieros e Historico_Cosecha, y que la app lea el archivo entero de una vez.

Un solo `.xlsx` con 5 pestañas. Las tres primeras deben ser **Tablas de Excel reales** (Insertar → Tabla).

### 4.1 `Programacion` (Tabla, obligatoria)
| Columna | Uso |
|---|---|
| Fundo | Empresa (ACP, Qali…) |
| Campaña | Ej. `26/27` |
| Mód | Módulo |
| Variedad | |
| Condición | Orgánico / Convencional |
| ha | Hectáreas (se suman si el bloque viene en varias filas) |
| Plantas | Para kg/planta |
| t | Toneladas presupuestadas |
| Poda | Semana de poda (1–52) |
| Licenciatario STD (o Licenciatario) | Filtro "Breeder" y productividad |
| Sector (opcional) | Filtro Sector de Escenarios, Gantt e Histórico (ver `FILTROS_ESTANDAR.md`) |
| Instalación | Fecha de siembra |

### 4.2 `Curva_Proyectada` (Tabla, obligatoria)
| Columna | Uso |
|---|---|
| Fundo, Variedad, Sem_Poda | Claves de unión |
| Item | Semana relativa de cosecha (1, 2, 3…) |
| Curva | Porcentaje de esa semana (la suma por grupo ≈ 1) |
| Sector | Normalmente vacío. Si un Variedad+Fundo+Sem_Poda solo trae filas con Sector lleno (p. ej. "Test block"), esa es su curva y se usa (con aviso); si ya tiene una curva con Sector vacío, manda esa y la del Sector se ignora |

### 4.3 `Tiempos` (Tabla, obligatoria)
| Columna | Uso |
|---|---|
| Fundo, Variedad, Sem_Poda | Claves |
| Semanas_de_Formación | Define cuándo arranca la cosecha |
| Semanas_de_Cosecha | Duración |

### 4.4 `Ingenieros` (Tabla, nueva)
| Columna | Uso |
|---|---|
| Fundo, Módulo, Ingeniero | Hoy la asignación está fija en el código. Con esta pestaña se edita en una celda. |

Reglas acordadas: los sub-módulos (9.1, 13.2…) heredan el ingeniero del número entero; lo no asignado queda como "Sin ingeniero asignado". Asignación actual (solo ACP): módulos 1–3 Ing. Junior Ramos; 4, 5, 6, 7, 12 Ing. Javier Callirgos; 8, 9, 11 Ing. Giselle Tixe; 10, 13, 14 Ing. Tomas Liza. **Pendiente de confirmar:** módulos 15–20, I+D y Qali (Q1–Q5).

### 4.5 `Historico_Cosecha` (hoja simple, resumen semanal)
`Empresa | Campaña | Semana | Módulo | Sector | Variedad | Licenciatario | Condición | Kg | Ha | Plantas`

- **Kg** = total de la semana (suma de días y válvulas). **Ha y Plantas** = las del bloque en esa campaña (no se duplican hectáreas).
- Licenciatario y Condición vendrían llenos desde el origen (hoy faltan en BI_Cosecha2, por eso no se puede filtrar el histórico por ellos).
- Pendiente de decidir: si el módulo "Vivero" cuenta como cosecha o se excluye.
- Fijar una sola escritura de cada nombre de variedad/módulo (una diferencia de mayúsculas rompe el cruce entre hojas).

### 4.5b `Fechas_Siembra` (archivo aparte, opcional)

Excel o .csv con `Fundo`, `Módulo`, `Variedad` y `Siembra` (fecha). Alimenta la columna **Edad** del cuadro de Histórico: años entre la fecha de siembra y el 1 de mayo del año en que empieza la campaña. Se sube en "Carga de Datos" y se guarda aparte del presupuesto. Detalle y verificación: `CAMBIOS_2026-10-07.md`.

### 4.5c `Matriz de poda` (archivo aparte, opcional)

Tabla `Variedad | Semana | Año Frío | Año Neutral | Año Caliente` del bloque «MATRIZ DE SEMANAS OPTIMAS DE PODA» de la hoja «Curvas y Matrices» del presupuesto original (F-PYA.001): 12 variedades × 25 semanas de poda (46–52 y 1–18). Cada número es el factor de rendimiento (1,00 = semana óptima). Alimenta el cálculo de kg por semana de poda de Escenarios (columna «kg/planta calc.») y del Wish List. Se puede editar en la pantalla «Matriz y Curvas» (lo editado se guarda aparte de lo subido, para marcarlo y restablecerlo) y descargar como .csv con las mismas columnas. Las **curvas propias** (biblioteca) también se guardan en el navegador (`acp_dashboard_curves_v1`), con descarga/subida por .csv como hasta ahora. Se sube en "Carga de Datos" (acepta el Excel completo, que se busca por encabezados, una hoja suelta o un .csv) y se guarda aparte del presupuesto. Para el archivo estandarizado futuro: hoja `Matriz_Poda` con esas cinco columnas.

### 4.6 Qué pasa con un .csv
Un .csv es una sola tabla, sin pestañas. Hoy la página solo lo acepta para un presupuesto simplificado (`Empresa, Variedad, Semana, Kg` + opcionales), sin curvas ni tiempos de formación. Para llenar la página completa se necesita el .xlsx (o un .csv por hoja).

---

## 5. Opciones de motor local evaluadas

Restricciones que mandan: **Chrome y Edge (mitad y mitad), PCs muy restringidas (no se puede instalar), la página se abre con doble clic (`file://`)**.

| Opción | ¿Instala algo? | Valoración |
|---|---|---|
| **SQLite en el navegador (sql.js, WebAssembly)** | **No** | **Recomendada.** ≈400 KB comprimido; edita y consulta tablas; el `.db` es portátil. |
| SQLite oficial con OPFS | No, pero exige servidor HTTPS y workers | No aplica con doble clic. |
| DuckDB-WASM | No | Mejor para millones de filas, pero ~12 MB comprimido (36 MB sin comprimir); sin servidor habría que embeberlo y usar workers por Blob. Reservada para si el volumen crece. |
| PGlite (Postgres en WASM) | No | ≈3.3 MB comprimido; buena ruta a Postgres, más lento al escribir. |
| IndexedDB + Dexie | No | Guarda fila por fila sin tope de 5 MB, pero no hace análisis SQL. |
| Servidor local con SQLite (Python/Node) | **Sí** | Descartada (instalación, firewall, antivirus). |
| App de escritorio (Electron/Tauri) | **Sí** | Descartada (instalador, firma, permisos de TI). |
| Servidor de BD (SQL Server/Postgres) | Servidor de TI | Solo si crece a varias personas / si aprueban el data warehouse. |
| JSON de proyecto + IndexedDB | No | Alternativa más simple si no se necesita SQL. |

SQLite frente a JSON de proyecto: SQLite se justifica si (a) se quiere conservar el histórico crudo (168 mil filas o más), (b) los analistas quieren abrirlo con otras herramientas (DB Browser, Power BI), o (c) se prevé migrar a una base de datos en servidor. Con "cientos de miles hoy, millones si no aprueban el data warehouse", los tres se cumplen.

---

## 6. Arquitectura propuesta

1. **El modelo en memoria no cambia** (`DATA` / `state`): las pantallas siguen leyendo arreglos. La base de datos es la capa de **almacenamiento y consulta**; las pantallas se migran por etapas.
2. **El archivo `.db` es la única copia real.** El navegador solo guarda una copia automática (IndexedDB, una sola pieza, con guardado diferido) para no perder el trabajo en curso.
3. **Al abrir sin datos** (porque TI borró el navegador): botón grande **"Abrir mi proyecto (.db)"**.
4. **Al cerrar con cambios sin guardar:** aviso y **"Guardar proyecto"**.
5. **Guardado = descarga con nombre versionado**, p. ej. `Presupuesto_26-27_v3_2026-10-05.db`, que se mueve a la carpeta de Google Drive sincronizada. La función de guardar directo en carpeta se ofrece solo si el navegador la permite (el permiso se pierde si TI borra el navegador).
6. **Versiones dentro del proyecto** (menú "Versiones": Base, Optimista, etc.) y/o archivos separados por versión.
7. **Capa de acceso fija** (`consultar` / `guardar`): si el volumen llega a millones, el motor se cambia a DuckDB sin tocar las pantallas.
8. **Cálculos pesados en SQL** (p. ej. ACUMULADO = `SUM(kg)/SUM(ha)`), no recorriendo todo desde JavaScript.
9. **Dos archivos si crece el volumen:** `datos.db` (grande, casi solo lectura, compartido) y `proyecto.db` (chico: ajustes, escenarios, versiones, ingenieros).
10. **Actualizar solo datos:** abrir el proyecto, subir el Excel nuevo, y ver un **resumen antes de aplicar** ("12 bloques actualizados, 3 nuevos, 2 con ajustes que ya no existen"). No se pierde nada sin avisar.

### Escala
| Volumen | SQLite en el navegador |
|---|---|
| Cientos de miles de filas | Sin problema |
| Algunos millones | Funciona (carga todo en memoria); conviene tablas resumidas e índices |
| Más de ~10 millones | DuckDB o data warehouse |

### Camino a "on-premise" / data warehouse
DuckDB lee archivos SQLite y Parquet; de SQLite a una base de servidor se migra con SQL estándar. Un esquema bien definido ahora facilita esa migración.

---

## 7. Google Drive como "servidor interno"

- Un Drive **guarda archivos, no sirve páginas web**: no resuelve dónde vive la página, pero sí sirve como **carpeta compartida de los `.db`**.
- Confirmado: es **Google Drive** y **se sincroniza una carpeta en el PC** (Drive para escritorio).
- Si dos personas guardan el mismo archivo, Drive crea **copias en conflicto**: **no hay edición simultánea**.
- Mitigación: nombre con versión, fecha y autor; metadatos dentro del `.db` (quién y cuándo); convención "quien lo tiene, lo edita"; aviso al abrir si hay un archivo más nuevo.

---

## 8. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| TI bloquea WebAssembly | Motor alternativo sin WebAssembly (probado, más lento); la prueba de viabilidad lo detecta por PC. |
| TI borra los datos del navegador | El `.db` guardado es la copia real; aviso al abrir/cerrar. |
| `.wasm` bloqueado con `file://` | La librería va **embebida** en la carpeta como script (probado: funciona). |
| Cambios sin guardar al cerrar | Aviso al salir (ya existe `_scenarioDirty`) + copia automática en IndexedDB. |
| Archivo corrupto o guardado a medias | Copias numeradas automáticas; verificación de integridad (`PRAGMA integrity_check`) al abrir. |
| Dos personas editan el mismo archivo | Metadatos de autor/fecha, aviso, no hay fusión automática. |
| Formato cambia con el tiempo | Número de versión dentro del archivo y función de migración. |
| Excel con otro formato | Validación de hojas y columnas con mensajes claros (ya existe). |
| Antivirus / políticas | No se instala ni se ejecuta ningún .exe. |
| Datos sensibles | Todo es local; nada sale a Internet. |
| Memoria con millones de filas | Tablas resumidas + índices; si hace falta, DuckDB o dos archivos. |

---

## 9. Prueba de viabilidad (ya construida)

**Ubicación:** `prueba_viabilidad/` (`prueba_viabilidad.html`, `sql-wasm.js`, `sqlwasm_b64.js`, `sql-asm.js`, `LEEME.txt`). Es un archivo aparte; **no toca el dashboard**. Usa datos de prueba inventados. Motor: sql.js 1.14.2 (SQLite 3.49.1), licencia MIT.

**Resultados medidos aquí** (Chrome 154 y Edge 154 reales, `file://`, modo sin pantalla, 2 corridas cada uno):

| Prueba | Resultado |
|---|---|
| SQLite (WebAssembly) arranca con doble clic | OK, ~50–115 ms |
| 200,000 filas: cargar / indexar / consultar totales | ~300 ms / ~150 ms / ~200 ms |
| 1,000,000 de filas | carga ~1.1 s, consulta ~1 s |
| Exportar el `.db` y reabrirlo | OK, 200,000 de 200,000 filas, integridad "ok" |
| `.db` de 12.8 MB en IndexedDB | OK |
| La marca sobrevive cerrar y reabrir | Sí, en ambos (perfil normal, sin política de TI) |
| Motor alternativo sin WebAssembly | OK, 50,000 filas en ~150 ms |

**No comprobado todavía:**
- La política real de TI (¿bloquea WebAssembly? ¿borra datos al cerrar?): hay que correr la prueba en 1–2 PCs restringidos (uno con Chrome, otro con Edge).
- Las 3 pruebas manuales (descargar un `.db`, abrir uno, guardar en la carpeta de Drive).
- Tiempos con los datos reales (estos son con filas inventadas).

---

## 10. Plan por fases (pendiente de aprobación)

| Fase | Qué se hace | Condición para seguir |
|---|---|---|
| **0. Prueba de viabilidad** | Hecha en esta máquina; falta correrla en los PCs restringidos | Que funcione en Chrome y Edge de la empresa |
| 1. Excel estandarizado → `.db` | Una sola carga que crea las tablas (incluye `Ingenieros`) | Que los números coincidan con el Excel |
| 2. Pantallas leyendo de la base | Histórico, productividad, escenarios (sin cambiar el aspecto) | Mismos resultados que hoy |
| 3. Ediciones persistentes | Agregar módulos y variedades desde la página, versiones, "actualizar solo datos" con resumen previo | |
| 4. Archivos grandes | Dividir en `datos.db` y `proyecto.db` si hace falta | Según volumen real |

Cada fase se verifica con datos reales antes de pasar a la siguiente. No se avanza sin aprobación explícita.

---

## 11. Decisiones pendientes / aprobación solicitada

1. **Aprobar el rumbo:** SQLite embebido (sql.js) con `.db` como copia real y Google Drive sincronizado como carpeta compartida.
2. **Correr la prueba de viabilidad** en 1–2 PCs restringidos (Chrome y Edge) y compartir el informe.
3. **Confirmar el formato del Excel estandarizado** (columnas de la sección 4) y decidir sobre el módulo "Vivero".
4. **Confirmar la asignación de ingenieros** para módulos 15–20, I+D y Qali (Q1–Q5).
5. **Versiones:** archivos separados, menú de versiones dentro del proyecto, o ambos (se recomienda ambos).
6. **Al actualizar datos:** si un bloque con ajustes ya no existe en el Excel nuevo, ¿se conserva el ajuste y se avisa (recomendado) o se descarta? Si el histórico trae semanas repetidas, ¿reemplaza (recomendado) o se queda lo anterior?
7. **Código ya escrito sin que se pidiera** en rondas anteriores (carga combinada en `app.js`, columnas opcionales Licenciatario/Condición/Empresa en el histórico, línea "Ejecución real" en el Simulador con su nota): **Decidido el 2026-10-05: se conserva todo lo escrito.** No se revierte nada.

---

## 12. Fuentes consultadas

- [PGlite vs SQLite Wasm vs DuckDB Wasm: Browser Databases in 2026](https://kanopylabs.com/blog/pglite-vs-sqlite-wasm-vs-duckdb-wasm)
- [The Current State Of SQLite Persistence On The Web: May 2026 Update](https://powersync.com/blog/sqlite-persistence-on-the-web)
- [SQLite Wasm: Persistent Storage Options](https://sqlite.org/wasm/doc/trunk/persistence.md)
- [PGlite (GitHub)](https://github.com/electric-sql/pglite)
- [DuckDB-Wasm: Instantiate](https://duckdb.org/docs/current/clients/wasm/instantiation)
- [Web storage (Wikipedia)](https://en.wikipedia.org/wiki/Web_storage)
