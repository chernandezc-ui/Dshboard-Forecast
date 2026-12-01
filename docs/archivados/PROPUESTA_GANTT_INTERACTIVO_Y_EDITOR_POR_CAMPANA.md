# Propuesta: Gantt de poda interactivo dentro de Escenarios + Editor de Ajustes "por campaña, de costado"

> **Documento histórico:** la propuesta ya está implementada (Gantt editable y cuadro por campaña). Estado actual: `INDICE_DOCUMENTACION.md`.

**Proyecto:** Dashboard Presupuesto Arándano (Evergreen V6 EDITABLE)
**Fecha:** 2026-10-06
**Estado:** **Fase 1 implementada y verificada (2026-10-06)** — ver `GANTT_PODA.md`, última sección. La Fase 2 (Editor de costado) sigue sin hacerse, a la espera de que el usuario la apruebe. En esta propuesta, al implementar: el botón de las tarjetas se llama "✎ Modificar" (no "Editar") y los bloques con candado resultaron ser **1** (no 2): Qali Q2 tenía un renglón de semana 0 sin área ni kg que el Gantt ya descartaba.

---

## 1. Qué se pidió (cómo lo entendí)

1. Una **pestaña nueva "Gantt de poda"**, al lado de "Editor de Ajustes", donde se **arrastren las podas** y el cambio se aplique al escenario.
2. Que sea **bidireccional**: lo que se mueva en el Gantt aparece en el Editor, en la **curva semanal de Escenarios** y en el **Gantt de poda que ya existe**; y lo que se edite en el Editor se ve en el Gantt.
3. Que quede claro **en qué escenario** se está cambiando (o que lo avise).
4. Que el **Editor de Ajustes** se vea **por campaña, de costado** (una campaña al lado de otra), en vez de una lista larga hacia abajo, resaltando solo lo filtrado como hoy.
5. Hacerlo con lo que ya existe y tocando lo mínimo, pensando en el gerente de 70 años.

**Punto que conviene confirmar (el 4):** lo entendí como un cuadro con una fila por *módulo + variedad* y las campañas como columnas una al lado de otra. Si te referías a otra cosa, dímelo antes de empezar esa parte (la parte del Gantt no depende de esto).

---

## 2. Lo que encontré (medido con tu Excel real)

| Hallazgo | Dato |
|---|---|
| Editor hoy | Una caja de 460 px con **349 filas** (un bloque por empresa + campaña + módulo + variedad + condición); hay que bajar sin parar. |
| Datos | 9 campañas (25/26 a 33/34), **66 combinaciones** empresa + módulo + variedad. |
| Cuadro de costado | Con todas las campañas una al lado de otra: **66 filas** en vez de 349. (Para el Gantt filtrado: la campaña 26/27 sola son 38 bloques; 25/26 a 27/28 son 114 bloques en 51 combinaciones.) |
| ¿Se puede poner una campaña al lado de otra sin mezclar? | **Sí.** En las 349 combinaciones, ninguna tiene dos condiciones en la misma campaña, así que cada celda del cuadro es exactamente un bloque. |
| Breeder | No cambia entre campañas dentro de una combinación (0 casos). Puede ser columna fija. |
| Podas que cambian de año a año | 24 de las 66 combinaciones mueven la semana de poda entre campañas (por eso ver las campañas juntas sirve). |
| Podas con dos tramos | **2 de 349 bloques** (Qali Q2 y Q3 Sekoya Pop, 26/27) tienen la poda repartida en dos semanas. El modelo de escenarios solo conoce **una** semana de poda por bloque. |
| Sentido Editor → Gantt | **Ya existe**: el Gantt dibuja la fila "↳ Escenario actual" leyendo los ajustes. |
| Sentido Gantt → Editor | **No existe**: el Gantt es solo lectura. Esto es lo único que falta construir. |
| Dónde está la curva | La curva semanal mide 460 px y está **arriba** de la página; el editor está **abajo**, pasando "Escenarios guardados". En una pantalla normal **no caben a la vez**. |

