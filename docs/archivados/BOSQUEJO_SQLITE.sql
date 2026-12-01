-- ==============================================================================
-- BOSQUEJO DE BASE SQLITE DEL DASHBOARD DE ARÁNDANO (14/10/2026)
-- Sale de la plantilla Datos_Dashboard.xlsx propuesta (docs/ORIGEN_DE_DATOS_PLANTILLA.md) y del estado que hoy
-- guarda la app en el navegador. NO es el esquema de ningún data warehouse: es el del propio dashboard.
-- Reglas del modelo (las mismas del código):
--   · Un BLOQUE = Fundo + Módulo + Variedad (la variedad se compara sin mayúsculas ni espacios: variedad.clave).
--   · El presupuesto trae UNA fila por bloque + campaña + condición. Un bloque puede cambiar de condición entre campañas.
--   · El histórico de cosecha viene RESUMIDO por semana (8.155 filas, no las 168.269 diarias) y no trae condición ni breeder.
--   · kg = toneladas × 1000. Nada se inventa: lo que falta queda NULL.
-- ==============================================================================
PRAGMA foreign_keys = ON;

-- ------------------------------------------------------------------ DIMENSIONES
CREATE TABLE fundo (
  fundo_id   INTEGER PRIMARY KEY,
  nombre     TEXT NOT NULL UNIQUE                       -- ACP, Qali
);

CREATE TABLE variedad (
  variedad_id INTEGER PRIMARY KEY,
  nombre      TEXT NOT NULL,                            -- escritura del presupuesto («Biloxi»); el BI trae «BILOXI»
  clave       TEXT NOT NULL UNIQUE                      -- minúsculas sin espacios ni signos: la clave de cruce entre hojas
);

CREATE TABLE licenciatario (                            -- Breeder (columna «Licenciatario STD» del presupuesto)
  licenciatario_id INTEGER PRIMARY KEY,
  nombre           TEXT NOT NULL UNIQUE
);

CREATE TABLE campania (
  campania    TEXT PRIMARY KEY CHECK (campania GLOB '[0-9][0-9]/[0-9][0-9]'),   -- '26/27'
  anio_inicio INTEGER NOT NULL,                         -- 2026
  fenomeno    TEXT CHECK (fenomeno IN ('NIÑO','NIÑA')), -- hoy FENOMENO en app.js: 16/17 Niño, 19/20 Niña, 22/23 Niño
  tipo_anio   TEXT NOT NULL DEFAULT 'neutral' CHECK (tipo_anio IN ('frio','neutral','caliente')),  -- rótulo del Editor (matrizPoda.js)
  kg_control  REAL,                                     -- hoja Control: kg oficiales de la campaña (Base 26/27 = 27.424.008)
  fecha_corte TEXT                                      -- hasta cuándo llega el dato (26/27 es parcial)
);

CREATE TABLE bloque (
  bloque_id   INTEGER PRIMARY KEY,
  fundo_id    INTEGER NOT NULL REFERENCES fundo,
  modulo      TEXT NOT NULL,                            -- texto: '1', '9.1', '11.1', 'I+D', 'Q1', 'Vivero'
  variedad_id INTEGER NOT NULL REFERENCES variedad,
  sector      TEXT,                                     -- opcional; el presupuesto hoy no lo trae (se infiere del histórico)
  tipo        TEXT NOT NULL DEFAULT 'produccion' CHECK (tipo IN ('produccion','vivero')),  -- Vivero / Test Block / Incubadora
  en_presupuesto INTEGER NOT NULL DEFAULT 0,            -- 0 = solo existe en el histórico (retirado): sin condición ni breeder
  siembra     TEXT,                                     -- fecha de siembra (Fechas_Siembra.xlsx): alimenta la Edad
  UNIQUE (fundo_id, modulo, variedad_id)
);

CREATE TABLE ingeniero_modulo (                         -- hoy MODULE_ENGINEER en app.js; los submódulos heredan el entero
  fundo_id  INTEGER NOT NULL REFERENCES fundo,
  modulo    TEXT NOT NULL,
  ingeniero TEXT NOT NULL,
  PRIMARY KEY (fundo_id, modulo)
);

