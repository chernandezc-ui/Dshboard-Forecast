"""
Prueba de las versiones de la base en parquet (versiones_bd.py). Usa bases temporales en una carpeta temporal: nunca toca datos/dashboard.db.

Comprueba, en orden:
  1. Guardar, leer, listar, eliminar, versiones dañadas y el tope de 5 automáticas.
  (cada tarea del plan agrega su bloque antes de la marca final)

Uso (desde la carpeta del proyecto):  python_portable\\python.exe -I docs\\herramientas\\test_versiones_bd.py
"""
import copy
import datetime as dt
import json
import os
import sqlite3
import sys
import tempfile
import warnings

import pyarrow.parquet as pq

warnings.filterwarnings('ignore')
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
sys.path.insert(0, RAIZ)
import cargar_datos  # noqa: E402
import trabajo_bd  # noqa: E402
import versiones_bd  # noqa: E402

fallas = []
KG_DEMO = 3500  # kg de 26/27 de hojas_demo: es la cifra de control que trae su hoja «Campañas» (K); el cargador ya no tiene una cifra fija


def ok(cond, msg):
    print(('  OK    ' if cond else '  FALLA ') + msg)
    if not cond:
        fallas.append(msg)


def hojas_demo(kg_extra=0.0, poda=5):
    """Un presupuesto mínimo (3 bloques en 26/27 y 27/28) con todo lo que lee el cargador, más histórico y podas. `kg_extra` suma toneladas a ACP Mód. 1 de 27/28."""
    def p(anio, fundo, mod, var, cond, ha, plantas, t, poda_, lic, std):
        return {'Año': anio, 'Campaña': f'{anio}/{anio + 1}', 'Fundo': fundo, 'Mód': mod, 'Variedad': var, 'Condición': cond, 'ha': ha, 'kg/Planta': t * 1000 / plantas,
                'Plantas': plantas, 't': t, 'Poda': poda_, 'Instalación': None, 'Licenciatario': lic, 'Licenciatario STD': std, 'Sector': None, 'Transición': None,
                'Inicio Cosecha': None, 'Poda fin': None}
    # Los módulos van como texto: un parquet guarda un solo tipo por columna y pasa a texto los módulos mezclados (1, 9.1, «I+D»); así lo leído es idéntico a lo guardado.
    P = [p(26, 'ACP', '1', 'Sekoya Pop', 'Convencional', 10.0, 1000, 2.0, poda, 'NORTH BAY', 'SEKOYA'),
         p(26, 'ACP', '2', 'Magica', 'Orgánico', 5.0, 500, 1.0, 6, 'OZ BLUE', 'OZ BLUE'),
         p(26, 'QALI', 'Q1', 'Rocio', 'Orgánico', 3.0, 300, 0.5, 2, 'HORTIFRUT', 'HORTIFRUT'),
         p(27, 'ACP', '1', 'Sekoya Pop', 'Convencional', 10.0, 1000, 3.0 + kg_extra, poda, 'NORTH BAY', 'SEKOYA'),
         p(27, 'ACP', '2', 'Magica', 'Orgánico', 5.0, 500, 1.5, 6, 'OZ BLUE', 'OZ BLUE'),
         p(27, 'QALI', 'Q1', 'Rocio', 'Orgánico', 3.0, 300, 0.7, 2, 'HORTIFRUT', 'HORTIFRUT')]
    perfiles = [('ACP', 'Sekoya Pop', poda), ('ACP', 'Magica', 6)]
    return {
        'P': P,
        'C': [{'Fundo': f, 'Variedad': v, 'Sem_Poda': sp, 'Item': i + 1, 'Curva': c, 'Sector': None} for f, v, sp in perfiles for i, c in enumerate((0.1, 0.2, 0.3, 0.4))],
        'T': [{'Fundo': f, 'Variedad': v, 'Sem_Poda': sp, 'Semanas_de_Formación': 24, 'Semanas_de_Cosecha': 4, 'Semana_Campaña': 52} for f, v, sp in perfiles],
        'S': [{'Fundo': 'ACP', 'Módulo': '1', 'Variedad': 'Sekoya Pop', 'Siembra': dt.datetime(2019, 5, 1)}],
        'M': [{'Variedad': 'Sekoya Pop', 'Semana': w, 'Año Frío': 1.0, 'Año Neutral': 1.0, 'Año Caliente': 0.9} for w in (1, 2, 3)],
        'D': [{'empresa': 'ACP', 'module': '1', 'variety': 'Sekoya Pop', 'campaign': '25/26', 'poda': 5, 'semCamp': 52, 'cond': 'Convencional', 'kg': 1000.0, 'tha': 1.0, 'kpl': 1.0}],
        'E': [{'Año': 27, 'Módulo': 'Q1', 'Variedad': 'Rocio', 'sem': {17: 0.5, 18: 0.5}}],
        'W': [{'Año': 27, 'Criterio': 'Total', 'Condicion': 'Convencional', 'Aporte': 0.5, 'STD': 'SEKOYA', 'Detallado': 'NORTH BAY', 'sem': {17: 0.5, 18: 0.5}}],
        'H': [('25/26', '1', 'Sekoya Pop', '', 20, 300.0), ('26/27', '1', 'Sekoya Pop', '', 20, 500.0), ('26/27', '1', 'Sekoya Pop', '', 21, 700.0)],
        'HP': [('25/26', '1', 'Sekoya Pop', '', 300.0, 10.0, 1000), ('26/27', '1', 'Sekoya Pop', '', 1200.0, 10.0, 1000)],
        'PR': [{'serie': 'Real', 'fundo': 'ACP', 'campania': '26/27', 'sector': '', 'modulo': '1', 'variedad': 'Sekoya Pop', 'anio': 2026, 'semana': 5}],
        'K': [{'Campaña': '26/27', 'Kg_Control': KG_DEMO}],
        'formato': 'Formato estándar v1 (demo)', 'matriz_origen': None, 'detalle_origen': 'demo.xlsx', 'bi': 'BI_demo.db', 'podas': 'podas_demo.parquet', 'podas_descartadas': 0,
    }


tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)  # en Windows una conexión sin cerrar bloquea el borrado


def base_nueva(nombre):
    """Una base vacía con el esquema vigente en <tmp>/<nombre>/dashboard.db (sus versiones quedan en <tmp>/<nombre>/versiones/)."""
    ruta = os.path.join(tmp.name, nombre, 'dashboard.db')
    trabajo_bd.abrir_base(ruta).close()
    return ruta


def carpeta_de(db_ruta, vid):
    return os.path.join(os.path.dirname(db_ruta), 'versiones', vid)


print('1. Guardar, leer, listar y eliminar')
ok(versiones_bd._columna([1, 9.1, 'I+D']) == ['1', '9.1', 'I+D'], 'una columna con tipos mezclados (módulos 1, 9.1, I+D) pasa a texto')
ok(versiones_bd._columna([1.0, 2.5, None]) == [1.0, 2.5, None] and versiones_bd._columna([1, 2]) == [1, 2], 'las columnas numéricas se quedan como están')
db1 = base_nueva('a')
orig = hojas_demo()
m = versiones_bd.guardar(db1, orig, 'Ppto de prueba', 'con_nombre', 'prueba')
ok(m['tipo'] == 'con_nombre' and m['nombre'] == 'Ppto de prueba', 'el manifiesto trae el nombre y el tipo')
ok(m['kg'] == {'26/27': 3500, '27/28': 5200}, f"kg por campaña {m['kg']}")
esperados = {'manifiesto.json'} | {n + '.parquet' for n in versiones_bd.ARCHIVOS_DATOS + versiones_bd.ARCHIVOS_OPCIONALES}
ok(set(os.listdir(carpeta_de(db1, m['id']))) == esperados, 'la carpeta trae un parquet por tabla y el manifiesto')
leida = versiones_bd.leer(db1, m['id'])
ok(versiones_bd._tablas_de(leida) == versiones_bd._tablas_de(orig), 'leer devuelve las mismas tablas que se guardaron')
ok(leida['E'][0]['sem'] == {17: 0.5, 18: 0.5} and isinstance(leida['H'][0], tuple), 'las curvas por semana y el histórico vuelven con su forma')
ok(leida['bi'] == 'BI_demo.db' and leida['detalle_origen'] == 'demo.xlsx' and leida['podas'] == 'podas_demo.parquet', 'el origen (BI, detalle, podas) vuelve en la lectura')
ok([v['id'] for v in versiones_bd.listar(db1)] == [m['id']], 'listar muestra la versión')
otra = os.path.join(os.path.dirname(db1), 'otra.db')
ok(versiones_bd.carpeta(otra) != versiones_bd.carpeta(db1) and versiones_bd.listar(otra) == [], 'otra base en la misma carpeta no comparte las versiones')

