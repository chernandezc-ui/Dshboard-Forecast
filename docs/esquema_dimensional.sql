-- =============================================================================
-- ESQUEMA DIMENSIONAL — Dashboard Presupuesto Arándano · Evergreen V6
-- Motor  : SQLite 3.x (con notas «-- SS:» para adaptar a SQL Server)
-- Versión: 1   Fecha: 01/11/2026
-- Diseño : 7 dimensiones · 16 hechos · sin bronze/gold (fact_carga cubre auditoría)
-- Decisiones: D2=SQLite, D3=diario atómico, D4=3 roles, D5=vistas, D6=dos hechos,
--             D7=todo menos login el día 1, D8=sector como columna
-- Fuente del diseño: docs/MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md
--
-- Reglas de diseño:
--   · Toda dimensión tiene un miembro «Sin dato» con clave = 0.
--   · Las claves sustitutas son enteros autoincrement (INTEGER PRIMARY KEY en SQLite).
--   · Todo hecho de datos lleva carga_key → fact_carga (trazabilidad sin bronze).
--   · Los hechos usan claves sustitutas de las dimensiones; las claves naturales
--     se guardan como columnas de referencia solo donde son necesarias.
-- =============================================================================
PRAGMA foreign_keys = ON;
-- SS: no es necesario en SQL Server; las FK se cumplen por defecto.

-- =============================================================================
-- DIMENSIONES
-- =============================================================================

-- ----------------------------------------------------------------------------
-- dim_campania · 18 filas de datos + 1 Sin dato
-- ----------------------------------------------------------------------------
CREATE TABLE dim_campania (
  campania_key   INTEGER PRIMARY KEY,            -- SS: INT IDENTITY(1,1)
  campania       TEXT    NOT NULL UNIQUE,         -- '26/27', '0/0' = Sin dato
  anio_inicio    INTEGER,                         -- 2026 → 26/27
  fecha_corte    TEXT,                            -- ISO 'YYYY-MM-DD'
  fenomeno       TEXT CHECK (fenomeno IN ('NIÑO','NIÑA','Sin dato')),
  tipo_anio      TEXT NOT NULL DEFAULT 'neutral'
                      CHECK (tipo_anio IN ('frio','neutral','caliente','Sin dato')),
  kg_control     REAL                             -- cifra oficial de control (18727481 en 26/27)
);
INSERT INTO dim_campania VALUES (0,'Sin dato',NULL,NULL,'Sin dato','Sin dato',NULL);

-- ----------------------------------------------------------------------------
-- dim_semana · 52 filas de datos + 1 Sin dato
-- Semana ISO del año calendario (1 = primera semana con jueves en enero).
-- La semana 53 se acumula en la 52.
-- ----------------------------------------------------------------------------
CREATE TABLE dim_semana (
  semana_key     INTEGER PRIMARY KEY,            -- = semana_num (1-52); 0 = Sin dato
  semana_num     INTEGER NOT NULL UNIQUE CHECK (semana_num BETWEEN 0 AND 52),
  mes_rotulo     TEXT    NOT NULL                -- ENE/FEB/.../DIC/Sin dato
);
-- Filas 1-52: se cargan en cargar_dimensional.py con la tabla de meses del proyecto.
INSERT INTO dim_semana VALUES (0,0,'Sin dato');

-- ----------------------------------------------------------------------------
-- dim_variedad · ~78 filas + 1 Sin dato
-- ----------------------------------------------------------------------------
CREATE TABLE dim_variedad (
  variedad_key   INTEGER PRIMARY KEY,
  nombre         TEXT    NOT NULL,               -- escritura oficial «Biloxi»
  clave          TEXT    NOT NULL UNIQUE,        -- minúsculas, sin espacios ni signos
  alias          TEXT    NOT NULL DEFAULT ''     -- otras escrituras separadas por '|'
);
INSERT INTO dim_variedad VALUES (0,'Sin dato','_sin_dato','');

