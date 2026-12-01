# Resumen de la sesión — 19 al 20/10/2026

Todo lo hecho en esta sesión, por tema y en el orden en que se fue pidiendo. Sigue a `archivados/RESUMEN_DEL_DIA_2026-10-19.md` (tandas 38 a 75). Para el detalle técnico de cada función, el código lleva comentarios en español encima de lo que cambió.

**Reglas que se mantuvieron:** los Excel originales de `archivos/` no se modifican; cada cambio de `.js` o `.css` subió su `?v=N` en `index.html`; se probó en el navegador integrado (puerto 8791, `preview_start dashboard`) cargando `automatización del forecast_V4_andrea_sept_qali.xlsx`; al terminar cada prueba se borraron los datos de prueba (ahora con `BigStore.clearAll()`, ver §10) y se restauró el tamaño de ventana.

**Versiones al cierre:** `app.js` 165 · `escenario.js` 144 · `gantt.js` 38 · `wishlist.js` 43 · `exportaciones.js` 30 · `matrizPoda.js` 18 · `almacen.js` 1 (nuevo) · `historicoGraficos.js` 9 (carga bajo demanda) · `styles.css` 162 · `calendario.js` 8 · `matrizCurvas.js` 13 · `filtros.js` 18.

> Nota de saltos de línea: `gantt.js` y `app.js` son CRLF; `escenario.js`, `wishlist.js`, `exportaciones.js`, `index.html` y `styles.css` son LF (los comentarios de versiones anteriores decían que `escenario.js` y `wishlist.js` eran CRLF: ya no es así). Al parchear con Python se conserva el que tenga cada archivo.

---

## 1. Colores y nombres fijos

| Qué | Color | Dónde |
|---|---|---|
| Wish List | `#203864` (azul oscuro) | `WISH_COLOR` en `wishlist.js` |
| Presupuesto («Ppto») | `#FFC000` (amarillo) | `PPTO_COLOR` en `wishlist.js` |
| Ajuste Sept. 26/27 | `#8497B0` | `ADJ_COLOR` en `escenario.js` |

- Se aplican a curvas, chips de comparación, columnas de tablas, tarjeta del Wish List, filas del calendario de poda y exportaciones a Excel (`EXP_BASE`).
- **Nombre «Presupuesto» en vez de «base»** en todo el simulador (tarjeta de KPI, menú lateral, leyendas, tablas, Wish List, exportaciones). «Poda base» se queda como está. El selector «Escenario base» pasó a llamarse «Presupuesto»; la etiqueta de la lista, «PPTO». En el código interno el concepto sigue llamándose «base» (`baseScenario()`, `state.baseScenarioId`).
- **Nombres por campaña** (`baseLabelFor`, `excelLabelFor`): la campaña **26/27** se muestra como **«Ajuste Sept. 26/27»** (su base es la proyección de septiembre); las demás, **«Presupuesto 27/28»**, **«Presupuesto 28/29»**… Con una sola campaña a la vista el nombre lleva esa campaña; con varias, «Presupuesto». El Wish List se llama «Wish List 27/28».
- Con un escenario elegido como presupuesto (estrella) lo que es «el presupuesto» toma **el color de ese escenario** (§6).

## 2. Curva semanal (gráfico principal)

- **Sin «Comparar sin matriz de poda»** (casilla y línea punteada fuera).
- **Sin la línea «Ejecución real».**
- **Sin las casillas «Presupuesto» y «Wish List»** del gráfico: esas líneas salen siempre.
- **Wish List solo de 27/28** (`SIM_WISH_LINE_CAMP`): con otra campaña sola no sale; con varias, solo «Wish List 27/28».
- **Varias campañas (hasta 4, `SIM_MULTI_REF_MAX`):** una línea del Presupuesto (o «Ajuste Sept.») por campaña, el Wish List de 27/28 y, de cada escenario guardado marcado, una línea en las campañas que modifica. Con más de 4 solo van las del presupuesto, cada una con el color de su campaña.
- **Todas las líneas continuas** (antes el Wish List y las de varias campañas iban punteadas). Solo las líneas de precio (USD/kg, opcionales) siguen punteadas.
- **El presupuesto del Excel siempre se dibuja** (`excelCurveOf`), aunque otro escenario esté elegido como presupuesto con la estrella. Antes, al darle la estrella, la línea amarilla pasaba a dibujar los datos del escenario y quedaba tapada por su propia línea.
- **Se quitó «Escenario actual»** de todos los gráficos y tablas: curva, por mes, diferencia, apilado (usa el presupuesto), vistas del Wish List (en el modelo del Wish el «actual» es ahora el presupuesto: `perCond.cur = base`), chips de comparación y «Resumen por campaña». Los cambios del Editor solo se ven al guardarlos como escenario. Siguen con él: el panel «Escenario actual» (para editar y guardar), las tarjetas de arriba y las exportaciones a Excel.
- **Vista «Desempeño por campaña» (barras)**: su botón se ocultó (`hidden`) y la vista se retiró (`why('campaign')`).
- **Vista «Diferencia»**: solo barras de escenarios guardados; los indicadores de arriba quedaron como pastillas por escenario.
- **Eje X en negro y sin «%»** en todos los gráficos (`renderDynamicChart`, `app.js`): la vista por mes ya no trae el porcentaje cubierto bajo el mes. En **Histórico**, el eje X va en negro y **negrita** (`xBold` en `histPerfChart` y `histChart`; `hgAxisRich`).