**Idea central:** todo (Editor, Gantt, curva, KPIs, escenarios guardados) ya sale de un solo lugar: `state.overrides[bloque] = { targetPrune, targetYield }`. Si el Gantt escribe ahí, el resto se actualiza solo. **No hay que tocar ningún cálculo, ni el formato de los escenarios guardados, ni el Excel.**

---

## 3. Prueba técnica hecha (aparte, sin tocar el proyecto)

Armé una página de prueba con el mismo tipo de gráfico del Gantt (ECharts, series *custom*, ejes de categorías, barra de desplazamiento vertical) y arrastré barras con el ratón real:

- Arrastrar la barra de la semana 5 a la 12 → el dato cambió a 12 (columna calculada bien).
- Con las filas **desplazadas** (otra parte de la lista) → la fila correcta se movió de la 5 a la 9; las demás no se tocaron.
- Mientras se arrastraba se dibujó una **barra fantasma** que seguía al ratón de columna en columna.

Esto confirma que **el Gantt actual se puede volver arrastrable sin cambiar su estructura**. Lo que la prueba **no** cubre: la rueda del mouse propia del Gantt, pantallas táctiles y la "Letra grande" (se resuelven en la fase 1, ver abajo).

---

## 4. Propuesta — Fase 1: pestaña "Gantt de poda" (lo principal)

### 4.1 Cómo se vería (esquema ilustrativo, los números son de ejemplo)

```
[ Editor de Ajustes ]  [ Gantt de poda ]  [ Detalle semanal y Aporte por módulo ]
┌────────────────────────────────────────────────────────────────────────────┐
│ Estás cambiando:  ● Escenario actual (sin guardar)     [Guardar como escenario]│
│ Resultado ahora:  Base 24,5 M kg · Escenario 24,3 M kg (−0,8 %) · Pico: semana 37 │
│ ┌ mini-curva: Base vs Escenario actual (180 px) ──────────────────────────┐ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│  Módulo · Variedad · Campaña        48 49 50 51 52  1  2  3  4  5  6  7 ...  │
│  4 · Biloxi · 26/27                          ██                              │
│    ↳ Escenario actual                                    ██ +3               │
│  4 · Magica · 26/27                    ██                                    │
│  ...                                                                          │
│ Seleccionada: Mód 4 · Biloxi · 26/27 · 52 ha                                  │
│   Semana de poda:  51 → [ − ]  2  [ + ]      [ Volver a la original ]         │
└────────────────────────────────────────────────────────────────────────────┘
```

### 4.2 Cómo funciona

- **Arrastrar** la barra de una poda hacia otra semana. Mientras se arrastra se ve la barra fantasma y la semana destino; al soltar se aplica.
- **Se reutiliza el Gantt que ya existe** (mismo dibujo, mismas filas, misma fila "↳"): la barra base queda donde estaba (el presupuesto nunca se mueve) y debajo aparece/actualiza la fila "↳ Escenario actual" con "+3" o "−2".
- **Usa los filtros de arriba de Escenarios** (Campaña, Empresa, Sector, Módulo…), no una barra de filtros propia. Igual que el editor: **sin filtro, todo es de solo lectura**; con filtro, las podas que coinciden son editables. Por defecto la página abre filtrada en la campaña de hoy (26/27 → 38 bloques).
- **Alternativa al arrastre (importante para el gerente):** al hacer clic en una poda aparece la tarjeta de abajo con **botones − / +** y "Volver a la original". Arrastrar con precisión no es fácil con el pulso de una persona mayor; los botones hacen lo mismo con un clic.
- **Pantallas táctiles/celular (menos de 900 px):** el arrastre se desactiva (choca con el desplazamiento de la página); quedan los botones − / +.

### 4.3 ¿En qué escenario se cambia? (tu pregunta)

**Recomendación: siempre en el "Escenario actual"** (los ajustes en curso), y que se vea sin que haga falta preguntar:

