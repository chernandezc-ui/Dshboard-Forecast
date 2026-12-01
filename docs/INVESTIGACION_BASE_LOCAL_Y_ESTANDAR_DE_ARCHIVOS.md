# Base de datos local y estándar de archivos: investigación

Hecho el 14/10/2026. Objetivo: **que el dashboard no dependa de archivos sueltos**: todo vive en una base SQLite local (una sola copia persistente), se llena desde archivos con un formato **estándar** y se puede guardar, modificar, borrar y compartir. Continúa [archivados/INFORME_BASE_DE_DATOS_LOCAL.md](archivados/INFORME_BASE_DE_DATOS_LOCAL.md) (5/10), [archivados/BOSQUEJO_SQLITE.md](archivados/BOSQUEJO_SQLITE.md) (esquema) e [IDEA_BASE_MAESTRA_Y_COPIAS_LOCALES.md](IDEA_BASE_MAESTRA_Y_COPIAS_LOCALES.md) (maestra y copias por analista). **No se cambió la aplicación**: esto es investigación y propuesta.

Marcas: **[medido]** = lo probé aquí con Edge 155 y Chrome 155 reales o con tus archivos reales; **[fuente]** = documentación consultada (enlaces al final); **[sin verificar]** = lo digo por conocimiento general, hay que probarlo en las PCs de la empresa.

## 1. Qué permite el navegador (abriendo la página con doble clic, `file://`)

Prueba hecha con Edge 155 y Chrome 155 (misma página abierta como `file://`, resultados idénticos):

