"""
Prueba de cargar_datos.py y de la API de datos de servidor.py (usa los archivos reales de archivos/ y una base temporal; no toca datos/dashboard.db ni ningún archivo).

Comprueba:
  1. La primera carga: tablas, kilos (26/27 = 18.727.481) y los controles.
  2. Que la segunda no hace nada (huella) y que --forzar deja la base idéntica.
  3. Que un archivo con un control grave roto NO se carga y la base anterior queda intacta.
  4. Que el trabajo de la persona (precio, escenario) sobrevive a una recarga.
  5. Que lo que entrega la API es lo mismo que dicen las hojas del Excel (mismas filas, mismo orden, mismos valores).
  6. El servidor de punta a punta: /api/datos/estado y /api/datos/estandar, y que rechaza un Host ajeno.

Uso (desde la carpeta del proyecto):  python_portable\\python.exe docs\\herramientas\\test_cargar_datos.py
"""
import hashlib
import http.client
import json
import os
import sqlite3
import sys
import tempfile
import threading
import warnings
from http.server import ThreadingHTTPServer

import openpyxl

warnings.filterwarnings('ignore')
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
sys.path.insert(0, RAIZ)
import cargar_datos  # noqa: E402
import servidor  # noqa: E402

ARCHIVOS = os.path.join(RAIZ, 'archivos')
fallas = []


def ok(cond, msg):
    print(('  OK    ' if cond else '  FALLA ') + msg)
    if not cond:
        fallas.append(msg)


def huella_tablas(ruta):
    """Hash del contenido de las tablas de datos (en orden de fila): dos bases con el mismo contenido dan lo mismo."""
    con = sqlite3.connect(f'file:{ruta}?mode=ro', uri=True)
    try:
        d = hashlib.sha256()
        for t in cargar_datos.TABLAS_DATOS:
            for r in con.execute(f'select * from {t} order by rowid'):
                d.update(repr(r).encode())
        return d.hexdigest()
    finally:
        con.close()


def casi(a, b):
    if a is None or b is None:
        return a is None and b is None
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= 1e-6 * max(1.0, abs(a), abs(b))
    return a == b


tmp = tempfile.TemporaryDirectory()
db = os.path.join(tmp.name, 'dashboard.db')

print('1. Primera carga')
inf = cargar_datos.actualizar(db, ARCHIVOS)
ok(inf['estado'] == 'cargado' and inf['ok'], f"estado {inf['estado']}")
ok(inf['kg'].get('26/27') == 18727481, f"kg 26/27 = {inf['kg'].get('26/27'):,}")
ok(inf['tablas']['programacion_tramo'] == 355 and inf['tablas']['curva_perfil'] == 6411 and inf['tablas']['perfil'] == 224, 'filas: 355 de Programacion, 6.411 de curva, 224 perfiles')
ok(inf['tablas']['wish_list'] == 87 and inf['tablas']['curva_ejecucion'] == 81 and inf['tablas']['matriz_poda'] == 300, 'filas: 87 del Wish List, 81 curvas en ejecución, 300 de la matriz')
ok(all(c['ok'] for c in inf['controles'] if c['grave']), f"{sum(c['ok'] for c in inf['controles'])} de {len(inf['controles'])} controles bien, ninguno grave roto")
base = huella_tablas(db)

print('2. Huella')
ok(cargar_datos.actualizar(db, ARCHIVOS)['estado'] == 'omitido', 'la segunda no carga nada')
ok(cargar_datos.actualizar(db, ARCHIVOS, forzar=True)['estado'] == 'cargado' and huella_tablas(db) == base, 'con --forzar vuelve a cargar y la base queda idéntica')

print('3. Un control grave roto no se carga')
est, _ = cargar_datos.encontrar_fuentes(ARCHIVOS)
roto_dir = os.path.join(tmp.name, 'roto')
os.makedirs(roto_dir)
wb = openpyxl.load_workbook(est)
ws = wb['Programacion']
cab = [c.value for c in ws[1]]
fila = next(i for i, r in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2) if r[cab.index('Campaña')] == '26/27')
ws.cell(row=fila, column=cab.index('t') + 1).value += 1000  # 1.000 toneladas de más: ya no coincide con la cifra de control de la hoja Campañas
wb.save(os.path.join(roto_dir, 'Presupuesto_Estandar_roto.xlsx'))
antes_huella = cargar_datos.ultima_huella(db)
inf2 = cargar_datos.actualizar(db, roto_dir)
ok(inf2['estado'] == 'fallo' and not inf2['ok'], f"estado {inf2['estado']}")
ok(any(c['grave'] and not c['ok'] and 'cifra de control' in c['nombre'] for c in inf2['controles']), 'falló el control «Kg 26/27 = cifra de control del Excel»')
ok(huella_tablas(db) == base and cargar_datos.ultima_huella(db) == antes_huella, 'la base anterior quedó intacta (mismas tablas y misma huella)')