a1 = versiones_bd.guardar_automatica(db1, orig, 'carga 1')
a2 = versiones_bd.guardar_automatica(db1, orig, 'carga 2')
ok(a1['id'] == a2['id'], 'una automática igual a la anterior no se repite')
for i in range(1, 8):
    versiones_bd.guardar_automatica(db1, hojas_demo(kg_extra=i), f'carga {i + 2}')
lista = versiones_bd.listar(db1)
ok(sum(1 for v in lista if v['tipo'] == 'automatica') == versiones_bd.MAX_AUTOMATICAS, 'quedan solo las últimas 5 automáticas')
ok(any(v['id'] == m['id'] for v in lista), 'la versión con nombre no se borra sola')
ok(versiones_bd.ultima(db1)['kg']['27/28'] == 12200, 'ultima() es la automática más reciente')

dan = versiones_bd.guardar(db1, orig, 'Dañada', 'con_nombre')
os.remove(os.path.join(carpeta_de(db1, dan['id']), 'tiempos.parquet'))
ok(next(v for v in versiones_bd.listar(db1) if v['id'] == dan['id'])['danada'] is True, 'una carpeta sin un parquet aparece como dañada')
for hacer, que in ((lambda: versiones_bd.leer(db1, dan['id']), 'leer una dañada'), (lambda: versiones_bd.leer(db1, '../x'), 'un id con ../'), (lambda: versiones_bd.leer(db1, 'no-existe'), 'un id que no existe')):
    try:
        hacer()
        ok(False, f'{que} debía dar VersionInvalida')
    except versiones_bd.VersionInvalida as e:
        ok(True, f'{que} da VersionInvalida ({e.codigo})')
versiones_bd.eliminar(db1, dan['id'])
ok(not os.path.exists(carpeta_de(db1, dan['id'])), 'eliminar borra la carpeta')

con = sqlite3.connect(db1)
con.execute("insert into precio(condicion, semana, usd_kg) values('Convencional', 1, 3.5)")
con.commit()
con.close()
tm = versiones_bd.guardar(db1, orig, 'Con trabajo', 'con_nombre', trabajo=versiones_bd._trabajo(db1))
ok(set(os.listdir(carpeta_de(db1, tm['id']))) == esperados | {n + '.parquet' for n in versiones_bd.ARCHIVOS_TRABAJO}, 'con trabajo, la carpeta suma sus parquets')
ok(pq.read_table(os.path.join(carpeta_de(db1, tm['id']), 'precios.parquet')).num_rows == 1, 'solo se guardan las semanas que tienen precio')

