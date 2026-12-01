# Revisión del archivo estandarizado para trabajar en SQLite (21/10/2026)

Pedido: revisar de una vez la estandarización del archivo para poder trabajar en SQLite. **No se tocó la aplicación ni ningún Excel** (los archivos de origen solo se leyeron). Lo nuevo es un cargador de prueba, que lleva el archivo estandarizado a una base SQLite y corre controles, y la versión 3 del esquema, ajustada con lo que apareció al cargar de verdad.

Lo marcado **(verificado)** salió de correr el cargador sobre `archivos/Presupuesto_Estandar_2026-10-16.xlsx`; lo marcado **(propuesta)** es una recomendación mía que falta que decidas.

## 1. Qué se hizo
| Qué | Dónde |
|---|---|
| Cargador de prueba: archivo estandarizado → SQLite, con 25 controles | [herramientas/cargar_estandar_a_sqlite.py](herramientas/cargar_estandar_a_sqlite.py) |
| Esquema versión 3 (la v2 más lo que faltó) | [BOSQUEJO_SQLITE_v3_estandar.sql](BOSQUEJO_SQLITE_v3_estandar.sql) |
| Esta revisión | este documento |

Cómo correrlo (desde la carpeta del proyecto; la base se crea en `docs/herramientas/estandar_v3.db`, o donde indiques con `--db`):
```
python docs/herramientas/cargar_estandar_a_sqlite.py --matriz "archivos/1.- F-PYA.001 ... V4.xlsx"
```
Sin `--matriz` carga todo menos la matriz de poda (ver §3.5). Sale con código 1 solo si falla un control grave.

## 2. Resultado: lo que ya sirve tal cual (verificado)
| Comprobación | Resultado |
|---|---|
| Kg 26/27 en la base | **27.424.008** (igual que el archivo y que la Base del dashboard) |
| Kg de todas las campañas (25/26 a 33/34) | 497.161.089, igual que el archivo |
| Programacion → base | 355 filas → 349 bloque + campaña + condición; **5 con más de un tramo** (Qali Q2 y Q3, Sekoya Pop), se guardan todos y se suman |
| Tiempos + Curva_Proyectada | **220 perfiles**, todos con curva y con tiempos, todas las curvas suman 1 y **en los 220 la última semana con curva coincide con `Semanas_de_Cosecha`** (Tiempos y curva dicen lo mismo); 18 celdas vacías en 2 perfiles (Qali, Sekoya Pop, podas 8 y 10) son relleno **después** de la semana 19 (la duración de su cosecha), no datos que falten: quedan vacías, no 0 |
| Wish List | 87 filas → 4.524 semanas; cada fila suma 1 |
| Curvas en ejecución | 74 de 75 cargadas (3.774 semanas); cada fila suma 1 |
| Fechas de siembra | 45 con fecha, 5 sin fecha (como el archivo) |
| Matriz de poda | 300 filas (12 variedades × 25 semanas) **si se indica el F-PYA.001** |
| Integridad de la base | `integrity_check` ok y sin errores de claves foráneas; la base pesa unos 760 KB |
| Maestros | 2 fundos, 37 módulos, 20 variedades, 4 breeders, 9 campañas, 83 bloques (66 con presupuesto + 17 que solo traen siembra) |

El `Qali` de Programacion y el `QALI` de Curva_Proyectada y Tiempos se unen solos (los fundos se comparan sin distinguir mayúsculas); las 15 variedades de Programacion no tienen escrituras distintas entre sí.

## 3. Lo que apareció y hay que arreglar
### 3.1 Cambios al esquema (ya hechos en la v3)
1. **Wish List: la clave de la v2 daba 17 claves repetidas (de 87 filas).** El breeder `OZ BLUE` viene partido en `OZ ACP` y `OZ UE` (con aportes 0,5 y 0,5, o 1 y 0), así que `campaña + condición + breeder` no identifica la fila. Ahora la clave incluye `licenciatario_detallado`. Además `Aporte_Licenciatario` trae ruido de punto flotante (`0,4999999999999999`): se guarda redondeado a 6 decimales.
2. **«Curvas en ejecución» no tenía tabla.** Son 75 curvas reales por bloque, que reemplazan a la curva proyectada. Nuevas `curva_ejecucion` y `curva_ejecucion_semana`.
3. **Programacion traía columnas que la v2 no guardaba:** `Sector`, `Transición` e `Inicio Cosecha` (hoy vacías en las 355 filas, pero son parte del estándar y mandan sobre otros datos cuando se llenan). Agregadas a `programacion_tramo`. `Instalación` es una **semana** (2, 42, 45…) y pasa a entero; llega en 29 de 355 filas y no siempre coincide con la poda (13 de 29), así que no es un duplicado de `Poda`.
4. Dos vistas de control nuevas: `v_control_wish` y `v_control_ejecucion` (cada fila debe sumar 1).