print('4. El trabajo de la persona sobrevive')
import trabajo_bd  # noqa: E402
trabajo_bd.guardar(db, {'precios': {'convencional': [None] * 19 + [7.5]},
                        'escenarios': [{'id': 's1', 'name': 'Mi escenario', 'color': '#e91e63', 'overrides': {'ACP|26/27|1|Sekoya Pop|Convencional': {'targetPrune': 5, 'targetYield': None}}}]})
cargar_datos.actualizar(db, ARCHIVOS, forzar=True)  # antes (v5) un ajuste con bc_id hacía fallar la recarga
con = sqlite3.connect(db)
ok(con.execute('select usd_kg from precio').fetchall() == [(7.5,)] and con.execute('select nombre from escenario').fetchall() == [('Mi escenario',)], 'el precio y el escenario siguen ahí tras recargar')
ok(con.execute('select clave, poda_objetivo from escenario_ajuste').fetchall() == [('ACP|26/27|1|Sekoya Pop|Convencional', 5)], 'y su ajuste (por clave natural) también, sin chocar con la recarga')
con.close()
ok(huella_tablas(db) == base, 'y las tablas de datos quedaron como antes')
con = sqlite3.connect(db)
con.execute('pragma user_version = 5')  # como una base hecha por la versión anterior del programa: aunque los archivos no cambiaron, hay que volver a cargar
con.commit()
con.close()
inf4 = cargar_datos.actualizar(db, ARCHIVOS)
con = sqlite3.connect(db)
ok(inf4['estado'] == 'cargado' and con.execute('pragma user_version').fetchone()[0] == cargar_datos.VERSION_ESQUEMA, 'una base de otra versión del esquema se actualiza sola aunque los archivos no cambiaran')
con.close()
ok(huella_tablas(db) == base, 'y las tablas de datos siguen iguales')

print('5. La API entrega lo que dicen las hojas del Excel')
avisos = []
hojas = cargar_datos.leer_hojas(est, cargar_datos.encontrar_fuentes(ARCHIVOS)[1], avisos)
api = servidor.leer_estandar(db)
P, A = hojas['P'], api['programacion']
ok(len(A) == len(P), f'Programacion: {len(A)} filas de {len(P)}')
malas = []
for i, (r, a) in enumerate(zip(P, A)):
    pares = [(r['Campaña'], a['Campaña']), (str(r['Fundo']).lower(), a['Fundo'].lower()), (cargar_datos.modulo_txt(r['Mód']), a['Mód']), (cargar_datos.clave(r['Variedad']), cargar_datos.clave(a['Variedad'])),
             (r['Condición'], a['Condición']), (r['ha'], a['ha']), (r['Plantas'], a['Plantas']), (r['t'] or 0, a['t']), (r['Poda'], a['Poda']), (r.get('Licenciatario STD'), a['Licenciatario STD']),
             (r.get('Licenciatario'), a['Licenciatario']), (cargar_datos.num(r.get('Instalación')), a['Instalación']), (r['Año'], a['Año'])]
    if not all(casi(x, y) for x, y in pares):
        malas.append(i)
ok(not malas, f'Programacion: misma campaña, fundo, módulo, variedad, condición, ha, plantas, t, poda, breeder e instalación en las {len(P)} filas' + (f' (distintas: {malas[:5]})' if malas else ''))
C, A = hojas['C'], api['curva_proyectada']
ok(len(A) == len(C) and all(str(r['Fundo']).lower() == a['Fundo'].lower() and cargar_datos.clave(r['Variedad']) == cargar_datos.clave(a['Variedad']) and r['Sem_Poda'] == a['Sem_Poda'] and r['Item'] == a['Item'] and casi(r['Curva'], a['Curva']) and (r.get('Sector') or '') == a['Sector'] for r, a in zip(C, A)),
   f'Curva_Proyectada: las {len(C)} filas, en el mismo orden y con los mismos valores')
