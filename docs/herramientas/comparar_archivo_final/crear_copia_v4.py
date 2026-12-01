# Crea UNA COPIA de «automatización del forecast.xlsx» con los datos de 27/28 del archivo final F-PYA.001 (V4).
# El original no se modifica ni se sobrescribe: se lee y se escribe un archivo nuevo en archivos/.
# Se edita el XML del xlsx celda por celda (así se conservan fórmulas, formatos, tablas y comentarios).
#
# Cambios (solo filas «Año 27» = campaña 27/28 de Programacion):
#   1. Condición de ACP M15.1 Magica y ACP M15.4 Andrea -> la del final (Orgánico).
#   2. Plantas de ACP M15.4 Andrea (formula ha*6100 -> ha*5300), Imperial M14.2 y Milagro M14.2 -> las del final.
#   3. kg/planta de QALI Q3 Sekoya Pop -> el que da los kg del final (quita 165 kg).
#   3b. Andrea: la curva de 27 semanas del final (Curva_Proyectada, poda 12) y 27 semanas de cosecha en Tiempos (formación 52 - 27 = 25).
#   4. Columna nueva «Transición» (semanas de formación por bloque, que la app ya lee y que manda sobre la hoja Tiempos) solo para los
#      bloques de 27/28 de Sekoya Pop y Andrea con el valor del final (24 y 25). No se toca la hoja Tiempos (afectaría a todas las campañas).
import glob, io, os, re, sys, zipfile, warnings
import openpyxl
warnings.filterwarnings('ignore')

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
ARCH = os.path.join(ROOT, 'archivos')
SRC = os.path.join(ARCH, 'automatización del forecast.xlsx')
FINAL = glob.glob(os.path.join(ARCH, '1.- F-PYA*'))[0]
DST = os.path.join(ARCH, os.environ.get('V4_DESTINO', 'automatización del forecast_V4.xlsx'))
assert os.path.exists(SRC) and not os.path.exists(DST), 'el destino ya existe (no se sobrescribe)'

num = lambda v: float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
modn = lambda m: (str(m).rstrip('0').rstrip('.') if isinstance(m, float) else str(m)).strip()
nz = lambda s: re.sub(r'\s+', ' ', str(s or '').strip().lower())

# ---------- 1) lo que dice el archivo final (solo lectura)
fw = openpyxl.load_workbook(FINAL, read_only=True, data_only=True)
sh = lambda p: fw[[n for n in fw.sheetnames if n.startswith(p)][0]]
hist = {}
for r in sh('Hist').iter_rows(min_row=9, max_row=197, max_col=161, values_only=True):
    if r[1] == 'ACP' and r[2] is not None and r[3] and num(r[97]):
        hist[(modn(r[2]), nz(r[3]))] = {'cond': r[96], 'plants': num(r[29]), 'ha': num(r[17])}
tf = {}
for r in sh('Curvas').iter_rows(min_row=4, max_row=300, min_col=1, max_col=13, values_only=True):
    if r[1] == 'ACP' and r[4] and r[6] in ('Poda', 'Siembra') and num(r[8]):
        tf[(modn(r[3]), nz(r[4]))] = num(r[8])
andrea_curva = {}  # curva de Andrea (poda 12) del final: hoja «Curvas y Matrices», columnas Variedad, Curva, Sem Cosecha, Sector, Sem Poda, Fundo
for r in sh('Curvas').iter_rows(min_row=4, max_row=7000, min_col=15, max_col=20, values_only=True):
    if r[0] and str(r[0]).strip() == 'Andrea' and r[4] == 12 and r[2] is not None and isinstance(r[1], (int, float)):
        andrea_curva[int(r[2])] = float(r[1])
q3 = 0.0
for r in sh('Distribuci').iter_rows(min_row=10, max_row=683, max_col=10, values_only=True):
    if r[1] == 'Q3' and r[4] == 'Sekoya Pop' and isinstance(r[8], (int, float)):
        q3 += r[8]

