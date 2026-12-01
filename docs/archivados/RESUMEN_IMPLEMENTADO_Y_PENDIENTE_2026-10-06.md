# Resumen del día: lo implementado y lo que falta

> **Documento histórico (06/10/2026).** Su lista «Lo que falta por implementar» quedó vieja: por ejemplo, el editor por campaña (Fase 2) ya se hizo. Estado actual y pendientes: `INDICE_DOCUMENTACION.md`.

**Proyecto:** Dashboard Presupuesto Arándano (Evergreen V6 EDITABLE)
**Fecha:** 2026-10-06
**Dónde:** `D:\Proyecctos\Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE` (la carpeta `prueba_viabilidad` es un experimento y `D:\Proyecctos prueba sqlite` es un trabajo aparte: **no se tocaron**).

Este documento junta en un solo lugar lo que se hizo hoy y lo que quedó pendiente. El detalle de cada tema está en el documento que se indica en cada sección.

---

## 1. Lo implementado hoy (de un vistazo)

| # | Tema | Resultado | Detalle en |
|---|---|---|---|
| 1 | **Filtros estándar** | Mismo orden y nombres en todas las páginas: Campaña → Empresa → Sector → Módulo → Variedad → **Breeder** → Condición (Ingeniero al final). "Licenciatario" pasó a llamarse Breeder en pantalla. | `FILTROS_ESTANDAR.md` |
| 2 | **Filtros que se afectan entre sí** | Elegir la campaña 25/26 deja en los demás filtros solo lo que existió en 25/26, y al revés. Si algo marcado deja de existir, se desmarca solo y se avisa. | `FILTROS_ESTANDAR.md` §2 |
| 3 | **Franja de filtros activos y "Limpiar filtros"** | Fichas con ✕ por filtro, botón "Limpiar filtros (n)" por página y franja fija bajo la barra superior. | `FILTROS_ESTANDAR.md` §3 |
| 4 | **Sector** | Se lee de una columna opcional `Sector` dentro de la tabla Programacion. Si un bloque trae varios, gana el de más kg y se avisa. | `FILTROS_ESTANDAR.md` §4 |
| 5 | **Varias campañas a la vista** | Escenarios y Wish List ya no suman semanas de temporadas distintas: una línea por campaña, pico de la campaña más alta, ha promedio, tabla "Resumen por campaña" y detalle semanal de una campaña a elegir. | `FILTROS_ESTANDAR.md` §8 |
| 6 | **Histórico en lectura fácil** | Tres cuadros nuevos pensados para una persona de 70 años (títulos como preguntas, eje en meses, barras en vez del círculo, resumen de productividad en palabras, campaña en curso marcada y fuera del promedio). | `HISTORICO_LECTURA_FACIL.md` |
| 7 | **Botón "A+ Letra grande"** | Agranda todos los textos ×1,3 en todas las páginas, incluido el texto dentro de los gráficos; se recuerda en el navegador. | `HISTORICO_LECTURA_FACIL.md` §3 |
| 8 | **Tres arreglos pequeños** | Aviso de poda que no se borraba; nombres de escenarios con código ya no se ejecutan; aviso antes de perder ajustes sin guardar. | `HISTORICO_LECTURA_FACIL.md` §4 |
| 9 | **Gantt de poda interactivo (Fase 1)** | Nueva pestaña "Gantt de poda" en Escenarios: se arrastra la poda (o se usan botones − / +) y se aplica al Escenario actual, con mini-curva, Deshacer, candado y avisos. | `GANTT_PODA.md` (última sección) |

### 1.1 Filtros (puntos 1 a 4)
- Barras reordenadas en Escenarios, Wish List, Gantt de Poda e Histórico; el Gantt ganó Sector, Breeder y Condición.
- **Cascada cruzada** (`cascadeFilters`, `filtros.js`): comprobada contra un cálculo de fuerza bruta, **0 diferencias**; recalcular las listas de Histórico tarda ~14 ms.
- **Histórico:** las listas salen de presupuesto + histórico; variedades unificadas sin distinguir mayúsculas; del histórico solo entran las campañas que también están en el presupuesto.
- **Arreglo del Editor de Ajustes:** con el filtro Ingeniero o Sector activo, ninguna fila quedaba editable (faltaban esos campos); ahora sí.
- **"Limpiar filtros" no toca** los ajustes de escenario ni los escenarios guardados (a diferencia de "Restablecer todo" del Editor).

