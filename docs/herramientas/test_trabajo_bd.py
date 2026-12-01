"""
Prueba de trabajo_bd.py (escenarios y precios en datos/dashboard.db) y de GET/PUT /api/trabajo de servidor.py. Usa una base temporal; no toca datos/dashboard.db.

Comprueba:
  1. Ida y vuelta: lo que se guarda es exactamente lo que se lee (orden, colores, ajustes, campos extra, tildes, precios).
  2. Reemplazo: guardar de nuevo borra lo anterior (y sus ajustes), y guardar solo precios no toca los escenarios.
  3. Validación: un dato malo se rechaza y NO deja nada a medias (todo o nada).
  4. Cambio de versión del esquema: se conservan escenarios y precios, con copia de respaldo; los respaldos se limitan a 5.
  5. Sin base o con otra versión: leer dice «no disponible» y guardar se niega (409) en vez de borrar nada.
  6. El servidor de punta a punta: GET, PUT, y que rechaza Host ajeno, Origin ajeno, tipo que no es JSON, cuerpo grande, JSON roto y datos inválidos.

Uso (desde la carpeta del proyecto):  python_portable\\python.exe docs\\herramientas\\test_trabajo_bd.py
"""
import glob
import http.client
import json
import os
import sqlite3
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
sys.path.insert(0, RAIZ)
import servidor  # noqa: E402
import trabajo_bd  # noqa: E402

fallas = []


def ok(cond, msg):
    print(('  OK    ' if cond else '  FALLA ') + msg)
    if not cond:
        fallas.append(msg)


def lanza(clase, f, *a):
    try:
        f(*a)
    except clase:
        return True
    except Exception:
        return False
    return False


K1, K2, K3 = 'ACP|26/27|1|Sekoya Pop|Convencional', 'ACP|27/28|8|Biloxi|Orgánico', 'QALI|27/28|Q2|Sekoya Pop|Convencional'
ESC = [
    {'id': 's1700000000001', 'name': 'Poda temprana', 'description': 'Adelanta 2 semanas', 'color': '#e91e63', 'createdAt': 1700000000001, 'updatedAt': 1700000000999,
     'overrides': {K1: {'targetPrune': 3, 'targetYield': None}, K2: {'targetPrune': None, 'targetYield': 2.75}, K3: {'targetPrune': 52, 'targetYield': 0}},
     'creadoPor': 'ana', 'etiquetas': ['a', 'b']},
    {'id': 's1700000000002', 'name': 'Año neutral — ñandú', 'description': '', 'overrides': {}},
]
PRE = {'convencional': [None] * 19 + [7.5, 8.25] + [None] * 31, 'organico': [9.0] + [None] * 51}
CUR = [
    {'company': 'ACP', 'module': '8', 'variety': 'Biloxi', 'mode': 'relative', 'enabled': True, 'points': [{'week': -2, 'value': 0.1}, {'week': 0, 'value': 0.3}, {'week': 104, 'value': 0.6}]},
    {'company': '', 'module': '', 'variety': 'Año Ñu', 'mode': 'absolute', 'enabled': False, 'points': [{'week': 1, 'value': 0.5}, {'week': 1, 'value': 0.5}], 'nota': 'semana repetida a propósito'},
    {'company': 'QALI', 'module': 'Q2', 'variety': 'Sekoya Pop', 'mode': 'absolute', 'points': [{'week': 52, 'value': 1}]},
]
TIP = {'26/27': 0, '27/28': 2, '28/29': 1}   # la neutral (1) no se guarda: es lo normal


tmp = tempfile.TemporaryDirectory()
db = os.path.join(tmp.name, 'datos', 'prueba.db')

print('1. Ida y vuelta')
esc_escrito = trabajo_bd.guardar(db, {'escenarios': ESC, 'precios': PRE, 'preciosActualizado': 1700000005000,
                                      'curvas': CUR, 'curvasActualizado': 1700000006000, 'tiposAnio': TIP, 'tiposAnioActualizado': 1700000007000})