print('2. aplicar_hojas escribe unas hojas en la base con los controles de siempre')
db2 = base_nueva('b')
inf = cargar_datos.aplicar_hojas(db2, hojas_demo(), 'demo.xlsx', 'huella-demo', [])
ok(inf['estado'] == 'cargado' and inf['ok'], f"estado {inf['estado']}" + ('' if inf['ok'] else ': ' + '; '.join(c['nombre'] for c in inf['controles'] if not c['ok'] and c['grave'])))
ok(inf['kg'].get('26/27') == 3500 and inf['kg'].get('27/28') == 5200, f"kg por campaña {inf['kg']}")
ok(inf['tablas']['cosecha_semana'] == 3 and inf['tablas']['poda_real'] == 1 and inf['tablas']['detalle_excel'] == 1, 'trae el histórico, las podas y el detalle')
hojas_malas = hojas_demo(kg_extra=1)
hojas_malas['K'] = [{'Campaña': '26/27', 'Kg_Control': 9999}]  # el Excel dice 9.999 kg y Programacion suma 3.500
malo = cargar_datos.aplicar_hojas(db2, hojas_malas, 'malo.xlsx', 'h2', [])
ok(malo['estado'] == 'fallo' and not malo['ok'], 'un control grave roto (kg 26/27 ≠ la cifra de control del Excel) da «fallo»')
con = sqlite3.connect(db2)
ok(abs(con.execute('select sum(toneladas) from programacion_tramo').fetchone()[0] - 8.7) < 1e-9, 'y la base anterior queda intacta (rollback)')
con.close()

print('3. Conversión única: base → hojas → base')
dbA = base_nueva('c')
cargar_datos.aplicar_hojas(dbA, hojas_demo(), 'demo.xlsx', 'h1', [])
expA = versiones_bd.exportar_desde_base(dbA)
ok(len(expA['P']) == 6 and len(expA['H']) == 3 and len(expA['HP']) == 2 and len(expA['PR']) == 1 and len(expA['D']) == 1, 'la exportación trae todas las filas')
ok(expA['E'][0]['sem'] == {17: 0.5, 18: 0.5} and expA['W'][0]['sem'] == {17: 0.5, 18: 0.5}, 'las curvas por semana vuelven con semanas enteras')
dbB = base_nueva('d')
infB = cargar_datos.aplicar_hojas(dbB, expA, 'exportada', 'h2', [])
ok(infB['ok'], 'la base se vuelve a cargar con lo exportado y pasa los controles' + ('' if infB['ok'] else ': ' + '; '.join(c['nombre'] for c in infB['controles'] if not c['ok'] and c['grave'])))
expB = versiones_bd.exportar_desde_base(dbB)
ok(versiones_bd.huella_hojas(expA) == versiones_bd.huella_hojas(expB), 'exportar de nuevo da el mismo contenido (la ida y vuelta es estable)')
infA = cargar_datos.aplicar_hojas(base_nueva('e'), hojas_demo(), 'demo.xlsx', 'h1', [])
ok(infB['tablas'] == infA['tablas'] and infB['kg'] == infA['kg'], 'mismas filas por tabla y mismos kg que la carga original')

print('4. Una recarga sin BI ni parquet conserva el histórico (cargar_datos.actualizar)')
db5 = base_nueva('f')
cargar_datos.aplicar_hojas(db5, hojas_demo(), 'demo.xlsx', 'h1', [])  # la base «de hoy»: con histórico y sin versiones todavía
carpeta_arch = os.path.join(tmp.name, 'archivos')
os.makedirs(carpeta_arch)
with open(os.path.join(carpeta_arch, 'Presupuesto_Estandar_demo.xlsx'), 'wb') as f:
    f.write(b'no es un excel de verdad: leer_hojas se sustituye en la prueba')
nuevas = hojas_demo(kg_extra=2)
nuevas.update(H=[], HP=[], PR=[], D=[], M=[], bi=None, podas=None, detalle_origen=None, matriz_origen=None)  # el estándar nuevo no trae histórico ni matriz y sus fuentes (BI, parquet, F-PYA) ya no están
leer_hojas_real = cargar_datos.leer_hojas
cargar_datos.leer_hojas = lambda x, f, a: copy.deepcopy(nuevas)
try:
    inf = cargar_datos.actualizar(db5, carpeta_arch, forzar=True)