-- ------------------------------------------------------------------ DATOS DEL PRESUPUESTO (forecast)
CREATE TABLE presupuesto (                              -- hoja Programacion (355 filas). UNA FILA DEL ARCHIVO = UNA FILA AQUÍ:
  presupuesto_id INTEGER PRIMARY KEY,                   -- un bloque + campaña + condición puede traer varias filas (otra poda u otras ha:
  bloque_id    INTEGER NOT NULL REFERENCES bloque,      -- Qali Q2/Q3 Sekoya Pop, 6 casos hoy); el dashboard las suma (v_presupuesto_bloque)
  campania     TEXT    NOT NULL REFERENCES campania,
  condicion    TEXT    NOT NULL CHECK (condicion IN ('Convencional','Orgánico')),
  ha           REAL,
  plantas      INTEGER,
  toneladas    REAL    NOT NULL,                        -- kg = toneladas × 1000
  poda_semana  INTEGER CHECK (poda_semana BETWEEN 0 AND 52),   -- 0 = fila vacía del archivo (hoy 1: Qali Q2 26/27, 0 t)
  poda_fin     INTEGER CHECK (poda_fin BETWEEN 1 AND 52),   -- hoy no viene (podas en dos tramos)
  licenciatario_id INTEGER REFERENCES licenciatario,    -- «Licenciatario STD»
  licenciatario_origen TEXT,                            -- columna «Licenciatario» original (ej. NORTH BAY): no la usa el dashboard
  instalacion  TEXT                                     -- columna «Instalación» tal cual (por aclarar su significado)
);

CREATE TABLE curva_proyectada (                         -- hoja Curva_Proyectada (6.295 filas)
  fundo_id   INTEGER NOT NULL REFERENCES fundo,
  variedad_id INTEGER NOT NULL REFERENCES variedad,
  sem_poda   INTEGER NOT NULL CHECK (sem_poda BETWEEN 1 AND 52),
  item       INTEGER NOT NULL,                          -- semana relativa de cosecha (1, 2, 3…)
  sector     TEXT NOT NULL DEFAULT '',                  -- normalmente vacío
  curva      REAL NOT NULL,                             -- fracción de esa semana (la suma por grupo ≈ 1)
  PRIMARY KEY (fundo_id, variedad_id, sem_poda, item, sector)
);

CREATE TABLE tiempos (                                  -- hoja Tiempos (220 filas)
  fundo_id   INTEGER NOT NULL REFERENCES fundo,
  variedad_id INTEGER NOT NULL REFERENCES variedad,
  sem_poda   INTEGER NOT NULL CHECK (sem_poda BETWEEN 1 AND 52),
  semanas_formacion INTEGER NOT NULL,
  semanas_cosecha   INTEGER NOT NULL,
  PRIMARY KEY (fundo_id, variedad_id, sem_poda)
);

CREATE TABLE wish_list (                                -- hoja Wish List: una fila por Año × Condición × Licenciatario
  wish_id    INTEGER PRIMARY KEY,
  anio       INTEGER NOT NULL,
  condicion  TEXT NOT NULL,
  licenciatario_id INTEGER REFERENCES licenciatario,
  aporte_licenciatario REAL,
  UNIQUE (anio, condicion, licenciatario_id)
);
CREATE TABLE wish_semana (                              -- las columnas por semana, en formato largo
  wish_id INTEGER NOT NULL REFERENCES wish_list ON DELETE CASCADE,
  semana  INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  valor   REAL NOT NULL,
  PRIMARY KEY (wish_id, semana)
);

-- ------------------------------------------------------------------ HISTÓRICO DE COSECHA (BI resumido por semana)
CREATE TABLE historico_cosecha (                        -- hoja Historico_Cosecha (8.155 filas)
  bloque_id  INTEGER NOT NULL REFERENCES bloque,
  campania   TEXT    NOT NULL REFERENCES campania,
  sector     TEXT    NOT NULL DEFAULT '',
  semana     INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),   -- ISO; la 53 se acumula en la 52
  kg         REAL    NOT NULL,
  ha_productivas     REAL,                              -- ha del bloque en esa campaña (no se duplican por semana)
  plantas_productivas INTEGER,
  condicion  TEXT,                                      -- NULL mientras el BI no la traiga
  licenciatario_id INTEGER REFERENCES licenciatario,    -- NULL mientras el BI no lo traiga
  PRIMARY KEY (bloque_id, campania, sector, semana)
);

