# Forecast Arándano: Ingesta Operativa, Versionado de Cortes Acumulativos y Puente Proceso → Forecast

**Fecha:** 23/11/2026 · **Estado:** diseño aprobado en sesión de lluvia de ideas; pendiente de revisión final antes del plan de implementación. **Sin código de implementación todavía.**

---

## 1. Problema y objetivo

El MVP Fase 1 de **Forecast Arándano** ya lee un corte único desde `datos/forecast/*.parquet` → `datos/forecast_arandano.db`, pero hoy tiene tres brechas operativas:

1. **Ingesta manual por consola:** actualizar datos de una campaña presupuestada o agregar una campaña futura (ej. `40/41`) exige correr `forecast_arandano.py` en terminal y sobrescribe por completo el archivo anterior.
2. **Sin historial de cortes ni comparación:** no existe respaldo histórico de cortes anteriores ni forma de comparar cómo evolucionó el Forecast entre dos fechas (por ejemplo, corte de noviembre vs corte de diciembre). Además, replicar el esquema de una carpeta con muchos `.parquet` por versión (como `datos/versiones/`) llenaría el disco de decenas de archivos dispersos.
3. **Aislamiento total respecto al proceso diario (*Escenarios y Wish List*):** aunque el presupuesto y los escenarios de poda se ajustan semanalmente en `Escenarios y Wish List` (`datos/dashboard.db`), hoy no hay un mecanismo auditable para comparar esos ajustes contra el Forecast ni para publicar una campaña presupuestada/aprobada hacia el Forecast.

**Objetivo:** construir un sistema operativo limpio y aislado (solo cultivo **Arándano**, sin modificar `datos/dashboard.db`) que permita:
1. Actualizar campañas presupuestadas o añadir campañas nuevas en el Forecast subiendo un Excel (completo o parcial) **o** sincronizando desde *Escenarios y Wish List*.
2. Guardar cada corte (automático o con nombre oficial) dentro de **5 archivos `.parquet` acumulativos fijos** (sin multiplicación de archivos), con poda automática de cortes automáticos antiguos.
3. Previsualizar diferencias bloque a bloque antes de publicar, comparar cualquier corte contra el vigente, restaurar cortes anteriores y eliminar cortes oficiales con compactación automática.

---

## 2. Decisiones aprobadas por el usuario (23/11/2026)

| Tema | Decisión |
|---|---|
| Flujo de actualización | **Híbrido:** subir Excel de Forecast (completo o parcial por campaña) **y** sincronizar una campaña presupuestada o un escenario guardado desde *Escenarios y Wish List* hacia el Forecast |
| Regla de reemplazo | **Merge selectivo por `(campaña, versión)`** (`OPERACIONES` / `COMERCIAL`): solo se reemplazan las campañas y tipos incluidos en la carga/sincronización, conservando intactas el resto de campañas y el `Wish List` si no cambió |
| Puente `Proceso ↔ Forecast` | **Comparador bloque a bloque + Traspaso `Proceso → Forecast`:** primero se revisan las brechas exactas contra el Forecast actual y, al confirmar, se publica esa campaña generando un corte automático previo de respaldo |
| Estrategia de almacenamiento | **Enfoque A · Parquets acumulativos fijos:** siempre los mismos **5 archivos `.parquet`** con columna `corte_id` + compresión `zstd` + poda automática de `> 5` cortes automáticos |
| Precisión numérica | Almacenamiento interno con precisión completa (`8` decimales en Parquet/SQLite y flotantes exactos en memoria); visualización en UI a **2 decimales (`0.00`)** |
| Aislamiento | `datos/dashboard.db` es de **estricta solo lectura**; todo estado nuevo vive en `datos/forecast/` y `datos/forecast_arandano.db` |

---

## 3. Almacenamiento acumulativo en Parquet (Enfoque A · sin proliferación de archivos)

### 3.1 Archivos fijos en `datos/forecast/`
Sin importar cuántos cortes se acumulen en el tiempo, en `datos/forecast/` siempre existirán **5 archivos Parquet fijos** (compresión `zstd`) más `forecast_meta.json`:

| Archivo | Rol | Clave lógica |
|---|---|---|
| `forecast_cortes.parquet` | Catálogo de cortes (automáticos y oficiales) | `corte_id` |
| `forecast_arandano_filas.parquet` | Filas de bloques y Wish List de todos los cortes | `(corte_id, fila_id)` |
| `forecast_arandano_semanas.parquet` | Toneladas semanales (`> 0`) de todos los cortes | `(corte_id, fila_id, orden_sem)` |
| `forecast_arandano_param_enos.parquet` | Tabla paramétrica `Hoja4` por corte | `(corte_id, param_id)` |
| `forecast_arandano_alertas.parquet` | Alertas de auditoría por corte | `(corte_id, alerta_id)` |
| `forecast_meta.json` | Metadatos rápidos del corte activo (`corte_activo_id`, `archivo_origen`, `totales_control`, `campanias`, `huella_corte_activo`) | — |

### 3.2 Esquema de `forecast_cortes.parquet`
| Columna | Tipo | Descripción |
|---|---|---|
| `corte_id` | `string` | Identificador único: `<AAAAMMDD-HHMMSS>_<slug>` (ej. `20261123-134500_base-nov-18`) |
| `nombre` | `string` | Nombre legible (1 a 80 caracteres) |
| `tipo` | `string` | `'automatico'` o `'oficial'` |
| `creado_en` | `string` | ISO-8601 (`YYYY-MM-DDTHH:MM:SS`) |
| `origen` | `string` | `'excel_completo'`, `'excel_parcial'`, `'puente_proceso'`, `'restauracion'`, `'manual'` o `'migracion_v1'` |
| `origen_detalle` | `string` | Nombre del archivo `.xlsx`, nombre del escenario sincronizado o corte restaurado |
| `motivo` | `string` | Nota o motivo del corte (opcional, hasta 200 caracteres) |
| `campanias_tocadas` | `string` | JSON array de campañas modificadas/añadidas en esa operación (ej. `["26/27"]`) |
| `campanias_totales` | `string` | JSON array de todas las campañas contenidas en el corte |
| `totales_json` | `string` | JSON con `acp_t`, `qali_t`, `wl_t`, `acp_ha`, `qali_ha` por campaña (permite listar y resumir sin leer `filas.parquet`) |
| `num_filas` | `int64` | Total de filas en `forecast_arandano_filas.parquet` para este corte |
| `huella` | `string` | SHA-256 canónico del contenido (`filas + semanas + param_enos`) para deduplicación |
| `es_activo` | `bool` | Exactamente **un** corte tiene `es_activo = True` |

En las 4 tablas de detalle (`filas`, `semanas`, `param_enos`, `alertas`) se añade la columna `corte_id: string` manteniendo intactas todas las columnas actuales del MVP Fase 1.

### 3.3 Migración automática transparente (v1 → v2)
Al leer `datos/forecast/` por primera vez tras la actualización:
- Si `forecast_cortes.parquet` no existe y `forecast_arandano_filas.parquet` no trae columna `corte_id`, se ejecuta automáticamente una **migración única atómica**:
  - Asigna `corte_id` inicial (ej. `20261123-000000_corte-inicial`), `tipo = 'oficial'`, `origen = 'migracion_v1'`, `es_activo = True`.
  - Reescribe los 5 Parquets con `corte_id` + `zstd` y sincroniza `datos/forecast_arandano.db`.
  - El usuario no pierde ningún dato ni debe volver a correr el conversor del Excel inicial.

