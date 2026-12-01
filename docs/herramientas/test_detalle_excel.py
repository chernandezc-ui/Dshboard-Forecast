"""
Prueba del detalle del Excel de presupuesto (F-PYA.001, hoja «Histórico Cosecha») en la base: lectura, carga, API y cambio de esquema.
Usa los archivos reales de archivos/ y bases temporales; no toca datos/dashboard.db ni ningún archivo de archivos/.

Comprueba:
  1. La lectura (estandarizar_archivo.read_detalle) da lo mismo que daba la página al subir el Excel a mano: 247 filas y la huella FNV de JSON.stringify(rows) medida en el
     navegador antes de retirar la subida manual (582d8e1e); más un libro pequeño con los casos de la lectura (rótulo «2019», módulo numérico, fundo ajeno, celdas vacías).
  2. La carga: tabla detalle_excel, informe, control, huella estable al volver a cargar y «omitido» la segunda vez.
  3. Sin F-PYA: la tabla queda vacía, se avisa y todo lo demás se carga igual.
  4. Una base de la versión anterior (v7, sin la tabla) con los mismos archivos se actualiza a la vigente SIN recargar (migración aditiva), trae el detalle y conserva el trabajo de la persona.
  5. La migración aditiva sin presupuesto estandarizado (como hoy) ni BI ni parquet: solo cambian detalle_excel, el informe y user_version; respaldo; idempotente; sin F-PYA queda la tabla vacía
     con aviso; una base v8 sin la tabla se completa; una recarga completa forzada sigue como siempre.
  6. La API: /api/datos/estandar trae `detalle_excel` (con la forma de XDET.rows), /api/datos/detalle_excel y que una base v7 no rompe la respuesta.

Si archivos/ no trae Presupuesto_Estandar_*.xlsx (el presupuesto estandarizado), se genera uno de prueba en una carpeta temporal con estandarizar_archivo.py a partir del forecast y
las fechas de siembra de archivos/; si tampoco están, las partes 2 a 6 se informan como «no medido».

Uso (desde la carpeta del proyecto):  python_portable\\python.exe docs\\herramientas\\test_detalle_excel.py
"""
import contextlib
import glob
import hashlib
import http.client
import io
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
import estandarizar_archivo  # noqa: E402
import servidor  # noqa: E402
import trabajo_bd  # noqa: E402

ARCHIVOS = os.path.join(RAIZ, 'archivos')
HUELLA_NAVEGADOR = '582d8e1e'  # FNV-1a de JSON.stringify(rows) que dio el navegador con loadExcelDetailFile(F-PYA) antes de quitar la subida manual
fallas = []


def ok(cond, msg):
    print(('  OK    ' if cond else '  FALLA ') + msg)
    if not cond:
        fallas.append(msg)


def fnv(filas):
    """FNV-1a de 32 bits de JSON.stringify(filas) como lo escribe JavaScript (sin espacios; 52.0 se escribe 52)."""
    quitar = lambda v: int(v) if isinstance(v, float) and v.is_integer() else v
    texto = json.dumps([{k: quitar(v) for k, v in f.items()} for f in filas], ensure_ascii=False, separators=(',', ':'))
    h = 0x811c9dc5
    for c in texto:
        h = ((h ^ ord(c)) * 0x01000193) & 0xFFFFFFFF
    return f'{h:08x}'


def tablas_datos(ruta):
    con = sqlite3.connect(f'file:{ruta}?mode=ro', uri=True)
    try:
        d = hashlib.sha256()
        for t in cargar_datos.TABLAS_DATOS:
            for r in con.execute(f'select * from {t} order by rowid'):
                d.update(repr(r).encode())
        return d.hexdigest()
    finally:
        con.close()


_est, fpyas = cargar_datos.encontrar_fuentes(ARCHIVOS)
tmp = tempfile.TemporaryDirectory()

print('1. La lectura del F-PYA.001')
if not fpyas:
    ok(False, 'no hay un F-PYA.001 en archivos/')
    sys.exit(1)
fpya = fpyas[0]
avisos = []
filas = estandarizar_archivo.read_detalle(fpya, avisos.append)
ok(len(filas) == 247 and not avisos, f'{len(filas)} filas del F-PYA ({os.path.basename(fpya)[:40]}…), sin avisos')
ok(fnv(filas) == HUELLA_NAVEGADOR, f'la huella de las filas ({fnv(filas)}) es la que dio el navegador ({HUELLA_NAVEGADOR})')
ok(sorted({f['campaign'] for f in filas}) == ['16/17', '17/18', '18/19', '19/20', '20/21', '21/22', '22/23', '23/24', '24/25', '25/26'], 'diez campañas, de 16/17 a 25/26')
ok(all(list(f) == ['empresa', 'module', 'variety', 'campaign', 'poda', 'semCamp', 'cond', 'kg', 'tha', 'kpl'] for f in filas), 'cada fila tiene las claves de XDET.rows, en su orden')
ok(estandarizar_archivo.read_detalle(fpya, avisos.append) == filas, 'leer dos veces da lo mismo')

