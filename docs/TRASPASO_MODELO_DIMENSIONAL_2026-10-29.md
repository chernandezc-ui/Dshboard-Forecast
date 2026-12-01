# Traspaso: base nueva dimensional (para continuar en otra sesión o equipo) — 29/10/2026

Léelo entero antes de tocar nada. Es el estado exacto al cerrar la sesión del 29/10/2026.

## 1. En una línea
El usuario quiere una **base de datos NUEVA y estandarizada**, solo **dimensiones y hechos** (sin bronze ni gold), con **login (usuarios y eventos)** y métricas. **No se toca** `datos/dashboard.db` ni la app. **Solo investigación: no se ha escrito DDL, cargador ni base.** Hasta que el usuario cierre las decisiones de §5, no escribir código del modelo.

## 2. Qué se decidió (y qué no)
| Tema | Estado |
|---|---|
| Capas | Solo dimensiones y hechos. Sin bronze ni gold (decisión del usuario) |
| Login | **Usuarios y eventos** (D1 resuelta) |
| Cantidad de dimensiones | **7** (v2). La v1 tenía 20 y el usuario la rechazó: «una dimensión por cada tabla». No volver a ese enfoque |
| Hechos | **16**, cada uno con su grano distinto |
| Motor | **Abierto (D2)**. Hay 3 instancias de SQL Server activas en la PC del usuario (`MSSQLSERVER`, `LOCALHOST`, `MSSQLSERVER01`) y `sqlcmd`; no hay PostgreSQL. No se entró a ninguna |
| Código | Nada escrito |

**Las 7 dimensiones:** `dim_campania`, `dim_semana` (52 filas), `dim_bloque` (con fundo, módulo, tipo, ingeniero, variedad, siembra), `dim_variedad`, `dim_comercial` (condición × breeder × detalle), `dim_escenario`, `dim_usuario` (con `rol` y `clave_hash` scrypt).

**Regla de diseño (la que el usuario exigió):** una tabla es dimensión solo si tiene varios atributos para filtrar/agrupar **y** la usan 2 o más hechos. Listas cortas de códigos (sector, serie de poda, turno, válvula, rol, tipo de evento, archivo, control, fundo en perfiles) = **columnas del hecho**. Combinación de listas cortas = una sola dimensión (junk).

**Los 16 hechos:** `fact_presupuesto_tramo`, `fact_cosecha_dia`, `fact_superficie_cosecha`, `fact_poda_real`, `fact_perfil_tiempos`, `fact_curva_perfil`, `fact_curva_ejecucion`, `fact_matriz_poda`, `fact_wish_semana`, `fact_wish_aporte`, `fact_precio`, `fact_escenario_ajuste`, `fact_curva_propia_punto`, `fact_evento_uso`, `fact_carga`, `fact_control_calidad`. Todo hecho de datos lleva `carga_key` → `fact_carga` (así se cubre la trazabilidad que daba bronze).

## 3. Dónde está todo (rutas del proyecto `D:\Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE`)
| Qué | Archivo |
|---|---|
| **Diseño completo** (dimensiones, hechos con grano, Mermaid, mejoras sobre el esquema v7, mapeo tabla a tabla, plan por fases, decisiones D1–D8) | `docs/MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md` |
| **Informe visual** con 4 ERD y matriz hecho × dimensión (HTML autocontenido, abre con doble clic) | `docs/diagramas/modelo_dimensional.html` |
| Fuente del informe | `docs/diagramas/fuentes/modelo_dimensional.archify.md` (generado) y `docs/diagramas/fuentes/erd-nucleo.erd.json`, `erd-curvas.erd.json`, `erd-wish.erd.json`, `erd-login.erd.json` (generados) |
| **Fuente editable** del informe y generador | `docs/diagramas/fuentes/generador_modelo/compacto.md` (se edita aquí) y `generar_erd.py` (lo convierte en los JSON y en el `.archify.md`) |
| Recibos de verificación de archify | `docs/diagramas/modelo_dimensional.finalize.json`, `.delivery.json`, `.finalize-summary.json` (no borrar a mano: ligan el HTML con su verificación) |
| Esta lista y el índice | `docs/INDICE_DOCUMENTACION.md` (fila de `MODELO_DIMENSIONAL_…`) |
| Memoria del asistente | `C:\Users\Soporte\.claude\projects\D--Dashboard-Presupuesto-Arandano-Evergreen-V6-EDITABLE\memory\modelo-dimensional-nueva-bd.md` |

## 4. Cómo rehacer el informe
Requisitos: Node 18+ (probado con v24.19.0), Chrome instalado, y **archify** (skill instalada en `C:\Users\Soporte\.claude\skills\archify`, copiada de `github.com/tt-a1i/archify`, carpeta `archify/archify`). Si no está: `npx skills add tt-a1i/archify -g`, o `git clone --depth 1 https://github.com/tt-a1i/archify` y copiar esa subcarpeta a `~/.claude/skills/archify`. Comprobar con `node <skill>/bin/archify.mjs doctor`.

