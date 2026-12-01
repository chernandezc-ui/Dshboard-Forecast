# Modelo dimensional (solo dimensiones y hechos) — investigación, 29/10/2026

> **Estado: investigación y diseño. No hay código ni base nueva creada.** Se escribe en este archivo para no perder lo decidido. Lo que sigue pendiente está en §11.
> Mediciones hechas en **solo lectura** sobre `datos/dashboard.db` (esquema v7) y `datos/BI_Cosecha4.db`. Ninguno se modificó.
> **Informe con diagramas y ERD (HTML, archify):** [diagramas/modelo_dimensional.html](diagramas/modelo_dimensional.html). Cuatro ERD (presupuesto-cosecha-poda, curvas, Wish/escenarios, login y calidad). Fuentes en `diagramas/fuentes/` (`modelo_dimensional.archify.md`, `erd-*.erd.json` y `generador_modelo/` para rehacerlos).
> **Versión 2 (29/10/2026): 7 dimensiones y 16 hechos.** La versión 1 tenía 20 dimensiones y 17 hechos: el usuario señaló con razón que había una dimensión por cada tabla. Casi todas eran listas de códigos y pasaron a ser columnas (§4).
> **D1 resuelta:** login = **usuarios y eventos**.

## 1. Lo que pidió el usuario (palabras y límites)
1. Una base **nueva y ya estandarizada**; **no se toca** `datos/dashboard.db` ni la app actual.
2. Con **login** (usuarios y eventos) y **todas sus métricas**.
3. **Sin bronze y sin gold.** Solo **dimensiones y hechos** (esquema en estrella / constelación de hechos).
4. **Pocas dimensiones**: una dimensión por tabla no es un modelo dimensional.
5. Primero **solo investigación**; nada de código hasta tener todo cerrado.

## 2. Qué cambia al quitar bronze y gold
| Capa que se quita | Qué hacía | Cómo se cubre sin ella |
|---|---|---|
| Bronze (copia cruda de los archivos) | Poder volver a la fuente y auditar | Cada hecho lleva `carga_key` → `fact_carga` (archivo, hoja, huella SHA-256, fecha, filas). La cosecha se guarda con su **grano diario** (D3) y los archivos siguen en `archivos/` y `datos/` |
| Gold (métricas ya calculadas) | Tablas con kg/planta, t/ha, avance… | Las métricas son **cálculos sobre los hechos**: en el dashboard (como hoy en JS) o en **vistas** (no guardan datos; no son una capa). Decisión D5 |

La carga queda **archivos → dimensiones y hechos** en una transacción, igual que `cargar_datos.py` hoy.

## 3. Cómo es hoy la base (medido)
| Tabla actual | Filas | | Tabla actual | Filas |
|---|---:|---|---|---:|
| fundo | 2 (ACP, Qali) | | curva_perfil | 6.303 |
| modulo | 38 (33 ACP, 5 Qali; 3 viveros) | | wish_list / wish_semana | 87 / 4.524 |
| variedad | 78 (alias: 0) | | curva_ejecucion / _semana | 81 / 4.131 |
| licenciatario | 4 (SEKOYA, LIBRE, HORTIFRUT, OZ BLUE) | | matriz_poda | 300 (12 variedades × 25 semanas) |
| campania | 18 (16/17 a 33/34) | | poda_real | 301 |
| bloque | 182 (45 con fecha de siembra) | | precio | 0 |
| bloque_campania | 707 | | escenario / escenario_ajuste | 2 / 56 |
| programacion_tramo | 355 (5 bloques con 2+ tramos) | | curva_propia, tipo_anio | 0 / 0 |
| cosecha_semana | 8.385 | | carga | 10 |
| perfil | 220 (201 ACP, 19 Qali) | | BI `cosecha` (diaria) | **171.872** |

