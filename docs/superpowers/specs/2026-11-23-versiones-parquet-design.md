# Versiones de la base en parquet: conservar el histórico, comparar, restaurar y eliminar

**Fecha:** 23/11/2026 · **Estado:** diseño aprobado por partes en la sesión; falta que el usuario revise este documento. **Todavía no hay código.**

## 1. Problema y objetivo

Cargar un presupuesto nuevo (por ejemplo el de noviembre para 27/28) borra y reescribe `cosecha_semana`, `poda_real` y `detalle_excel` desde sus fuentes. Hoy el BI (`BI_Cosecha4.db`) y el parquet de podas no están en `archivos/` ni en `datos/`, así que la carga **vaciaría el histórico**. Además no hay forma de comparar dos versiones del presupuesto ni de deshacer una carga que venga con un error.

Se quiere una **copia en parquet de la base completa**, por versiones, que permita:

1. **Conservar el histórico** cuando falte su fuente.
2. **Comparar** una versión guardada contra los datos actuales (curva y tabla de diferencias).
3. **Restaurar** una versión (por ejemplo para deshacer una carga mala).
4. **Eliminar** una versión.

## 2. Decisiones del usuario (23/11/2026)

| Tema | Decisión |
|---|---|
| Qué se ve al comparar | Las dos cosas: curva en los gráficos y tabla de diferencias bloque por bloque |
| Cuándo se crean | Automáticas (las últimas 5) y con nombre (nunca se borran solas). Los datos solo cambian por cargas o restauraciones, así que se guarda una automática **al terminar cada una**: la anterior es siempre el «antes» al que se puede volver |
| Qué se puede hacer | Comparar, conservar histórico, **restaurar** y **eliminar** |
| Al restaurar | **Se conserva el trabajo actual** (escenarios, precios, curvas propias, tipo de año, escenario base) |
| Enfoque | **A:** una carpeta de parquets por versión; restaurar y comparar reutilizan el cargador y el código que ya existen |

## 3. Qué es una versión

Una carpeta `datos/versiones/<AAAAMMDD-HHMMSS>_<nombre>/` con (esa carpeta es la de `dashboard.db`; otra base en la misma carpeta, por ejemplo una copia de prueba, usa la suya, `versiones_<nombre>/`, para no mezclar versiones):

- `manifiesto.json`: `id`, `nombre`, `tipo` (`automatica` o `con_nombre`), `creada`, `motivo` (por ejemplo «antes de cargar Presupuesto_Estandar_2026-11-23.xlsx»), `esquema` (versión de `esquema_datos.sql`), `kg` por campaña, `filas` por archivo y `huella` (SHA-256 del contenido, para no repetir una automática igual a la anterior).
- **Datos de entrada**, tal como los recibe `cargar_datos.escribir` (las listas de filas de `leer_hojas`):
  `programacion`, `curva_proyectada`, `tiempos`, `fechas_siembra`, `matriz_poda` (mismas columnas que las hojas del estándar); `curvas_ejecucion` y `wish_list` en **formato largo** (sus columnas de semana pasan a `semana` y `valor`); `detalle_excel`.
- **Histórico**, tal como lo devuelven `cosecha_bi.leer_bi` y `cosecha_bi.leer_podas` (ya con claves naturales: campaña, módulo, variedad, sector, semana): `cosecha_semana`, `cosecha_productividad` y `poda_real`.
- **Trabajo de la persona**, tal como lo entrega `trabajo_bd.leer`: `escenarios` (cada fila lleva sus ajustes dentro, en JSON), `precios`, `curvas_propias` y `tipo_anio`; el escenario base va en el manifiesto. Se guarda para que la copia sea completa; **no se aplica al restaurar** (decisión de la sección 2).

Todo lo demás de `dashboard.db` (ids, vistas, `carga`) se deriva de esto y no se guarda.

**Por qué claves naturales y «lo que entra al cargador»:** los ids (`bc_id`, `bloque_id`…) cambian en cada recarga. Una versión que guarda las mismas listas que consume el cargador no necesita traducirse de vuelta desde la base, sobrevive a cambios de esquema y se restaura con los mismos controles que cualquier carga.

