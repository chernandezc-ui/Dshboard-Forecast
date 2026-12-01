"""
Prueba de la carga del BI de cosecha (cosecha_semana) y del parquet de podas (poda_real) en datos/dashboard.db (usa los archivos reales y una base temporal; no toca datos/dashboard.db).

Comprueba:
  1. Que la base trae lo mismo que los endpoints de siempre: el histórico de /api/datos/historico = el de /api/bd/historico (BD/BI_Cosecha*.db) y la poda real de la base = la del parquet.
     Se compara por clave de variedad (la base guarda UNA escritura por variedad: «Biloxi», no «BILOXI»), sin distinguir mayúsculas en el módulo («Incubadora» = «INCUBADORA», el
     módulo es único sin importar mayúsculas) y con tolerancia de 1e-9 en los kg (se suman en otro orden).
  2. Que la segunda carga no hace nada (la huella incluye el BI y el parquet) y que cambiar el parquet vuelve a cargar.
  3. Que un control grave roto (se pierde una fila del BI) no carga y deja la base anterior intacta.
  4. Que sin BI ni parquet se carga el presupuesto, se avisa y /api/podas sigue saliendo del parquet.
  4b. Que el BI y el parquet también se buscan en datos/ (junto a dashboard.db, que nunca cuenta como BI) y que, si hay en varias carpetas, gana el más reciente.
  5. El servidor de punta a punta: /api/datos/historico, /api/datos/estado y /api/podas.

Uso (desde la carpeta del proyecto):  python_portable\\python.exe docs\\herramientas\\test_cargar_historicos.py
"""
import http.client
import json
import os
import sqlite3
import sys
import tempfile
import threading
import warnings
from http.server import ThreadingHTTPServer

warnings.filterwarnings('ignore')
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
sys.path.insert(0, RAIZ)
import cargar_datos  # noqa: E402
import cosecha_bi  # noqa: E402
import servidor  # noqa: E402

ARCHIVOS, BD, DATOS = os.path.join(RAIZ, 'archivos'), os.path.join(RAIZ, 'BD'), os.path.join(RAIZ, 'datos')
fallas = []


def ok(cond, msg):
    print(('  OK    ' if cond else '  FALLA ') + msg)
    if not cond:
        fallas.append(msg)


def cerca(a, b):
    return (a is None and b is None) or (a is not None and b is not None and abs(a - b) <= 1e-9 * max(1.0, abs(a), abs(b)))


bi, podas = cargar_datos.encontrar_historicos(BD, ARCHIVOS, DATOS)  # el BI y el parquet pueden estar en BD/, archivos/ o datos/
tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)  # en Windows una conexión sin cerrar de la prueba bloquea el borrado
db_ruta = os.path.join(tmp.name, 'prueba.db')
print(f'BI: {os.path.basename(bi or "—")} · podas: {os.path.basename(podas or "—")}')

print('1. La base trae lo mismo que los endpoints de siempre')
inf = cargar_datos.actualizar(db_ruta, ARCHIVOS, bi=bi, podas=podas)
ok(inf['estado'] == 'cargado', f"estado {inf['estado']}" + ('' if inf['ok'] else ': ' + '; '.join(c['nombre'] for c in inf['controles'] if not c['ok'] and c['grave'])))
nuevos = [c['nombre'] for c in inf['controles'] if c['nombre'].startswith(('Cosecha (BI)', 'Poda real'))]
ok(len(nuevos) == 7 and all(c['ok'] for c in inf['controles'] if c['nombre'].startswith(('Cosecha (BI)', 'Poda real'))), f'{len(nuevos)} controles de cosecha y podas, todos bien')
ok(inf['bi'] == os.path.basename(bi) and inf['podas'] == os.path.basename(podas), 'el informe dice de qué BI y de qué parquet salió')

filas_v, prod_v = servidor.leer_historico(bi)
filas_n, prod_n = servidor.leer_historico_datos(db_ruta)
ok(len(filas_n) == len(filas_v) and len(prod_n) == len(prod_v), f'{len(filas_n)} filas semanales y {len(prod_n)} de productividad (antes {len(filas_v)} y {len(prod_v)})')
k = lambda r, *c: (r['campaign'], r['module'].lower(), cargar_datos.clave(r['variety']), r['sector'], *[r[x] for x in c])
mv = {k(r, 'week'): r for r in filas_v}
ok(len(mv) == len(filas_v) and all((k(r, 'week') in mv) and cerca(mv[k(r, 'week')]['kg'], r['kg']) for r in filas_n), 'cada fila semanal está, con los mismos kg')
ok(all(r['company'] == 'ACP' and r['licenciatario'] == '' and r['condition'] == '' for r in filas_n + prod_n), 'empresa ACP, sin breeder ni condición (el BI no los trae)')
pv = {k(r): r for r in prod_v}
ok(len(pv) == len(prod_v) and all(k(r) in pv and all(cerca(pv[k(r)][c], r[c]) for c in ('kg', 't_ha', 'kg_plant')) for r in prod_n), 'cada productividad está, con los mismos kg, t/ha y kg/planta')
ok(sum(r['kg'] for r in filas_n) > 0 and abs(sum(r['kg'] for r in filas_n) - sum(r['kg'] for r in filas_v)) < 0.01, f"kg del histórico: {sum(r['kg'] for r in filas_n):,.0f}")