-- Opcional (si se quiere el crudo): una fila por día y válvula. 168.269 filas; no la usa el dashboard.
CREATE TABLE cosecha_diaria (
  bloque_id INTEGER NOT NULL REFERENCES bloque,
  fecha     TEXT    NOT NULL,
  turno     TEXT,
  valvula   TEXT,
  sector    TEXT,
  kg_total  REAL    NOT NULL,
  area      REAL,
  plantas   INTEGER
);

-- ------------------------------------------------------------------ MATRIZ DE PODA, PRECIOS Y PARÁMETROS
CREATE TABLE matriz_poda (                              -- Variedad × Semana (12 variedades × 25 semanas = 300 filas)
  variedad_id INTEGER NOT NULL REFERENCES variedad,
  semana      INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  f_frio      REAL NOT NULL, f_neutral REAL NOT NULL, f_caliente REAL NOT NULL,        -- lo que se USA (con ediciones)
  o_frio      REAL NOT NULL, o_neutral REAL NOT NULL, o_caliente REAL NOT NULL,        -- lo que se subió (para marcar y restablecer)
  PRIMARY KEY (variedad_id, semana)
);

CREATE TABLE precio (                                   -- USD/kg por semana y condición; hoy únicos, no por campaña
  condicion TEXT NOT NULL CHECK (condicion IN ('Convencional','Orgánico')),
  semana    INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  usd_kg    REAL CHECK (usd_kg BETWEEN 0 AND 100),      -- NULL = sin precio (nunca 0)
  PRIMARY KEY (condicion, semana)
);

CREATE TABLE parametro (                                -- lo que hoy está fijo en el código
  clave TEXT PRIMARY KEY,                               -- 'inicio_campania_rotulo' = 4, 'inicio_campania_edad' = '05-01'…
  valor TEXT NOT NULL
);

-- ------------------------------------------------------------------ ESCENARIOS (hoy en el navegador)
CREATE TABLE escenario (
  escenario_id INTEGER PRIMARY KEY,
  nombre       TEXT NOT NULL,
  color        TEXT,
  descripcion  TEXT,
  es_actual    INTEGER NOT NULL DEFAULT 0,              -- 1 = «Escenario actual» (state.overrides); solo uno
  comparar     INTEGER NOT NULL DEFAULT 0,              -- casilla de la lista (state.compare, tope 4)
  creado       TEXT,
  actualizado  TEXT
);
CREATE UNIQUE INDEX ux_escenario_actual ON escenario(es_actual) WHERE es_actual = 1;

CREATE TABLE escenario_ajuste (                         -- un ajuste por bloque + campaña + condición (rowKey)
  escenario_id INTEGER NOT NULL REFERENCES escenario ON DELETE CASCADE,
  bloque_id    INTEGER NOT NULL REFERENCES bloque,
  campania     TEXT    NOT NULL REFERENCES campania,
  condicion    TEXT    NOT NULL,
  poda_objetivo INTEGER CHECK (poda_objetivo BETWEEN 1 AND 52),   -- NULL = sin cambio
  kg_planta_digitado REAL CHECK (kg_planta_digitado >= 0),         -- NULL = sin ajuste; manda tal cual
  PRIMARY KEY (escenario_id, bloque_id, campania, condicion),
  CHECK (poda_objetivo IS NOT NULL OR kg_planta_digitado IS NOT NULL)
);

