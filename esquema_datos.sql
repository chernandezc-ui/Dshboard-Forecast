-- ==============================================================================
-- ESQUEMA DE LA BASE DE DATOS DEL DASHBOARD (versión 8, la que usa cargar_datos.py, trabajo_bd.py y servidor.py)
-- Es la versión 3 (BOSQUEJO_SQLITE_v3_estandar.sql, probada con el archivo estandarizado) con estos cambios:
--   · carga.huella (v4): el hash (SHA-256) de los archivos de los que salió la carga, para no volver a cargar lo que no cambió.
--   · poda_real (v5): el histórico de podas del parquet (series Real, Presupuesto y Final).
--   · cosecha_semana se llena desde el BI (v5): ha_productivas y plantas_productivas van en UNA sola fila de cada bloque + campaña + sector (la de menor semana).
--   · escenario y escenario_ajuste (v6): los escenarios guardados por la persona, con el id y los ajustes tal como los maneja la página. Un ajuste apunta al bloque por su clave
--     natural (la misma `rowKey` de escenario.js: empresa|campaña|módulo|variedad|condición), NO por bc_id, que cambia en cada recarga: así una recarga de los archivos
--     nunca choca con ellos. Al cambiar de versión del esquema, trabajo_bd.py conserva estas tablas y `precio` (con una copia de respaldo en datos/respaldo/).
--   · curva_propia, curva_propia_semana y tipo_anio (v7): las curvas propias de «Matriz y Curvas» (por nombre de empresa, módulo y variedad, sin FK a los datos) y el tipo de año
--     (frío/caliente) de cada campaña. Con precio y los escenarios, son el «trabajo de la persona» (trabajo_bd.py). El escenario elegido como presupuesto va en `parametro`
--     (trabajo_escenario_base).
--   · detalle_excel (v8): el detalle del Excel de presupuesto F-PYA.001 (hoja «Histórico Cosecha»: poda, semana de campaña, condición y kg por módulo, variedad y campaña), que
--     la tabla de productividad compara con el dashboard en su desglose «+». Es un dato de los archivos (se borra y se vuelve a escribir en cada carga), no trabajo de la persona.
-- Lo demás no cambia: maestros (fundo, modulo, variedad, licenciatario, campania, bloque), relación (bloque_campania), hechos (programacion_tramo,
-- perfil + curva_perfil, wish_list + wish_semana, curva_ejecucion + curva_ejecucion_semana, matriz_poda, cosecha_semana, poda_real), trabajo de la persona
-- (escenario*, curva_propia*, tipo_anio, precio) y control (parametro, carga).
-- Reglas del modelo (las mismas del código):
--   · Un BLOQUE = módulo + variedad (el módulo ya es de un fundo). La variedad se compara por su clave (sin mayúsculas, espacios ni signos).
--   · El presupuesto puede traer VARIAS filas (tramos) para un bloque + campaña + condición: se guardan todas y se suman.
--   · El histórico es semanal y no trae condición ni breeder: bloque_campania.condicion = '' (desconocida). Nada se inventa.
--   · kg = toneladas × 1000. Lo que falta queda NULL (o '' en condición).
-- La carga de los datos de los archivos (cargar_datos.py) borra y vuelve a escribir SOLO las tablas de datos, dentro de una transacción; nunca toca el trabajo
-- de la persona (escenario*, curva_propia*, tipo_anio, precio).
-- (Reconstruido el 29/10/2026 a partir del esquema guardado en datos/dashboard.db: el archivo original se perdió. Los comentarios entre tablas se volvieron a escribir;
--  los de dentro de cada CREATE son los originales.)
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
  kg_control  REAL,                                                             -- kg oficiales de la campaña: los trae el Excel (hoja «Campañas») y la carga los compara con Programacion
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


-- ------------------------------------------------------------------ RELACIÓN Y HECHOS
CREATE TABLE bloque_campania (                          -- qué condición y qué breeder tiene el bloque en esa campaña
  bc_id            INTEGER PRIMARY KEY,
  bloque_id        INTEGER NOT NULL REFERENCES bloque,
  campania         TEXT    NOT NULL REFERENCES campania,
  condicion        TEXT    NOT NULL DEFAULT '' CHECK (condicion IN ('','Convencional','Orgánico')),   -- '' = no se sabe (histórico del BI)
  licenciatario_id INTEGER REFERENCES licenciatario,
  UNIQUE (bloque_id, campania, condicion)
);

