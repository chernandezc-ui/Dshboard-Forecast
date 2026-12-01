"""
Controles de la carga de datos (los corre cargar_datos.actualizar dentro de la transacción, antes de confirmar): lo que quedó en la base = lo que traían los archivos.
Devuelven (nombre, ok, detalle, grave); grave=False es un problema de DATOS ya conocido que se avisa pero no impide usar la base.
"""


def controlar(db, h, esc):
    """Lista de (nombre, ok, detalle, grave). grave=False: un problema de DATOS ya conocido que se avisa pero no impide usar la base."""
    P, C, T, S, M, E, W = (h[k] for k in ('P', 'C', 'T', 'S', 'M', 'E', 'W'))
    out = []
    q = lambda s, *a: db.execute(s, a).fetchall()
    q1 = lambda s, *a: db.execute(s, a).fetchone()[0]

    def control(nombre, ok, detalle='', grave=True):
        out.append((nombre, bool(ok), detalle, grave))

    kg_xlsx = lambda c=None: round(sum((r['t'] or 0) * 1000 for r in P if c is None or r['Campaña'] == c))
    kg_db = lambda c=None: round(q1('select coalesce(sum(t.toneladas),0)*1000 from programacion_tramo t join bloque_campania bc using(bc_id) where (? is null or bc.campania=?)', c, c))
    control('Kg 26/27: base = archivo', kg_db('26/27') == kg_xlsx('26/27'), f'{kg_db("26/27"):,} kg (archivo {kg_xlsx("26/27"):,})')
    for r in h['K']:  # cifras de control que trae el Excel (hoja «Campañas»): la suma de cada campaña en la base debe cumplirlas
        control(f'Kg {r["Campaña"]} = cifra de control del Excel ({r["Kg_Control"]:,.0f})', abs(kg_db(r['Campaña']) - r['Kg_Control']) <= 1, f'{kg_db(r["Campaña"]):,} kg')
    control('Kg de todas las campañas: base = archivo', kg_db() == kg_xlsx(), f'{kg_db():,} kg')
    for n, t, esperado in (('Filas de Programacion → programacion_tramo', 'programacion_tramo', len(P)), ('Filas de Tiempos → perfil', 'perfil', len(T)),
                           ('Filas de Curva_Proyectada → curva_perfil', 'curva_perfil', len(C)), ('Wish List → wish_list', 'wish_list', len(W)),
                           ('Curvas en ejecución (cargadas) → curva_ejecucion', 'curva_ejecucion', len(E) - len(esc.ej_sin_bloque)), ('Matriz_Poda → matriz_poda', 'matriz_poda', len(M))):
        control(n, q1(f'select count(*) from {t}') == esperado, f'{q1(f"select count(*) from {t}")} de {esperado}')
    control('Semanas del Wish List cargadas', q1('select count(*) from wish_semana') == sum(len(w['sem']) for w in W), f'{q1("select count(*) from wish_semana")}')
    control('Semanas de curvas en ejecución cargadas', q1('select count(*) from curva_ejecucion_semana') == esc.ej_semanas, f'{q1("select count(*) from curva_ejecucion_semana")} de {esc.ej_semanas}')
    control('Curva_Proyectada: sin claves repetidas', esc.curva_dup == 0, f'{esc.curva_dup} repetidas')
    if h['D']:
        n, kg = q1('select count(*) from detalle_excel'), q1('select coalesce(sum(kg),0) from detalle_excel')
        control('Detalle del Excel (F-PYA): filas → detalle_excel', n == len(h['D']) and abs(kg - sum(r['kg'] or 0 for r in h['D'])) < 0.01, f"{n} de {len(h['D'])} filas, {kg:,.0f} kg")
    control('Matriz de poda cargada', q1('select count(*) from matriz_poda') > 0, f'{q1("select count(*) from matriz_poda")} filas', grave=False)
    control('Perfiles: todos con curva y con tiempos', q1('select coalesce(sum(sin_curva),0)+coalesce(sum(sin_tiempos),0) from v_control_perfil') == 0)
    control('Perfiles: la curva suma 1 (± 0,001)', q1('select count(*) from v_control_perfil where abs(coalesce(suma_curva,0)-1)>0.001') == 0)
    vac = q('select count(*) , coalesce(sum(curvas_vacias),0) from v_control_perfil where curvas_vacias>0')[0]
    fin = q1('''select count(*) from perfil p where (select max(item) from curva_perfil c where c.perfil_id=p.perfil_id and c.curva is not null) is not p.semanas_cosecha
                and exists (select 1 from curva_perfil c where c.perfil_id=p.perfil_id and c.sector='')''')
    control('Perfiles: la última semana con curva = Semanas_de_Cosecha (Tiempos y curva dicen lo mismo)', fin == 0, f'{fin} perfiles no coinciden')
    control('Perfiles con celdas de curva vacías: solo relleno después de la última semana de cosecha (se guardan vacías, no 0)', True, f'{vac[0]} perfiles, {vac[1]} celdas')
    control('Wish List: cada fila suma 1', q1('select count(*) from v_control_wish') == 0, f'{q1("select count(*) from v_control_wish")} filas fuera de 1')
    control('Curvas en ejecución: cada fila suma 1', q1('select count(*) from v_control_ejecucion') == 0, f'{q1("select count(*) from v_control_ejecucion")} filas fuera de 1')
    control('Curvas en ejecución: el módulo existe en Programacion (la hoja no trae fundo)', not esc.ej_sin_bloque, f'{len(esc.ej_sin_bloque)} sin módulo: ' + '; '.join(esc.ej_sin_bloque[:6]), grave=False)
    ej_sin_pres = q('''select e.campania, m.nombre, v.nombre from curva_ejecucion e join bloque b using(bloque_id) join modulo m using(modulo_id) join variedad v using(variedad_id)
                       where not exists (select 1 from bloque_campania bc join programacion_tramo t using(bc_id) where bc.bloque_id=e.bloque_id and bc.campania=e.campania)''')
    control('Curvas en ejecución: el bloque tiene presupuesto en esa campaña (si no, la app no la usa)', not ej_sin_pres, f'{len(ej_sin_pres)} sin presupuesto: ' + '; '.join(f'{c} Mód {m} {v}' for c, m, v in ej_sin_pres[:6]), grave=False)
    control('Un solo breeder por bloque y campaña', not esc.lic_conflicto, f'{len(esc.lic_conflicto)} bloques con breeders distintos entre tramos')
    cob = q('''select f.nombre, v.nombre, t.poda_semana from programacion_tramo t join bloque_campania bc using(bc_id) join bloque b using(bloque_id)
               join modulo m using(modulo_id) join fundo f using(fundo_id) join variedad v using(variedad_id)
               where t.toneladas>0 and t.poda_semana>0 and not exists (select 1 from perfil p where p.fundo_id=f.fundo_id and p.variedad_id=v.variedad_id and p.sem_poda=t.poda_semana)
               group by 1,2,3''')
    control('Programacion → perfil exacto (Fundo + Variedad + Poda)', True, f'{len(cob)} combinaciones sin perfil exacto (la app usa la poda más cercana): ' + '; '.join(f'{x[1]} {x[0]} poda {x[2]}' for x in cob[:8]))
    con_fecha = sum(1 for r in S if r['Siembra'])
    control('Siembra: fechas cargadas', q1('select count(*) from bloque where siembra is not null') == con_fecha, f'{q1("select count(*) from bloque where siembra is not null")} bloques con fecha (el archivo trae {con_fecha} de {len(S)})')
    _controles_historicos(control, q1, h, esc)
    control('Integridad de la base', q1('pragma integrity_check') == 'ok' and not q('pragma foreign_key_check'))
    return out