finally:
    cargar_datos.leer_hojas = leer_hojas_real
ok(inf['estado'] == 'cargado' and inf['ok'], f"estado {inf['estado']}")
ok(inf['kg']['27/28'] == 7200, f"27/28 pasó a {inf['kg']['27/28']} kg (la carga nueva)")
ok(inf['tablas']['cosecha_semana'] == 3 and inf['tablas']['poda_real'] == 1 and inf['tablas']['detalle_excel'] == 1, 'el histórico, las podas y el detalle se conservaron')
ok(any('Histórico conservado' in a for a in inf['avisos']), 'el informe dice de dónde salió el histórico')
ok(inf['tablas']['matriz_poda'] == 3 and any('matriz de poda' in a for a in inf['avisos']), 'la matriz de poda también se conservó (sin F-PYA en archivos/)')
tipos = [v['tipo'] for v in versiones_bd.listar(db5)]
ok(tipos.count('automatica') == 2, f'hay dos automáticas: el estado anterior y el resultado ({tipos})')
ok(versiones_bd.ultima(db5)['kg']['27/28'] == 7200, 'la última automática es la carga nueva')

h2 = hojas_demo()
h2.update(H=[('26/27', '1', 'Sekoya Pop', '', 30, 1.0)], HP=[], PR=[], D=[])
avisos2 = []
versiones_bd.completar_historico(db5, h2, 'BI_nuevo.db', None, avisos2)  # hay BI nuevo: manda el nuevo
ok(h2['H'] == [('26/27', '1', 'Sekoya Pop', '', 30, 1.0)] and h2['PR'] and any('poda real' in a for a in avisos2) and not any('cosecha semanal' in a for a in avisos2),
   'con un BI nuevo manda el BI nuevo; lo que sigue sin archivo se completa de la versión')

print('5. Restaurar, guardar con nombre y la exclusión mutua')
ok(versiones_bd.guardar_con_nombre(db5, 'Ppto base 27/28')['kg']['27/28'] == 7200, 'guardar con nombre copia lo que está cargado (la última automática)')
primera = [v for v in versiones_bd.listar(db5) if v['tipo'] == 'automatica'][-1]
ok(primera['kg']['27/28'] == 5200, 'la primera automática es el estado anterior (27/28 = 5.200 kg)')
con = sqlite3.connect(db5)
con.execute("insert into precio(condicion, semana, usd_kg) values('Convencional', 2, 4.2)")
con.commit()
con.close()
huella_antes = cargar_datos.ultima_huella(db5)
r = versiones_bd.restaurar(db5, primera['id'])
ok(r['ok'] and r['kg']['27/28'] == 5200, f"restaurar vuelve 27/28 a 5.200 kg ({r['kg']})")
con = sqlite3.connect(db5)
ok(con.execute('select count(*) from precio').fetchone()[0] == 1 and con.execute('select count(*) from cosecha_semana').fetchone()[0] == 3, 'el trabajo (precios) y el histórico siguen ahí')
con.close()
ok(cargar_datos.ultima_huella(db5) == huella_antes, 'la huella de carga no cambia (reiniciar el servidor no recarga el Excel de archivos/)')
ok(versiones_bd.lectura_estandar.leer_estandar(db5)['origen']['huella'] == primera['huella'], 'pero la que informa la API es la de la versión (una página abierta ve que los datos cambiaron)')
ok(versiones_bd.ultima(db5)['kg']['27/28'] == 5200, 'y se guardó una automática del resultado')
h_mala = hojas_demo()
h_mala['K'] = [{'Campaña': '26/27', 'Kg_Control': 1}]
vmala = versiones_bd.guardar(db5, h_mala, 'Con cifra mala', 'con_nombre')
mal = versiones_bd.restaurar(db5, vmala['id'])
ok(not mal['ok'] and mal['estado'] == 'fallo', 'una versión cuya cifra de control no se cumple no se restaura')
con = sqlite3.connect(db5)
ok(abs(con.execute("select sum(t.toneladas) from programacion_tramo t join bloque_campania bc using(bc_id) where bc.campania='27/28'").fetchone()[0] - 5.2) < 1e-9, 'y la base queda como estaba')
con.close()
for nombre_malo in ('', '   ', 'x' * 81):
    try:
        versiones_bd.guardar_con_nombre(db5, nombre_malo)
        ok(False, f'un nombre de {len(nombre_malo)} caracteres debía dar ValueError')
    except ValueError:
        ok(True, f'un nombre de {len(nombre_malo)} caracteres da ValueError')