Hechos útiles para diseñar:
- **Volumen mínimo**: el hecho más grande son los 171.872 del BI. Cualquier motor lo aguanta sin agregados ni capas intermedias.
- **25/26 y 26/27 tienen presupuesto y cosecha real a la vez** (26/27: 18,73 M kg presupuestados vs 9,85 M kg cosechados hasta el 16/10).
- **Condición vacía ('')** en todo el histórico (≤24/25): debe ser un miembro explícito «Sin dato».
- `campania.fenomeno` está NULL y `tipo_anio` es «neutral» en las 18 campañas.
- BI diario: 6 sectores, 22 módulos, 24 turnos, 105 válvulas, 70 variedades. **El grano (fecha, sector, módulo, turno, válvula, variedad) NO es único**: 171.872 filas contra 139.424 combinaciones. Hay 3.996 filas sin área/plantas.
- **Motores presentes en esta PC**: tres servicios **SQL Server** corriendo (`MSSQLSERVER`, `LOCALHOST`, `MSSQLSERVER01`) y `sqlcmd`; `MySQL96` detenido; **no hay PostgreSQL** ni DuckDB. No se entró a ninguna instancia.

## 4. Dimensiones: solo siete, y por qué
**Regla:** una tabla es dimensión si describe algo del negocio con varios atributos para filtrar y agrupar **y** la comparten dos hechos o más. Una lista corta de códigos es una **columna** del hecho. Una combinación de listas cortas es **una** dimensión (*junk dimension*).

| Dimensión | Grano | Atributos | Quién la usa |
|---|---|---|---|
| `dim_campania` | `26/27` (18 filas) | año de inicio, fecha de corte, fenómeno, tipo de año | casi todos los hechos |
| `dim_semana` | semana de campaña 1-52 (52 filas) | semana ISO, mes de rótulo | hechos semanales; hace varios papeles (poda, instalación, inicio de cosecha) |
| `dim_bloque` | módulo + variedad | **fundo, módulo, tipo (producción/vivero), ingeniero**, variedad, fecha de siembra | presupuesto, cosecha, poda real, curva de ejecución, ajustes |
| `dim_variedad` | clave minúscula | nombre oficial, alias | bloque, perfiles, matriz, curvas propias |
| `dim_comercial` | condición × breeder × detalle | condición (Convencional/Orgánico/Sin dato), licenciatario STD, licenciatario detallado | presupuesto, Wish, precios, ajustes |
| `dim_escenario` | un escenario | nombre, color, descripción, orden, creado/actualizado, autor | ajustes y eventos |
| `dim_usuario` | login | nombre, correo, **rol**, activo, hash de clave (scrypt) | eventos y cargas |

**Qué pasó con las otras 13 de la versión 1**

| Antes | Ahora | Motivo |
|---|---|---|
| `dim_fundo`, `dim_modulo` | atributos de `dim_bloque`; en los perfiles, columna `fundo` | 2 valores; el módulo describe al bloque |
| `dim_condicion`, `dim_licenciatario`, `dim_licenciatario_detalle` | una sola `dim_comercial` | tres columnas de la misma combinación |
| `dim_fecha` | columna `fecha` en cosecha diaria, eventos y cargas | no hay atributos propios que valgan una tabla |
| `dim_sector`, `dim_serie_poda`, `dim_turno`, `dim_valvula` | columnas del hecho | códigos sin atributos |
| `dim_rol`, `dim_tipo_evento`, `dim_archivo`, `dim_control` | columnas (`rol`, `tipo_evento`, `archivo`/`hoja`, `control_codigo`) | pocos valores, sin atributos |
| `dim_curva_propia` | cabecera repetida en `fact_curva_propia_punto` | tabla vacía hoy y de un solo uso |
| `dim_perfil` (ya descartada) | dos hechos con clave fundo + variedad + semana de poda | D6 |

Todas con miembro **0 = «Sin dato»**, claves sustitutas enteras y tipo 1 (se sobrescribe).