# ---------- 2) leer la copia en memoria
zin = zipfile.ZipFile(SRC)
parts = {n: zin.read(n) for n in zin.namelist()}
infos = {i.filename: i for i in zin.infolist()}
sst = parts['xl/sharedStrings.xml'].decode('utf-8')
strings = [re.sub(r'<[^>]+>', '', x) for x in re.findall(r'<si>(.*?)</si>', sst, re.S)]
idx = lambda t: strings.index(t)
ORG, CONV = idx('Orgánico'), idx('Convencional')

s4 = parts['xl/worksheets/sheet4.xml'].decode('utf-8')
rows = {int(re.search(r'<row r="(\d+)"', r).group(1)): r for r in re.findall(r'<row [^>]*>.*?</row>', s4, re.S)}

def cell(r, col, n):
    m = re.search(r'<c r="%s%d"([^>]*?)(?:/>|>(.*?)</c>)' % (col, n), r, re.S)
    if not m:
        return None
    v = re.search(r'<v>(.*?)</v>', m.group(2) or '')
    if not v:
        return None
    return strings[int(v.group(1))] if 't="s"' in m.group(1) else v.group(1)

def set_v(r, col, n, new):  # cambia el valor guardado de una celda (conserva estilo y fórmula)
    pat = re.compile(r'(<c r="%s%d"[^>]*>(?:<f[^>]*>.*?</f>|<f[^>]*/>)?<v>)(.*?)(</v>)' % (col, n), re.S)
    assert pat.search(r), (col, n)
    return pat.sub(lambda m: m.group(1) + repr(new) + m.group(3) if isinstance(new, float) else m.group(1) + str(new) + m.group(3), r, count=1)

log = []
new_rows = {}
for n, r in rows.items():
    if n == 1 or cell(r, 'A', n) != '27':
        continue
    fundo, mod, var = (cell(r, 'B', n) or ''), cell(r, 'C', n), cell(r, 'D', n)
    if mod is None or var is None:
        continue
    key = (modn(float(mod)) if re.fullmatch(r'[\d.]+', mod) else mod, nz(var))
    out = r
    ha, kgp, pl = num(float(cell(r, 'F', n) or 0)), num(float(cell(r, 'G', n) or 0)), num(float(cell(r, 'H', n) or 0))
    changed = False
    if fundo.upper() == 'ACP' and key in hist:
        h = hist[key]
        # 1) condición
        cur = cell(r, 'E', n)
        want = h['cond']
        if want and nz(want)[:4] != nz(cur)[:4]:
            out = re.sub(r'(<c r="E%d"[^>]*><v>)\d+(</v>)' % n, lambda m: m.group(1) + str(ORG if nz(want).startswith('org') else CONV) + m.group(2), out, count=1)
            log.append(f'fila {n} M{key[0]} {var}: condición {cur} -> {want}'); changed = True
        # 2) plantas
        if h['plants'] and abs(h['plants'] - pl) > 1:
            fm = re.search(r'<c r="H%d"[^>]*><f>(.*?)</f>' % n, out)
            if fm:  # fórmula ha*N plantas/ha
                per_ha = round(h['plants'] / ha)
                assert abs(per_ha * ha - h['plants']) < 1, (n, per_ha, ha, h['plants'])
                out = re.sub(r'(<c r="H%d"[^>]*><f>.*?\*)\d+(</f>)' % n, lambda m: m.group(1) + str(per_ha) + m.group(2), out, count=1)
            newpl = float(h['plants'])
            out = set_v(out, 'H', n, int(newpl) if newpl == int(newpl) else newpl)
            t = kgp * newpl / 1000
            out = set_v(out, 'I', n, float(t)); out = set_v(out, 'J', n, float(t / ha))
            log.append(f'fila {n} M{key[0]} {var}: plantas {int(pl)} -> {int(newpl)} (t {t:.4f})'); changed = True
    # 3) QALI Q3 Sekoya Pop: kg/planta para llegar a los kg del final
    if fundo.lower() == 'qali' and mod == 'Q3' and var == 'Sekoya Pop' and q3:
        newg = q3 / pl
        out = set_v(out, 'G', n, float(newg)); out = set_v(out, 'I', n, float(q3 / 1000)); out = set_v(out, 'J', n, float(q3 / 1000 / ha))
        log.append(f'fila {n} QALI Q3 Sekoya Pop: kg/planta {kgp:.6f} -> {newg:.6f} (kg {pl * kgp:.1f} -> {q3:.1f})'); changed = True
    # 4) Transición (semanas de formación del final) para Sekoya Pop y Andrea de ACP
    if fundo.upper() == 'ACP' and nz(var) in ('sekoya pop', 'andrea') and key in tf:
        out = out.replace('spans="1:16"', 'spans="1:17"')
        out = re.sub(r'</row>$', '<c r="Q%d" s="45"><v>%d</v></c></row>' % (n, int(tf[key])), out)
        log.append(f'fila {n} M{key[0]} {var}: Transición = {int(tf[key])}'); changed = True
    if changed:
        new_rows[n] = out

