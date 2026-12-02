"""
Servidor HTTP Local para Dashboard Presupuesto Arándano Evergreen
- Sirve los archivos estáticos en http://localhost:8791
- Abre automáticamente el navegador predeterminado
- Desactiva el caché del navegador para ver cambios de JS/CSS al instante
- Sin CORS y solo para «localhost»/«127.0.0.1»: ninguna otra página web puede leer las bases ni los Excel de esta carpeta
- Lee las bases SQLite (.db) de una carpeta local y le entrega el histórico de cosecha a la página (solo lectura):
    GET /api/bd/lista                      → los .db de la carpeta y qué trae cada uno
    GET /api/bd/historico[?archivo=X.db]   → el histórico semanal y la productividad de ese .db (por defecto, el más reciente)
    GET /api/podas                         → la poda REAL del histórico de podas: de datos/dashboard.db si ya está cargada ahí; si no, del .parquet con «podas» en el nombre (carpeta de bases, archivos/ o datos/; necesita pyarrow)
- La base datos/dashboard.db es la fuente de verdad: el servidor solo la lee y la entrega. **Arrancar no la toca**: los Excel de archivos/ no pueden pisarla por su cuenta.
  Para cargar datos nuevos (Presupuesto_Estandar_*.xlsx y, si su matriz de poda viene vacía, el F-PYA.001, más el BI de cosecha y el parquet de podas) se hace a propósito:
  `python_portable/python.exe cargar_datos.py` o arrancar con --cargar (solo si algún archivo cambió; antes guarda una versión, ver versiones_bd.py). Única excepción: si todavía no hay
  base con datos del esquema vigente (primer uso, o una base de un esquema anterior que hay que actualizar), el arranque sí carga. Si la carga falla o falta openpyxl, el servidor arranca igual:
    GET /api/datos/estado                  → qué se cargó, cuándo y cómo salieron los controles
    GET /api/datos/estandar                → las hojas del presupuesto (Programacion, Curva_Proyectada, Tiempos, Curvas en ejecución, Wish List, siembra, matriz de poda)
                                             con las mismas columnas del Excel estandarizado, y `detalle_excel` (la hoja «Histórico Cosecha» del F-PYA.001; [] si falta)
    GET /api/datos/detalle_excel           → solo ese detalle: {archivo, filas} (lo que la página lee al abrir cuando el presupuesto ya está al día)
    GET /api/datos/historico               → el histórico de cosecha de datos/dashboard.db (el BI cargado ahí), en la misma forma que /api/bd/historico; la productividad se completa con el detalle del Excel donde el BI no trae la empresa (QALI)
- Guarda el trabajo de la persona (escenarios y precios del Wish List) en esa misma base (trabajo_bd.py); es lo único que la página escribe:
    GET /api/trabajo                       → {disponible, escenarios, precios, escenariosActualizado, preciosActualizado}
    PUT /api/trabajo                       → reemplaza los escenarios y/o los precios que traiga el cuerpo JSON ({escenarios: [...], precios: {...}}); todo o nada
                                             (solo con Content-Type: application/json y, si viene, un Origin de localhost: otra página web no puede escribir aquí)

- Versiones de la base en parquet (datos/versiones/, versiones_bd.py; necesita pyarrow):
    GET /api/versiones                     → las versiones (automáticas y con nombre) con sus kg por campaña
    POST /api/versiones {nombre}           → guarda lo cargado como versión con nombre
    GET /api/versiones/<id>/estandar       → los datos de esa versión en la forma de /api/datos/estandar (para compararla en la página)
    GET /api/versiones/<id>/diferencias    → sus diferencias contra lo cargado, bloque por bloque
    POST /api/versiones/<id>/restaurar     → vuelve los datos a los de esa versión (el trabajo de la persona no se toca)
    DELETE /api/versiones/<id>             → la elimina
  Las que escriben, solo con application/json y de una en una (409 si hay otra en curso).

Carpeta de las bases (la primera que exista de estas):
  1. python servidor.py --bd "C:\\ruta\\a\\la\\carpeta"
  2. la variable de entorno DASHBOARD_BD
  3. un archivo bd_carpeta.txt junto a este script, con la ruta en la primera línea (sirve para una carpeta de Google Drive)
  4. la subcarpeta BD de este proyecto
Otras opciones: --puerto 8791, --sin-navegador, --cargar (carga archivos/ al iniciar si algún archivo cambió), --forzar-carga (carga aunque no hayan cambiado), --sin-carga (nunca carga, ni la primera vez),
                --datos RUTA.db (otra base en vez de datos/dashboard.db; sirve para probar sin tocar la tuya)
"""

import argparse
import base64
import binascii
import datetime
import json
import os
import socket
import sqlite3
import sys
import threading
import urllib.parse
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = 8791
DIRECTORY = os.path.dirname(os.path.abspath(__file__))
if DIRECTORY not in sys.path:
    sys.path.insert(0, DIRECTORY)  # el Python portable (modo embebido) no incluye la carpeta del script: hace falta para importar cargar_datos
import cosecha_bi  # noqa: E402 (después de poner DIRECTORY en sys.path)
import forecast_arandano  # noqa: E402
try:
    import forecast_cortes  # noqa: E402
except ImportError:  # sin pyarrow no hay cortes Parquet: el servidor arranca igual y /api/forecast/cortes lo dice
    forecast_cortes = None
import forecast_generador  # noqa: E402
import trabajo_bd  # noqa: E402
try:
    import versiones_bd  # noqa: E402
except ImportError:  # sin pyarrow no hay versiones: el servidor arranca igual y /api/versiones lo dice
    versiones_bd = None
from cosecha_bi import SQL_BASE, SQL_HIST, SQL_PROD, abrir, tablas  # noqa: E402

BD_DIR = os.path.join(DIRECTORY, 'BD')
ARCHIVOS_DIR = os.path.join(DIRECTORY, 'archivos')
DB_DATOS = os.path.join(DIRECTORY, 'datos', 'dashboard.db')


# Bases SQLite: lista y lectura del histórico (solo lectura; la carpeta es la única ruta que se abre)
def carpeta_bd(argumento=None):
    """Carpeta con los .db: --bd, DASHBOARD_BD, bd_carpeta.txt o la subcarpeta BD."""
    cand = [argumento, os.environ.get('DASHBOARD_BD')]
    cfg = os.path.join(DIRECTORY, 'bd_carpeta.txt')
    if os.path.exists(cfg):
        with open(cfg, encoding='utf-8-sig') as f:
            cand.append((f.readline() or '').strip())
    cand.append(BD_DIR)
    for c in cand:
        if c and os.path.isdir(os.path.expandvars(os.path.expanduser(c))):
            return os.path.abspath(os.path.expandvars(os.path.expanduser(c)))
    return BD_DIR


def iso(ts):
    return datetime.datetime.fromtimestamp(ts).isoformat(timespec='seconds')