### 1.2 Varias campañas (punto 5)
Antes, con "Todos" (9 campañas) Escenarios mostraba un pico semanal de 27,4 M kg (el real más alto de una campaña es 4,6 M kg, la 33/34) y 20.075 "ha productivas" (la misma plantación contada una vez por campaña; el predio real tiene unas 2.900). Ahora:
- Base/Escenario/Δ % = suma de las campañas (los kg sí se suman); ha = promedio por campaña; productividad = promedio ponderado.
- Wish List: cobertura, faltante y exceso se calculan campaña por campaña y luego se suman (con las 9 campañas: faltante 93.382.419 kg, antes 87.141.000 kg, que estaba mal).
- Dos arreglos al probar: la tarjeta de impacto de cada escenario guardado no seguía al filtro; y "-0.0%" ahora se muestra "0.0%".

### 1.3 Histórico en lectura fácil y Letra grande (puntos 6 y 7)
- "¿Cómo se cosechó cada campaña, semana a semana?", "Total cosechado por campaña" y "¿Cuánto rinde cada hectárea?".
- La campaña en curso (hoy la 26/27, con datos solo hasta el 19/09/2026) va punteada, con nota, y **no entra en el promedio**: el rendimiento promedio pasa de 10,8 a 11,3 toneladas por hectárea.
- Letra grande: se probó con el zoom de CSS y se **descartó** (descoloca los globos de los gráficos); se usa una variable (`--fs`) y `fontScale()` para los gráficos. Revisado en las 5 páginas a 1280, 1000 y 375 px.

### 1.4 Gantt de poda interactivo, Fase 1 (punto 9)
- **Arrastrar** la barra a otra semana (barra fantasma, semanas con curva en verde claro, Escape cancela) o **clic + botones − / +**, casilla de semana y "Volver a la original"; **Deshacer** (40 pasos). En celular no se arrastra: solo botones.
- **Siempre se cambia el Escenario actual**; una franja arriba lo dice ("Estás cambiando: …"). El presupuesto base nunca se modifica. Guardar y "✎ Modificar" funcionan desde la misma pestaña.
- **Un solo punto de escritura** (`setPruneOverride` → `state.overrides`): el Editor, la curva, los KPI, los escenarios guardados y la pantalla Gantt de siempre se enteran solos. La curva sale **idéntica** a la del Editor.
- **Mini-curva** y línea "Resultado ahora" para ver el efecto sin subir a la curva grande.
- **Avisos:** semana sin curva en el Excel (se usa la más cercana, como el motor de siempre); candado 🔒 en 1 bloque (Qali Q3 Sekoya Pop 26/27, con poda en dos semanas).
- Efecto colateral bueno: el texto del gráfico del Gantt ahora también sigue "Letra grande" (antes tenía tamaños fijos).
- Al probarlo salió y se corrigió un fallo: tras guardar, la franja seguía diciendo "con cambios sin guardar".

---

## 2. Archivos tocados y versiones actuales

| Archivo | Versión | Qué cambió hoy |
|---|---|---|
| `index.html` | — | Barras de filtros reordenadas, franjas, cuadros de Histórico, botón Letra grande, resumen por campaña, pestaña "Gantt de poda". |
| `styles.css` | v66 | Franja de filtros, varias campañas, Histórico, `--fs` en todos los tamaños de letra, estilos `gedit-*`. |
| `filtros.js` | v10 | `cascadeFilters`, franja, "Limpiar filtros", listas estándar de campos. |
| `escenario.js` | v41 | Cascada, varias campañas, Sector/Ingeniero en el editor, arreglos pequeños, `pruneWeekStatus`, `applyOverrideChange`, `setPruneOverride`, pestañas internas. |
| `wishlist.js` | v10 | Cascada, métricas por campaña. |
| `gantt.js` | v11 | Cascada, `ganttLayout` (letra grande), modelo y arrastre del Gantt editable. |
| `app.js` | v109 | Sector, filtros de Histórico, tres cuadros nuevos, Letra grande, avisos al perder ajustes. |
| `notificaciones.js` | v3 | `escapeHtml` y panel sin HTML inyectable. |
| `ganttcal.js` | v2 | Sin cambios hoy. |

