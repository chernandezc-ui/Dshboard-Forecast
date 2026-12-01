-- ==============================================================================
-- BOSQUEJO DE BASE SQLITE DEL DASHBOARD DE ARÁNDANO — VERSIÓN 2, NORMALIZADA (14/10/2026)
-- Cambio respecto a la versión 1 (BOSQUEJO_SQLITE.sql): ya NO hay una tabla por archivo. Cada dato vive en UN solo sitio y lo demás lo referencia:
--   MAESTROS (quiénes son):  fundo, modulo, variedad, licenciatario, campania, bloque  (+ variedad_alias para unificar escrituras distintas)
--   RELACIÓN (qué es cada bloque en cada campaña):  bloque_campania  (condición y breeder)
--   HECHOS (lo que se mide):  programacion_tramo, cosecha_semana, perfil + curva_perfil, wish_list + wish_semana, matriz_poda, precio
--   TRABAJO DE LA PERSONA:  escenario, escenario_ajuste, curva_propia ; CONTROL:  carga, parametro
-- Un mismo archivo puede llenar varias tablas y una misma tabla puede recibir datos de varios archivos.
-- Reglas del modelo (las mismas del código):
--   · Un BLOQUE = módulo + variedad (el módulo ya es de un fundo). La variedad se compara por su clave (sin mayúsculas, espacios ni signos).
--   · El presupuesto puede traer VARIAS filas (tramos) para un bloque + campaña + condición (otra poda u otras ha): se guardan todas y se suman.
--   · El histórico es semanal y no trae condición ni breeder: bloque_campania.condicion = '' (desconocida). Nada se inventa.
--   · kg = toneladas × 1000. Lo que falta queda NULL (o '' en condición).
-- ==============================================================================
PRAGMA foreign_keys = ON;

-- ------------------------------------------------------------------ MAESTROS
CREATE TABLE fundo (
  fundo_id INTEGER PRIMARY KEY,
  nombre   TEXT NOT NULL UNIQUE COLLATE NOCASE          -- ACP, Qali (el forecast trae «Qali» en Programacion y «QALI» en Curva y Tiempos: es el mismo fundo)
);

CREATE TABLE modulo (                                   -- el módulo y su ingeniero (hoy MODULE_ENGINEER en app.js; los submódulos heredan el entero)
  modulo_id INTEGER PRIMARY KEY,
  fundo_id  INTEGER NOT NULL REFERENCES fundo,
  nombre    TEXT NOT NULL COLLATE NOCASE,               -- texto: '1', '9.1', '11.1', 'I+D', 'Q1', 'Vivero'
  tipo      TEXT NOT NULL DEFAULT 'produccion' CHECK (tipo IN ('produccion','vivero')),   -- Vivero / Test Block / Incubadora
  ingeniero TEXT,
  UNIQUE (fundo_id, nombre)
);

CREATE TABLE variedad (
  variedad_id INTEGER PRIMARY KEY,
  nombre      TEXT NOT NULL,                            -- escritura oficial («Biloxi»)
  clave       TEXT NOT NULL UNIQUE                      -- minúsculas sin espacios ni signos: la clave de cruce
);
CREATE TABLE variedad_alias (                           -- otras escrituras que significan la misma variedad («FCM15 - 005- 2022» = «FCM15 - 005»…)
  clave_alias TEXT PRIMARY KEY,
  variedad_id INTEGER NOT NULL REFERENCES variedad
);