mini = os.path.join(tmp.name, 'mini.xlsx')
wb = openpyxl.Workbook()
ws = wb.active
ws.title = 'Histórico Cosecha'
ws.append([None, None, None, 2019, None, None, '20/21', None, None, '20/21', 'kg'])
ws.append(['Fundo', 'Módulo', 'Variedad', 'Poda', 'Sem. de campaña', 'kg', 'Poda', 'Condición', 'kg', 'Poda', 'kg'])
ws.append(['ACP', 13.1, ' Sekoya Pop ', 20, 30, 1000.5, 21, 'Orgánico ', 2000, 99, 99])
ws.append(['OTRA', 1, 'A', 1, 1, 1, 1, 'x', 1, 1, 1])
ws.append(['qali', 'Q3', 'Kestrell', None, None, 5, None, None, None, None, None])
ws.append(['ACP', 4.0, 'Biloxi', None, None, None, None, None, None, None, None])
ws.append(['ACP', None, 'Sin módulo', 1, 1, 1, 1, 1, 1, 1, 1])
wb.save(mini)
esperado = [
    {'empresa': 'ACP', 'module': '13.1', 'variety': 'Sekoya Pop', 'campaign': '19/20', 'poda': 20, 'semCamp': 30, 'cond': None, 'kg': 1000.5, 'tha': None, 'kpl': None},
    {'empresa': 'ACP', 'module': '13.1', 'variety': 'Sekoya Pop', 'campaign': '20/21', 'poda': 21, 'semCamp': None, 'cond': 'Orgánico', 'kg': 2000, 'tha': None, 'kpl': None},
    {'empresa': 'QALI', 'module': 'Q3', 'variety': 'Kestrell', 'campaign': '19/20', 'poda': None, 'semCamp': None, 'cond': None, 'kg': 5, 'tha': None, 'kpl': None},
]
ok(estandarizar_archivo.read_detalle(mini, avisos.append) == esperado, 'libro pequeño: rótulo 2019 → 19/20, módulo 13.1, solo ACP y QALI, un rótulo repetido no pisa al primero, filas sin dato o sin módulo fuera')
sin_hoja = os.path.join(tmp.name, 'sin_hoja.xlsx')
wb2 = openpyxl.Workbook()
wb2.active.title = 'Otra'
wb2.save(sin_hoja)
av = []
ok(estandarizar_archivo.read_detalle(sin_hoja, av.append) == [] and len(av) == 1, 'sin la hoja: lista vacía y un aviso')

# El presupuesto estandarizado: el de archivos/ o uno de prueba armado con los archivos de origen
est = _est
if est is None:
    forecast = next(iter(glob.glob(os.path.join(ARCHIVOS, 'automatizaci*forecast*.xlsx'))), None)
    siembra = os.path.join(ARCHIVOS, 'Fechas_Siembra.xlsx')
    if forecast and os.path.exists(siembra):
        carpeta_est = os.path.join(tmp.name, 'est')
        os.makedirs(carpeta_est)
        est = os.path.join(carpeta_est, 'Presupuesto_Estandar_prueba.xlsx')
        argv, sys.argv = sys.argv, ['estandarizar_archivo.py', '--forecast', forecast, '--siembra', siembra, '--matriz', fpya, '--salida', est,
                                    '--plantilla', os.path.join(carpeta_est, 'plantilla.xlsx')]
        with contextlib.redirect_stdout(io.TextIOWrapper(io.BytesIO(), encoding='utf-8')):
            estandarizar_archivo.main()
        sys.argv = argv
        print(f'  (archivos/ no trae Presupuesto_Estandar_*.xlsx: se armó uno de prueba con {os.path.basename(forecast)})')
if est is None:
    print('2 a 6. No medido: no hay presupuesto estandarizado ni forecast con qué armar uno.')
    print('\nVERIFICACIÓN INSUFICIENTE' if not fallas else 'FALLARON ' + '; '.join(fallas))
    sys.exit(1 if fallas else 2)