with versiones_bd.operacion():
    try:
        with versiones_bd.operacion():
            ok(False, 'una segunda operación a la vez debía dar Ocupado')
    except versiones_bd.Ocupado:
        ok(True, 'una segunda operación a la vez da Ocupado')

print('6. El estándar y las diferencias de una versión')
est = versiones_bd.estandar_de_version(db5, primera['id'])
ok(abs(sum(r['t'] for r in est['programacion'] if r['Campaña'] == '27/28') - 5.2) < 1e-9, 'estandar_de_version trae el presupuesto guardado (27/28 = 5,2 t)')
ok(est['origen']['archivo'] == primera['nombre'] and len(est['curvas_ejecucion']) == 1 and len(est['wish_list']) == 1, 'con su origen, sus curvas en ejecución y su Wish List')
ok(isinstance(est['curvas_ejecucion'][0]['semanas'], dict), 'en la forma que lee la página')
cargar_datos.aplicar_hojas(db5, hojas_demo(kg_extra=2, poda=7), 'otra.xlsx', 'h9', [])  # lo actual: ACP Mód. 1 con la poda 7 y 27/28 con +2 t
d = versiones_bd.diferencias(db5, primera['id'])
ok(len(d['filas']) == 2 and {f['campania'] for f in d['filas']} == {'26/27', '27/28'}, f"solo salen los 2 bloques que cambiaron ({len(d['filas'])})")
f2728 = next(f for f in d['filas'] if f['campania'] == '27/28')
ok(f2728['delta'] == 2000 and f2728['kg_version'] == 3000 and f2728['poda_version'] == 5 and f2728['poda_actual'] == 7 and f2728['estado'] == 'cambio', 'kg, poda y estado del bloque que cambió')
ok(d['resumen']['27/28'] == {'version': 5200.0, 'actual': 7200.0, 'delta': 2000.0}, f"resumen de 27/28 {d['resumen']['27/28']}")
ok(d['version']['nombre'] == primera['nombre'], 'dice contra qué versión se comparó')

print('7. La API del servidor')
import http.client  # noqa: E402
import threading  # noqa: E402
from http.server import ThreadingHTTPServer  # noqa: E402

import servidor  # noqa: E402

db7 = base_nueva('g')
cargar_datos.aplicar_hojas(db7, hojas_demo(), 'demo.xlsx', 'h1', [])
versiones_bd.asegurar_version_actual(db7)
db_anterior = servidor.DevHTTPRequestHandler.db_datos
servidor.DevHTTPRequestHandler.db_datos = db7
httpd = ThreadingHTTPServer(('127.0.0.1', 0), servidor.DevHTTPRequestHandler)
puerto = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()


def http_(metodo, ruta, cuerpo=None, con_json=True, cabeceras=None):
    c = http.client.HTTPConnection('127.0.0.1', puerto, timeout=30)
    cab = {**({'Content-Type': 'application/json'} if con_json else {}), **(cabeceras or {})}
    c.request(metodo, ruta, body=None if cuerpo is None else json.dumps(cuerpo), headers=cab)
    r = c.getresponse()
    datos = r.read()
    c.close()
    return r.status, (json.loads(datos) if datos else None)


