"""
Lectura del BI de cosecha (BD/*.db o datos/*.db con la tabla `cosecha`) y del histórico de podas (.parquet), compartida por servidor.py (endpoints /api/bd/* y /api/podas) y
cargar_datos.py (que los lleva a datos/dashboard.db). Solo lee; no depende de openpyxl, y pyarrow se importa al leer el parquet (es opcional).
"""
import os
import sqlite3
import pathlib

# La tabla `cosecha` es el BI tal cual (un registro por día y válvula). Se arma con la regla que tenía el lector de archivo de la página, ya retirado (docs/archivados/historico_antiguo):
# campaña «25/26» desde el año de inicio, semana 53 = 52, kg sumados por semana, y hectáreas y plantas = la última medida de cada válvula, sumadas por bloque.
SQL_BASE = '''
SELECT rowid AS rid, printf('%02d/%02d', campana % 100, (campana + 1) % 100) AS camp, coalesce(trim(modulo), '') AS modulo, trim(variedad) AS variedad,
       coalesce(trim(sector), '') AS sector, CASE WHEN semana = 53 THEN 52 ELSE semana END AS semana, kg_total, turno, valvula, area, plantas
FROM cosecha
WHERE campana IS NOT NULL AND campana = CAST(campana AS INTEGER) AND variedad IS NOT NULL AND trim(variedad) <> '' AND semana IS NOT NULL AND kg_total IS NOT NULL'''
SQL_HIST = f'''
SELECT camp, modulo, variedad, sector, semana, SUM(kg_total) FROM ({SQL_BASE}) GROUP BY camp, modulo, variedad, sector, semana ORDER BY camp, modulo, variedad, sector, semana'''
# kg, hectáreas y plantas de cada campaña + módulo + variedad + sector (sin calcular t/ha ni kg/planta: eso lo hace SQL_PROD, y el cargador guarda ha y plantas tal cual)
SQL_PROD_BASE = f'''
WITH base AS MATERIALIZED ({SQL_BASE}),
ult_area AS (SELECT camp, modulo, variedad, sector, area FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY camp, modulo, variedad, sector, turno, valvula ORDER BY rid DESC) AS rn
             FROM base WHERE turno IS NOT NULL AND valvula IS NOT NULL AND area IS NOT NULL) WHERE rn = 1),
ult_pl AS (SELECT camp, modulo, variedad, sector, plantas FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY camp, modulo, variedad, sector, turno, valvula ORDER BY rid DESC) AS rn
           FROM base WHERE turno IS NOT NULL AND valvula IS NOT NULL AND plantas IS NOT NULL) WHERE rn = 1),
ha AS (SELECT camp, modulo, variedad, sector, SUM(area) AS ha FROM ult_area GROUP BY camp, modulo, variedad, sector),
pl AS (SELECT camp, modulo, variedad, sector, SUM(plantas) AS plantas FROM ult_pl GROUP BY camp, modulo, variedad, sector),
kg AS (SELECT camp, modulo, variedad, sector, SUM(kg_total) AS kg FROM base GROUP BY camp, modulo, variedad, sector)
SELECT kg.camp, kg.modulo, kg.variedad, kg.sector, kg.kg, ha.ha, pl.plantas
FROM kg LEFT JOIN ha USING (camp, modulo, variedad, sector) LEFT JOIN pl USING (camp, modulo, variedad, sector)
ORDER BY kg.camp, kg.modulo, kg.variedad, kg.sector'''
SQL_PROD = f'''
SELECT camp, modulo, variedad, sector, kg, CASE WHEN ha > 0 THEN kg / 1000.0 / ha END, CASE WHEN plantas > 0 THEN kg / plantas END FROM ({SQL_PROD_BASE})'''


def abrir(ruta):
    """Conexión de solo lectura (no crea ni modifica nada)."""
    return sqlite3.connect(pathlib.Path(ruta).resolve().as_uri() + '?mode=ro', uri=True, timeout=15)


def tablas(db):
    return {r[0] for r in db.execute("select name from sqlite_master where type in ('table','view')")}


def es_bi(ruta):
    """¿Es un .db del BI de cosecha (tabla `cosecha` con filas)?"""
    try:
        db = abrir(ruta)
        try:
            return 'cosecha' in tablas(db) and db.execute('select count(*) from cosecha').fetchone()[0] > 0
        finally:
            db.close()
    except sqlite3.Error:
        return False