podas_v = servidor.leer_podas(podas)
podas_n = servidor.leer_podas_datos(db_ruta)
kp = lambda r: (r['company'].upper(), r['campaign'], r['module'], cargar_datos.clave(r['variety']), r['sector'], r['year'], r['week'])
ok(len(podas_n) == len(podas_v) and [kp(r) for r in podas_n] == [kp(r) for r in podas_v], f'{len(podas_n)} podas reales, las mismas y en el mismo orden que el parquet')
ok(all(r['module'].startswith('Q') for r in podas_n if r['company'].upper() == 'QALI'), 'en QALI el módulo es Q<sector>')
db = sqlite3.connect(db_ruta)
ok(db.execute("select count(*) from poda_real").fetchone()[0] == len(cosecha_bi.leer_podas_parquet(podas)), 'poda_real guarda también las series Presupuesto y Final')
ok(not db.execute('pragma foreign_key_check').fetchall(), 'claves foráneas bien')
ok(db.execute("select count(*) from carga where hoja in ('cosecha','podas')").fetchone()[0] == 2, 'la tabla carga anota el BI y el parquet')
db.close()

print('2. Huella')
ok(cargar_datos.actualizar(db_ruta, ARCHIVOS, bi=bi, podas=podas)['estado'] == 'omitido', 'la segunda carga no hace nada')
import pyarrow.parquet as pq  # noqa: E402

podas2 = os.path.join(tmp.name, 'new_historico_podas.parquet')
pq.write_table(pq.read_table(podas), podas2, compression='gzip')  # los mismos datos, otros bytes
ok(cargar_datos.actualizar(db_ruta, ARCHIVOS, bi=bi, podas=podas2)['estado'] == 'cargado', 'si cambia el parquet (aunque sean los mismos datos) vuelve a cargar')
podas3 = os.path.join(tmp.name, 'otro_podas.parquet')
with open(podas3, 'wb') as f:
    f.write(b'esto no es un parquet')
n_antes = sqlite3.connect(db_ruta).execute('select count(*) from poda_real').fetchone()[0]
dan = cargar_datos.actualizar(db_ruta, ARCHIVOS, bi=bi, podas=podas3)
ok(dan['estado'] == 'fallo' and 'otro_podas.parquet' in dan['controles'][0]['nombre'], 'un parquet dañado no carga y dice cuál es')
ok(sqlite3.connect(db_ruta).execute('select count(*) from poda_real').fetchone()[0] == n_antes, 'y la base anterior sigue igual')

print('3. Un control grave roto no carga')
antes = sqlite3.connect(db_ruta).execute('select count(*), sum(kg) from cosecha_semana').fetchone()
original = cargar_datos.Escritor.cosecha


def cosecha_sin_una_fila(self, hist, prod):
    original(self, hist[:-1], prod)


cargar_datos.Escritor.cosecha = cosecha_sin_una_fila
try:
    malo = cargar_datos.actualizar(db_ruta, ARCHIVOS, bi=bi, podas=podas, forzar=True)
finally:
    cargar_datos.Escritor.cosecha = original
ok(malo['estado'] == 'fallo' and any(not c['ok'] and 'Cosecha (BI)' in c['nombre'] for c in malo['controles']), 'se detecta que falta una fila del BI y no se carga')
ok(sqlite3.connect(db_ruta).execute('select count(*), sum(kg) from cosecha_semana').fetchone() == antes, 'la base anterior quedó intacta')

print('4. Sin BI ni parquet')
sin = os.path.join(tmp.name, 'sin.db')
inf = cargar_datos.actualizar(sin, ARCHIVOS)
c = sqlite3.connect(sin)
ok(inf['estado'] == 'cargado' and c.execute('select count(*) from cosecha_semana').fetchone()[0] == 0 and c.execute('select count(*) from poda_real').fetchone()[0] == 0, 'carga el presupuesto y deja vacías cosecha_semana y poda_real')
ok(sum('Sin BI' in a or 'Sin parquet' in a for a in inf['avisos']) == 2, 'avisa que faltan el BI y el parquet')
c.close()

print('4b. El BI y el parquet también se buscan en datos/ (junto a dashboard.db)')
import shutil  # noqa: E402
raiz_b = os.path.join(tmp.name, 'busqueda')
vacia, arch_vacia, datos_b = (os.path.join(raiz_b, n) for n in ('BD', 'archivos', 'datos'))
for d in (vacia, arch_vacia, datos_b):
    os.makedirs(d)