- Una franja fija sobre el Gantt dice: **"Estás cambiando: ● Escenario actual (sin guardar)"**. Si se está editando uno guardado (botón "✎ Modificar" que ya existe en cada escenario), dice **"Estás cambiando: «Conservador» (se guarda sobre ese mismo escenario)"**, que es exactamente el mecanismo que ya hay (`editScenarioInPlace`).
- Cada vez que se suelta una barra sale un aviso: *"Poda Mód 4 · Biloxi · 26/27: semana 51 → 2"* con botón **Deshacer**.
- **El presupuesto base nunca se modifica** (regla ya vigente del Gantt: "la poda base nunca se mueve"). "Cambiar la base" en realidad significa cambiar el Escenario actual, y de ahí se guarda como escenario.
- Las filas "↳" de **escenarios guardados** que se marquen para comparar quedan **solo de comparación** (no se arrastran). Para cambiar uno guardado, se pulsa "✎ Modificar" en su tarjeta y pasa a ser el actual.
- *Descartado:* preguntar en una ventana emergente en cada arrastre. Interrumpe, y con muchos movimientos seguidos confunde más de lo que ayuda.

### 4.4 Ver el cambio en la curva (el problema del espacio)

La curva grande queda arriba y el Gantt abajo. Para no tener que subir y bajar, la pestaña lleva:
- Una **mini-curva de 180 px** con Base vs Escenario actual (usa los totales que ya calcula `aggregate()`), y
- una línea **"Resultado ahora"** (kg base, kg escenario, Δ %, semana del pico).

Además, la curva grande de arriba y los KPIs se actualizan con cada cambio (ya lo hacen con cualquier edición del editor).

### 4.5 Reglas para que no engañe (todas reutilizan lo que ya existe)

1. **Semanas con curva:** mover la poda cambia la *forma* de la curva (no los kg totales), y el Excel solo trae curva para ciertas semanas por variedad. Mientras se arrastra, las columnas con curva registrada se pintan de verde claro. Si se suelta en una semana sin curva se aplica la regla de siempre (semana registrada más cercana, hasta 3 semanas; si no, se avisa) y la barra queda marcada en ámbar con aviso: *"Esta semana no tiene curva para Sekoya Pop; se usó la de la semana 7"*.
2. **Los 2 bloques con dos tramos** de poda: se muestran con candado y el aviso *"Esta poda tiene dos tramos; el simulador maneja una sola semana por bloque"*. No se arrastran (evita guardar algo que no representa lo que se ve).
3. **Eje con holgura:** hoy el eje cubre solo el rango de datos ±1 semana, lo que impediría arrastrar más allá. En esta pestaña se amplía unas 4 semanas a cada lado.
4. **Letra grande:** esta pestaña será donde más se mire el Gantt, y hoy el texto del Gantt no sigue el botón "A+ Letra grande" (límite que dejé anotado). Se aplica `fontScale()` al texto y alto de fila de este gráfico.
5. **Sin ajustes duplicados:** si la semana arrastrada coincide con la base, se quita la parte de poda del ajuste (igual que hace el editor hoy; si el bloque no tiene otro cambio, el ajuste desaparece).

### 4.6 Qué se toca (y qué no)

| Archivo | Cambio |
|---|---|
| `index.html` | Tercera pestaña y su panel (franja, mini-curva, gráfico, tarjeta de la poda seleccionada). La barra "Guardar como escenario" pasa a quedar fuera de la pestaña para verse en las dos. |
| `gantt.js` | El dibujo del gráfico recibe "dónde dibujar" y "qué filas" (hoy está fijo a la pantalla Gantt); cada fila lleva su clave de bloque; se agrega el arrastre (~80 líneas). El Gantt de siempre sigue igual. |
| `escenario.js` | Se extrae una función `setPruneOverride(clave, semana)` (la lógica que ya hace `editGridApplyRow`, sin depender de la tabla) y se usa desde el editor y desde el Gantt; cambia el cambio de pestañas. |
| `styles.css`, `app.js` | Unas líneas de estilo; solo versiones en `app.js`. |
| **No se toca** | `curveForRow`/`aggregate` (cálculos), formato de escenarios y su guardado, Excel, Wish List, Gantt de poda de siempre (se actualiza solo), filtros. |

Tamaño estimado: unas 250–300 líneas nuevas o ajustadas. Los archivos conservan sus saltos de línea (CRLF/LF) como hasta ahora.

---

## 5. Propuesta — Fase 2: Editor de Ajustes "por campaña, de costado"

### 5.1 Cómo se vería (ilustrativo)

