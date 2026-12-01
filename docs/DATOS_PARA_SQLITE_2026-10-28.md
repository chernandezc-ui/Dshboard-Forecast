# Datos del dashboard → SQLite: qué archivos hacen falta, qué trae cada uno y cómo cargarlos al iniciar el servidor

Hecho el 28/10/2026; **actualizado el mismo día con lo decidido y lo ya construido (sección 9)**. Todo lo que dice «hoy» sale de los archivos reales de `archivos/` y `BD/` y del código (`servidor.py`, `app.js`), leídos para este documento; lo que es **propuesta** está marcado así. Se apoya en el esquema ya probado [BOSQUEJO_SQLITE_v3_estandar.sql](../BOSQUEJO_SQLITE_v3_estandar.sql) (v3) y no lo reemplaza: le suma solo lo que hace falta para cargar al iniciar.

Diagramas (HTML interactivos, generados con [archify](https://github.com/tt-a1i/archify)):
- [Del archivo al dashboard](diagramas/datos_flujo.html): qué archivo entra, qué lo carga y qué lo sirve.
- [Tablas SQLite](diagramas/datos_modelo.html): las 19 tablas con todas sus columnas, agrupadas por dominio, con cinco vistas guiadas.

## 1. En una página

- **Con 3 archivos se carga todo el dashboard**: el presupuesto estándar (Excel), el BI de cosecha y el parquet de podas. Un cuarto, el Excel maestro F-PYA.001, solo hace falta mientras la hoja `Matriz_Poda` del estándar siga vacía (hoy lo está).
- **Recomiendo SQLite** como la base que lee el servidor, y Parquet solo como formato de *entrada* (como ya llega el de podas). Razones en la sección 4.
- **Decidido (28/10):** el BI oficial es `BI_Cosecha4.db`; el lector de Excel es `openpyxl` (ya copiado a `python_portable`; **no** se usa CSV + pandas, ver sección 5); y los escenarios y los precios van **en la misma base** (diseño en la sección 5.1).
- **Construido y probado el 28/10 (sección 9):** [cargar_datos.py](../cargar_datos.py) (el prototipo `cargar_estandar_a_sqlite.py` convertido en módulo, con huella y reversa si falla un control grave), [esquema_datos.sql](../esquema_datos.sql) (la v3 más `carga.huella`) y, en `servidor.py`, la carga al iniciar y las rutas `/api/datos/estado` y `/api/datos/estandar`. Lo que falta es que **la página lea esas rutas** en vez de pedir el Excel.
- **Lo que el servidor ya hace hoy:** abre en solo lectura las `.db` de `BD/` y entrega el histórico en `/api/bd/historico`, y entrega la poda real desde el parquet en `/api/podas`. El presupuesto, las curvas, el Wish List y la siembra **aún solo entran subiendo el Excel en «Carga de Datos»**: esa es la parte que se propone llevar a SQLite.

## 2. Qué archivos hacen falta

| # | Archivo | Tamaño · contenido medido | Papel | Hoy entra por | Va a (tablas) |
|---|---|---|---|---|---|
| 1 | `Presupuesto_Estandar_2026-10-16.xlsx` | 245 KB · 7 hojas de datos + `LEEME` | **Obligatorio**: presupuesto, curvas, tiempos, Wish List, curvas en ejecución, siembra y matriz | Subir en «Carga de Datos» | `fundo`, `modulo`, `variedad`, `licenciatario`, `campania`, `bloque`, `bloque_campania`, `programacion_tramo`, `perfil`, `curva_perfil`, `wish_list`, `wish_semana`, `curva_ejecucion`, `curva_ejecucion_semana`, `matriz_poda` |
| 2 | BI de cosecha: `BD/BI_Cosecha4.db` (tabla `cosecha`) u origen `archivos/BI_Cosecha2.xlsx` | 171.872 registros por día y válvula, del 26/07/2016 al 16/10/2026 (la `.db`, 11 MB); el `.xlsx` trae 168.269, del 26/07/2016 al 19/09/2026 (8,4 MB) | **Obligatorio** para el Histórico (campañas 16/17 a 25/26, «Otros bloques», TOTAL finca, curvas históricas) | El servidor lee la `.db`; el `.xlsx` se sube a mano | `cosecha` (tal cual) y `cosecha_semana` (resumen) |
| 3 | `archivos/new_historico_podas.parquet` | 301 filas: serie `Real` 241, `Presupuesto` 30, `Final` 30; campañas 16 a 26; ACP 248, QALI 53 | **Obligatorio** para mostrar la poda real en el Gantt | El servidor lo lee en `/api/podas` (solo la serie `Real`) | `poda_real` |
| 4 | Excel maestro F-PYA.001 (`1.- F-PYA.001 Presupuesto Campaña 2027-2028 …xlsx` o `8.- F-PYA.001 Proyección Mensual …xlsx`) | 1,6 y 2,2 MB; hojas `Curvas y Matrices` / `matriz`, `Histórico Cosecha` | **Opcional**: la matriz de poda (12 variedades × 25 semanas = 300 filas) mientras el estándar la traiga vacía; y el detalle «+» de Histórico | «Matriz de poda» y «Detalle del Excel» en «Carga de Datos» | `matriz_poda` (la hoja `Histórico Cosecha` no se lleva a SQLite al inicio) |
| 5 | Trabajo de la persona | precios USD/kg, escenarios, ajustes, curvas propias, tipo de año | No es un archivo | Se guarda en el navegador | `precio`, `escenario*`, `curva_propia*` de la v3 (fase 2, solo si la base reemplaza al navegador) |
| 6 | Parámetros del código | `MODULE_ENGINEER` (ingeniero por módulo), `FENOMENO` (Niño/Niña por campaña), inicio de campaña | No es un archivo | Fijos en `app.js` | `modulo.ingeniero`, `campania.fenomeno`, `parametro` |

**Archivos de `archivos/` que el dashboard no necesita cargar:**
- `2026.08.13 Forecast vs Wish List 2025-2033 …xlsx`: es la fuente del forecast (palta, espárrago, gráficas); el dashboard no lo lee.
- `automatización del forecast_V4_andrea_sept_qali.xlsx`: **el archivo oficial de trabajo** (formato anterior del forecast, mismas hojas). Trae los ajustes del 19/10: Andrea, 26/27 = septiembre (18.727 t) y QALI 27/28 igual al final. No se carga tal cual: `estandarizar_archivo.py` lo convierte a `Presupuesto_Estandar_2026-10-28.xlsx` y ese es el que lee el cargador (corregido el 28/10: antes se cargaba el estándar del 16/10, hecho del forecast original sin esos ajustes).
- `Fechas_Siembra.xlsx` y `Plantilla_Presupuesto_Estandar_v1.xlsx`: la siembra ya viene como primera hoja del estándar; la plantilla está vacía.
- `automatización del forecast_V4.xlsx` (en la raíz): no abre («ZIP inválido»), ya estaba así.
- `BD/Presupuesto_*.db`: copias de la página (`app_payload`), no son datos fuente.

## 3. Desglose por archivo (columna → tabla SQLite)

Los tipos son los de SQLite. «—» = no se guarda (se calcula o no lo usa el dashboard).

### 3.1 `Presupuesto_Estandar` · hoja `Programacion` (355 filas, 18 columnas, 9 campañas, 2 fundos, 15 variedades, 4 breeders)

| Columna del archivo | Ejemplo | Va a | Notas |
|---|---|---|---|
| Año | 25 | — | Dos dígitos del año de inicio; se valida contra `Campaña` |
| Campaña | 25/26 | `campania.campania` · `bloque_campania.campania` | `TEXT` con formato `NN/NN` |
| Fundo | ACP | `fundo.nombre` | Sin distinguir mayúsculas (`Qali` = `QALI`) |
| Mód | 1, 9.1, I+D, Q1 | `modulo.nombre` | Siempre texto: «13» no es «13.1» |
| Variedad | Sekoya Pop | `variedad.nombre` + `variedad.clave` | La clave (minúsculas, sin espacios ni signos) es la que cruza archivos |
| Condición | Convencional | `bloque_campania.condicion` | `Convencional` / `Orgánico` (vacío = desconocida) |
| ha | 46.19 | `programacion_tramo.ha` | |
| kg/Planta | 2.4468 | — | Informativo; la vista `v_presupuesto` lo calcula (hoy 1 nulo) |
| Plantas | 278121 | `programacion_tramo.plantas` | |
| t | 680.505 | `programacion_tramo.toneladas` | kg = t × 1000 (control: 26/27 = 27.424.008 kg) |
| Poda | 2 | `programacion_tramo.poda_semana` | 1 a 52; 0 = fila vacía |
| Instalación | 2 | `programacion_tramo.instalacion` | Solo 29 de 355 filas |
| Licenciatario | NORTH BAY | `programacion_tramo.licenciatario_origen` | No lo usa el dashboard |
| Licenciatario STD | SEKOYA | `licenciatario.nombre` · `bloque_campania.licenciatario_id` | La app lo muestra como **NORTH BAY** (`breederLabel`, `app.js:107`): **propuesta** guardar ya el nombre mostrado y la regla en `parametro` |
| Sector | — (vacío) | `programacion_tramo.sector` | Opcional; activa el filtro Sector |
| Transición | — (vacío) | `programacion_tramo.transicion` | Opcional; manda sobre `Tiempos` |
| Inicio Cosecha | — (vacío) | `programacion_tramo.inicio_cosecha` | Opcional; 1–52 o 17–69 |
| Poda fin | — (vacío) | `programacion_tramo.poda_fin` | Opcional |

Regla: una fila por Fundo + Módulo + Variedad + Condición + Campaña; si un bloque trae varios tramos se guardan todos y `v_presupuesto_bloque` los suma (poda = la del tramo con más toneladas).

### 3.2 `Curva_Proyectada` (6.295 filas) y `Tiempos` (220 filas) → un solo `perfil`

| Hoja · columna | Ejemplo | Va a | Notas |
|---|---|---|---|
| ambas · Fundo | ACP | `perfil.fundo_id` | |
| ambas · Variedad | Test Block | `perfil.variedad_id` | |
| ambas · Sem_Poda | 15 | `perfil.sem_poda` | Clave: Fundo + Variedad + Sem_Poda (220 perfiles) |
| Curva_Proyectada · Item | 1 | `curva_perfil.item` | Semana relativa de cosecha |
| Curva_Proyectada · Curva | 0.00037 | `curva_perfil.curva` | Cada perfil suma 1; celda vacía = `NULL` (2 perfiles de Qali, Sekoya Pop, poda 10, traen 18 vacías) |
| Curva_Proyectada · Sector | Test block | `curva_perfil.sector` | Normalmente vacío |
| Tiempos · Semanas_de_Formación | 33 | `perfil.semanas_formacion` | |
| Tiempos · Semanas_de_Cosecha | 19 | `perfil.semanas_cosecha` | |
| Tiempos · Semana_Campaña | 52 | — | Informativo; el dashboard no lo usa |

### 3.3 Hoja `Curvas en ejecución` (75 filas, 55 columnas)

| Columna | Ejemplo | Va a | Notas |
|---|---|---|---|
| Año | 25 | `curva_ejecucion.campania` | 25 = campaña `25/26` |
| Módulo | 1 | `curva_ejecucion.bloque_id` | Se resuelve con Módulo + Variedad (la hoja no trae fundo ni condición) |
| Variedad | Sekoya Pop | (ídem) | |
| 17, 18 … 52, 1 … 16 (52 columnas) | 0.0013 | `curva_ejecucion_semana.semana` + `.valor` | Una fila por semana; cada curva suma 1. 4 curvas no tienen bloque en Programacion y la app no las usa |

### 3.4 Hoja `Wish List` (87 filas, encabezado en la fila 2)

| Columna | Ejemplo | Va a | Notas |
|---|---|---|---|
| Año | 25 | `wish_list.campania` | |
| Criterio | WISH LIST | `wish_list.criterio` | |
| Condicion | Convencional | `wish_list.condicion` | |
| Aporte_Licenciatario | 1 | `wish_list.aporte_licenciatario` | Redondeado a 6 decimales |
| Licenciatario_STD | HORTIFRUT | `wish_list.licenciatario_id` | |
| Licenciatario_Detallado | HORTIFRUT | `wish_list.licenciatario_detallado` | Entra en la clave única (OZ BLUE viene como «OZ ACP» y «OZ UE») |
| 17 … 52, 1 … 16 (52 columnas) | 0.005 | `wish_semana.semana` + `.valor` | Cada fila suma 1 |

### 3.5 Hojas `Matriz_Poda` (vacía en el estándar) y `Fechas_Siembra` (50 filas)

| Hoja · columna | Ejemplo | Va a | Notas |
|---|---|---|---|
| Matriz_Poda · Variedad | Biloxi | `matriz_poda.variedad_id` | 0 filas hoy: se llena desde el F-PYA.001 |
| Matriz_Poda · Semana | 46 | `matriz_poda.semana` | |
| Matriz_Poda · Año Frío / Neutral / Caliente | 0.98 / 0.93 / 0.41 | `matriz_poda.o_frio`, `o_neutral`, `o_caliente` (original) y `f_*` (los que se usan, con ediciones) | La app usa «Año Neutral» |
| Fechas_Siembra · Fundo, Módulo, Variedad | ACP, 1, Sekoya Pop | `bloque` (se crea si no existía) | 45 bloques con fecha y 5 sin fecha (medido el 14/10) |
| Fechas_Siembra · Siembra | 2024-12-31 | `bloque.siembra` | La Edad = años hasta el 1 de mayo de la campaña |

### 3.6 BI de cosecha (`cosecha`, 13 columnas, un registro por día y válvula)

| Columna del BI | Ejemplo | Va a | Notas |
|---|---|---|---|
| Campaña | 2016 | `cosecha.campana` | Año de inicio (2025 = 25/26) |
| Fecha | 2016-07-26 | `cosecha.fecha` | |
| Semana | 30 | `cosecha.semana` | ISO; la 53 se junta con la 52 al resumir |
| Sector | 6 | `cosecha.sector` | |
| Módulo | 1 | `cosecha.modulo` | |
| Turno · Válvula | 1 · 1 | `cosecha.turno` · `.valvula` | Sirven para tomar la última medida de área y plantas |
| Variedad | VENTURA | `cosecha.variedad` | Viene en mayúsculas: se cruza por la clave |
| Kg Total | 14.38 | `cosecha.kg_total` → `cosecha_semana.kg` | Suma por semana |
| Área · Plantas | 2 · 8928 | `cosecha.area`, `.plantas` → `cosecha_semana.ha_productivas`, `.plantas_productivas` | Última medida de cada válvula, sumada por bloque |
| SemCal · Semana Cosecha | 30 · 1 | `cosecha.semcal`, `.semana_cosecha` | No los usa el cálculo actual |

**Lo que el BI no trae:** Empresa (hoy se asume ACP), Condición ni Licenciatario. En `bloque_campania` la condición queda vacía para esas campañas: no se inventa.

### 3.7 `new_historico_podas.parquet` (8 columnas)

| Columna | Ejemplo | Va a | Notas |
|---|---|---|---|
| serie | Real | `poda_real.serie` | El dashboard usa solo `Real`; `Presupuesto` y `Final` se guardan por si se comparan |
| fundo | ACP | → `bloque_id` | |
| campania | 16.0 | `poda_real.campania` | `16.0` → `16/17` |
| sector · modulo · variedad | 6.0 · 1.0 · Biloxi | `poda_real.sector` + `bloque_id` | En QALI el «módulo» es un lote dentro del sector: el bloque se llama `Q<sector>` (regla de `leer_podas`, `servidor.py:172`) |
| anio_poda · sem_poda | 2015.0 · 47.0 | `poda_real.anio_poda` · `.sem_poda` | Vienen como decimales: se convierten a entero |

### 3.8 Tablas de control (no vienen de un archivo)

`carga` (v3) guarda archivo, hoja, tabla, filas y fecha; **propuesta:** añadir la columna `huella` (hash del archivo) para saltarse lo que no cambió. Las vistas `v_control_*` y `v_control` de la v3 son los controles.

## 4. SQLite o Parquet

**Recomendación: SQLite como base de lectura del servidor; Parquet solo como formato de entrada.**

| Criterio | SQLite | Parquet |
|---|---|---|
| Uniones entre datos (bloque ↔ campaña ↔ curvas ↔ Wish) | Claves y `FOREIGN KEY` | Habría que unir a mano en código |
| Dependencia en el Python portable | `sqlite3` ya viene; el servidor ya lo usa | Necesita `pyarrow` (viene, pero el servidor lo trata como opcional) |
| Escrituras posteriores (escenarios, precios) | Sí, transaccional | Pensado para leer, no para actualizar filas |
| Tamaño de tus datos | BI completo = 11 MB; no es un problema | Comprimiría más, pero no hace falta |
| Controles de calidad | `CHECK`, vistas `v_control_*` | No los trae |
| Lo que ya existe | `BI_Cosecha4.db` y `/api/bd/*` | `new_historico_podas.parquet` y `/api/podas` |

Parquet sí conviene si el equipo que genera el BI prefiere entregar en ese formato (se lee igual que ya se lee el de podas) o para archivar copias comprimidas del BI diario. No hace falta para que el dashboard funcione.

## 5. Cómo cargar al iniciar el servidor (propuesta)

1. **Carpeta `datos/` con los archivos** (o la carpeta de `bd_carpeta.txt`, que el servidor ya sabe elegir). Cada uno se reconoce por patrón de nombre, como hoy el parquet de podas («podas» en el nombre).
2. **Al arrancar, `cargar_datos.py` mira la huella de cada archivo** (hash) contra la tabla `carga`. Si ninguna cambió, no hace nada y el arranque sigue igual de rápido.
3. **Si algo cambió, borra y reescribe las tablas de datos en UNA transacción de SQLite** y corre los 25 controles antes de confirmar: si falla uno grave, SQLite deshace todo y la base anterior sigue servida. (Se eligió la transacción y no un archivo temporal para no tocar el trabajo de la persona que viva en la misma base, sección 5.1.) (`os.replace`) solo si pasan los controles. Si falla, la base anterior sigue sirviendo y el servidor avisa en consola y en `/api/datos/estado`.
4. **Resolver nombres una vez:** fundo, módulo, variedad y breeder se buscan o se crean una sola vez (`variedad_alias` para escrituras distintas); una variedad nueva se avisa, no se adivina.
5. **Controles antes de publicar:** cada curva y cada fila del Wish List suma 1 (± 0,001); kg por campaña contra `campania.kg_control` (26/27 = 27.424.008); toda curva en ejecución con su bloque; las vistas `v_control_*` vacías.
6. **El servidor sirve la base en solo lectura** (`mode=ro`, como hoy) por `/api/datos/*`, con la **misma forma de datos que hoy arma la página** al subir el Excel. Así los cálculos no se tocan: la página pide `/api/datos/estandar` al abrir y llama a las mismas funciones (`buildFromProgramacion` y las demás). Mover cálculos a SQL, si se quiere, es un paso posterior.
7. **Se mantiene la subida manual** en «Carga de Datos» como respaldo, y los escenarios y los precios siguen en el navegador hasta decidir lo contrario.

**El lector de Excel (decidido: `openpyxl`).** El prototipo existente lo usaba y el Python portable no lo traía. Se compararon tres caminos:

| Opción | A favor | En contra |
|---|---|---|
| **A. `openpyxl` copiado a `python_portable/Lib/site-packages` (elegida)** | El cargador y sus 25 controles corren sin reescribirlos; puro Python, 1,2 MB; **probado** con el Python 3.14.5 de la carpeta portable | Una dependencia nueva en la carpeta portable |
| B. Lector `.xlsx` propio con `zipfile` + `ElementTree` | El portable queda como estaba | Hay que escribir y probar ~100 líneas y adaptar el cargador |
| C. Convertir el Excel a CSV y leerlo con `pandas` | — | **No conviene**: `pandas` arrastra `numpy` (archivos binarios grandes y específicos de cada versión de Python); el CSV pierde los tipos (fechas, módulos como «9.1», decimales) y las hojas con encabezado en la fila 2 o con 52 columnas de semanas; y es un paso manual más cada vez |

### 5.1 Escenarios y precios en la misma base (decidido: sí, en `datos/dashboard.db`)

El esquema ya trae sus tablas (`escenario`, `escenario_ajuste`, `curva_propia`, `precio`). Lo que hay que respetar para que conviva con la carga de los archivos:
- **La carga nunca las toca:** solo borra y reescribe las tablas de datos (`TABLAS_DATOS` en `cargar_datos.py`). Probado: un precio y un escenario sobreviven a una recarga.
- **Un ajuste de escenario no debe apuntar a `bc_id`** (el número interno que cambia en cada recarga), sino a la clave natural del bloque: la misma que hoy usa la página (`rowKey`: fundo + módulo + variedad + condición + campaña). Hoy `escenario_ajuste.bc_id` es una clave foránea y **bloquearía una recarga** (SQLite lo rechazaría y la transacción se desharía: falla seguro, pero no recarga). Hay que cambiarlo **antes** de guardar el primer escenario en la base.
- **Escritura:** la API actual abre en solo lectura. Para guardar se necesita una conexión de escritura aparte en el servidor y pasar la base a modo `WAL` (lectores y escritor a la vez). Conviene una copia de seguridad automática de la base antes de cada carga que cambie algo.
- **Mientras tanto** los escenarios y los precios siguen en el navegador; pasan a la base en una fase 2, con un botón «importar lo que tengo en este navegador».

**Cómo probar que no se rompió nada:** cargar desde SQLite y comparar con la carga actual: `probar_build_programacion.js` (41 huellas), 26/27 = 27.424.008 kg y el resto de las pruebas de `docs/herramientas/` deben dar lo mismo que subiendo el Excel.

## 6. Cosas que salieron al revisar los archivos (para resolver antes o durante la carga)

- `Matriz_Poda` del estándar tiene **0 filas**: el cargador la busca solo en los F-PYA.001 de `archivos/`; hoy la saca del número 8 (hoja `matriz`: 300 filas, 12 variedades). El F-PYA número 1 ya no está en la carpeta.
- `Fechas_Siembra` trae variedades que no están en Programacion (Kestrell, Mega Crisp, Mega Early, Mega Gem, «Variedades»); 5 bloques no traen fecha.
- 4 curvas en ejecución no tienen bloque en Programacion (25/26 test block y Q5 Sekoya Pop; 26/27 Mód 12 Mega Early y Mega Gem).
- Test Block poda 52 no tiene perfil exacto: la app usa la semana más cercana y avisa.
- El BI no distingue empresa: Qali no tiene historia en él.
- **BI oficial: `BI_Cosecha4.db`** (decidido el 28/10; llega al 16/10/2026 y trae 3.603 registros más que el `.xlsx`). `BI_Cosecha2.xlsx` ya no está en `archivos/`.
- `serie` del parquet trae tres series; hoy solo se usa `Real`.

## 7. Cómo regenerar los diagramas

Las fuentes están en [diagramas/fuentes/](diagramas/fuentes/) (`datos_flujo.dataflow.json`, `datos_modelo.erd.json`). Con el repo de archify clonado en una carpeta aparte, desde su subcarpeta `archify`:

```bash
node bin/archify.mjs finalize dataflow <fuente>.json <salida>.html --quality showcase
node bin/archify.mjs finalize erd <fuente>.json <salida>.html --quality standard
```

**En esta PC (Windows con Node 22.15)** el comando falla con «Output target changed…» porque `lstat` devuelve `dev = 0` y `fstat` el número real del volumen, y la protección de rutas de archify los toma por archivos distintos. Se resuelve sin tocar el repo precargando [diagramas/fuentes/archify_shim_lstat.mjs](diagramas/fuentes/archify_shim_lstat.mjs):

```bash
NODE_OPTIONS="--import file:///C:/ruta/a/archify_shim_lstat.mjs" node bin/archify.mjs finalize …
```

Con eso las cuatro compuertas de `finalize` (validación, entrega, revisión estricta y navegador real) pasan en los dos diagramas.

## 8. Qué sigue

1. ~~La página lee `/api/datos/estandar` al abrir~~ **Hecho el 28/10** (`datosBD.js`, ver sección 9).
2. ~~Llevar a la base `poda_real` y `cosecha_semana`~~ **Hecho el 28/10** (ver 9.3).
3. ~~Escenarios y precios a la base (sección 5.1)~~ **Hecho el 29/10** (esquema v6, `trabajo_bd.py`, `trabajoBD.js`; entrada (60) de `CAMBIOS_2026-10-07.md`). `escenario_ajuste` ya usa la clave natural del bloque, la base ya no se recrea al cambiar de versión (se conserva este trabajo, con respaldo) y la escritura va por `PUT /api/trabajo` con una conexión aparte. Se dejó el modo de diario normal de SQLite (no WAL): los lectores en solo lectura esperan unos segundos si coinciden con una escritura, y las escrituras son pequeñas. El 29/10 (entrada (61), esquema v7) se sumaron las curvas propias y el tipo de año. El mismo día (entrada (62)) se sumó el escenario elegido como presupuesto. Quedan fuera solo las preferencias de pantalla y el escenario actual sin guardar (siguen en el navegador).

## 9. Lo construido el 28/10 (verificado)

| Qué | Dónde | Prueba |
|---|---|---|
| `openpyxl` + `et_xmlfile` en el Python portable | `python_portable/Lib/site-packages` | `python_portable\python.exe -c "import openpyxl"` |
| Esquema vigente (v3 + `carga.huella`) | [esquema_datos.sql](../esquema_datos.sql) | carga sin error; 24 tablas |
| Cargador: huella, una transacción, controles, informe | [cargar_datos.py](../cargar_datos.py) | 1,2 s la primera vez; **las 24 tablas y las 9 vistas idénticas a las del prototipo**; la segunda vez se omite |
| El prototipo, ahora una envoltura del cargador | [herramientas/cargar_estandar_a_sqlite.py](herramientas/cargar_estandar_a_sqlite.py) | mismo comando, 23 controles bien y 2 avisos de datos, tablas idénticas con y sin `--matriz` |
| Carga al iniciar y `/api/datos/estado`, `/api/datos/estandar` | [servidor.py](../servidor.py) | arranque real con el Python portable en el puerto 8799: 16.133 filas en 1,14 s; segundo arranque «sin cambios»; sin archivos o con un Excel dañado solo avisa y el servidor sigue |
| Prueba del cargador y de la API | [herramientas/test_cargar_datos.py](herramientas/test_cargar_datos.py) | 6 bloques de comprobaciones: carga, huella, reversa si falla un control, trabajo de la persona intacto, la API = las hojas del Excel (mismas filas, orden y valores) y el servidor HTTP (200, 403 por Host ajeno, 404) |

Cómo usarlo: reiniciar el servidor con `iniciar_servidor.bat` (carga solo); `python_portable\python.exe cargar_datos.py --forzar` para cargar a mano; `servidor.py --sin-carga` para no cargar al iniciar.

**Límites de la prueba:** la modificación «aporte del Wish a 2 decimales» no se detecta porque todos los aportes del archivo son números redondos (0; 0,3; 0,5; 0,7; 1); el trabajo de la persona se probó con `precio` y `escenario`, no con `escenario_ajuste` (ver 5.1); la página consume la API desde `datosBD.js` (ver abajo).

### 9.1 La página lee la API (`datosBD.js`, 28/10)

| Qué | Dónde | Prueba |
|---|---|---|
| El armado del presupuesto separado de la lectura del Excel | `buildBudgetFromSheets` en `app.js` (`buildBudgetFromEntries` ahora solo lee hojas y lo llama); `wishFromGrid` en `wishlist.js`; `podaMatrixSet` en `matrizPoda.js` | `probar_build_programacion` 41/41 huellas idénticas |
| Lectura automática al abrir, barra y reglas | `datosBD.js` + `#datosBd` en `index.html` | `herramientas/probar_datos_servidor.js`: 11 comprobaciones, el presupuesto de la API = el del Excel (filas, curveTable, podaMeta, Wish, productividad, estadísticas) |

Reglas: se lee si el navegador no tiene presupuesto; se vuelve a leer si el guardado viene del servidor y cambió la huella (o la versión del lector); un presupuesto subido a mano no se pisa y la barra ofrece «Usar los del servidor». Fechas de siembra y matriz de poda: solo si están vacías o ya venían del servidor; una matriz con ediciones a mano nunca se pisa. Sin servidor (doble clic o servidor estático) no hace nada.

**Diferencia conocida con el Excel:** la base no guarda las curvas en ejecución sin bloque en Programacion (la del «Test Block · Varios»): el Excel da 75 curvas y la base 74; no se usan, y el aviso «sin bloque» de la ventana de calidad de datos trae una línea menos. La suma de la curva Wish difiere en el 17.º decimal (se compara redondeado a 12).

### 9.2 Corrección: el oficial es el V4 «andrea_sept_qali» (28/10)

El cargador leía `Presupuesto_Estandar_2026-10-16.xlsx`, generado del forecast original (26/27 = 27.424 t). El oficial incluye los ajustes del 19/10 (26/27 = 18.727 t de septiembre). Se generó `archivos/Presupuesto_Estandar_2026-10-28.xlsx` con `estandarizar_archivo.py --forecast "automatización del forecast_V4_andrea_sept_qali.xlsx" --siembra archivos/Fechas_Siembra.xlsx` (el cargador toma el `Presupuesto_Estandar_*` más reciente por nombre; la matriz de poda sigue saliendo del F-PYA.001). El control «Kg 26/27 = base oficial» pasó de 27.424.008 a **18.727.481** (`KG_26_27_OFICIAL` en `cargar_datos.py`): sin esa actualización el cargador rechazó el archivo nuevo y dejó la base anterior intacta, como debe.

Comprobación: la página con la API tiene 349 bloques y **0 kg y 0 diferencias semana a semana** contra la lectura directa del oficial con `readBudgetWorkbook`. Kg por campaña: 25/26 25.478.714 · 26/27 18.727.481 · 27/28 39.426.876 · 28/29 47.208.376 · 29/30 59.376.062 · 30/31 61.726.648 · 31/32 71.266.713 · 32/33 78.621.466 · 33/34 86.539.650. Curvas en ejecución: 81 en la base (74 + las 7 de QALI 27/28).

### 9.3 El BI de cosecha y las podas en la base (esquema v5, 28/10)

| Qué | Dónde | Prueba |
|---|---|---|
| Lectura del BI y del parquet, compartida por el servidor y el cargador | [cosecha_bi.py](../cosecha_bi.py) | — |
| `cosecha_semana` (8.385 filas) y `poda_real` (301 filas: 241 Real + 30 Presupuesto + 30 Final) | [cargar_datos.py](../cargar_datos.py), [esquema_datos.sql](../esquema_datos.sql) v5 | 7 controles nuevos (filas, kg, ha y plantas de la base = los del BI / el parquet), en [controles_datos.py](../controles_datos.py) |
| `/api/datos/historico`; `/api/podas` sale de la base | [servidor.py](../servidor.py) | [herramientas/test_cargar_historicos.py](herramientas/test_cargar_historicos.py), 27 comprobaciones |
| `dashboard.db` en el selector de Histórico | [historicoBD.js](../historicoBD.js) v4 | página real: 8.385 filas, 0 diferencias contra `/api/bd/historico` |

Decisiones y límites:
- **El BI no distingue empresa** (se asume ACP, igual que el histórico de siempre), **ni condición ni breeder**: `bloque_campania.condicion = ''` y sin licenciatario. Un bloque que está en el presupuesto y en el BI es el mismo `bloque`; sus filas del BI cuelgan de una `bloque_campania` con condición vacía.
- **Hectáreas y plantas** van en la primera semana de cada campaña + módulo + variedad + sector (no se repiten); t/ha y kg/planta se calculan al leer. La vista `v_historico_bloque` ahora suma (antes `MAX`).
- **Variedades:** la base guarda UNA escritura por variedad (la del presupuesto, o la del BI si solo está allí: 63 variedades nuevas). La página muestra «Biloxi» donde el BI traía «BILOXI»; todo cruce de la página es por clave, así que no cambia ningún dato. Dos escrituras del BI con la misma clave («FCM15 - 005- 2022» y «FCM15 - 005 - 2022») quedan como una; no coinciden en ningún módulo + campaña + sector, así que no se suman filas.
- **Módulos:** son únicos sin importar mayúsculas, así que «Incubadora» y «Test Block» del BI quedan como «INCUBADORA» y «TEST BLOCK» del presupuesto (vivero/test/incubadora se reconocen sin importar mayúsculas).
- **Campañas:** `campania` pasa de 9 a 18 (16/17 a 33/34). `v_total_campania` suma el BI solo en las campañas que el presupuesto no trae.
- **Si el BI o el parquet están dañados** la carga no se hace y la base anterior sigue, diciendo cuál archivo (antes del cambio habría tirado excepción). Si faltan, se carga el presupuesto y se avisa. Sin `pyarrow`, `poda_real` queda vacía y se avisa.
- **Qué BI:** el `.db` más reciente de la carpeta de bases con tabla `cosecha` (hoy `BI_Cosecha4.db`); el parquet, el más reciente con «podas» en el nombre en esa carpeta o en `archivos/`. Ambos entran en la huella.
- Cambiar de versión del esquema (4 → 5) recrea `datos/dashboard.db` (todavía no guarda trabajo de la persona). **Antes de guardar escenarios y precios en la base hay que dejar de recrearla** y migrar con `ALTER`/copias.
