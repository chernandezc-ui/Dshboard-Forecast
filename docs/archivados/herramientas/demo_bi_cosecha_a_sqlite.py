"""
Demostración: carga el histórico de cosecha del BI (BI_Cosecha2.xlsx, un registro por día y válvula) en SQLite y responde preguntas con SQL.
Es una MUESTRA aparte: no toca la aplicación ni el archivo de origen (solo lo lee).

La base tiene dos capas:
  - cosecha_dia: el BI tal cual, un registro por día y válvula (168.270 filas).
  - el modelo del esquema v3 (docs/BOSQUEJO_SQLITE_v3_estandar.sql): fundo, modulo, variedad, bloque, bloque_campania y cosecha_semana
    (resumen semanal, con la misma regla de resumen_historico.py y de buildHistoryFromLedgerRows en app.js: semana ISO 53 -> 52 y
    hectáreas/plantas = última medida de cada válvula, sumadas por bloque).
El BI no trae Empresa, Condición ni Licenciatario: se asume ACP y la condición queda desconocida ('').

Uso (desde la carpeta del proyecto):
  python docs/herramientas/demo_bi_cosecha_a_sqlite.py --db demo_bi.db --json demo_bi.json
"""
import argparse
import collections
import json
import os
import sqlite3
import sys
import time
import warnings

import openpyxl

warnings.filterwarnings('ignore')
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--xlsx', default=os.path.join(RAIZ, 'archivos', 'BI_Cosecha2.xlsx'))
ap.add_argument('--ddl', default=os.path.join(RAIZ, 'docs', 'BOSQUEJO_SQLITE_v3_estandar.sql'))
ap.add_argument('--db', default=os.path.join(AQUI, 'demo_bi.db'))
ap.add_argument('--json', default=None, help='guarda aquí los resultados de la demostración')
a = ap.parse_args()

T0 = time.time()
lap = lambda: round(time.time() - T0, 1)

# ------------------------------------------------------------------ lectura del BI (streaming)
wb = openpyxl.load_workbook(a.xlsx, read_only=True, data_only=True)
it = wb.worksheets[0].iter_rows(values_only=True)
head = [str(h).strip() for h in next(it)]
raw = []
for r in it:
    if r[0] is None:
        continue
    raw.append(r)
t_lectura = lap()
print(f'Leídas {len(raw):,} filas del BI en {t_lectura} s')

# ------------------------------------------------------------------ base
if os.path.exists(a.db):
    os.remove(a.db)
db = sqlite3.connect(a.db)
db.executescript(open(a.ddl, encoding='utf-8').read())
db.execute('''create table cosecha_dia (                    -- el BI tal cual: un registro por día y válvula
  fecha TEXT, campania_anio INTEGER, semana INTEGER, sector TEXT, modulo TEXT, turno INTEGER, valvula INTEGER, variedad TEXT,
  kg REAL, area REAL, plantas INTEGER, semcal INTEGER, semana_cosecha INTEGER)''')
camp_txt = lambda y: f'{int(y) % 100:02d}/{(int(y) + 1) % 100:02d}'
import re
clave = lambda s: re.sub(r'[^a-z0-9]', '', str(s).lower())


def txt(v):
    if v is None:
        return ''
    if isinstance(v, float):
        return str(int(v)) if v == int(v) else repr(v)
    return str(v).strip()


db.executemany('insert into cosecha_dia values(?,?,?,?,?,?,?,?,?,?,?,?,?)',
               [((r[1].date().isoformat() if hasattr(r[1], 'date') else str(r[1])[:10]), r[0], r[2], txt(r[3]), txt(r[4]), r[5], r[6], txt(r[7]), r[8], r[9], r[10], r[11], r[12]) for r in raw])
db.execute('create index ix_dia_camp on cosecha_dia(campania_anio, semana)')
db.execute('create index ix_dia_fecha on cosecha_dia(fecha)')
t_raw = lap()

# modelo normalizado
db.execute("insert into fundo(nombre) values('ACP')")
cache = {}


def one(sql, args, ins):
    k = (sql, args)
    if k not in cache:
        r = db.execute(sql, args).fetchone()
        cache[k] = r[0] if r else db.execute(ins[0], ins[1]).lastrowid
    return cache[k]


def bloque(mod, var):
    t = 'vivero' if mod.lower() in ('vivero', 'test block', 'incubadora') else 'produccion'
    mid = one('select modulo_id from modulo where fundo_id=1 and nombre=?', (mod,), ('insert into modulo(fundo_id,nombre,tipo) values(1,?,?)', (mod, t)))
    c = clave(var)
    vid = one('select variedad_id from variedad where clave=?', (c,), ('insert into variedad(nombre,clave) values(?,?)', (var, c)))
    return one('select bloque_id from bloque where modulo_id=? and variedad_id=?', (mid, vid), ('insert into bloque(modulo_id,variedad_id) values(?,?)', (mid, vid)))


def bc(bid, camp):
    db.execute('insert or ignore into campania(campania,anio_inicio) values(?,?)', (camp, 2000 + int(camp[:2])))
    return one('select bc_id from bloque_campania where bloque_id=? and campania=? and condicion=?', (bid, camp, ''),
               ('insert into bloque_campania(bloque_id,campania,condicion) values(?,?,?)', (bid, camp, '')))