print('2. La carga en la base')
db = os.path.join(tmp.name, 'dashboard.db')
inf = cargar_datos.actualizar(db, ARCHIVOS, xlsx=est, fpya=[fpya])
ok(inf['estado'] == 'cargado' and inf['ok'], f"estado {inf['estado']}")
ok(inf['tablas']['detalle_excel'] == 247 and inf['detalle'] == os.path.basename(fpya), f"detalle_excel = {inf['tablas']['detalle_excel']} filas, origen {inf['detalle'][:30]}…")
ok(any(c['nombre'].startswith('Detalle del Excel') and c['ok'] for c in inf['controles']), 'el control «Detalle del Excel» salió bien')
con = sqlite3.connect(db)
ok(con.execute('pragma user_version').fetchone()[0] == trabajo_bd.VERSION_ESQUEMA == 8, 'la base es del esquema 8')
ok(con.execute("select filas from carga where tabla='detalle_excel'").fetchone() == (247,), 'la tabla carga anota las 247 filas')
con.close()
base = tablas_datos(db)
ok(cargar_datos.actualizar(db, ARCHIVOS, xlsx=est, fpya=[fpya])['estado'] == 'omitido', 'la segunda carga no hace nada (misma huella: el F-PYA entra en ella)')
ok(cargar_datos.actualizar(db, ARCHIVOS, xlsx=est, fpya=[fpya], forzar=True)['estado'] == 'cargado' and tablas_datos(db) == base, 'con --forzar vuelve a cargar y la tabla queda idéntica')
api = servidor.leer_estandar(db)
ok(api['detalle_excel'] == filas and fnv(api['detalle_excel']) == HUELLA_NAVEGADOR, 'lo que entrega la API (leer_estandar) es lo mismo que las filas del Excel, con la misma huella')
ok(api['origen']['detalle'] == os.path.basename(fpya), 'origen.detalle dice de qué F-PYA salió')
d2 = servidor.detalle_excel(db)
ok(d2['filas'] == filas and d2['archivo'] == os.path.basename(fpya), 'detalle_excel() trae {archivo, filas}')

print('3. Sin F-PYA')
db_sin = os.path.join(tmp.name, 'sin.db')
inf_sin = cargar_datos.actualizar(db_sin, ARCHIVOS, xlsx=est, fpya=[])
ok(inf_sin['estado'] == 'cargado' and inf_sin['tablas']['detalle_excel'] == 0 and inf_sin['detalle'] is None, 'se carga el resto y detalle_excel queda vacía')
ok(any('Sin detalle del Excel' in a for a in inf_sin['avisos']), 'y se avisa')
api_sin = servidor.leer_estandar(db_sin)
ok(api_sin['detalle_excel'] == [] and api_sin['origen']['detalle'] is None and len(api_sin['programacion']) > 0, 'la API devuelve lista vacía (la clave está) y el resto intacto')
ok(servidor.detalle_excel(db_sin) == {'archivo': None, 'filas': []}, 'detalle_excel() devuelve {archivo: None, filas: []}')

print('4. Una base v7 con los mismos archivos se actualiza sin recargar y conserva el trabajo de la persona')
trabajo_bd.guardar(db, {'precios': {'convencional': [None] * 19 + [7.5]}, 'tiposAnio': {'26/27': 0},
                        'escenarios': [{'id': 's1', 'name': 'Mi escenario', 'color': '#e91e63', 'overrides': {'ACP|26/27|1|Sekoya Pop|Convencional': {'targetPrune': 5, 'targetYield': None}}}]})


def trabajo(ruta):
    c = sqlite3.connect(f'file:{ruta}?mode=ro', uri=True)
    try:
        d = {t: c.execute(f'select * from {t} order by 1,2').fetchall() for t in trabajo_bd.TABLAS_TRABAJO}
        d['parametro'] = c.execute("select clave, valor from parametro where clave like 'trabajo%' order by 1").fetchall()
        return d
    finally:
        c.close()


antes = trabajo(db)
ok(len(antes['escenario']) == 1 and len(antes['precio']) == 1 and len(antes['tipo_anio']) == 1, 'hay un escenario, un precio y un tipo de año guardados')
con = sqlite3.connect(db)
con.executescript('drop table detalle_excel; pragma user_version = 7;')  # como la base de ayer: sin la tabla y de la versión 7
con.close()
ok(trabajo_bd.leer(db)['disponible'] is False, 'con la base v7, el servidor nuevo no atiende el trabajo hasta actualizarla (pide reiniciar)')
ok(servidor.leer_estandar(db)['detalle_excel'] == [], 'y /api/datos/estandar de una base v7 no se rompe: detalle_excel vacío')
inf7 = cargar_datos.actualizar(db, ARCHIVOS, xlsx=est, fpya=[fpya])
con = sqlite3.connect(db)
ok(inf7['estado'] == 'migrado' and con.execute('pragma user_version').fetchone()[0] == 8 and con.execute('select count(*) from detalle_excel').fetchone() == (247,), 'la base v7 se actualiza a la v8 sola (migración aditiva, sin recargar) y trae las 247 filas')
con.close()
ok(trabajo(db) == antes, 'escenarios, ajustes, precios, curvas, tipos de año y sus fechas quedaron idénticos')
ok(tablas_datos(db) == base, 'y las tablas de datos quedaron como en la primera carga')