### 3.4 Invariantes de seguridad, atomicidad y retención
- **Escritura atómica:** toda modificación escribe primero en archivos temporales hermanos (`*.parquet.tmp` y `forecast_meta.json.tmp`) dentro de `datos/forecast/` y, solo si todos se escribieron sin error, ejecuta `os.replace()` secuencial. Si algo falla, se eliminan los `.tmp` y los 5 Parquets originales quedan intactos.
- **Exclusión mutua:** todas las operaciones de escritura adquieren un `threading.Lock` en `forecast_cortes.py`; si llega una petición concurrente, el servidor responde HTTP `409 Conflict`.
- **Deduplicación de respaldos automáticos:** antes de crear un corte automático de respaldo («antes» de una carga, traspaso o restauración), si el corte automático más reciente ya tiene exactamente la misma `huella` que el estado vigente, se reutiliza sin duplicar filas. (En una restauración, en cambio, siempre se registra el nuevo corte activo con `origen = 'restauracion'` para mantener trazabilidad lineal).
- **Poda automática (`MAX_CORTES_AUTOMATICOS = 5`):** tras cada operación que crea un corte automático, si hay más de 5 cortes con `tipo == 'automatico'` (y `es_activo == False`), se eliminan los más antiguos por `creado_en` y se compactan los 5 Parquets en la misma escritura. Los cortes `oficial` nunca se podan solos.
- **Sincronización SQLite vivo (`datos/forecast_arandano.db`):** las tablas operativas (`forecast_fila`, `forecast_semana`, `forecast_param_enos`, `forecast_alerta`) siempre contienen **únicamente el corte activo** (`es_activo = True`) para mantener respuestas `< 10 ms` en `/api/forecast/datos`. Se añade además la tabla `forecast_corte` con el catálogo de `forecast_cortes.parquet` para consultas instantáneas de historial.

---

## 4. Flujo 1 · Ingesta operativa de Excel de Forecast (completo o parcial)

### 4.1 Qué archivos acepta
1. **Excel completo de Forecast:** mismo formato que `2026.11.18 Forecast vs Wish List...xlsx` (hoja `BD_ARA` + opcional `Hoja4` + opcional `MANTENEDOR`).
2. **Excel parcial de actualización o nuevas campañas:** cualquier `.xlsx` con hoja `BD_ARA` que contenga solo 1 o más campañas (por ejemplo, actualización de `27/28` o campaña nueva `40/41`). El lector detecta automáticamente la fila de encabezados escaneando las filas `1..15` de `BD_ARA` hasta hallar la fila que contenga `Fundo`, `Variedad` y (`t` o `ha`).
- En ambos casos, **solo se procesan hojas de Arándano** (`BD_ARA`, `Hoja4`, `MANTENEDOR`); cualquier hoja de Palta o Espárrago se ignora por completo.

### 4.2 Previsualización obligatoria (`POST /api/forecast/cargar/previsualizar`)
El usuario selecciona el archivo `.xlsx` en el navegador (o elige un archivo de `archivos/forecast/` si existe) y puede escoger modo:
- **`merge_selectivo` *(por defecto)*:** actualiza únicamente los pares `(campaña, versión)` presentes en el archivo y añade cualquier campaña nueva (`ej. 40/41`).
- **`reemplazar_todo`:** reemplaza todas las campañas del corte activo por las del archivo (disponible cuando el Excel trae múltiples campañas y el usuario quiere sustituir el horizonte completo).

El servidor parsea el Excel en un archivo temporal en memoria/temp (sin escribir en `datos/forecast/`) y devuelve:
- `valido` (`bool`) y lista de `errores_bloqueantes` (ej. falta `BD_ARA`, 0 filas de Arándano, archivo corrupto).
- `campanias_actualizadas`: campañas que ya existen en el corte activo y cambiarán (con `versiones`: `OPERACIONES` y/o `COMERCIAL`, `t_antes`, `t_despues`, `delta_t`, `ha_antes`, `ha_despues`, `delta_ha`).
- `campanias_nuevas`: campañas que no existían en el corte activo (con `t_nueva`, `ha_nueva`, `filas`).
- `campanias_conservadas`: campañas del corte activo que **no** se tocarán.
- `actualiza_hoja4`: `true` si el archivo trajo tabla `Hoja4` válida (`false` → se conservan los parámetros `Hoja4` vigentes).
- `alertas`: alertas de auditoría detectadas sobre los datos entrantes (mismas reglas actuales de `forecast_arandano.py`).