CREATE TABLE licenciatario (                            -- Breeder («Licenciatario STD» del presupuesto)
  licenciatario_id INTEGER PRIMARY KEY,
  nombre           TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE campania (
  campania    TEXT PRIMARY KEY CHECK (campania GLOB '[0-9][0-9]/[0-9][0-9]'),   -- '26/27'
  anio_inicio INTEGER NOT NULL,
  fenomeno    TEXT CHECK (fenomeno IN ('NIÑO','NIÑA')),                         -- hoy FENOMENO en app.js
  tipo_anio   TEXT NOT NULL DEFAULT 'neutral' CHECK (tipo_anio IN ('frio','neutral','caliente')),   -- rótulo del Editor
  kg_control  REAL,                                                             -- hoja Control: kg oficiales (Base 26/27 = 27.424.008)
  fecha_corte TEXT
);

CREATE TABLE bloque (                                   -- módulo + variedad: UNA fila aunque aparezca en el presupuesto, el histórico y la siembra
  bloque_id   INTEGER PRIMARY KEY,
  modulo_id   INTEGER NOT NULL REFERENCES modulo,
  variedad_id INTEGER NOT NULL REFERENCES variedad,
  sector      TEXT,                                     -- opcional (el presupuesto hoy no lo trae; se infiere del histórico)
  siembra     TEXT,                                     -- fecha ISO (Fechas_Siembra): alimenta la Edad
  UNIQUE (modulo_id, variedad_id)
);

-- ------------------------------------------------------------------ RELACIÓN BLOQUE × CAMPAÑA
CREATE TABLE bloque_campania (                          -- qué condición y qué breeder tiene el bloque en esa campaña
  bc_id            INTEGER PRIMARY KEY,
  bloque_id        INTEGER NOT NULL REFERENCES bloque,
  campania         TEXT    NOT NULL REFERENCES campania,
  condicion        TEXT    NOT NULL DEFAULT '' CHECK (condicion IN ('','Convencional','Orgánico')),   -- '' = no se sabe (histórico del BI)
  licenciatario_id INTEGER REFERENCES licenciatario,
  UNIQUE (bloque_id, campania, condicion)
);

-- ------------------------------------------------------------------ HECHOS
CREATE TABLE programacion_tramo (                       -- una fila de la hoja Programacion (355). Un bloque_campania puede tener varios tramos
  tramo_id    INTEGER PRIMARY KEY,
  bc_id       INTEGER NOT NULL REFERENCES bloque_campania ON DELETE CASCADE,
  ha          REAL,
  plantas     INTEGER,
  toneladas   REAL NOT NULL,                            -- kg = toneladas × 1000
  poda_semana INTEGER CHECK (poda_semana BETWEEN 0 AND 52),   -- 0 = fila vacía del archivo (hoy 1: Qali Q2 26/27, 0 t)
  poda_fin    INTEGER CHECK (poda_fin BETWEEN 1 AND 52),
  licenciatario_origen TEXT,                            -- columna «Licenciatario» original (ej. NORTH BAY); no la usa el dashboard
  instalacion TEXT                                      -- columna «Instalación» tal cual (por aclarar su significado)
);

CREATE TABLE cosecha_semana (                           -- histórico del BI resumido por semana (8.155 filas)
  bc_id   INTEGER NOT NULL REFERENCES bloque_campania ON DELETE CASCADE,
  sector  TEXT    NOT NULL DEFAULT '',
  semana  INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),      -- ISO; la 53 se acumula en la 52
  kg      REAL    NOT NULL,
  ha_productivas      REAL,                             -- ha del bloque en esa campaña (no se duplican por semana)
  plantas_productivas INTEGER,
  PRIMARY KEY (bc_id, sector, semana)
);

CREATE TABLE perfil (                                   -- Tiempos y Curva_Proyectada comparten la misma clave (Fundo + Variedad + Sem_Poda): una tabla
  perfil_id         INTEGER PRIMARY KEY,
  fundo_id          INTEGER NOT NULL REFERENCES fundo,
  variedad_id       INTEGER NOT NULL REFERENCES variedad,
  sem_poda          INTEGER NOT NULL CHECK (sem_poda BETWEEN 1 AND 52),
  semanas_formacion INTEGER,                            -- hoja Tiempos
  semanas_cosecha   INTEGER,
  UNIQUE (fundo_id, variedad_id, sem_poda)
);
CREATE TABLE curva_perfil (                             -- hoja Curva_Proyectada (6.295 filas): la forma semanal de cada perfil
  perfil_id INTEGER NOT NULL REFERENCES perfil ON DELETE CASCADE,
  sector    TEXT    NOT NULL DEFAULT '',                -- normalmente vacío
  item      INTEGER NOT NULL,                           -- semana relativa de cosecha (1, 2, 3…)
  curva     REAL,                                       -- fracción de esa semana (la suma por perfil = 1). NULL = celda vacía en el archivo (hoy 18 filas de Qali, Sekoya Pop, poda 10): no se inventa un 0
  PRIMARY KEY (perfil_id, sector, item)
);

