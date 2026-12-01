"""Resume BI_Cosecha2.csv (un registro por día y válvula) a una fila por Empresa+Campaña+Módulo+Variedad+Sector+Semana.
Misma regla que el lector de archivo retirado de app.js (docs/archivados/historico_antiguo): Semana ISO tal cual (53 -> 52), ha/plantas = última medida de cada válvula, sumadas por bloque."""
import csv, sys, collections

src, out = sys.argv[1], sys.argv[2]
weekly = collections.defaultdict(float)
valve = {}
n = 0
with open(src, encoding='utf-8-sig', newline='') as f:
    for r in csv.DictReader(f, delimiter=';'):
        n += 1
        try:
            camp = int(float(r['Campaña']))
            sem = int(float(r['Semana']))
            kg = float(r['Kg Total'])
        except (ValueError, TypeError):
            continue
        yy = camp % 100
        campaign = f'{yy:02d}/{(yy + 1) % 100:02d}'
        week = 52 if sem == 53 else sem
        mod, var, sec = r['Módulo'].strip(), r['Variedad'].strip(), r['Sector'].strip()
        weekly[(campaign, mod, var, sec, week)] += kg
        if r['Turno'] != '' and r['Válvula'] != '':
            vk = (campaign, mod, var, sec, r['Turno'], r['Válvula'])
            v = valve.get(vk, [None, None])
            if r['Área'] != '': v[0] = float(r['Área'])
            if r['Plantas'] != '': v[1] = float(r['Plantas'])
            valve[vk] = v

blk = collections.defaultdict(lambda: [0.0, 0.0])
for (campaign, mod, var, sec, turno, vl), (ha, pl) in valve.items():
    g = blk[(campaign, mod, var, sec)]
    if ha is not None: g[0] += ha
    if pl is not None: g[1] += pl

rows = []
for (campaign, mod, var, sec, week), kg in sorted(weekly.items(), key=lambda x: (x[0][0], x[0][1], x[0][2], x[0][3], x[0][4])):
    ha, pl = blk[(campaign, mod, var, sec)]
    rows.append(['ACP', campaign, mod, var, '', '', sec, week, round(kg, 3), round(ha, 4) if ha else '', round(pl) if pl else ''])

with open(out, 'w', encoding='utf-8-sig', newline='') as f:
    w = csv.writer(f)
    w.writerow(['Empresa', 'Campaña', 'Modulo', 'Variedad', 'Condición', 'Licenciatario', 'Sector', 'Semana', 'Kg', 'Ha_Productivas', 'Plantas_Productivas'])
    w.writerows(rows)

tot = collections.defaultdict(float)
for r in rows: tot[r[1]] += r[8]
print('registros leidos', n, '-> filas resumen', len(rows))
for c in sorted(tot): print(c, round(tot[c]))
