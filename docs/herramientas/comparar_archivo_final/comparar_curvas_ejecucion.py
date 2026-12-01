# Extrae las curvas de ejecución de la hoja «Distribución Semanal» del Excel «8.- F-PYA.001 Proyección Mensual Cosecha Global … Setiembre» (tabla «Distribución porcentual», filas 306
# en adelante) y las compara con las que carga hoy el dashboard (hoja «Curvas en ejecución» de «automatización del forecast.xlsx», Año 26 = campaña 26/27).
# Solo lee los Excel (read-only). Escribe un libro NUEVO: docs/COMPARACION_CURVAS_EJECUCION_2026-10-19.xlsx. Para saber cuál se parece más a lo cosechado de verdad se usa el
# histórico BI_Cosecha2.xlsx (cosecha real de 26/27 hasta el 19/09/2026, semana 38), solo en los bloques de ACP.
import openpyxl, glob, os, pickle, collections, statistics, warnings
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter as L
warnings.filterwarnings('ignore')
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
ARCH = os.path.join(ROOT, 'archivos')
OUT = os.path.join(ROOT, 'docs', 'COMPARACION_CURVAS_EJECUCION_2026-10-19.xlsx')
CACHE = os.environ.get('BI_CACHE', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bi_weekly_2026.pkl'))
assert not os.path.exists(OUT), 'el libro de salida ya existe (no se sobrescribe)'

num = lambda v: float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
def modn(m): return str(m).rstrip('0').rstrip('.') if isinstance(m, float) else str(m).strip()
cal = lambda w: int(w) - 52 if int(w) > 52 else int(w)
fundo_de = lambda mod: 'QALI' if str(mod).upper().startswith('Q') else 'ACP'
ORDER = list(range(16, 53)) + list(range(1, 16))      # semanas de la campaña, en orden
EXE = list(range(16, 39))                              # semanas ya cosechadas al 19/09 (BI)

# ---- 1) curvas nuevas
f = glob.glob(os.path.join(ARCH, '8.- F-PYA*'))[0]
wb = openpyxl.load_workbook(f, read_only=True, data_only=True)
ws = wb[[s for s in wb.sheetnames if s.startswith('Distribuci')][0]]
rows = list(ws.iter_rows(min_row=1, max_row=700, max_col=66, values_only=True))
weeks = [cal(h) for h in rows[4][9:61]]
assert weeks[0] == 16 and weeks[-1] == 15 and len(weeks) == 52
nuevo = {}
for i in range(305, 420):
    r = rows[i]
    sector, mod, var = r[6], r[7], r[8]
    if var is None or (mod is None and sector is None): continue
    w = [num(x) or 0.0 for x in r[9:61]]
    if abs(sum(w) - 1) > 0.02: continue
    module = modn(mod)
    pct = [0.0] * 52
    for wk, v in zip(weeks, w): pct[wk - 1] += v
    poda = r[5] if not (isinstance(r[5], str) and r[5].startswith('#')) else None
    nuevo[(fundo_de(module), module, str(var).strip().lower())] = {'pct': pct, 'fila': i + 1, 'etq': r[4], 'poda': poda, 'sector': str(sector).strip() if sector is not None else '', 'var': str(var).strip()}

# ---- 2) curvas actuales del dashboard
wb2 = openpyxl.load_workbook(os.path.join(ARCH, 'automatización del forecast.xlsx'), read_only=True, data_only=True)
rr = list(wb2['Curvas en ejecución'].iter_rows(values_only=True))
wk2 = [cal(h) for h in rr[0][3:] if isinstance(h, (int, float))]
actual, actual_raw = {}, []
for r in rr[1:]:
    if r[0] is None or r[2] is None: continue
    pct = [0.0] * 52
    for wk, v in zip(wk2, r[3:3 + len(wk2)]): pct[wk - 1] += num(v) or 0.0
    if int(r[0]) == 26:
        module = modn(r[1]); actual[(fundo_de(module), module, str(r[2]).strip().lower())] = {'pct': pct, 'var': str(r[2]).strip()}
        actual_raw.append(r)
pr = list(wb2['Programacion'].iter_rows(values_only=True))
kg = collections.defaultdict(float)
for r in pr[1:]:
    if r[0] == 26: kg[(fundo_de(modn(r[2])), modn(r[2]), str(r[3]).strip().lower())] += (num(r[8]) or 0) * 1000

# ---- 3) cosecha real (BI) 26/27
g = {}
if os.path.exists(CACHE):
    g, _ = pickle.load(open(CACHE, 'rb'))
else:
    wbi = openpyxl.load_workbook(os.path.join(ARCH, 'BI_Cosecha2.xlsx'), read_only=True, data_only=True)
    gg = collections.defaultdict(lambda: [0.0] * 53)
    for r in wbi.worksheets[0].iter_rows(min_row=2, max_col=13, values_only=True):
        if r[0] is None or int(r[0]) != 2026 or r[2] is None or r[7] is None: continue
        gg[(str(r[4]).strip(), str(r[7]).strip().lower())][min(int(r[2]), 52)] += float(r[8] or 0)
    g = dict(gg); pickle.dump((g, None), open(CACHE, 'wb'))

def shape(v, ws_):
    x = [v[w - 1] for w in ws_]; s = sum(x); return [a / s for a in x] if s > 0 else None
def peak(v): m = max(v); return v.index(m) + 1, m
def rng(v):  # primera y última semana con cosecha, EN EL ORDEN DE LA CAMPAÑA (16..52, 1..15)
    nz = [w for w in ORDER if v[w - 1] > 1e-9]
    return (nz[0], nz[-1]) if nz else (None, None)

comp = []
for k in sorted(set(nuevo) & set(actual), key=lambda k: (k[0], [int(x) if x.isdigit() else 0 for x in k[1].replace('.', ' ').split()], k[2])):
    n, a = nuevo[k]['pct'], actual[k]['pct']
    mov = sum(abs(x - y) for x, y in zip(n, a)) / 2
    pn, pa = peak(n), peak(a); rn, ra = rng(n), rng(a)
    d_real_n = d_real_a = real_t = None
    bi = g.get((k[1], k[2])) if k[0] == 'ACP' else None
    if bi and sum(bi[w] for w in EXE) >= 5000:
        b = shape([0] + bi[1:], [w + 0 for w in EXE]) if False else None
        bv = [bi[w] for w in EXE]; s = sum(bv); b = [x / s for x in bv]
        sn, sa = shape(n, EXE), shape(a, EXE)
        d_real_n = sum(abs(x - y) for x, y in zip(sn, b)) / 2 if sn else None
        d_real_a = sum(abs(x - y) for x, y in zip(sa, b)) / 2 if sa else None
        real_t = s / 1000
    comp.append({'k': k, 'kg': kg.get(k, 0), 'mov': mov, 'pn': pn, 'pa': pa, 'rn': rn, 'ra': ra, 'exe_n': sum(n[w - 1] for w in EXE), 'exe_a': sum(a[w - 1] for w in EXE), 'd_n': d_real_n, 'd_a': d_real_a, 'real_t': real_t})
solo_n = sorted(set(nuevo) - set(actual)); solo_a = sorted(set(actual) - set(nuevo))

# ---- 4) libro de salida
wbo = openpyxl.Workbook()
bold = Font(bold=True, color='FFFFFF'); head = PatternFill('solid', fgColor='0B5A4B'); pctf = '0.0%'
def hdr(ws_, row, titles):
    for j, t in enumerate(titles, start=1):
        c = ws_.cell(row=row, column=j, value=t); c.font = bold; c.fill = head; c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    ws_.row_dimensions[row].height = 32
# Resumen
s = wbo.active; s.title = 'Resumen'
conBI = [c for c in comp if c['d_n'] is not None and c['d_a'] is not None]
lines = [
    ('Comparación de curvas de ejecución de 26/27', ''),
    ('Excel nuevo', os.path.basename(f)),
    ('Dashboard (actual)', 'automatización del forecast.xlsx · hoja «Curvas en ejecución», Año 26'),
    ('Curvas en el Excel nuevo (Distribución Semanal, filas 306+)', len(nuevo)),
    ('Curvas de 26/27 en el dashboard', len(actual)),
    ('Bloques en ambas', len(comp)),
    ('Solo en el Excel nuevo (Test Block e Incubadora por variedad, etc.)', len(solo_n)),
    ('Solo en el dashboard (grupos «Test Block»)', len(solo_a)),
    ('Curvas idénticas (< 0,5 % de los kg cambia de semana)', sum(1 for c in comp if c['mov'] < 0.005)),
    ('Mediana de los kg que cambian de semana', statistics.median(c['mov'] for c in comp)),
    ('Bloques ACP con cosecha real (BI al 19/09) para comparar', len(conBI)),
    ('Forma ejecutada vs cosecha real, mediana: Excel nuevo', statistics.median(c['d_n'] for c in conBI) if conBI else None),
    ('Forma ejecutada vs cosecha real, mediana: dashboard', statistics.median(c['d_a'] for c in conBI) if conBI else None),
    ('Bloques donde el Excel nuevo se parece más a lo real', f"{sum(1 for c in conBI if c['d_n'] < c['d_a'])} de {len(conBI)}"),
    ('Cómo leerlo', 'Distancia 0 = igual a la cosecha real de las semanas 16-38; 1 = totalmente distinta. «Movido» = fracción de los kg del bloque que cae en otra semana.'),
]
for i, (a_, b_) in enumerate(lines, start=1):
    s.cell(row=i, column=1, value=a_).font = Font(bold=(i == 1)); c = s.cell(row=i, column=2, value=b_)
    if isinstance(b_, float): c.number_format = '0.000' if b_ < 1 and 'Mediana de los kg' not in a_ else '0.0%'
s.column_dimensions['A'].width = 70; s.column_dimensions['B'].width = 90
# Comparación
c1 = wbo.create_sheet('Comparación')
t = ['Fundo', 'Módulo', 'Variedad', 'kg 26/27 (dashboard)', '% de kg que cambia de semana', 'Pico nuevo (sem.)', 'Pico nuevo %', 'Pico actual (sem.)', 'Pico actual %', 'Primera-última nuevo', 'Primera-última actual',
     '% ya ejecutado (sem. 16-38) nuevo', '% ya ejecutado actual', 'Cosecha real BI (t)', 'Distancia a lo real: nuevo', 'Distancia a lo real: actual']
hdr(c1, 1, t)
for i, c in enumerate(comp, start=2):
    vals = [c['k'][0], c['k'][1], nuevo[c['k']]['var'], round(c['kg']), c['mov'], c['pn'][0], c['pn'][1], c['pa'][0], c['pa'][1], f"S{c['rn'][0]}-S{c['rn'][1]}", f"S{c['ra'][0]}-S{c['ra'][1]}", c['exe_n'], c['exe_a'], c['real_t'], c['d_n'], c['d_a']]
    for j, v in enumerate(vals, start=1):
        cell = c1.cell(row=i, column=j, value=v)
        if j in (5, 7, 9, 12, 13) and v is not None: cell.number_format = pctf
        if j in (15, 16) and v is not None: cell.number_format = '0.000'
        if j == 4: cell.number_format = '#,##0'
        if j == 14 and v is not None: cell.number_format = '#,##0'
for j, w in enumerate([8, 10, 18, 14, 14, 10, 10, 10, 10, 14, 14, 14, 12, 12, 14, 14], start=1): c1.column_dimensions[L(j)].width = w
c1.freeze_panes = 'D2'
# Curvas nuevas / actuales
def curva_sheet(name, items, with_meta):
    w_ = wbo.create_sheet(name)
    cols = (['Fundo', 'Sector', 'Módulo', 'Variedad', 'Tipo', 'Fila Excel'] if with_meta else ['Año', 'Módulo', 'Variedad']) + [f'S{x}' for x in ORDER]
    hdr(w_, 1, cols)
    for i, (k, v) in enumerate(items, start=2):
        base = [k[0], v.get('sector', ''), k[1], v['var'], v.get('etq'), v.get('fila')] if with_meta else [26, k[1], v['var']]
        for j, x in enumerate(base, start=1): w_.cell(row=i, column=j, value=x)
        for j, wk in enumerate(ORDER, start=len(base) + 1):
            cell = w_.cell(row=i, column=j, value=v['pct'][wk - 1]); cell.number_format = '0.00%'
    w_.freeze_panes = w_.cell(row=2, column=(5 if with_meta else 4))
    return w_
curva_sheet('Curvas nuevas (Excel 30-09)', sorted(nuevo.items(), key=lambda kv: nuevo[kv[0]]['fila']), True)
curva_sheet('Curvas actuales (dashboard)', sorted(actual.items(), key=lambda kv: (kv[0][0], kv[0][1])), False)
# Formato del dashboard (para pegar en «Curvas en ejecución»): Año | Módulo | Variedad | 17..52, 1..15
w3 = wbo.create_sheet('Nuevas en formato dashboard')
cols = ['Año', 'Módulo', 'Variedad'] + [x for x in ORDER if x != 16]
hdr(w3, 1, cols)
r_i = 2
for k in sorted(set(nuevo) & set(actual), key=lambda k: (k[0], k[1])):
    v = nuevo[k]
    resto = v['pct'][15]  # la semana 16 no existe en la hoja del dashboard (arranca en 17): si trajera kg se suma a la 17
    vals = [26, k[1], v['var']] + [v['pct'][wk - 1] + (resto if wk == 17 else 0) for wk in ORDER if wk != 16]
    for j, x in enumerate(vals, start=1):
        cell = w3.cell(row=r_i, column=j, value=x)
        if j > 3: cell.number_format = '0.0000%'
    r_i += 1
w3.cell(row=r_i + 1, column=1, value='Mismo orden de columnas que la hoja «Curvas en ejecución» de la automatización (semanas 17 a 52 y 1 a 15). Solo los bloques que ya existen en el dashboard.')
wbo.save(OUT)
print('Creado', OUT)
print('nuevas', len(nuevo), '| actuales', len(actual), '| en ambas', len(comp), '| solo nuevo', len(solo_n), '| solo actual', len(solo_a), solo_a)
print('mediana movido', round(statistics.median(c['mov'] for c in comp), 3), '| idénticas', sum(1 for c in comp if c['mov'] < 0.005))
print('con BI', len(conBI), 'mediana distancia nuevo', round(statistics.median(c['d_n'] for c in conBI), 4), 'dashboard', round(statistics.median(c['d_a'] for c in conBI), 4), 'nuevo más cerca', sum(1 for c in conBI if c['d_n'] < c['d_a']))
q = [c for c in comp if c['k'][0] == 'QALI']; print('QALI emparejados', len(q), 'mediana movido', round(statistics.median(c['mov'] for c in q), 3) if q else None)
print('semana 16 con kg en curvas nuevas:', [k for k, v in nuevo.items() if v['pct'][15] > 1e-9])
tn = [0] * 52; ta = [0] * 52
for c in comp:
    for i in range(52): tn[i] += nuevo[c['k']]['pct'][i] * c['kg']; ta[i] += actual[c['k']]['pct'][i] * c['kg']
print('curva total con los kg del presupuesto: pico nuevo S%d %d t | actual S%d %d t | movido %d t de %d t' % (peak(tn)[0], peak(tn)[1] / 1000, peak(ta)[0], peak(ta)[1] / 1000, sum(abs(x - y) for x, y in zip(tn, ta)) / 2000, sum(ta) / 1000))