ok(esc_escrito == {'escenarios': 2, 'precios': 3, 'curvas': 3, 'tiposAnio': 2}, f'guardar devuelve lo escrito: {esc_escrito}')
t = trabajo_bd.leer(db)
ok(t['disponible'] and [e['id'] for e in t['escenarios']] == ['s1700000000001', 's1700000000002'], 'los escenarios vuelven en el mismo orden')
e1 = t['escenarios'][0]
ok(e1['name'] == 'Poda temprana' and e1['color'] == '#e91e63' and e1['createdAt'] == 1700000000001 and e1['updatedAt'] == 1700000000999 and e1['description'] == 'Adelanta 2 semanas', 'nombre, color, fechas y descripción')
ok(e1['overrides'] == ESC[0]['overrides'], 'los tres ajustes (poda, kg/planta, poda 52 con kg/planta 0) vuelven iguales')
ok(e1['creadoPor'] == 'ana' and e1['etiquetas'] == ['a', 'b'], 'un campo que la base no conoce no se pierde')
ok(t['escenarios'][1]['name'] == 'Año neutral — ñandú' and t['escenarios'][1]['overrides'] == {} and 'color' not in t['escenarios'][1], 'tildes y un escenario sin ajustes ni color')
ok(t['precios']['convencional'] == PRE['convencional'] and t['precios']['organico'] == PRE['organico'], 'los precios vuelven semana a semana (vacío = null, nunca 0)')
ok(t['preciosActualizado'] == 1700000005000 and isinstance(t['escenariosActualizado'], int), 'las fechas de cada guardado')
c = t['curvas']
ok([x['variety'] for x in c] == ['Biloxi', 'Año Ñu', 'Sekoya Pop'] and c[0]['points'] == CUR[0]['points'], 'las curvas propias vuelven en orden, con semanas relativas negativas')
ok(c[1]['enabled'] is False and c[2]['enabled'] is True and c[1]['points'] == CUR[1]['points'] and c[1]['nota'] == CUR[1]['nota'], 'apagada/encendida, una semana repetida y un campo extra no se pierden')
ok(c[0]['company'] == 'ACP' and c[1]['company'] == '' and c[1]['module'] == '' and c[1]['mode'] == 'absolute', 'empresa y módulo vacíos = todos')
ok(t['tiposAnio'] == {'26/27': 0, '27/28': 2} and t['curvasActualizado'] == 1700000006000 and t['tiposAnioActualizado'] == 1700000007000, 'el tipo de año (sin la neutral) y las fechas de curvas y tipo de año')
con = sqlite3.connect(db)
ok(con.execute('pragma user_version').fetchone()[0] == trabajo_bd.VERSION_ESQUEMA and con.execute('pragma foreign_key_check').fetchall() == [], 'la base es del esquema vigente y sin claves foráneas rotas')
ok(con.execute("select count(*) from escenario_ajuste").fetchone()[0] == 3, '3 ajustes en la tabla')
con.close()