def describir(ruta):
    """Qué trae un .db. tipo: 'cosecha' (una tabla `cosecha` con el BI), 'instantanea' (copia de la página: app_payload) o 'otro'."""
    info = {'nombre': os.path.basename(ruta), 'bytes': os.path.getsize(ruta), 'modificado': iso(os.path.getmtime(ruta)), 'tipo': 'otro', 'valido': False}
    try:
        db = abrir(ruta)
        try:
            t = tablas(db)
            if 'cosecha' in t:
                n = db.execute('select count(*) from cosecha').fetchone()[0]
                semanales = db.execute(f'select count(*) from (select 1 from ({SQL_BASE}) group by camp, modulo, variedad, sector, semana)').fetchone()[0]
                camps = [r[0] for r in db.execute(f'select distinct camp from ({SQL_BASE}) order by 1')]
                kg = db.execute(f'select coalesce(sum(kg_total), 0) from ({SQL_BASE})').fetchone()[0]
                info.update(tipo='cosecha', valido=semanales > 0, filas=semanales, filas_dia=n, kg=round(kg), campanias=camps,
                            fechas=list(db.execute('select min(fecha), max(fecha) from cosecha').fetchone()))
            elif 'app_payload' in t:
                meta = dict(db.execute('select key, value from app_meta').fetchall()) if 'app_meta' in t else {}
                resumen = json.loads(meta.get('summary') or '{}')
                fila = db.execute("select json from app_payload where kind='history'").fetchone()
                n = len(json.loads(fila[0])) if fila else 0
                info.update(tipo='instantanea', valido=n > 0, filas=n, origen=resumen.get('fileName'))
            else:
                info['error'] = 'No trae el histórico de cosecha (tabla cosecha).'
        finally:
            db.close()
    except Exception as e:  # archivo dañado, bloqueado o que no es SQLite
        info['error'] = f'No se pudo abrir: {e}'
    return info


def lista_bd(carpeta):
    archivos = []
    if os.path.isdir(carpeta):
        for e in os.scandir(carpeta):
            if e.is_file() and e.name.lower().endswith(('.db', '.sqlite', '.sqlite3')):
                archivos.append(describir(e.path))
    archivos.sort(key=lambda a: a['modificado'], reverse=True)
    return {'carpeta': carpeta, 'existe': os.path.isdir(carpeta), 'archivos': archivos}


def leer_historico(ruta):
    """El histórico en la misma forma que lo arma la página (state.history y state.historyProductivity)."""
    db = abrir(ruta)
    try:
        t = tablas(db)
        if 'cosecha' in t:
            filas = [{'company': 'ACP', 'campaign': r[0], 'module': r[1], 'variety': r[2], 'licenciatario': '', 'condition': '', 'sector': r[3] or None, 'week': r[4], 'kg': r[5]}
                     for r in db.execute(SQL_HIST)]
            prod = [{'company': 'ACP', 'campaign': r[0], 'module': r[1], 'variety': r[2], 'licenciatario': '', 'condition': '', 'sector': r[3] or None, 'kg': r[4], 't_ha': r[5], 'kg_plant': r[6]}
                    for r in db.execute(SQL_PROD)]
            return filas, prod
        if 'app_payload' in t:
            def payload(k):
                r = db.execute('select json from app_payload where kind=?', (k,)).fetchone()
                return json.loads(r[0]) if r else []
            return payload('history'), payload('historyProductivity')
        raise ValueError('El archivo no trae el histórico de cosecha.')
    finally:
        db.close()


def archivo_podas(carpeta):
    return cosecha_bi.archivo_podas(carpeta, ARCHIVOS_DIR, os.path.dirname(DB_DATOS))


def leer_podas(ruta):
    """Solo la serie «Real»: [{company, campaign 'AA/BB', module, variety, sector, year (anio_poda), week (sem_poda)}]. Las columnas: serie, fundo, campania, sector, modulo, variedad, anio_poda, sem_poda."""
    return [{'company': p['fundo'], 'campaign': p['campania'], 'module': p['modulo'], 'variety': p['variedad'], 'sector': p['sector'], 'year': p['anio'], 'week': p['semana']}
            for p in map(cosecha_bi.poda_normalizada, cosecha_bi.leer_podas_parquet(ruta)) if p and p['serie'] == 'Real']


SQL_COSECHA_DATOS = '''
SELECT bc.campania, f.nombre, m.nombre, v.nombre, c.sector, c.semana, c.kg, c.ha_productivas, c.plantas_productivas
FROM cosecha_semana c JOIN bloque_campania bc ON bc.bc_id = c.bc_id JOIN bloque b ON b.bloque_id = bc.bloque_id JOIN modulo m ON m.modulo_id = b.modulo_id
JOIN fundo f ON f.fundo_id = m.fundo_id JOIN variedad v ON v.variedad_id = b.variedad_id ORDER BY bc.campania, m.nombre, v.nombre, c.sector, c.semana'''
SQL_PODAS_DATOS = '''
SELECT f.nombre, p.campania, m.nombre, v.nombre, p.sector, p.anio_poda, p.sem_poda FROM poda_real p JOIN bloque b ON b.bloque_id = p.bloque_id JOIN modulo m ON m.modulo_id = b.modulo_id
JOIN fundo f ON f.fundo_id = m.fundo_id JOIN variedad v ON v.variedad_id = b.variedad_id WHERE p.serie = 'Real' ORDER BY p.poda_id'''


def hay_datos(ruta, tabla):
    """¿La base cargada tiene filas en esa tabla? (False si no existe la base o es de un esquema anterior)"""
    if not os.path.exists(ruta):
        return False
    try:
        db = abrir(ruta)
        try:
            return db.execute(f'select exists (select 1 from {tabla})').fetchone()[0] == 1
        finally:
            db.close()
    except sqlite3.Error:
        return False


def leer_podas_datos(ruta):
    """La poda real de datos/dashboard.db, en la misma forma que leer_podas (el parquet)."""
    db = abrir(ruta)
    try:
        return [{'company': f, 'campaign': c, 'module': m, 'variety': v, 'sector': s, 'year': a, 'week': w} for f, c, m, v, s, a, w in db.execute(SQL_PODAS_DATOS)]
    finally:
        db.close()


def prod_del_excel(db, con_bi):
    """Productividad anual (kg, t/ha, kg/planta por bloque y campaña) del detalle del Excel (detalle_excel) para las empresas y campañas que el BI no trae (hoy, QALI 19/20 a 25/26).
    El Excel no trae el reparto semanal: esas filas no van al histórico semanal (no se inventa). `con_bi` = {(EMPRESA, campaña)} que ya vienen del BI."""
    if 'detalle_excel' not in tablas(db):
        return []
    nombres = {n.upper(): n for (n,) in db.execute('select nombre from fundo')}  # «QALI» del Excel = «Qali» de la base
    return [{'company': nombres.get(emp.upper(), emp), 'campaign': camp, 'module': mod, 'variety': var, 'licenciatario': '', 'condition': cond or '', 'sector': None, 'kg': kg, 't_ha': tha, 'kg_plant': kpl}
            for emp, mod, var, camp, cond, kg, tha, kpl in db.execute('select empresa, modulo, variedad, campania, condicion, kg, t_ha, kg_planta from detalle_excel where kg > 0 order by detalle_id')
            if (emp.upper(), camp) not in con_bi]