-- ----------------------------------------------------------------------------
-- dim_bloque · ~182 filas + 1 Sin dato
-- Fundo y módulo son atributos del bloque, no dimensiones propias (2 fundos, 38 módulos).
-- ----------------------------------------------------------------------------
CREATE TABLE dim_bloque (
  bloque_key     INTEGER PRIMARY KEY,
  fundo          TEXT    NOT NULL DEFAULT 'ACP',  -- ACP / Qali / Sin dato
  modulo         TEXT    NOT NULL,               -- '1', '9.1', 'Q1', 'Sin dato'
  tipo_modulo    TEXT    NOT NULL DEFAULT 'produccion'
                         CHECK (tipo_modulo IN ('produccion','vivero','Sin dato')),
  ingeniero      TEXT,
  variedad_key   INTEGER NOT NULL REFERENCES dim_variedad,
  fecha_siembra  TEXT,                            -- ISO; NULL si no se conoce
  sector         TEXT,                            -- del BI o del presupuesto
  en_presupuesto INTEGER NOT NULL DEFAULT 0 CHECK (en_presupuesto IN (0,1)),
  UNIQUE (fundo, modulo, variedad_key)
);
INSERT INTO dim_bloque VALUES (0,'Sin dato','Sin dato','Sin dato',NULL,0,NULL,NULL,0);
CREATE INDEX ix_dbloque_variedad ON dim_bloque(variedad_key);

-- ----------------------------------------------------------------------------
-- dim_comercial · combinación condición × licenciatario STD × detallado (junk)
-- Cubre presupuesto (condición y breeder), Wish List y precios.
-- «Sin dato» = historico del BI que no trae condición ni breeder.
-- ----------------------------------------------------------------------------
CREATE TABLE dim_comercial (
  comercial_key          INTEGER PRIMARY KEY,
  condicion              TEXT    NOT NULL DEFAULT 'Sin dato'
                                 CHECK (condicion IN ('Convencional','Orgánico','Sin dato')),
  licenciatario          TEXT    NOT NULL DEFAULT 'Sin dato', -- HORTIFRUT/LIBRE/OZ BLUE/SEKOYA/Sin dato
  licenciatario_detallado TEXT   NOT NULL DEFAULT 'Sin dato'  -- detalle adicional
);
INSERT INTO dim_comercial VALUES (0,'Sin dato','Sin dato','Sin dato');
CREATE UNIQUE INDEX ix_dcomerc_nat ON dim_comercial(condicion, licenciatario, licenciatario_detallado);

-- ----------------------------------------------------------------------------
-- dim_escenario · escenarios guardados por el analista
-- ----------------------------------------------------------------------------
CREATE TABLE dim_escenario (
  escenario_key  INTEGER PRIMARY KEY,
  escenario_id   TEXT    NOT NULL UNIQUE,         -- id natural de la página ('s...')
  nombre         TEXT    NOT NULL,
  color          TEXT,
  descripcion    TEXT    NOT NULL DEFAULT '',
  orden          INTEGER NOT NULL DEFAULT 0,
  creado         TEXT,                            -- ISO datetime
  actualizado    TEXT
);
INSERT INTO dim_escenario VALUES (0,'_sin_escenario','Sin escenario',NULL,'',0,NULL,NULL);

-- ----------------------------------------------------------------------------
-- dim_usuario · login y autoría  (fase 2; se carga vacía con 1 fila sistema)
-- La clave nunca se guarda en claro: hash scrypt con sal.
-- ----------------------------------------------------------------------------
CREATE TABLE dim_usuario (
  usuario_key    INTEGER PRIMARY KEY,
  nombre         TEXT    NOT NULL,
  correo         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  rol            TEXT    NOT NULL DEFAULT 'analista'
                         CHECK (rol IN ('analista','gerente','administrador','sistema')),
  activo         INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
  clave_hash     TEXT,                            -- 'scrypt$…' (algoritmo|sal|hash)
  creado         TEXT    NOT NULL DEFAULT (datetime('now'))
  -- SS: DEFAULT GETDATE()
);
INSERT INTO dim_usuario VALUES (0,'Sistema','_sistema','sistema',1,NULL,datetime('now'));


