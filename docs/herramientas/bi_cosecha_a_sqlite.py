"""
Carga el histórico de cosecha del BI (BI_Cosecha4.xlsx: un registro por día y válvula) en una base SQLite con UNA sola tabla, `cosecha`.
Solo cosecha: nada del presupuesto (el presupuesto lo toma la página desde el navegador). El archivo de origen solo se LEE.

La tabla repite las 13 columnas del BI, sin transformarlas (la fecha va en texto ISO y el módulo y el sector como texto):
  campana (año en que empieza la campaña: 2025 = 25/26), fecha, semana (ISO), sector, modulo, turno, valvula, variedad,
  kg_total, area, plantas, semcal, semana_cosecha
Los registros quedan en el mismo orden del archivo (rowid): la página usa «la última medida de cada válvula» para hectáreas y plantas.

Uso (desde la carpeta del proyecto):
  python docs/herramientas/bi_cosecha_a_sqlite.py
  python docs/herramientas/bi_cosecha_a_sqlite.py --xlsx "G:/.../Histórico de Cosecha/BI_Cosecha4.xlsx" --db BD/BI_Cosecha4.db
"""
import argparse
import datetime as dt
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
ORIGEN = 'G:/Unidades compartidas/Compartido Proyecciones/3.- Arándano/Histórico de Cosecha/BI_Cosecha4.xlsx'

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--xlsx', default=ORIGEN)
ap.add_argument('--db', default=os.path.join(RAIZ, 'BD', 'BI_Cosecha4.db'))
a = ap.parse_args()
if not os.path.exists(a.xlsx):
    sys.exit(f'No encuentro {a.xlsx}: indícalo con --xlsx.')
if os.path.abspath(a.db) == os.path.abspath(a.xlsx):
    sys.exit('La base no puede ser el archivo de origen.')

t0 = time.time()
wb = openpyxl.load_workbook(a.xlsx, read_only=True, data_only=True)
it = wb.worksheets[0].iter_rows(values_only=True)
head = [str(h).strip() for h in next(it)]
if len(head) < 13:
    sys.exit(f'Se esperaban 13 columnas del BI y el archivo trae {len(head)}: {head}')


def txt(v):
    """Módulo y sector como texto: 9.1 → '9.1' y 1.0 → '1' (en el archivo pueden venir como número)."""
    if v is None:
        return None
    if isinstance(v, float):
        return str(int(v)) if v == int(v) else repr(v)
    s = str(v).strip()
    return s or None


filas = []
excluidas = {}   # campaña no entera → [registros, kg]
for r in it:
    if r[0] is None:
        continue
    # El BI trae, además de la cosecha real (campañas 2016, 2017… 2026), el presupuesto y la proyección como «campañas» con decimales (2025.3, 2025.6):
    # no son cosecha, y al leerlas como año chocarían con la campaña 25/26. No se cargan.
    if isinstance(r[0], float) and r[0] != int(r[0]):
        e = excluidas.setdefault(r[0], [0, 0.0])
        e[0] += 1
        e[1] += float(r[8] or 0)
        continue
    f = r[1]
    filas.append((int(r[0]), f.date().isoformat() if hasattr(f, 'date') else (str(f)[:10] if f is not None else None), r[2], txt(r[3]), txt(r[4]), r[5], r[6], txt(r[7]),
                  r[8], r[9], r[10], r[11], r[12]))
t_lectura = time.time() - t0

if os.path.exists(a.db):
    os.remove(a.db)
db = sqlite3.connect(a.db)
db.execute('''CREATE TABLE cosecha (
  campana        INTEGER,   -- año en que empieza la campaña (2025 = campaña 25/26)
  fecha          TEXT,      -- AAAA-MM-DD
  semana         INTEGER,   -- semana ISO (la 53 se junta con la 52 al leerla la página)
  sector         TEXT,
  modulo         TEXT,
  turno          INTEGER,
  valvula        INTEGER,
  variedad       TEXT,
  kg_total       REAL,
  area           REAL,      -- ha de la válvula
  plantas        INTEGER,   -- plantas de la válvula
  semcal         INTEGER,
  semana_cosecha INTEGER    -- semana relativa a la poda de esa válvula
)''')
db.executemany('INSERT INTO cosecha VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', filas)
db.commit()

q1 = lambda s: db.execute(s).fetchone()[0]
n = q1('SELECT count(*) FROM cosecha')
kg_xlsx = sum(float(r[8] or 0) for r in filas)
solo_enteras = db.execute('SELECT count(*) FROM cosecha WHERE campana <> CAST(campana AS INTEGER)').fetchone()[0] == 0
kg_db = q1('SELECT sum(kg_total) FROM cosecha')
tablas = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")]
controles = [
    ('Filas del archivo = filas de la tabla', n == len(filas), f'{n:,}'),
    ('Kg del archivo = kg de la tabla', abs(kg_xlsx - kg_db) < 0.5, f'{kg_db:,.0f} kg'),
    ('Una sola tabla, `cosecha`', tablas == ['cosecha'], str(tablas)),
    ('Solo cosecha real: ninguna «campaña» con decimales', solo_enteras, f'{sum(v[0] for v in excluidas.values()):,} registros de presupuesto/proyección sin cargar'),
    ('Integridad de la base', q1('PRAGMA integrity_check') == 'ok', ''),
]
camps = db.execute('SELECT campana, count(*), round(sum(kg_total)) FROM cosecha GROUP BY campana ORDER BY campana').fetchall()
fechas = db.execute('SELECT min(fecha), max(fecha) FROM cosecha').fetchone()
nulos = {c: q1(f'SELECT count(*) FROM cosecha WHERE {c} IS NULL') for c in ('fecha', 'semana', 'modulo', 'variedad', 'kg_total')}
db.close()

print(f'Origen: {a.xlsx}\nBase  : {a.db} ({os.path.getsize(a.db) / 1048576:.1f} MB)\nLeer el xlsx: {t_lectura:.0f} s; todo: {time.time() - t0:.0f} s')
print(f'Columnas del BI: {head}')
print(f'Fechas: {fechas[0]} a {fechas[1]}')
print('Registros y kg por campaña:')
for c, k, kg in camps:
    print(f'  {int(c)}/{(int(c) + 1) % 100:02d}: {k:>7,} registros - {kg:>12,.0f} kg')
for c, (k, kg) in sorted(excluidas.items()):
    print(f'NO cargada (presupuesto/proyección del BI): «campaña» {c}: {k:,} registros - {kg:,.0f} kg')
print('Celdas vacías en columnas clave:', nulos)
print('\nControles:')
for nom, ok, d in controles:
    print(f'  [{"OK " if ok else "FALLA"}] {nom}' + (f' — {d}' if d else ''))
sys.exit(0 if all(ok for _, ok, _ in controles) else 1)
