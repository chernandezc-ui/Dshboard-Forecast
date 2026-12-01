# Modelo dimensional — implementación y verificación, 01-02/11/2026

> Continúa el diseño de [`MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md`](MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md).
> **Estado al cerrar: base creada, loader funcional, suite 46/46 pasando.**
> Archivos nuevos: `docs/esquema_dimensional.sql`, `cargar_dimensional.py`,
> `docs/herramientas/test_dimensional.py`.

---

## Qué se hizo

### 1. DDL — `docs/esquema_dimensional.sql`

Esquema SQLite completo del modelo estrella/constelación decidido en la investigación.
Incluye comentarios `-- SS:` con la traducción directa a SQL Server (para cuando TI confirme D2).

**7 dimensiones**

| Tabla | PK | Atributo representativo |
|---|---|---|
| `dim_campania` | `campania_key` | `campania` ('16/17'…'33/34'), `fenomeno` |
| `dim_semana` | `semana_key` | `semana_num` (0-52), `mes_rotulo` ('ENE'…'DIC') |
| `dim_variedad` | `variedad_key` | `nombre`, `licenciatario`, `organico` |
| `dim_bloque` | `bloque_key` | `bloque_id` (FK lógica al v7), `modulo`, `fundo` |
| `dim_comercial` | `comercial_key` | `condicion`, `sector` (columna directa, no dim) |
| `dim_escenario` | `escenario_key` | `nombre`, `base` (booleano) |
| `dim_usuario` | `usuario_key` | `nombre`, `rol` |

Todas tienen `key=0` = «Sin dato» insertado en el DDL.

**16 hechos**

```
fact_presupuesto_tramo   fact_cosecha_dia        fact_superficie_cosecha
fact_poda_real           fact_perfil_tiempos     fact_curva_perfil
fact_curva_ejecucion     fact_matriz_poda        fact_wish_semana
fact_wish_aporte         fact_precio             fact_escenario_ajuste
fact_curva_propia_punto  fact_evento_uso         fact_carga
fact_control_calidad
```

Cada hecho lleva `carga_key` que apunta a `fact_carga` (trazabilidad; reemplaza la capa bronze).

**6 vistas de métricas** (no guardan datos):

| Vista | Para qué sirve |
|---|---|
| `v_presupuesto` | kg, ha, plantas por bloque+campaña |
| `v_cosecha_semanal` | kg reales del BI por semana |
| `v_rendimiento` | t/ha y kg/planta por bloque+campaña |
| `v_real_vs_presupuesto` | avance % por campaña |
| `v_control_kg` | diferencias entre `kg_control` del loader y la suma real |
| `v_control_curva_perfil` | perfiles cuya suma se aleja de 1 |

---

### 2. Loader — `cargar_dimensional.py`

Carga idempotente: detecta cambios por SHA-256 de los archivos fuente; si nada cambió, no hace nada.

**Fuentes:**
- `datos/dashboard.db` (esquema v7, solo lectura)
- `datos/BI_Cosecha4.db` (171.872 registros diarios, solo lectura)

**Destino:** `datos/dimensional.db` (se crea la primera vez; se actualiza en las siguientes).

**Qué carga:**

```
dim_campania, dim_semana, dim_variedad, dim_bloque, dim_comercial
fact_presupuesto_tramo
fact_cosecha_dia          ← del BI (171.872 → fact_cosecha_dia)
fact_poda_real
fact_perfil_tiempos + fact_curva_perfil
fact_curva_ejecucion
fact_matriz_poda          ← normaliza 6 columnas (f/n/c × o/n/c) en 3 filas por variedad×semana
fact_wish_semana + fact_wish_aporte
fact_escenario_ajuste
fact_precio
fact_control_calidad      ← registra los 4 controles automáticos de cada carga
```

**Cómo ejecutarlo:**

```
# Desde la raíz del proyecto:
python_portable\python.exe cargar_dimensional.py

# También funciona con cualquier Python 3.9+ (solo usa sqlite3 de stdlib):
python cargar_dimensional.py
```

La primera carga tarda ~5-10 s. Las siguientes son inmediatas si los archivos no cambiaron.

---

### 3. Tests — `docs/herramientas/test_dimensional.py`

Suite de 46 pruebas en 7 bloques. Código de salida `0` = todo OK, `1` = alguna falla.

```
python_portable\python.exe docs\herramientas\test_dimensional.py
```

| Bloque | Qué verifica |
|---|---|
| 1 — estructura | 7 dims y 16 hechos presentes |
| 2 — Sin dato | `key=0` existe en cada dimensión |
| 3 — volúmenes | filas mínimas en cada hecho |
| 4 — cifras de negocio | KG 26/27 = 18.727.481 exacto; 38 bloques en 26/27; 66 totales; 9 campañas; KG 9 campañas = 488.371.986 |
| 5 — integridad ref. | FKs resueltas al 100 % en presupuesto/poda/curvas; BI ≤ 700 no resueltas (ver nota) |
| 6 — calidad | curvas suman 1; meses válidos; factores > 0; controles registrados |
| 7 — vistas | 6 vistas consultables y sin diferencias de control |

**Nota bloque 5 — 674 filas del BI sin bloque:**
Las 674 filas (0,4 %) corresponden a módulos `Test Block` e `Incubadora` (bloques experimentales
que nunca están en el presupuesto oficial). Es comportamiento esperado y documentado.

---

### 4. Errores encontrados y resueltos durante la verificación