```
 Empresa  Módulo  Variedad     │      25/26          │      26/27          │      27/28   ... →
 (fijas)                       │ Poda  kg/pl.   ha   │ Poda  kg/pl.   ha   │ Poda  kg/pl.   ha
 ACP      1       Sekoya Pop   │  2    2,45    46,2  │  2    2,50    46,2  │  3    2,50   46,2
 ACP      4       Biloxi       │  48   2,10    52,0  │  51   2,10    52,0  │  —     —       —
```

- Una fila por **empresa + módulo + variedad** (66 en vez de 349); las campañas, una al lado de otra.
- **Se mantiene lo de hoy:** con filtro, las celdas que coinciden quedan resaltadas y editables (doble clic, pegar desde Excel); las demás se ven atenuadas y de solo lectura. El resaltado de un escenario guardado también se conserva.
- Columnas fijas a la izquierda (Empresa, Módulo, Variedad, Breeder) para no perderse al desplazarse de costado; al filtrar una campaña, el cuadro se desplaza solo hasta ella.
- Si una combinación no existe en una campaña, esa celda sale vacía ("—") y no se edita. La condición (Convencional/Orgánico) se ve en la celda de cada campaña, porque puede cambiar de un año a otro.
- Si se activa la "Letra grande" y hay muchas campañas, el desplazamiento de costado sigue funcionando con las columnas fijas.
- Se sigue editando el mismo `state.overrides`: **el Gantt y el Editor muestran siempre lo mismo.**

### 5.2 Qué se toca

Solo la sección D de `escenario.js` (tabla de Tabulator): armado de datos, columnas por campaña, formato de celdas (atenuado/resaltado por celda en vez de por fila), edición y pegado. Tabulator ya soporta columnas agrupadas y columnas fijas. Es la parte con **más riesgo de regresión** (pegado desde Excel, resaltado, contadores), por eso va en **fase 2**, y se propone dejar la lista actual disponible como "Ver como lista" hasta que apruebes el cuadro nuevo.

Tamaño estimado: unas 150 líneas reescritas en esa sección.

---

## 6. Orden recomendado

1. **Fase 1 (Gantt interactivo)** — es lo que más valor da y no depende de la fase 2. Después de esta fase el Editor actual ya refleja los cambios del Gantt (misma fuente).
2. **Fase 2 (Editor de costado)** — cuando confirmes cómo lo imaginas.
3. *Opcional:* subir la tarjeta del editor justo debajo de la curva (mueve "Escenarios guardados" más abajo). No hace falta con la mini-curva; solo si prefieres tener curva y editor más cerca.

Cada fase se prueba por separado con el Excel real y se puede revertir sin afectar la otra.

## 7. Cómo se comprobaría (por fase)

- Arrastrar, soltar y comparar con un cálculo aparte en Python (kg por semana, Δ %, pico) para varios bloques, con y sin curva registrada en la semana destino.
- Consistencia: la misma poda en Editor, fila "↳" del Gantt (pestaña y pantalla Gantt), curva grande, mini-curva, KPIs y escenario guardado.
- Deshacer, "Volver a la original", botones − / +, bloques con candado, edición de un escenario guardado, "Guardar como escenario".
- Filtros en cascada, "Limpiar filtros", Letra grande (1280, 1000 y 375 px), sin errores en consola, sin desbordes.

## 8. Decisiones que necesito de ti

| # | Decisión | Mi recomendación |
|---|---|---|
| 1 | ¿"Por campaña, de costado" = una fila por módulo+variedad y las campañas como columnas? | Sí (sección 5). |
| 2 | ¿El arrastre cambia siempre el **Escenario actual**, con franja que lo avisa y botón Deshacer, en vez de preguntar en cada arrastre? | Sí. |
| 3 | ¿Los 2 bloques con dos tramos se muestran con candado (sin arrastre)? | Sí. |
| 4 | Si se suelta en una semana sin curva: ¿permitir con aviso (ámbar) o bloquear? | Permitir con aviso, con las semanas válidas pintadas de verde claro. |
| 5 | ¿Empezamos por la Fase 1 y dejas la Fase 2 para después de verla? | Sí. |