def leer_historico_datos(ruta):
    """El histórico de cosecha de datos/dashboard.db, en la forma de leer_historico: (filas semanales, productividad por campaña + módulo + variedad + sector).
    El BI no trae condición ni breeder (vacíos) y se asume ACP; las ha y plantas están en la primera semana de cada grupo y se suman.
    La productividad se completa con el detalle del Excel donde el BI no trae la empresa y campaña (prod_del_excel)."""
    db = abrir(ruta)
    try:
        filas, grupos = [], {}
        for camp, fundo, mod, var, sector, sem, kg, ha, pl in db.execute(SQL_COSECHA_DATOS):
            filas.append({'company': fundo, 'campaign': camp, 'module': mod, 'variety': var, 'licenciatario': '', 'condition': '', 'sector': sector or None, 'week': sem, 'kg': kg})
            g = grupos.setdefault((camp, fundo, mod, var, sector), [0.0, None, None])
            g[0] += kg
            if ha is not None:
                g[1] = (g[1] or 0) + ha
            if pl is not None:
                g[2] = (g[2] or 0) + pl
        prod = [{'company': fundo, 'campaign': camp, 'module': mod, 'variety': var, 'licenciatario': '', 'condition': '', 'sector': sector or None, 'kg': kg,
                 't_ha': kg / 1000.0 / ha if ha and ha > 0 else None, 'kg_plant': kg / pl if pl and pl > 0 else None}
                for (camp, fundo, mod, var, sector), (kg, ha, pl) in grupos.items()]
        return filas, prod + prod_del_excel(db, {(fundo.upper(), camp) for camp, fundo, *_ in grupos})
    finally:
        db.close()


# Datos de los archivos (presupuesto estandarizado) en datos/dashboard.db: los escribe cargar_datos.py cuando se pide (--cargar, --forzar-carga o primer uso); aquí solo se leen, en solo lectura.
def base_al_dia(ruta):
    """¿La base existe, es del esquema vigente y ya tiene presupuesto cargado? Si no (primer uso o una base de un esquema anterior) el arranque sí carga o actualiza."""
    if not hay_datos(ruta, 'programacion_tramo'):
        return False
    con = sqlite3.connect(f'file:{ruta}?mode=ro', uri=True)
    try:
        return con.execute('pragma user_version').fetchone()[0] == trabajo_bd.VERSION_ESQUEMA
    finally:
        con.close()


def debe_cargar(cargar, forzar, ruta):
    """El arranque NO toca la base por su cuenta: la base es la fuente de verdad y los Excel de archivos/ no pueden pisarla. Solo carga si se pide (--cargar o --forzar-carga)
    o si no hay una base con datos del esquema vigente (primer uso, o un esquema anterior que hay que actualizar)."""
    return bool(cargar or forzar or not base_al_dia(ruta))


def cargar_al_iniciar(forzar=False):
    """Carga archivos/ → datos/dashboard.db si algún archivo cambió. Devuelve el informe de la carga, o None si no se pudo. Nunca impide que el servidor arranque."""
    try:
        import cargar_datos
    except ImportError as e:
        pista = ' (viene en la carpeta python_portable; si usas otro Python: pip install openpyxl)' if e.name == 'openpyxl' else ''
        print(f'Datos (SQLite): no se cargó nada: falta el módulo «{e.name}»{pista}.')
        return None
    try:
        bi, podas = cargar_datos.encontrar_historicos(DevHTTPRequestHandler.carpeta_bd, ARCHIVOS_DIR, os.path.dirname(DB_DATOS))
        inf = cargar_datos.actualizar(DB_DATOS, ARCHIVOS_DIR, forzar=forzar, bi=bi, podas=podas)
    except Exception as e:  # archivo dañado, base bloqueada…: se avisa con la causa y el servidor sigue con la base que haya
        print(f'Datos (SQLite): la carga falló: {type(e).__name__}: {e}')
        return None
    estado = inf['estado']
    if estado == 'omitido':
        print(f"Datos (SQLite): sin cambios en {inf['archivo']}; se usa {DB_DATOS}")
    elif estado == 'cargado':
        n = sum(inf['tablas'].values())
        print(f"Datos (SQLite): cargado {inf['archivo']} en {inf['segundos']} s ({n:,} filas, {sum(1 for c in inf['controles'] if c['ok'])} controles bien, {len(inf['avisos'])} avisos)")
    elif estado == 'migrado':
        print(f"Datos (SQLite): base actualizada a la v8 sin recargar nada (respaldo {os.path.basename(inf['respaldo'])}); detalle del Excel: {inf['filas']} filas de {inf['detalle'] or '— (sin F-PYA)'}" + ''.join(f'. {a}' for a in inf['avisos']))
    elif estado == 'fallo':
        malos = [c['nombre'] for c in inf['controles'] if not c['ok'] and c['grave']]
        print(f"Datos (SQLite): NO se cargó {inf['archivo']}: falló un control ({'; '.join(malos)}). Sigue la base anterior, si la hay.")
    else:
        print(f"Datos (SQLite): {inf['avisos'][0]}")
    return inf


def estado_datos(ruta, inicio=None):
    """Qué hay cargado: la última carga buena (con sus controles y avisos) y lo que pasó en este inicio del servidor."""
    db = abrir(ruta)
    try:
        fila = db.execute("select json_extract(valor, '$') from parametro where clave='ultimo_informe_carga'").fetchone()
    finally:
        db.close()
    informe = json.loads(fila[0]) if fila and fila[0] else None
    return {'archivo': {'nombre': os.path.basename(ruta), 'bytes': os.path.getsize(ruta), 'modificado': iso(os.path.getmtime(ruta))}, 'ultima_carga': informe,
            'al_iniciar': {k: inicio.get(k) for k in ('estado', 'ok', 'archivo', 'segundos', 'avisos')} if inicio else None}


from lectura_estandar import detalle_excel, leer_estandar  # noqa: E402 (se movieron a lectura_estandar.py)


def resumen_historico(ruta, filas):
    """El «archivo» del histórico de dashboard.db, con la misma forma que describir() para un .db del BI. `modificado` es la fecha de la última carga (no la del archivo,
    que cambia al guardar escenarios): la página la usa como firma para saber si volver a leer."""
    db = abrir(ruta)
    try:
        fila = db.execute("select valor from parametro where clave='ultimo_informe_carga'").fetchone()
    finally:
        db.close()
    informe = json.loads(fila[0]) if fila else {}
    camps = sorted({r['campaign'] for r in filas})
    return {'nombre': os.path.basename(ruta), 'tipo': 'datos', 'valido': True, 'modificado': informe.get('cargado'), 'bytes': len(filas), 'filas': len(filas), 'campanias': camps, 'origen': informe.get('bi')}


