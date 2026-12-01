# Generador Plurianual desde Catastro — Documentación Técnica y Funcional

> **Módulo:** Forecast Arándano (`Dashboard Presupuesto Arándano Evergreen V6`)  
> **Estado:** Fase 1 (Motor + API + Backtest + Tests) y Fase 2 (Interfaz Operate Mode) **implementadas y verificadas**.  
> **Archivos clave:** `forecast_generador.py`, `forecast_cortes.py`, `servidor.py`, `forecastGenerador.js`, `forecast.js`, `index.html`, `styles.css`, `docs/herramientas/test_forecast_generador.py`.

---

## 1. Propósito de la Propuesta

Tradicionalmente, proyectar 12 campañas futuras de arándano (`28/29` a `39/40`) en Excel (`BD_ARA`) exige copiar y ajustar manualmente cientos de filas de bloques, hectáreas, densidades, edades de planta, factores ENOS y curvas de 53 semanas. Ese proceso manual es propenso a:
- Duplicar hectáreas en un mismo módulo físico al hacer un recambio parcial.
- Desincronizar la edad de la planta (`Año 1`, `Año 2`, `Año 3+`) con los rendimientos oficiales de `Hoja4 Q:AB`.
- Alterar accidentalmente campañas cerradas/protegidas (`26/27`) o el `Wish List Comercial`.
- Perder trazabilidad de qué cambio de campo produjo qué diferencia en toneladas.

El **Generador Plurianual desde Catastro** reemplaza la edición manual celda por celda por un modelo **declarativo y auditable**:
1. Parte automáticamente del **Catastro Base** del corte activo (ancla `27/28`, sin digitación manual).
2. Aplica una **Línea de Tiempo de Eventos de Campo** (expansiones, recambios, cambios de condición, barbechos y retiros).
3. Calcula en un **único motor canónico en Python** (`forecast_generador.py`) las toneladas anuales y las 53 semanas de cada campaña futura usando las reglas oficiales de `Hoja4 Q:AB` y curvas históricas reales.
4. Valida automáticamente **7 Guardrails (`G1`–`G7`)** antes de previsualizar o publicar.
5. Permite **previsualizar el impacto** (gráfico, diff por campaña y por bloque, brecha vs Wish List) y **publicar como un nuevo corte Parquet** con respaldo automático y rollback garantizado.

---

## 2. Glosario Completo de Términos

