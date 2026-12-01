# Gantt de Poda

**Estado:** implementado (2026-10-05). Pantalla "▦ Gantt de Poda" en el menú — **oculta del menú desde el 07/10/2026, solo por ahora** (quitar `hidden` del botón `data-page="gantt"` en `index.html` para volver a verla); el Gantt de la pestaña «Gantt de poda» de Escenarios sigue y no depende de ella. Ver `INDICE_DOCUMENTACION.md`.

## Cómo es el Gantt del Excel (hoja "Gantt Poda", presupuesto)
- Rango B2:AX83. Eje: semanas 46→52 y 1→36 (noviembre a septiembre).
- Filas: Fundo, Módulo, ha, Variedad, Actividad (Siembra / Poda / Movimiento de plantas / Eliminación) y Año.
- Leyenda de colores: Poda 2024 (amarillo), Poda 2025 (azul), Poda 2026 (celeste), Mov. plantas (verde), Prop. comercial (café), Siembra (verde claro), Eliminación (rojo).
- Está **pintado a mano** (celdas con "X"/"Y"); solo la columna `ha` viene de otra hoja (`Histórico Cosecha`). No alimenta ningún cálculo.
- Cada módulo muestra 3 podas seguidas sobre el mismo eje para ver cómo se mueve de un año a otro.
- Las semanas de la fila "Poda 2026" **coinciden** con `Programacion` (Año 26) del forecast (Mód 1 S2, Mód 2 S7, Mód 7 S8, Mód 8 S2, Mód 11-1 S51…); 2 diferencias de 1 semana (Mód 3, Mód 10) por ser otra versión del Excel.

## Qué se implementó (alcance acordado)
- **Poda por campaña, automática** desde `Programacion` (`base_prune`): una fila por módulo+variedad y campaña; cada campaña con su color (el mismo mapa de colores que Histórico).
- **Solo lectura, muestra tus escenarios:** bajo cada poda base aparece una fila "↳ escenario" (con el color del escenario y los "+3"/"−2" semanas de diferencia) por cada escenario que mueva esa poda. Se dibujan el **Escenario actual** (lo que editas ahora en Escenarios, si ya tiene ajustes de poda) y los **escenarios guardados que marques** con las casillas de arriba — el mismo conjunto (`state.compare`, tope de 4) que Escenarios y Wish List, así que marcar en una pantalla se refleja en las otras. Si un escenario no mueve ninguna poda de lo que se ve, se avisa.
  - *Corrección (2026-10-05):* la primera versión solo dibujaba el escenario actual y no los guardados; además movía la celda base. Ahora la poda base nunca se mueve y cada escenario tiene su propia fila.
- Filtros propios: Campaña (por defecto la actual y sus dos vecinas, como los 3 años del Excel), Empresa, Módulo, Variedad e Ingeniero.
- Eje: semanas 41→52 (año anterior al de la campaña) y 1→40; solo se dibuja el tramo que usan los datos (±1 semana), calculado sobre todo el presupuesto para que no "salte" al filtrar.
- Tooltip en cada celda: semana, mes y año real (ej. "semana 49 (dic 2025)"), condición y ha.
- Avisos: sin ajustes en Escenarios / cuántas filas están movidas; filas sin semana de poda (no se pueden dibujar).

## Dos vistas de los mismos datos (2026-10-05)
- **Gráfico (por defecto en pantallas anchas):** ECharts con series *custom* (encabezado fijo con meses y semanas, columnas de texto por fila y celdas de color con tooltip). Se ven ~25 filas y se desplaza con la rueda (3 filas por giro; en el primer/último renglón la página sigue su scroll) o con la barra de la derecha. **"⇩ Imagen PNG"** descarga todas las filas (no solo las visibles), útil para presentaciones.
- **Tabla (por defecto en celular):** HTML estilo Excel; imprime bien.
- Las dos salen de un mismo modelo (`ganttBuildModel`), así que muestran exactamente lo mismo.

