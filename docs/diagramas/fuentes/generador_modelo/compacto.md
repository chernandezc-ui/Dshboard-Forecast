# Base nueva solo con dimensiones y hechos: 7 dimensiones y 16 hechos {#modelo-dimensional}

El modelo se reduce a **7 dimensiones y 16 hechos**. La versión anterior tenía 20 dimensiones porque convertí cada lista de códigos en una tabla; casi todas eran columnas.

- Una dimensión solo existe si es algo del negocio con varios atributos y la usan dos o más hechos: campaña, semana, bloque, variedad, condición comercial, escenario y usuario.
- Lo demás pasa a ser columna del hecho: fundo, sector, serie de poda, turno, válvula, rol, tipo de evento, archivo y control.
- Sigue sin bronze ni gold: cada fila se rastrea hasta su archivo con `carga_key`; las métricas se calculan sobre los hechos.
- Login = usuarios y eventos. Falta decidir el motor: hay tres instancias de SQL Server activas en esta PC.

@answer scope="Medido el 29/10/2026 en solo lectura sobre datos/dashboard.db (esquema v7) y BI_Cosecha4.db · diseño sin código ni base creada · tipos de columna orientativos"
@meta locale=es quality_profile=standard

## ¿Qué pasó con las 20 dimensiones? {#revision}

| Antes | Ahora | Por qué |
| --- | --- | --- |
| `dim_campania` | Se queda | 18 campañas con fenómeno y tipo de año; la usan casi todos los hechos |
| `dim_semana` | Se queda | 52 semanas con su semana ISO y su mes de rótulo; la usan los hechos semanales |
| `dim_variedad` | Se queda | La comparten el bloque, los perfiles, la matriz y las curvas propias |
| `dim_bloque` | Se queda y absorbe a `dim_fundo` y `dim_modulo` | Fundo, módulo, tipo e ingeniero son atributos del bloque |
| `dim_condicion`, `dim_licenciatario`, `dim_licenciatario_detalle` | Se unen en `dim_comercial` | Son tres columnas de una misma combinación (condición × breeder × detalle) |
| `dim_escenario`, `dim_usuario` | Se quedan | Son entidades con atributos; las usan dos hechos cada una |
| `dim_fecha` | Se va | La fecha queda como columna en la cosecha diaria, los eventos y las cargas |
| `dim_sector`, `dim_serie_poda`, `dim_turno`, `dim_valvula` | Se van | Son códigos sin atributos: columnas del hecho {good:Columna} |
| `dim_rol`, `dim_tipo_evento`, `dim_archivo`, `dim_control` | Se van | Pocos valores y sin atributos: columnas del hecho {good:Columna} |
| `dim_curva_propia` | Se va | Su cabecera (empresa, módulo, modo, activa) va en cada punto de la curva |

@callout id=regla level=note title="La regla que uso ahora"
| Una tabla es dimensión si describe algo del negocio con varios atributos para filtrar y agrupar, y la comparten dos hechos o más. Una lista corta de códigos es una columna. Una combinación de listas cortas es una sola dimensión («junk dimension»). |

## ¿Qué hecho usa qué dimensión? {#matriz}

| Hecho | campania | semana | bloque | variedad | comercial | escenario | usuario |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `fact_presupuesto_tramo` | ● | ● (3 papeles) | ● | · | ● | · | · |
| `fact_cosecha_dia` | ● | ● | ● | · | · | · | · |
| `fact_superficie_cosecha` | ● | · | ● | · | · | · | · |
| `fact_poda_real` | ● | ● | ● | · | · | · | · |
| `fact_perfil_tiempos` | · | ● | · | ● | · | · | · |
| `fact_curva_perfil` | · | ● | · | ● | · | · | · |
| `fact_curva_ejecucion` | ● | ● | ● | · | · | · | · |
| `fact_matriz_poda` | · | ● | · | ● | · | · | · |
| `fact_wish_semana` | ● | ● | · | · | ● | · | · |
| `fact_wish_aporte` | ● | · | · | · | ● | · | · |
| `fact_precio` | ● | ● | · | · | ● | · | · |
| `fact_escenario_ajuste` | ● | · | ● | · | ● | ● | · |
| `fact_curva_propia_punto` | · | ● | · | ● | · | · | · |
| `fact_evento_uso` | · | · | · | · | · | ● | ● |
| `fact_carga` | · | · | · | · | · | · | ● |
| `fact_control_calidad` | ● | · | · | · | · | · | · |