| Término | Definición exacta en este proyecto |
|---|---|
| **Catastro Base** | Fotografía inicial de los bloques productivos existentes en la **campaña ancla** (`27/28`: `40` bloques, `1,856.4 ha`). Contiene fundo, módulo, variedad, condición, hectáreas, densidad (`plantas_ha`), fecha de siembra, edad base y semana de poda. |
| **Campaña Ancla (`campania_ancla`)** | Campaña desde la cual el generador hereda el estado real del campo para proyectar hacia adelante. Por defecto es **`27/28`** (última campaña operativa detallada) para generar desde **`28/29`** hasta **`39/40`**. |
| **Bloque (`bloque_id`)** | Unidad mínima productiva identificada por `Fundo\|Módulo\|Variedad\|Condición` (más un sufijo de cohorte como `exp_29/30` o `rec_29/30` cuando nace de una expansión o recambio parcial para distinguirlo del remanente). |
| **Techo físico de módulo (`ha_techo_modulo`)** | Superficie máxima física permitida en un par `(Fundo, Módulo)`. Evita que un recambio parcial o error de digitación sume más hectáreas que el terreno real del módulo (Guardrail `G1`). Solo aumenta explícitamente con un evento `EXPANSION`. |
| **Edad / Número de campaña (`num_campania`, `edad_campania`)** | Cantidad de campañas productivas acumuladas del bloque. En `Hoja4` se agrupa en 3 niveles: **`Año 1`** (primera cosecha), **`Año 2`** (segunda cosecha) y **`Año 3`** (tercera cosecha en adelante / madurez). |
| **Densidad (`plantas_ha`)** | Número de plantas por hectárea del bloque. Los bloques existentes conservan su densidad real del catastro; los bloques nuevos/recambiados heredan la densidad oficial de `Hoja4` si no se indica una específica. |
| **kg/planta neutro (`kg_planta`)** | Rendimiento teórico esperado por planta en un año climático **Neutro** (sin afectación El Niño / La Niña). |
| **Fase ENOS e Impacto (`fase_enos`, `impacto`)** | Escenario climático de la campaña (`Neutro`, `Niño Moderado`, `Niño Fuerte`, `Niño Muy Fuerte`, `Niña Fuerte / Muy Fuerte`, o `Fuerte (Base castigada)` en `26/27`). El `impacto` es el multiplicador de `Hoja4 Q:AB` (ej. `0.80`, `0.70`, `1.10`) que ajusta el rendimiento neutro. |
| **kg/planta ajustado (`kg_planta_ajustado`)** | Rendimiento efectivo tras aplicar el clima: `kg_planta × impacto`. |
| **Hoja4 Q:AB** | Tabla oficial de parámetros agronómicos y climáticos del Excel fuente (33 filas: 10 perfiles específicos + `Mix de Variedades` × 3 edades `Año 1 / 2 / 3`). |
| **Mix de Variedades vs Nueva Variedad** | Regla de asignación cuando una variedad no tiene fila propia en `Hoja4`: si la variedad estuvo presente en la campaña actual (`26/27`) o anteriores (`25/26`), usa **`Mix de Variedades`** (`100% / 80% / 70% / 60% / 110%`); si es exclusivamente futura (ej. `Apex` en ACP o `Nueva Variedad`), usa **`Nueva Variedad`**. |
| **Curva semanal (53 semanas)** | Perfil porcentual (que suma `100%`) que reparte las toneladas anuales de un bloque a lo largo de las 53 semanas de la campaña agrícola. |
| **Oferta (`OPERACIONES`) vs Wish List (`COMERCIAL`)** | `OPERACIONES` es la producción proyectada de los fundos (`ACP` + `Qali`). `COMERCIAL` (`Wish List`) es la demanda comercial objetivo. El generador **solo produce filas `OPERACIONES`** y nunca altera `COMERCIAL` (Guardrail `G6`). |
| **Modo Espejo / Backtest** | Mecanismo que lee el corte activo actual (`BD_ARA`), extrae automáticamente el catastro de la campaña ancla (`27/28`), infiere los eventos de campo año a año (`28/29`–`39/40`), ejecuta el generador y compara su salida contra `BD_ARA` real para medir fidelidad (`Δ Ha`, `Δ t`, `%` y `Error semanal L1`). |
| **Error semanal L1 (`error_semanal_l1_pct`)** | Suma de diferencias absolutas semana a semana dividida entre el volumen total real: `Σ |gen_sem - real_sem| / Σ real_sem × 100%`. Mide qué tan fiel es la forma de la curva semanal, no solo el total anual. |
| **Operate Mode** | Modo de interfaz enfocado en operar el plan real (editar eventos, validar guardrails, previsualizar impacto y publicar cortes) sin fricción ni formularios vacíos. |
| **Guardrails (`G1`–`G7`)** | Siete reglas de integridad duras en el backend Python que bloquean (`HTTP 422`) cualquier proyección físicamente imposible, incompleta o insegura antes de tocar los datos oficiales. |
| **Corte (`oficial` / `automatico` / `respaldo`)** | Versión inmutable almacenada dentro de los 5 archivos Parquet acumulativos de `datos/forecast/`. Publicar desde el generador siempre crea un corte nuevo y guarda antes un respaldo automático del corte previo. |

---

## 3. Lógica Agronómica y Matemática del Motor