-- =============================================================================
-- HECHOS
-- Orden: primero fact_carga (carga_key es FK de todos los demás).
-- =============================================================================

-- ----------------------------------------------------------------------------
-- fact_carga · qué archivo se cargó, cuándo y quién (cubre trazabilidad de bronze)
-- ----------------------------------------------------------------------------
CREATE TABLE fact_carga (
  carga_key      INTEGER PRIMARY KEY,
  usuario_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_usuario,
  archivo        TEXT    NOT NULL,               -- nombre del archivo de origen
  hoja           TEXT,                            -- hoja del Excel; NULL = archivo entero
  cargado_en     TEXT    NOT NULL DEFAULT (datetime('now')),
  filas_leidas   INTEGER NOT NULL DEFAULT 0,
  filas_escritas INTEGER NOT NULL DEFAULT 0,
  huella         TEXT                             -- SHA-256 del archivo de origen
);
-- Fila 0: Sin carga (para hechos sin trazabilidad conocida).
INSERT INTO fact_carga VALUES (0,0,'Sin dato',NULL,datetime('now'),0,0,NULL);
CREATE INDEX ix_fcarga_usr ON fact_carga(usuario_key);

-- ----------------------------------------------------------------------------
-- fact_control_calidad · los 30+ controles de cargar_datos.py, por carga
-- ----------------------------------------------------------------------------
CREATE TABLE fact_control_calidad (
  carga_key       INTEGER NOT NULL REFERENCES fact_carga ON DELETE CASCADE,
  control_codigo  TEXT    NOT NULL,               -- 'KG_26_27', 'TRAMOS_COUNT', …
  campania_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_campania,
  esperado        TEXT,                           -- valor esperado (como texto)
  leido           TEXT,                           -- valor leído
  paso            INTEGER NOT NULL DEFAULT 0 CHECK (paso IN (0,1)),
  PRIMARY KEY (carga_key, control_codigo)
);

-- ----------------------------------------------------------------------------
-- fact_presupuesto_tramo · hoja Programacion (355 filas hoy)
-- Un bloque + campaña puede tener varios tramos; todos se guardan y se suman.
-- ----------------------------------------------------------------------------
CREATE TABLE fact_presupuesto_tramo (
  tramo_key             INTEGER PRIMARY KEY,
  campania_key          INTEGER NOT NULL REFERENCES dim_campania,
  bloque_key            INTEGER NOT NULL REFERENCES dim_bloque,
  comercial_key         INTEGER NOT NULL DEFAULT 0 REFERENCES dim_comercial,
  semana_poda_key       INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  semana_instalacion_key INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  semana_inicio_key     INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  carga_key             INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  ha                    REAL,
  plantas               INTEGER,
  kg                    REAL    NOT NULL,          -- toneladas × 1000
  transicion            INTEGER,                   -- semanas de formación propias del bloque
  sector                TEXT    NOT NULL DEFAULT '' -- columna Sector (hoy vacía)
);
CREATE INDEX ix_fpt_camp_bloque ON fact_presupuesto_tramo(campania_key, bloque_key);
CREATE INDEX ix_fpt_bloque      ON fact_presupuesto_tramo(bloque_key);

-- ----------------------------------------------------------------------------
-- fact_cosecha_dia · BI de cosecha diario (171.872 filas)
-- Grano: fila del BI (el grano natural no es único → se conserva fila_origen).
-- Cubre la función de bronze: fecha real + fila de origen.
-- D3: diario atómico (si se elige semanal, cambiar a fact_cosecha_semana con
--     semana_key + agregar ha_productivas y plantas_productivas).
-- ----------------------------------------------------------------------------
CREATE TABLE fact_cosecha_dia (
  cosecha_key   INTEGER PRIMARY KEY,
  campania_key  INTEGER NOT NULL REFERENCES dim_campania,
  bloque_key    INTEGER NOT NULL REFERENCES dim_bloque,
  semana_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  carga_key     INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  fecha         TEXT    NOT NULL,                 -- ISO 'YYYY-MM-DD'
  sector        TEXT    NOT NULL DEFAULT '',
  turno         TEXT    NOT NULL DEFAULT '',
  valvula       TEXT    NOT NULL DEFAULT '',
  kg            REAL    NOT NULL,
  fila_origen   INTEGER NOT NULL                  -- índice 0-based de la fila en el BI
);
CREATE INDEX ix_fcd_camp_bloque ON fact_cosecha_dia(campania_key, bloque_key);
CREATE INDEX ix_fcd_semana      ON fact_cosecha_dia(semana_key);
CREATE INDEX ix_fcd_fecha       ON fact_cosecha_dia(fecha);