## 3. «Resumen por campaña» y KPI

- La tabla sale **siempre**, también con una sola campaña.
- Columnas: Campaña · Presupuesto kg · **kg/planta de cada escenario que se compara** (Presupuesto y guardados marcados) · Pico semanal · Semana del pico · Ha productivas. Sin «Δ kg», «Δ %», «Escenario kg» ni kg/planta del escenario actual. Los encabezados de kg/planta llevan solo el punto de color (el nombre completo está en el globo).
- En los escenarios guardados que no tocan una campaña, esa celda va en «—»; en el total, «—» si no cubren todas las campañas.
- **KPI «Rendimiento (kg/planta)» eliminado** por completo (tarjeta, comparación y código).

## 4. Escenarios

- **Un escenario solo aplica a las campañas donde hizo cambios** (`scenarioCampaigns`, `scenarioApplies`, `compareScenarios`): fuera de ellas no se dibuja ni se calcula (curva, Wish List, Consolidado, exportaciones, contador del menú lateral). En la lista, su fila se atenúa y la casilla se deshabilita con un globo que dice qué campaña cambia; sigue marcada y vuelve al regresar a su campaña. Sin ajustes propios aplica a todas.
- Cada escenario muestra bajo el nombre una línea gris: «Cambia 26/27 · 27/28 · N bloques», y su **descripción** (completa al resaltarlo).
- **Renombrar:** el botón de guardar se activa también al cambiar solo el nombre o la descripción de un escenario que se está modificando (antes solo con ajustes).
- **Color del «Escenario actual»:** el punto del panel abre un selector. Con un escenario guardado en edición cambia el de ese; con uno nuevo, el color se conserva al guardar (`state.currentColor`).
- **Guardado:** el escenario nuevo toma el color que mostraba el «Escenario actual» antes de guardar.
- **Resaltar vs asignar como presupuesto:** hacer clic en el **nombre** solo resalta (su línea se engrosa, los demás escenarios se atenúan; el Presupuesto y el Wish no cambian). La **estrella ☆** asigna el escenario como presupuesto y ahora **pide confirmación**.
- **Estrella = presupuesto de comparación** (§6).
- **Importar:** el icono suelto pasó a un botón con texto «Importar escenario» (`#scenImportBtn`); el campo de archivo ya no está con `display:none` y se puede volver a elegir el mismo `.json`. Al importar, el escenario recibe el siguiente color libre (no el del archivo).

## 5. Gantt de poda y calendario

**Gantt editable (pestaña de Escenarios):**
- **«Ver todo»:** dibuja todos los bloques de la **campaña y la empresa** elegidas (ignora módulo, variedad, etc.; lo que no cumple el resto de filtros va en gris). El texto quedó solo «Ver todo».
- **Por módulo:** una fila por empresa + módulo + campaña (+ semana de poda: 13 de 247 combinaciones tienen variedades con podas distintas y salen en 2 filas). Sin columna Variedad. Mover una barra mueve todas las variedades de la fila; «Deshacer» las revierte juntas (`ganttBuildModuleModel`, `ganttEditSet`, `ganttEditShift`, `ganttItemCur`). La tarjeta de la fila lista las variedades y dice «varias semanas» si el Editor dejó semanas distintas por variedad.
- **Toggle «Ver variedad»** (`#gEditShowVar`): vuelve a una fila por módulo y variedad.
- Las barras de la poda del presupuesto van en **amarillo** (la campaña se lee en su fila); los colores propios quedan para los escenarios (filas «↳»). La leyenda dice «Poda del presupuesto».
- Con un escenario elegido como presupuesto, las barras de base pasan a **sus semanas de poda y a su color**; las filas «↳» se calculan contra él; el «Escenario actual» solo sale si se mueve respecto de esa base (`ganttBaseView`, `ganttBaseOv`, `ganttBaseColor`).
- La pantalla suelta «Gantt de Poda» (oculta) sigue con colores por campaña.