## Fuera de alcance (a propósito)
- Barras de formación y cosecha (se pueden calcular con `Tiempos`; el Excel no las tiene).
- Actividades manuales (siembra, movimiento de plantas, eliminación, propuesta comercial): no vienen en el forecast (de siembra solo 29 de 355 filas, columna `Instalación`, con semanas como 2, 23, 49). Si se quieren, hace falta una hoja "Actividades" en el Excel o capturarlas en la página.
- Arrastrar para mover la poda **en esta pantalla** (sigue siendo de solo lectura). Mover podas se hace en la pestaña "Gantt de poda" de Escenarios (ver la última sección de este documento).

## Archivos
`gantt.js` (nuevo), `filtros.js` (`GANTT_FILTER_FIELDS`), `app.js` (título, render al entrar, `ganttOnDataset`, `initGanttModule`), `index.html`, `styles.css`.

## Verificación (datos reales, Chrome y Edge)
- Las 349 podas dibujadas (todas las campañas) coinciden con la semana de poda de `Programacion`, calculado aparte en Python (con la regla del dashboard de poda dominante por kg).
- Escenarios guardados: con 2 escenarios guardados (poda +3 en Mód 4 y 5; −2 en Mód 7 y 8) las filas "↳" dibujadas coinciden con las podas guardadas (2 de 2 y 3 de 3); las casillas se sincronizan con Escenarios; el escenario actual se muestra junto a los guardados.
- Vista gráfico: las 349 celdas base coinciden con `Programacion`; la rueda mueve 3 filas por giro; PNG de 119 filas = 2352×5840 px; cambiar entre Gráfico y Tabla y filtros con pocas filas (sin scroll) funcionan; en celular (390 px) arranca en Tabla sin desbordar.
- Filtro por ingeniero (Giselle Tixe → módulos 8, 9.1, 9.2, 11.1, 11.2); estado vacío sin presupuesto y tras "Borrar datos cargados"; ~50 ms para dibujar las 349 filas; sin errores en consola; sin desbordamiento horizontal en 390 px.

## Vista "Calendario" (2026-10-05)
Tercera vista junto a Gráfico y Tabla (`ganttcal.js`). Semana por semana y en palabras:
- **Tarjeta "Esta semana"**: qué se poda hoy (módulos, bloques, ha) o, si no hay nada, cuál es la próxima poda y en cuántas semanas; con la barra "X de Y ha (Z %)". Si la poda de la campaña ya terminó, lo dice.
- **Agenda**: una línea por semana con estado (✓ ya pasó / ● esta semana / pendiente), fechas reales (lunes a domingo, semanas ISO), módulos, bloques, ha de esa semana y acumulado. Clic en una línea = detalle de cada bloque.
- Una campaña a la vez (por defecto la de la poda de hoy: desde la semana 41 ya toca la campaña del año siguiente). Selector "Mostrar": presupuesto o uno de los escenarios (actual / guardados marcados); con escenario aparece la columna "ha del presupuesto" para comparar.
- **"Van X de Y ha" = lo programado** (hoja `Programacion`), no avance real de campo; así se rotula en pantalla.

### Poda de varias semanas
- Columna **opcional** en `Programacion`: `Poda fin` (también `Poda_Fin`, `Fin poda`, `Semana fin poda`, `Poda hasta`) = semana en que termina la poda (ej. `Poda` 42, `Poda fin` 44). Sin la columna todo funciona como antes (una semana). El Excel de forecast actual **no la trae**.
- Gantt (gráfico y tabla): una barra cubre todas las semanas del tramo. Calendario: el bloque aparece en cada semana del tramo y sus ha se reparten **parejo** entre ellas (el Excel no dice cuánto se poda cada semana; se avisa en pantalla). Cruza el cambio de año (51 → 1) sin problema.
- Una "Poda fin" anterior al inicio se ignora y se avisa en "Revisión de datos del presupuesto".
- Un bloque con renglones de `Programacion` en semanas distintas (ej. Sekoya Pop Qali Q3 26/27: 47,8 ha en la semana 51 y 11,7 ha en la 2) ahora dibuja **cada tramo** en su semana (antes todo iba a la de mayor kg). Los renglones sin área ni kg (≈0 ha) no se dibujan.
- Dónde están hoy esos tramos de varias semanas: en la hoja **"Gantt Poda" del Excel del presupuesto** (pintada a mano; ej. Mód 9-1 Imperial 2024 semanas 20–22, Mód 10 2025 semanas 49–50, Mód 4 y 5 2024 semanas 4–5). No se leen automáticamente: harían falta los colores de celda y homologar nombres ("Mód 4 y 5", "Qali 1"…).