CREATE TABLE programacion_tramo (                       -- una fila de la hoja Programacion (355). Un bloque_campania puede tener varios tramos
  tramo_id    INTEGER PRIMARY KEY,
  bc_id       INTEGER NOT NULL REFERENCES bloque_campania ON DELETE CASCADE,
  ha          REAL,
  plantas     INTEGER,
  toneladas   REAL NOT NULL,                            -- kg = toneladas × 1000
  poda_semana INTEGER CHECK (poda_semana BETWEEN 0 AND 52),   -- 0 = fila vacía del archivo (hoy 1: Qali Q2 26/27, 0 t)
  poda_fin    INTEGER CHECK (poda_fin BETWEEN 1 AND 52),
  licenciatario_origen TEXT,                            -- columna «Licenciatario» original (ej. NORTH BAY); no la usa el dashboard
  instalacion INTEGER CHECK (instalacion BETWEEN 1 AND 52),   -- «Instalación» = semana de instalación de un bloque nuevo (2, 42, 45…); en el archivo hoy llega en 29 de 355 filas
  sector         TEXT,                                  -- «Sector» de Programacion (hoy vacío en las 355 filas; activa el filtro Sector)
  transicion     INTEGER,                               -- «Transición»: semanas de formación propias del bloque; mandan sobre perfil.semanas_formacion (hoy vacío)
  inicio_cosecha INTEGER                                -- «Inicio Cosecha»: semana propia (1-52, o 17-69 como el Excel); manda sobre poda + formación (hoy vacío)
);

CREATE TABLE cosecha_semana (                           -- histórico del BI resumido por semana (una fila por bloque + campaña + sector + semana)
  bc_id   INTEGER NOT NULL REFERENCES bloque_campania ON DELETE CASCADE,
  sector  TEXT    NOT NULL DEFAULT '',
  semana  INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),      -- ISO; la 53 se acumula en la 52
  kg      REAL    NOT NULL,
  ha_productivas      REAL,                             -- ha del bloque + sector en esa campaña: solo en la fila de menor semana (no se duplican); se suman
  plantas_productivas INTEGER,                          -- ídem
  PRIMARY KEY (bc_id, sector, semana)
);

CREATE TABLE poda_real (                                -- new_historico_podas.parquet: una fila por poda; el dashboard usa solo serie = 'Real' (Presupuesto y Final se guardan por si se comparan)
  poda_id   INTEGER PRIMARY KEY,                        -- el orden del archivo
  bloque_id INTEGER NOT NULL REFERENCES bloque,         -- en QALI el módulo es Q<sector> (el «modulo» del archivo es un lote dentro del sector)
  campania  TEXT    NOT NULL REFERENCES campania,       -- 16.0 del archivo = 16/17
  serie     TEXT    NOT NULL,
  sector    TEXT    NOT NULL DEFAULT '',
  anio_poda INTEGER NOT NULL,
  sem_poda  INTEGER NOT NULL CHECK (sem_poda BETWEEN 1 AND 53)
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
  licenciatario_detallado TEXT NOT NULL DEFAULT '',     -- «Licenciatario_Detallado» (HORTIFRUT, OZ ACP, OZ UE, NORTH BAY, LIBRE): un breeder STD puede traer varios
  criterio   TEXT,
  aporte_licenciatario REAL,                            -- se guarda redondeado a 6 decimales (el archivo trae 0,4999999999999999)
  UNIQUE (campania, condicion, licenciatario_id, licenciatario_detallado)
);

CREATE TABLE wish_semana (
  wish_id INTEGER NOT NULL REFERENCES wish_list ON DELETE CASCADE,
  semana  INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  valor   REAL NOT NULL,
  PRIMARY KEY (wish_id, semana)
);

CREATE TABLE curva_ejecucion (                         -- hoja «Curvas en ejecución»: la curva REAL de un bloque en una campaña (reemplaza a perfil/curva_perfil en ese bloque)
  ce_id     INTEGER PRIMARY KEY,
  campania  TEXT    NOT NULL REFERENCES campania,       -- «Año 25» del archivo = 25/26
  bloque_id INTEGER NOT NULL REFERENCES bloque,         -- Módulo + Variedad (la hoja no trae fundo ni condición: se resuelve con Programacion)
  UNIQUE (campania, bloque_id)
);

CREATE TABLE curva_ejecucion_semana (
  ce_id  INTEGER NOT NULL REFERENCES curva_ejecucion ON DELETE CASCADE,
  semana INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  valor  REAL    NOT NULL,                              -- fracción de los kg del bloque en esa semana (la fila suma 1)
  PRIMARY KEY (ce_id, semana)
);

