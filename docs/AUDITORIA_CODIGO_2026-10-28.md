# Revisión de calidad del código (28/10/2026): Prompt Maestro de calidad, simplificación y refactorización segura

Se aplicó `D:\Proyecctos\Backend\Prompt_Maestro_Calidad_Codigo_IA.md` al Dashboard (modo **saneamiento + consolidación**, porque desde la auditoría del 12/10 se hicieron las tandas 30 a 42: poda real de QALI, bloqueo de podas hechas, rangos, «Kg por mes», ventana grande con Editor). Cada cifra de este documento sale de una ejecución real de hoy; lo que no se pudo medir figura como **no medido**.

**Estado de la verificación: CON ADVERTENCIAS.** No hay bloqueos (ninguna prueba falla, no hay errores de sintaxis ni de consola, no se tocó ningún contrato). Las advertencias están en el §4.

## 1. Comprobaciones (sintaxis y análisis estático antes de los cambios; pruebas en la página después)

| Comprobación | Resultado |
|---|---|
| Sintaxis de los 19 `.js` propios (`node --check`) y `servidor.py` (`py_compile`) | Sin errores |
| `test_compactar.js`, `test_semanas_entre_campanas.js`, `test_podas.py` | Pasan |
| Alcance de funciones (`reach.js`) | 578 de 578 alcanzables |
| Declaraciones de primer nivel sin usar (`audit.js`) | 0 de 844 (el 12/10 eran 627 declaraciones y 1 sin usar) |
| Nombres declarados dos veces / ids que el JS busca y no existen / funciones con cuerpo idéntico | 0 / 0 / 0 |
| `console.log`, `debugger`, `FIXME`, `HACK` | 0 (las 4 coincidencias de «TODO» son la palabra en español dentro de comentarios) |
| `catch` vacíos sin motivo escrito | 0 |
| Variables locales sin leer (`audit3.js`) | 37 avisos; se revisaron los de funciones reales (`wishWin`, `common`, `realVistas`, `allOverrides`, `tramos`, `posSet`, `base`, `grey`, `fixed`, `groups`, `sortOnly`) y **todos son falsos positivos** (se usan). El resto son el nombre de la propia función |
| Fotos de comportamiento (`snapshot_modelo.js`: 8 Gantt, Editor, curva, calendario y Excel) | Calculadas dos veces, tras el cambio de CSS y tras el de `index.html`: curva `23386f0e:2727`, Editor `aefc5217:45733`, Gantt `661f28b0:36967`, **idénticas entre sí**. No hay foto de antes de esta sesión: los dos cambios son de CSS e ids y no tocan datos |
| Pruebas en la página: `probar_bloqueo_poda_hecha.js`, `probar_kg_por_mes.js`, `probar_ventana_grande.js` | Pasan (1600 × 900, presupuesto estándar) |
| Errores de consola | Ninguno |
| Cobertura de código, duplicación en %, complejidad cognitiva | **No medido** (el proyecto no tiene framework de pruebas ni analizador; no se instaló nada). Como señal de complejidad se usó la longitud de las funciones (§3) |

## 2. Qué se limpió (código muerto demostrado, sin cambiar comportamiento)

| Qué | Dónde | Evidencia |
|---|---|---|
| **27 reglas de CSS muertas** (`.kpi-scope-row`, `.analytics-grid`, `.dk-sub`/`.dk-chip`, `.gpc-seg`, `.kpi-vals`, `.kpi-cmp`/`.kc`, `.kpi-wide`, `.ss-note`, `.cmp-dd-count`): quedaron de pantallas y controles ya quitados (por ejemplo, el contador del límite de escenarios) | `styles.css` (`?v=177`): 109.138 → 107.217 bytes (−1,8 %) | Ninguna de esas clases aparece en el HTML ni en el JS, ni escrita entera ni por prefijo dinámico (`'k-' + x`, `` `k-${x}` ``). Con la página cargada (4 pantallas) ninguna está presente en el DOM. Llaves balanceadas, 0 consola |
| **5 ids sin ningún uso** (`simLayoutBar`, `zoomAporte`, `zoomConsol`, `zoomBrecha`, `moduleChartBox`): contenedores que antes eran las pestañas viejas de la ventana grande | `index.html` | Buscados en HTML, JS, CSS y documentos: solo existían en su propia etiqueta. Se quitó el atributo `id`; el contenedor y su contenido quedan igual |
| **Herramientas de auditoría al día** | `docs/herramientas/audit.js`, `audit3.js`, `reach.js` | Tenían una lista fija de 14 archivos (no veían `podasReal.js`, `almacen.js`, `compactar.js`, `historicoBD.js`, `historicoVista.js`); ahora leen todos los `.js` de la carpeta, sin los `.min.js` |
| **Herramienta nueva** | `docs/herramientas/css_muerto.js` | Lista (y con `--aplicar` quita) las reglas de CSS cuyas clases nadie puede generar |