CREATE TABLE wish_list (                                -- hoja Wish List: una fila por campaña × condición × breeder
  wish_id    INTEGER PRIMARY KEY,
  campania   TEXT NOT NULL REFERENCES campania,         -- «Año 26» del archivo = campaña 26/27
  condicion  TEXT NOT NULL CHECK (condicion IN ('Convencional','Orgánico')),
  licenciatario_id INTEGER NOT NULL REFERENCES licenciatario,
  criterio   TEXT,
  aporte_licenciatario REAL,
  UNIQUE (campania, condicion, licenciatario_id)
);
CREATE TABLE wish_semana (
  wish_id INTEGER NOT NULL REFERENCES wish_list ON DELETE CASCADE,
  semana  INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  valor   REAL NOT NULL,
  PRIMARY KEY (wish_id, semana)
);

CREATE TABLE matriz_poda (                              -- Variedad × Semana de poda (12 × 25 = 300 filas)
  variedad_id INTEGER NOT NULL REFERENCES variedad,
  semana      INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  f_frio REAL NOT NULL, f_neutral REAL NOT NULL, f_caliente REAL NOT NULL,   -- lo que se USA (con ediciones)
  o_frio REAL NOT NULL, o_neutral REAL NOT NULL, o_caliente REAL NOT NULL,   -- lo que se subió (para marcar y restablecer)
  PRIMARY KEY (variedad_id, semana)
);

CREATE TABLE precio (                                   -- USD/kg por semana y condición; hoy únicos, no por campaña
  condicion TEXT NOT NULL CHECK (condicion IN ('Convencional','Orgánico')),
  semana    INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  usd_kg    REAL CHECK (usd_kg BETWEEN 0 AND 100),      -- NULL = sin precio (nunca 0)
  PRIMARY KEY (condicion, semana)
);

-- ------------------------------------------------------------------ TRABAJO DE LA PERSONA Y CONTROL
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