CREATE TABLE matriz_poda (                              -- Variedad × Semana de poda (12 × 25 = 300 filas)
  variedad_id INTEGER NOT NULL REFERENCES variedad,
  semana      INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  f_frio REAL NOT NULL, f_neutral REAL NOT NULL, f_caliente REAL NOT NULL,   -- lo que se USA (con ediciones)
  o_frio REAL NOT NULL, o_neutral REAL NOT NULL, o_caliente REAL NOT NULL,   -- lo que se subió (para marcar y restablecer)
  PRIMARY KEY (variedad_id, semana)
);

CREATE TABLE detalle_excel (                          -- Histórico Cosecha del F-PYA.001: una fila por empresa, módulo, variedad y campaña, en el orden de la hoja
  detalle_id INTEGER PRIMARY KEY,
  empresa    TEXT NOT NULL,                             -- ACP o QALI
  modulo     TEXT NOT NULL,                             -- tal como viene en el Excel ('13.1'); sin clave foránea: trae módulos y variedades que el presupuesto no tiene
  variedad   TEXT NOT NULL,
  campania   TEXT NOT NULL,                             -- '25/26'
  poda REAL, sem_camp REAL, condicion TEXT,             -- NULL = el Excel no lo trae
  kg REAL, t_ha REAL, kg_planta REAL
);

CREATE TABLE precio (                                   -- USD/kg por semana y condición; hoy únicos, no por campaña
  condicion TEXT NOT NULL CHECK (condicion IN ('Convencional','Orgánico')),
  semana    INTEGER NOT NULL CHECK (semana BETWEEN 1 AND 52),
  usd_kg    REAL CHECK (usd_kg BETWEEN 0 AND 100),      -- NULL = sin precio (nunca 0)
  PRIMARY KEY (condicion, semana)
);


-- ------------------------------------------------------------------ TRABAJO DE LA PERSONA Y CONTROL
CREATE TABLE escenario (                                -- los escenarios guardados, en el orden de la lista (state.scenarios)
  escenario_id TEXT PRIMARY KEY,                        -- el id de la página («s» + marca de tiempo); no cambia nunca
  orden        INTEGER NOT NULL,
  nombre       TEXT NOT NULL,
  color        TEXT,
  descripcion  TEXT NOT NULL DEFAULT '',
  creado       INTEGER,                                 -- milisegundos (createdAt / updatedAt de la página)
  actualizado  INTEGER,
  extra        TEXT                                     -- JSON con cualquier otro campo que traiga el escenario (no se pierde nada)
);

CREATE TABLE escenario_ajuste (                         -- un ajuste por bloque + campaña + condición (el rowKey del dashboard)
  escenario_id TEXT NOT NULL REFERENCES escenario ON DELETE CASCADE,
  clave        TEXT NOT NULL,                           -- rowKey: empresa|campaña|módulo|variedad|condición (clave natural, sin FK a los datos)
  poda_objetivo INTEGER CHECK (poda_objetivo BETWEEN 1 AND 53),   -- NULL = sin cambio (targetPrune)
  kg_planta_digitado REAL CHECK (kg_planta_digitado >= 0),         -- NULL = sin ajuste; manda tal cual (targetYield)
  extra        TEXT,                                    -- JSON con otros campos del ajuste, si los hubiera
  PRIMARY KEY (escenario_id, clave)
);

CREATE TABLE curva_propia (                             -- biblioteca de curvas propias (Matriz y Curvas), en el orden de la lista (state.curves)
  curva_id  INTEGER PRIMARY KEY,
  orden     INTEGER NOT NULL,
  empresa   TEXT NOT NULL DEFAULT '',                   -- '' = todas las empresas
  modulo    TEXT NOT NULL DEFAULT '',                   -- '' = todos los módulos
  variedad  TEXT NOT NULL,                              -- por nombre, sin FK a los datos (una recarga no la toca)
  modo      TEXT NOT NULL DEFAULT 'relative',           -- 'relative' = semanas desde la poda; otro valor = semana de campaña
  activa    INTEGER NOT NULL DEFAULT 1,                 -- la casilla de la biblioteca (enabled)
  extra     TEXT                                        -- JSON con cualquier otro campo de la curva
);

CREATE TABLE curva_propia_semana (
  curva_id INTEGER NOT NULL REFERENCES curva_propia ON DELETE CASCADE,
  orden    INTEGER NOT NULL,                            -- posición del punto en la curva (se guarda tal cual llegó, aunque una semana se repita)
  semana   INTEGER NOT NULL,                            -- relativa a la poda (-52 a 104) o de campaña (1 a 52), según `modo`
  valor    REAL NOT NULL,                               -- fracción (la curva suma 1)
  PRIMARY KEY (curva_id, orden)
);