No se tocaron `app.js`, `escenario.js`, `gantt.js` ni el resto del JS: la revisión no encontró nada demostrablemente muerto ni duplicado.

## 3. Lo que se midió y NO se tocó (deuda registrada)

**Funciones largas** (≥120 líneas): hay 13; las cinco que ya estaban el 12/10 **crecieron**:

| Función | 12/10 | 28/10 |
|---|---|---|
| `renderSim` (`escenario.js`) | 451 | **524** → **33** el mismo 28/10, tras la decisión R1 (ver §5 y la entrada (44) de `CAMBIOS_2026-10-07.md`) |
| `buildFromProgramacion` (`app.js`) | 202 | 262 |
| `renderDynamicChart` (`app.js`) | 191 | 219 |
| `wireEscenarioEvents` (`escenario.js`) | 197 | 212 |
| `buildEscenariosBook` (`exportaciones.js`) | 194 | 205 |

Más: `productivityModel` 148, `ganttChartOption` 145, `renderProductivity` 143, `buildHistoryFromLedgerRows` 137, `buildWishBook` 136, `buildHistoricoBook` 134, `renderScenarios` 131, `hgRenderKg` 122. Los archivos de más de 400 líneas son 9 (`app.js` 3.889, `escenario.js` 3.241, `gantt.js` 1.405, `wishlist.js` 1.172, `historicoGraficos.js` 809, `exportaciones.js` 732, `matrizCurvas.js` 589, `ganttPantalla.js` 507, `filtros.js` 421).

**Por qué no se refactorizaron en la primera pasada:** es riesgo **medio** (varias funciones, estados e integraciones) y el prompt pide pruebas de caracterización antes de cambiar la estructura. Las fotos del modelo (curva, Editor, Gantt, calendario, Excel) no cubrían el dibujo de `renderSim`. Ese hueco se cerró después, el mismo 28/10, con `probar_render_sim.js` (decisión R1, §5): `renderSim` quedó en 33 líneas y la función larga que sigue en `escenario.js` es `wireEscenarioEvents`. Las demás de la tabla siguen pendientes (R2).

**Otros hallazgos sin acción:**
- Ids de `index.html` sin uso: los 3 de tarjetas del Histórico (`hxFindingsCard`, `hxModuleCard`, `histPerfCard`) y el ícono `i-camp` se quitaron el 28/10 (R3: esa pantalla está viva, no oculta); quedan `i-trash`, `i-edit`, `i-download` e `i-usd` (se piden por nombre desde variables; no se pueden dar por muertos con esta búsqueda).
- El `ECharts`/`Tabulator` minificados quedaron fuera de todo análisis (son de terceros).

## 4. Advertencias y riesgos que quedan

1. **Verificación parcial de la interfaz:** no hay pruebas automáticas del dibujo; la evidencia son las fotos del modelo, tres pruebas dentro de la página y la inspección en pantalla. No se probó arrastrar un rango de celdas del Editor con el ratón dentro de la ventana grande ni cruzar los 1100 px con la ventana abierta.
2. **Las pruebas dentro de la página dependen del tamaño de la ventana:** al emular 1600 × 900 hay que lanzar un evento `resize` antes de probar; si no, la pantalla sigue en el diseño apilado y `probar_ventana_grande.js` falla en «la lista de escenarios vuelve a su panel». No es un fallo del código; se descubrió hoy.
3. **El servidor que ya tienes abierto (8791) corre una versión vieja de `servidor.py`:** reinícialo con `iniciar_servidor.bat` para que lea la poda real de QALI con el módulo `Q`+sector.
4. **Sin copia de la versión anterior de `styles.css` e `index.html` dentro del proyecto** (el proyecto no usa git): las copias previas a este cambio están solo en el espacio temporal de la sesión.