print('5. Migración aditiva v7 → v8 (sin presupuesto estandarizado, sin BI ni parquet)')


def resto(ruta):
    """Conteo y hash de cada tabla menos las tres que la migración toca a propósito (detalle_excel, carga y el informe de parametro)."""
    c = sqlite3.connect(f'file:{ruta}?mode=ro', uri=True)
    try:
        out = {}
        for (t,) in c.execute("select name from sqlite_master where type='table' and name not in ('detalle_excel','carga','parametro') and name not like 'sqlite_%' order by 1").fetchall():
            d = hashlib.sha256()
            for fila in c.execute(f'select * from "{t}" order by rowid'):
                d.update(repr(fila).encode())
            out[t] = (c.execute(f'select count(*) from "{t}"').fetchone()[0], d.hexdigest())
        out['parametro'] = c.execute("select clave, valor from parametro where clave != 'ultimo_informe_carga' order by 1").fetchall()
        return out
    finally:
        c.close()


def a_v7(ruta):
    """Deja la base como la de ayer (sin detalle_excel, user_version 7) y le pone una fila de histórico y de poda real que NO se pueden releer de ningún archivo."""
    c = sqlite3.connect(ruta)
    bc, bloque = c.execute('select bc_id, bloque_id from bloque_campania limit 1').fetchone()
    c.execute("insert into cosecha_semana(bc_id, sector, semana, kg) values(?, 'S', 30, 123.5)", (bc,))
    c.execute("insert into poda_real(bloque_id, campania, serie, sector, anio_poda, sem_poda) select ?, campania, 'Real', 'S', 2026, 20 from bloque_campania where bc_id = ?", (bloque, bc))
    c.executescript('drop table detalle_excel; pragma user_version = 7;')
    c.commit()
    c.close()


def respaldos(ruta):
    return glob.glob(os.path.join(os.path.dirname(ruta), 'respaldo', 'dashboard_antes_de_v8_*.db'))


carpeta_vacia = os.path.join(tmp.name, 'vacia')
os.makedirs(carpeta_vacia)
ma = os.path.join(tmp.name, 'ma', 'dashboard.db')
os.makedirs(os.path.dirname(ma))
cargar_datos.actualizar(ma, ARCHIVOS, xlsx=est, fpya=[fpya])
a_v7(ma)
antes_ma, trabajo_ma = resto(ma), trabajo(ma)
inf_a = cargar_datos.actualizar(ma, carpeta_vacia, fpya=[fpya])  # hoy: archivos/ sin Presupuesto_Estandar_*.xlsx
con = sqlite3.connect(ma)
ok(inf_a['estado'] == 'migrado' and inf_a['ok'] and inf_a['filas'] == 247 and con.execute('pragma user_version').fetchone()[0] == 8, f"v7 sin estandarizado: estado {inf_a['estado']}, v8 y 247 filas de detalle")
ok(con.execute('select count(*) from cosecha_semana').fetchone() == (1,) and con.execute("select count(*) from poda_real where serie='Real'").fetchone()[0] >= 1, 'el histórico y la poda real (que no se pueden releer) siguen ahí')
informe = json.loads(con.execute("select valor from parametro where clave='ultimo_informe_carga'").fetchone()[0])
ok(informe['detalle'] == os.path.basename(fpya) and informe['tablas']['detalle_excel'] == 247, 'el informe de la última carga anota el detalle')
con.close()
ok(resto(ma) == antes_ma and trabajo(ma) == trabajo_ma, 'todas las demás tablas (presupuesto, histórico, podas, wish, curvas, matriz, escenarios, precios…) quedaron idénticas')
ok(len(respaldos(ma)) == 1, 'se hizo el respaldo en respaldo/ antes de tocar la base')
despues_ma = (resto(ma), tablas_datos(ma))
ok(cargar_datos.actualizar(ma, carpeta_vacia, fpya=[fpya])['estado'] == 'sin_archivos' and (resto(ma), tablas_datos(ma)) == despues_ma and len(respaldos(ma)) == 1,
   'idempotente: volver a arrancar no cambia nada ni hace otro respaldo')