CREATE TABLE tipo_anio (                                -- tipo de año por campaña; solo las que no son neutrales (matrizPoda.js: PODA_YEAR_BY_CAMPAIGN)
  campania TEXT PRIMARY KEY,
  tipo     INTEGER NOT NULL CHECK (tipo IN (0, 2))      -- 0 = año frío, 2 = año caliente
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
  huella   TEXT,                                        -- SHA-256 de los archivos de la carga (solo en la fila «sello» de cada carga: hoja = '*')
  cargado  TEXT NOT NULL DEFAULT (datetime('now'))
);


-- ------------------------------------------------------------------ ÍNDICES
CREATE INDEX ix_bc_campania     ON bloque_campania(campania, bloque_id);
CREATE INDEX ix_tramo_bc        ON programacion_tramo(bc_id);
CREATE INDEX ix_bloque_variedad ON bloque(variedad_id);
CREATE INDEX ix_poda_bloque     ON poda_real(bloque_id, campania);

-- ------------------------------------------------------------------ VISTAS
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
CREATE VIEW v_presupuesto_bloque AS
SELECT bc_id, SUM(ha) AS ha, SUM(plantas) AS plantas, SUM(toneladas) * 1000.0 AS kg,
       MAX(CASE WHEN rn = 1 THEN poda_semana END) AS poda_semana, COUNT(*) AS tramos
FROM (SELECT t.*, ROW_NUMBER() OVER (PARTITION BY bc_id ORDER BY toneladas DESC) AS rn FROM programacion_tramo t)
GROUP BY bc_id;
CREATE VIEW v_bloque AS
SELECT b.bloque_id, f.nombre AS fundo, m.nombre AS modulo, m.tipo AS tipo_modulo, v.nombre AS variedad, b.sector, b.siembra,
       EXISTS (SELECT 1 FROM bloque_campania bc JOIN programacion_tramo t ON t.bc_id = bc.bc_id WHERE bc.bloque_id = b.bloque_id) AS en_presupuesto
FROM bloque b JOIN modulo m ON m.modulo_id = b.modulo_id JOIN fundo f ON f.fundo_id = m.fundo_id JOIN variedad v ON v.variedad_id = b.variedad_id;
CREATE VIEW v_historico_bloque AS
SELECT bc.bloque_id, bc.campania, SUM(c.kg) AS kg, SUM(c.ha_productivas) AS ha, SUM(c.plantas_productivas) AS plantas
FROM cosecha_semana c JOIN bloque_campania bc ON bc.bc_id = c.bc_id
WHERE NOT EXISTS (SELECT 1 FROM bloque_campania p JOIN programacion_tramo t ON t.bc_id = p.bc_id WHERE p.campania = bc.campania)
GROUP BY bc.bloque_id, bc.campania;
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
CREATE VIEW v_control_ejecucion AS
SELECT e.ce_id, e.campania, m.nombre AS modulo, v.nombre AS variedad, SUM(s.valor) AS suma
FROM curva_ejecucion e JOIN bloque b ON b.bloque_id = e.bloque_id JOIN modulo m ON m.modulo_id = b.modulo_id JOIN variedad v ON v.variedad_id = b.variedad_id
JOIN curva_ejecucion_semana s ON s.ce_id = e.ce_id GROUP BY e.ce_id HAVING ABS(SUM(s.valor) - 1) > 0.001;
CREATE VIEW v_control_wish AS
SELECT w.wish_id, w.campania, w.condicion, w.licenciatario_detallado, SUM(s.valor) AS suma
FROM wish_list w JOIN wish_semana s ON s.wish_id = w.wish_id GROUP BY w.wish_id HAVING ABS(SUM(s.valor) - 1) > 0.001;
CREATE VIEW v_control_perfil AS
SELECT p.perfil_id, p.fundo_id, p.variedad_id, p.sem_poda,
       (SELECT SUM(curva) FROM curva_perfil c WHERE c.perfil_id = p.perfil_id) AS suma_curva,
       (p.semanas_formacion IS NULL OR p.semanas_cosecha IS NULL) AS sin_tiempos,
       NOT EXISTS (SELECT 1 FROM curva_perfil c WHERE c.perfil_id = p.perfil_id) AS sin_curva,
       (SELECT COUNT(*) FROM curva_perfil c WHERE c.perfil_id = p.perfil_id AND c.curva IS NULL) AS curvas_vacias
FROM perfil p;