-- ----------------------------------------------------------------------------
-- fact_superficie_cosecha · ha y plantas productivas por bloque + campaña + sector
-- (En la v7 se guardan en la fila de menor semana de cosecha_semana; aquí tienen hecho propio.)
-- ----------------------------------------------------------------------------
CREATE TABLE fact_superficie_cosecha (
  campania_key         INTEGER NOT NULL REFERENCES dim_campania,
  bloque_key           INTEGER NOT NULL REFERENCES dim_bloque,
  sector               TEXT    NOT NULL DEFAULT '',
  carga_key            INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  ha_productivas       REAL,
  plantas_productivas  INTEGER,
  PRIMARY KEY (campania_key, bloque_key, sector)
);

-- ----------------------------------------------------------------------------
-- fact_poda_real · new_historico_podas.parquet (301 filas, 3 series)
-- ----------------------------------------------------------------------------
CREATE TABLE fact_poda_real (
  poda_key      INTEGER PRIMARY KEY,
  campania_key  INTEGER NOT NULL REFERENCES dim_campania,
  bloque_key    INTEGER NOT NULL REFERENCES dim_bloque,
  semana_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  carga_key     INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  serie         TEXT    NOT NULL CHECK (serie IN ('Real','Presupuesto','Final')),
  sector        TEXT    NOT NULL DEFAULT '',
  anio_poda     INTEGER NOT NULL
);
CREATE INDEX ix_fpoda_camp_bloque ON fact_poda_real(campania_key, bloque_key);

-- ----------------------------------------------------------------------------
-- fact_perfil_tiempos · hoja Tiempos (220 filas)
-- Clave natural: fundo × variedad × semana_poda
-- D6: dos hechos (tiempos y curva), no dim_perfil
-- ----------------------------------------------------------------------------
CREATE TABLE fact_perfil_tiempos (
  perfil_key         INTEGER PRIMARY KEY,
  variedad_key       INTEGER NOT NULL REFERENCES dim_variedad,
  semana_poda_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  carga_key          INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  fundo              TEXT    NOT NULL DEFAULT 'ACP',
  semanas_formacion  INTEGER,
  semanas_cosecha    INTEGER,
  UNIQUE (fundo, variedad_key, semana_poda_key)
);
CREATE INDEX ix_fpt2_variedad ON fact_perfil_tiempos(variedad_key);

-- ----------------------------------------------------------------------------
-- fact_curva_perfil · hoja Curva_Proyectada (6.303 filas)
-- Referencia a fact_perfil_tiempos; item = semana relativa (1, 2, 3…).
-- ----------------------------------------------------------------------------
CREATE TABLE fact_curva_perfil (
  perfil_key    INTEGER NOT NULL REFERENCES fact_perfil_tiempos ON DELETE CASCADE,
  item          INTEGER NOT NULL CHECK (item >= 1),  -- semana relativa de cosecha
  carga_key     INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  sector        TEXT    NOT NULL DEFAULT '',
  fraccion      REAL,                               -- NULL = celda vacía en el archivo
  PRIMARY KEY (perfil_key, item, sector)
);
CREATE INDEX ix_fcp_perfil ON fact_curva_perfil(perfil_key);