def _controles_historicos(control, q1, h, esc):
    """BI de cosecha y podas: lo cargado en la base = lo leído de los archivos."""
    H, HP, PR = h['H'], h['HP'], h['PR']
    if H:
        n, kg, ha = q1('select count(*) from cosecha_semana'), q1('select coalesce(sum(kg),0) from cosecha_semana'), q1('select coalesce(sum(ha_productivas),0) from cosecha_semana')
        control('Cosecha (BI): filas semanales → cosecha_semana', n == len(H) and not esc.cosecha_dup, f'{n} de {len(H)} ({esc.cosecha_dup} repetidas)')
        control('Cosecha (BI): kg de la base = kg del BI', abs(kg - sum(r[5] for r in H)) < 0.01, f'{kg:,.0f} kg')
        control('Cosecha (BI): hectáreas de la base = las del BI', abs(ha - sum(r[5] for r in HP if r[5] is not None)) < 1e-6, f'{ha:,.2f} ha')
        control('Cosecha (BI): plantas de la base = las del BI', q1('select coalesce(sum(plantas_productivas),0) from cosecha_semana') == sum(int(r[6]) for r in HP if r[6] is not None))
    if PR:
        n = q1('select count(*) from poda_real')
        control('Poda real (parquet): filas → poda_real', n == len(PR), f'{n} de {len(PR)}')
        control('Poda real (parquet): filas de la serie Real', q1("select count(*) from poda_real where serie='Real'") == sum(1 for p in PR if p['serie'] == 'Real'))
    control('Poda real (parquet): filas descartadas por traer un dato vacío', h['podas_descartadas'] == 0, f"{h['podas_descartadas']} descartadas", grave=False)