**Calendario de poda (bajo el Gantt):**
- Sin filas de diferencia (Δ ha), sin pestaña «% acumulado» y sin pestaña «% de la campaña»: queda solo «ha podadas», en **enteros** (el total también). El cuadro «Avance programado» conserva «ha total», «ha hasta hoy» y «% avance».
- **Desglose por módulo:** clic en una celda con ha (o en el total) abre un cuadro pequeño pegado a la celda con módulos, variedades y ha (decimales), marcando las podas movidas; se cierra con ×, Esc o clic fuera. El total de la fila desglosa toda la campaña.
- Con «Ver todo» activo, el calendario y el aviso de la semana resaltada suman los mismos bloques que el Gantt.
- La fila del presupuesto va en amarillo (o en el color del escenario elegido como presupuesto).

## 6. Escenario elegido como presupuesto (estrella)

- El presupuesto de comparación es el del Excel o el escenario con la estrella. Todo lo que es «el presupuesto» lleva su color: leyendas, chips, columnas, Gantt (barras, leyenda, calendario) y **un punto de color** en la línea «PRESUPUESTO …» del panel y en la tarjeta «Presupuesto» de arriba (amarillo por defecto).
- Probado con dos escenarios (rosado y verde): los puntos pasan amarillo → rosado → verde → amarillo al asignar y quitar la estrella.

## 7. Editor de Ajustes — columna «Semana campaña» (oculta por ahora)

> **Desde el final del 20/10 la columna está oculta** (`GRID_SHOW_REST = false` en `escenario.js`, justo encima de `editGridColumns`). El cálculo sigue activo; para mostrarla, poner `true`.

Por cada campaña, junto a «Poda». Cuenta las semanas **entre campañas**:
- **Con campaña anterior:** poda de esta campaña − fin de la cosecha anterior, en el calendario real (año × 52 + semana, con la 53 fundida en la 52; el × 52 solo sirve para restar fechas de años distintos). La cosecha de una campaña empieza en su año (25/26 = 2025): inicio = poda + semanas de formación (hoja Tiempos); si poda + formación pasa de 52, la poda fue el año anterior. Fin de cosecha = inicio + semanas de cosecha.
- **Se muestra siempre en positivo.** 0 = la cosecha termina justo cuando toca podar; **negro** = descanso; **rojo** = traslape (la poda cae antes de que termine la cosecha anterior; el globo lo explica). Se resalta si difiere del presupuesto. Cambia al mover la poda de cualquiera de las dos campañas.
- **Primera campaña de un bloque nuevo:** semanas desde la **fecha de siembra** (`Fechas_Siembra.xlsx`) hasta la poda, en **azul cursiva**; solo si son ≤ 52 (poda dentro del primer año). Las plantaciones más viejas (22 casos, de 100 a 350 semanas de edad) quedan en «—»: ya tuvieron campañas anteriores que no están en el presupuesto. Ejemplos: Magica Mód 4 = 1, Mód 5 = 3, Mód 6 = 19, Sekoya Pop Mód 1 = 1.
- **Por qué hay «—»** (38 de 349 bloques): 31 son plantaciones que aparecen por primera vez en esa campaña (se cubren con la siembra si hay fecha) y 7 no tienen en Tiempos la poda de la campaña anterior (ACP Imperial 4, Malibu 50, Manila 50, Test Block 52; Qali Imperial 3 y 4). 34 primeras campañas no están en `Fechas_Siembra.xlsx`. Por ahora **no se estima** con la semana de poda más cercana (decisión pendiente).
- En campañas posteriores casi todo es 0 porque las podas son iguales de un año a otro y formación + cosecha suman 52.

## 8. Pantalla y presentación

- **Disposición «Lado a lado» fija:** el selector Apilada / Lado a lado quedó oculto (`hidden`); `_simLayoutPref` es siempre `'sbs'` (en menos de 1100 px se apila solo).
- **Textos descriptivos ocultos** (etapa de presentación): avisos de datos, ayudas, lecturas, notas de pantallas, leyendas pequeñas del calendario y la línea de ayuda del Gantt (solo cuando no hay nada seleccionado). Se mantienen los estados cortos, el cuadro de revisión de datos al cargar y los globos «i». **Para verlos otra vez, abrir la página con `?textos`** (agrega la clase `show-help` a `<html>`; regla al final de `styles.css`).
- **Consolidado:** orden nuevo → (1) «Aporte por…» (tabla), (2) tabla «semana a semana», (3) gráfico de barras al final. Al ampliar el aporte con ⛶ se ve solo la tabla.
- **Ventana ampliada (⛶):** la cabecera es una cuadrícula fija (título y ✕ arriba; pestañas y controles en una fila debajo), así los botones ya no cambian de lugar según el contenido.

