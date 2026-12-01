# Idea por investigar: memoria persistente, base maestra y copias locales por analista

Anotada el 14/10/2026 a pedido del usuario. **Es una idea, no una decisión ni algo implementado.** Falta investigar antes de elegir un camino.

## La idea (con las palabras del usuario)
1. Que la memoria del dashboard sea **persistente** y permita **guardar, eliminar, modificar** y lo demás (hoy todo vive en el navegador y TI puede borrarlo).
2. Tener **una copia como base maestra**.
3. Que **cada analista tenga una copia en local**.
4. Que, **cuando se quiera compartir**, se guarden esos datos y se **comparen con los que tenga otro analista o un gerente**.

## Qué hay hoy (para no empezar de cero)
- Todo se guarda en `localStorage` (presupuesto, escenarios, precios, matriz de poda, tipo de año por campaña…); el histórico no se guarda. Lista en `INDICE_DOCUMENTACION.md` §3.
- [archivados/INFORME_BASE_DE_DATOS_LOCAL.md](archivados/INFORME_BASE_DE_DATOS_LOCAL.md): propuesta de SQLite en el navegador (sql.js) con un `.db` como única copia real, guardado con nombre versionado en la carpeta de Google Drive sincronizada. Ahí ya se habla de dos archivos (`datos.db` compartido y `proyecto.db` por persona). No está implementado.
- [archivados/BOSQUEJO_SQLITE.md](archivados/BOSQUEJO_SQLITE.md): esquema borrador (21 tablas, 5 vistas), probado con presupuesto e histórico reales.
- Restricciones que mandan (del informe): Chrome y Edge, PCs restringidas donde no se puede instalar nada, la página se abre con doble clic (`file://`).

## Preguntas a investigar (nada de esto está respondido)
**Dónde vive la base maestra y quién la escribe**
- ¿Carpeta de Drive o SharePoint, un servidor de TI, o el data warehouse si existe y se aprueba? ¿Quién puede cambiarla: una persona, un rol?
- ¿La maestra es solo lectura para los analistas (reciben actualizaciones) o aceptan sus cambios?

**Qué se compara**
- ¿Los **datos cargados** (presupuesto, histórico, curvas, matriz), los **escenarios y ajustes**, o ambos?
- ¿Qué cuenta como «diferencia»: filas nuevas, borradas, modificadas, y en qué columnas?

**Cómo se comparte**
- ¿Se manda el `.db` completo o un **paquete de cambios** pequeño (solo lo que cambió)?
- ¿Qué pasa si dos personas cambian lo mismo: gana el último, se pregunta, o se guardan las dos versiones?
- ¿Se necesita historial (quién cambió qué y cuándo) y poder volver atrás?

**Identidad y permisos**
- ¿Cómo se sabe quién es cada analista sin cuentas ni servidor (nombre en el archivo)? ¿Hace falta que el gerente solo mire sin poder editar?

## Caminos candidatos (para evaluar, ninguno elegido)
| Camino | Idea | A favor | En contra / duda |
|---|---|---|---|
| A. Un `.db` por persona + comparar dos | Cada analista guarda su `.db`; al compartir se abren dos y se comparan con SQL (`ATTACH` y `EXCEPT` por clave) | Sin servidor; SQLite lo permite; las claves ya existen (bloque, campaña, condición, escenario) | Hay que probar `ATTACH` con sql.js en `file://`; el archivo viaja completo |
| B. Registro de cambios | Cada edición se anota en una tabla `cambio` (quién, cuándo, qué clave, valor antes y después); se comparte un paquete pequeño | Historial, deshacer y mezcla fina | Más trabajo; hay que diseñar bien las claves y los conflictos |
| C. Base en servidor | La maestra en SQL Server o Postgres de TI; la app lee y escribe ahí | Una sola verdad, permisos | Necesita aprobación y servidor; hoy no se puede instalar nada |
| D. Huellas por tabla | Cada tabla guarda un hash de su contenido; comparar dos `.db` empieza por ver qué tablas difieren | Rápido para saber «si hay diferencias» | Solo detecta que difiere, no el detalle (se combina con A) |

Hipótesis de trabajo (por validar): empezar por **A + D** (la más barata y compatible con las restricciones) y dejar **B** para cuando se necesite historial y mezcla.

## Lo que el esquema actual ya aporta y lo que le falta
- **Ya sirve:** claves estables para comparar (bloque = fundo + módulo + variedad; bloque + campaña + condición; escenario + ajuste) y la tabla `carga` que registra cada archivo cargado.
- **Habría que agregar (a evaluar):** autor y fecha de última modificación por fila o por tabla, marca de borrado lógico (para «eliminar» sin perder el rastro), versión de la base maestra de la que parte cada copia, y una tabla `cambio` si se elige el camino B.

## Primeros pasos propuestos (cuando se retome)
1. Probar con datos reales la **comparación de dos `.db`** (copia con unos cambios contra la original): ¿qué filas se agregaron, borraron o cambiaron? Medir el tiempo y ver si funciona en el navegador (`file://`).
2. Averiguar con TI dónde puede vivir una base maestra compartida y quién la administraría (también si el data warehouse entra en juego).
3. Decidir el alcance de lo que se comparte (datos, escenarios o ambos) con un ejemplo de analista y gerente.