## 5. Decisiones que necesitan tu visto bueno

| # | Qué | Recomendación |
|---|---|---|
| R1 | **HECHO el 28/10.** Pruebas de caracterización del dibujo de `renderSim` (`probar_render_sim.js`, 58 combinaciones al hacerla, hoy 54 sin la vista retirada, de vista, modo, campañas, escenarios y precios) y división en 22 funciones (la más larga, 50 líneas). 58 de 58 idénticas antes y después de dividir. Límites que quedan: avisos `_edicionPoda*`, nota de cobertura de curva, nota del efecto de la matriz con matriz cargada y el límite exacto de 4 campañas no están cubiertos | Cerrada |
| R2 | **En marcha.** Hechas el 28/10: `renderSim`, `buildFromProgramacion` (262 → 28 líneas, 41 huellas), los tres libros de Excel de `exportaciones.js` (205 → 14, 136 → 13 y 134 → 10; 39 huellas), `productivityModel` (148 → 24; 27 huellas) y `renderProductivity` (143 → 16; 27 combinaciones, 67 huellas; entrada (54) de `CAMBIOS_2026-10-07.md`). Hechas el 02/11 (entrada 90): `buildHistoryFromLedgerRows` (137 → 5; 37 huellas), `hgRenderKg` (122 → 22; 22 huellas) y `renderScenarios` (131 → 14; 30 huellas). Cerrado el 04/11 (entrada 91): `ganttChartOption` (182 → 18; 948 huellas), `renderDynamicChart` (224 → 21; 398 huellas) y `wireEscenarioEvents` (215 → 12; 137 huellas). Ninguna función del proyecto pasa de 120 líneas. R5 (04/11, entrada 92): también se dividieron las que pasaban de 90 (`ganttBuildModel`, `ganttBuildModuleModel`, `renderHistoryChart`, `initWishModule`, `buildWishCurves`); la más larga quedaba en 82 líneas. R6 (04/11, entrada 93): también `curveForRow`, `groupProgramacionRows`, `hgRenderTiming`, `initMatrizCurvas` e `initEditGrid`; la más larga queda en 78 líneas (`initGanttEdit`) | Una por vez, con la misma técnica |
| R4 | **HECHO el 28/10** (entrada (46) de `CAMBIOS_2026-10-07.md`): se quitó el código muerto de la vista retirada «Desempeño por campaña» (`simDrawCampaign`, `simCampaignPerformance`, la barra `simCampBar` y su preferencia guardada): −62 líneas en `escenario.js` y −9 en `index.html`, 54 de 54 combinaciones de `probar_render_sim.js` idénticas | Cerrada |
| R3 | **CERRADA el 28/10, sin borrar nada.** La premisa era errónea: no hay un módulo oculto del Histórico; las tarjetas `hx-*` son la pantalla viva de Histórico y Productividad. Solo se quitaron 3 ids sueltos de sus tarjetas y el ícono `i-camp` huérfano (entrada (48)) | Cerrada |

## 6. Cómo repetir esta revisión
Desde la carpeta del proyecto, sin instalar nada:

```bash
node docs/herramientas/audit.js "$PWD"        # declaraciones sin usar, nombres repetidos, ids, clases, restos de depuración, funciones largas
node docs/herramientas/audit3.js "$PWD"       # variables locales sin leer (revisar a mano: hay falsos positivos)
node docs/herramientas/reach.js "$PWD"        # funciones alcanzables desde los puntos de entrada
node docs/herramientas/css_muerto.js "$PWD"   # reglas de CSS muertas (solo lista; --aplicar las quita)
```

Las pruebas dentro de la página (`snapshot_modelo.js`, `probar_*.js`, entre ellas `probar_render_sim.js` con `fotos_render_sim.json`) se explican en `README_EDITAR.txt`.