| Capacidad | Resultado | Qué significa para el proyecto |
|---|---|---|
| Contexto seguro (`isSecureContext`) | **Sí** [medido] | Los selectores de archivo del sistema funcionan sin servidor |
| `showOpenFilePicker`, `showSaveFilePicker`, `showDirectoryPicker` | **Existen** [medido] | Se puede abrir y guardar el `.db` directamente en una carpeta (Drive sincronizado), con permiso del usuario |
| `localStorage` | Sí [medido] | Sigue sirviendo para preferencias chicas |
| IndexedDB (guardar un bloque de 5 MB) | **Sí** [medido]; cuota ≈ 10,7 GB | Copia automática de la base dentro del navegador, sin el tope de 5 MB de `localStorage` |
| WebAssembly desde bytes incrustados | **Sí** [medido] | Un SQLite en WebAssembly funciona si su `.wasm` va **dentro** de la página |
| Leer archivos locales con `fetch` o `XMLHttpRequest` | **No** (falla) [medido] | El `.wasm` no se puede cargar como archivo aparte: hay que incrustarlo (base64). Coincide con lo que dicen la documentación de SQLite WebAssembly y proyectos basados en sql.js: los navegadores no cargan WASM por `file://` ([sqlite.org](https://sqlite.org/wasm/doc/trunk/persistence.md)) |
| OPFS (`navigator.storage.getDirectory`) | **No**: error de seguridad [medido] | Descarta el SQLite oficial con OPFS (además pide servidor, ver §2) |
| `SharedArrayBuffer` / aislamiento de origen | No [medido] | Mismo motivo: nada que dependa de esos encabezados |
| Worker desde `Blob`, `DecompressionStream` | Sí [medido] | Se puede correr la base en un hilo aparte y comprimir (gzip) el `.wasm` incrustado |

**[sin verificar]** y pendiente de probar en las PCs de la empresa: (1) si TI bloquea los selectores de archivo por política; (2) si el permiso de un archivo guardado se puede **recordar** entre sesiones en `file://` (la documentación dice que el permiso no sobrevive al recargar y hay que volver a pedirlo con un clic [fuente](https://web.dev/file-system-access)); (3) el peso real del motor SQLite incrustado.

## 2. Opciones de motor y de persistencia

| Opción | Veredicto | Razón |
|---|---|---|
| **sql.js** (SQLite en WebAssembly) con el `.wasm` en base64 dentro de la página | **Recomendada** | Funciona con doble clic [medido: WASM incrustado]; el archivo `.db` es un SQLite estándar que abren otras herramientas. sql.js recibe la ubicación del `.wasm` (`locateFile`); la ruta sin servidor es pasarle los **bytes incrustados** en lugar de una ruta (opción que, según lo consultado, existe en su configuración) **[sin verificar el procedimiento exacto en la versión que se use]** |
| SQLite oficial (sqlite-wasm) con OPFS | Descartada | Pide servidor HTTPS y encabezados COOP/COEP o el modo `opfs-sahpool`, y OPFS no existe en `file://` [medido; fuente: [sqlite.org](https://sqlite.org/wasm/doc/trunk/persistence.md)] |
| DuckDB-WASM, PGlite | Reserva | Más pesados; solo si el volumen crece a millones de filas |
| IndexedDB sin SQL (Dexie) | Alternativa simple | Guarda bien pero no hace consultas SQL ni el `.db` portátil |
| Servidor (SQL Server/Postgres de TI) | Solo si se aprueba | Es el camino C de la idea de base maestra; depende de TI |

**Persistencia en tres capas (propuesta):**
1. **Memoria de trabajo:** la base abierta en el navegador (rápida).
2. **Copia automática en IndexedDB** (un solo blob, guardado diferido): protege el trabajo en curso si se cierra la pestaña. Medido: sí cabe y funciona en `file://`.
3. **El archivo `.db` como copia real y compartible**, guardado con `showSaveFilePicker` en la carpeta de Drive. Si el navegador o TI no lo permite, **plan B**: descargar el `.db` con nombre versionado (`Presupuesto_26-27_v3_2026-10-14.db`) y volver a abrirlo con el selector común de archivos (que sí funciona siempre).

Con esto se cubren guardar, modificar y borrar (todo es SQL sobre la base) y la base maestra más las copias por analista (comparar dos `.db`, camino A de la idea).

## 3. Estándar de archivos: cómo se crean las tablas

> **Aclaración (14/10, a pedido):** el estándar de archivos **no** significa una tabla por archivo. Las hojas de la plantilla son la *puerta de entrada* con nombres legibles; dentro de la base las tablas están **normalizadas**: los datos que se repiten entre archivos (fundo, módulo, variedad, condición, breeder, campaña, bloque) viven **una sola vez** en tablas maestras y los hechos (presupuesto, histórico, curvas, matriz, precios…) las referencian. Un archivo llena varias tablas y una tabla recibe de varios archivos. El modelo está en [archivados/BOSQUEJO_SQLITE.md](archivados/BOSQUEJO_SQLITE.md) (versión 2) y se probó con tus archivos reales.

**Principio:** una sola plantilla `Datos_Dashboard.xlsx` con una hoja por tipo de dato (las hojas de abajo; el cargador las reparte en las tablas normalizadas). Es lo que ya proponía el informe del 5/10, ahora con las columnas, reglas y problemas **medidos en tus archivos reales**. El cargador valida, muestra qué cambia (nuevas, borradas, modificadas) y recién entonces aplica a la base en una transacción. Las tablas destino son las del [bosquejo normalizado](archivados/BOSQUEJO_SQLITE_v2_normalizado.sql).

### 3.1 Reglas comunes
- **Una fila = un hecho**; cabecera en la primera fila (excepción: Wish List, ver abajo); nada de celdas combinadas ni totales dentro de la tabla.
- **Campaña** siempre `26/27` (el forecast trae `Camp. 26/27` y, en 28 filas, `camp. 26/27` en minúscula [medido]: el cargador las normaliza pero el estándar pide `26/27`).
- **Módulo siempre texto** (`1`, `9.1`, `11.1`, `I+D`, `Q1`): en el forecast viaja mezclado entre entero, decimal y texto [medido: 173 enteros, 108 decimales, 74 textos].
- **Variedad con una sola escritura** por variedad; la clave de cruce ignora mayúsculas y espacios (`BILOXI` = `Biloxi`).
- **Condición** solo `Convencional` u `Orgánico`.
- Fechas en ISO (`2024-12-31`), sin hora. **Vacío = sin dato** (nunca 0).
- Columnas **calculadas no se cargan** (kg/Planta, t/ha, kg = t × 1000): se calculan en la base y así nunca se contradicen.

### 3.2 Hojas
| Hoja → tabla | Columnas (obligatorias en negrita) | Fuente hoy | Medido en los archivos reales |
|---|---|---|---|
| `Programacion` → `presupuesto` | **Fundo, Campaña, Módulo, Variedad, Condición, ha, Plantas, t, Poda, Licenciatario_STD**, Licenciatario, Sector, Instalación | `Programacion` del forecast | 355 filas, 2 fundos (ACP 290, Qali 65), campañas 25/26 a 33/34. **6 claves repetidas** (Qali Q2 y Q3 Sekoya Pop: otra poda u otras ha): son legítimas, se suman. Poda 0 a 52 (hay 1 fila vacía con 0). `Instalación` casi vacía (326 nulas) con valores como 2, 42, 45: **significado por aclarar**. `Año` y `Variedades` repiten datos: no hacen falta |
| `Curva_Proyectada` → `curva_proyectada` | **Fundo, Variedad, Sem_Poda, Item, Curva**, Sector (vacío salvo curvas por sector) | `Curva_Proyectada` | 6.295 filas, claves únicas, **220 grupos que suman 1,000** (regla del estándar: suma por grupo = 1 ± 0,001). **18 celdas de `Curva` vacías** en 2 grupos (Qali, Sekoya Pop, poda 10): se guardan vacías, no como 0. El fundo viaja como **`QALI`** aquí y en Tiempos, y como `Qali` en Programacion: el estándar lo compara sin distinguir mayúsculas |
| `Tiempos` → `tiempos` | **Fundo, Variedad, Sem_Poda, Semanas_de_Formación, Semanas_de_Cosecha** | `Tiempos` | 220 filas, claves únicas, **los mismos 220 grupos que la curva** (regla: cada grupo de curva tiene tiempos y al revés) |
| `Wish_List` → `wish_list` + `wish_semana` | **Año, Criterio, Condicion, Licenciatario_STD, Aporte_Licenciatario** y una columna por semana | `Wish List` | 87 filas, años 25 a 33. **La cabecera real está en la fila 2** (la fila 1 trae rótulos «Año 1»). Se propone formato largo: una fila por Año × Condición × Licenciatario × Semana |
| `Historico_Cosecha` → `historico_cosecha` | **Empresa, Campaña, Módulo, Variedad, Sector, Semana, Kg**, Ha_Productivas, Plantas_Productivas, Condición, Licenciatario | `BI_Cosecha2` (168.269 filas diarias) resumido por semana | 8.155 filas resumidas con resultados idénticos a los del archivo grande. El BI **no trae Empresa, Condición ni Licenciatario**: hoy se asume ACP y se infieren del presupuesto |
| `Siembra` → `bloque.siembra` | **Fundo, Módulo, Variedad, Siembra** | `Fechas_Siembra` | 50 filas, **5 sin fecha**, sin claves repetidas |
| `Matriz_Poda` → `matriz_poda` | **Variedad, Semana, Año_Frío, Año_Neutral, Año_Caliente** | `Matriz de poda` | 300 filas (12 variedades × 25 semanas); factores entre 0 y 2 |
| `Ingenieros` → `ingeniero_modulo` | **Fundo, Módulo, Ingeniero** | **Dentro del código** (`MODULE_ENGINEER`) | Hoy fijo; pasarlo a la plantilla evita editar código |
| `Precios` → `precio` | **Condición, Semana, USD_kg** | Se digitan en la app | Hoy en el navegador |
| `Control` → `campania.kg_control` | **Campaña, Kg_oficial**, Fecha_corte | No existe | Sirve para comprobar la carga (Base 26/27 = 27.424.008 kg) |
| `Parametros` → `parametro` | **Clave, Valor** | **Dentro del código** | Inicio de campaña, fenómenos climáticos, tipo de año por campaña |

### 3.3 Controles que el cargador debe hacer (con lo medido como línea base)
1. **Formato:** campaña, condición, semanas 1 a 52, fechas, números.
2. **Duplicados:** claves repetidas en hojas donde no se permiten (curva, tiempos, siembra, matriz); en `Programacion` se permiten y se avisan.
3. **Cobertura (hallazgo real, corregido):** de las 74 combinaciones Fundo + Variedad + Poda del presupuesto con toneladas, **8 no tienen curva ni tiempos exactos** (Imperial, Malibu, Manila, Milagro y Test Block); todas tienen curva a ≤ 3 semanas. La app ya las resuelve con la poda registrada más cercana y lo avisa; el estándar deja ese aviso como control de carga. *(Una primera medición dio 24 porque comparaba `Qali` con `QALI` distinguiendo mayúsculas: justamente el tipo de diferencia que el estándar elimina.)*
4. **Suma de curva = 1** por grupo y **curva y tiempos con los mismos grupos**.
5. **Totales:** kilos por campaña contra `Control`.
6. **Vista previa de cambios** antes de aplicar (filas nuevas, borradas y modificadas) y registro en la tabla `carga`.

## 4. Plan por fases (cada una se verifica contra los números de hoy)
1. **Prototipo aislado** (sin tocar las pantallas): motor SQLite incrustado en una página de prueba, abrir y guardar el `.db` con los selectores, copia en IndexedDB; probarlo en Edge y Chrome **de la empresa** (cierra los tres puntos «sin verificar»).
2. **Plantilla y cargador:** generar `Datos_Dashboard.xlsx` desde los archivos actuales, cargarlo a SQLite y comprobar que sale lo mismo: Base 26/27 = 27.424.008 kg, 349 combinaciones, 8.155 filas de histórico y la matriz del Histórico idéntica.
3. **Capa de acceso:** las pantallas siguen leyendo `DATA` y `state`; se llenan **desde la base** en vez de desde los archivos (las pantallas no cambian). Comparar firmas de pantalla antes y después.
4. **Escritura:** escenarios, ajustes, precios, tipo de año y matriz de poda se guardan en la base (hoy `localStorage`).
5. **Compartir y comparar:** `.db` por persona y comparación de dos (ver la idea de base maestra).

## 5. Preguntas abiertas
- ¿Qué significa `Instalación` en el forecast y se carga o se descarta?
- ¿Quién entrega cada hoja y cada cuánto? (sigue pendiente la tabla de [ORIGEN_DE_DATOS_PLANTILLA.md](ORIGEN_DE_DATOS_PLANTILLA.md)).
- ¿El BI puede traer Empresa, Condición y Licenciatario? Sin eso el histórico sigue infiriéndolos.
- ¿TI permite los selectores de archivo y guardar en la carpeta de Drive? Es lo primero que hay que probar en una PC restringida.
- ¿El data warehouse existe y entra en juego (camino C)?

## Fuentes
- [web.dev: File System Access API](https://web.dev/file-system-access) (selectores, permisos que no persisten al recargar, guardar manejadores en IndexedDB).
- [sqlite.org: persistencia en WebAssembly](https://sqlite.org/wasm/doc/trunk/persistence.md) (OPFS y encabezados COOP/COEP).
- Resultados de búsqueda sobre sql.js (carga del `.wasm`, `locateFile`, límites de `file://`), por ejemplo la [página del proyecto](https://github.com/sql-js/sql.js) y [una guía de uso](https://recca0120.github.io/en/2026/03/04/sql-js-browser-sqlite/); son referencias generales, **no se descargó ni probó sql.js**.
- Pruebas propias: página de sondeo abierta como `file://` en Edge 155 y Chrome 155 (control remoto por DevTools); perfilado de `automatización del forecast.xlsx`, `Fechas_Siembra.xlsx`, `Matriz de poda.xlsx` y `BI_Cosecha2.xlsx`.