## ¿Qué guarda cada hecho? {#hechos}

| Hecho | Una fila es | Columnas que antes eran dimensión | Filas hoy |
| --- | --- | --- | --- |
| `fact_presupuesto_tramo` | Un tramo de Programación | — | 355 |
| `fact_cosecha_dia` | Cosecha de un día, sector, turno, válvula y bloque | `sector`, `turno`, `valvula`, `fecha` | 171.872 |
| `fact_superficie_cosecha` | Hectáreas y plantas productivas de un bloque y campaña | `sector` | Nuevo |
| `fact_poda_real` | Una poda | `serie`, `sector` | 301 |
| `fact_perfil_tiempos` | Semanas de formación y cosecha de un perfil | `fundo` | 220 |
| `fact_curva_perfil` | Fracción de una semana de cosecha de un perfil | `fundo` | 6.303 |
| `fact_curva_ejecucion` | La curva real de un bloque y campaña | — | 4.131 |
| `fact_matriz_poda` | Factor por variedad, semana de poda y tipo de año | `tipo_anio` | 300 |
| `fact_wish_semana`, `fact_wish_aporte` | Fracción semanal y aporte por breeder | `criterio` | 4.524 y 87 |
| `fact_precio` | USD por kilo, campaña, condición y semana | — | 0 |
| `fact_escenario_ajuste` | Ajuste de un escenario a un bloque | `clave` | 56 |
| `fact_curva_propia_punto` | Un punto de una curva propia | cabecera de la curva | 0 |
| `fact_evento_uso` | Un evento de usuario | `tipo_evento`, `resultado` | Nuevo |
| `fact_carga` | Un archivo y hoja cargados | `archivo`, `hoja` | Nuevo |
| `fact_control_calidad` | Un control en una carga | `control_codigo` | Nuevo |

## ¿Cómo se relacionan presupuesto, cosecha y poda real? {#nucleo}

