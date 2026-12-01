# Propuesta de UX/UI: ver más a la vez y módulos que se pueden separar

Análisis del 19/10/2026 a pedido del usuario: pasar lo que hoy está **debajo** del gráfico de Escenarios al **costado**, con desplazamiento hacia la izquierda y la derecha, y/o hacer los cuadros **modulares** (poder desacoplar el gráfico o los cuadros). **Es una propuesta: no se cambió el diseño.** Lo medido salió del dashboard con los archivos reales, a 1440 × 900.

## 1. Cómo está hoy (medido)
| Bloque | Posición y tamaño |
|---|---|
| Menú lateral | 196 px de ancho |
| Contenido | 1.193 px de ancho |
| Filtros + franja de filtros activos | de y = 137 a y = 236 |
| Tarjetas (Base, Escenario, ha, productividad, pico…) | y = 250, alto 89 |
| **Gráfico** (839 px) + **lista de escenarios** (340 px) | y = 351, alto 616 |
| **Tarjeta de pestañas** (Editor, Gantt, Brecha, Precios, Consolidado) | **y = 981**, alto 675 |
| Altura de cada pestaña | Editor 497 · Gantt 602 · Precios 520 · Brecha 759 · **Consolidado 1.116** |

**Lo que eso significa:** en una pantalla de 900 px de alto el Editor y el Gantt empiezan **debajo de la pantalla**: para ajustar un escenario hay que bajar, y al bajar **ya no se ve el gráfico** que cambia. Ver el efecto de un ajuste en el gráfico y a la vez el Editor o el Gantt obliga a subir y bajar.

## 2. Tres caminos posibles

### A. Dos columnas fijas («mesa de trabajo»)
Gráfico y tarjetas a la izquierda (fijos al desplazarse), las pestañas a la derecha.
- **A favor:** sencillo; se ve el efecto de cada ajuste sin mover la página.
- **En contra:** con 1.193 px de contenido, cada columna queda en ~590 px; el Editor (muchas columnas por campaña) y el Gantt necesitan más ancho y tendrían desplazamiento horizontal interno.
- **Esfuerzo:** bajo a medio (CSS y reordenar bloques).

### B. Carril horizontal de módulos (lo que describes primero)
Una fila de módulos lado a lado — Gráfico, Escenarios, Editor, Gantt, Brecha, Consolidado, Precios — cada uno con su ancho cómodo (≈ 640–760 px) y alto de pantalla; el conjunto se desplaza hacia la derecha o la izquierda (rueda con Mayús, barra, flechas y arrastrar), con anclaje en cada módulo y una fila de atajos para saltar a uno.
- **A favor:** cada módulo tiene el ancho que necesita; lo que no ves en pantalla está a un desplazamiento, no tres pantallas más abajo.
- **En contra:** solo ves 1 a 2 módulos a la vez; las comparaciones entre un módulo y otro lejano siguen pidiendo desplazarse.
- **Qué hay que cuidar:** las pestañas dejan de ser pestañas (todos los módulos están «activos» a la vez: hoy el Gantt solo se repinta si su pestaña está activa, `ganttEditVisible`); redimensionar gráficos y tablas al mostrarse; el modo ampliar (⛶) y el arrastre del Gantt tienen que seguir funcionando; en pantallas angostas (< 900 px) se mantiene el diseño apilado de hoy.
- **Esfuerzo:** medio.

### C. Módulos desacoplables (ventanas flotantes)
Cada módulo tiene un botón «separar» que lo convierte en una ventana que se mueve y se redimensiona sobre la página (varias a la vez) y otro para «acoplar». Las posiciones se recuerdan en el navegador.
- **A favor:** la mayor libertad: gráfico en un lado, Gantt en otro, Editor en un tercero; sirve para pantallas grandes o dos monitores.
- **En contra:** más piezas (arrastrar, redimensionar, orden de ventanas, guardar posiciones); se tapa contenido si hay muchas abiertas; solo tiene sentido en pantallas anchas.
- **Cómo se haría sin duplicar nada:** el mismo recurso de la ventana de ampliación (se pasa el **mismo bloque** de la página a la ventana y se devuelve al cerrar), con arrastre y tamaño propios.
- **Esfuerzo:** medio a alto.

## 3. Recomendación
**Hacerlo por fases y conmutable, sin quitar el diseño actual:**
1. **Fase 1 — «Vista lado a lado»** (camino B): un selector «Apilada | Lado a lado» arriba de Escenarios. «Apilada» es lo de hoy; «Lado a lado» pone los módulos en el carril horizontal. Se recuerda la elección.
2. **Fase 2 — separar** (camino C) solo para los módulos que más lo piden (Gantt, Editor y Consolidado), reutilizando el mecanismo de la ventana de ampliación.
3. El camino A queda como una variante de la fase 1 si se prefiere dos columnas fijas en pantallas de 1.400 px o más.

Con esto el usuario puede probar sin perder lo conocido, y se decide con uso real qué módulos conviene separar.

## 4. Decisión que necesita el usuario
- ¿Empezar por el **carril horizontal** (B), por las **dos columnas** (A) o por las **ventanas separables** (C)?
- ¿Qué módulos deben quedar **fijos** al desplazarse (por ejemplo el gráfico)?
- ¿Para qué ancho de pantalla se diseña primero (1440, 1920 o dos monitores)?

## 5. Decisión tomada (19/10/2026)
- Camino **B**, primero. Pantalla de diseño: **1920 px** (la del usuario es de 1366, pero la mayoría usa 1920).
- Fijo al desplazarse: **solo lo filtrado y lo que se está modificando** → el gráfico (a la izquierda), la franja de filtros activos y el aviso de cambios sin guardar.
- Implementado como «Lado a lado», conmutable con «Apilada» (tanda 41 de `CAMBIOS_2026-10-07.md`). Queda pendiente la fase 2 (ventanas separables).
- **Ajuste posterior (tanda 42):** la lista de Escenarios se une a los módulos en un solo contenedor derecho y el gráfico queda en el suyo, con un divisor arrastrable entre ambos. Las ventanas flotantes (camino C) quedan de lado por ahora.
- **Ajuste posterior (tanda 44):** el contenedor derecho muestra un solo módulo a la vez (el de la pestaña elegida) en lugar de un carril con todos; el desplazamiento horizontal ya no existe.
