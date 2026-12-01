# Crea el archivo estándar del presupuesto con la campaña 27/28 de la versión de NOVIEMBRE del F-PYA.001 («Presupuesto Campaña 2027-2028», 32.326 t).
# Parte del V4 oficial (`automatización del forecast_V4_andrea_sept_qali.xlsx`), que no se modifica, y en memoria cambia SOLO las filas de 27/28:
#   · Programacion: los kg de cada bloque pasan a los de «27/28 Ppto Nov» de la hoja «Histórico Cosecha» (se escalan kg/planta y t; plantas y hectáreas no se tocan),
#     la poda pasa a la de noviembre (la 53 se funde con la 52) si existe la curva de esa poda, y los módulos 10 e I+D «Test Block» reciben las líneas sueltas de noviembre.
#   · Curva_Proyectada y Tiempos: se agregan las curvas (y sus semanas de formación y de cosecha) de las podas nuevas que el V4 no traía, tomadas de «Curvas y Matrices».
#   · Curvas en ejecución (Año 27, Qali): se rehacen con la «Distribución Semanal» de noviembre; Q1 pasa de Rocío e Imperial a Apex y Sekoya Pop.
# 26/27 y las demás campañas quedan igual. Termina llamando a `estandarizar_archivo.main()`, así que el resultado es el mismo formato estándar de siempre.
import argparse, os, re, sys, warnings
import openpyxl
warnings.filterwarnings('ignore')
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
sys.path.insert(0, RAIZ)
import estandarizar_archivo as est

CAMP = '27/28'
nz = lambda s: re.sub(r'\s+', ' ', str(s or '').strip().lower())


def modn(m):
    return '%g' % round(m, 6) if isinstance(m, float) else str(m).strip()


def es_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def es_qali(o):
    return str(o['Fundo']).strip().upper() == 'QALI'


def clave(o):
    return ('QALI' if es_qali(o) else 'ACP', modn(o['Mód']), nz(o['Variedad']))


def leer_historico_nov(ruta):
    """«27/28 Ppto Nov» de la hoja «Histórico Cosecha»: {(empresa, módulo, variedad): {kg, poda, ha, plantas, variedad}} (las filas repetidas suman)."""
    g = [list(r) for r in openpyxl.load_workbook(ruta, read_only=True, data_only=True)['Histórico Cosecha'].iter_rows(values_only=True)]
    top, cab = g[6], g[7]
    j0 = next(j for j, v in enumerate(top) if 'ppto nov' in est._n0(v) and '27/28' in est._n0(v))
    col = {}
    for j in range(j0, j0 + 8):
        col.setdefault(est._n0(cab[j]), j)
    ci, cp = (next(j for j, v in enumerate(top) if est._n0(v) == n) for n in ('ha', 'plantas'))
    cha = next(j for j in range(ci, cp) if est._txt(cab[j]).strip() == '2027')
    cpl = next(j for j in range(cp, cp + 13) if est._n0(cab[j]) == '2027 ppto')
    cf, cm, cv = (next(j for j, v in enumerate(cab) if est._n0(v) == n) for n in ('fundo', 'modulo', 'variedad'))
    out = {}
    for f in g[8:]:
        e = est._txt(f[cf]).strip().upper()
        if e not in ('ACP', 'QALI') or f[cm] in (None, '') or not f[cv] or not es_num(f[col['kg']]):
            continue
        r = out.setdefault((e, est._txt(f[cm]).strip(), nz(f[cv])), {'kg': 0.0, 'poda': None, 'ha': None, 'plantas': None, 'variedad': est._txt(f[cv]).strip()})
        r['kg'] += f[col['kg']]
        r['poda'] = int(f[col['poda']]) if es_num(f[col['poda']]) else r['poda']
        r['ha'] = f[cha] if es_num(f[cha]) else r['ha']
        r['plantas'] = f[cpl] if es_num(f[cpl]) else r['plantas']
    return out