Pasos (PowerShell, desde cualquier carpeta; ojo: no dejar el directorio de trabajo dentro de `docs/diagramas/fuentes` al terminar):
```powershell
$env:ARCHIFY_UPDATE_CHECK_DISABLED = "1"      # sin consultas de red
$py = "D:\Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE\python_portable\python.exe"
$a  = "$env:USERPROFILE\.claude\skills\archify\bin\archify.mjs"
$f  = "D:\Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE\docs\diagramas\fuentes"
& $py -I "$f\generador_modelo\generar_erd.py"         # regenera los 4 .erd.json y el .archify.md
Set-Location $f
node $a finalize explainer modelo_dimensional.archify.md ..\modelo_dimensional.html --quality standard --json
Set-Location ..
node $a browser-check modelo_dimensional.html --json --out-dir <carpeta_temporal>
```
**Lecciones (ahorran horas):**
- Hay que pasar `--quality standard` a `finalize`: con el `showcase` por defecto, cualquier ERD con más de un par de relaciones falla por cruces de líneas. `@meta quality_profile=standard` dentro del `.md` **no** basta.
- Los `@erd` compactos del explainer no permiten rejilla: por eso `generar_erd.py` los convierte en `@diagram erd source=…` con filas y columnas explícitas.
- El `browser-check` exige texto ≥ 10 px y que el grafo quepa en el visor. Lo que funcionó: **3 columnas** por ERD, anchos de entidad ≈ `6,5 × (letras del nombre + tipo + 1) + 80`, y en el ERD de presupuesto/cosecha/poda **sin rótulos en las relaciones** y `gapX` 28 (`COMPACTOS` en el script). Más de 4 diagramas nativos por documento no se permite.
- Las celdas de tabla no pueden ir vacías (usar `·` o `—`), y las insignias `{good:…}` solo funcionan al final de la celda.
- Las IDs de pasos no pueden repetir las de los paneles (por eso `paso-leer`, `paso-dims`…).
- «Answer», «Sources» y «Ask» salen en inglés: son etiquetas fijas del visor aunque `locale=es`.
- Para ver el resultado sin el navegador integrado (sus capturas fallan a veces): `chrome --headless=new --window-size=1440,4600 --virtual-time-budget=6000 --screenshot=<png> file:///…/modelo_dimensional.html`.

## 5. Decisiones abiertas (el usuario debe responder; ahí se retoma)
| # | Decisión | Recomendación |
|---|---|---|
| D2 | Motor: SQL Server · SQLite nuevo con DDL portable · PostgreSQL | **SQL Server si TI lo confirma como oficial** (confirmar cuál de las 3 instancias y si las PC de los analistas llegan) |
| D3 | Cosecha solo semanal o diaria atómica | **Diaria atómica** (171.872 filas; hace de bronze) |
| D4 | Roles | analista, gerente solo lectura, administrador (columna `rol`) |
| D5 | Métricas en el JS del dashboard o en vistas SQL | vistas para lo que use más de una pantalla |
| D6 | Perfil (tiempos + curva): dos hechos o `dim_perfil` | dos hechos |
| D7 | Qué entra el día uno | presupuesto, cosecha, poda real, curvas, Wish; luego escenarios y login |
| D8 | ¿`sector` (6 valores; en Qali es el módulo) u otra columna debe ser dimensión? | dejar como columna; **última pregunta abierta al usuario** |

## 6. Siguiente paso concreto cuando se retome
1. Pedir al usuario D2 (motor) y D8 (`sector`); el resto tiene recomendación por defecto.
2. Si responde, actualizar `compacto.md` y el documento de diseño, y regenerar el informe (§4).
3. Solo con el visto bueno expreso: escribir el DDL (un archivo, con miembros «Sin dato»), luego el cargador **de solo lectura** desde `datos/dashboard.db` y `datos/BI_Cosecha4.db`, y las pruebas de igualdad con las cifras de hoy (26/27 = **18.727.481 kg**, 30 controles, 8.385 filas semanales, 6.303 de curva de perfil, 4.524 de Wish). Plan completo en §10 del documento de diseño.

## 7. Datos medidos que sostienen el diseño (solo lectura, 29/10/2026)
- `datos/dashboard.db` esquema v7: 26 tablas; bloque 182, bloque_campania 707, programacion_tramo 355, cosecha_semana 8.385, curva_perfil 6.303, wish_semana 4.524, curva_ejecucion_semana 4.131, matriz_poda 300, poda_real 301, escenario 2, escenario_ajuste 56, precio 0.
- BI `cosecha`: 171.872 filas; el grano (fecha, sector, módulo, turno, válvula, variedad) **no es único** (139.424 combinaciones); 3.996 filas sin área/plantas; 6 sectores, 22 módulos, 24 turnos, 105 válvulas, 70 variedades.
- 25/26 y 26/27 tienen presupuesto **y** cosecha real (26/27: 18,73 M kg presupuestados vs 9,85 M kg cosechados al 16/10).
- Condición vacía en todo el histórico (≤24/25); `campania.fenomeno` NULL y `tipo_anio` «neutral» en las 18 campañas.

## 8. Reglas del proyecto que siguen vigentes
- Hablar y documentar en **español simple**. No tocar los Excel de `archivos/`. Todo dato del presupuesto sale de `archivos/automatización del forecast_V4_andrea_sept_qali.xlsx`.
- No borrar ni recrear `datos/dashboard.db` (el usuario ya tiene escenarios guardados ahí); si hace falta migrar, `trabajo_bd.abrir_base` respalda en `datos/respaldo/`.
- Probar con copias de la base y otro puerto (no usar 8791, que es del usuario).
- Parches en archivos: usar Edit; un helper de PowerShell ya corrompió `styles.css` una vez (ver memoria `feedback-parches-powershell`).
- Más contexto general del proyecto: `docs/CONTEXTO_PARA_AGENTE.md`, `docs/PROXIMOS_AVANCES.md`, `docs/INDICE_DOCUMENTACION.md`.