-- ----------------------------------------------------------------------------
-- fact_curva_ejecucion · hoja «Curvas en ejecución» (4.131 filas por semana)
-- ----------------------------------------------------------------------------
CREATE TABLE fact_curva_ejecucion (
  campania_key  INTEGER NOT NULL REFERENCES dim_campania,
  bloque_key    INTEGER NOT NULL REFERENCES dim_bloque,
  semana_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  carga_key     INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  fraccion      REAL    NOT NULL,
  PRIMARY KEY (campania_key, bloque_key, semana_key)
);
CREATE INDEX ix_fce_camp_bloque ON fact_curva_ejecucion(campania_key, bloque_key);

-- ----------------------------------------------------------------------------
-- fact_matriz_poda · Variedad × Semana de poda × Tipo de año (300 × 3 = 900 filas)
-- La v7 tenía 6 columnas por fila; aquí se normalizan en 3 filas por variedad+semana.
-- ----------------------------------------------------------------------------
CREATE TABLE fact_matriz_poda (
  variedad_key     INTEGER NOT NULL REFERENCES dim_variedad,
  semana_key       INTEGER NOT NULL REFERENCES dim_semana,
  carga_key        INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  tipo_anio        TEXT    NOT NULL CHECK (tipo_anio IN ('frio','neutral','caliente')),
  factor           REAL    NOT NULL,               -- valor actual (con ediciones)
  factor_original  REAL    NOT NULL,               -- valor de origen (para restablecer)
  PRIMARY KEY (variedad_key, semana_key, tipo_anio)
);

-- ----------------------------------------------------------------------------
-- fact_wish_semana · curva semanal del Wish List (4.524 filas)
-- ----------------------------------------------------------------------------
CREATE TABLE fact_wish_semana (
  campania_key  INTEGER NOT NULL REFERENCES dim_campania,
  comercial_key INTEGER NOT NULL DEFAULT 0 REFERENCES dim_comercial,
  semana_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  carga_key     INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  fraccion      REAL    NOT NULL,
  PRIMARY KEY (campania_key, comercial_key, semana_key)
);

-- ----------------------------------------------------------------------------
-- fact_wish_aporte · aporte proporcional por campaña × comercial (87 filas)
-- ----------------------------------------------------------------------------
CREATE TABLE fact_wish_aporte (
  campania_key  INTEGER NOT NULL REFERENCES dim_campania,
  comercial_key INTEGER NOT NULL DEFAULT 0 REFERENCES dim_comercial,
  carga_key     INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  criterio      TEXT,
  aporte        REAL,                              -- proporción; suma ~1 por campaña
  PRIMARY KEY (campania_key, comercial_key)
);

-- ----------------------------------------------------------------------------
-- fact_precio · USD/kg por campaña × comercial × semana (hoy 0 filas)
-- ----------------------------------------------------------------------------
CREATE TABLE fact_precio (
  campania_key  INTEGER NOT NULL REFERENCES dim_campania,
  comercial_key INTEGER NOT NULL DEFAULT 0 REFERENCES dim_comercial,
  semana_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  carga_key     INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  usd_kg        REAL    CHECK (usd_kg > 0),        -- NULL = sin precio
  PRIMARY KEY (campania_key, comercial_key, semana_key)
);

-- ----------------------------------------------------------------------------
-- fact_escenario_ajuste · ajustes por bloque+campaña dentro de un escenario (56 filas)
-- bloque_key puede ser NULL si el bloque ya no existe en el presupuesto vigente.
-- ----------------------------------------------------------------------------
CREATE TABLE fact_escenario_ajuste (
  escenario_key       INTEGER NOT NULL REFERENCES dim_escenario ON DELETE CASCADE,
  clave               TEXT    NOT NULL,            -- rowKey natural (empresa|camp|mod|var|cond)
  campania_key        INTEGER NOT NULL DEFAULT 0 REFERENCES dim_campania,
  bloque_key          INTEGER             REFERENCES dim_bloque,  -- NULL si bloque no existe
  comercial_key       INTEGER NOT NULL DEFAULT 0 REFERENCES dim_comercial,
  carga_key           INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  poda_objetivo       INTEGER CHECK (poda_objetivo BETWEEN 1 AND 53),
  kg_planta_digitado  REAL    CHECK (kg_planta_digitado >= 0),
  extra               TEXT,                        -- JSON con otros campos del ajuste
  PRIMARY KEY (escenario_key, clave)
);
CREATE INDEX ix_fea_escenario ON fact_escenario_ajuste(escenario_key);

