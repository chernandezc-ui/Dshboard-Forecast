# Histórico de cosecha: lectura fácil ("para una persona de 70 años")

**Proyecto:** Dashboard Presupuesto Arándano (Evergreen V6 EDITABLE)
**Fecha:** 2026-10-06
**Estado:** implementado y verificado en el navegador (Excel base + `BI_Cosecha2.csv`).

Los tres cuadros del final de **Histórico y Productividad** (curvas históricas, total por campaña y resumen de productividad) se rehicieron para leerse sin esfuerzo. Además, un botón **"A+ Letra grande"** agranda toda la aplicación.

---

## 1. Qué problemas había (medidos)

| Problema | Antes |
|---|---|
| Letra | Ejes de los gráficos 8 px, leyenda 9 px, rótulos 8,5 px, textos de apoyo 10 px. |
| Contraste | Textos grises entre 4,2 y 5,9 (conviene 7 o más). |
| Campaña en curso | La 26/27 solo tiene datos hasta el 19/09/2026 (7,6 M kg frente a 24,5 M de la 25/26), pero entraba como si estuviera completa: en el promedio, en los totales y en las curvas. |
| Jerga | "S38", "t/ha", "% Acumulado", "Aporte", "S14 → S13 (año siguiente)". |
| Emojis 🔴🔵 | El significado (años de El Niño / La Niña) solo salía al pasar el mouse. |
| Interruptor "% Acumulado" | No cambiaba de color al encenderse: no se sabía si estaba activo. |
| Colores del resumen | "Campaña más baja" salía en verde y "Rango histórico" en rojo (estaban corridos). |
| Círculo | 4 a 11 porciones; los colores se repiten pasadas 8 campañas. |

## 2. Qué cambió en cada cuadro

### "¿Cómo se cosechó cada campaña, semana a semana?" (antes "Curvas históricas de cosecha")
- Frase de ayuda visible: "Cada línea es una campaña. Cuanto más alta está la línea, más kilos se cosecharon esa semana."
- **Eje en meses** (se escribe el mes donde empieza cada mes); el globo al pasar el mouse dice "Semana 38 · Sep".
- Recuadro "Meses que se muestran": "De mayo a abril (sigue en el año siguiente)" en vez de "S14 → S13".
- Interruptor claro: "Ver como avance de la campaña (de 0 % a 100 %)", ahora cambia de color y mueve la perilla.
- **Menos líneas por defecto**: la campaña más reciente y las dos anteriores (antes 4). El resto se agrega con los botones de campaña.
- Los botones de campaña muestran un punto del **color de su línea** (hacen de leyenda) y dicen con palabras "en curso", "El Niño" o "La Niña"; debajo hay una línea que lo explica.
- **Campaña en curso**: línea punteada, nombre "26/27 (en curso)", y se corta en la última semana con dato.
- **Promedio**: "Promedio de las campañas completas" (ya no arrastra la campaña en curso).
- **Frase de lectura** debajo: "La campaña 25/26 tuvo su semana más alta en la semana 37 (septiembre): 1.330.226 kg. En toda la campaña se cosecharon 24.529.780 kg. La campaña 26/27 sigue en marcha: hasta la semana 38 (septiembre) lleva 7.586.085 kg."

### "Total cosechado por campaña" (antes "Aporte por campaña", un círculo)
- **Barras horizontales** con el número al final de cada una; la campaña más antigua arriba.
- La campaña en curso va con barra más clara y punteada, y una nota: "La campaña 26/27 sigue en marcha: lleva 7.586.085 kg hasta la semana 38 (septiembre), por eso su barra es más corta."

### "¿Cuánto rinde cada hectárea?" (antes "Resumen de productividad")
- Frase de ayuda: "Se mide en toneladas por hectárea: cuántas toneladas de fruta da cada hectárea sembrada en una campaña."
- Cuatro datos con letra de 24 px y la unidad escrita completa ("toneladas por hectárea"): rendimiento promedio, ▲ mejor campaña, ▼ campaña más baja y "Desde X hasta Y".
- **No incluye la campaña en curso** (con el histórico): el promedio pasó de 10,8 a 11,3 t/ha. La nota lo dice: "No incluye la campaña 26/27: todavía no termina."
- Colores corregidos: la mejor en verde, la más baja en rojo, lo demás neutro.

**Regla de "en curso"** (`campaignInProgress`, `app.js`): es la campaña cuya etiqueta es la real de hoy (`currentCampaignLabel()`: el 6/10/2026 es la 26/27; el cambio de etiqueta es en abril).

**Diseño:** el primer cuadro ocupa todo el ancho; los otros dos van lado a lado debajo. Letra de títulos 20 px, ayudas 15 px, botones 15 px; textos oscuros (contraste de 9 a 1 o más). En pantallas de menos de 1180 px quedan en una columna.

## 3. Botón "A+ Letra grande"