try:
    st, o = http_('GET', '/api/versiones')
    ok(st == 200 and len(o['versiones']) == 1 and o['versiones'][0]['tipo'] == 'automatica', 'GET /api/versiones lista la automática')
    st, o = http_('POST', '/api/versiones', {'nombre': 'Ppto API'})
    ok(st == 200 and o['version']['nombre'] == 'Ppto API', 'POST /api/versiones guarda una versión con nombre')
    vid = o['version']['id']
    ok(http_('POST', '/api/versiones', {'nombre': ''})[0] == 400, 'un nombre vacío da 400')
    ok(http_('POST', '/api/versiones', {'nombre': 'x'}, con_json=False)[0] == 415, 'sin application/json da 415')
    ok(http_('POST', '/api/versiones', {'nombre': 'x'}, cabeceras={'Origin': 'http://otra-pagina.com'})[0] == 403, 'un Origin ajeno da 403')
    st, o = http_('GET', f'/api/versiones/{vid}/estandar')
    ok(st == 200 and len(o['programacion']) == 6 and o['origen']['archivo'] == 'Ppto API', 'GET …/estandar trae el presupuesto de la versión')
    st, o = http_('GET', f'/api/versiones/{vid}/diferencias')
    ok(st == 200 and o['filas'] == [], 'GET …/diferencias sin cambios no trae filas')
    ok(http_('GET', '/api/versiones/no-existe/estandar')[0] == 404, 'una versión que no existe da 404')
    with versiones_bd.operacion():
        ok(http_('POST', '/api/versiones', {'nombre': 'otra'})[0] == 409, 'con otra operación en curso da 409')
    h_mala7 = hojas_demo()
    h_mala7['K'] = [{'Campaña': '26/27', 'Kg_Control': 1}]
    vmala7 = versiones_bd.guardar(db7, h_mala7, 'Con cifra mala', 'con_nombre')
    st, o = http_('POST', f'/api/versiones/{vmala7["id"]}/restaurar', {})
    ok(st == 422 and 'cifra de control' in o['error'], 'restaurar una versión cuya cifra de control no se cumple falla con 422 y no toca la base')
    ok(http_('DELETE', f'/api/versiones/{vid}', {})[0] == 200, 'DELETE elimina la versión')
    ok(http_('DELETE', f'/api/versiones/{vid}', {})[0] == 404, 'y una segunda vez da 404')
finally:
    httpd.shutdown()
    httpd.server_close()
    servidor.DevHTTPRequestHandler.db_datos = db_anterior

print('8. El arranque del servidor no carga archivos por su cuenta')
db8 = base_nueva('h')
ok(servidor.debe_cargar(False, False, db8), 'sin datos cargados (primer uso) el arranque sí carga')
cargar_datos.aplicar_hojas(db8, hojas_demo(), 'demo.xlsx', 'h1', [])
ok(not servidor.debe_cargar(False, False, db8), 'con la base ya cargada el arranque no carga, aunque haya archivos nuevos en archivos/')
ok(servidor.debe_cargar(True, False, db8) and servidor.debe_cargar(False, True, db8), '--cargar y --forzar-carga sí cargan')
con = sqlite3.connect(db8)
con.execute('pragma user_version = 7')
con.close()
ok(servidor.debe_cargar(False, False, db8), 'una base de un esquema anterior sí se actualiza al arrancar')