CREATE TABLE curva_propia (                             -- biblioteca de curvas propias (Matriz y Curvas)
  curva_id    INTEGER PRIMARY KEY,
  fundo_id    INTEGER REFERENCES fundo,
  variedad_id INTEGER NOT NULL REFERENCES variedad,
  nombre      TEXT NOT NULL,
  activa      INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE curva_propia_semana (
  curva_id INTEGER NOT NULL REFERENCES curva_propia ON DELETE CASCADE,
  item     INTEGER NOT NULL,
  curva    REAL NOT NULL,
  PRIMARY KEY (curva_id, item)
);

-- ------------------------------------------------------------------ CONTROL DE CARGAS
CREATE TABLE carga (                                    -- qué archivo se cargó, cuándo y cuántas filas (versionado simple)
  carga_id INTEGER PRIMARY KEY,
  archivo  TEXT NOT NULL,
  hoja     TEXT,
  tabla    TEXT NOT NULL,
  filas    INTEGER NOT NULL,
  cargado  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------------ ÍNDICES
CREATE INDEX ix_presupuesto_campania ON presupuesto(campania);
CREATE INDEX ix_presupuesto_bloque   ON presupuesto(bloque_id, campania, condicion);
CREATE INDEX ix_historico_campania   ON historico_cosecha(campania, bloque_id);
CREATE INDEX ix_bloque_variedad      ON bloque(variedad_id);
CREATE INDEX ix_ajuste_bloque        ON escenario_ajuste(bloque_id, campania);

-- ------------------------------------------------------------------ VISTAS
-- kg, t/ha y kg/planta de cada bloque del presupuesto (lo que lee Escenarios).
CREATE VIEW v_presupuesto AS
SELECT p.bloque_id, f.nombre AS fundo, b.modulo, v.nombre AS variedad, p.campania, p.condicion,
       l.nombre AS licenciatario, p.ha, p.plantas, p.poda_semana,
       p.toneladas * 1000.0                                  AS kg,
       CASE WHEN p.ha > 0      THEN p.toneladas / p.ha END   AS t_ha,
       CASE WHEN p.plantas > 0 THEN p.toneladas * 1000.0 / p.plantas END AS kg_planta
FROM presupuesto p
JOIN bloque b ON b.bloque_id = p.bloque_id
JOIN fundo f ON f.fundo_id = b.fundo_id
JOIN variedad v ON v.variedad_id = b.variedad_id
LEFT JOIN licenciatario l ON l.licenciatario_id = p.licenciatario_id;

-- Lo que lee Escenarios: UNA fila por bloque + campaña + condición. Si el archivo trae varias, se suman ha, plantas y toneladas y la poda es la
-- de la fila con más toneladas (la regla del dashboard, que además avisa).
CREATE VIEW v_presupuesto_bloque AS
SELECT bloque_id, campania, condicion, SUM(ha) AS ha, SUM(plantas) AS plantas, SUM(toneladas) * 1000.0 AS kg,
       MAX(CASE WHEN rn = 1 THEN poda_semana END) AS poda_semana, MAX(CASE WHEN rn = 1 THEN licenciatario_id END) AS licenciatario_id,
       COUNT(*) AS filas_archivo
FROM (SELECT p.*, ROW_NUMBER() OVER (PARTITION BY bloque_id, campania, condicion ORDER BY toneladas DESC) AS rn FROM presupuesto p)
GROUP BY bloque_id, campania, condicion;

-- Histórico agregado por bloque y campaña, solo de las campañas que el presupuesto NO trae (las demás salen del presupuesto).
-- Es la fila de la matriz «Histórico de productividad» para campañas anteriores (historyBlockRows en app.js).
CREATE VIEW v_historico_bloque AS
SELECT h.bloque_id, h.campania, SUM(h.kg) AS kg,
       MAX(h.ha_productivas) AS ha, MAX(h.plantas_productivas) AS plantas
FROM historico_cosecha h
WHERE NOT EXISTS (SELECT 1 FROM presupuesto p WHERE p.campania = h.campania)
GROUP BY h.bloque_id, h.campania;

-- Kg totales por campaña = presupuesto + histórico de campañas anteriores (control: 26/27 = 27.424.008 kg).
CREATE VIEW v_total_campania AS
SELECT campania, SUM(kg) AS kg FROM (
  SELECT campania, toneladas * 1000.0 AS kg FROM presupuesto
  UNION ALL
  SELECT campania, kg FROM v_historico_bloque
) GROUP BY campania;

-- Comparación contra el control oficial (hoja Control): diferencia en kg por campaña.
CREATE VIEW v_control AS
SELECT c.campania, c.kg_control, t.kg AS kg_leido, t.kg - c.kg_control AS diferencia
FROM campania c JOIN v_total_campania t USING (campania)
WHERE c.kg_control IS NOT NULL;