print('2. Reemplazo')
trabajo_bd.guardar(db, {'precios': {'convencional': [1.5]}})
t = trabajo_bd.leer(db)
ok(len(t['escenarios']) == 2 and t['precios'] == {'convencional': [1.5] + [None] * 51}, 'guardar solo precios deja los escenarios y reemplaza los precios')
trabajo_bd.guardar(db, {'escenarios': [ESC[1]]})
con = sqlite3.connect(db)
ok(con.execute('select count(*) from escenario').fetchone()[0] == 1 and con.execute('select count(*) from escenario_ajuste').fetchone()[0] == 0, 'reemplazar los escenarios borra los viejos y sus ajustes')
con.close()
ok(t['escenarioBase'] is None and t['escenarioBaseActualizado'] is None, 'sin escenario elegido como presupuesto: null')
r = trabajo_bd.guardar(db, {'escenarioBase': 's1700000000001', 'escenarioBaseActualizado': 1700000008000})
t = trabajo_bd.leer(db)
ok(r == {'escenarioBase': 1} and t['escenarioBase'] == 's1700000000001' and t['escenarioBaseActualizado'] == 1700000008000 and len(t['escenarios']) == 1, 'el escenario elegido como presupuesto (y su fecha) se guarda sin tocar lo demás')
r = trabajo_bd.guardar(db, {'escenarioBase': '', 'escenarioBaseActualizado': 1700000009000})
t = trabajo_bd.leer(db)
ok(r == {'escenarioBase': 0} and t['escenarioBase'] is None and t['escenarioBaseActualizado'] == 1700000009000, "volver al presupuesto del Excel ('' o null) lo quita, con su fecha")
trabajo_bd.guardar(db, {'escenarioBase': 's1700000000002', 'escenarioBaseActualizado': 1700000010000})
trabajo_bd.guardar(db, {'curvas': [CUR[0]]})
t = trabajo_bd.leer(db)
ok(len(t['curvas']) == 1 and len(t['escenarios']) == 1 and t['tiposAnio'] == {'26/27': 0, '27/28': 2}, 'guardar solo curvas no toca los escenarios ni el tipo de año')
trabajo_bd.guardar(db, {'tiposAnio': {}})
con = sqlite3.connect(db)
ok(con.execute('select count(*) from tipo_anio').fetchone()[0] == 0 and con.execute('select count(*) from curva_propia_semana').fetchone()[0] == 3, 'vaciar el tipo de año lo deja sin filas; los puntos de la única curva siguen')
con.close()
trabajo_bd.guardar(db, {'escenarios': ESC, 'precios': PRE, 'curvas': CUR, 'tiposAnio': TIP, 'curvasActualizado': 1700000006000, 'tiposAnioActualizado': 1700000007000})

print('3. Validación: todo o nada')


def foto():
    return json.dumps(trabajo_bd.leer(db), sort_keys=True)


antes = foto()
malos = {
    'sin nada que guardar': {},
    'escenarios que no es lista': {'escenarios': {}},
    'id repetido': {'escenarios': [ESC[0], dict(ESC[1], id=ESC[0]['id'])]},
    'id vacío': {'escenarios': [dict(ESC[1], id='')]},
    'nombre vacío': {'escenarios': [dict(ESC[1], name='  ')]},
    'poda 99': {'escenarios': [dict(ESC[1], overrides={K1: {'targetPrune': 99}})]},
    'poda 3,5': {'escenarios': [dict(ESC[1], overrides={K1: {'targetPrune': 3.5}})]},
    'kg/planta negativo': {'escenarios': [dict(ESC[1], overrides={K1: {'targetYield': -1}})]},
    'kg/planta verdadero': {'escenarios': [dict(ESC[1], overrides={K1: {'targetYield': True}})]},
    'kg/planta texto': {'escenarios': [dict(ESC[1], overrides={K1: {'targetYield': '2'}})]},
    'ajuste que no es objeto': {'escenarios': [dict(ESC[1], overrides={K1: 5})]},
    'un buen escenario seguido de uno malo': {'escenarios': [ESC[0], dict(ESC[1], overrides={K1: {'targetPrune': 0}})]},
    'precio 101': {'precios': {'convencional': [101]}},
    'precio negativo': {'precios': {'convencional': [-1]}},
    'precio texto': {'precios': {'convencional': ['7']}},
    'condición desconocida': {'precios': {'otra': [1]}},
    'más de 52 semanas': {'precios': {'convencional': [1] * 53}},
    'buenos escenarios con precios malos': {'escenarios': [ESC[1]], 'precios': {'convencional': [200]}},
    'curvas que no es lista': {'curvas': {}},
    'curva sin variedad': {'curvas': [dict(CUR[0], variety='')]},
    'curva sin puntos': {'curvas': [dict(CUR[0], points=[])]},
    'curva con semana 3,5': {'curvas': [dict(CUR[0], points=[{'week': 3.5, 'value': 1}])]},
    'curva con valor texto': {'curvas': [dict(CUR[0], points=[{'week': 3, 'value': '1'}])]},
    'curva con punto que no es objeto': {'curvas': [dict(CUR[0], points=[5])]},
    'curva con enabled texto': {'curvas': [dict(CUR[0], enabled='si')]},
    'una buena curva y otra mala': {'curvas': [CUR[0], dict(CUR[2], points=[{'week': 999, 'value': 1}])]},
    'tipo de año 3': {'tiposAnio': {'26/27': 3}},
    'tipo de año texto': {'tiposAnio': {'26/27': 'frío'}},
    'tipo de año verdadero': {'tiposAnio': {'26/27': True}},
    'tipo de año que no es objeto': {'tiposAnio': [0]},
    'curvas buenas con tipo de año malo': {'curvas': [CUR[0]], 'tiposAnio': {'26/27': 9}},
    'escenario base que no es texto': {'escenarioBase': 5},
    'escenario base demasiado largo': {'escenarioBase': 'x' * 81},
    'curvas buenas con escenario base malo': {'curvas': [CUR[0]], 'escenarioBase': ['a']},
}
for que, cuerpo in malos.items():
    ok(lanza(trabajo_bd.DatosInvalidos, trabajo_bd.guardar, db, cuerpo) and foto() == antes, f'se rechaza y no cambia nada: {que}')