T, A = hojas['T'], api['tiempos']
ok(len(A) == len(T) and all(str(r['Fundo']).lower() == a['Fundo'].lower() and cargar_datos.clave(r['Variedad']) == cargar_datos.clave(a['Variedad']) and r['Sem_Poda'] == a['Sem_Poda'] and casi(r['Semanas_de_Formación'], a['Semanas_de_Formación']) and casi(r.get('Semanas_de_Cosecha'), a['Semanas_de_Cosecha']) for r, a in zip(T, A)),
   f'Tiempos: las {len(T)} filas, en el mismo orden y con los mismos valores')
E, A = hojas['E'], api['curvas_ejecucion']
E_ok = [r for r in E if cargar_datos.modulo_txt(r['Módulo']).lower() not in ('test block', 'test', 'test block varios') and r['sem'] and any(
    cargar_datos.modulo_txt(p['Mód']).lower() == cargar_datos.modulo_txt(r['Módulo']).lower() for p in P)]
ok(len(A) == len(E_ok) == 81, f'Curvas en ejecución: {len(A)} curvas (las que tienen su módulo en Programacion)')
ok(all(cargar_datos.modulo_txt(r['Módulo']) == a['Módulo'] and int(r['Año']) == a['Año'] and all(casi(v, a['semanas'][str(w)]) for w, v in r['sem'].items()) for r, a in zip(E_ok, A)),
   'Curvas en ejecución: mismo módulo, año y las 52 semanas de cada curva')
W, A = hojas['W'], api['wish_list']
ok(len(A) == len(W) and all(int(r['Año']) == a['Año'] and r['STD'] == a['Licenciatario_STD'] and (r['Detallado'] or '') == a['Licenciatario_Detallado'] and r['Condicion'] == a['Condicion']
                            and abs((r['Aporte'] or 0) - (a['Aporte_Licenciatario'] or 0)) < 1e-6 and all(casi(v, a['semanas'][str(w)]) for w, v in r['sem'].items()) for r, a in zip(W, A)),
   f'Wish List: las {len(W)} filas con sus semanas (el aporte, a 6 decimales)')
ok(len(api['fechas_siembra']) == 45 and len(api['matriz_poda']) == 300, f"siembra {len(api['fechas_siembra'])} (45 con fecha de 50) y matriz de poda {len(api['matriz_poda'])}")
est_datos = servidor.estado_datos(db, inf)
ok(est_datos['ultima_carga']['kg']['26/27'] == 18727481 and est_datos['al_iniciar']['estado'] == 'cargado', 'estado_datos trae el informe de la última carga')

print('6. El servidor de punta a punta')


class Prueba(servidor.DevHTTPRequestHandler):
    db_datos = db
    carga_inicio = inf


srv = ThreadingHTTPServer(('127.0.0.1', 0), Prueba)
puerto = srv.server_address[1]
hilo = threading.Thread(target=srv.serve_forever, daemon=True)
hilo.start()


def pedir(ruta, host='localhost'):
    c = http.client.HTTPConnection('127.0.0.1', puerto, timeout=30)
    c.request('GET', ruta, headers={'Host': f'{host}:{puerto}'})
    r = c.getresponse()
    cuerpo = r.read()
    c.close()
    return r.status, cuerpo


try:
    s, b = pedir('/api/datos/estado')
    ok(s == 200 and json.loads(b)['ultima_carga']['kg']['26/27'] == 18727481, f'/api/datos/estado → {s}')
    s, b = pedir('/api/datos/estandar')
    j = json.loads(b)
    ok(s == 200 and len(j['programacion']) == 355 and len(j['curva_proyectada']) == 6411 and len(j['tiempos']) == 224, f'/api/datos/estandar → {s}, {len(b) // 1024} KB')
    ok(pedir('/api/datos/estandar', host='ejemplo.com')[0] == 403, 'un Host ajeno recibe 403')
    ok(pedir('/api/datos/otra')[0] == 404, 'una ruta desconocida recibe 404')
    Prueba.db_datos = os.path.join(tmp.name, 'no_existe.db')
    s, b = pedir('/api/datos/estado')
    ok(s == 404 and 'error' in json.loads(b), 'sin base cargada responde 404 con el motivo')
finally:
    srv.shutdown()
    srv.server_close()
    tmp.cleanup()

print()
print('TODO BIEN' if not fallas else f'FALLARON {len(fallas)}: ' + '; '.join(fallas))
sys.exit(1 if fallas else 0)