Al confirmar, el cliente envía nuevamente el archivo en `POST /api/forecast/cargar/aplicar` (flujo sin estado en memoria del servidor, inmune a reinicios).

### 4.3 Aplicación confirmada (`POST /api/forecast/cargar/aplicar`)
1. Adquiere candado (`409` si ocupado).
2. Garantiza un **corte automático de respaldo («antes»)** del estado vigente si no tiene ya uno con la misma huella.
3. Ejecuta el **Merge selectivo por `(campaña, versión)`**:
   - Toma las filas/semanas del corte activo **excluyendo** los pares `(campaña, version)` presentes en los datos entrantes (o descarta todo si `modo == 'reemplazar_todo'`).
   - Inserta las filas/semanas entrantes reasignando `fila_id` consecutivos `1..N` dentro del nuevo corte.
   - Si el archivo trajo `Hoja4` válida, actualiza `param_enos`; de lo contrario conserva `param_enos` del corte activo.
   - Recalcula las alertas de auditoría y los `totales_control` sobre el conjunto resultante unificado.
4. Crea el nuevo corte activo (`tipo = 'oficial'` si el usuario dio nombre, o `tipo = 'automatico'` si no), aplica poda de automáticos (`> 5`), escribe atómicamente los 5 Parquets y sincroniza `datos/forecast_arandano.db`.

---

## 5. Flujo 2 · Puente `Proceso (Escenarios y Wish List) → Forecast`