print('4. Cambio de versión del esquema')
carpeta_resp = os.path.join(tmp.name, 'datos', 'respaldo')
ver = trabajo_bd.VERSION_ESQUEMA
try:
    trabajo_bd.VERSION_ESQUEMA = ver + 1  # como si el esquema subiera una versión
    trabajo_bd.abrir_base(db).close()
finally:
    trabajo_bd.VERSION_ESQUEMA = ver
con = sqlite3.connect(db)
version_nueva = con.execute('pragma user_version').fetchone()[0]
con.close()
ok(version_nueva == ver + 1, f'la base pasó a la versión {version_nueva}')
try:
    trabajo_bd.VERSION_ESQUEMA = ver + 1
    t2 = trabajo_bd.leer(db)
finally:
    trabajo_bd.VERSION_ESQUEMA = ver
ok(json.dumps(t2['escenarios'], sort_keys=True) == json.dumps(json.loads(antes)['escenarios'], sort_keys=True), 'los escenarios (con ajustes y extras) sobrevivieron al cambio de versión')
ok(t2['precios'] == json.loads(antes)['precios'] and t2['preciosActualizado'] == json.loads(antes)['preciosActualizado'], 'los precios y su fecha también')
ok(t2['escenarioBase'] == 's1700000000002' == json.loads(antes)['escenarioBase'] and t2['escenarioBaseActualizado'] == 1700000010000, 'y el escenario elegido como presupuesto')
ok(json.dumps(t2['curvas'], sort_keys=True) == json.dumps(json.loads(antes)['curvas'], sort_keys=True) and t2['tiposAnio'] == json.loads(antes)['tiposAnio']
   and t2['curvasActualizado'] == 1700000006000 and t2['tiposAnioActualizado'] == 1700000007000, 'las curvas propias y el tipo de año (con sus fechas) también')
resp = glob.glob(os.path.join(carpeta_resp, f'dashboard_v{ver}_*.db'))
ok(len(resp) == 1, 'quedó una copia de respaldo de la base anterior')
rc = sqlite3.connect(resp[0])
ok(rc.execute('select count(*) from escenario').fetchone()[0] == 2 and rc.execute('select count(*) from escenario_ajuste').fetchone()[0] == 3 and rc.execute('select count(*) from curva_propia').fetchone()[0] == 3, 'y la copia trae los escenarios y las curvas')
rc.close()
# de la v6 (donde curva_propia tenía otra forma y estaba vacía): se conservan escenarios y precios, y las tablas nuevas arrancan vacías
v6 = os.path.join(tmp.name, 'v6.db')
trabajo_bd.guardar(v6, {'escenarios': ESC, 'precios': PRE})
c6 = sqlite3.connect(v6)
c6.executescript('drop table curva_propia_semana; drop table curva_propia; drop table tipo_anio; pragma user_version = 6;'
                 'create table curva_propia(curva_id integer primary key, fundo_id integer, variedad_id integer not null, nombre text not null, activa integer not null default 0);'
                 'create table curva_propia_semana(curva_id integer not null, item integer not null, curva real not null, primary key(curva_id, item));')
