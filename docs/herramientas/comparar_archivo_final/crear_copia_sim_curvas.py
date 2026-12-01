# Crea UNA COPIA de «automatización del forecast.xlsx» para SIMULAR en el dashboard las curvas de ejecución de 26/27 del Excel de septiembre
# (hoja «Distribución Semanal», tabla «Distribución porcentual»). El original no se toca: se escribe un archivo nuevo en archivos/.
# Solo se reemplazan los % semanales (columnas D..BB = semanas 17..52 y 1..15) de las filas Año 26 de «Curvas en ejecución» que tienen curva nueva;
# los bloques que no están en el Excel de septiembre (grupos «Test Block») conservan la curva que tenían. No se cambia ninguna otra hoja.
# Los valores salen de docs/COMPARACION_CURVAS_EJECUCION_2026-10-19.xlsx, hoja «Nuevas en formato dashboard» (generada por comparar_curvas_ejecucion.py).
import os, re, sys, zipfile, warnings
import openpyxl
warnings.filterwarnings('ignore')
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
SRC = os.path.join(ROOT, 'archivos', os.environ.get('SIM_BASE', 'automatización del forecast.xlsx'))   # SIM_BASE: otra copia de partida (p. ej. la V4_andrea)
DST = os.path.join(ROOT, 'archivos', os.environ.get('SIM_DESTINO', 'automatización del forecast_SIM_curvas_sept.xlsx'))
CMP = os.path.join(ROOT, 'docs', 'COMPARACION_CURVAS_EJECUCION_2026-10-19.xlsx')
assert os.path.exists(SRC) and os.path.exists(CMP) and not os.path.exists(DST), 'el destino ya existe (no se sobrescribe)'

modn = lambda m: (str(m).rstrip('0').rstrip('.') if isinstance(m, float) else str(m)).strip()
nz = lambda s: re.sub(r'\s+', ' ', str(s or '').strip().lower())

# curvas nuevas: (módulo, variedad) -> 51 valores (semanas 17..52, 1..15)
nuevas = {}
for r in openpyxl.load_workbook(CMP, read_only=True, data_only=True)['Nuevas en formato dashboard'].iter_rows(min_row=2, values_only=True):
    if r[0] != 26 or r[1] is None: continue
    nuevas[(modn(r[1]), nz(r[2]))] = [float(x or 0) for x in r[3:54]]
print('curvas nuevas:', len(nuevas))

zin = zipfile.ZipFile(SRC)
parts = {n: zin.read(n) for n in zin.namelist()}
sst = parts['xl/sharedStrings.xml'].decode('utf-8')
strings = [re.sub(r'<[^>]+>', '', x) for x in re.findall(r'<si>(.*?)</si>', sst, re.S)]
s3 = parts['xl/worksheets/sheet3.xml'].decode('utf-8')
COLS = ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'] + ['A' + c for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] + ['B' + c for c in 'AB']
assert len(COLS) == 51 and COLS[-1] == 'BB'

def val(row, col, n):
    m = re.search(r'<c r="%s%d"([^>]*?)(?:/>|>(?:<v>(.*?)</v>)?</c>)' % (col, n), row)
    if not m: return None
    return strings[int(m.group(2))] if 't="s"' in m.group(1) else m.group(2)

cambiadas, iguales, sin_nueva = [], [], []
def fix(m):
    row = m.group(0); n = int(re.search(r'<row r="(\d+)"', row).group(1))
    if n == 1 or val(row, 'A', n) != '26': return row
    mod = val(row, 'B', n)
    try: mod = modn(round(float(mod), 6))   # 9.1999999999999993 -> 9.2
    except ValueError: mod = modn(mod)
    k = (mod, nz(val(row, 'C', n)))
    new = nuevas.get(k)
    if new is None: sin_nueva.append(k); return row
    for col, v in zip(COLS, new):
        row, c = re.subn(r'(<c r="%s%d"[^>]*>)<v>[^<]*</v>' % (col, n), lambda mm: mm.group(1) + '<v>%r</v>' % v, row)
        assert c == 1, (col, n)
    cambiadas.append(k); return row
s3 = re.sub(r'<row [^>]*>.*?</row>', fix, s3, flags=re.S)
parts['xl/worksheets/sheet3.xml'] = s3.encode('utf-8')
print('filas Año 26 reemplazadas:', len(cambiadas), '| sin curva nueva (conservan la actual):', sin_nueva)

with zipfile.ZipFile(DST, 'w', zipfile.ZIP_DEFLATED) as zo:
    for info in zin.infolist():
        zo.writestr(info.filename, parts[info.filename])
print('Creado', DST)