def archivo_bi(carpeta, *otras):
    """El .db del BI de cosecha más reciente de la carpeta de bases y de las otras carpetas que se indiquen (hoy, datos/); None si no hay.
    `dashboard.db` (la base del propio programa) nunca cuenta como BI."""
    cand = []
    for d in (carpeta, *otras):
        if d and os.path.isdir(d):
            cand += [e.path for e in os.scandir(d) if e.is_file() and e.name.lower().endswith(('.db', '.sqlite', '.sqlite3')) and e.name.lower() != 'dashboard.db' and es_bi(e.path)]
    return max(cand, key=os.path.getmtime) if cand else None


def archivo_podas(carpeta, archivos, *otras):
    """El .parquet de podas más reciente (nombre con «podas») en la carpeta de bases, en archivos/ o en las otras carpetas que se indiquen (hoy, datos/); None si no hay."""
    cand = []
    for d in (carpeta, archivos, *otras):
        if d and os.path.isdir(d):
            cand += [e.path for e in os.scandir(d) if e.is_file() and e.name.lower().endswith('.parquet') and 'podas' in e.name.lower()]
    return max(cand, key=os.path.getmtime) if cand else None


def leer_podas_parquet(ruta):
    """Todas las filas del parquet de podas como diccionarios (serie, fundo, campania, sector, modulo, variedad, anio_poda, sem_poda). Necesita pyarrow."""
    import pyarrow.parquet as pq  # opcional: sin pyarrow el servidor funciona igual y el Gantt no muestra la poda real
    return pq.read_table(ruta).to_pylist()


def poda_normalizada(f):
    """Una fila del parquet en la forma del dashboard, o None si le falta un dato: {serie, fundo, campania 'AA/BB', modulo, sector, variedad, anio, semana}.
    En el presupuesto los bloques de QALI se llaman Q1…Q5 (por sector); el «modulo» 1/2 del histórico es un lote dentro del sector."""
    import math

    def _num_ok(v):
        if v is None or isinstance(v, bool):
            return None
        if isinstance(v, (int, float)):
            return v if math.isfinite(v) else None
        try:
            n = float(str(v).strip())
            return n if math.isfinite(n) else None
        except ValueError:
            return None

    def _fmt_id(v):
        if v is None or isinstance(v, bool):
            return None
        if isinstance(v, (int, float)):
            return '%g' % v if math.isfinite(v) else None
        txt = str(v).strip()
        return txt if txt and txt.lower() not in ('nan', 'inf', '-inf', 'none') else None

    camp = _num_ok(f.get('campania'))
    sem = _num_ok(f.get('sem_poda'))
    anio = _num_ok(f.get('anio_poda'))
    mod_txt = _fmt_id(f.get('modulo'))
    var = str(f.get('variedad') or '').strip()
    if None in (camp, sem, anio, mod_txt) or not var or var.lower() == 'nan':
        return None
    c = int(camp)
    fundo = str(f.get('fundo') or '').strip()
    sec_txt = _fmt_id(f.get('sector'))
    return {'serie': str(f.get('serie') or '').strip().capitalize(), 'fundo': fundo, 'campania': f'{c % 100:02d}/{(c + 1) % 100:02d}',
            'modulo': f'Q{sec_txt}' if fundo.upper() == 'QALI' and sec_txt is not None else mod_txt,
            'sector': '' if sec_txt is None else sec_txt, 'variedad': var, 'anio': int(anio), 'semana': int(sem)}


def leer_bi(ruta):
    """(filas semanales (campaña, módulo, variedad, sector, semana, kg), kg + ha + plantas por campaña + módulo + variedad + sector) del BI de cosecha."""
    db = abrir(ruta)
    try:
        return db.execute(SQL_HIST).fetchall(), db.execute(SQL_PROD_BASE).fetchall()
    finally:
        db.close()


def leer_podas(ruta):
    """(las filas del parquet en la forma del dashboard (poda_normalizada), cuántas se descartaron por traer un dato vacío)."""
    crudas = leer_podas_parquet(ruta)
    filas = [p for p in map(poda_normalizada, crudas) if p]
    return filas, len(crudas) - len(filas)