**La versión «actual» es la base viva:** no se guarda aparte. Los datos de la base viva siempre equivalen a la **última versión automática** (cada carga y cada restauración termina guardando una), más tu trabajo. Por eso «Guardar versión» con nombre copia esa última automática y le agrega el trabajo de ese momento (`trabajo_bd.leer`). Si todavía no existe ninguna automática, se usa la conversión única de la sección 5.4.

## 4. Componentes

| Unidad | Qué hace | De qué depende |
|---|---|---|
| `versiones_bd.py` (nuevo) | `guardar(db, nombre, tipo, hojas)`, `listar()`, `leer(id)`, `eliminar(id)`, `restaurar(id)`, `diferencias(id)`, `podar_automaticas()` | `pyarrow`, `trabajo_bd`, `cargar_datos` |
| `cargar_datos.py` (cambia poco) | Guarda la versión automática «antes», toma el histórico de la última versión si falta su fuente, y guarda la «después» al terminar bien | `versiones_bd` |
| `servidor.py` (rutas nuevas) | Expone la API de la sección 6 | `versiones_bd` |
| `versionesBD.js` (nuevo) | Panel «Versiones» en «Carga de Datos», comparar en el gráfico y tabla de diferencias | `datosBD.js` (mismo armado del presupuesto), `app.js` |
| `docs/herramientas/test_versiones_bd.py` y `probar_versiones.js` (nuevos) | Pruebas | — |

## 5. Flujos

### 5.1 Cargar datos nuevos sin perder el histórico
1. Antes de tocar nada, comprueba que existe una versión automática del estado actual (el «antes»); si no existe ninguna, la crea con la conversión única de la sección 5.4. Si no puede guardarla, la carga no continúa.
2. Lee el Excel estándar. Si **no** hay BI, parquet de podas ni F-PYA con detalle, toma `cosecha_semana`, `cosecha_productividad`, `poda_real` y `detalle_excel` de la **última versión** y lo avisa en el informe («Histórico tomado de la versión X»). Si hay un BI o un parquet nuevo, **manda el nuevo**.
3. Escribe y aplica los controles de siempre, en la misma transacción. Si falla uno grave: `rollback`, como hoy.
4. Si todo va bien, guarda la versión automática del resultado (el «después»), con las listas que acaban de entrar al cargador (incluido el histórico tomado de la versión anterior, si fue el caso).
5. Lo que el histórico trae de bloques que ya no existen **no se pierde en silencio**: el informe de carga lo cuenta.

### 5.2 Restaurar
1. La página muestra un diálogo con el nombre de la versión y los kg de cada campaña antes y después.
2. Se hace un respaldo de la base viva (`datos/respaldo/`); el estado actual ya está en la última versión automática.
3. Se pasan los **datos de entrada de la versión** por el mismo cargador (mismos controles). El trabajo actual **no se toca**. La huella del sello de la carga queda la de la última carga: reiniciar el servidor **no** vuelve a cargar el Excel que esté en `archivos/`; si el Excel malo sigue ahí, hay que sacarlo. La huella que informa la API (`/api/datos/estado`) sí pasa a ser la de la versión, para que una página ya abierta (de otro navegador o de antes) vea que los datos cambiaron y los vuelva a leer.
4. Si algo falla, la base queda como estaba (transacción). Si sale bien, se guarda una versión automática del resultado.

### 5.3 Eliminar
Pide confirmación y borra la carpeta. Las automáticas por encima de 5 se borran solas; las con nombre, solo a mano. Eliminar una versión nunca toca la base viva. Deshacer una carga mala es: restaurar la versión anterior y eliminar la nueva.

### 5.4 Primera versión
La base actual se cargó antes de que existieran las versiones. Una **conversión única** (`exportar_desde_base`) arma las listas desde sus tablas y crea la versión «Ppto Ago 27/28 (septiembre)» **antes** de cargar noviembre. Se prueba con **ida y vuelta**: base → versión → base debe dar el mismo contenido (mismas tablas de datos, mismos kg por campaña).

## 6. API (solo con `servidor.py`)

