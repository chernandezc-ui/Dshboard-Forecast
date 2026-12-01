# Crea UNA COPIA que deja la curva de QALI en 27/28 IGUAL a la del archivo final F-PYA.001 (V4): sus 7 curvas por sector y variedad
# («Distribución Semanal», tabla «Distribución porcentual», filas 384-390; valores pegados, el final no trae poda ni formación de QALI)
# se agregan como filas «Año 27» de la hoja «Curvas en ejecución» (el dashboard reparte con ellas los kg del bloque; no usa Tiempos).
# Parte de `automatización del forecast_V4_andrea_sept.xlsx` (o de la copia que indique QALI_BASE) y no sobrescribe nada.
import glob, os, re, zipfile, warnings
import openpyxl
warnings.filterwarnings('ignore')
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
ARCH = os.path.join(ROOT, 'archivos')
SRC = os.path.join(ARCH, os.environ.get('QALI_BASE', 'automatización del forecast_V4_andrea_sept.xlsx'))
DST = os.path.join(ARCH, os.environ.get('QALI_DESTINO', 'automatización del forecast_V4_andrea_sept_qali.xlsx'))
FINAL = glob.glob(os.path.join(ARCH, '1.- F-PYA*'))[0]
assert os.path.exists(SRC) and not os.path.exists(DST), 'falta la copia de partida o el destino ya existe (no se sobrescribe)'
nz = lambda s: re.sub(r'\s+', ' ', str(s or '').strip().lower())
cal = lambda w: w - 52 if w > 52 else w

# 1) curvas de QALI del final (solo lectura)
ws = openpyxl.load_workbook(FINAL, read_only=True, data_only=True)
ws = ws[[s for s in openpyxl.load_workbook(FINAL, read_only=True).sheetnames if s.startswith('Distribuci')][0]]
rows = list(ws.iter_rows(min_row=1, max_row=683, max_col=64, values_only=True))
hdr = rows[8]
cols = [(j, cal(int(hdr[j]))) for j in range(9, len(hdr)) if isinstance(hdr[j], (int, float))]
assert cols[0][1] == 16 and cols[-1][1] == 15 and len(cols) == 52
final = {}
for i in range(380, 395):
    r = rows[i]
    if r[7] and r[8] and str(r[7]).strip().upper() in ('Q1', 'Q2', 'Q3', 'Q4', 'Q5') and len(str(r[7])) == 2:
        pct = [0.0] * 52
        for j, w in cols: pct[w - 1] += float(r[j] or 0)
        assert abs(sum(pct) - 1) < 1e-6 and pct[15] == 0, (r[7], r[8], sum(pct), pct[15])   # suma 1 y sin kg en la semana 16 (la hoja del dashboard arranca en la 17)
        final[(str(r[7]).strip(), nz(r[8]))] = pct
print('curvas de QALI del final:', len(final))
assert len(final) == 7

# 2) filas «Año 27» nuevas en «Curvas en ejecución» (hoja 3), con el estilo de las de Año 26
zin = zipfile.ZipFile(SRC)
parts = {n: zin.read(n) for n in zin.namelist()}
strings = [re.sub(r'<[^>]+>', '', x) for x in re.findall(r'<si>(.*?)</si>', parts['xl/sharedStrings.xml'].decode('utf-8'), re.S)]
s3 = parts['xl/worksheets/sheet3.xml'].decode('utf-8')
allrows = re.findall(r'<row [^>]*>.*?</row>', s3, re.S)
last = max(int(re.search(r'<row r="(\d+)"', r).group(1)) for r in allrows)
def txt(r, col, n):
    m = re.search(r'<c r="%s%d"([^>]*)><v>(.*?)</v></c>' % (col, n), r)
    return (strings[int(m.group(2))] if 't="s"' in m.group(1) else m.group(2)) if m else None
ORDER = list(range(17, 53)) + list(range(1, 16))
COLS = ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'] + ['A' + c for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] + ['B' + c for c in 'AB']
assert len(COLS) == len(ORDER) == 51
new_rows, n = [], last
for r in allrows:
    rn = int(re.search(r'<row r="(\d+)"', r).group(1))
    if rn == 1 or txt(r, 'A', rn) != '26': continue
    mod = txt(r, 'B', rn)
    if not re.fullmatch(r'Q\d', mod or ''): continue
    key = (mod, nz(txt(r, 'C', rn)))
    if key not in final:
        raise SystemExit(f'sin curva del final para {key}')
    n += 1
    head = re.match(r'(<row [^>]*>)', r).group(1)
    head = re.sub(r'r="\d+"', 'r="%d"' % n, head, count=1)
    abc = re.findall(r'<c r="[ABC]%d"[^>]*>.*?</c>' % rn, r, re.S)[:3]
    assert len(abc) == 3
    abc = [re.sub(r'r="([ABC])%d"' % rn, lambda m: 'r="%s%d"' % (m.group(1), n), c) for c in abc]
    abc[0] = re.sub(r'<v>26</v>', '<v>27</v>', abc[0])
    cells = ''.join('<c r="%s%d" s="38"><v>%r</v></c>' % (c, n, final[key][w - 1]) for c, w in zip(COLS, ORDER))
    new_rows.append(head + ''.join(abc) + cells + '</row>')
    del final[key]
assert not final, f'curvas del final sin bloque en la hoja: {list(final)}'
s3 = s3.replace('</sheetData>', ''.join(new_rows) + '</sheetData>')
s3 = re.sub(r'<dimension ref="A1:BB\d+"/>', '<dimension ref="A1:BB%d"/>' % n, s3, count=1)
parts['xl/worksheets/sheet3.xml'] = s3.encode('utf-8')
print('filas Año 27 agregadas:', len(new_rows), '(filas %d a %d)' % (last + 1, n))
with zipfile.ZipFile(DST, 'w', zipfile.ZIP_DEFLATED) as zo:
    for info in zin.infolist():
        zo.writestr(info.filename, parts[info.filename])
print('Creado', DST)