def leer_curvas_y_formacion(ruta):
    """De «Curvas y Matrices»: las curvas {(fundo, variedad, poda): {sem: {semana: valor}}} y la formación {(variedad, poda): semanas} de la tabla de bloques."""
    ws = openpyxl.load_workbook(ruta, read_only=True, data_only=True)['Curvas y Matrices']
    curvas, formacion = {}, {}
    for r in ws.iter_rows(min_row=4, min_col=2, max_col=20, values_only=True):
        tipo, var, poda, form = r[0], r[3], r[6], r[7]
        if tipo == 'ACP' and var and es_num(poda) and es_num(form):
            formacion.setdefault((nz(var), int(poda)), int(form))
        var2, curva, sem, poda2, fundo = r[13], r[14], r[15], r[17], r[18]
        if var2 and es_num(curva) and es_num(sem) and es_num(poda2):
            curvas.setdefault((nz(fundo), nz(var2), int(poda2)), {'sem': {}})['sem'][int(sem)] = curva
    return curvas, formacion


def leer_semanal_qali(ruta):
    """De «Distribución Semanal»: kg por semana de cada (sector Q, variedad) de Qali y su total, {(Q1, apex): ({semana: kg}, total)}."""
    ws = openpyxl.load_workbook(ruta, read_only=True, data_only=True)['Distribución Semanal']
    filas = [list(r) for r in ws.iter_rows(min_row=1, max_row=400, max_col=80, values_only=True)]
    semanas = [int(v) for v in filas[8][9:] if es_num(v)][:52]
    ini = next(i for i, r in enumerate(filas) if r[1] == 'Acumulado ACP')
    out = {}
    for r in filas[ini + 1:]:
        if not (isinstance(r[1], str) and re.fullmatch(r'Q\d', r[1].strip())) or not r[4]:
            continue
        sem, tot = out.setdefault((r[1].strip(), nz(r[4])), ({}, [0.0]))
        for s, v in zip(semanas, r[9:9 + len(semanas)]):
            sem[s] = sem.get(s, 0.0) + (v if es_num(v) else 0.0)
        tot[0] += r[8] if es_num(r[8]) else 0.0
    return {k: (sem, tot[0]) for k, (sem, tot) in out.items()}


def qali_q1(filas, nov, aviso):
    """Qali Q1: en noviembre Rocío e Imperial salen y entran Apex y Sekoya Pop (con las hectáreas y plantas del F-PYA)."""
    q1 = [o for o in filas if es_qali(o) and modn(o['Mód']) == 'Q1']
    nuevas = [('apex', 'LIBRE', 'LIBRE', 'Rocío'), ('sekoya pop', 'NORTH BAY', 'SEKOYA', 'Imperial')]
    assert len(q1) == 2 and all(('QALI', 'Q1', n) in nov for n, *_ in nuevas), 'Q1 no tiene la forma esperada'
    for o, (n, lic, std, antes) in zip(q1, nuevas):
        r = nov[('QALI', 'Q1', n)]
        o.update({'Variedad': r['variedad'], 'ha': r['ha'] or 0, 'Plantas': r['plantas'] or 0, 'Licenciatario': lic, 'Licenciatario STD': std})
        o['t'], o['kg/Planta'] = r['kg'] / 1000, (r['kg'] / r['plantas'] if r['plantas'] else 0)
        aviso(f'27/28 Qali Q1: la fila {antes} de Programacion pasa a {r["variedad"]} ({r["kg"]:,.0f} kg); poda y condición se dejan como estaban (Qali no trae poda en noviembre).')