## 5. Hechos (16), cada uno con su grano
| Hecho | Grano (una fila =) | Medidas | Dimensiones | Columnas propias (antes dimensión) | Filas hoy |
|---|---|---|---|---|---:|
| `fact_presupuesto_tramo` | tramo de Programación | ha, plantas, toneladas | campaña, bloque, comercial, semana ×3 | — | 355 |
| `fact_cosecha_dia` | día × sector × turno × válvula × bloque | kg (área y plantas del BI) | campaña, semana, bloque | `fecha`, `sector`, `turno`, `valvula`, `fila_origen` | 171.872 |
| `fact_superficie_cosecha` | bloque × campaña × sector | ha y plantas productivas | campaña, bloque | `sector` | nuevo |
| `fact_poda_real` | una poda | nº de podas | campaña, bloque, semana | `serie`, `sector`, `anio_poda` | 301 |
| `fact_perfil_tiempos` | fundo × variedad × semana de poda | semanas de formación y de cosecha | variedad, semana | `fundo` | 220 |
| `fact_curva_perfil` | perfil × semana relativa | fracción (suma 1) | variedad, semana | `fundo`, `item` | 6.303 |
| `fact_curva_ejecucion` | campaña × bloque × semana | fracción (suma 1) | campaña, bloque, semana | — | 4.131 |
| `fact_matriz_poda` | variedad × semana de poda × tipo de año | factor usado y original | variedad, semana | `tipo_anio` | 300 (×3 al pasar a filas) |
| `fact_wish_semana` | campaña × comercial × semana | fracción | campaña, comercial, semana | — | 4.524 |
| `fact_wish_aporte` | campaña × comercial | aporte del licenciatario | campaña, comercial | `criterio` | 87 |
| `fact_precio` | campaña × comercial × semana | USD/kg | campaña, comercial, semana | — | 0 |
| `fact_escenario_ajuste` | escenario × bloque × campaña × condición | poda objetivo, kg/planta | escenario, campaña, bloque, comercial | `clave` natural | 56 |
| `fact_curva_propia_punto` | un punto de una curva propia | fracción | variedad, semana | `curva_id`, `empresa`, `modo`, `activa`, `orden` | 0 |
| `fact_evento_uso` | un evento de usuario | duración | usuario, escenario | `ocurrio_en`, `tipo_evento`, `resultado` | nuevo |
| `fact_carga` | archivo × hoja cargados | filas leídas y escritas | usuario | `archivo`, `hoja`, `cargado_en`, `huella` | nuevo |
| `fact_control_calidad` | control × carga | esperado, leído, pasó | campaña | `control_codigo` | nuevo |

Los 16 hechos son 16 **granos distintos**: es normal tener más hechos que dimensiones. Si se elige cosecha solo semanal (D3), `fact_cosecha_dia` se cambia por `fact_cosecha_semana` y el resto no se mueve.