ok(cargar_datos.encontrar_historicos(vacia, arch_vacia) == (None, None), 'sin la carpeta de datos, con BD/ y archivos/ vacías no se encuentra nada (lo que pasaba)')
shutil.copy2(bi, os.path.join(datos_b, os.path.basename(bi)))
shutil.copy2(podas, os.path.join(datos_b, os.path.basename(podas)))
sh = sqlite3.connect(os.path.join(datos_b, 'dashboard.db'))  # la base del propio programa, aunque tuviera una tabla llamada `cosecha`, no es un BI
sh.executescript('create table cosecha(campana, kg_total); insert into cosecha values(2025, 1.0);')
sh.close()
b2, p2 = cargar_datos.encontrar_historicos(vacia, arch_vacia, datos_b)
ok(b2 == os.path.join(datos_b, os.path.basename(bi)) and p2 == os.path.join(datos_b, os.path.basename(podas)), 'con datos/ se encuentran el BI y el parquet de podas ahí')
ok(os.path.basename(cosecha_bi.archivo_bi(datos_b)) == os.path.basename(bi), 'dashboard.db nunca cuenta como BI')
os.remove(os.path.join(datos_b, os.path.basename(bi)))
ok(cosecha_bi.archivo_bi(vacia, datos_b) is None, 'si solo está dashboard.db, no hay BI')
nuevo_bi = os.path.join(vacia, 'BI_nuevo.db')  # uno más reciente en BD/ gana sobre el de datos/
shutil.copy2(bi, nuevo_bi)
shutil.copy2(bi, os.path.join(datos_b, 'BI_viejo.db'))
os.utime(os.path.join(datos_b, 'BI_viejo.db'), (1_000_000_000, 1_000_000_000))
ok(cosecha_bi.archivo_bi(vacia, datos_b) == nuevo_bi, 'si hay BI en las dos carpetas, gana el más reciente')
sub = os.path.join(raiz_b, 'completa.db')
inf = cargar_datos.actualizar(sub, ARCHIVOS, bi=cosecha_bi.archivo_bi(vacia, datos_b), podas=p2)
c = sqlite3.connect(sub)
ok(inf['estado'] == 'cargado' and c.execute('select count(*) from cosecha_semana').fetchone()[0] > 0 and c.execute("select count(*) from poda_real").fetchone()[0] > 0, 'y la carga con lo encontrado llena cosecha_semana y poda_real')
c.close()
os.remove(nuevo_bi)

print('5. El servidor de punta a punta')


class Prueba(servidor.DevHTTPRequestHandler):
    db_datos = db_ruta
    carpeta_bd = BD


srv = ThreadingHTTPServer(('127.0.0.1', 0), Prueba)
puerto = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()


def pedir(ruta):
    con = http.client.HTTPConnection('127.0.0.1', puerto, timeout=60)
    con.request('GET', ruta, headers={'Host': f'localhost:{puerto}'})
    r = con.getresponse()
    cuerpo = r.read()
    con.close()
    return r.status, json.loads(cuerpo)


try:
    s, j = pedir('/api/datos/historico')
    a = j.get('archivo', {})
    ok(s == 200 and len(j['filas']) == len(filas_v) and len(j['productividad']) == len(prod_v), f"/api/datos/historico → {s}, {len(j['filas'])} filas")
    ok(a.get('nombre') == 'prueba.db' and a.get('valido') and a.get('modificado') == json.loads(sqlite3.connect(db_ruta).execute("select valor from parametro where clave='ultimo_informe_carga'").fetchone()[0])['cargado'],
       'el «archivo» del histórico lleva como fecha la de la carga (no la del archivo .db, que cambia al guardar escenarios)')
    s, j = pedir('/api/podas')
    ok(s == 200 and j['archivo']['nombre'] == 'prueba.db' and len(j['filas']) == len(podas_v), f"/api/podas sale de la base → {s}, {len(j['filas'])} filas")
    s, j = pedir('/api/datos/estado')
    ok(s == 200 and j['ultima_carga']['tablas']['cosecha_semana'] == len(filas_v) and j['ultima_carga']['historico_campanias'][0] == '16/17', 'estado: cosecha_semana y las campañas del histórico')
    Prueba.db_datos = sin
    s, j = pedir('/api/datos/historico')
    ok(s == 404 and 'error' in j, 'sin histórico en la base, /api/datos/historico responde 404')
    s, j = pedir('/api/podas')
    ok(s == 200 and j['archivo']['nombre'] == os.path.basename(podas) and len(j['filas']) == len(podas_v), '/api/podas cae al parquet si la base no tiene poda real')
finally:
    srv.shutdown()
    srv.server_close()
    tmp.cleanup()

print()
print('TODO BIEN' if not fallas else f'FALLARON {len(fallas)}: ' + '; '.join(fallas))
sys.exit(1 if fallas else 0)