### 5.1 Principio: cero duplicación de lógica de escenarios
*Escenarios y Wish List* ([escenario.js](file:///d:/Proyecctos/Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE/escenario.js)) ya resuelve con exactitud la matriz de poda, tipo de año (`frio`/`neutral`/`caliente`), curvas en ejecución, curvas propias y ajustes por bloque mediante `curveForRow(r, o, conPoda)` y `baseCurveFor(r, conPoda)`.

Por tanto, el módulo `forecastPuente.js` extrae las filas ya calculadas para la campaña y fuente elegidas directamente desde el motor en memoria del dashboard (sin reimplementar 500 líneas de fórmulas en Python):
- **Fuentes seleccionables:**
  1. `Presupuesto base` (`baseCurveFor(r, true)`).
  2. `Escenario actual (con ajustes sin guardar)` (si hay `state.overrides` activos).
  3. Cualquier escenario guardado en `state.scenarios` (`curveForRow(r, scenario.overrides[rowKey(r)] || {}, true)`).

### 5.2 Mapeo exacto de campos (`Proceso → Forecast`)
| Campo en *Escenarios* (`row` + `curveForRow`) | Campo en `forecast_fila` / `forecast_semana` | Regla de transformación |
|---|---|---|
| `r.company` | `fundo` | Normalizado (`ACP`, `Qali`) |
| `r.campaign` | `campania`, `anio` | `'26/27'` → `campania='26/27'`, `anio=26` |
| `r.module` | `modulo` | Texto limpio (`'1'`, `'9.1'`, `'I+D'`, `'Q1'`) |
| `r.variety` | `variedad` | Nombre oficial |
| `r.condition` | `condicion` | `'Convencional'` o `'Orgánico'` |
| `r.breeder` | `licenciatario`, `licenciatario_std` | Breeder STD del presupuesto |
| `r.ha_prod` | `ha` | Flotante exacto (`0.0` si nulo) |
| `r.plants` | `plantas`, `plantas_ha` | `plantas_ha = plantas / ha` si `ha > 0` |
| `sum(curva_kg) / 1000` | `toneladas`, `acumulado` | Conversión exacta `kg → t` |
| `toneladas / ha` | `t_ha` | `None` si `ha <= 0` |
| `sum(curva_kg) / plantas` | `kg_planta_ajustado`, `kg_planta` | `None` si `plantas <= 0`; si `plantas > 0`, `kg_planta = kg_planta_ajustado / impacto` cuando `impacto > 0` |
| `podaEfectiva(r, o)` | `poda` | Semana entera `1..52` |
| Semanas `1..52` (`kg > 0`) | `forecast_semana` (`orden_sem`, `semana_num`, `toneladas`) | `w >= 18 → orden_sem = w - 16`; `1 <= w <= 16 → orden_sem = w + 36`; `w == 17 → orden_sem = 53` (`Sem 17 (fin)`); `toneladas = kg / 1000` |

**Herencia de campos propios del Forecast (no presentes en `Escenarios`):**
Al cruzar por clave natural normalizada `(campania, fundo, modulo, variedad, condicion)` contra el corte activo del Forecast:
- `fase_enos` e `impacto`: se heredan del bloque/campaña existente en el Forecast (si la campaña es completamente nueva, se usa `fase_enos = 'Neutro'`, `impacto = 1.0`).
- `fecha_siembra`, `num_campania`, `opcion`: se heredan del bloque existente en el Forecast (o `fecha_siembra` desde `SOWING` del dashboard si existe; `opcion = 'A'`).
- **Múltiples tramos de un mismo bloque en `Escenarios`:** si `Programacion` trae 2+ tramos con igual `(fundo, modulo, variedad, condicion)` en la misma campaña, el puente los agrupa por clave natural sumando `ha`, `plantas`, `toneladas` y sumando semana a semana sus curvas antes de comparar/publicar (evitando filas duplicadas en el Forecast).

### 5.3 Opciones explícitas de seguridad en el traspaso
1. **`alcance_version`:**
   - `'OPERACIONES'` *(por defecto)*: actualiza solo oferta operativa y deja intacto el `Wish List` del Forecast.
   - `'OPERACIONES_Y_WL'`: actualiza también las filas `COMERCIAL` (`Wish List`) de esa campaña si el presupuesto del dashboard trae `wish_list` para ella.
2. **`conservar_bloques_solo_forecast` (`true` por defecto):**
   - Si en el Forecast existen bloques de esa campaña que **no** están en el conjunto enviado desde *Escenarios* (por ejemplo, si el escenario no trae `Qali` o un bloque específico), cuando es `true` esos bloques se **conservan**; cuando es `false` se reemplaza la lista completa de bloques de esa campaña. En el comparador previo siempre se muestran explícitamente etiquetados como **`Solo en Forecast (se conserva)`** o **`Solo en Forecast (se eliminará)`**.

### 5.4 Comparador bloque a bloque previo y publicación
1. **`POST /api/forecast/puente/previsualizar`:** recibe `{ campania, fuente_nombre, filas_operaciones, filas_wl?, alcance_version, conservar_bloques_solo_forecast }`. No modifica nada; devuelve:
   - Resumen de campaña: `t_forecast`, `t_proceso`, `delta_t`, `ha_forecast`, `ha_proceso`, `delta_ha`, `bloques_modificados`, `bloques_nuevos`, `bloques_solo_forecast`.
   - Tabla bloque a bloque (`filas_diff`): cada `(fundo, condicion, modulo, variedad)` con `t_forecast`, `t_proceso`, `delta_t`, `ha_forecast`, `ha_proceso`, `delta_ha`, `kpl_forecast`, `kpl_proceso`, `estado` (`'igual' | 'modificado' | 'nuevo' | 'solo_forecast'`), ordenada por `|delta_t|` descendente.
2. **`POST /api/forecast/puente/aplicar`:** recibe el mismo payload + `{ nombre_corte?, motivo? }`, valida todos los números (sin `NaN`/`Infinity`, `ha >= 0`, `toneladas >= 0`), crea corte automático previo de respaldo, aplica el merge selectivo solo a esa campaña, actualiza los 5 Parquets atómicamente, sincroniza `forecast_arandano.db` y devuelve el nuevo resumen de corte.

---

## 6. Flujo 3 · Gestión de cortes (Guardar, Comparar, Restaurar, Eliminar)

| Operación | Comportamiento exacto |
|---|---|
| **Listar cortes** | Lee `forecast_cortes.parquet` (vía tabla `forecast_corte` de SQLite) ordenados por `creado_en DESC`. Indica cuál es el corte activo (`es_activo = True`), tipo (`Oficial` / `Automático`), origen, fecha y total `t` (`25/26–33/34` y total horizonte). |
| **Guardar corte oficial** | Crea un nuevo registro `tipo = 'oficial'` con el nombre y motivo indicados copiando el contenido del corte activo (si ya había un corte automático con la misma huella, el oficial queda como marca permanente que nunca se poda). |
| **Comparar corte vs activo** | Calcula on-demand desde los Parquets acumulados (`corte_id = X` vs `corte_activo_id`): **(a)** tabla anual por campaña (`ACP t`, `Qali t`, `Oferta t`, `ha`, `t/ha`, deltas) y **(b)** tabla bloque a bloque (`Fundo, Condición, Mód, Variedad, Campaña, t_corte, t_actual, delta_t, delta_ha, estado`), exportable a `.xlsx`. |
| **Restaurar corte** | Requiere confirmación explícita mostrando `t` actual vs `t` del corte destino. Crea primero un corte automático de respaldo del estado vigente (salvo duplicado por huella), marca el corte destino como `es_activo = True` (o crea copia activa con `origen = 'restauracion'` para mantener línea de tiempo auditable — **decisión:** se crea un nuevo corte automático con `origen = 'restauracion'` copiando los datos del corte restaurado, de modo que el corte oficial original queda inmutable y el historial es 100% lineal), reescribe `es_activo` y resincroniza `forecast_arandano.db`. |
| **Eliminar corte** | Solo permite borrar cortes **no activos** (`es_activo == False`). Pide confirmación, elimina todas las filas de ese `corte_id` en los 5 Parquets y los reescribe compactados atómicamente. |

---

## 7. Contratos de API HTTP (`servidor.py`)

Todas las rutas viven bajo `/api/forecast/*` y reutilizan `host_permitido()` (solo `localhost`/`127.0.0.1`). Las rutas de escritura (`POST` / `DELETE`) validan `Origin` de localhost y adquieren el candado `forecast_cortes.operacion()` (devolviendo `409` si otra escritura está en curso).

| Método y Ruta | Entrada | Respuesta (`200`) | Errores |
|---|---|---|---|
| `GET /api/forecast/datos` | Query opcional `?corte_id=<id>` (por defecto: corte activo) | Payload actual de Forecast + `corteActivo` (metadatos del corte) | `404`, `500` |
| `GET /api/forecast/cortes` | — | `{ cortes: [...], corteActivoId }` | `500`, `501` |
| `POST /api/forecast/cortes` | JSON `{ nombre, motivo? }` | `{ ok: true, corte }` | `400`, `403`, `409`, `415`, `501` |
| `GET /api/forecast/cortes/<id>/diferencias` | Query opcional `?campania=26/27` | `{ corte, activo, porCampania: [...], bloques: [...] }` | `404`, `500` |
| `POST /api/forecast/cortes/<id>/restaurar` | JSON `{}` | `{ ok: true, corteNuevo, restauradoDe }` | `403`, `404`, `409`, `422` |
| `DELETE /api/forecast/cortes/<id>` | JSON `{}` | `{ ok: true, eliminado }` | `400` (si es activo), `403`, `404`, `409` |
| `POST /api/forecast/cargar/previsualizar` | JSON `{ nombre_archivo, contenido_base64, modo }` (límite `25 MB` en base64 → ~18 MB `.xlsx`) | `{ valido, errores, resumenCampanias, alertas, ... }` | `400`, `403`, `413`, `415`, `422` |
| `POST /api/forecast/cargar/aplicar` | JSON `{ nombre_archivo, contenido_base64, modo, nombre_corte?, motivo? }` | `{ ok: true, corte, resumen }` | `400`, `403`, `409`, `413`, `415`, `422` |
| `POST /api/forecast/puente/previsualizar` | JSON `{ campania, fuente_nombre, alcance_version, conservar_bloques_solo_forecast, filas_operaciones, filas_wl? }` | `{ resumen, filasDiff: [...] }` | `400`, `403`, `415`, `422` |
| `POST /api/forecast/puente/aplicar` | Mismo payload + `{ nombre_corte?, motivo? }` | `{ ok: true, corte, resumen }` | `400`, `403`, `409`, `415`, `422` |

*(Por qué `contenido_base64` dentro de JSON en `/cargar/*`: mantiene la misma protección `rechaza_escritura()` de `servidor.py` — `Content-Type: application/json` bloquea peticiones CSRF simples desde terceros sin añadir parsers `multipart/form-data` externos — y un Excel de Forecast pesa ~1–4 MB).*

---

## 8. Arquitectura modular y separación de responsabilidades

| Módulo | Responsabilidad única | Depende de |
|---|---|---|
| `forecast_cortes.py` *(nuevo)* | Gestión de los 5 Parquets acumulativos (`corte_id`), migración v1→v2, merge selectivo por `(campaña, versión)`, diff entre cortes, diff/aplicación del puente, poda de automáticos, candado `operacion()` | `pyarrow`, `forecast_arandano` |
| `forecast_arandano.py` *(ajuste menor)* | Parser Excel (soporta completo y parcial en `extraer_desde_excel`), esquema `forecast_corte` en SQLite y `sincronizar_sqlite_desde_parquet()` filtrando el `corte_activo_id` | `openpyxl`, `pyarrow`, `sqlite3` |
| `servidor.py` *(rutas nuevas)* | Enrutamiento `/api/forecast/*` con `host_permitido()`, `rechaza_escritura()` y manejo uniforme de códigos HTTP | `forecast_arandano`, `forecast_cortes` |
| `forecastBD.js` *(extensión ligera)* | Clientes `fetch` para listar/guardar/comparar/restaurar/eliminar cortes y previsualizar/aplicar Excel y Puente; invalidación de caché tras cambios | `fetch` |
| `forecastPuente.js` *(nuevo)* | Extracción de bloques semanales desde `escenario.js` (`curveForRow` / `baseCurveFor`), UI de la subpestaña **«Cortes y Puente»**, flujo de previsualización/confirmación y exportador Excel de diferencias | `ForecastBD`, `ForecastView`, `escenario.js`, `XlBook` |
| `forecast.js` + `index.html` + `styles.css` | Añadir la 5.ª subpestaña **«Cortes y Puente»**, badge del corte activo en la barra superior de Forecast (`#fcSourceBadge`) y refresco limpio tras aplicar/restaurar | `ForecastPuente` |

---

## 9. Diseño de interfaz (Subpestaña «Cortes y Puente»)

Dentro de `#page-forecast`, se agrega una 5.ª subpestaña **`Cortes y Puente`** junto a *Resumen Plurianual*, *Matriz Forecast*, *Rendimientos y Clima (ENOS)* y *Distribución Semanal y Alertas*, con 3 bloques limpios en el estilo ACP Evergreen:

1. **Tarjeta 1 · Actualizar Forecast (dos pestañas internas: *Desde Excel* | *Desde Escenarios y Wish List*):**
   - **Desde Excel:** selector de archivo `.xlsx`, selector de modo (*Merge selectivo por campaña* por defecto / *Reemplazar todo*), botón **Previsualizar cambios** → tabla resumen de campañas afectadas (`Actualiza` / `Nueva` / `Se conserva`, `Δ t`, `Δ ha`) + alertas → campo opcional *Nombre de corte oficial* + botón **Aplicar al Forecast**.
   - **Desde Escenarios y Wish List:** selectores de **Campaña** (las cargadas en Escenarios), **Fuente** (*Presupuesto base*, *Escenario actual* o cualquier escenario guardado), **Alcance** (*Solo OPERACIONES* / *OPERACIONES + Wish List*) y casilla *Conservar bloques exclusivos del Forecast (ej. Qali)* → botón **Comparar antes de publicar** → tabla de brechas bloque a bloque (`Modificado`, `Nuevo`, `Solo en Forecast`, `Δ t`, `Δ ha`, `Δ kg/Plt`) → campo opcional *Nombre de corte* + botón **Publicar campaña al Forecast**.
2. **Tarjeta 2 · Historial de Cortes (Parquet acumulativo):**
   - Cabecera con botón **`+ Guardar corte oficial`** (pide nombre y motivo) + indicador de almacenamiento (`5 Parquets fijos · X cortes oficiales · Y/5 automáticos`).
   - Tabla de cortes con badge **`ACTIVO`**, tipo (`OFICIAL` / `AUTO`), fecha, origen, total `t` (`25/26–33/34`) y acciones por fila: **Comparar**, **Restaurar** (con diálogo de confirmación), **Eliminar** (deshabilitado en el corte activo).
3. **Tarjeta 3 · Comparador de Cortes (se despliega al pulsar *Comparar*):**
   - Resumen por campaña (`Corte seleccionado` vs `Corte activo`, `Δ t`, `Δ ha`, `Δ t/ha`) + tabla bloque a bloque filtrable por campaña/estado + botón **Exportar comparación a Excel**.

---

## 10. Errores, límites y casos borde

- **Falta `pyarrow` o `openpyxl`:** los endpoints responden HTTP `501` con mensaje claro en español indicando instalar la librería o usar `python_portable`; la lectura de `forecast_arandano.db` sigue funcionando.
- **Excel con errores o sin hoja `BD_ARA`:** `previsualizar` devuelve `valido: false` con la lista exacta de motivos; nunca toca los Parquets.
- **Tamaño máximo de archivo:** `25 MB` en petición JSON (`413 Payload Too Large` si se supera).
- **Concurrencia:** dos escrituras simultáneas reciben `409 Conflict` sin corromper archivos.
- **Integridad al eliminar/podar:** imposible borrar el corte activo (`400 Bad Request`).
- **Aislamiento garantizado:** ninguna ruta de `/api/forecast/*` abre `datos/dashboard.db` en modo escritura.

---

## 11. Plan de pruebas

1. **Pruebas unitarias y de integración en Python (`docs/herramientas/test_forecast_cortes.py`, sobre directorio temporal, nunca tocando `datos/` real):**
   - Migración automática v1 → v2 conserva exactamente los totales de control de las 15 campañas.
   - Escritura de 10 cortes mantiene exactamente **5 archivos `.parquet`** en disco y poda automáticos a máximo `5`, conservando todos los oficiales.
   - Merge selectivo de 1 campaña (`27/28` solo `OPERACIONES`): actualiza `27/28 OPERACIONES`, conserva intactos `25/26..39/40` y el `Wish List` de `27/28`.
   - Añadir campaña nueva (`40/41`): incrementa campañas de `15` a `16` sin alterar `25/26–39/40`.
   - Puente `Proceso → Forecast`: verifica mapeo semanal `1..52 → orden_sem`, agrupación de múltiples tramos, conservación de `Qali` cuando `conservar_bloques_solo_forecast=True`, diff bloque a bloque y publicación con corte automático previo.
   - Restaurar corte anterior + verificar huella y totales exactos + eliminar corte no activo + rechazo al intentar eliminar corte activo (`400`) y bloqueo concurrente (`409`).
2. **Pruebas en navegador real (`http://localhost:8791/#forecast` en `1440px`, `1024px`, `768px`, `375px`):**
   - Carga de subpestaña **Cortes y Puente** con `0` errores de consola y `0` errores de red.
   - Previsualización del puente para la campaña activa de Escenarios (ej. `26/27` o `27/28` según la base cargada en `dashboard.db`) verificando la tabla bloque a bloque y el cuadre exacto de totales contra el Forecast vigente.
   - Guardar corte oficial, comparar cortes y comprobar exportación Excel + `0 px` de desbordamiento horizontal en los 4 viewports.

---

## 12. Fuera de alcance (YAGNI)

- Simulador interactivo de clima ENOS por campaña (Fase 2).
- Traspaso inverso `Forecast → Escenarios y Wish List`.
- Comparar dos cortes históricos arbitrarios entre sí (en esta fase siempre se compara un corte contra el corte activo).
- Valorización monetaria (USD) del Forecast y sincronización en la nube / SharePoint.
