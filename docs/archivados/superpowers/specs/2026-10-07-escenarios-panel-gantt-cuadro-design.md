# Escenarios: panel junto a la curva, Gantt simplificado, cuadro editable por campaña, limpieza de Histórico

**Fecha:** 2026-10-07 · **Estado:** aprobado por el usuario en chat · Carpeta sin git (no hay commit).

## Parte 1 — Histórico
- Borrar el `<div class="note">` bajo `#fstripHist` ("Campaña, Breeder y Condición acotan…") y todo `.vigentes-bar`.
- Eliminar "Solo variedades vigentes" por completo: `state.vigentesActivo/vigentesRefCampaign`, `vigentesVarietySet`, `updateVigentesUI`, `setVigentes`, listeners de `vigentesToggle`, `extraChips`/`onClear` de `FILTER_GROUPS.hist`, y los usos en `historyFacetRecords`, `filteredHistory`, `productivityRows`, `productivitySummaryRows`, `renderProductivity`, `applyDataset`. CSS `.vigentes-bar`.

## Parte 2 — Escenarios: panel junto a la curva (con iconos SVG)
- Fila de dos columnas: curva semanal (~70 %, alto ~340 px) + panel (~30 %). Bajo 1180 px el panel pasa debajo de la curva.
- Panel "Escenario actual": estado ("n cambios sin guardar"), nombre, iconos guardar / deshacer / descartar; "guardar como copia" solo si se está modificando un guardado. Debajo la lista de guardados compacta (casilla comparar, color, nombre, Δ %; iconos modificar / duplicar / descargar / eliminar al pasar el mouse) e icono importar.
- Iconos: sprite SVG inline (`<symbol>`), trazo fino, `currentColor`, `title` + `aria-label` en español.
- El panel de pestañas (Editor | Gantt | Detalle) sube justo bajo esa fila; "Escenarios guardados" como tarjeta aparte desaparece.
- Un solo formulario de guardado (se eliminan `editGridSaveBar`, `gEditSaveName` y el de la tarjeta vieja).
- **Guardar** = guarda (o actualiza el que se modifica), marca para comparar (`addToCompareIfRoom`), y **limpia `state.overrides`**, `editingScenarioId`, pila de deshacer; repinta editor, Gantt y curva.
- **Deshacer** único (40 pasos) para cambios del Gantt y del cuadro.
- Avisos amarillos/azules sobre la curva: se conservan (fuera de alcance agruparlos).

## Parte 3 — Gantt de poda (pestaña de Escenarios)
- Quitar franja "Estás cambiando…", línea de resultado, mini-curva, notas grandes, botón/entrada de guardar.
- Quedan leyenda, una línea de ayuda, el gráfico con arrastre y la tarjeta de la poda elegida (− / semana / +, volver a la original).
- Sigue escribiendo solo por `setPruneOverride` → `applyOverrideChange`.

## Parte 4 — Cuadro editable por campaña (reemplaza al Editor de 349 filas)
- Tabulator, una fila por empresa+módulo+variedad (66); columnas fijas: Empresa, Módulo, Variedad, Breeder.
- Por campaña (grupo de columnas): Poda (editable) | kg/planta (editable) | kg (resultado del escenario, solo lectura). Etiqueta "O" si la condición es Orgánico. Celda sin bloque: "—", no editable.
- Editable solo si la celda cumple los filtros de arriba (celda a celda); el resto atenuado. Con filtro de campaña, el cuadro se desplaza a ella.
- Se conserva: doble clic, pegado desde Excel (rango), celdas modificadas en ámbar, contador de modificadas, "Restablecer todo" (filtradas).
- Mapa de celda → bloque: `empresa|módulo|variedad|campaña` → `rowKey` (verificado: nunca hay dos condiciones en la misma campaña). `rowKey` y `state.overrides` no cambian.
- Se borra `editGridBuildData` / `initEditGrid` antiguos y su CSS.
- Riesgo: pegado por rango con columnas agrupadas y fijas → prueba aislada primero.

## Verificación
Servidor `.claude/launch.json` (puerto 8791); presupuesto real cargado desde el payload `budget` de una `.db` hacia `localStorage['acp_dashboard_budget_v1']`. Comprobar: sin errores de consola; curva = KPI; guardar limpia ajustes y deja el escenario marcado; deshacer; pegado; filtros; letra grande; 375 px. Conservar CRLF y subir `?v=N` en `index.html`.

## Orden
1 → 2+3 → 4, probando cada una.