c6.commit()
c6.close()
trabajo_bd.abrir_base(v6).close()
t6 = trabajo_bd.leer(v6)
ok(t6['disponible'] and len(t6['escenarios']) == 2 and t6['precios']['organico'][0] == 9.0 and t6['curvas'] == [] and t6['tiposAnio'] == {}, 'de la v6 se conservan escenarios y precios; curvas y tipo de año quedan vacíos')
# de una base v5 (donde los escenarios aún no se guardaban así): se crea nueva y queda la copia
v5 = os.path.join(tmp.name, 'v5.db')
c5 = sqlite3.connect(v5)
c5.executescript("create table escenario(escenario_id integer primary key, nombre text); create table precio(condicion text, semana integer, usd_kg real); insert into escenario(nombre) values('viejo'); pragma user_version = 5;")
c5.commit()
c5.close()
trabajo_bd.abrir_base(v5).close()
c5 = sqlite3.connect(v5)
ok(c5.execute('pragma user_version').fetchone()[0] == ver and c5.execute('select count(*) from escenario').fetchone()[0] == 0, 'de la v5 se parte de cero (no tenía esta forma)...')
c5.close()
ok(len(glob.glob(os.path.join(tmp.name, 'respaldo', 'dashboard_v5_*.db'))) == 1, '...pero con copia de lo que había')
for i in range(8):
    trabajo_bd.respaldar(db, f'prueba{i}')
ok(len(glob.glob(os.path.join(carpeta_resp, 'dashboard_*.db'))) == trabajo_bd.MAX_RESPALDOS, f'los respaldos se limitan a {trabajo_bd.MAX_RESPALDOS}')

print('5. Sin base o con otra versión')
no_hay = os.path.join(tmp.name, 'nada', 'no_existe.db')
r = trabajo_bd.leer(no_hay)
ok(not r['disponible'] and r['escenarios'] == [] and not os.path.exists(no_hay), 'sin base: leer dice «no disponible» y no crea nada')
ok(not trabajo_bd.leer(db)['disponible'], 'una base de otra versión (la v7 de arriba) no está disponible hasta reiniciar el servidor')
ok(lanza(trabajo_bd.BaseDeOtraVersion, trabajo_bd.guardar, db, {'precios': {}}), 'y guardar se niega en vez de borrar')
nuevo = os.path.join(tmp.name, 'nuevo', 'nuevo.db')
trabajo_bd.guardar(nuevo, {'precios': {'organico': [3.0]}})
ok(trabajo_bd.leer(nuevo)['precios'] == {'organico': [3.0] + [None] * 51}, 'guardar en una base que no existe la crea')

print('6. El servidor de punta a punta')
trabajo_bd.guardar(nuevo, {'escenarios': ESC, 'precios': PRE})


class Prueba(servidor.DevHTTPRequestHandler):
    db_datos = nuevo


srv = ThreadingHTTPServer(('127.0.0.1', 0), Prueba)
puerto = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()


def pedir(metodo, ruta='/api/trabajo', cuerpo=None, host='localhost', **cab):
    c = http.client.HTTPConnection('127.0.0.1', puerto, timeout=30)
    cabeceras = {'Host': f'{host}:{puerto}', **cab}
    if cuerpo is not None and not isinstance(cuerpo, (bytes, str)):
        cuerpo = json.dumps(cuerpo)
        cabeceras.setdefault('Content-Type', 'application/json')
    c.request(metodo, ruta, body=cuerpo, headers=cabeceras)
    r = c.getresponse()
    b = r.read()
    c.close()
    try:
        return r.status, json.loads(b)
    except ValueError:
        return r.status, b