| Ruta | Qué hace |
|---|---|
| `GET /api/versiones` | Lista: id, nombre, tipo, creada, kg por campaña |
| `POST /api/versiones` | Guarda una versión con nombre `{nombre}` |
| `GET /api/versiones/<id>/estandar` | Los datos de esa versión en el mismo formato que `/api/datos/estandar` |
| `GET /api/versiones/<id>/diferencias` | Diferencias contra la base viva, bloque por bloque |
| `POST /api/versiones/<id>/restaurar` | Restaura (sección 5.2) |
| `DELETE /api/versiones/<id>` | Elimina (sección 5.3) |

Las operaciones que escriben se ejecutan de una en una (un candado en el servidor); si llega otra mientras corre, responde 409 con un mensaje.

## 7. Pantalla

**Panel «Versiones»** dentro de «Carga de Datos»: lista (nombre, fecha, tipo, kg de 27/28 y de la campaña objetivo) con Guardar versión, Comparar, Ver diferencias, Restaurar y Eliminar. Sin servidor, el panel avisa que no está disponible.

**Comparar:** la versión elegida se arma con el mismo código que arma el presupuesto (`buildBudgetFromSheets`) y se dibuja como una **curva punteada de solo lectura** en el gráfico semanal de Escenarios, con la diferencia de kg contra el presupuesto actual en el nombre de la curva. Solo se dibuja con **una** campaña a la vista; respeta los filtros de empresa, módulo y variedad, y es la curva del Excel de la versión (sin ajustes ni tipo de año). Vive solo en memoria; nunca se guarda ni toca la base.

**Ver diferencias:** tabla (Tabulator) con campaña, empresa, módulo, variedad, kg y poda y hectáreas de la versión y de lo actual, con el cambio; ordenable por cambio, filtrable y exportable a Excel con el motor que ya existe. Las filas que existen solo de un lado se marcan «nuevo» o «quitado».

## 8. Errores y límites

- Falta `pyarrow` o la carpeta de versiones no se puede escribir: la carga **no continúa** (guardar el «antes» es condición de seguridad) y el mensaje dice por qué.
- Una versión de un esquema más nuevo que el del programa: solo se puede comparar si trae las columnas esperadas; si no, se avisa y no se restaura.
- Un parquet dañado o incompleto en una carpeta: esa versión aparece como «dañada», no se puede restaurar y se puede eliminar.
- Espacio: la base pesa ~1,2 MB; una versión en parquet, del orden de unos cientos de KB. Con 5 automáticas y algunas con nombre no hay problema de disco.
- Consecuencia: **`pyarrow` pasa a ser obligatorio** (el pendiente «quitar pyarrow» queda descartado).

## 9. Pruebas

**Python** (`test_versiones_bd.py`, sobre bases temporales, nunca `datos/dashboard.db`):
1. Guardar y restaurar deja el mismo contenido (huella igual) y los mismos kg por campaña.
2. Ida y vuelta de la conversión única (base → versión → base).
3. Cargar sin BI ni parquet de podas conserva el histórico; con BI nuevo manda el nuevo.
4. El trabajo actual (escenarios, precios) sobrevive a restaurar.
5. Eliminar, tope de 5 automáticas, versión dañada, candado (409).
6. Las diferencias «Ppto Ago» contra «Ppto Nov» de 27/28 dan lo ya medido: −7.100.646 kg y 36 bloques con kg distinto.

**Navegador** (`probar_versiones.js` y `playwright-cli` en Chrome y Firefox): el panel, la curva punteada, la tabla de diferencias y el diálogo de restaurar; consola sin errores. Se suben los `?v=` de los `.js` que cambien.

## 10. Fuera de alcance

Comparar dos versiones entre sí (solo versión contra actual), restaurar una tabla suelta, restaurar el trabajo, sincronizar con Drive, cifrado, y una papelera para versiones eliminadas.

## 11. Pendiente de decisión (para el plan, no bloquea el diseño)

- Nombre exacto del botón y textos del diálogo de restaurar.
- Si «Guardar versión» debe sugerir un nombre (por ejemplo la fecha del Excel estándar cargado).