weekly = collections.defaultdict(float)
valve = {}
for r in raw:
    camp, sem, sec, mod, turno, vl, var, kg, area, pl = camp_txt(r[0]), r[2], txt(r[3]), txt(r[4]), r[5], r[6], txt(r[7]), r[8], r[9], r[10]
    if sem is None or kg is None:
        continue
    week = 52 if int(sem) == 53 else int(sem)
    weekly[(camp, mod, var, sec, week)] += float(kg)
    if turno is not None and vl is not None:
        v = valve.setdefault((camp, mod, var, sec, turno, vl), [None, None])
        if area is not None:
            v[0] = float(area)
        if pl is not None:
            v[1] = float(pl)
blk = collections.defaultdict(lambda: [0.0, 0.0])
for (camp, mod, var, sec, turno, vl), (ha, pl) in valve.items():
    g = blk[(camp, mod, var, sec)]
    g[0] += ha or 0
    g[1] += pl or 0
filas = []
for (camp, mod, var, sec, week), kg in weekly.items():
    ha, pl = blk[(camp, mod, var, sec)]
    filas.append((bc(bloque(mod, var), camp), sec, week, round(kg, 3), round(ha, 4) if ha else None, round(pl) if pl else None))
# una misma clave bloque + sector + semana puede venir de dos escrituras de la variedad (BILOXI / Biloxi): se suman
agg = {}
for b_, s_, w_, kg, ha, pl in filas:
    k = (b_, s_, w_)
    if k in agg:
        agg[k][0] += kg
        agg[k][1] = max(agg[k][1] or 0, ha or 0) or None
        agg[k][2] = max(agg[k][2] or 0, pl or 0) or None
    else:
        agg[k] = [kg, ha, pl]
db.executemany('insert into cosecha_semana values(?,?,?,?,?,?)', [(k[0], k[1], k[2], *v) for k, v in agg.items()])
db.execute("insert into carga(archivo,hoja,tabla,filas) values(?,?,?,?)", (os.path.basename(a.xlsx), 'Sheet1', 'cosecha_dia', len(raw)))
db.execute("insert into carga(archivo,hoja,tabla,filas) values(?,?,?,?)", (os.path.basename(a.xlsx), 'Sheet1', 'cosecha_semana', len(agg)))
db.commit()
t_modelo = lap()
print(f'Base armada en {t_modelo} s (cosecha_dia {len(raw):,}; cosecha_semana {len(agg):,})')

# ------------------------------------------------------------------ controles
q = lambda s, *p: db.execute(s, p).fetchall()
kg_bi = sum(float(r[8] or 0) for r in raw)
kg_dia = q1 = db.execute('select sum(kg) from cosecha_dia').fetchone()[0]
kg_sem = db.execute('select sum(kg) from cosecha_semana').fetchone()[0]
controles = [
    ('Filas del BI = filas de cosecha_dia', len(raw) == db.execute('select count(*) from cosecha_dia').fetchone()[0], f'{len(raw):,}'),
    ('Kg del BI = kg de cosecha_dia', abs(kg_bi - kg_dia) < 0.5, f'{kg_dia:,.0f} kg'),
    ('Kg de cosecha_dia = kg del resumen semanal', abs(kg_dia - kg_sem) < 0.5, f'{kg_sem:,.0f} kg (diferencia {kg_dia - kg_sem:.3f})'),
    ('Integridad de la base', db.execute('pragma integrity_check').fetchone()[0] == 'ok' and not db.execute('pragma foreign_key_check').fetchall(), ''),
]
print('\nControles:')
for n, ok, d in controles:
    print(f'  [{"OK " if ok else "FALLA"}] {n} — {d}')