@erd id=erd-nucleo title="Presupuesto, cosecha y poda real"
| entity dim_campania | dim_campania |
| entity dim_semana | dim_semana |
| entity dim_comercial | dim_comercial |
| entity dim_bloque | dim_bloque |
| entity dim_variedad | dim_variedad |
| entity fact_presupuesto_tramo | fact_presupuesto_tramo |
| entity fact_cosecha_dia | fact_cosecha_dia |
| entity fact_superficie_cosecha | fact_superficie_cosecha |
| entity fact_poda_real | fact_poda_real |
| dim_campania.campania_key | INT | pk |
| dim_campania.campania | NVARCHAR(5) | uk |
| dim_campania.fenomeno | NVARCHAR(5) |
| dim_campania.tipo_anio | NVARCHAR(10) |
| dim_semana.semana_key | INT | pk |
| dim_semana.semana_iso | INT |
| dim_semana.mes_rotulo | NVARCHAR(3) |
| dim_comercial.comercial_key | INT | pk |
| dim_comercial.condicion | NVARCHAR(20) |
| dim_comercial.licenciatario | NVARCHAR(60) |
| dim_comercial.detalle | NVARCHAR(60) |
| dim_bloque.bloque_key | INT | pk |
| dim_bloque.fundo | NVARCHAR(20) |
| dim_bloque.modulo | NVARCHAR(20) |
| dim_bloque.tipo_modulo | NVARCHAR(12) |
| dim_bloque.ingeniero | NVARCHAR(60) |
| dim_bloque.variedad_key | INT | fk | dim_variedad.variedad_key |
| dim_bloque.siembra | DATE |
| dim_variedad.variedad_key | INT | pk |
| dim_variedad.clave | NVARCHAR(80) | uk |
| dim_variedad.nombre | NVARCHAR(80) |
| fact_presupuesto_tramo.tramo_key | INT | pk |
| fact_presupuesto_tramo.campania_key | INT | fk | dim_campania.campania_key |
| fact_presupuesto_tramo.bloque_key | INT | fk | dim_bloque.bloque_key |
| fact_presupuesto_tramo.comercial_key | INT | fk | dim_comercial.comercial_key |
| fact_presupuesto_tramo.sem_poda_key | INT | fk | dim_semana.semana_key |
| fact_presupuesto_tramo.sem_instal_key | INT | fk | dim_semana.semana_key |
| fact_presupuesto_tramo.sem_inicio_key | INT | fk | dim_semana.semana_key |
| fact_presupuesto_tramo.ha | DECIMAL(9,2) |
| fact_presupuesto_tramo.plantas | INT |
| fact_presupuesto_tramo.toneladas | DECIMAL(12,3) |
| fact_cosecha_dia.campania_key | INT | fk | dim_campania.campania_key |
| fact_cosecha_dia.semana_key | INT | fk | dim_semana.semana_key |
| fact_cosecha_dia.bloque_key | INT | fk | dim_bloque.bloque_key |
| fact_cosecha_dia.fecha | DATE |
| fact_cosecha_dia.sector | NVARCHAR(20) |
| fact_cosecha_dia.turno | NVARCHAR(10) |
| fact_cosecha_dia.valvula | NVARCHAR(10) |
| fact_cosecha_dia.fila_origen | INT |
| fact_cosecha_dia.kg | DECIMAL(12,2) |
| fact_superficie_cosecha.campania_key | INT | pk,fk | dim_campania.campania_key |
| fact_superficie_cosecha.bloque_key | INT | pk,fk | dim_bloque.bloque_key |
| fact_superficie_cosecha.sector | NVARCHAR(20) | pk |
| fact_superficie_cosecha.ha_productivas | DECIMAL(9,2) |
| fact_superficie_cosecha.plantas_productivas | INT |
| fact_poda_real.poda_key | INT | pk |
| fact_poda_real.campania_key | INT | fk | dim_campania.campania_key |
| fact_poda_real.bloque_key | INT | fk | dim_bloque.bloque_key |
| fact_poda_real.sem_poda_key | INT | fk | dim_semana.semana_key |
| fact_poda_real.serie | NVARCHAR(12) |
| fact_poda_real.sector | NVARCHAR(20) |
| fact_poda_real.anio_poda | INT |
| fact_presupuesto_tramo > dim_campania | many:one | campaña |
| fact_presupuesto_tramo > dim_bloque | many:one | bloque |
| fact_presupuesto_tramo > dim_comercial | many:one | condición y breeder |
| fact_presupuesto_tramo > dim_semana | many:one | poda · instalación · inicio |
| fact_cosecha_dia > dim_campania | many:one | campaña |
| fact_cosecha_dia > dim_semana | many:one | semana |
| fact_cosecha_dia > dim_bloque | many:one | bloque |
| fact_superficie_cosecha > dim_campania | many:one | campaña |
| fact_superficie_cosecha > dim_bloque | many:one | bloque |
| fact_poda_real > dim_campania | many:one | campaña |
| fact_poda_real > dim_bloque | many:one | bloque |
| fact_poda_real > dim_semana | many:one | semana de poda |
| dim_bloque > dim_variedad | many:one | variedad |

@callout id=nota-carga level=note title="Falta una columna en estos diagramas"
| Todo hecho de datos lleva además `carga_key` hacia `fact_carga` (se dibuja en el panel de login y calidad). Aquí se omite para no tapar las relaciones. |

## ¿Dónde van las curvas, los tiempos y la matriz de poda? {#curvas}