-- ----------------------------------------------------------------------------
-- fact_curva_propia_punto · curvas propias de «Matriz y Curvas» (0 filas hoy)
-- curva_id identifica la curva (sin FK a otra tabla; el id lo genera el dashboard).
-- ----------------------------------------------------------------------------
CREATE TABLE fact_curva_propia_punto (
  curva_id      TEXT    NOT NULL,                 -- UUID o id de la página
  orden         INTEGER NOT NULL,                 -- posición en la curva (1, 2, 3…)
  variedad_key  INTEGER NOT NULL DEFAULT 0 REFERENCES dim_variedad,
  semana_key    INTEGER NOT NULL DEFAULT 0 REFERENCES dim_semana,
  carga_key     INTEGER NOT NULL DEFAULT 0 REFERENCES fact_carga,
  empresa       TEXT    NOT NULL DEFAULT '',      -- '' = todas las empresas
  modo          TEXT    NOT NULL DEFAULT 'relative', -- relative / absolute
  activa        INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0,1)),
  fraccion      REAL    NOT NULL,
  PRIMARY KEY (curva_id, orden)
);
CREATE INDEX ix_fcpp_variedad ON fact_curva_propia_punto(variedad_key);

-- ----------------------------------------------------------------------------
-- fact_evento_uso · log de acciones del analista (fase 2 con login)
-- ----------------------------------------------------------------------------
CREATE TABLE fact_evento_uso (
  evento_key    INTEGER PRIMARY KEY,
  usuario_key   INTEGER NOT NULL DEFAULT 0 REFERENCES dim_usuario,
  escenario_key INTEGER NOT NULL DEFAULT 0 REFERENCES dim_escenario,
  ocurrio_en    TEXT    NOT NULL DEFAULT (datetime('now')),
  tipo_evento   TEXT    NOT NULL,                 -- login/logout/save_scenario/export/load_data
  resultado     TEXT    NOT NULL DEFAULT 'ok' CHECK (resultado IN ('ok','error')),
  duracion_ms   INTEGER
);
CREATE INDEX ix_fevt_usuario ON fact_evento_uso(usuario_key);
CREATE INDEX ix_fevt_fecha   ON fact_evento_uso(ocurrio_en);


-- =============================================================================
-- VISTAS DE MÉTRICAS (D5)
-- No guardan datos; se calculan sobre los hechos en tiempo real.
-- =============================================================================

-- Presupuesto con atributos de dimensiones
CREATE VIEW v_presupuesto AS
SELECT
  pt.tramo_key,
  c.campania,
  b.fundo,
  b.modulo,
  v.nombre   AS variedad,
  cm.condicion,
  cm.licenciatario,
  s_pod.semana_num AS semana_poda,
  pt.ha,
  pt.plantas,
  pt.kg,
  CASE WHEN pt.ha    > 0 THEN pt.kg / 1000.0 / pt.ha    END AS t_ha,
  CASE WHEN pt.plantas > 0 THEN pt.kg / pt.plantas       END AS kg_planta
FROM fact_presupuesto_tramo pt
JOIN dim_campania  c    ON c.campania_key   = pt.campania_key
JOIN dim_bloque    b    ON b.bloque_key     = pt.bloque_key
JOIN dim_variedad  v    ON v.variedad_key   = b.variedad_key
JOIN dim_comercial cm   ON cm.comercial_key = pt.comercial_key
JOIN dim_semana    s_pod ON s_pod.semana_key = pt.semana_poda_key
WHERE pt.campania_key <> 0 AND pt.bloque_key <> 0;

-- Cosecha semanal agregada (colapsa el diario al nivel semana)
CREATE VIEW v_cosecha_semanal AS
SELECT
  c.campania,
  b.fundo,
  b.modulo,
  v.nombre   AS variedad,
  s.semana_num AS semana,
  SUM(cd.kg) AS kg