## 6. Diagrama (constelación de hechos)
```mermaid
erDiagram
  dim_campania ||--o{ fact_presupuesto_tramo : campania
  dim_bloque ||--o{ fact_presupuesto_tramo : bloque
  dim_comercial ||--o{ fact_presupuesto_tramo : comercial
  dim_semana ||--o{ fact_presupuesto_tramo : "poda / instalacion / inicio"
  dim_campania ||--o{ fact_cosecha_dia : campania
  dim_semana ||--o{ fact_cosecha_dia : semana
  dim_bloque ||--o{ fact_cosecha_dia : bloque
  dim_bloque ||--o{ fact_superficie_cosecha : bloque
  dim_campania ||--o{ fact_superficie_cosecha : campania
  dim_bloque ||--o{ fact_poda_real : bloque
  dim_campania ||--o{ fact_poda_real : campania
  dim_semana ||--o{ fact_poda_real : semana
  dim_variedad ||--o{ fact_perfil_tiempos : variedad
  dim_semana ||--o{ fact_perfil_tiempos : semana
  dim_variedad ||--o{ fact_curva_perfil : variedad
  dim_semana ||--o{ fact_curva_perfil : semana
  dim_campania ||--o{ fact_curva_ejecucion : campania
  dim_bloque ||--o{ fact_curva_ejecucion : bloque
  dim_semana ||--o{ fact_curva_ejecucion : semana
  dim_variedad ||--o{ fact_matriz_poda : variedad
  dim_semana ||--o{ fact_matriz_poda : semana
  dim_campania ||--o{ fact_wish_semana : campania
  dim_comercial ||--o{ fact_wish_semana : comercial
  dim_semana ||--o{ fact_wish_semana : semana
  dim_campania ||--o{ fact_wish_aporte : campania
  dim_comercial ||--o{ fact_wish_aporte : comercial
  dim_campania ||--o{ fact_precio : campania
  dim_comercial ||--o{ fact_precio : comercial
  dim_semana ||--o{ fact_precio : semana
  dim_escenario ||--o{ fact_escenario_ajuste : escenario
  dim_bloque ||--o{ fact_escenario_ajuste : bloque
  dim_campania ||--o{ fact_escenario_ajuste : campania
  dim_comercial ||--o{ fact_escenario_ajuste : comercial
  dim_variedad ||--o{ fact_curva_propia_punto : variedad
  dim_semana ||--o{ fact_curva_propia_punto : semana
  dim_usuario ||--o{ fact_evento_uso : usuario
  dim_escenario ||--o{ fact_evento_uso : escenario
  dim_usuario ||--o{ fact_carga : usuario
  fact_carga ||--o{ fact_control_calidad : carga
  dim_campania ||--o{ fact_control_calidad : campania
  dim_variedad ||--o{ dim_bloque : variedad
```
(Cada hecho de datos también apunta a `fact_carga` por `carga_key`; no se dibuja para no saturar.)

## 7. Mejoras frente al esquema v7
1. `ha_productivas` / `plantas_productivas` vivían **solo en la fila de menor semana** → `fact_superficie_cosecha`, hecho propio y aditivo.
2. Condición `''` y poda `0` eran valores mágicos → miembros «Sin dato» / «Sin poda».
3. `matriz_poda` con 6 columnas `f_/o_ × frío/neutral/caliente` → filas por tipo de año.
4. `wish_list` mezclaba grano de cabecera y de semana → dos hechos (`aporte` y `semana`).
5. El grano del BI diario **no es único**: se guarda el nº de fila de origen o se acepta sumarlas (D3).
6. `escenario_ajuste.clave` sin FK: se conserva como columna **y** se agrega `bloque_key` opcional (NULL si el bloque ya no existe).
7. `precio` sin campaña: entra por campaña desde el inicio (hoy está vacío).
8. La semana 53 del BI se acumula en la 52: la `fecha` real queda en el hecho diario.
9. Trazabilidad: ningún hecho sin `carga_key`.

## 8. Login y métricas dentro de «solo dimensiones y hechos»
- **Usuarios**: `dim_usuario` (con columna `rol`). La clave se guarda como **hash scrypt con sal**, nunca en claro; en SQL Server, esquema `seguridad` aparte aunque siga siendo una dimensión.
- **Qué hizo cada quién**: `fact_evento_uso` (login, logout, guardar escenario, exportar, cargar datos), con `tipo_evento` como columna.
- **Calidad de la carga**: `fact_carga` y `fact_control_calidad` (los 30 controles quedan guardados).
- **Métricas de negocio** (kg/planta, t/ha, real vs presupuesto, diferencia entre escenarios): no son tablas; se calculan sobre los hechos (D5).
- La app hoy **no tiene login**: sumarlo es trabajo de `servidor.py` (sesiones, cookie, roles), aparte del modelo.