@erd id=erd-curvas title="Curvas, tiempos y matriz de poda"
| entity dim_variedad | dim_variedad |
| entity dim_semana | dim_semana |
| entity dim_campania | dim_campania |
| entity dim_bloque | dim_bloque |
| entity fact_perfil_tiempos | fact_perfil_tiempos |
| entity fact_curva_perfil | fact_curva_perfil |
| entity fact_curva_ejecucion | fact_curva_ejecucion |
| entity fact_matriz_poda | fact_matriz_poda |
| dim_variedad.variedad_key | INT | pk |
| dim_variedad.nombre | NVARCHAR(80) |
| dim_semana.semana_key | INT | pk |
| dim_semana.semana_iso | INT |
| dim_campania.campania_key | INT | pk |
| dim_campania.campania | NVARCHAR(5) | uk |
| dim_bloque.bloque_key | INT | pk |
| dim_bloque.modulo | NVARCHAR(20) |
| fact_perfil_tiempos.fundo | NVARCHAR(20) | pk |
| fact_perfil_tiempos.variedad_key | INT | pk,fk | dim_variedad.variedad_key |
| fact_perfil_tiempos.sem_poda_key | INT | pk,fk | dim_semana.semana_key |
| fact_perfil_tiempos.semanas_formacion | INT |
| fact_perfil_tiempos.semanas_cosecha | INT |
| fact_curva_perfil.fundo | NVARCHAR(20) | pk |
| fact_curva_perfil.variedad_key | INT | pk,fk | dim_variedad.variedad_key |
| fact_curva_perfil.sem_poda_key | INT | pk,fk | dim_semana.semana_key |
| fact_curva_perfil.item | INT | pk |
| fact_curva_perfil.curva | DECIMAL(9,6) |
| fact_curva_ejecucion.campania_key | INT | pk,fk | dim_campania.campania_key |
| fact_curva_ejecucion.bloque_key | INT | pk,fk | dim_bloque.bloque_key |
| fact_curva_ejecucion.semana_key | INT | pk,fk | dim_semana.semana_key |
| fact_curva_ejecucion.valor | DECIMAL(9,6) |
| fact_matriz_poda.variedad_key | INT | pk,fk | dim_variedad.variedad_key |
| fact_matriz_poda.sem_poda_key | INT | pk,fk | dim_semana.semana_key |
| fact_matriz_poda.tipo_anio | NVARCHAR(10) | pk |
| fact_matriz_poda.factor_usado | DECIMAL(9,4) |
| fact_matriz_poda.factor_original | DECIMAL(9,4) |
| fact_perfil_tiempos > dim_variedad | many:one | variedad |
| fact_perfil_tiempos > dim_semana | many:one | semana de poda |
| fact_curva_perfil > dim_variedad | many:one | variedad |
| fact_curva_perfil > dim_semana | many:one | semana de poda |
| fact_curva_ejecucion > dim_campania | many:one | campaña |
| fact_curva_ejecucion > dim_bloque | many:one | bloque |
| fact_curva_ejecucion > dim_semana | many:one | semana |
| fact_matriz_poda > dim_variedad | many:one | variedad |
| fact_matriz_poda > dim_semana | many:one | semana de poda |

La matriz de poda pasa de seis columnas (`f_` y `o_` por frío, neutral y caliente) a una fila por tipo de año. Agregar un tipo ya no cambia el esquema.

## ¿Cómo quedan la Wish List, los precios y los escenarios? {#wish}