Se conservaron los saltos de línea de cada archivo (CRLF en `app.js`, `escenario.js`, `wishlist.js`, `gantt.js`; LF en `index.html`, `styles.css`, `filtros.js`, `notificaciones.js`) y todos los `.js` pasan la revisión de sintaxis.

## 3. Documentos creados o actualizados hoy

| Documento | Contenido |
|---|---|
| `FILTROS_ESTANDAR.md` | Orden estándar, cascada, franja, Sector, varias campañas, verificación. |
| `HISTORICO_LECTURA_FACIL.md` | Los tres cuadros, Letra grande, tres arreglos, pendientes. (Hoy se corrigió su lista de pendientes: lo del Gantt ya está resuelto.) |
| `GANTT_PODA.md` | Sección nueva "Gantt editable": uso, reglas, archivos, verificación. |
| `PROPUESTA_GANTT_INTERACTIVO_Y_EDITOR_POR_CAMPANA.md` | Propuesta de las Fases 1 y 2 y las decisiones; marcada como "Fase 1 implementada". |
| `INFORME_BASE_DE_DATOS_LOCAL.md` | Se agregó Sector y Breeder a la tabla de Programacion. |
| `RESUMEN_IMPLEMENTADO_Y_PENDIENTE_2026-10-06.md` | Este documento. |

## 4. Cómo se verificó (y qué no)

**Verificado** con el Excel real (`automatización del forecast (1).xlsx`) y `BI_Cosecha2.csv`: cascada contra fuerza bruta; números de varias campañas contra cálculo aparte; textos y tamaños medidos en pantalla; Letra grande en 5 páginas; arrastre real con el ratón, curva del Gantt = curva del Editor, Deshacer, guardar/modificar, celular de 375 px; sin errores en consola.

**Límites de esa verificación:**
- Todo se probó en el navegador integrado de Claude (tipo Chrome). **No se probó hoy en Edge ni Firefox**, que son los de los PCs de la empresa.
- **Escape y soltar fuera del gráfico** se probaron con eventos generados por programa (el panel de pruebas no permite mantener el botón apretado entre acciones).
- **Nadie de carne y hueso** (ni el gerente de 70 años) ha usado todavía el arrastre. Es la prueba que más vale la pena hacer.

---

## 5. Lo que falta por implementar

### 5.1 Pedido por ti y aún sin hacer
1. **Fase 2: Editor de Ajustes "por campaña, de costado".** Una fila por empresa + módulo + variedad (66 filas en vez de 349) y las campañas como columnas, cada una con Poda | kg/planta | ha. Se mantiene el resaltado de lo filtrado, la edición con doble clic y el pegado desde Excel; la lista actual quedaría como "Ver como lista" hasta que apruebes el cuadro. Es la parte con **más riesgo de regresión** (pegado, resaltado, contadores). Solo aprobaste la Fase 1, y falta **confirmar que "de costado" es lo que imaginas** (campañas como columnas).
2. Opcional de la propuesta: subir la tarjeta del editor justo bajo la curva (mover "Escenarios guardados" más abajo). No hace falta con la mini-curva; solo si prefieres tener curva y editor más cerca.

