# Bosquejo de la base SQLite del dashboard (versión 2, normalizada)

> **21/10/2026:** el esquema vigente es la **versión 3** ([BOSQUEJO_SQLITE_v3_estandar.sql](BOSQUEJO_SQLITE_v3_estandar.sql)), ajustada al cargar el archivo estandarizado; qué cambió y por qué está en [REVISION_ESTANDAR_PARA_SQLITE_2026-10-21.md](REVISION_ESTANDAR_PARA_SQLITE_2026-10-21.md). Lo que sigue describe la versión 2.

Actualizado el 14/10/2026. El script es [BOSQUEJO_SQLITE_v2_normalizado.sql](BOSQUEJO_SQLITE_v2_normalizado.sql) (corre tal cual en SQLite).
La versión 1 ([BOSQUEJO_SQLITE.sql](BOSQUEJO_SQLITE.sql), una tabla por archivo) queda solo para comparar.
**No es el esquema de ningún data warehouse**: sale de la plantilla `Datos_Dashboard.xlsx` propuesta ([ORIGEN_DE_DATOS_PLANTILLA.md](ORIGEN_DE_DATOS_PLANTILLA.md)) y de lo que hoy la app guarda en el navegador. Es un borrador, no está conectado a la app.

## 1. Por qué normalizar (lo medido en tus archivos)
Los archivos repiten las mismas cosas (fundo, módulo, variedad, condición, breeder) en cada fila y en cada archivo:

| Archivo | Filas | Lo que realmente contiene |
|---|---|---|
| `Programacion` | 355 | 66 bloques, 15 variedades, 34 módulos, 4 breeders, 2 fundos |
| `Curva_Proyectada` | 6.295 | 19 combinaciones fundo + variedad y 220 perfiles (fundo + variedad + semana de poda) |
| `Tiempos` | 220 | los mismos 220 perfiles |
| `Historico` (BI resumido) | 8.155 | 133 bloques de ACP, 68 variedades, 22 módulos |
| `Fechas_Siembra` | 50 | 50 bloques (17 no están en el presupuesto; 47 están en el histórico) |
| `Matriz de poda` | 300 | 12 variedades |
| **Todos juntos** | | **72 variedades distintas** (solo 15 en el presupuesto) |

Con una tabla por archivo, la misma variedad o el mismo bloque se guardan varias veces y **pueden escribirse distinto en cada archivo**. Ya pasa: el forecast trae `Qali` en Programacion y `QALI` en Curva_Proyectada y Tiempos, y el BI trae `BILOXI` donde el presupuesto trae `Biloxi`. En el modelo normalizado cada cosa existe **una vez** y lo demás la referencia.

## 2. El modelo: maestros, relación y hechos

| Capa | Tablas | Qué guarda |
|---|---|---|
| **Maestros** (quiénes son) | `fundo`, `modulo` (con su ingeniero y si es vivero), `variedad` + `variedad_alias`, `licenciatario`, `campania` (con fenómeno, tipo de año y kg de control), `bloque` (módulo + variedad, con sector y fecha de siembra) | Una fila por cosa, sin importar cuántos archivos la nombren |
| **Relación** | `bloque_campania` | Qué **condición** y qué **breeder** tiene cada bloque en cada campaña (el histórico del BI la deja en blanco, no se inventa) |
| **Hechos** (lo que se mide) | `programacion_tramo` (presupuesto), `cosecha_semana` (histórico), `perfil` + `curva_perfil` (Tiempos y Curva_Proyectada juntos), `wish_list` + `wish_semana`, `matriz_poda`, `precio` | Solo números y referencias a los maestros |
| **Trabajo de la persona** | `escenario`, `escenario_ajuste`, `curva_propia` + `curva_propia_semana` | Lo que hoy vive en el navegador |
| **Control** | `parametro`, `carga` | Constantes del código y qué archivo se cargó, cuándo y cuántas filas |

Uniones que hacen el trabajo: `bloque` → `modulo` → `fundo`; `bloque` → `variedad`; `bloque_campania` → `bloque` y `campania`; `programacion_tramo` y `cosecha_semana` → `bloque_campania`; `perfil` → `fundo` y `variedad`; `wish_list` → `campania` y `licenciatario`; `escenario_ajuste` → `bloque_campania`.