CREATE TABLE escenario_ajuste (                         -- un ajuste por bloque + campaña + condición (el rowKey del dashboard)
  escenario_id INTEGER NOT NULL REFERENCES escenario ON DELETE CASCADE,
  bc_id        INTEGER NOT NULL REFERENCES bloque_campania,
  poda_objetivo INTEGER CHECK (poda_objetivo BETWEEN 1 AND 52),   -- NULL = sin cambio
  kg_planta_digitado REAL CHECK (kg_planta_digitado >= 0),         -- NULL = sin ajuste; manda tal cual
  PRIMARY KEY (escenario_id, bc_id),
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

CREATE TABLE parametro (                                -- lo que hoy está fijo en el código
  clave TEXT PRIMARY KEY,                               -- 'inicio_campania_rotulo' = 4, 'inicio_campania_edad' = '05-01'…
  valor TEXT NOT NULL
);

CREATE TABLE carga (                                    -- qué archivo se cargó, cuándo y cuántas filas (versionado simple)
  carga_id INTEGER PRIMARY KEY,
  archivo  TEXT NOT NULL,
  hoja     TEXT,
  tabla    TEXT NOT NULL,
  filas    INTEGER NOT NULL,
  cargado  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------------ ÍNDICES
CREATE INDEX ix_bc_campania     ON bloque_campania(campania, bloque_id);
CREATE INDEX ix_tramo_bc        ON programacion_tramo(bc_id);
CREATE INDEX ix_bloque_variedad ON bloque(variedad_id);
CREATE INDEX ix_ajuste_bc       ON escenario_ajuste(bc_id);

-- ------------------------------------------------------------------ VISTAS
-- Una fila por tramo del presupuesto con todos los nombres (lo que lee Escenarios).
CREATE VIEW v_presupuesto AS
SELECT t.tramo_id, bc.bc_id, bc.bloque_id, f.nombre AS fundo, m.nombre AS modulo, v.nombre AS variedad, bc.campania, bc.condicion,
       l.nombre AS licenciatario, t.ha, t.plantas, t.poda_semana, t.toneladas * 1000.0 AS kg,
       CASE WHEN t.ha > 0      THEN t.toneladas / t.ha END                AS t_ha,
       CASE WHEN t.plantas > 0 THEN t.toneladas * 1000.0 / t.plantas END  AS kg_planta
FROM programacion_tramo t
JOIN bloque_campania bc ON bc.bc_id = t.bc_id
JOIN bloque b ON b.bloque_id = bc.bloque_id
JOIN modulo m ON m.modulo_id = b.modulo_id
JOIN fundo f ON f.fundo_id = m.fundo_id
JOIN variedad v ON v.variedad_id = b.variedad_id
LEFT JOIN licenciatario l ON l.licenciatario_id = bc.licenciatario_id;

-- UNA fila por bloque + campaña + condición: se suman ha, plantas y toneladas y la poda es la del tramo con más toneladas (regla del dashboard).
CREATE VIEW v_presupuesto_bloque AS
SELECT bc_id, SUM(ha) AS ha, SUM(plantas) AS plantas, SUM(toneladas) * 1000.0 AS kg,
       MAX(CASE WHEN rn = 1 THEN poda_semana END) AS poda_semana, COUNT(*) AS tramos
FROM (SELECT t.*, ROW_NUMBER() OVER (PARTITION BY bc_id ORDER BY toneladas DESC) AS rn FROM programacion_tramo t)
GROUP BY bc_id;

-- Bloques con sus nombres y si están en el presupuesto (los demás solo existen en el histórico: retirados).
CREATE VIEW v_bloque AS
SELECT b.bloque_id, f.nombre AS fundo, m.nombre AS modulo, m.tipo AS tipo_modulo, v.nombre AS variedad, b.sector, b.siembra,
       EXISTS (SELECT 1 FROM bloque_campania bc JOIN programacion_tramo t ON t.bc_id = bc.bc_id WHERE bc.bloque_id = b.bloque_id) AS en_presupuesto
FROM bloque b JOIN modulo m ON m.modulo_id = b.modulo_id JOIN fundo f ON f.fundo_id = m.fundo_id JOIN variedad v ON v.variedad_id = b.variedad_id;

-- Histórico por bloque y campaña, solo de las campañas que el presupuesto NO trae (las demás salen del presupuesto).
CREATE VIEW v_historico_bloque AS
SELECT bc.bloque_id, bc.campania, SUM(c.kg) AS kg, MAX(c.ha_productivas) AS ha, MAX(c.plantas_productivas) AS plantas
FROM cosecha_semana c JOIN bloque_campania bc ON bc.bc_id = c.bc_id
WHERE NOT EXISTS (SELECT 1 FROM bloque_campania p JOIN programacion_tramo t ON t.bc_id = p.bc_id WHERE p.campania = bc.campania)
GROUP BY bc.bloque_id, bc.campania;

-- Kg totales por campaña = presupuesto + histórico de campañas anteriores (control: 26/27 = 27.424.008 kg).
CREATE VIEW v_total_campania AS
SELECT campania, SUM(kg) AS kg FROM (
  SELECT bc.campania, t.toneladas * 1000.0 AS kg FROM programacion_tramo t JOIN bloque_campania bc ON bc.bc_id = t.bc_id
  UNION ALL
  SELECT campania, kg FROM v_historico_bloque
) GROUP BY campania;

CREATE VIEW v_control AS
SELECT c.campania, c.kg_control, t.kg AS kg_leido, t.kg - c.kg_control AS diferencia
FROM campania c JOIN v_total_campania t USING (campania)
WHERE c.kg_control IS NOT NULL;

-- Controles de carga: perfiles sin curva o sin tiempos, y curvas que no suman 1.
CREATE VIEW v_control_perfil AS
SELECT p.perfil_id, p.fundo_id, p.variedad_id, p.sem_poda,
       (SELECT SUM(curva) FROM curva_perfil c WHERE c.perfil_id = p.perfil_id) AS suma_curva,
       (p.semanas_formacion IS NULL OR p.semanas_cosecha IS NULL) AS sin_tiempos,
       NOT EXISTS (SELECT 1 FROM curva_perfil c WHERE c.perfil_id = p.perfil_id) AS sin_curva,
       (SELECT COUNT(*) FROM curva_perfil c WHERE c.perfil_id = p.perfil_id AND c.curva IS NULL) AS curvas_vacias
FROM perfil p;