# ------------------------------------------------------------------ preguntas con SQL
SEMC = "CASE WHEN c.semana >= 17 THEN c.semana - 16 ELSE c.semana + 36 END"   # semana de la campaña: 1 = semana 17, 52 = semana 16 del año siguiente
PREGUNTAS = [
    {'id': 'kg_campania', 'titulo': '¿Cuántos kg se cosecharon en cada campaña?', 'tipo': 'barras',
     'sql': """SELECT bc.campania, ROUND(SUM(c.kg)) AS kg
FROM cosecha_semana c JOIN bloque_campania bc USING (bc_id)
GROUP BY bc.campania ORDER BY bc.campania"""},
    {'id': 'top_variedades', 'titulo': '¿Qué variedades pesaron más en la campaña 24/25?', 'tipo': 'tabla',
     'sql': """SELECT v.nombre AS variedad, ROUND(SUM(c.kg)) AS kg,
       ROUND(100.0 * SUM(c.kg) / SUM(SUM(c.kg)) OVER (), 1) AS pct
FROM cosecha_semana c JOIN bloque_campania bc USING (bc_id)
JOIN bloque b USING (bloque_id) JOIN variedad v USING (variedad_id)
WHERE bc.campania = '24/25'
GROUP BY v.nombre ORDER BY kg DESC LIMIT 10"""},
    {'id': 'kg_planta_modulo', 'titulo': '¿Qué módulos rindieron más kg por planta en 24/25?', 'tipo': 'tabla',
     'sql': """WITH s AS (                      -- kg y plantas por bloque + sector (las plantas se repiten cada semana: se toma el máximo)
  SELECT bc_id, sector, SUM(kg) AS kg, MAX(plantas_productivas) AS plantas
  FROM cosecha_semana GROUP BY bc_id, sector)
SELECT m.nombre AS modulo, ROUND(SUM(s.kg)) AS kg, SUM(s.plantas) AS plantas,
       ROUND(SUM(s.kg) / SUM(s.plantas), 2) AS kg_por_planta
FROM s JOIN bloque_campania bc USING (bc_id) JOIN bloque b USING (bloque_id) JOIN modulo m USING (modulo_id)
WHERE bc.campania = '24/25' AND m.tipo = 'produccion'
GROUP BY m.nombre HAVING SUM(s.plantas) > 0
ORDER BY kg_por_planta DESC LIMIT 10"""},
    {'id': 'avance', 'titulo': '¿Qué % de la campaña llevábamos cosechado en cada semana? (24/25, 23/24 y 22/23)', 'tipo': 'lineas',
     'sql': f"""WITH w AS (
  SELECT bc.campania, {SEMC} AS sem, SUM(c.kg) AS kg
  FROM cosecha_semana c JOIN bloque_campania bc USING (bc_id)
  WHERE bc.campania IN ('22/23', '23/24', '24/25') GROUP BY 1, 2)
SELECT campania, sem,
       ROUND(100.0 * SUM(kg) OVER (PARTITION BY campania ORDER BY sem)
                   / SUM(kg) OVER (PARTITION BY campania), 1) AS pct_acumulado
FROM w ORDER BY campania, sem"""},
    {'id': 'dias_pico', 'titulo': '¿Cuáles fueron los 8 días de mayor cosecha de 24/25? (sobre el BI diario)', 'tipo': 'tabla',
     'sql': """SELECT fecha, ROUND(SUM(kg)) AS kg, COUNT(DISTINCT modulo) AS modulos, COUNT(DISTINCT valvula || '-' || turno) AS valvulas
FROM cosecha_dia WHERE campania_anio = 2024
GROUP BY fecha ORDER BY kg DESC LIMIT 8"""},
    {'id': 'semana_pico', 'titulo': '¿En qué semana de la campaña se concentra la cosecha? (kg por semana, 24/25)', 'tipo': 'barras',
     'sql': f"""SELECT {SEMC} AS sem_campania, ROUND(SUM(c.kg)) AS kg
FROM cosecha_semana c JOIN bloque_campania bc USING (bc_id)
WHERE bc.campania = '24/25' GROUP BY 1 ORDER BY 1"""},
]
for p in PREGUNTAS:
    t = time.time()
    cur = db.execute(p['sql'])
    p['cols'] = [d[0] for d in cur.description]
    p['filas'] = [list(r) for r in cur.fetchall()]
    p['ms'] = round((time.time() - t) * 1000, 1)
    print(f"  {p['ms']:7.1f} ms · {p['titulo']} → {len(p['filas'])} filas")

# datos para el explorador de la página (campaña × variedad × semana de campaña)
ex = [list(r) for r in db.execute(f"""SELECT bc.campania, v.nombre, {SEMC} AS sem, ROUND(SUM(c.kg)) AS kg
  FROM cosecha_semana c JOIN bloque_campania bc USING (bc_id) JOIN bloque b USING (bloque_id) JOIN variedad v USING (variedad_id)
  GROUP BY 1, 2, 3""")]
resumen = {
    'archivo': os.path.basename(a.xlsx), 'tam_xlsx_mb': round(os.path.getsize(a.xlsx) / 1048576, 1), 'filas_bi': len(raw), 'columnas_bi': head,
    'filas_semana': len(agg), 'kg_total': round(kg_dia), 'tam_db_mb': None, 'campanias': [r[0] for r in q('select campania from campania order by 1')],
    'n': {t: db.execute(f'select count(*) from {t}').fetchone()[0] for t in ('modulo', 'variedad', 'bloque', 'bloque_campania', 'cosecha_semana', 'cosecha_dia')},
    'fechas': q('select min(fecha), max(fecha) from cosecha_dia')[0], 't_lectura': t_lectura, 't_raw': round(t_raw - t_lectura, 1), 't_modelo': round(t_modelo - t_raw, 1),
}
db.close()
resumen['tam_db_mb'] = round(os.path.getsize(a.db) / 1048576, 1)
print(f"\nBase: {a.db} ({resumen['tam_db_mb']} MB) · fechas {resumen['fechas']}")
if a.json:
    json.dump({'resumen': resumen, 'controles': [{'n': n, 'ok': ok, 'd': d} for n, ok, d in controles], 'preguntas': PREGUNTAS, 'explorador': ex}, open(a.json, 'w', encoding='utf-8'), ensure_ascii=False)
sys.exit(0 if all(ok for _, ok, _ in controles) else 1)