Todo el cálculo vive en una sola fuente de verdad: [forecast_generador.py](file:///d:/Proyecctos/Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE/forecast_generador.py). El frontend **no duplica ninguna fórmula**.

### 3.1 Fórmulas base por bloque y campaña

Para cada bloque activo en una campaña `c` (si no está en barbecho):

1. **Edad productiva del bloque:**
   $$\text{edad} = \text{edad\_en\_ancla} + (\text{ord}(c) - \text{ord}(\text{ancla}))$$
   Para buscar en `Hoja4`, la edad se acota al rango `[1, 3]` (`edad_h4 = min(max(edad, 1), 3)`), ya que a partir del 3.er año el arándano alcanza madurez productiva.
2. **Número de plantas:**
   $$\text{plantas} = \text{ha} \times \text{plantas\_ha}$$
3. **Rendimiento ajustado por clima (ENOS):**
   $$\text{kg\_planta\_ajustado} = \text{kg\_planta\_base} \times \text{impacto\_ENOS}$$
4. **Volumen total y productividad:**
   $$\text{toneladas} = \frac{\text{kg\_planta\_ajustado} \times \text{plantas}}{1000}, \qquad \text{t/ha} = \frac{\text{toneladas}}{\text{ha}}$$
5. **Si el bloque está en `BARBECHO`** (o en barbecho post-recambio):
   $$\text{kg\_planta\_ajustado} = 0, \quad \text{toneladas} = 0, \quad \text{t/ha} = 0$$
   *(Se conservan sus hectáreas ocupadas dentro del módulo para que `G1` siga protegiendo la superficie física).*

### 3.2 Cascada de resolución de parámetros `Hoja4 Q:AB`

Al buscar el perfil de un bloque `(fundo, variedad, edad_h4)`:
1. **`<Variedad> / <Fundo>`** (perfil específico por fundo, ej. `Apex / Qali`, `Sekoya Pop / Qali`).
2. **`<Variedad>`** (perfil general de la variedad, ej. `Sekoya Pop`, `Magica`, `Biloxi`).
3. **`Mix de Variedades`** (si la variedad existe en `26/27` o `25/26`, con factores `100% / 80% / 70% / 60% / 110%`).
4. **`Nueva Variedad`** (si la variedad solo aparece en campañas futuras).

Para el **`kg/planta` neutro base**, la prioridad es:
1. Override explícito del evento (`kg_plt_override`) si el usuario lo definió.
2. Valor oficial de `Hoja4 Q:AB` según condición (`kg_plt_org` para Orgánico, `kg_plt_conv` para Convencional).
3. Valor propio del catastro (`kg_plt_neutro_propio`) si la variedad no tiene `kg/planta` en `Hoja4`.
4. Si ninguno existe → **Error `422` (Guardrail `G4`)**.

### 3.3 Distribución semanal (53 semanas)

El motor construye una biblioteca de curvas normalizadas (`Σ peso = 1.0`) a partir de los datos reales del corte activo y resuelve cada bloque con una cascada de 6 niveles:
1. Bloque exacto `(fundo, módulo, variedad, condición)`
2. `(variedad, condición, fundo)`
3. `(variedad, condición)`
4. `(variedad)`
5. `(fundo)`
6. Curva `global` del corte activo

Si un evento define una semana de poda (`poda_sem`) distinta a la mediana histórica de esa variedad/condición, el motor aplica un desplazamiento circular (acotado a `±6` semanas) sobre la curva. Finalmente, verifica que `|Σ toneladas_semanales - toneladas_anuales| <= 0.2%` (Guardrail `G7`).

---

## 4. Los 5 Eventos de Campo

En lugar de editar filas manualmente, el usuario declara eventos fechados por campaña. Cuando varios eventos ocurren en la misma campaña, el motor los aplica en un **orden determinista** para evitar ambigüedades:

$$\text{1. RETIRO} \;\rightarrow\; \text{2. RECAMBIO} \;\rightarrow\; \text{3. CAMBIO\_CONDICION} \;\rightarrow\; \text{4. BARBECHO} \;\rightarrow\; \text{5. EXPANSION}$$

| Evento | Qué hace en el modelo | Campos clave | Ejemplo real en `BD_ARA` |
|---|---|---|---|
| **`EXPANSION`** | Crea un nuevo bloque productivo (en módulo nuevo o ampliación de módulo existente) y **aumenta el techo físico** del módulo en `+ha`. | `campania`, `fundo`, `modulo`, `variedad`, `condicion`, `ha`, `edad_inicial` (def. 1) | Alta de `Mód 16`, `17`, `18` (`Nueva Variedad`) en `29/30`, `30/31` y `31/32`. |
| **`RECAMBIO`** | Reemplaza total o parcialmente (`ha` opcional) un bloque existente por otra variedad/condición. Si es parcial, **divide el bloque** en remanente + nuevo sub-bloque (`Edad = 1`). Soporta `0`, `1` o `2` campañas de barbecho. | `campania`, `bloque_origen`, `ha` (vacío = total), `variedad`, `condicion`, `barbecho_campanias` | Recambio progresivo de bloques maduros de `Biloxi` / `Rocio` a `Nueva Variedad`. |
| **`CAMBIO_CONDICION`** | Cambia el bloque entre `Convencional` y `Orgánico` manteniendo sus hectáreas y edad productiva (cambia la columna de `Hoja4` usada para `kg/planta`). | `campania`, `bloque_origen`, `condicion` | `Mód 15.1 Magica` (`Convencional 27/28` → `Orgánico 28/29+`) y `Qali Q1 Apex` (`Orgánico 27/28` → `Convencional 28/29+`). |
| **`BARBECHO`** | Pone el bloque en descanso productivo (`0 t`, `0 kg/planta`) durante `1` a `3` campañas sin liberar su superficie física. | `campania`, `bloque_origen`, `barbecho_campanias` | Descanso técnico o rehabilitación de suelo de un módulo. |
| **`RETIRO`** | Da de baja definitiva un bloque (total o parcial en `ha`). Si `ha` llega a `0`, el bloque queda inactivo. | `campania`, `bloque_origen`, `ha` (vacío = total) | Reducción o cierre de lotes antiguos al final de su vida útil. |

---

## 5. Los 7 Guardrails de Integridad (`G1`–`G7`)

Cada previsualización (`POST /previsualizar`) y cada publicación (`POST /publicar`) pasa obligatoriamente por estas 7 compuertas:

| Código | Regla | Comportamiento ante incumplimiento | Por qué existe |
|---|---|---|---|
| **`G1`** | **Techo físico de superficie:** En toda campaña, `Σ ha_activas(fundo, módulo) <= techo_modulo + 0.015 ha`. Un `RECAMBIO` o `RETIRO` no puede exceder las hectáreas vivas del bloque origen. | **HTTP `422`** (bloquea el cálculo y muestra el módulo infractor). | Impide "inventar terreno" o duplicar hectáreas al hacer recambios parciales. |
| **`G2`** | **Protección de campañas cerradas/operativas:** `25/26` y `26/27` (`Fuerte (Base castigada)`) están bloqueadas de forma absoluta. `27/28` está protegida por defecto (el horizonte editable arranca en **`28/29`**). | **HTTP `422`** si se intenta generar `<= 26/27`, o `27/28` sin flag explícito `permitir_campania_operativa=True`. | En el Backtest se demostró que `27/28` tiene `kg/planta` operativos castigados post-Niño (`+43.5%` si se sustituye por `Hoja4` teórica). |
| **`G3`** | **Edad explícita obligatoria:** Todo bloque vivo del catastro debe tener `fecha_siembra` o `num_campania_base`. | **HTTP `422`** con lista de bloques sin edad (cero fallback silencioso a `Año 3`). | Evita sobreestimar rendimientos asignando madurez (`Año 3`) a plantas jóvenes sin dato. |
| **`G4`** | **Densidad y rendimiento obligatorios:** Todo bloque activo debe resolver `plantas_ha > 0` y un `kg/planta` base válido (en `Hoja4`, en el catastro o en override). | **HTTP `422`** con lista de bloques faltantes. | Evita generar filas silenciosamente en `0 t` por una variedad mal escrita o sin parámetro. |
| **`G5`** | **Aislamiento de propuestas:** Todo evento tiene `estado = "aprobado"` o `"propuesto"`. Los eventos `"propuesto"` se excluyen del cálculo salvo que el usuario active `incluir_propuestos = true`. | Exclusión automática + contador visible en KPIs. | Permite registrar ideas de inversión en el plan sin contaminar la proyección oficial aprobada. |
| **`G6`** | **Inmutabilidad del Wish List Comercial:** El generador nunca emite ni modifica filas `version = "COMERCIAL"`. En cambio, calcula y devuelve `brechaWishList` (`oferta_generada_t - wish_list_t`) por campaña. | `COMERCIAL` queda 100% intacto al hacer merge. | Separa estrictamente la oferta agronómica (Operaciones) de la demanda comercial (Comercial). |
| **`G7`** | **Consistencia temporal, semanal y publicación segura:** Rechaza eventos fuera de horizonte, retiros duplicados o eventos sobre bloques ya retirados; valida `|Σ semanas - toneladas| <= 0.2%`; y al publicar crea siempre un **respaldo automático** y un **corte nuevo** (jamás sobrescribe un corte oficial). | **HTTP `422`** en validación; respaldo + atomicidad en publicación. | Garantiza trazabilidad completa y rollback en 1 clic desde *Cortes y Puente*. |

---

## 6. Modo Espejo / Backtest (Validación sobre Datos Reales)

Para demostrar que el motor reproduce fielmente el comportamiento real del negocio antes de usarlo para proyectar el futuro, se ejecutó el **Modo Espejo** directamente sobre el corte activo real (`datos/forecast/`):

```powershell
python forecast_generador.py --backtest --desde 28/29 --hasta 39/40
```

| Métrica | Resultado (`28/29` → `39/40`, ancla `27/28`) | Interpretación |
|---|---:|---|
| Bloques del catastro base | `40` bloques (`1,856.4 ha`) | Extraídos automáticamente desde `27/28`. |
| Eventos de campo inferidos | `35` eventos | Detección automática de expansiones, recambios, cambios de condición y retiros. |
| **Máx. `\|Δ Ha\|` en 12 campañas** | **`0.0000 ha`** | Calce exacto de superficie física en las 12 campañas. |
| **Total Real vs Generado** | `857,446.00 t` vs `857,014.03 t` | **`-431.97 t (-0.05%)`** en 12 campañas acumuladas. |
| **Rango de desvío anual** | `-0.29%` a `+0.62%` | Todas las campañas dentro de `< 0.7%`. |
| **Error semanal L1** | **`1.13%`** | Alta fidelidad en la distribución de las 53 semanas. |

> **Nota sobre excepciones `>2%` por bloque:** Las pocas diferencias puntuales detectadas (ej. `Qali Q5 Sekoya Pop` en `28/29`, `ACP Mód 10 Rocio` en `28/29`) corresponden a ajustes manuales específicos hechos en el Excel `BD_ARA` que se apartan de la tabla teórica `Hoja4` (por ejemplo, una rampa manual `3.5 → 5.0 → 6.0` en lugar del `Año 3 = 6.0` de `Hoja4`). El motor no hace "trampa" copiando esos números: aplica consistentemente la regla oficial.

---

## 7. Arquitectura Técnica (Fase 1 + Fase 2)

```mermaid
flowchart LR
    UI["forecastGenerador.js\n(Sub-tab Generador Catastral)"]
    API["servidor.py\n(/api/forecast/catastro/*)"]
    GEN["forecast_generador.py\n(Motor Canónico + G1..G7 + Espejo)"]
    CORTES["forecast_cortes.py\n(Preview + Publicación Atómica)"]
    PQ["5 Parquets Fijos\n(datos/forecast/*.parquet)"]
    PLAN["Planes Catastrales\n(forecast_planes_catastro.json\n+ SQLite forecast_plan_catastro)"]

    UI -->|"GET /planes, /espejo\nPOST /previsualizar, /publicar"| API
    API -->|"CRUD Planes"| PLAN
    API -->|"Espejo / Preview / Publicar"| CORTES
    CORTES -->|"generar_proyeccion()"| GEN
    CORTES -->|"Merge selectivo + Respaldo"| PQ
    CORTES -->|"Sincroniza espejo"| PLAN
```

### 7.1 Endpoints REST implementados (`/api/forecast/catastro/*`)

| Método y Ruta | Función | Seguridad / Límites |
|---|---|---|
| `GET /api/forecast/catastro/planes` | Lista todos los planes catastrales guardados (lee JSON y recupera desde SQLite si el JSON faltara). | Solo lectura. |
| `GET /api/forecast/catastro/espejo?desde=28/29&hasta=39/40` | Auto-extrae el plan espejo desde el corte activo y devuelve métricas de fidelidad. | Semáforo `_sem_preview` (evita picos de RAM). |
| `POST /api/forecast/catastro/planes` | Guarda o actualiza un plan catastral de forma atómica (`tmp` + `os.replace`) y replica en SQLite. | `rechaza_escritura()`, límite `4 MB`, bloqueo anti-NaN. |
| `DELETE /api/forecast/catastro/planes/<plan_id>` | Elimina un plan guardado en JSON y SQLite. | `rechaza_escritura()`, `404` si no existe. |
| `POST /api/forecast/catastro/previsualizar` | Ejecuta el motor + merge en memoria + diff compacto por campaña/bloque + brecha Wish List + alertas (sin mutar disco). | `rechaza_escritura()`, `4 MB`, `_sem_preview`, devuelve `422` + `detalles` si falla un guardrail. |
| `POST /api/forecast/catastro/publicar` | Ejecuta el motor, crea respaldo automático, publica un nuevo corte Parquet y sincroniza SQLite. | `rechaza_escritura()`, candado exclusivo `forecast_cortes.operacion()`. |

### 7.2 Persistencia (Regla de los 5 Parquets Fijos)
- **No se añade un 6.º Parquet** ni se toca `datos/dashboard.db`.
- Los planes se persisten en `datos/forecast/forecast_planes_catastro.json` (con huella SHA-256 de 16 caracteres) y se replican en la tabla `forecast_plan_catastro` de `datos/forecast_arandano.db`.
- La salida publicada entra al ciclo normal de cortes en los 5 Parquets fijos (`forecast_cortes.parquet`, `forecast_filas.parquet`, `forecast_semanas.parquet`, `forecast_param_enos.parquet`, `forecast_alertas.parquet`).

---

## 8. Cómo Usar el Generador en la Interfaz (Fase 2)

1. Abre el dashboard en `http://localhost:8791` y entra a **Forecast Arándano → Generador Catastral**.
2. Al abrir, la vista se auto-inicializa con el **Modo Espejo** (`40 bloques · 1,856.4 ha`, `35 eventos`, `7/7 Guardrails OK`) y dibuja de inmediato el gráfico **Corte Activo vs Proyección Generador vs Wish List Comercial**.
3. **Agrega o ajusta eventos de campo:**
   - Pulsa **`+ Nuevo evento`**, elige el tipo (`Expansión`, `Recambio`, `Cambio condición`, `Barbecho` o `Retiro`), la campaña efectiva (`28/29`–`39/40`) y el estado (`Aprobado` o `Propuesto`).
   - Al pulsar **`Agregar y previsualizar`**, el motor recalcula al instante y actualiza los 4 KPIs, el gráfico ECharts y las pestañas *Resumen por Campaña* y *Diff de Bloques*.
   - Puedes alternar cualquier evento entre *Aprobado* y *Propuesto* o activar el checkbox **`Incluir propuestos (G5)`** para evaluar proyectos en cartera.
4. **Guarda tu plan de trabajo:** escribe un nombre en *Nombre del plan* y pulsa **`Guardar plan`** para conservarlo en JSON + SQLite y retomarlo cuando quieras.
5. **Publica como nuevo Corte (opcional):** cuando el impacto esté validado (`7/7 Guardrails OK`), pulsa **`Publicar como Corte`**, confirma el nombre y motivo en el modal; el sistema creará un respaldo automático, generará el nuevo corte oficial y recargará todo el módulo Forecast (pudiendo revertirlo en 1 clic desde *Cortes y Puente*).

---

## 9. Verificación y Cobertura de Pruebas

- **Suite automatizada:** [test_forecast_generador.py](file:///d:/Proyecctos/Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE/docs/herramientas/test_forecast_generador.py) verifica los 7 guardrails (`G1`–`G7`), los 5 eventos de campo, la recuperación desde SQLite, el ciclo completo `previsualizar → publicar → rollback` en directorio temporal (verificando 5 Parquets fijos, `26/27` intacta y `Wish List` intacto) y el Backtest real.
- **Pruebas de regresión:** [test_forecast_adversarial.py](file:///d:/Proyecctos/Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE/docs/herramientas/test_forecast_adversarial.py) (`11/11 OK`).
- **Auditoría visual multi-viewport:** Verificada en navegador real sobre `http://localhost:8791` en `1440px`, `1024px`, `768px` y `375px` con **0 errores de consola** y **0 errores HTTP `>= 400`**.
