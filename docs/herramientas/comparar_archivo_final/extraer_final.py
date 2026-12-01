# Lee (solo lectura) el archivo final F-PYA.001 y deja _cmp/final.json en la carpeta del proyecto (temporal: se sirve al dashboard para comparar y se borra después).
import openpyxl, glob, json, os, sys, warnings
warnings.filterwarnings('ignore')
ROOT = r'D:/Proyecctos/Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE'
f = [x for x in glob.glob(ROOT + '/archivos/1.- F-PYA*')][0]
wb = openpyxl.load_workbook(f, read_only=True, data_only=True)  # solo lectura: el Excel del usuario no se modifica

def sheet(prefix):
    return wb[[s for s in wb.sheetnames if s.startswith(prefix)][0]]

num = lambda v: float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None

# --- Histórico Cosecha: un renglón por módulo y variedad, con 26/27 (campaña actual) y 27/28 (campaña siguiente)
ws = sheet('Hist')
rows = list(ws.iter_rows(min_row=1, max_row=197, max_col=161, values_only=True))
hist = []
for i, r in enumerate(rows[8:], start=9):
    fundo, mod, var = r[1], r[2], r[3]
    if fundo not in ('ACP', 'QALI') or mod is None or var is None or var == 'Variedades':
        continue
    c = lambda n: r[n - 1]
    hist.append({
        'fila': i, 'fundo': fundo, 'module': str(mod).rstrip('0').rstrip('.') if isinstance(mod, float) else str(mod), 'variety': str(var).strip(),
        'ha26': num(c(15)), 'ha27': num(c(18)), 'plants26': num(c(29)), 'plants27': num(c(30)), 'siembra': str(c(32))[:10] if c(32) else None,
        'c26': {'poda': num(c(82)), 'siembra': num(c(83)), 'sem': num(c(84)), 'cond': c(85), 'kg': num(c(86)), 'tha': num(c(87)), 'kgplt': num(c(88)), 'kg2': num(c(89))},
        'c27': {'poda': num(c(93)), 'siembra': num(c(94)), 'fin': num(c(95)), 'sem': num(c(96)), 'cond': c(97), 'kg': num(c(98)), 'tha': num(c(99)), 'kgplt': num(c(100))},
        'tipo': c(146)
    })

# --- Desgloce Semanal: curva semanal de 27/28 por módulo y variedad (semanas 16..52, 1..15)
ws = sheet('Desgloce')
d = list(ws.iter_rows(min_row=1, max_row=80, max_col=114, values_only=True))
hdr = d[1]
wkcols = []
for j in range(6, len(hdr)):
    if isinstance(hdr[j], (int, float)):
        wkcols.append((j, int(hdr[j])))
desg = []
for r in d[2:]:
    if r[0] in ('ACP', 'QALI') and r[1] is not None and r[2]:
        w = {}
        for j, wk in wkcols:
            v = num(r[j])
            w[str(wk)] = v or 0.0
        desg.append({'fundo': r[0], 'module': str(r[1]).rstrip('0').rstrip('.') if isinstance(r[1], float) else str(r[1]), 'variety': str(r[2]).strip(),
                     'proy': num(r[3]), 'poda': num(r[4]), 'acum': num(r[5]), 'weekly': w})
total_row = [r for r in d[2:] if r[0] and str(r[0]).startswith('Total')]
meta = {'archivo': os.path.basename(f), 'hojas': wb.sheetnames, 'total_desgloce': num(total_row[0][3]) if total_row else None, 'semanas_desgloce': [w for _, w in wkcols]}

# --- Conteo: inventario por turno/bloque (27/28): ha, plantas, kg/planta, kg
ws = sheet('Conteo')
cn = list(ws.iter_rows(min_row=1, max_row=971, max_col=39, values_only=True))
conteo = []
for r in cn[8:]:
    if r[2] in ('ACP', 'QALI') and r[7]:  # la columna A viene vacía: Consumidor = B, Empresa = C ...
        conteo.append({'fundo': r[2], 'sector': r[3], 'module': str(r[4]).rstrip('0').rstrip('.') if isinstance(r[4], float) else str(r[4]), 'turno': r[5], 'v': r[6], 'variety': str(r[7]).strip(),
                       'ha': num(r[8]), 'ha_prod': num(r[9]), 'plants': num(r[10]), 'cond': r[15], 'kgplt': num(r[17]), 'kg': num(r[19])})