### Qué cambió frente a la versión 1
- **`Tiempos` y `Curva_Proyectada` son una sola entidad** (`perfil`): comparten clave y coinciden en 220 perfiles. Los tiempos son columnas del perfil y la curva son sus filas hijas.
- **Presupuesto e histórico comparten `bloque_campania`**: hectáreas, plantas, condición y breeder se guardan en un solo sitio por bloque y campaña. Antes cada tabla los traía por su cuenta.
- **El módulo (con su ingeniero) y el bloque son tablas propias**: la fecha de siembra y el sector dejan de ser un archivo aparte y pasan a ser un dato del bloque.
- **`variedad_alias`:** una variedad que se escribe de varias formas se unifica **una sola vez** y vale para todos los archivos.
- **Fundo, módulo y breeder se comparan sin distinguir mayúsculas** (`Qali` = `QALI`).
- **`campania`** guarda lo que estaba disperso (fenómeno, tipo de año, kilos de control).

## 3. De qué archivo sale cada tabla (un archivo llena varias; una tabla recibe de varios)
| Archivo / hoja | Llena |
|---|---|
| `Programacion` | `fundo`, `modulo`, `variedad`, `licenciatario`, `campania`, `bloque`, `bloque_campania`, `programacion_tramo` |
| `Curva_Proyectada` y `Tiempos` | `fundo`, `variedad`, `perfil`, `curva_perfil` |
| `Wish List` | `licenciatario`, `campania`, `wish_list`, `wish_semana` |
| `Historico_Cosecha` (BI resumido) | `fundo`, `modulo`, `variedad`, `campania`, `bloque`, `bloque_campania`, `cosecha_semana` |
| `Fechas_Siembra` | `bloque.siembra` (crea el bloque si no existía) |
| `Matriz de poda` | `variedad`, `matriz_poda` |
| `Ingenieros` (hoy en el código) | `modulo.ingeniero` |
| Precios, escenarios, curvas propias, tipo de año | `precio`, `escenario*`, `curva_propia*`, `campania.tipo_anio` |

Al cargar, cada nombre se **resuelve o se crea una vez** (fundo, módulo, variedad, breeder) y, si es nuevo, se avisa («variedad nueva: FCM17 - 132: ¿es nueva o es otra escritura de una que ya existe?»; la respuesta se guarda en `variedad_alias`).

## 4. Probado con tus archivos reales (en memoria y en un archivo temporal, sin tocar el proyecto)
- El script crea todas las tablas y vistas sin error.
- Se cargaron **355 filas de presupuesto, 6.295 de curva, 220 de tiempos, 8.155 de histórico, 50 de siembra y 300 de matriz**.
- **26/27 = 27.424.008 kg**, y 25/26 = 25.478.714 y 16/17 = 254.468 kg, iguales a los del dashboard (el control da 0,24 kg de diferencia por decimales).
- Maestros resultantes: 2 fundos, 38 módulos, 72 variedades, 4 breeders, 18 campañas, **169 bloques** (66 en el presupuesto, 39 solo en el histórico, 64 de vivero/test/incubadora) y 706 combinaciones bloque + campaña + condición.
- 5 combinaciones tienen más de un tramo de presupuesto (Qali Q2 y Q3 Sekoya Pop): se guardan todos y `v_presupuesto_bloque` los suma.
- Los 220 perfiles tienen curva y tiempos y todos suman 1; **2 perfiles (Qali, Sekoya Pop, poda 10) traen 18 celdas de curva vacías**: se guardan vacías (no se inventa un 0) y `v_control_perfil` las marca.
- **Siembra:** 45 bloques con fecha y 5 sin fecha.

## 5. Pendiente
- Cargar de verdad `wish_list`, `ingeniero` (`modulo.ingeniero`), `precio` y `parametro` (el esquema está; no se probaron).
- Definir las **equivalencias de variedad** (`variedad_alias`): hay 72 nombres entre todos los archivos y varios parecen la misma variedad (por ejemplo `FCM15 - 005- 2022`/`2023`, `EUREKA SONRISE`/`SUNRISE`); decide quien conoce las variedades.
- Qué significa la columna «Instalación» del forecast (se guarda tal cual).
- Si la base reemplaza a `localStorage` o solo exporta e importa un `.db` (ver [INVESTIGACION_BASE_LOCAL_Y_ESTANDAR_DE_ARCHIVOS.md](INVESTIGACION_BASE_LOCAL_Y_ESTANDAR_DE_ARCHIVOS.md)).
- Si existe un data warehouse real con otro esquema, traerlo para compararlo con este.