for n, r in new_rows.items():
    s4 = s4.replace(rows[n], r, 1)

# encabezado de la columna nueva
new_idx = len(strings)
sst = sst.replace('</sst>', '<si><t>Transición</t></si></sst>')
sst = re.sub(r'count="(\d+)" uniqueCount="(\d+)"', lambda m: 'count="%d" uniqueCount="%d"' % (int(m.group(1)) + 1, int(m.group(2)) + 1), sst, count=1)
h1 = rows[1]
s4 = s4.replace(h1, h1.replace('spans="1:16"', 'spans="1:17"').replace('</row>', '<c r="Q1" t="s"><v>%d</v></c></row>' % new_idx), 1)
s4 = s4.replace('<dimension ref="A1:P356"/>', '<dimension ref="A1:Q356"/>')
parts['xl/worksheets/sheet4.xml'] = s4.encode('utf-8')
parts['xl/sharedStrings.xml'] = sst.encode('utf-8')

# tabla (Tabla4): una columna más
t2 = parts['xl/tables/table2.xml'].decode('utf-8')
assert 'ref="A1:P356"' in t2
ids = [int(x) for x in re.findall(r'<tableColumn id="(\d+)"', t2)]
t2 = t2.replace('ref="A1:P356"', 'ref="A1:Q356"').replace('<tableColumns count="16">', '<tableColumns count="17">')
t2 = t2.replace('</tableColumns>', '<tableColumn id="%d" name="Transición"/></tableColumns>' % (max(ids) + 1))
parts['xl/tables/table2.xml'] = t2.encode('utf-8')

# que Excel recalcule al abrir (los valores guardados ya están al día)
wbx = parts['xl/workbook.xml'].decode('utf-8')
wbx = wbx.replace('<calcPr calcId="191029"/>', '<calcPr calcId="191029" fullCalcOnLoad="1"/>')
parts['xl/workbook.xml'] = wbx.encode('utf-8')