def escalar_kg(filas, nov, aviso):
    """Los kg de cada bloque a los de noviembre (escalando kg/planta y t); las líneas sueltas de noviembre van a los dos grupos «Test Block»."""
    claves_v4 = {clave(o) for o in filas}
    sueltas = {k: v for k, v in nov.items() if k[0] == 'ACP' and k not in claves_v4}
    nov[('ACP', '10', 'test block')] = {'kg': sum(v['kg'] for k, v in sueltas.items() if k[1] == '10')}
    nov[('ACP', 'I+D', 'test block')] = {'kg': sum(v['kg'] for k, v in sueltas.items() if k[1] != '10')}
    aviso(f'27/28 ACP: {len(sueltas)} líneas sueltas de noviembre (Mega, Incubadora, Test Block) van a los grupos «10 Test Block» ({nov[("ACP", "10", "test block")]["kg"]:,.0f} kg) e «I+D Test Block» ({nov[("ACP", "I+D", "test block")]["kg"]:,.0f} kg).')
    actual = {}
    for o in filas:
        actual[clave(o)] = actual.get(clave(o), 0) + (o['t'] or 0) * 1000
    sin_nov = []
    for o in filas:
        k = clave(o)
        if es_qali(o) and k[1] == 'Q1':
            continue  # ya quedó con los kg de noviembre en qali_q1
        if k not in nov:
            sin_nov.append(k)
        elif actual[k] > 0:
            f = nov[k]['kg'] / actual[k]
            o['t'] *= f
            o['kg/Planta'] *= f
    if sin_nov:
        aviso(f'27/28: bloques del V4 que noviembre no trae (se dejan igual): {sorted(set(sin_nov))}')
    return sum(v['kg'] for k, v in nov.items() if k not in sueltas)


def aplicar_poda(filas, curva, tiempos, nov, referencia, aviso):
    """Poda de noviembre (ACP) con su curva y su tiempo; la 53 se funde con la 52. `referencia` = (curvas, formación) de «Curvas y Matrices»."""
    curvas_f, formacion = referencia
    tiene = {(nz(c['Fundo']), nz(c['Variedad']), c['Sem_Poda']) for c in curva}
    tiempo = {(nz(t['Fundo']), nz(t['Variedad']), t['Sem_Poda']) for t in tiempos}
    cambios, no_cambia, agregadas = 0, [], []
    for o in filas:
        k = clave(o)
        if es_qali(o) or k[2] == 'test block' or k not in nov or not nov[k]['poda']:
            continue
        p = 52 if nov[k]['poda'] == 53 else nov[k]['poda']
        if p == o['Poda']:
            continue
        kc, kf = ('acp', k[2], p), (k[2], nov[k]['poda'])
        origen = kc if kc in curvas_f else ('acp', k[2], nov[k]['poda'])
        if kc not in tiene:
            if origen not in curvas_f or kf not in formacion:
                no_cambia.append((k, o['Poda'], nov[k]['poda']))
                continue
            curva.extend({'Fundo': 'ACP', 'Variedad': o['Variedad'], 'Sem_Poda': p, 'Item': i, 'Curva': v, 'Sector': None} for i, v in sorted(curvas_f[origen]['sem'].items()))
            tiene.add(kc)
            agregadas.append((o['Variedad'], p))
        if kc not in tiempo:
            tiempos.append({'Fundo': 'ACP', 'Variedad': o['Variedad'], 'Sem_Poda': p, 'Semanas_de_Formación': formacion[kf],
                            'Semanas_de_Cosecha': len(curvas_f[origen]['sem']), 'Semana_Campaña': 52})
            tiempo.add(kc)
        o['Poda'] = p
        cambios += 1
    aviso(f'27/28 ACP: poda de noviembre aplicada en {cambios} filas; curvas y tiempos agregados de «Curvas y Matrices» para {sorted(set(agregadas))}.')
    if no_cambia:
        aviso(f'27/28 ACP: sin curva o sin formación para la poda nueva, se deja la poda del V4: {no_cambia}')


