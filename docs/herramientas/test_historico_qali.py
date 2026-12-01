"""
Prueba de la productividad histórica de QALI (servidor.leer_historico_datos / prod_del_excel).
El BI no trae QALI; su historia anual (kg, t/ha, kg/planta por bloque y campaña) está en detalle_excel (hoja «Histórico Cosecha» del F-PYA.001). El servidor la suma a `productividad`
SOLO donde el BI no trae esa empresa y campaña, y nunca al histórico semanal (el Excel no trae el reparto por semana: no se inventa).
Usa una base temporal con el esquema real (esquema_datos.sql); no toca datos/dashboard.db ni ningún archivo de archivos/.

Comprueba:
  1. ACP (que sí está en el BI) no se duplica con el Excel; QALI entra con el nombre del fundo («Qali», no «QALI»), con su condición del Excel y con t/ha y kg/planta.
  2. Las filas del Excel sin kg (0 o vacío) no entran.
  3. El histórico semanal sigue siendo solo el del BI (sin QALI).
  4. Una empresa que no está en la tabla fundo conserva el nombre del Excel.
  5. Una base sin la tabla detalle_excel (v7) se lee igual que antes.

Uso (desde la carpeta del proyecto):  python_portable\\python.exe docs\\herramientas\\test_historico_qali.py
"""
import os
import sqlite3
import sys
import tempfile

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
sys.path.insert(0, RAIZ)
import servidor  # noqa: E402

fallas = []


def ok(cond, msg):
    print(('  OK    ' if cond else '  FALLA ') + msg)
    if not cond:
        fallas.append(msg)


def base(ruta, con_detalle=True):
    db = sqlite3.connect(ruta)
    with open(os.path.join(RAIZ, 'esquema_datos.sql'), encoding='utf-8') as f:
        db.executescript(f.read())
    db.execute("insert into fundo(fundo_id, nombre) values (1, 'ACP'), (2, 'Qali')")
    db.execute("insert into modulo(modulo_id, fundo_id, nombre) values (1, 1, '3')")
    db.execute("insert into variedad(variedad_id, nombre, clave) values (1, 'Biloxi', 'biloxi')")
    db.execute('insert into bloque(bloque_id, modulo_id, variedad_id) values (1, 1, 1)')
    db.execute("insert into campania(campania, anio_inicio) values ('25/26', 2025)")
    db.execute("insert into bloque_campania(bc_id, bloque_id, campania) values (1, 1, '25/26')")
    db.execute("insert into cosecha_semana(bc_id, sector, semana, kg, ha_productivas, plantas_productivas) values (1, '', 10, 100, 2, 50)")
    if not con_detalle:
        db.execute('drop table detalle_excel')
    else:
        db.executemany('insert into detalle_excel(empresa, modulo, variedad, campania, condicion, kg, t_ha, kg_planta) values (?,?,?,?,?,?,?,?)', [
            ('ACP', '3', 'Biloxi', '25/26', None, 99, 9, 9),             # el BI ya trae ACP 25/26: no se duplica
            ('QALI', 'Q1', 'Rocio', '24/25', 'Orgánico', 500, 10, 2),    # QALI no está en el BI: entra
            ('QALI', 'Q1', 'Atlas', '24/25', None, 0, None, None),       # sin kg: no entra
            ('QALI', 'Q2', 'Rocio', '24/25', None, None, None, None),    # sin kg: no entra
            ('NUEVA', 'N1', 'Biloxi', '24/25', None, 7, 1, 1)])          # empresa que no está en fundo: conserva su nombre
    db.commit()
    db.close()


tmp = tempfile.TemporaryDirectory()
ruta = os.path.join(tmp.name, 'prueba.db')
base(ruta)
filas, prod = servidor.leer_historico_datos(ruta)
print('1. Productividad: ACP no se duplica, QALI entra con el nombre del fundo')
ok([p['company'] for p in prod if p['company'] == 'ACP'] == ['ACP'], 'ACP 25/26 sale una sola vez (la del BI)')
qali = [p for p in prod if p['company'] == 'Qali']
ok(len(qali) == 1 and qali[0]['campaign'] == '24/25' and qali[0]['module'] == 'Q1' and qali[0]['variety'] == 'Rocio', f'QALI 24/25 Q1 Rocio entra como «Qali» ({len(qali)} fila)')
ok(qali and (qali[0]['kg'], qali[0]['t_ha'], qali[0]['kg_plant'], qali[0]['condition'], qali[0]['sector']) == (500, 10, 2, 'Orgánico', None), 'con kg, t/ha, kg/planta y condición del Excel, sin sector')
print('2. Filas sin kg')
ok(len(prod) == 3, f'solo 3 filas de productividad (ACP, QALI y la empresa nueva); hay {len(prod)}')
print('3. Histórico semanal')
ok(len(filas) == 1 and filas[0]['company'] == 'ACP', 'el histórico semanal sigue siendo solo el del BI (1 fila ACP)')
print('4. Empresa que no está en fundo')
ok(any(p['company'] == 'NUEVA' for p in prod), 'conserva el nombre del Excel («NUEVA»)')
print('5. Base sin la tabla detalle_excel (v7)')
ruta7 = os.path.join(tmp.name, 'v7.db')
base(ruta7, con_detalle=False)
filas7, prod7 = servidor.leer_historico_datos(ruta7)
ok(len(prod7) == 1 and prod7[0]['company'] == 'ACP' and len(filas7) == 1, 'se lee igual que antes: solo el BI')

tmp.cleanup()
print('\n' + ('FALLÓ: ' + '; '.join(fallas) if fallas else 'TODO BIEN'))
sys.exit(1 if fallas else 0)