### 5.2 Pendientes de lo hecho hoy
| Tema | Qué falta |
|---|---|
| **Wish List con varias campañas** | Los totales ya son exactos, pero el gráfico, la brecha por semana y el detalle semanal **siguen apilando** campañas. Falta un selector de campaña para esas tres partes. |
| **Sector** | El Excel de forecast **no trae la columna `Sector`**: hay que agregarla (en la tabla Programacion, a la derecha) y llenarla; sin ella el filtro dice "Sin dato de Sector" y, en Histórico, elegir un Sector deja la tabla de productividad sin filas. |
| **Histórico** | La tabla de productividad del inicio sigue usando solo rojo/verde (conviene agregar flechas o palabras). Los ejes y barras siguen en **kg** (decisión del 05/10); "millones de kg" evitaría números de 9 dígitos si lo prefieres. |
| **Letra grande** | Falta revisar las vistas "Tabla" y "Calendario" del Gantt (HTML con columnas de ancho fijo). El gráfico ya la sigue. |
| **Gantt editable** | 1 bloque con candado (dos tramos): el simulador solo guarda **una** semana de poda por bloque; moverlo exigiría un cambio de modelo. Los escenarios guardados que se comparan no se arrastran (hay que pulsar "✎ Modificar"). Al cargar otro presupuesto se pierde lo que se podía deshacer. |

### 5.3 Datos y documentación
- **Excels de escenarios de prueba:** los 4 generados con `generate_test_forecasts.py` tienen errores (88 filas con 0 t = 52 % de las ha, diferencia de formación invertida, filas de Wish que no suman 100 %). El generador no encuentra el Excel base porque ahora se llama `automatización del forecast (1).xlsx`. Falta corregir el generador y regenerarlos.
- **`DOCUMENTACION_Y_PLAN_REESTRUCTURACION.md`** está desactualizado (todavía habla de los cajones laterales de filtros, que ya no existen).
- **`DISENO_WISH_LIST.md`:** los supuestos A–D de la sección 12 siguen sin confirmar (se usó el valor por defecto).
- **`GANTT_PODA.md` (fuera de alcance a propósito):** barras de formación y cosecha; actividades manuales (siembra, movimiento de plantas, eliminación, propuesta comercial); eliminación automática (no hay regla definida); la columna opcional `Poda fin` no viene en el Excel actual; la hoja "Gantt Poda" del Excel está pintada a mano y no se lee.
- **Base de datos local (`INFORME_BASE_DE_DATOS_LOCAL.md`):** el plan por fases y las decisiones de la sección 11 siguen **pendientes de aprobación** (SQLite en el navegador, módulo "Vivero", ingenieros de los módulos 15–20, I+D y Qali, versiones). Es un tema aparte del trabajo de hoy.

### 5.4 Aclaración sobre archivos `.db`
En la carpeta del editable hay tres archivos `Presupuesto_25-26_26-27_…db` creados hoy entre las 17:39 y las 18:26. **No los generó este trabajo** (probablemente salen de tu prueba de SQLite); aquí no se tocaron.

---

## 6. Decisiones que necesito de ti

1. ¿"De costado" en el Editor = una fila por módulo + variedad con las campañas como columnas? (Para empezar la Fase 2.)
2. ¿Quieres el selector de campaña en Wish List (gráfico, brecha y detalle)?
3. ¿Agregamos flechas o palabras a los colores de la tabla de productividad de Histórico?
4. ¿Los ejes se quedan en kg o pasamos a "millones de kg"?
5. ¿Corregimos el generador y regeneramos los 4 Excels de escenarios de prueba?
6. ¿Actualizo `DOCUMENTACION_Y_PLAN_REESTRUCTURACION.md`?
7. ¿Quién agrega la columna `Sector` al Excel de forecast (o prefieres que prepare una copia de ejemplo)?

## 7. Cómo probar lo nuevo en dos minutos

1. Abre `index.html` (doble clic) → "Carga de Datos" → sube el Excel de forecast.
2. Entra a **Escenarios**; por defecto ya está filtrada la campaña de hoy (26/27).
3. Pulsa la pestaña **"Gantt de poda"**, arrastra una barra a otra semana y mira la mini-curva y la franja de arriba. Si la semana no tiene curva en el Excel, sale un aviso.
4. Cambia a **"Editor de Ajustes"**: la celda de esa poda aparece marcada como modificada. Vuelve al Gantt y prueba **Deshacer**.
5. Pulsa **"A+ Letra grande"** (barra superior) para ver cómo se ve para una persona mayor.
6. Para conservar el cambio, escribe un nombre y pulsa **"Guardar como escenario"**.