## 9. Archivos de datos

Sin cambios en los Excel. Se usó `archivos/automatización del forecast_V4_andrea_sept_qali.xlsx` como archivo de trabajo, `Fechas_Siembra.xlsx` (45 fechas) y `BI_Cosecha2.xlsx` (8.155 filas semanales tras el resumen) para probar.

## 10. Almacenamiento: de localStorage a IndexedDB (`almacen.js`, nuevo)

- localStorage tiene un tope fijo por navegador (5 a 10 MB) que ninguna página puede subir. Los datos pesados viven ahora en **IndexedDB**: presupuesto, copia del Excel, histórico, detalle del Excel, matriz de poda, escenarios y curvas propias. Se leen a memoria al arrancar y cada cambio se escribe en segundo plano.
- API igual a la de localStorage: `BigStore.getItem / setItem / removeItem`; extras: `BigStore.ready` (promesa), `BigStore.clearAll()` (borra todo, para pruebas), `BigStore.usage()`.
- **Arranque:** `index.html` carga `almacen.js` y `app.js` se inserta recién cuando `BigStore.ready` se cumple (el resto de los scripts se cargan como siempre).
- **Migración automática:** lo que ya estaba en localStorage con esas claves pasa a IndexedDB la primera vez y se borra de localStorage (probado con un escenario viejo).
- **Respaldo:** sin IndexedDB todo sigue en localStorage. Los datos quedan atados a la dirección desde la que se abre (`http://localhost:8791` y `index.html` con doble clic guardan por separado).
- Siguen en localStorage: preferencias, tipo de año, precios, fechas de siembra, escenario elegido como presupuesto, vistas.
- Probado: se cargaron presupuesto, fechas de siembra e histórico, se recargó y todo volvió (el histórico antes fallaba al guardarse por falta de espacio).

## 11. Cosas que se encontraron o corrigieron en el camino

- El presupuesto del Excel dejaba de verse al dar la estrella (§2).
- Mi primer «Semana campaña» con siembra daba cifras de cientos de semanas en plantaciones viejas (edad, no descanso): se limitó a ≤ 52 (§7).
- Un «% avance» del calendario se borró por error al pedir quitar la pestaña «% de la campaña»: se restauró.
- El navegador puede conservar `escenario.js`/`index.html` viejos: tras cada entrega conviene **Ctrl+F5**.
- El puerto 8791 a veces lo ocupa un servidor del usuario; si se cae, `preview_start dashboard` levanta el de prueba.

## 12. Decisiones del usuario en esta sesión

- 26/27 se muestra como «Ajuste Sept.»; el Wish List solo de 27/28; presupuesto de 28/29 en adelante con su nombre y color amarillo.
- «Escenario actual» se quita del todo de gráficos y tablas.
- Gantt por módulo con toggle para ver variedad; «Ver todo» respeta campaña y empresa.
- «Semana campaña» siempre en positivo; la siembra sirve para la primera campaña de bloques nuevos.
- Datos grandes a IndexedDB.

## 13. Pendiente y sin probar

- Abrir en **Excel real** las exportaciones con los nombres y colores nuevos.
- **Edge y Firefox** (IndexedDB y el arranque diferido de `app.js` solo se probaron en el navegador integrado).
- Arrastrar con el ratón una barra agrupada del Gantt por módulo (se probó con los botones, flechas y Deshacer).
- **Siembra:** completar `Fechas_Siembra.xlsx` para los 34 bloques sin fecha; decidir si para los 7 casos sin Tiempos se usa la semana de poda más cercana.
- **Exportaciones a Excel:** todavía traen «Escenario actual» y «base» en algunas hojas (se limpió solo la pantalla).
- Columna «Semana campaña» oculta: decidir cuándo volver a mostrarla.
- Tarjeta «ESCENARIO» de arriba: sigue mostrando los kg del escenario actual.
- Código dormant: vista `campaign` (Desempeño por campaña), `simCampaignPerformance`, `gridViewScenario` / `gridViewBanner`.
- Importar escenario: decidir si debe conservar el color del archivo.