### Eliminación automática — espacio reservado
- El Excel marca la "Eliminación" en rojo (ej. Mód 4 y 5 Biloxi/Ventura 2025, semanas 50–51, luego se siembra Magica). **No hay regla definida**, así que no se calcula nada: el calendario muestra el aviso "🗑 Eliminación de plantas · próximamente".
- Para implementarla: devolver la lista en `gcalEliminations(rsCampaign, campaign)` (`ganttcal.js`, `{ week, to?, company, module, variety, ha }`) y poner `GCAL_ELIM.defined = true`. El calendario ya la muestra (etiqueta roja por semana, detalle y resumen); no suma a las ha de poda.

### Verificación (Excel real, Chrome y Edge)
- Calendario vs. cálculo independiente en Python (a nivel de renglón del Excel): 27/28 (16 semanas, 1.849,4 ha), 26/27 (15 semanas, 1.445,1 ha), fecha simulada 7-ene-2026 (semana 2: 5 bloques, 209,0 ha, 770 de 1.445 ha) y escenario "+3 en Mód 4 y 5" (2 bloques movidos): semanas, ha, acumulado, bloques y módulos coinciden al 100 %.
- Hoy (semana 41 de 2026): "Esta semana no hay podas programadas · próxima: semana 48 (23–29 nov), Módulos 4 y 6, 144 ha · 0 de 1.849 ha".
- Gantt: 349 de 349 podas coinciden con `Programacion` (+1 celda por el segundo tramo de Q3 = 350 en gráfico y tabla); escenarios guardados siguen dibujándose.
- Tramos de varias semanas probados con una copia de prueba del Excel con la columna `Poda fin` (6→8, 51→1 y un caso inválido 5→3).
- Celular (390 px): sin desborde horizontal; sin errores en consola.


## Gantt editable: pestaña "Gantt de poda" dentro de Escenarios (2026-10-06)

Tercera pestaña junto a "Editor de Ajustes" y "Detalle semanal…" (Escenarios). Es el mismo dibujo de esta pantalla, pero aquí **se mueven las podas**. Propuesta y razones: `archivados/PROPUESTA_GANTT_INTERACTIVO_Y_EDITOR_POR_CAMPANA.md` (fase 1).

### Cómo se usa
- **Arrastrar** una barra de color hasta otra semana (mientras se arrastra: barra fantasma con la semana destino y, en la fila, las semanas en que el Excel SÍ tiene curva se pintan de verde claro; **Escape** cancela; se puede soltar fuera del gráfico).
- O **hacer clic** en una barra (o en una zona vacía de su fila) y usar la tarjeta de abajo: botones **− / +** (de a una semana, en círculo: 52 + 1 = 1), casilla para escribir la semana, y **"Volver a la original"**. Es la alternativa para quien no pueda arrastrar con precisión y la única en pantallas táctiles o de menos de 900 px.
- **"↶ Deshacer último cambio"** (hasta 40 pasos); debajo de la franja queda escrito el último cambio.
- Usa los **filtros de arriba de Escenarios**. Igual que el Editor de Ajustes: **sin filtro es solo de lectura**.
- Mini-curva (Base vs Escenario actual, o una línea por campaña si hay varias) y línea "Resultado ahora" (los mismos números de los KPI de arriba), para ver el efecto sin subir a la curva grande.
- Los escenarios guardados que estén marcados para comparar se dibujan en filas "↳" **solo de comparación** (no se arrastran; para cambiarlos se pulsa "✎ Modificar" en su tarjeta).

### ¿Qué escenario se cambia?
Siempre el **Escenario actual** (`state.overrides`), y la franja de arriba lo dice: "Estás cambiando: Escenario actual — con cambios sin guardar", o "«Nombre» — al guardar se actualiza este mismo escenario" si se entró con "✎ Modificar". El **presupuesto base nunca se modifica**. Guardar: nombre + "Guardar como escenario" (o "Actualizar escenario") en la misma franja.