@erd id=erd-wish title="Wish List, precios y escenarios"
| entity dim_campania | dim_campania |
| entity dim_comercial | dim_comercial |
| entity dim_semana | dim_semana |
| entity dim_bloque | dim_bloque |
| entity dim_variedad | dim_variedad |
| entity dim_escenario | dim_escenario |
| entity fact_wish_semana | fact_wish_semana |
| entity fact_wish_aporte | fact_wish_aporte |
| entity fact_precio | fact_precio |
| entity fact_escenario_ajuste | fact_escenario_ajuste |
| entity fact_curva_propia_punto | fact_curva_propia_punto |
| dim_campania.campania_key | INT | pk |
| dim_campania.campania | NVARCHAR(5) | uk |
| dim_comercial.comercial_key | INT | pk |
| dim_comercial.condicion | NVARCHAR(20) |
| dim_comercial.licenciatario | NVARCHAR(60) |
| dim_comercial.detalle | NVARCHAR(60) |
| dim_semana.semana_key | INT | pk |
| dim_semana.semana_iso | INT |
| dim_bloque.bloque_key | INT | pk |
| dim_bloque.modulo | NVARCHAR(20) |
| dim_variedad.variedad_key | INT | pk |
| dim_variedad.nombre | NVARCHAR(80) |
| dim_escenario.escenario_key | INT | pk |
| dim_escenario.escenario_id | NVARCHAR(40) | uk |
| dim_escenario.nombre | NVARCHAR(120) |
| dim_escenario.color | NVARCHAR(9) |
| fact_wish_semana.campania_key | INT | pk,fk | dim_campania.campania_key |
| fact_wish_semana.comercial_key | INT | pk,fk | dim_comercial.comercial_key |
| fact_wish_semana.semana_key | INT | pk,fk | dim_semana.semana_key |
| fact_wish_semana.valor | DECIMAL(9,6) |
| fact_wish_aporte.campania_key | INT | pk,fk | dim_campania.campania_key |
| fact_wish_aporte.comercial_key | INT | pk,fk | dim_comercial.comercial_key |
| fact_wish_aporte.aporte | DECIMAL(9,6) |
| fact_wish_aporte.criterio | NVARCHAR(40) |
| fact_precio.campania_key | INT | pk,fk | dim_campania.campania_key |
| fact_precio.comercial_key | INT | pk,fk | dim_comercial.comercial_key |
| fact_precio.semana_key | INT | pk,fk | dim_semana.semana_key |
| fact_precio.usd_kg | DECIMAL(6,3) |
| fact_escenario_ajuste.escenario_key | INT | pk,fk | dim_escenario.escenario_key |
| fact_escenario_ajuste.clave | NVARCHAR(120) | pk |
| fact_escenario_ajuste.campania_key | INT | fk | dim_campania.campania_key |
| fact_escenario_ajuste.bloque_key | INT | fk | dim_bloque.bloque_key |
| fact_escenario_ajuste.comercial_key | INT | fk | dim_comercial.comercial_key |
| fact_escenario_ajuste.poda_objetivo | INT |
| fact_escenario_ajuste.kg_planta | DECIMAL(8,3) |
| fact_curva_propia_punto.curva_id | INT | pk |
| fact_curva_propia_punto.orden | INT | pk |
| fact_curva_propia_punto.variedad_key | INT | fk | dim_variedad.variedad_key |
| fact_curva_propia_punto.empresa | NVARCHAR(20) |
| fact_curva_propia_punto.modo | NVARCHAR(10) |
| fact_curva_propia_punto.activa | BIT |
| fact_curva_propia_punto.semana_key | INT | fk | dim_semana.semana_key |
| fact_curva_propia_punto.valor | DECIMAL(9,6) |
| fact_wish_semana > dim_campania | many:one | campaña |
| fact_wish_semana > dim_comercial | many:one | breeder detallado |
| fact_wish_semana > dim_semana | many:one | semana |
| fact_wish_aporte > dim_campania | many:one | campaña |
| fact_wish_aporte > dim_comercial | many:one | breeder detallado |
| fact_precio > dim_campania | many:one | campaña |
| fact_precio > dim_comercial | many:one | condición |
| fact_precio > dim_semana | many:one | semana |
| fact_escenario_ajuste > dim_escenario | many:one | escenario |
| fact_escenario_ajuste > dim_campania | many:one | campaña |
| fact_escenario_ajuste > dim_bloque | many:one | bloque |
| fact_escenario_ajuste > dim_comercial | many:one | condición |
| fact_curva_propia_punto > dim_variedad | many:one | variedad |
| fact_curva_propia_punto > dim_semana | many:one | semana |

El ajuste guarda también la clave natural del bloque (`empresa|campaña|módulo|variedad|condición`). Si el bloque ya no existe tras una recarga, `bloque_key` queda vacío y el ajuste no se pierde.

## ¿Cómo entran el login y las métricas? {#login}

@erd id=erd-login title="Login, eventos y calidad de la carga"
| entity dim_usuario | dim_usuario |
| entity dim_escenario | dim_escenario |
| entity dim_campania | dim_campania |
| entity fact_evento_uso | fact_evento_uso |
| entity fact_carga | fact_carga |
| entity fact_control_calidad | fact_control_calidad |
| dim_usuario.usuario_key | INT | pk |
| dim_usuario.login | NVARCHAR(60) | uk |
| dim_usuario.nombre | NVARCHAR(120) |
| dim_usuario.rol | NVARCHAR(20) |
| dim_usuario.activo | BIT |
| dim_usuario.clave_hash | NVARCHAR(200) |
| dim_escenario.escenario_key | INT | pk |
| dim_escenario.nombre | NVARCHAR(120) |
| dim_campania.campania_key | INT | pk |
| dim_campania.campania | NVARCHAR(5) | uk |
| fact_evento_uso.evento_key | INT | pk |
| fact_evento_uso.usuario_key | INT | fk | dim_usuario.usuario_key |
| fact_evento_uso.escenario_key | INT | fk | dim_escenario.escenario_key |
| fact_evento_uso.ocurrio_en | DATETIME2 |
| fact_evento_uso.tipo_evento | NVARCHAR(30) |
| fact_evento_uso.resultado | NVARCHAR(10) |
| fact_evento_uso.duracion_ms | INT |
| fact_carga.carga_key | INT | pk |
| fact_carga.usuario_key | INT | fk | dim_usuario.usuario_key |
| fact_carga.archivo | NVARCHAR(200) |
| fact_carga.hoja | NVARCHAR(80) |
| fact_carga.cargado_en | DATETIME2 |
| fact_carga.huella | NVARCHAR(64) |
| fact_carga.filas_leidas | INT |
| fact_carga.filas_escritas | INT |
| fact_control_calidad.carga_key | INT | pk,fk | fact_carga.carga_key |
| fact_control_calidad.control_codigo | NVARCHAR(40) | pk |
| fact_control_calidad.campania_key | INT | fk | dim_campania.campania_key |
| fact_control_calidad.valor_esperado | DECIMAL(16,3) |
| fact_control_calidad.valor_leido | DECIMAL(16,3) |
| fact_control_calidad.paso | BIT |
| fact_evento_uso > dim_usuario | many:one | quién |
| fact_evento_uso > dim_escenario | many:one | escenario |
| fact_carga > dim_usuario | many:one | quién cargó |
| fact_control_calidad > fact_carga | many:one | carga |
| fact_control_calidad > dim_campania | many:one | campaña |