### 3.2 Cambios al formato del archivo (propuesta)
1. **El módulo debe ir como texto.** En el archivo viaja como número (173 enteros, 108 decimales, 74 textos): `9.1` es un número, y un módulo `11.10` se leería como `11.1`. Hoy no hay colisiones (los submódulos son 9.1, 9.2, 11.1, 11.2, 13.1, 13.2, 14.1, 14.2, 15.1, 15.4, 15.7), pero el riesgo es de cualquiera que escriba uno nuevo. El cargador ya lo normaliza a texto; el estándar debería escribir la columna con formato de texto.
2. **«Curvas en ejecución» no trae `Fundo`.** Se deduce del módulo a través de Programacion. Falla en 1 curva (`25/26`, módulo `test block`, variedad `varios`) y es frágil si un mismo nombre de módulo existe en dos fundos. Agregar la columna `Fundo`. De paso, usar `Campaña` (`26/27`) en lugar de `Año` (`26`) en las hojas anchas, como el resto del libro.
3. **Wish List con dos filas de encabezado** (la fila 1 trae rótulos «Año 1», «Año 2»). Un lector estándar (pandas, DuckDB, Power Query) no la lee sin saberlo. Dejar una sola fila de encabezado.
4. **Columnas calculadas dentro del estándar:** `kg/Planta` (1 nula) y `Año` se derivan de otras. La regla del propio estándar (§3.1 de la investigación del 14/10) dice que lo calculado no se carga. El cargador las ignora; falta marcarlas como «solo lectura» en la plantilla o quitarlas cuando la app deje de leerlas.
5. **Falta información de versión.** El archivo dice «Formato estándar v1» pero no dice **qué versión del presupuesto** es (Julio, Agosto, Setiembre u Octubre del F-PYA.001; ver `INGENIERIA_INVERSA_PRESUPUESTO_2026-10-21.md`). En una base con varias cargas eso es lo primero que se va a necesitar. Propuesta: una hoja `Meta` con `Version_Formato`, `Version_Presupuesto`, `Fecha_Corte` y `Fuente`, que el cargador copia a la tabla `carga`.
6. **El orden de las hojas** (`Fechas_Siembra` primero) existe porque la app lee las fechas de la primera hoja. Conviene que la app las lea por nombre y quitar esa dependencia.

### 3.3 Datos por depurar (no son del formato, son del contenido)
- **«Curvas en ejecución» con bloque sin presupuesto en esa campaña** (la app no las usa): `25/26 Q5 Sekoya Pop`, `26/27 Mód 12 Mega Early`, `26/27 Mód 12 Mega Gem`, y `25/26 test block varios` (sin módulo en Programacion). ¿Se borran o se dejan?
- **8 combinaciones fundo + variedad + poda del presupuesto sin perfil exacto** (Imperial ACP y Qali, Malibu, Manila, Milagro, Test Block): la app usa la poda más cercana y avisa; se mantiene como aviso de carga.
- **17 de las 50 filas de `Fechas_Siembra` no tienen bloque en el presupuesto** (están en el histórico o son vivero) y 5 no traen fecha.
- **`Instalación`, `Sector`, `Transición`, `Inicio Cosecha` y `Poda fin`** casi no tienen datos: confirmar con quien entrega el presupuesto si se van a usar.

### 3.4 Hojas que faltan para que la base esté completa (propuesta, en orden de utilidad)
| Hoja | Por qué | Esfuerzo |
|---|---|---|
| `Meta` | Versión del presupuesto y fecha de corte (3.2, punto 5) | Mínimo |
| `Campañas` | Fenómeno, tipo de año y **kg de control** por campaña (el esquema ya tiene `campania.fenomeno`, `tipo_anio`, `kg_control`); hoy el 27.424.008 está en el código del cargador | Chico |
| `Ingenieros` | Hoy fijo en el código (`MODULE_ENGINEER`, `app.js`); el esquema ya tiene `modulo.ingeniero` | Chico (faltan confirmar módulos 15–20, I+D y Qali) |
| `Historico_Cosecha` | Cosecha real por semana: **8.155 filas** resumidas (de 168.269 diarias) con `BI_Cosecha2`; el `BI_Cosecha4` de la unidad compartida llega al 16/10 | Grande: decidir fuente y si se resume |
| `Precios` | USD/kg por semana y condición (hoy en el navegador) | Chico |
| `Parametros` | Inicio de campaña (abril para el rótulo, mayo para la Edad), etc. | Mínimo |

### 3.5 Un defecto del archivo del 16/10
Su hoja `Matriz_Poda` quedó **vacía** (se generó sin indicar el F-PYA.001) y el propio LEEME lo avisa. Con el F-PYA.001 V4 la matriz carga completa (300 filas). Mientras tanto, el archivo estandarizado del 16/10 **no es autosuficiente**: mover la poda no cambia kg si no se sube la matriz aparte.

## 4. Lo que no se probó
- **La app leyendo desde SQLite** (fases 2 y 3 del plan): el cargador solo comprueba que los datos entran y suman lo mismo; no reproduce el reparto semanal del dashboard (curva × kg desplazada por poda + formación), que sigue viviendo en JavaScript.
- **SQLite dentro del navegador con doble clic en las PCs restringidas** (fase 0): la prueba de viabilidad del 5/10 anda en Chrome y Edge propios, pero falta correrla en las PCs de la empresa.
- **`BI_Cosecha4`** y la versión de octubre del F-PYA.001: no se cargaron (sigue postergado).

## 5. Qué decidir
1. ¿Se aprueba el **esquema v3** (tres cambios del §3.1) como el vigente? La v2 queda como histórica.
2. ¿Qué hojas del §3.4 se agregan ahora al estándar? Mi sugerencia: `Meta`, `Campañas` e `Ingenieros` (son chicas y quitan constantes del código); `Historico_Cosecha` después, con la decisión de la fuente.
3. ¿Se aplican los cambios del §3.2 (módulo como texto, `Fundo` y `Campaña` en «Curvas en ejecución», una sola fila de encabezado en Wish List)? Tocan `estandarizar_archivo.py` y los lectores de `app.js` y `wishlist.js`, así que conviene hacerlo de una vez y probarlo contra las cifras de hoy.
4. Las 4 curvas en ejecución huérfanas (§3.3).