try:
    s, j = pedir('GET')
    ok(s == 200 and j['disponible'] and len(j['escenarios']) == 2 and j['precios']['organico'][0] == 9.0, f'GET /api/trabajo → {s}')
    s, j = pedir('PUT', cuerpo={'escenarios': [ESC[1]], 'precios': {'convencional': [4.0]}})
    ok(s == 200 and j['ok'] and j['escrito'] == {'escenarios': 1, 'precios': 1}, f'PUT → {s} {j}')
    s, j = pedir('GET')
    ok(len(j['escenarios']) == 1 and j['precios'] == {'convencional': [4.0] + [None] * 51}, 'y un GET posterior lo trae')
    s, j = pedir('PUT', cuerpo={'precios': {'convencional': [5.0]}}, Origin=f'http://localhost:{puerto}')
    ok(s == 200, 'un Origin de localhost se acepta')
    antes_http = json.dumps(pedir('GET')[1], sort_keys=True)
    ok(pedir('PUT', cuerpo={'precios': {}}, host='ejemplo.com')[0] == 403, 'un Host ajeno recibe 403')
    ok(pedir('PUT', cuerpo={'precios': {}}, Origin='https://ejemplo.com')[0] == 403, 'un Origin ajeno recibe 403')
    ok(pedir('PUT', cuerpo=json.dumps({'precios': {}}), **{'Content-Type': 'text/plain'})[0] == 415, 'texto plano (lo único que una página ajena puede mandar sin permiso) recibe 415')
    ok(pedir('PUT', cuerpo='{no es json', **{'Content-Type': 'application/json'})[0] == 400, 'JSON roto recibe 400')
    s, j = pedir('PUT', cuerpo={'escenarios': [dict(ESC[1], overrides={K1: {'targetPrune': 99}})]})
    ok(s == 400 and 'targetPrune' in j['error'], f'datos inválidos reciben 400 con el motivo ({j.get("error")})')
    ok(pedir('PUT', cuerpo=b'\xff\xfe', **{'Content-Type': 'application/json'})[0] == 400, 'bytes que no son UTF-8 reciben 400')
    c = http.client.HTTPConnection('127.0.0.1', puerto, timeout=30)
    c.putrequest('PUT', '/api/trabajo', skip_host=True)
    c.putheader('Host', f'localhost:{puerto}')
    c.putheader('Content-Type', 'application/json')
    c.putheader('Content-Length', str(trabajo_bd.LIMITE_CUERPO + 1))
    c.endheaders()
    ok(c.getresponse().status == 413, 'un cuerpo declarado de más de 8 MB recibe 413 (sin leerlo)')
    c.close()
    c = http.client.HTTPConnection('127.0.0.1', puerto, timeout=30)
    c.putrequest('PUT', '/api/trabajo', skip_host=True)
    c.putheader('Host', f'localhost:{puerto}')
    c.putheader('Content-Type', 'application/json')
    c.endheaders()
    ok(c.getresponse().status == 411, 'sin Content-Length recibe 411')
    c.close()
    ok(pedir('PUT', '/api/otra', cuerpo={'precios': {}})[0] == 404, 'otra ruta recibe 404')
    ok(json.dumps(pedir('GET')[1], sort_keys=True) == antes_http, 'ninguna de las peticiones rechazadas cambió la base')
    ok(pedir('GET', host='ejemplo.com')[0] == 403, 'un GET con Host ajeno recibe 403')
    Prueba.db_datos = os.path.join(tmp.name, 'sin', 'base.db')
    s, j = pedir('GET')
    ok(s == 200 and j['disponible'] is False, 'sin base el GET responde 200 con disponible: false')
finally:
    srv.shutdown()
    srv.server_close()
    tmp.cleanup()

print()
print('TODO BIEN' if not fallas else f'FALLARON {len(fallas)}: ' + '; '.join(fallas))
sys.exit(1 if fallas else 0)