@callout id=nota-clave level=warning title="La clave nunca se guarda en claro"
| `clave_hash` guarda un hash con sal (scrypt). En SQL Server conviene dejar `dim_usuario` en un esquema `seguridad` con permisos aparte. |
| La app de hoy no tiene login: sumarlo es trabajo de `servidor.py` (sesiones y roles), aparte del modelo. |

## ¿Qué corrige frente al esquema actual? {#mejoras}

| Problema del esquema v7 | Cómo queda en el modelo nuevo |
| --- | --- |
| Hectáreas y plantas productivas viven solo en la fila de menor semana de `cosecha_semana` | Hecho propio `fact_superficie_cosecha`, aditivo {good:Corregido} |
| Condición vacía y poda `0` como valores mágicos | Miembros «Sin dato» y «Sin poda» {good:Corregido} |
| El BI diario repite filas con el mismo grano (171.872 contra 139.424 combinaciones) | Se guarda el número de fila de origen o se acepta sumarlas {caution:Decisión D3} |
| `escenario_ajuste` apunta al bloque con texto sin llave foránea | Clave conservada y `bloque_key` opcional {good:Corregido} |
| `precio` no tiene campaña | Entra por campaña desde el inicio (hoy tiene 0 filas) {good:Corregido} |
| Las cargas solo dejan un informe | `fact_carga` y `fact_control_calidad` guardan la historia {good:Corregido} |

## ¿Qué falta decidir? {#decisiones}

@callout id=motor level=open-question title="El motor no está decidido"
| Hay tres instancias de SQL Server activas en esta PC (`MSSQLSERVER`, `LOCALHOST`, `MSSQLSERVER01`) y `sqlcmd` instalado; no hay PostgreSQL. No se entró a ninguna, así que no sabemos qué contienen ni cuál es la oficial. |

| Decisión | Opciones | Recomendación |
| --- | --- | --- |
| D2 · Motor | SQL Server, SQLite nuevo con DDL portable, PostgreSQL | SQL Server si TI lo confirma {caution:Pendiente} |
| D3 · Grano de cosecha | Solo semanal, o diario más semanal | Diario atómico: reemplaza a bronze y cuesta 171 mil filas |
| D4 · Roles | Analista, gerente solo lectura, administrador (columna `rol`) | Tres roles; el gerente solo mira |
| D5 · Métricas | En el JS del dashboard o en vistas SQL | Vistas para lo que use más de una pantalla |
| D6 · Perfil | Dos hechos (tiempos y curva) o una dimensión `dim_perfil` | Dos hechos: evita otra dimensión de un solo uso |
| D7 · Qué entra primero | Todo, o por orden de valor | Presupuesto, cosecha, poda real, curvas, Wish; luego escenarios y login |

- [ ] Confirmar con TI cuál instancia de SQL Server es la oficial y si las PC de los analistas llegan a ella.
- [ ] Elegir el grano de la cosecha (D3).
- [ ] Revisar si alguna columna que pasó a ser del hecho necesita ser dimensión (por ejemplo `sector`).
- [ ] Dar el visto bueno al diseño para empezar el DDL; hasta entonces no se escribe código.