print('9. La cifra de control sale del Excel (hoja «Campañas»), no del código')
ok(not hasattr(cargar_datos, 'KG_26_27_OFICIAL'), 'cargar_datos ya no tiene una constante con la cifra oficial')
import estandarizar_archivo as est  # noqa: E402
xlsx9 = os.path.join(tmp.name, 'Presupuesto_Estandar_demo9.xlsx')
d9 = hojas_demo()
anchas = dict(exec_=[{'Año': 27, 'Módulo': 'Q1', 'Variedad': 'Rocio', 17: 0.5, 18: 0.5}], wish=[{'Año': 27, 'Criterio': 'Total', 'Condicion': 'Convencional', 'Aporte_Licenciatario': 0.5,
                                                                                          'Licenciatario_STD': 'SEKOYA', 'Licenciatario_Detallado': 'NORTH BAY', 17: 0.5, 18: 0.5}], wish_labels=['Año 1'])
est.build(xlsx9, prog=d9['P'], curva=d9['C'], tiempos=d9['T'], siembra=d9['S'], matriz=d9['M'], campanias=[{'Campaña': '26/27', 'Kg_Control': 3500}, {'Campaña': '27/28', 'Kg_Control': 9999}], **anchas)
av9 = []
h9 = cargar_datos.leer_hojas(xlsx9, [], av9)
ok([(r['Campaña'], r['Kg_Control']) for r in h9['K']] == [('26/27', 3500), ('27/28', 9999)], 'leer_hojas trae las cifras de control de la hoja «Campañas»')
est.build(xlsx9 + '.sin.xlsx', prog=d9['P'], curva=d9['C'], tiempos=d9['T'], siembra=d9['S'], matriz=d9['M'], **anchas)
av9b = []
ok(cargar_datos.leer_hojas(xlsx9 + '.sin.xlsx', [], av9b)['K'] == [] and any('cifras de control' in a for a in av9b), 'un estándar sin cifras de control se lee y lo avisa')
db9 = base_nueva('i')
h9.update(H=[], HP=[], PR=[], bi=None, podas=None, podas_descartadas=0)  # lo que actualizar() agrega después de leer_hojas
inf9 = cargar_datos.aplicar_hojas(db9, h9, 'demo9.xlsx', 'x', av9)
ok(not inf9['ok'] and [c['nombre'] for c in inf9['controles'] if not c['ok'] and c['grave']] == ['Kg 27/28 = cifra de control del Excel (9,999)'], 'la carga compara CADA campaña con su cifra: 26/27 cumple y 27/28 (5.200 kg contra 9.999) la rechaza')
h9['K'] = h9['K'][:1]
inf9b = cargar_datos.aplicar_hojas(db9, h9, 'demo9.xlsx', 'x', [])
con = sqlite3.connect(db9)
ok(inf9b['ok'] and con.execute("select kg_control from campania where campania='26/27'").fetchone()[0] == 3500, 'con la cifra que sí cumple, carga y deja campania.kg_control tal como la trajo el Excel')
con.close()
av_c = ['Sin detalle del Excel: detalle_excel queda vacía (no hay…)', 'Matriz_Poda sin filas: la tabla matriz_poda queda vacía (…)', 'otro aviso']
h_c = hojas_demo()
h_c.update(D=[], M=[])
versiones_bd.completar_historico(db5, h_c, None, None, av_c)
ok(h_c['M'] and h_c['D'] and not any(a.startswith(('Sin detalle del Excel', 'Matriz_Poda sin filas')) for a in av_c) and 'otro aviso' in av_c, 'los avisos «sin matriz» y «sin detalle» se quitan cuando se conservan de la versión')
vant = versiones_bd.guardar(db5, hojas_demo(), 'Sin cifras', 'con_nombre')
os.remove(os.path.join(carpeta_de(db5, vant['id']), 'campanias.parquet'))
ok(not next(v for v in versiones_bd.listar(db5) if v['id'] == vant['id'])['danada'] and versiones_bd.leer(db5, vant['id'])['K'] == [], 'una versión guardada antes de las cifras de control (sin campanias.parquet) se lee igual')

tmp.cleanup()
print('TODO BIEN' if not fallas else f'FALLARON {len(fallas)}: ' + '; '.join(fallas))
sys.exit(1 if fallas else 0)