### Cómo se conecta (sin tocar ningún cálculo)
Todo sale de un solo sitio: `state.overrides[clave] = { targetPrune, targetYield }`. El Gantt escribe con `setPruneOverride(clave, semana)` → `applyOverrideChange` (`escenario.js`), que deja al día la celda del Editor, los contadores, la barra de guardar y la curva, igual que una edición en la tabla (comprobado: la curva sale idéntica a la del Editor). Por eso el Editor, la curva grande, los KPI, esta pantalla Gantt y los escenarios guardados se enteran solos. El kg/planta que ya tuviera ajustado el bloque se conserva.

### Reglas para que no engañe
- **Semana sin curva en el Excel:** mover la poda cambia la *forma* de la curva (no los kg totales). Si la semana elegida no tiene curva para esa variedad, se aplica la regla de siempre (semana registrada más cercana, hasta 3 de distancia; si no, la más próxima hasta 26; si no, se conserva la curva original) y se avisa en la tarjeta y con un aviso (`pruneWeekStatus`, `escenario.js`, copia la regla de `curvaReal` sin tocar la fila). Con los datos de hoy 30 de 38 bloques de la campaña 26/27 tienen cobertura parcial.
- **Candado 🔒:** una poda con dos tramos o de varias semanas se ve pero no se mueve (el simulador guarda una sola semana de poda por bloque). Con el Excel de hoy es **1 bloque** (Qali Q3 Sekoya Pop 26/27: semanas 51 y 2); Qali Q2 también tenía un renglón de semana 0 pero sin área ni kg, que el Gantt ya descartaba, así que sí se mueve.
- **Eje con 4 semanas de holgura** a cada lado (en la pantalla de solo lectura son 1) para poder arrastrar más allá de las podas actuales; si el cambio se sale del rango, el eje se amplía solo.
- **Letra grande:** el gráfico (texto, alto de fila y columnas de la izquierda) sigue el botón "A+ Letra grande" (`ganttLayout`/`fontScale`). Esto también corrige la pantalla Gantt de solo lectura, que antes dibujaba el texto con tamaños fijos. Con letra grande el gráfico de la pestaña se desplaza de lado si las semanas no caben.
- Al cargar otro presupuesto se olvida lo que se podía deshacer.

### Archivos
`index.html` (pestaña y panel; versiones styles v66, escenario v41, gantt v11), `gantt.js` (`ganttLayout`, modelo con `opts.edit`, `ganttChartOption(model, zoom, ctx)`, sección "GANTT EDITABLE": `renderGanttEdit`, `ganttBindEdit`, `ganttEditSet`, `ganttEditUndo`, mini-curva, tarjeta), `escenario.js` (`_simLast`, `pruneWeekStatus`, `applyOverrideChange`, `setPruneOverride`, pestañas internas, botones de guardar), `styles.css` (clases `gedit-*`).

### Verificación (Excel real, navegador)
- Arrastre real con el ratón (semana 2 → 6, "+4") y soltar cruzando el cambio de año (48 → 8, "+12"); con el gráfico desplazado la fila correcta se mueve.
- La curva por el Gantt = la curva por el Editor (mismos kg semana a semana; 33 semanas cambian, total conservado).
- Editor → Gantt y Gantt → Editor (celda marcada como modificada, contadores); − / +, casilla, "Volver a la original", Deshacer en orden inverso; aviso de semana sin curva (semana 14 de Magica → "se usa la 13", igual que la nota de la curva); candado.
- Guardar desde la pestaña (crea escenario), "✎ Modificar" + guardar (actualiza el mismo, no crea otro), "Cancelar edición"; la franja pasa a "ya guardado" justo después de guardar (se corrigió un desfase que la dejaba en "sin guardar").
- Pantalla Gantt de solo lectura igual que antes (medidas con letra normal idénticas) y con las filas "↳ Escenario actual". Letra grande (×1,3), varias campañas, celular de 375 px (sin arrastre, botones − / +, sin desborde de la página); sin errores en consola.
- Escape y soltar fuera del gráfico se probaron con eventos del ratón generados por programa (el panel de pruebas no permite mantener el botón apretado entre acciones).