- Está en la barra superior; agranda **todos** los textos de todas las páginas un 30 % (12 px → 15,6 px; las notas de 10 px → 13 px) y los de los gráficos. Se recuerda en ese navegador. El botón pasa a decir "Letra normal".
- Cómo funciona: todos los `font-size` de `styles.css` ahora son `calc(Npx * var(--fs,1))`; el botón pone `--fs: 1.3`. Los gráficos (que dibujan su texto en canvas) leen la misma variable con `fontScale()` (`app.js`).
- Con la letra grande los filtros pasan a 4 columnas (3 y 2 en pantallas medianas y celular) y las tarjetas de KPI crecen en alto; probado en las 5 páginas a 1280, 1000 y 375 px: sin recortes ni desplazamiento horizontal.
- **Por qué no se usó el zoom de CSS (`zoom`):** se probó y descoloca el globo de los gráficos (al pasar el mouse sobre la semana 38 mostraba la semana 45). Con este método el globo queda bien.
- Sigue funcionando el zoom normal del navegador (Ctrl y +).

## 4. Tres arreglos pequeños (hechos junto con esto)

1. **Aviso de poda que no se borraba:** tras "restablecer" un ajuste, el aviso "la semana de poda que elegiste no tiene curva propia…" seguía visible, y también heredaba el de un escenario guardado. `aggregate()` ahora limpia las marcas de la fila antes de calcular (`escenario.js`).
2. **Texto de archivos y nombres sin código:** un nombre de escenario como `<img onerror=…>` ejecutaba código (al importar un escenario ajeno). Ahora `escapeHtml()` (`notificaciones.js`) se usa en la lista y el banner de escenarios, en las notificaciones, en la ventana "Revisión de datos" y en el resumen de carga.
3. **Aviso al perder ajustes sin guardar:** al recargar o cerrar la pestaña, y al cargar otro presupuesto o pulsar "Borrar datos cargados", se pregunta antes si hay ajustes sin guardar como escenario (`confirmDiscardAdjustments`, `beforeunload`). Antes `archivados/INFORME_BASE_DE_DATOS_LOCAL.md` decía que ese aviso existía, pero no existía.

## 5. Archivos tocados

| Archivo | Cambio |
|---|---|
| `index.html` | Tres cuadros nuevos, botón "Letra grande", versiones. |
| `styles.css` (v65) | Estilos de lectura fácil; todos los tamaños de letra pasan por `--fs`. |
| `app.js` (v109) | `renderHistoryChart`, `renderCampaignBars`, `renderProductivitySummary`, chips, `campaignInProgress`, `fontScale`, `initBigText`, avisos de descarte. |
| `escenario.js` (v40) | Limpieza de marcas en `aggregate`, escapes, `confirmDiscardAdjustments`, `beforeunload`. |
| `notificaciones.js` (v3) | `escapeHtml`. |

## 6. Verificación

Con el Excel base y `BI_Cosecha2.csv`: textos y tamaños medidos en pantalla (títulos 20 px, ayudas 15 px, valores 24 px); líneas, chips, barras y frases de lectura comprobados con datos reales; interruptor de avance (máximo 100 %); agregar y quitar campañas; letra grande en las 5 páginas; `beforeunload`/confirmaciones y escape de HTML con un nombre malicioso; sin errores en consola.

## 7. Pendiente / ideas no hechas

- La tabla de productividad del principio de la página (celdas rojo/verde) sigue dependiendo del color: convendría agregar flechas o palabras.
- Los ejes y barras siguen en **kg** (decisión del 05/10); "millones de kg" evitaría números de 9 dígitos si se prefiere.
- Wish List: el gráfico, la brecha por semana y el detalle semanal todavía apilan campañas (ver `FILTROS_ESTANDAR.md`, sección 8).
- ~~El gráfico de Gantt no sigue la "Letra grande".~~ **Resuelto (2026-10-06):** el gráfico del Gantt (texto, alto de fila y columnas) ahora sigue el botón (`ganttLayout` en `gantt.js`, ver `GANTT_PODA.md`). Sin revisar con letra grande: la vista "Tabla" y la vista "Calendario" del Gantt (HTML, columnas de ancho fijo).

## 8. Actualización 07/10/2026: análisis de campañas

Los tres cuadros de este documento se ampliaron a cinco gráficos con vistas (cuándo se cosecha, kilos por campaña y por variedad, hectáreas y rendimiento, rendimiento por variedad y pico de la cosecha). Ver la **novena tanda** de `CAMBIOS_2026-10-07.md`. Cambios sobre lo descrito arriba: el interruptor «avance» pasó a ser una vista («Avance de la campaña»), las barras horizontales de «Total cosechado por campaña» pasaron a columnas con el cambio contra la campaña anterior, y el rendimiento por campaña ahora es kilos ÷ hectáreas (antes, promedio de los t/ha de cada bloque).

**Nota (07/10/2026):** el apartado de gráficos descrito arriba está **oculto por ahora** (`#histAnalytics` con `hidden`); la tabla, los filtros y las tarjetas de arriba siguen visibles. Ver la última entrada de `CAMBIOS_2026-10-07.md`.