def _rechazar_nan_json(tok):
    raise ValueError(f'Constante JSON no permitida ({tok}).')


def responder_json(handler, codigo, obj):
    cuerpo = json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
    handler.send_response(codigo)
    handler.send_header('Content-Type', 'application/json; charset=utf-8')
    handler.send_header('Content-Length', str(len(cuerpo)))
    if codigo == 413:
        handler.send_header('Connection', 'close')
        handler.close_connection = True
    handler.end_headers()
    handler.wfile.write(cuerpo)
    handler.wfile.flush()
    if codigo == 413:
        # En Windows cerrar el socket con datos sin leer en el buffer TCP provoca RST (WinError 10053) antes de que el cliente lea el 413.
        # Drenamos de forma acotada (máx. 1 MB sin retener en RAM) y cerramos limpiamente el canal de escritura.
        import socket
        try:
            restante = min(int(handler.headers.get('Content-Length') or 0), 1024 * 1024)
            while restante > 0:
                bloque = handler.rfile.read(min(restante, 65536))
                if not bloque:
                    break
                restante -= len(bloque)
        except (ValueError, OSError):
            pass
        try:
            handler.connection.shutdown(socket.SHUT_WR)
        except OSError:
            pass


class ServidorExclusivo(ThreadingHTTPServer):
    """Toma el puerto en exclusiva. Con SO_REUSEADDR (lo que pone HTTPServer), Windows deja que DOS servidores escuchen el mismo puerto y las
    peticiones siguen yendo al más viejo, con su código desactualizado (pasó el 30/11/2026). Así el segundo falla al arrancar (OSError en run)."""

    allow_reuse_address = os.name != "nt"  # en Linux/macOS solo permite reusar un puerto en TIME_WAIT: ahí se conserva

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class DevHTTPRequestHandler(SimpleHTTPRequestHandler):
    carpeta_bd = BD_DIR
    db_datos = DB_DATOS
    carga_inicio = None  # el informe de la carga de este inicio (cargar_al_iniciar)
    _sem_preview = threading.Semaphore(2)
    EXTENSIONES_PUBLICAS = frozenset({
        '.html', '.htm', '.js', '.mjs', '.css',
        '.png', '.jpg', '.jpeg', '.svg', '.ico', '.kmz', '.webp',
        '.woff', '.woff2', '.ttf',
    })
    DIRECTORIOS_BLOQUEADOS = frozenset({
        'datos', 'archivos', 'bd', 'docs', 'python_portable', '__pycache__', 'archivados',
    })

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def setup(self):
        super().setup()
        try:
            self.connection.settimeout(30)
        except OSError:
            pass

    def list_directory(self, path):
        self.send_error(403, 'Listado de directorios deshabilitado')
        return None

    def _parse_url(self):
        try:
            return urllib.parse.urlparse(self.path)
        except ValueError:
            self.send_error(400, 'URL malformada')
            return None

    def _ruta_estatica_permitida(self, url_path):
        raw = urllib.parse.unquote(url_path or '')
        if '\\' in raw or '\x00' in raw:
            return False
        partes = [p for p in raw.split('/') if p]
        if any(p in ('.', '..') or p.startswith('.') for p in partes):
            return False
        if not partes:
            return True  # '/' -> index.html
        primero = partes[0].lower()
        if primero == 'api' or primero in self.DIRECTORIOS_BLOQUEADOS:
            return False
        _, ext = os.path.splitext(partes[-1].lower())
        return ext in self.EXTENSIONES_PUBLICAS

    def host_permitido(self):
        # Solo se atiende a quien pide «localhost» o «127.0.0.1»: un nombre ajeno apuntado a esta PC (DNS rebinding) recibe 403.
        hosts = self.headers.get_all('Host') or []
        if len(hosts) > 1:
            self.send_error(400, 'Cabecera Host duplicada')
            return False
        raw_host = hosts[0] if hosts else ''
        host = raw_host.rsplit(':', 1)[0].strip('[]').lower()
        if host in ('localhost', '127.0.0.1'):
            return True
        self.send_error(403, 'Host no permitido')
        return False

    def do_HEAD(self):
        if not self.host_permitido():
            return
        url = self._parse_url()
        if url is None:
            return
        if not self._ruta_estatica_permitida(url.path):
            return self.send_error(403, 'Acceso denegado')
        super().do_HEAD()

    def do_GET(self):
        if not self.host_permitido():
            return
        url = self._parse_url()
        if url is None:
            return
        if url.path == '/api/podas':
            try:
                return self.api_podas()
            except (BrokenPipeError, ConnectionResetError):
                raise
            except Exception as e:  # archivo dañado o con otras columnas
                return responder_json(self, 500, {'error': f'{type(e).__name__}: {e}'})
        if url.path.startswith('/api/bd/'):
            return self.api_bd(url)
        if url.path.startswith('/api/datos/'):
            return self.api_datos(url)
        if url.path == '/api/versiones' or url.path.startswith('/api/versiones/'):
            return self.api_versiones('GET', url)
        if url.path == '/api/trabajo':
            return self.api_trabajo_leer()
        if url.path == '/api/forecast' or url.path.startswith('/api/forecast/'):
            return self.api_forecast('GET', url)
        if url.path.startswith('/api/'):
            return responder_json(self, 404, {'error': 'Ruta desconocida.'})
        if not self._ruta_estatica_permitida(url.path):
            return self.send_error(403, 'Acceso denegado')
        return super().do_GET()

    def do_PUT(self):
        if not self.host_permitido():
            return
        url = self._parse_url()
        if url is None:
            return
        if url.path != '/api/trabajo':
            return self.send_error(404, 'Ruta desconocida')
        self.api_trabajo_guardar()

    def do_POST(self):
        if not self.host_permitido():
            return
        url = self._parse_url()
        if url is None:
            return
        if url.path == '/api/versiones' or url.path.startswith('/api/versiones/'):
            return self.api_versiones('POST', url)
        if url.path == '/api/forecast' or url.path.startswith('/api/forecast/'):
            return self.api_forecast('POST', url)
        return self.send_error(404, 'Ruta desconocida')

    def do_DELETE(self):
        if not self.host_permitido():
            return
        url = self._parse_url()
        if url is None:
            return
        if url.path == '/api/versiones' or url.path.startswith('/api/versiones/'):
            return self.api_versiones('DELETE', url)
        if url.path == '/api/forecast' or url.path.startswith('/api/forecast/'):
            return self.api_forecast('DELETE', url)
        return self.send_error(404, 'Ruta desconocida')

    def rechaza_escritura(self):
        """Escribir es lo delicado: solo JSON y, si trae Origin, exactamente de este servidor HTTP localhost (mismo esquema y puerto)."""
        origenes = self.headers.get_all('Origin')
        if origenes:
            if len(origenes) > 1:
                responder_json(self, 403, {'error': 'Cabecera Origin duplicada.'})
                return True
            origen = origenes[0]
            try:
                u = urllib.parse.urlparse(origen)
                port_u = u.port
            except ValueError:
                responder_json(self, 403, {'error': 'Origen malformado.'})
                return True
            srv_port = getattr(self.server, 'server_port', None)
            eff_port = port_u if port_u is not None else (80 if u.scheme == 'http' else 443)
            if (
                u.scheme != 'http'
                or u.username
                or u.password
                or (u.path or '') != ''
                or u.query
                or u.fragment
                or (u.hostname or '').lower() not in ('localhost', '127.0.0.1')
                or (srv_port is not None and eff_port != srv_port)
            ):
                responder_json(self, 403, {'error': 'Origen no permitido.'})
                return True
        media_type = (self.headers.get('Content-Type') or '').split(';', 1)[0].strip().lower()
        if media_type != 'application/json':
            responder_json(self, 415, {'error': 'El cuerpo debe ser application/json.'})
            return True
        if self.headers.get('Transfer-Encoding'):
            responder_json(self, 501, {'error': 'Transfer-Encoding no soportado; envía Content-Length explícito.'})
            return True
        return False

    def leer_json(self, limite=65536):
        """El cuerpo JSON de la petición ({} si viene vacío); rechaza Content-Length negativo/duplicado y constantes NaN/Infinity."""
        cls_hdr = self.headers.get_all('Content-Length') or []
        if len(cls_hdr) > 1:
            raise ValueError('Content-Length duplicado.')
        raw_cl = cls_hdr[0] if cls_hdr else None
        largo = int(raw_cl) if raw_cl is not None and raw_cl != '' else 0
        if largo < 0:
            raise ValueError('Content-Length inválido.')
        if largo > limite:
            raise ValueError('El cuerpo es demasiado grande.')
        cuerpo = json.loads(self.rfile.read(largo).decode('utf-8'), parse_constant=_rechazar_nan_json) if largo else {}
        if not isinstance(cuerpo, dict):
            raise ValueError('El cuerpo debe ser un objeto JSON.')
        return cuerpo

    def api_versiones(self, metodo, url):
        if versiones_bd is None:
            return responder_json(self, 501, {'error': 'Falta pyarrow para guardar y leer versiones (viene en python_portable; si usas otro Python: pip install pyarrow).'})
        try:
            partes = [urllib.parse.unquote(p) for p in url.path.split('/') if p][2:]  # /api/versiones/<id>/<acción>
            if metodo == 'GET':
                return self.versiones_leer(partes)
            if self.rechaza_escritura():
                return
            cuerpo = self.leer_json()
            with versiones_bd.operacion():  # las operaciones que escriben, de una en una
                return self.versiones_escribir(metodo, partes, cuerpo)
        except versiones_bd.Ocupado as e:
            return responder_json(self, 409, {'error': str(e)})
        except versiones_bd.VersionInvalida as e:
            return responder_json(self, e.codigo, {'error': str(e)})
        except (ValueError, UnicodeDecodeError) as e:  # JSON mal formado o datos que no tienen la forma esperada
            return responder_json(self, 400, {'error': str(e)})
        except (BrokenPipeError, ConnectionResetError):
            raise
        except Exception as e:
            return responder_json(self, 500, {'error': f'{type(e).__name__}: {e}'})

    def versiones_leer(self, partes):
        if not partes:
            return responder_json(self, 200, {'versiones': versiones_bd.listar(self.db_datos)})
        if len(partes) == 2 and partes[1] == 'estandar':
            return responder_json(self, 200, versiones_bd.estandar_de_version(self.db_datos, partes[0]))
        if len(partes) == 2 and partes[1] == 'diferencias':
            return responder_json(self, 200, versiones_bd.diferencias(self.db_datos, partes[0]))
        return responder_json(self, 404, {'error': 'Ruta desconocida.'})

    def versiones_escribir(self, metodo, partes, cuerpo):
        if metodo == 'POST' and not partes:
            return responder_json(self, 200, {'ok': True, 'version': versiones_bd.guardar_con_nombre(self.db_datos, cuerpo.get('nombre'))})
        if metodo == 'POST' and len(partes) == 2 and partes[1] == 'renombrar':
            return responder_json(self, 200, {'ok': True, 'version': versiones_bd.renombrar(self.db_datos, partes[0], cuerpo.get('nombre'))})
        if metodo == 'POST' and len(partes) == 2 and partes[1] == 'restaurar':
            inf = versiones_bd.restaurar(self.db_datos, partes[0])
            if not inf['ok']:
                malos = '; '.join(c['nombre'] for c in inf['controles'] if not c['ok'] and c['grave'])
                return responder_json(self, 422, {'error': f'No se restauró: falló un control ({malos}). La base quedó como estaba.'})
            return responder_json(self, 200, {'ok': True, 'kg': inf['kg'], 'avisos': inf['avisos']})
        if metodo == 'DELETE' and len(partes) == 1:
            versiones_bd.eliminar(self.db_datos, partes[0])
            return responder_json(self, 200, {'ok': True})
        return responder_json(self, 404, {'error': 'Ruta desconocida.'})

    def api_trabajo_leer(self):
        try:
            return responder_json(self, 200, trabajo_bd.leer(self.db_datos))
        except (BrokenPipeError, ConnectionResetError):
            raise
        except Exception as e:
            return responder_json(self, 500, {'error': f'{type(e).__name__}: {e}'})

    def api_forecast(self, metodo, url):
        partes = [urllib.parse.unquote(p) for p in url.path.split('/') if p][2:]  # después de /api/forecast/
        qs = urllib.parse.parse_qs(url.query)
        try:
            # GET /api/forecast/datos[?corte_id=...]
            if metodo == 'GET' and partes == ['datos']:
                corte_id = qs.get('corte_id', [None])[0]
                if corte_id and forecast_cortes is None:
                    return responder_json(self, 501, {'error': 'Falta pyarrow para consultar cortes históricos Parquet (pip install pyarrow).'})
                datos = forecast_arandano.leer_forecast_api(corte_id=corte_id)
                if not datos:
                    return responder_json(self, 404, {'error': 'No hay archivos Parquet de Forecast Arándano en datos/forecast/. Ejecuta forecast_arandano.py --excel <archivo>.'})
                return responder_json(self, 200, datos)

            # GET /api/forecast/exportar-xlsx[?corte_id=...]
            if metodo == 'GET' and partes == ['exportar-xlsx']:
                if forecast_cortes is None:
                    return responder_json(self, 501, {'error': 'Falta pyarrow para exportar cortes Parquet.'})
                corte_id = qs.get('corte_id', [None])[0]
                contenido, nombre_xlsx = forecast_cortes.exportar_corte_xlsx(corte_id=corte_id)
                self.send_response(200)
                self.send_header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
                self.send_header('Content-Disposition', f'attachment; filename="{nombre_xlsx}"')
                self.send_header('Content-Length', str(len(contenido)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(contenido)
                return

            # Escenarios estratégicos de Forecast (Fase 2 · sin dependencia de pyarrow)
            if partes and partes[0] == 'escenarios':
                if metodo == 'GET' and len(partes) == 1:
                    return responder_json(self, 200, {'escenarios': forecast_arandano.listar_escenarios_forecast()})
                if self.rechaza_escritura():
                    return
                lim_esc = 512 * 1024
                try:
                    raw_cl = self.headers.get('Content-Length')
                    largo_esc = int(raw_cl) if raw_cl is not None and raw_cl != '' else 0
                except ValueError:
                    return responder_json(self, 400, {'error': 'Content-Length inválido.'})
                if largo_esc < 0:
                    return responder_json(self, 400, {'error': 'Content-Length inválido.'})
                if largo_esc > lim_esc:
                    return responder_json(self, 413, {'error': 'El escenario excede el límite permitido (512 KB).'})
                cuerpo = self.leer_json(limite=lim_esc)
                if metodo == 'POST' and len(partes) == 1:
                    esc = forecast_arandano.guardar_escenario_forecast(cuerpo)
                    return responder_json(self, 200, {'ok': True, 'escenario': esc})
                if metodo == 'DELETE' and len(partes) == 2:
                    try:
                        return responder_json(self, 200, forecast_arandano.eliminar_escenario_forecast(partes[1]))
                    except KeyError as e:
                        return responder_json(self, 404, {'error': str(e).strip("'")})
                return responder_json(self, 404, {'error': 'Ruta desconocida de escenarios de Forecast.'})

            # Generador Plurianual desde Catastro (Fase 1 · planes, espejo, preview, publicar)
            if partes and partes[0] == 'catastro':
                if metodo == 'GET' and partes == ['catastro', 'planes']:
                    return responder_json(self, 200, {'planes': forecast_generador.listar_planes()})
                if metodo == 'GET' and partes == ['catastro', 'espejo']:
                    if forecast_cortes is None:
                        return responder_json(self, 501, {'error': 'Falta pyarrow para calcular el Modo Espejo desde Parquet.'})
                    desde = qs.get('desde', ['28/29'])[0]
                    hasta = qs.get('hasta', ['39/40'])[0]
                    with self._sem_preview:
                        rep = forecast_cortes.obtener_espejo_activo(desde_campania=desde, hasta_campania=hasta)
                    return responder_json(self, 200, rep)

                if self.rechaza_escritura():
                    return

                lim_cat = 4 * 1024 * 1024
                try:
                    raw_cl = self.headers.get('Content-Length')
                    largo_cat = int(raw_cl) if raw_cl is not None and raw_cl != '' else 0
                except ValueError:
                    return responder_json(self, 400, {'error': 'Content-Length inválido.'})
                if largo_cat < 0:
                    return responder_json(self, 400, {'error': 'Content-Length inválido.'})
                if largo_cat > lim_cat:
                    return responder_json(self, 413, {'error': 'El plan catastral excede el límite permitido (4 MB).'})

                cuerpo = self.leer_json(limite=lim_cat)

                if metodo == 'POST' and partes == ['catastro', 'planes']:
                    plan = forecast_generador.guardar_plan(cuerpo)
                    return responder_json(self, 200, {'ok': True, 'plan': plan})
                if metodo == 'DELETE' and len(partes) == 3 and partes[1] == 'planes':
                    try:
                        return responder_json(self, 200, forecast_generador.eliminar_plan(partes[2]))
                    except KeyError as e:
                        return responder_json(self, 404, {'error': str(e).strip("'")})
                if metodo == 'POST' and partes == ['catastro', 'previsualizar']:
                    if forecast_cortes is None:
                        return responder_json(self, 501, {'error': 'Falta pyarrow para previsualizar el generador desde Parquet.'})
                    with self._sem_preview:
                        res = forecast_cortes.previsualizar_generador(cuerpo)
                    return responder_json(self, 200, res)
                if metodo == 'POST' and partes == ['catastro', 'publicar']:
                    if forecast_cortes is None:
                        return responder_json(self, 501, {'error': 'Falta pyarrow para publicar cortes Parquet.'})
                    with forecast_cortes.operacion():
                        res = forecast_cortes.aplicar_generador(cuerpo)
                    return responder_json(self, 200, res)
                return responder_json(self, 404, {'error': 'Ruta desconocida de Catastro / Generador.'})

            # Editor Directo de Datos (100% navegador -> nuevo corte Parquet + SQLite sin Excel)
            if partes == ['editor', 'guardar'] and metodo == 'POST':
                if forecast_cortes is None:
                    return responder_json(self, 501, {'error': 'Falta pyarrow para guardar cortes Parquet.'})
                if self.rechaza_escritura():
                    return
                lim_ed = 4 * 1024 * 1024
                try:
                    raw_cl = self.headers.get('Content-Length')
                    largo_ed = int(raw_cl) if raw_cl is not None and raw_cl != '' else 0
                except ValueError:
                    return responder_json(self, 400, {'error': 'Content-Length inválido.'})
                if largo_ed < 0:
                    return responder_json(self, 400, {'error': 'Content-Length inválido.'})
                if largo_ed > lim_ed:
                    return responder_json(self, 413, {'error': 'El paquete de ediciones excede el límite permitido (4 MB).'})
                cuerpo_ed = self.leer_json(limite=lim_ed)
                with forecast_cortes.operacion():
                    res = forecast_cortes.aplicar_editor_directo(cuerpo_ed)
                return responder_json(self, 200, res)

            if forecast_cortes is None:
                return responder_json(self, 501, {'error': 'Falta pyarrow para gestionar cortes Parquet de Forecast Arándano (pip install pyarrow).'})

            if metodo == 'GET':
                if partes == ['cortes']:
                    return responder_json(self, 200, forecast_cortes.listar_cortes())
                if len(partes) == 3 and partes[0] == 'cortes' and partes[2] == 'diferencias':
                    camp = qs.get('campania', [None])[0]
                    return responder_json(self, 200, forecast_cortes.diferencias_corte(partes[1], campania=camp))
                return responder_json(self, 404, {'error': 'Ruta desconocida de Forecast.'})

            if self.rechaza_escritura():
                return

            limite = 65536
            if len(partes) == 2 and partes[0] == 'cargar':
                limite = 25 * 1024 * 1024
            elif len(partes) == 2 and partes[0] == 'puente':
                limite = 8 * 1024 * 1024

            try:
                raw_cl = self.headers.get('Content-Length')
                largo = int(raw_cl) if raw_cl is not None and raw_cl != '' else 0
            except ValueError:
                return responder_json(self, 400, {'error': 'Content-Length inválido.'})
            if largo < 0:
                return responder_json(self, 400, {'error': 'Content-Length inválido.'})
            if largo > limite:
                lim_lbl = f'{limite // (1024 * 1024)} MB' if limite >= 1024 * 1024 else f'{limite // 1024} KB'
                return responder_json(self, 413, {'error': f'El archivo o payload excede el límite permitido ({lim_lbl}).'})

            cuerpo = self.leer_json(limite=limite)

            def _decodificar_excel_cuerpo(c):
                b64 = c.get('contenido_base64')
                nom = c.get('nombre_archivo')
                if not isinstance(b64, str) or not b64.strip():
                    raise ValueError('Falta contenido_base64 (cadena Base64 válida).')
                if nom is not None and not isinstance(nom, str):
                    raise ValueError('nombre_archivo debe ser texto.')
                return nom or 'forecast.xlsx', base64.b64decode(b64, validate=True)

            # Previsualizaciones (solo lectura, limitadas por semáforo para evitar DoS de RAM)
            if metodo == 'POST' and partes == ['cargar', 'previsualizar']:
                nom_x, raw = _decodificar_excel_cuerpo(cuerpo)
                with self._sem_preview:
                    res = forecast_cortes.previsualizar_excel(
                        nom_x,
                        raw,
                        modo=cuerpo.get('modo') or 'merge_selectivo',
                    )
                return responder_json(self, 200, res)

            if metodo == 'POST' and partes == ['puente', 'previsualizar']:
                return responder_json(self, 200, forecast_cortes.previsualizar_puente(cuerpo))

            # Validar ruta antes de tomar el candado de escritura
            rutas_validas = (
                (metodo == 'POST' and partes == ['cortes'])
                or (metodo == 'POST' and len(partes) == 3 and partes[0] == 'cortes' and partes[2] == 'restaurar')
                or (metodo == 'DELETE' and len(partes) == 2 and partes[0] == 'cortes')
                or (metodo == 'POST' and partes == ['cargar', 'aplicar'])
                or (metodo == 'POST' and partes == ['puente', 'aplicar'])
            )
            if not rutas_validas:
                return responder_json(self, 404, {'error': 'Ruta desconocida de Forecast.'})

            # Decodificar base64 antes del candado para minimizar bloqueo
            nom_x, raw_x = (None, None)
            if metodo == 'POST' and partes == ['cargar', 'aplicar']:
                nom_x, raw_x = _decodificar_excel_cuerpo(cuerpo)

            # Operaciones con escritura (exclusión mutua)
            with forecast_cortes.operacion():
                if metodo == 'POST' and partes == ['cortes']:
                    corte = forecast_cortes.guardar_corte_oficial(cuerpo.get('nombre'), cuerpo.get('motivo', ''))
                    return responder_json(self, 200, {'ok': True, 'corte': corte})
                if metodo == 'POST' and len(partes) == 3 and partes[0] == 'cortes' and partes[2] == 'restaurar':
                    return responder_json(self, 200, forecast_cortes.restaurar_corte(partes[1]))
                if metodo == 'DELETE' and len(partes) == 2 and partes[0] == 'cortes':
                    return responder_json(self, 200, forecast_cortes.eliminar_corte(partes[1]))
                if metodo == 'POST' and partes == ['cargar', 'aplicar']:
                    res = forecast_cortes.aplicar_excel(
                        nom_x,
                        raw_x,
                        modo=cuerpo.get('modo') or 'merge_selectivo',
                        nombre_corte=cuerpo.get('nombre_corte') or '',
                        motivo=cuerpo.get('motivo') or '',
                    )
                    return responder_json(self, 200, res)
                if metodo == 'POST' and partes == ['puente', 'aplicar']:
                    return responder_json(self, 200, forecast_cortes.aplicar_puente(cuerpo))
                return responder_json(self, 404, {'error': 'Ruta desconocida de Forecast.'})
        except (BrokenPipeError, ConnectionResetError):
            raise
        except Exception as e:
            if isinstance(e, forecast_generador.GeneradorError):
                return responder_json(self, e.status, {'error': str(e), 'detalles': e.detalles})
            if forecast_cortes is not None:
                if isinstance(e, forecast_cortes.Ocupado):
                    return responder_json(self, 409, {'error': str(e)})
                if isinstance(e, forecast_cortes.CorteInvalido):
                    return responder_json(self, e.codigo, {'error': str(e)})
            if isinstance(e, (ValueError, UnicodeDecodeError, binascii.Error)):
                return responder_json(self, 400, {'error': str(e)})
            return responder_json(self, 500, {'error': f'{type(e).__name__}: {e}'})

    def api_trabajo_guardar(self):
        # Escribir es lo único delicado: solo JSON (el navegador pide permiso antes a otra página, y aquí no hay CORS) y, si trae Origin, de localhost.
        if self.rechaza_escritura():
            return
        cls_hdr = self.headers.get_all('Content-Length') or []
        if len(cls_hdr) > 1:
            return responder_json(self, 400, {'error': 'Content-Length duplicado.'})
        try:
            largo = int(cls_hdr[0] if cls_hdr else '')
        except ValueError:
            return responder_json(self, 411, {'error': 'Falta Content-Length.'})
        if largo < 0:
            return responder_json(self, 400, {'error': 'Content-Length inválido.'})
        if largo > trabajo_bd.LIMITE_CUERPO:
            return responder_json(self, 413, {'error': 'El cuerpo es demasiado grande.'})
        try:
            cuerpo = json.loads(self.rfile.read(largo).decode('utf-8'), parse_constant=_rechazar_nan_json)
            return responder_json(self, 200, {'ok': True, 'escrito': trabajo_bd.guardar(self.db_datos, cuerpo)})
        except (BrokenPipeError, ConnectionResetError):
            raise
        except (ValueError, UnicodeDecodeError) as e:  # JSON mal formado o datos que no tienen la forma esperada (DatosInvalidos es un ValueError)
            return responder_json(self, 400, {'error': str(e)})
        except trabajo_bd.BaseDeOtraVersion as e:
            return responder_json(self, 409, {'error': str(e)})
        except Exception as e:
            return responder_json(self, 500, {'error': f'{type(e).__name__}: {e}'})

    def api_datos(self, url):
        try:
            if not os.path.exists(self.db_datos):
                return responder_json(self, 404, {'error': 'Todavía no hay datos cargados: falta archivos/Presupuesto_Estandar_*.xlsx o la carga falló al iniciar (mira la consola del servidor).', 'al_iniciar': self.carga_inicio and {k: self.carga_inicio.get(k) for k in ('estado', 'avisos')}})
            if url.path == '/api/datos/estado':
                return responder_json(self, 200, estado_datos(self.db_datos, self.carga_inicio))
            if url.path == '/api/datos/estandar':
                return responder_json(self, 200, leer_estandar(self.db_datos))
            if url.path == '/api/datos/detalle_excel':
                return responder_json(self, 200, detalle_excel(self.db_datos))
            if url.path == '/api/datos/historico':
                if not hay_datos(self.db_datos, 'cosecha_semana'):
                    return responder_json(self, 404, {'error': 'La base cargada no trae histórico de cosecha (falta el BI en la carpeta de bases o en datos/, o la carga falló).'})
                filas, prod = leer_historico_datos(self.db_datos)
                return responder_json(self, 200, {'archivo': resumen_historico(self.db_datos, filas), 'filas': filas, 'productividad': prod})
            return responder_json(self, 404, {'error': 'Ruta desconocida.'})
        except (BrokenPipeError, ConnectionResetError):
            raise
        except Exception as e:
            return responder_json(self, 500, {'error': f'{type(e).__name__}: {e}'})

    def api_podas(self):
        if hay_datos(self.db_datos, 'poda_real'):  # ya cargada en dashboard.db: se sirve de ahí (sin pyarrow)
            return responder_json(self, 200, {'archivo': {'nombre': os.path.basename(self.db_datos), 'bytes': os.path.getsize(self.db_datos), 'modificado': iso(os.path.getmtime(self.db_datos))},
                                              'filas': leer_podas_datos(self.db_datos)})
        ruta = archivo_podas(self.carpeta_bd)
        if not ruta:
            return responder_json(self, 404, {'error': 'No hay un .parquet de podas en la carpeta de bases, en archivos/ ni en datos/.'})
        try:
            filas = leer_podas(ruta)
        except ImportError:
            return responder_json(self, 501, {'error': 'Falta pyarrow para leer el .parquet (pip install pyarrow).'})
        return responder_json(self, 200, {'archivo': {'nombre': os.path.basename(ruta), 'bytes': os.path.getsize(ruta), 'modificado': iso(os.path.getmtime(ruta))}, 'filas': filas})

    def api_bd(self, url):
        try:
            if url.path == '/api/bd/lista':
                return responder_json(self, 200, lista_bd(self.carpeta_bd))
            if url.path == '/api/bd/historico':
                lista = lista_bd(self.carpeta_bd)['archivos']
                pedido = urllib.parse.parse_qs(url.query).get('archivo', [None])[0]
                # Solo se abre un archivo que esté en la carpeta (nunca una ruta que llegue en la dirección).
                validos = [a for a in lista if a['valido']]
                elegido = next((a for a in validos if a['nombre'] == pedido), None) if pedido else (validos[0] if validos else None)
                if not elegido:
                    return responder_json(self, 404, {'error': 'No hay una base con histórico en la carpeta.' if not pedido else f'«{pedido}» no es una base con histórico de la carpeta.', 'carpeta': self.carpeta_bd})
                filas, prod = leer_historico(os.path.join(self.carpeta_bd, elegido['nombre']))
                return responder_json(self, 200, {'archivo': elegido, 'filas': filas, 'productividad': prod})
            return responder_json(self, 404, {'error': 'Ruta desconocida.'})
        except (BrokenPipeError, ConnectionResetError):
            raise
        except Exception as e:
            return responder_json(self, 500, {'error': f'{type(e).__name__}: {e}'})

    def end_headers(self):
        # Desactivar caché para desarrollo local
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, format, *args):
        # Mensajes de petición limpios en consola
        sys.stdout.write(f"[{self.log_date_time_string()}] {format % args}\n")
        sys.stdout.flush()

def abrir_navegador(url):
    print(f"Abriendo navegador en: {url}")
    webbrowser.open(url)

def run():
    ap = argparse.ArgumentParser(description='Servidor local del dashboard.')
    ap.add_argument('--puerto', type=int, default=PORT)
    ap.add_argument('--bd', default=None, help='carpeta con las bases SQLite (.db)')
    ap.add_argument('--sin-navegador', action='store_true', help='no abrir el navegador al iniciar')
    ap.add_argument('--cargar', action='store_true', help='cargar archivos/ en datos/dashboard.db al iniciar (solo si algún archivo cambió); por defecto el arranque no toca la base')
    ap.add_argument('--sin-carga', action='store_true', help='nunca cargar archivos/ al iniciar, ni siquiera la primera vez')
    ap.add_argument('--forzar-carga', action='store_true', help='cargar archivos/ aunque ningún archivo haya cambiado')
    ap.add_argument('--datos', default=None, help='base SQLite de datos y de tu trabajo (por defecto datos/dashboard.db); sirve para probar sin tocar la tuya')
    args = ap.parse_args()
    if args.datos:
        global DB_DATOS
        DB_DATOS = DevHTTPRequestHandler.db_datos = os.path.abspath(args.datos)

    port = args.puerto
    url = f"http://localhost:{port}"
    DevHTTPRequestHandler.carpeta_bd = carpeta_bd(args.bd)

    # Intentar vincular al puerto
    try:
        server = ServidorExclusivo(("127.0.0.1", port), DevHTTPRequestHandler)
    except OSError as e:
        print(f"\n[ERROR] No se pudo iniciar en el puerto {port}: {e}")
        print("Ya hay otro servidor usando ese puerto (¿quedó uno abierto?). Ciérralo antes de abrir este:")
        print(f"  PowerShell: Get-NetTCPConnection -LocalPort {port} -State Listen | ForEach-Object {{ Stop-Process -Id $_.OwningProcess }}")
        if not args.sin_navegador:
            input("\nPresiona Enter para salir...")
        sys.exit(1)

    # Los datos se cargan DESPUÉS de reservar el puerto: si ya hay otro servidor corriendo, este se detiene arriba sin tocar la base que el otro está leyendo.
    carga = not args.sin_carga and debe_cargar(args.cargar, args.forzar_carga, DB_DATOS)
    DevHTTPRequestHandler.carga_inicio = cargar_al_iniciar(args.forzar_carga) if carga else None
    if not carga:
        print(f'Datos (SQLite): el arranque no carga archivos; se usa {DB_DATOS} tal como está. Para cargar un Excel nuevo: python_portable/python.exe cargar_datos.py (o arranca con --cargar).')

    print("=" * 60)
    print("   SERVIDOR LOCAL - DASHBOARD EVERGREEN V6")
    print("=" * 60)
    print(f"Directorio : {DIRECTORY}")
    print(f"URL Local  : {url}")
    print(f"Bases (.db): {DevHTTPRequestHandler.carpeta_bd}")
    print("Para detener el servidor presiona: Ctrl + C")
    print("=" * 60)

    # Abrir navegador tras 1 segundo
    if not args.sin_navegador:
        timer = threading.Timer(1.0, abrir_navegador, args=[url])
        timer.daemon = True
        timer.start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nDeteniendo servidor local...")
    finally:
        server.server_close()
        print("Servidor detenido correctamente.")

if __name__ == "__main__":
    run()