ok(servidor.leer_estandar(ma)['detalle_excel'] == filas, 'y la API devuelve las 247 filas')

mb = os.path.join(tmp.name, 'mb', 'dashboard.db')
os.makedirs(os.path.dirname(mb))
cargar_datos.actualizar(mb, ARCHIVOS, xlsx=est, fpya=[fpya])
a_v7(mb)
antes_mb = resto(mb)
inf_b = cargar_datos.actualizar(mb, carpeta_vacia, fpya=[])
con = sqlite3.connect(mb)
ok(inf_b['estado'] == 'migrado' and inf_b['filas'] == 0 and inf_b['detalle'] is None and any('Sin detalle del Excel' in a for a in inf_b['avisos']), 'sin F-PYA: se crea la tabla vacía y se avisa')
ok(con.execute('pragma user_version').fetchone()[0] == 8 and con.execute('select count(*) from detalle_excel').fetchone() == (0,) and resto(mb) == antes_mb, 'v8, tabla vacía y lo demás idéntico')
con.close()
ok(servidor.leer_estandar(mb)['detalle_excel'] == [], 'la API devuelve lista vacía, sin error')

mc = os.path.join(tmp.name, 'mc', 'dashboard.db')
os.makedirs(os.path.dirname(mc))
cargar_datos.actualizar(mc, ARCHIVOS, xlsx=est, fpya=[fpya])
c = sqlite3.connect(mc)
c.execute('drop table detalle_excel')  # v8 sin la tabla: lo único que falta es esa
c.commit()
c.close()
ok(cargar_datos.falta_detalle(mc) and cargar_datos.actualizar(mc, carpeta_vacia, fpya=[fpya])['estado'] == 'migrado' and not cargar_datos.falta_detalle(mc), 'una base v8 a la que solo le falta detalle_excel también se completa')

md = os.path.join(tmp.name, 'md', 'dashboard.db')
os.makedirs(os.path.dirname(md))
cargar_datos.actualizar(md, ARCHIVOS, xlsx=est, fpya=[fpya])
a_v7(md)
inf_d = cargar_datos.actualizar(md, ARCHIVOS, xlsx=est, fpya=[fpya], forzar=True)
con = sqlite3.connect(md)
ok(inf_d['estado'] == 'cargado' and con.execute('pragma user_version').fetchone()[0] == 8 and con.execute('select count(*) from detalle_excel').fetchone() == (247,), 'una recarga completa normal (forzada) sigue como siempre: v8 y 247 filas')
con.close()

print('6. El servidor de punta a punta')


class Prueba(servidor.DevHTTPRequestHandler):
    db_datos = db
    carga_inicio = inf


srv = ThreadingHTTPServer(('127.0.0.1', 0), Prueba)
puerto = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()


def pedir(ruta):
    c = http.client.HTTPConnection('127.0.0.1', puerto, timeout=30)
    c.request('GET', ruta, headers={'Host': f'localhost:{puerto}'})
    r = c.getresponse()
    cuerpo = r.read()
    c.close()
    return r.status, json.loads(cuerpo)


try:
    s, j = pedir('/api/datos/estandar')
    ok(s == 200 and fnv(j['detalle_excel']) == HUELLA_NAVEGADOR and j['origen']['detalle'] == os.path.basename(fpya), f'/api/datos/estandar → {s}, trae detalle_excel con la huella del navegador')
    s, j = pedir('/api/datos/detalle_excel')
    ok(s == 200 and fnv(j['filas']) == HUELLA_NAVEGADOR and j['archivo'] == os.path.basename(fpya), f'/api/datos/detalle_excel → {s}')
    s, j = pedir('/api/datos/estado')
    ok(s == 200 and j['ultima_carga']['tablas']['detalle_excel'] == 247 and j['ultima_carga']['detalle'] == os.path.basename(fpya), f'/api/datos/estado → {s}, informa las 247 filas y el F-PYA')
    Prueba.db_datos = db_sin
    s, j = pedir('/api/datos/estandar')
    ok(s == 200 and j['detalle_excel'] == [], 'sin F-PYA cargado: 200 con detalle_excel vacío')
finally:
    srv.shutdown()
    srv.server_close()
    tmp.cleanup()

print()
print('TODO BIEN' if not fallas else f'FALLARON {len(fallas)}: ' + '; '.join(fallas))
sys.exit(1 if fallas else 0)