FROM fact_cosecha_dia cd
JOIN dim_campania c ON c.campania_key = cd.campania_key
JOIN dim_bloque   b ON b.bloque_key   = cd.bloque_key
JOIN dim_variedad v ON v.variedad_key = b.variedad_key
JOIN dim_semana   s ON s.semana_key   = cd.semana_key
WHERE cd.campania_key <> 0
GROUP BY c.campania, b.fundo, b.modulo, v.nombre, s.semana_num;

-- Rendimiento: kg/planta y t/ha por bloque × campaña (presupuesto)
CREATE VIEW v_rendimiento AS
SELECT
  c.campania,
  b.fundo, b.modulo, v.nombre AS variedad,
  SUM(pt.ha)      AS ha,
  SUM(pt.plantas) AS plantas,
  SUM(pt.kg)      AS kg,
  CASE WHEN SUM(pt.ha)      > 0 THEN SUM(pt.kg) / 1000.0 / SUM(pt.ha)      END AS t_ha,
  CASE WHEN SUM(pt.plantas) > 0 THEN SUM(pt.kg) / SUM(pt.plantas)           END AS kg_planta
FROM fact_presupuesto_tramo pt
JOIN dim_campania c ON c.campania_key = pt.campania_key
JOIN dim_bloque   b ON b.bloque_key   = pt.bloque_key
JOIN dim_variedad v ON v.variedad_key = b.variedad_key
WHERE pt.campania_key <> 0
GROUP BY c.campania, b.fundo, b.modulo, v.nombre;

-- Real vs presupuesto por campaña (solo campañas con ambos datos)
CREATE VIEW v_real_vs_presupuesto AS
SELECT
  pres.campania,
  pres.kg_presupuesto,
  COALESCE(real.kg_real, 0)              AS kg_real,
  COALESCE(real.kg_real, 0) - pres.kg_presupuesto AS diferencia_kg,
  CASE WHEN pres.kg_presupuesto > 0
       THEN ROUND((COALESCE(real.kg_real,0) / pres.kg_presupuesto - 1) * 100, 2)
  END AS diferencia_pct
FROM (
  SELECT c.campania, SUM(pt.kg) AS kg_presupuesto
  FROM fact_presupuesto_tramo pt
  JOIN dim_campania c ON c.campania_key = pt.campania_key
  WHERE pt.campania_key <> 0
  GROUP BY c.campania
) pres
LEFT JOIN (
  SELECT c.campania, SUM(cd.kg) AS kg_real
  FROM fact_cosecha_dia cd
  JOIN dim_campania c ON c.campania_key = cd.campania_key
  WHERE cd.campania_key <> 0
  GROUP BY c.campania
) real ON real.campania = pres.campania;

-- Control: campañas cuya suma difiere de kg_control
CREATE VIEW v_control_kg AS
SELECT
  c.campania,
  c.kg_control                              AS esperado,
  SUM(pt.kg)                                AS leido,
  ROUND(SUM(pt.kg) - c.kg_control, 0)       AS diferencia
FROM dim_campania c
JOIN fact_presupuesto_tramo pt ON pt.campania_key = c.campania_key
WHERE c.kg_control IS NOT NULL AND c.campania_key <> 0
GROUP BY c.campania, c.kg_control
HAVING ABS(SUM(pt.kg) - c.kg_control) > 1;   -- tolerancia 1 kg

-- Curvas de perfil que no suman 1 (control de calidad)
CREATE VIEW v_control_curva_perfil AS
SELECT fp.fundo, v.nombre AS variedad, s.semana_num AS sem_poda,
       ROUND(SUM(cp.fraccion), 6) AS suma
FROM fact_curva_perfil cp
JOIN fact_perfil_tiempos fp ON fp.perfil_key = cp.perfil_key
JOIN dim_variedad v         ON v.variedad_key = fp.variedad_key
JOIN dim_semana   s         ON s.semana_key   = fp.semana_poda_key
WHERE cp.fraccion IS NOT NULL
GROUP BY fp.perfil_key
HAVING ABS(SUM(cp.fraccion) - 1) > 0.001;
