# Escenarios y Wish List con BD_ARA del Forecast como única fuente del presupuesto

**Fecha:** 30/11/2026 · **Estado:** diseño para revisión (sin código todavía).

## 1. Objetivo
Que la única fuente de verdad de los **volúmenes** (bloques, ha, plantas, toneladas, poda y curva semanal) sea la hoja **BD_ARA** del Excel del Forecast, a través del **corte activo** de `datos/forecast_arandano.db`. Escenarios deja de leer el presupuesto de `datos/dashboard.db` y todo lo demás sigue funcionando.

## 2. Decisiones tomadas (30/11/2026)
| Tema | Decisión |
|---|---|
| Alcance | Se reemplaza **solo el presupuesto** (Programación y su curva semanal). En `dashboard.db` se quedan los catálogos y parámetros que BD_ARA no trae, y el trabajo del usuario. |
| Escenarios guardados | Se **conservan**: sus ajustes se aplican a los mismos bloques de BD_ARA. Los que no existen en BD_ARA se listan como «no aplicables». |
| Puente | Pasa a ser **«Guardar como corte»**, con el blindaje actual: solo bloques cambiados, nunca borra, y sin cambios no escribe. |
| Matriz de poda | Hasta 27/28 con matriz de poda. Desde 28/29 sin ella: solo la matriz ENOS del Forecast, ya incluida en las toneladas de BD_ARA. |

## 3. Qué sale de dónde
| Pieza | Hoy | Después |
|---|---|---|
| Bloques (Fundo, Campaña, Mód, Variedad, Condición, ha, Plantas, t, Poda, Transición, Inicio Cosecha, Licenciatario) | `dashboard.db › programacion_tramo` | **Forecast: corte activo, filas OPERACIONES** |
| Curva semanal de cada bloque | calculada: t × curva por semana de poda | **Forecast: `forecast_semana`** (la de BD_ARA tal cual) |
| Campañas | 25/26–33/34 | **25/26–39/40** |
| Curvas por semana de poda (para **mover** la poda) | `dashboard.db › curva_perfil` | sin cambio (BD_ARA no las trae) |
| Tiempos de formación | `dashboard.db › perfil` | sin cambio |
| Matriz de poda (≤ 27/28) | `dashboard.db › matriz_poda` | sin cambio |
| Curvas en ejecución, poda real, histórico de cosecha | `dashboard.db` | sin cambio |
| Curvas del Wish List (% por breeder y condición) | `dashboard.db › wish_list` | fase 1: sin cambio · fase 2: desde la 2.ª tabla de BD_ARA (ver §6) |
| Sector / Ingeniero | `programacion_tramo` / catálogo | catálogo de `dashboard.db` por Fundo + Módulo (BD_ARA no los trae) |
| Escenarios, precios, tipo de año, curvas propias | `dashboard.db` (trabajo) | sin cambio |

## 4. Cómo se implementa (sin reescribir Escenarios)
La hoja Programación **ya tiene las mismas columnas que BD_ARA**, como lo menciona `programacionRowFields` en `app.js`. Por eso el cambio es en el servidor:

1. **`lectura_estandar.leer_estandar()`**: la lista `programacion` sale del corte activo del Forecast, con los mismos nombres de columna (`Año`, `Campaña`, `Fundo`, `Mód`, `Variedad`, `Condición`, `ha`, `kg/Planta`, `Plantas`, `t`, `Poda`, `Instalación`, `Licenciatario`, `Licenciatario STD`, `Transición`, `Inicio Cosecha`). Cada fila trae además `semanas` (la curva de BD_ARA). `origen` pasa a ser el corte activo (nombre y huella), así la página vuelve a leer sola cuando cambia el corte.
2. **`app.js › buildFromProgramacion`**: si la fila trae `semanas`, esa es la curva del bloque (`weekly`, `base_pct`). Si no, se calcula como hoy. Así presupuesto = Forecast al kg.
3. **El escenario «Forecast (corte activo)» se quita**, porque ahora es la propia línea «Presupuesto». «Crear escenario» desde un corte del historial se conserva, para comparar cortes.
4. **Puente → «Guardar como corte»**: el servidor **deja de aplicar el ENOS** a lo publicado. La base ya es BD_ARA, con ENOS incluido; aplicarlo de nuevo lo contaría dos veces. Se mantienen: solo bloques cambiados, nunca borra y sin cambios no escribe.
5. **Escenarios guardados**: al cargar, se listan los ajustes cuyo bloque no existe en BD_ARA (aviso en la lista, sin borrarlos).
6. **`cargar_datos.py`** sigue cargando del presupuesto F-PYA solo curvas por poda, tiempos, matriz, ejecución y detalle. `programacion_tramo` y `wish_list` dejan de usarse y se eliminan en una etapa posterior, cuando todo esté validado.

## 5. Riesgos y cómo se controlan
- **Bloques que cambian de nombre** (condición, módulo o variedad escritos distinto): se cruzan sin tildes ni mayúsculas, y los que no cruzan se reportan.
- **Breeders**: BD_ARA usa `Licenciatario STD` (SEKOYA, LIBRE, HORTIFRUT, OZ BLUE), igual que el catálogo de `dashboard.db`.
- **Mover la poda en un bloque de BD_ARA**: la curva se reacomoda con las curvas por semana de poda de `dashboard.db`. Si la variedad o fundo no tiene curva, se conserva la de BD_ARA y se avisa, igual que hoy.
- **Rendimiento**: unas 630 filas y unas 18.000 semanas; se sirven en un solo JSON, como hoy.

## 6. Abierto (fase 2)
- **Wish List**: hoy la curva % sale de `dashboard.db`. BD_ARA trae la misma tabla debajo de la principal (fila 645: «Año | Criterio | Condicion | Aporte_Licenciatario | Licenciatario_STD | …»). Para que también venga del Forecast, el cargador debe guardarla, lo que implica un archivo más o cambiar el invariante de «5 Parquets fijos».

## 7. Pruebas
- **Servidor**: `leer_estandar` desde el Forecast devuelve las mismas columnas; los totales por campaña coinciden con BD_ARA y la curva semanal coincide con `forecast_semana`.
- **Página**: «Presupuesto» = Forecast al kg por campaña; los escenarios guardados se aplican; mover la poda funciona con la matriz hasta 27/28 y sin matriz desde 28/29.
- **«Guardar como corte»**: sin cambios no escribe; con cambios publica solo esos bloques, sin doble ENOS.
- **Navegador**: 375/768/1024/1440 px, 0 errores de consola y red.