ws = sheet('Resumen')
res = list(ws.iter_rows(min_row=84, max_row=116, min_col=1, max_col=3, values_only=True))
resumen = [[r[0], num(r[1]), r[2]] for r in res if r[2]]
# --- Distribución Semanal: curva semanal final de 27/28 por turno (se suma por módulo, variedad y condición)
ws = sheet('Distribuci')
dd = list(ws.iter_rows(min_row=1, max_row=683, max_col=64, values_only=True))
dh = dd[8]
dcols = [(j, int(dh[j])) for j in range(9, len(dh)) if isinstance(dh[j], (int, float))]  # la columna A viene vacía: Sector = B ...
dist = {}
for r in dd[9:]:
    if r[2] is None or r[4] is None or not isinstance(r[8], (int, float)):
        continue
    qali = str(r[1]).startswith('Q')  # QALI: el sector (Q1..Q5) hace de módulo
    mod = str(r[1]) if qali else (str(r[2]).rstrip('0').rstrip('.') if isinstance(r[2], float) else str(r[2]))
    fundo = 'QALI' if qali else 'ACP'
    k = '|'.join([fundo, mod, str(r[4]).strip(), str(r[5]).strip() if r[5] else ''])
    o = dist.setdefault(k, {'fundo': fundo, 'module': mod, 'variety': str(r[4]).strip(), 'cond': str(r[5]).strip() if r[5] else '', 'sectors': set(), 'ha': 0.0, 'ha_prod': 0.0, 'kg': 0.0, 'weekly': {str(w): 0.0 for _, w in dcols}, 'turnos': 0})
    o['sectors'].add(str(r[1])); o['ha'] += num(r[6]) or 0; o['ha_prod'] += num(r[7]) or 0; o['kg'] += num(r[8]) or 0; o['turnos'] += 1
    for j, w in dcols:
        o['weekly'][str(w)] += num(r[j]) or 0
dist = [dict(v, sectors=sorted(v['sectors'])) for v in dist.values()]
print('dist', len(dist), round(sum(x['kg'] for x in dist)), 'semanas', dcols[0][1], dcols[-1][1], len(dcols))
# --- Curvas y Matrices (izquierda): parámetros por bloque de 27/28: poda, semanas de formación, inicio de cosecha
ws = sheet('Curvas')
cm_rows = list(ws.iter_rows(min_row=4, max_row=300, min_col=1, max_col=13, values_only=True))
cm = []
for r in cm_rows:
    if r[1] is None or r[4] is None or r[6] != 'Poda' and r[6] != 'Siembra':
        continue
    cm.append({'tipo': r[1], 'sector': r[2], 'module': str(r[3]).rstrip('0').rstrip('.') if isinstance(r[3], float) else str(r[3]), 'variety': str(r[4]).strip(), 'ha': num(r[5]), 'act': r[6],
               'poda': num(r[7]), 'tf': num(r[8]), 'tf_prel': num(r[9]), 'tf_final': num(r[10]), 'inicio': num(r[11])})
print('cm', len(cm), sorted(set(str(x['tipo']) for x in cm)))
os.makedirs(ROOT + '/_cmp', exist_ok=True)
json.dump({'meta': meta, 'hist': hist, 'desg': desg, 'conteo': conteo, 'resumen': resumen, 'dist': dist, 'cm': cm}, open(ROOT + '/_cmp/final.json', 'w', encoding='utf-8'), ensure_ascii=False)
print('hist', len(hist), 'desg', len(desg), 'conteo', len(conteo), meta['total_desgloce'], meta['semanas_desgloce'][:3], meta['semanas_desgloce'][-3:])
h26 = [h for h in hist if h['c26']['kg']]; h27 = [h for h in hist if h['c27']['kg']]
print('hist con kg 26/27:', len(h26), round(sum(h['c26']['kg'] for h in h26)), '| con kg 27/28:', len(h27), round(sum(h['c27']['kg'] for h in h27)))
print('desg suma proy:', round(sum(x['proy'] or 0 for x in desg)), ' conteo suma kg:', round(sum(x['kg'] or 0 for x in conteo)))

print('conteo', len(conteo), round(sum(x['kg'] or 0 for x in conteo)))
for r in resumen[-12:]: print(r)
