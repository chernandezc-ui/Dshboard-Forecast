# Crea UNA COPIA que reproduce en el dashboard la «Proyección Mensual Cosecha Global» de septiembre (Excel 8.-, 18.727 t) para 26/27:
# parte de `automatización del forecast_SIM_curvas_sept.xlsx` (que ya trae las curvas de ejecución de septiembre; crear_copia_sim_curvas.py) y
# además ajusta los kg/planta de las filas «Año 26» de Programacion para que los kg de cada bloque sean los de septiembre
# (tabla de turnos de «Distribución Semanal», filas 10-300: columna Kg; ACP por módulo+variedad, QALI por sector+variedad).
# Plantas, hectáreas, condición y poda no se tocan; los bloques que septiembre no trae (grupos «Test Block») conservan su kg.
# No se sobrescribe nada: ni el original ni la copia de curvas.
import glob, os, re, zipfile, warnings
import openpyxl
warnings.filterwarnings('ignore')
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
ARCH = os.path.join(ROOT, 'archivos')
SRC = os.path.join(ARCH, os.environ.get('SIM_SRC', 'automatización del forecast_SIM_curvas_sept.xlsx'))   # copia con las curvas de septiembre (crear_copia_sim_curvas.py)
DST = os.path.join(ARCH, os.environ.get('SIM_DESTINO', 'automatización del forecast_SIM_sept_completa.xlsx'))
SEPT = glob.glob(os.path.join(ARCH, '8.- F-PYA*'))[0]
assert os.path.exists(SRC) and not os.path.exists(DST), 'falta la copia de curvas o el destino ya existe (no se sobrescribe)'

num = lambda v: float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else 0.0
modn = lambda m: (str(m).rstrip('0').rstrip('.') if isinstance(m, float) else str(m)).strip()
nz = lambda s: re.sub(r'\s+', ' ', str(s or '').strip().lower())

# kg de septiembre por bloque
wb = openpyxl.load_workbook(SEPT, read_only=True, data_only=True)
ws = wb[[s for s in wb.sheetnames if s.startswith('Distribuci')][0]]
rows = list(ws.iter_rows(min_row=1, max_row=302, max_col=12, values_only=True))
sept, fundo = {}, 'ACP'
for i in range(9, 301):
    r = rows[i]
    if r[1] == 'Acumulado ACP': fundo = 'QALI'; continue
    if not isinstance(r[3], (int, float)) or r[4] is None: continue
    k = (fundo, str(r[1]).strip() if fundo == 'QALI' else modn(r[2]), nz(r[4]))
    sept[k] = sept.get(k, 0.0) + num(r[8])
print('bloques de septiembre:', len(sept), '| kg', round(sum(sept.values())))

zin = zipfile.ZipFile(SRC)
parts = {n: zin.read(n) for n in zin.namelist()}
strings = [re.sub(r'<[^>]+>', '', x) for x in re.findall(r'<si>(.*?)</si>', parts['xl/sharedStrings.xml'].decode('utf-8'), re.S)]
s4 = parts['xl/worksheets/sheet4.xml'].decode('utf-8')

def cell(r, col, n):
    m = re.search(r'<c r="%s%d"([^>]*?)(?:/>|>(.*?)</c>)' % (col, n), r, re.S)
    if not m: return None
    v = re.search(r'<v>(.*?)</v>', m.group(2) or '')
    if not v: return None
    return strings[int(v.group(1))] if 't="s"' in m.group(1) else v.group(1)

def set_v(r, col, n, new):
    pat = re.compile(r'(<c r="%s%d"[^>]*>(?:<f[^>]*/>|<f[^>]*>[^<]*</f>)?<v>)([^<]*)(</v>)' % (col, n), re.S)
    assert pat.search(r), (col, n)
    return pat.sub(lambda m: m.group(1) + repr(float(new)) + m.group(3), r, count=1)

# 1) kg actuales del dashboard por bloque (suma de sus filas)
blocks = {}
for r in re.findall(r'<row [^>]*>.*?</row>', s4, re.S):
    n = int(re.search(r'<row r="(\d+)"', r).group(1))
    if n == 1 or cell(r, 'A', n) != '26': continue
    fu = 'QALI' if (cell(r, 'B', n) or '').upper() == 'QALI' else 'ACP'
    mod = cell(r, 'C', n); mod = modn(round(float(mod), 6)) if re.fullmatch(r'[\d.]+', mod) else mod
    key = (fu, mod, nz(cell(r, 'D', n)))
    blocks.setdefault(key, []).append((n, r))
cur = {k: sum(float(cell(r, 'I', n) or 0) * 1000 for n, r in v) for k, v in blocks.items()}

# 1b) las líneas sueltas de septiembre que el dashboard no tiene (Test Block, Incubadora, Mega…) van a sus 2 grupos: módulo 10 -> «10 Test Block», el resto -> «I+D Test Block»
resto = {k: v for k, v in sept.items() if k[0] == 'ACP' and k not in blocks}
sept[('ACP', '10', 'test block')] = sum(v for k, v in resto.items() if k[1] == '10')
sept[('ACP', 'I+D', 'test block')] = sum(v for k, v in resto.items() if k[1] != '10')
print('líneas sueltas de septiembre pasadas a los grupos Test Block:', len(resto), '| M10', round(sept[('ACP', '10', 'test block')]), 'kg | I+D', round(sept[('ACP', 'I+D', 'test block')]), 'kg')

# 2) escalar kg/planta, t y t/ha de cada fila del bloque por sept/actual
log, sin = [], []
def fix(m):
    r = m.group(0); n = int(re.search(r'<row r="(\d+)"', r).group(1))
    if n == 1 or cell(r, 'A', n) != '26': return r
    fu = 'QALI' if (cell(r, 'B', n) or '').upper() == 'QALI' else 'ACP'
    mod = cell(r, 'C', n); mod = modn(round(float(mod), 6)) if re.fullmatch(r'[\d.]+', mod) else mod
    key = (fu, mod, nz(cell(r, 'D', n)))
    if key not in sept or cur[key] <= 0:
        sin.append(key); return r
    f = sept[key] / cur[key]
    for col in ('G', 'I', 'J'):
        r = set_v(r, col, n, float(cell(r, col, n) or 0) * f)
    log.append((key, cur[key], sept[key]))
    return r
s4 = re.sub(r'<row [^>]*>.*?</row>', fix, s4, flags=re.S)
parts['xl/worksheets/sheet4.xml'] = s4.encode('utf-8')
print('bloques ajustados:', len(set(k for k, _, _ in log)), '| sin cambio (no están en septiembre):', sorted(set(sin)))

with zipfile.ZipFile(DST, 'w', zipfile.ZIP_DEFLATED) as zo:
    for info in zin.infolist():
        zo.writestr(info.filename, parts[info.filename])
print('Creado', DST)