def curvas_qali(exec_, qali_sem, nov, aviso):
    """Qali: curvas en ejecución del Año 27 con la distribución semanal de noviembre (Q1 cambia de variedades)."""
    nuevos = {('Q1', 'rocio'): ('Q1', 'apex'), ('Q1', 'imperial'): ('Q1', 'sekoya pop')}
    hechas = 0
    for e in [e for e in exec_ if e.get('Año') == 27]:
        actual = (e['Módulo'], nz(e['Variedad']))
        k = nuevos.get(actual, actual)
        if k not in qali_sem:
            aviso(f'27/28 Qali: sin distribución semanal de noviembre para {k}; se deja su curva anterior.')
            continue
        sem, total = qali_sem[k]
        semanas = [s for s in e if isinstance(s, int)]  # las claves de texto son Año, Módulo y Variedad; las enteras, las semanas
        base = sum(sem.get(s, 0.0) for s in semanas)
        if abs(base - total) > 1:
            aviso(f'27/28 Qali {k}: {total - base:,.0f} kg caen en semanas que la hoja «Curvas en ejecución» no tiene (se reparte el resto).')
        if k != actual:
            e['Variedad'] = nov[('QALI',) + k]['variedad']
        for s in semanas:
            e[s] = sem.get(s, 0.0) / base
        hechas += 1
    aviso(f'27/28 Qali: {hechas} curvas de «Curvas en ejecución» (Año 27) rehechas con la Distribución Semanal de noviembre.')


def parchar(prog, curva, tiempos, exec_, aviso, fpya):
    nov = leer_historico_nov(fpya)
    filas = [o for o in prog if o['Campaña'] == CAMP]
    antes = sum(o['t'] or 0 for o in filas) * 1000
    qali_q1(filas, nov, aviso)
    esperado = escalar_kg(filas, nov, aviso)
    aplicar_poda(filas, curva, tiempos, nov, leer_curvas_y_formacion(fpya), aviso)
    curvas_qali(exec_, leer_semanal_qali(fpya), nov, aviso)
    aviso(f'27/28: kg del V4 {antes:,.0f} → noviembre {sum(o["t"] or 0 for o in filas) * 1000:,.0f} (F-PYA «Ppto Nov» del Histórico Cosecha: {esperado:,.0f}).')
    return prog, curva, tiempos, exec_, esperado  # `esperado` (total del F-PYA) es la cifra de control de 27/28


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--fpya', required=True, help='F-PYA.001 de noviembre (solo lectura)')
    ap.add_argument('--salida', required=True, help='archivo estándar que se crea (no puede existir)')
    ap.add_argument('--forecast', default=os.path.join(RAIZ, 'archivos', 'automatización del forecast_V4_andrea_sept_qali.xlsx'))
    ap.add_argument('--siembra', default=os.path.join(RAIZ, 'archivos', 'Fechas_Siembra.xlsx'))
    ap.add_argument('--plantilla', required=True, help='dónde dejar la plantilla que escribe estandarizar_archivo (no tocar la del proyecto)')
    ap.add_argument('--control', action='append', default=[], metavar='CAMPAÑA=KG', help='cifra oficial de otra campaña, p. ej. 26/27=18727481 (la de 27/28 se toma del total del F-PYA)')
    a = ap.parse_args()
    assert not os.path.exists(a.salida), 'la salida ya existe (no se sobrescribe)'
    leer, leer_control, control = est.read_forecast, est.leer_control, {}

    def read_forecast(path, aviso):
        prog, curva, tiempos, exec_, wish = leer(path, aviso)
        prog, curva, tiempos, exec_, control[CAMP] = parchar(prog, curva, tiempos, exec_, aviso, a.fpya)
        return prog, curva, tiempos, exec_, wish

    est.read_forecast = read_forecast
    est.leer_control = lambda opciones, prog, aviso: leer_control(opciones + [f'{c}={kg:.0f}' for c, kg in control.items()], prog, aviso)
    sys.argv = ['estandarizar_archivo.py', '--forecast', a.forecast, '--siembra', a.siembra, '--salida', a.salida, '--plantilla', a.plantilla] + [x for c in a.control for x in ('--control', c)]
    est.main()


if __name__ == '__main__':
    main()