# ---------- 2b) Andrea: la curva del final (27 semanas, poda 12) y sus semanas de cosecha (Tiempos: formación = 52 - cosecha, 52 - 27 = 25)
if andrea_curva:
    assert len(andrea_curva) == 27 and abs(sum(andrea_curva.values()) - 1) < 1e-6, ('curva de Andrea inesperada', len(andrea_curva), sum(andrea_curva.values()))
    ANDREA, ACP_IDX = idx('Andrea'), idx('ACP')
    c1 = parts['xl/worksheets/sheet1.xml'].decode('utf-8')
    # las 19 filas actuales (Item 1-19, poda 12): solo cambia la curva
    n_upd = 0
    for m in re.finditer(r'<row r="(?P<n>\d+)"[^>]*>(?:(?!</row>).)*?<c r="A(?P=n)"[^>]*t="s"><v>%d</v></c>(?:(?!</row>).)*?</row>' % ANDREA, c1, re.S):
        row = m.group(0); n = m.group(1)
        it = re.search(r'<c r="C%s"[^>]*><v>(\d+)</v>' % n, row); po = re.search(r'<c r="E%s"[^>]*><v>(\d+)</v>' % n, row)
        if not it or not po or po.group(1) != '12':
            continue
        item = int(it.group(1))
        if item in andrea_curva:
            new = re.sub(r'(<c r="B%s"[^>]*><v>)[^<]*(</v>)' % n, lambda mm: mm.group(1) + repr(andrea_curva[item]) + mm.group(2), row)
            c1 = c1.replace(row, new, 1); n_upd += 1
    assert n_upd == 19, ('filas de Andrea actualizadas', n_upd)
    # las 8 semanas nuevas (Item 20-27) van al final de la tabla
    last = max(int(x) for x in re.findall(r'<row r="(\d+)"', c1))
    add = ''
    for k, item in enumerate(range(20, 28), start=1):
        n = last + k
        add += ('<row r="%d" spans="1:6" x14ac:dyDescent="0.3"><c r="A%d" s="7" t="s"><v>%d</v></c><c r="B%d" s="8"><v>%s</v></c><c r="C%d" s="3"><v>%d</v></c><c r="D%d" s="3"/><c r="E%d" s="3"><v>12</v></c><c r="F%d" s="9" t="s"><v>%d</v></c></row>'
                % (n, n, ANDREA, n, repr(andrea_curva[item]), n, item, n, n, n, ACP_IDX))
    c1 = c1.replace('</sheetData>', add + '</sheetData>', 1)
    c1 = c1.replace('<dimension ref="A1:F%d"/>' % last, '<dimension ref="A1:F%d"/>' % (last + 8))
    parts['xl/worksheets/sheet1.xml'] = c1.encode('utf-8')
    t1 = parts['xl/tables/table1.xml'].decode('utf-8')
    assert t1.count('ref="A1:F%d"' % last) == 2, 'ref de Tabla6'
    parts['xl/tables/table1.xml'] = t1.replace('ref="A1:F%d"' % last, 'ref="A1:F%d"' % (last + 8)).encode('utf-8')
    sst = sst.replace('</sst>', '</sst>')  # (las cadenas ya existen; solo sube el conteo de referencias)
    sst = re.sub(r'count="(\d+)" uniqueCount="(\d+)"', lambda m: 'count="%d" uniqueCount="%s"' % (int(m.group(1)) + 16, m.group(2)), sst, count=1)
    parts['xl/sharedStrings.xml'] = sst.encode('utf-8')
    # Tiempos: Andrea poda 12, semanas de cosecha 19 -> 27 (la formación, fórmula 52 - cosecha, pasa de 33 a 25)
    t5 = parts['xl/worksheets/sheet5.xml'].decode('utf-8')
    m5 = re.search(r'<row r="(?P<n>\d+)"[^>]*>(?:(?!</row>).)*?<c r="B(?P=n)"[^>]*t="s"><v>%d</v></c>(?:(?!</row>).)*?</row>' % ANDREA, t5, re.S)
    assert m5, 'fila de Andrea en Tiempos'
    row5 = m5.group(0); n5 = m5.group(1)
    new5 = re.sub(r'(<c r="E%s"[^>]*><v>)19(</v>)' % n5, r'\g<1>27\g<2>', row5)
    new5 = re.sub(r'(<c r="D%s"[^>]*>(?:<f[^>]*>[^<]*</f>|<f[^>]*/>)<v>)33(</v>)' % n5, r'\g<1>25\g<2>', new5)
    assert new5 != row5 and '<v>27</v>' in new5 and '<v>25</v>' in new5, 'Tiempos de Andrea'
    parts['xl/worksheets/sheet5.xml'] = t5.replace(row5, new5, 1).encode('utf-8')
    log.append('Curva_Proyectada: Andrea poda 12 -> la curva de 27 semanas del final (19 filas actualizadas + 8 nuevas)')
    log.append('Tiempos: Andrea poda 12 -> semanas de cosecha 27 (formación 52-27 = 25)')

# ---------- 3) escribir el archivo nuevo (mismo orden de partes)
with zipfile.ZipFile(DST, 'w', zipfile.ZIP_DEFLATED) as zo:
    for name in zin.namelist():
        zo.writestr(name, parts[name])
print('Creado:', DST)
print('\n'.join(log))
print(len(log), 'cambios')