## 9. Mapeo tabla actual → modelo nuevo
`fundo`, `modulo` → columnas de `dim_bloque` · `variedad(+alias)` → `dim_variedad` · `licenciatario` + condición → `dim_comercial` · `campania` + `tipo_anio` → `dim_campania` · `bloque` → `dim_bloque` · `bloque_campania` → (condición y breeder pasan al hecho por `comercial_key`) · `programacion_tramo` → `fact_presupuesto_tramo` · `cosecha_semana` + BI diario → `fact_cosecha_dia` + `fact_superficie_cosecha` · `poda_real` → `fact_poda_real` · `perfil` → `fact_perfil_tiempos` · `curva_perfil` → `fact_curva_perfil` · `wish_list` → `fact_wish_aporte` · `wish_semana` → `fact_wish_semana` · `curva_ejecucion(+_semana)` → `fact_curva_ejecucion` · `matriz_poda` → `fact_matriz_poda` · `precio` → `fact_precio` · `escenario` → `dim_escenario` · `escenario_ajuste` → `fact_escenario_ajuste` · `curva_propia(+_semana)` → `fact_curva_propia_punto` · `parametro` → atributos de `dim_campania` / `dim_semana` · `carga` → `fact_carga`. Las 9 vistas se reescriben sobre hechos.

## 10. Plan por fases (cuando se apruebe; nada empezado)
1. Cerrar decisiones de §11.
2. Escribir el DDL del modelo (un archivo, con miembros «Sin dato»).
3. Cargador **solo lectura** desde `dashboard.db` + BI a la base nueva (la actual no se toca).
4. Pruebas: conteos y sumas iguales a las de hoy (kg 26/27 = **18.727.481**, los 30 controles, 6.303 / 4.524 filas…).
5. Login y registro de eventos (`servidor.py`).
6. Vistas de métricas y comparación de cifras con el dashboard.
7. Recién después, decidir si la app lee de la nueva base.

## 11. Decisiones abiertas (cada una con mi recomendación)
| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D1 | Qué es «login» | usuarios · eventos · ambos | **Resuelta (29/10): usuarios y eventos** |
| D2 | Motor | SQL Server (ya corre en esta PC) · SQLite nuevo con DDL portable · PostgreSQL (no instalado) | **SQL Server si TI lo confirma como oficial**; si no, SQLite nuevo con DDL portable |
| D3 | Grano de la cosecha | solo semanal · diario atómico | **Diario atómico**: sustituye la función de bronze y cuesta 171 mil filas |
| D4 | Roles | analista, gerente solo lectura, administrador | Tres roles en la columna `rol` |
| D5 | Dónde viven las métricas | JS del dashboard · vistas SQL | **Vistas** para las que use más de una pantalla |
| D6 | Perfil (tiempos + curva) | dos hechos · una dimensión `dim_perfil` | Dos hechos: evita una dimensión de un solo uso |
| D7 | Qué entra el día uno | todo · por orden de valor | Presupuesto, cosecha, poda real, curvas, Wish; luego escenarios y login |
| D8 | Columnas que podrían ser dimensión | `sector` (6 valores; en Qali es el módulo), `fundo` en perfiles | Dejarlas como columnas; promoverlas solo si aparecen atributos |

## 12. Qué NO cambia
`datos/dashboard.db`, `servidor.py`, `trabajo_bd.py`, `cargar_datos.py`, `esquema_datos.sql` y el dashboard siguen igual. La regla de que **todo dato del presupuesto sale de `automatización del forecast_V4_andrea_sept_qali.xlsx`** se mantiene.

## 13. Relacionados
[REVISION_ESTANDAR_PARA_SQLITE_2026-10-21.md](REVISION_ESTANDAR_PARA_SQLITE_2026-10-21.md) · [DATOS_PARA_SQLITE_2026-10-28.md](DATOS_PARA_SQLITE_2026-10-28.md) · [IDEA_BASE_MAESTRA_Y_COPIAS_LOCALES.md](IDEA_BASE_MAESTRA_Y_COPIAS_LOCALES.md) · [BOSQUEJO_SQLITE_v3_estandar.sql](BOSQUEJO_SQLITE_v3_estandar.sql) · [../esquema_datos.sql](../esquema_datos.sql)