| # | Error | Causa | Fix |
|---|---|---|---|
| 1 | `attempt to write a readonly database` | `PRAGMA journal_mode=WAL` se ejecutaba sobre la conexión readonly del BI | Guard `if not readonly:` en `abrir()` |
| 2 | `no such column: kg` | Columna del BI es `kg_total`, no `kg` | Renombrar en la query del BI |
| 3 | 169.011/171.872 filas del BI sin bloque | Case mismatch: BI usa `'BILOXI'`, presupuesto usa `'Biloxi'` | `.lower()` en ambos lados del dict `mapa_bloque` |
| 4 | Test `349 bloques en 26/27` falla | La cifra 349 era el número de tramos + campañas, no de bloques únicos. Real: 38 en 26/27, 66 en total | Corregir expectativas del test |
| 5 | Test `bloque_key ≤ 500` falla | Tolerancia 500 < 674 real | Subir tolerancia a 700 con documentación |

---

### 5. Cifras de referencia verificadas

| Métrica | Valor oficial | Fuente |
|---|---|---|
| KG 26/27 presupuesto | **18.727.481 kg** | `Presupuesto_Estandar_2026-10-28.xlsx` |
| KG 9 campañas | **488.371.986 kg** | mismo archivo |
| Bloques únicos en 26/27 | **38** | `programacion_tramo` |
| Bloques únicos totales | **66** | todas las campañas |
| Registros BI (cosecha diaria) | **171.872** | `datos/BI_Cosecha4.db` |
| Perfiles de cosecha | **220** (201 ACP, 19 Qali) | `perfil` |
| Puntos de curva de perfil | **6.303** | `curva_perfil` |

---

### 6. Decisión pendiente: D2 — motor de base de datos

El esquema está en **SQLite** (portátil, sin servidor). Si TI confirma SQL Server:

1. En `esquema_dimensional.sql`: busca `-- SS:` y aplica esos cambios
   (`INT IDENTITY(1,1)` en lugar de `INTEGER PRIMARY KEY`, `NVARCHAR` en lugar de `TEXT`, `GETDATE()`, etc.)
2. En `cargar_dimensional.py`: cambiar `sqlite3` por `pyodbc` + connection string
3. El resto de la lógica no cambia

---

## Cómo leer los ERD

### Dónde están

| Archivo | Qué contiene |
|---|---|
| [`diagramas/modelo_dimensional.html`](diagramas/modelo_dimensional.html) | **4 ERD interactivos** (abrir en el navegador) |
| [`diagramas/fuentes/erd-nucleo.erd.json`](diagramas/fuentes/erd-nucleo.erd.json) | ERD 1: presupuesto + cosecha + poda (núcleo) |
| [`diagramas/fuentes/erd-curvas.erd.json`](diagramas/fuentes/erd-curvas.erd.json) | ERD 2: curvas de perfil y de ejecución |
| [`diagramas/fuentes/erd-wish.erd.json`](diagramas/fuentes/erd-wish.erd.json) | ERD 3: Wish List y escenarios |
| [`diagramas/fuentes/erd-login.erd.json`](diagramas/fuentes/erd-login.erd.json) | ERD 4: login y controles de calidad |
| [`MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md`](MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md) | Mermaid ERD completo (§6 del documento) + decisiones D1-D8 |
| [`esquema_dimensional.sql`](esquema_dimensional.sql) | DDL completo, con comentarios `-- SS:` para SQL Server |

### Cómo abrir `modelo_dimensional.html`

Doble clic en el archivo **o** desde el servidor local:

```
iniciar_servidor.bat
# luego: http://localhost:8791/docs/diagramas/modelo_dimensional.html
```

Contiene cuatro diagramas. Cada caja es una tabla; las líneas son relaciones FK con su cardinalidad (1:N, N:M). Las cajas grises son dimensiones; las blancas/azules son hechos.

### Cómo leer el Mermaid en el `.md`

En VS Code con la extensión **Markdown Preview Mermaid Support** (o en GitHub, que renderiza Mermaid automáticamente), abre `MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md` y busca el bloque ` ```mermaid ` en §6. Se ve el ERD completo con las 7 dims y los 16 hechos en constelación.

Sin VS Code: pega el bloque en [mermaid.live](https://mermaid.live) (funciona offline con la extensión de VS Code; en línea en el sitio de Mermaid).

### Cómo leer el DDL directamente

`docs/esquema_dimensional.sql` está organizado así:

```
-- ═══════════════════════════════════════
-- DIMENSIONES
-- ═══════════════════════════════════════
CREATE TABLE dim_campania ...
...INSERT INTO dim_campania (key=0)...

-- ═══════════════════════════════════════
-- HECHOS
-- ═══════════════════════════════════════
CREATE TABLE fact_presupuesto_tramo ...
...

-- ═══════════════════════════════════════
-- VISTAS
-- ═══════════════════════════════════════
CREATE VIEW v_presupuesto ...
```

Cada FK a una dimensión está nombrada `fk_<hecho>_<dim>`. Los `FOREIGN KEY` apuntan a la `_key` de la dimensión; `0` es el miembro «Sin dato» (declarado antes de que lleguen datos, no `NULL`).

---

## Archivos del modelo dimensional

```
cargar_dimensional.py                 ← loader (desde raíz del proyecto)
datos/dimensional.db                  ← base resultante (se crea al correr el loader)
docs/esquema_dimensional.sql          ← DDL con comentarios SS:
docs/herramientas/test_dimensional.py ← suite 46 pruebas
docs/diagramas/modelo_dimensional.html← 4 ERD interactivos
docs/diagramas/fuentes/erd-*.erd.json ← fuentes de cada ERD
docs/MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md ← diseño, decisiones, Mermaid ERD
docs/MODELO_DIMENSIONAL_IMPLEMENTACION_2026-11-01.md ← este archivo
```
