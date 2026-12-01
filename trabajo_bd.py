"""
El trabajo de la persona en datos/dashboard.db: escenarios guardados, precios del Wish List, curvas propias y tipo de año por campaña.

Qué hace
  - leer(db):    todo eso (y el escenario elegido como «Presupuesto», `escenarioBase`) tal como lo maneja la página (la misma forma que guarda el navegador).
  - guardar(db): reemplaza los escenarios, los precios, las curvas y/o el tipo de año que lleguen, en UNA transacción; valida todo antes de tocar la base
    (un dato malo no deja nada a medias).
  - abrir_base(db): abre (o crea) la base con el esquema vigente. Si trae otra versión del esquema, la vuelve a crear CONSERVANDO este trabajo
    (TABLAS_TRABAJO y los parámetros «trabajo_*»), con una copia de respaldo en datos/respaldo/.
  - respaldar(db, etiqueta): copia consistente de la base en datos/respaldo/ (se guardan las últimas 5).

Los ajustes de un escenario apuntan al bloque por su clave natural (empresa|campaña|módulo|variedad|condición), no por bc_id: una recarga de los archivos
(cargar_datos.py) borra y vuelve a escribir las tablas de datos y nunca choca con ellos.

No depende de openpyxl: servidor.py lo usa aunque falte (como las demás rutas de solo lectura).
"""
import datetime as dt
import glob
import json
import math
import os
import sqlite3
import threading

RAIZ = os.path.dirname(os.path.abspath(__file__))
ESQUEMA = os.path.join(RAIZ, 'esquema_datos.sql')
VERSION_ESQUEMA = 8
TABLAS_TRABAJO = ('escenario', 'escenario_ajuste', 'precio', 'curva_propia', 'curva_propia_semana', 'tipo_anio')  # en orden de copia: primero la tabla madre
MAX_RESPALDOS = 5
LIMITE_CUERPO = 8 * 1024 * 1024
PRECIO_CONDICION = {'convencional': 'Convencional', 'organico': 'Orgánico'}  # clave de la página → condicion de la tabla precio
CAMPOS_ESCENARIO = ('id', 'name', 'description', 'color', 'createdAt', 'updatedAt', 'overrides')
_candado = threading.Lock()


class DatosInvalidos(ValueError):
    """El cuerpo recibido no tiene la forma esperada: no se escribió nada."""


class BaseDeOtraVersion(RuntimeError):
    """La base existe pero es de otra versión del esquema: se actualiza al reiniciar el servidor (cargar_datos.py)."""


def _abrir_ro(db_ruta):
    import pathlib
    return sqlite3.connect(pathlib.Path(db_ruta).resolve().as_uri() + '?mode=ro', uri=True, timeout=15)


# ------------------------------------------------------------------ abrir, migrar y respaldar
def _version(db_ruta):
    con = _abrir_ro(db_ruta)
    try:
        return con.execute('pragma user_version').fetchone()[0]
    finally:
        con.close()


def hay_trabajo(db_ruta):
    """¿Tiene la base escenarios o precios guardados? (sirve en cualquier versión del esquema)."""
    try:
        con = _abrir_ro(db_ruta)
    except sqlite3.Error:
        return False
    try:
        for t in ('escenario', 'precio', 'curva_propia', 'tipo_anio'):
            try:  # en una versión anterior puede faltar alguna tabla
                if con.execute(f'select 1 from {t} limit 1').fetchone():
                    return True
            except sqlite3.Error:
                pass
        return False
    finally:
        con.close()


def respaldar(db_ruta, etiqueta):
    """Copia consistente de la base en <carpeta>/respaldo/dashboard_<etiqueta>_<fecha>.db; deja solo las últimas MAX_RESPALDOS. Devuelve la ruta."""
    carpeta = os.path.join(os.path.dirname(os.path.abspath(db_ruta)), 'respaldo')
    os.makedirs(carpeta, exist_ok=True)
    destino = os.path.join(carpeta, f'dashboard_{etiqueta}_{dt.datetime.now():%Y%m%d_%H%M%S_%f}_{os.getpid()}.db')
    origen = _abrir_ro(db_ruta)
    copia = sqlite3.connect(destino)
    try:
        origen.backup(copia)
    finally:
        copia.close()
        origen.close()
    viejos = sorted(glob.glob(os.path.join(carpeta, 'dashboard_*.db')), key=os.path.getmtime)
    for f in viejos[:-MAX_RESPALDOS]:
        os.remove(f)
    return destino


def _migrar(db_ruta, version):
    """Vuelve a crear la base con el esquema vigente y copia el trabajo de la persona (si la versión anterior ya lo guardaba con esta forma, v6 o más)."""
    if hay_trabajo(db_ruta):
        respaldar(db_ruta, f'v{version}')
    nuevo = db_ruta + '.nuevo'
    for f in (nuevo, nuevo + '-journal'):
        if os.path.exists(f):
            os.remove(f)
    db = sqlite3.connect(nuevo, isolation_level=None)
    try:
        with open(ESQUEMA, encoding='utf-8') as f:
            db.executescript(f.read())
        db.execute(f'pragma user_version = {VERSION_ESQUEMA}')
        if version >= 6:  # antes de la v6 los escenarios no se guardaban en la base (las tablas estaban vacías y con otra forma)
            db.execute('attach database ? as viejo', (db_ruta,))
            for t in TABLAS_TRABAJO:
                if not db.execute("select 1 from viejo.sqlite_master where type='table' and name=?", (t,)).fetchone():
                    continue
                if not db.execute(f'select 1 from viejo.{t} limit 1').fetchone():
                    continue  # vacía (p. ej. curva_propia de la v6, que nunca se usó y tenía otra forma): nada que copiar
                viejas = {r[1] for r in db.execute(f'pragma viejo.table_info({t})')}
                comunes = [r[1] for r in db.execute(f'pragma main.table_info({t})') if r[1] in viejas]
                lista = ', '.join(comunes)
                db.execute(f'insert into main.{t}({lista}) select {lista} from viejo.{t}')
            db.execute("insert or replace into main.parametro(clave, valor) select clave, valor from viejo.parametro where clave like 'trabajo\\_%' escape '\\'")
            db.execute('detach database viejo')
    finally:
        db.close()
    os.replace(nuevo, db_ruta)


def abrir_base(db_ruta):
    """Abre (o crea) la base con el esquema vigente. Con otra versión del esquema se vuelve a crear conservando el trabajo de la persona (_migrar)."""
    os.makedirs(os.path.dirname(os.path.abspath(db_ruta)), exist_ok=True)
    if os.path.exists(db_ruta):
        version = _version(db_ruta)
        if version != VERSION_ESQUEMA:
            _migrar(db_ruta, version)
    db = sqlite3.connect(db_ruta, isolation_level=None, timeout=15)  # sin transacciones implícitas: quien escribe abre y cierra la suya
    db.execute('pragma busy_timeout = 15000')
    try:
        db.execute('pragma journal_mode = WAL')
    except sqlite3.Error:
        pass
    if db.execute('pragma user_version').fetchone()[0] != VERSION_ESQUEMA:
        with open(ESQUEMA, encoding='utf-8') as f:
            db.executescript(f.read())
        db.execute(f'pragma user_version = {VERSION_ESQUEMA}')
    db.execute('pragma foreign_keys = ON')
    return db


# ------------------------------------------------------------------ leer
def _json_o_none(texto):
    return json.loads(texto) if texto else {}


def leer(db_ruta):
    """{'disponible', 'escenarios': [...], 'precios': {clave: [52 valores o None]}, 'escenariosActualizado', 'preciosActualizado'} (ms). Sin base o con otra versión: disponible False."""
    vacio = {'disponible': False, 'escenarios': [], 'precios': {}, 'curvas': [], 'tiposAnio': {}, 'escenarioBase': None,
             'escenariosActualizado': None, 'preciosActualizado': None, 'curvasActualizado': None, 'tiposAnioActualizado': None, 'escenarioBaseActualizado': None}
    if not os.path.exists(db_ruta):
        return {**vacio, 'motivo': 'Todavía no hay base de datos.'}
    if _version(db_ruta) != VERSION_ESQUEMA:
        return {**vacio, 'motivo': 'La base es de otra versión del esquema: reinicia el servidor para actualizarla.'}
    con = sqlite3.connect(f'file:{db_ruta}?mode=ro', uri=True, timeout=10)
    try:
        ajustes = {}
        for eid, clave, poda, kg, extra in con.execute('select escenario_id, clave, poda_objetivo, kg_planta_digitado, extra from escenario_ajuste order by rowid'):
            ajustes.setdefault(eid, {})[clave] = {**_json_o_none(extra), 'targetPrune': poda, 'targetYield': kg}
        escenarios = []
        for eid, nombre, color, desc, creado, actualizado, extra in con.execute('select escenario_id, nombre, color, descripcion, creado, actualizado, extra from escenario order by orden'):
            s = {**_json_o_none(extra), 'id': eid, 'name': nombre, 'description': desc or '', 'overrides': ajustes.get(eid, {})}
            for k, v in (('color', color), ('createdAt', creado), ('updatedAt', actualizado)):
                if v is not None:
                    s[k] = v
            escenarios.append(s)
        precios = {}
        inverso = {v: k for k, v in PRECIO_CONDICION.items()}
        for condicion, semana, usd in con.execute('select condicion, semana, usd_kg from precio'):
            precios.setdefault(inverso[condicion], [None] * 52)[semana - 1] = usd
        puntos = {}
        for cid, semana, valor in con.execute('select curva_id, semana, valor from curva_propia_semana order by curva_id, orden'):
            puntos.setdefault(cid, []).append({'week': semana, 'value': valor})
        curvas = []
        for cid, empresa, modulo, variedad, modo, activa, extra in con.execute('select curva_id, empresa, modulo, variedad, modo, activa, extra from curva_propia order by orden'):
            curvas.append({**_json_o_none(extra), 'company': empresa, 'module': modulo, 'variety': variedad, 'mode': modo, 'enabled': bool(activa), 'points': puntos.get(cid, [])})
        tipos = dict(con.execute('select campania, tipo from tipo_anio'))
        params = dict(con.execute("select clave, valor from parametro where clave like 'trabajo\\_%' escape '\\'"))
    finally:
        con.close()
    num = lambda k: int(params[k]) if k in params else None
    return {'disponible': True, 'escenarios': escenarios, 'precios': precios, 'curvas': curvas, 'tiposAnio': tipos,
            'escenarioBase': params.get('trabajo_escenario_base') or None,   # id del escenario elegido como «Presupuesto» (estrella); None = el del Excel
            'escenariosActualizado': num('trabajo_escenarios_actualizado'), 'preciosActualizado': num('trabajo_precios_actualizado'),
            'curvasActualizado': num('trabajo_curvas_actualizado'), 'tiposAnioActualizado': num('trabajo_tipos_anio_actualizado'),
            'escenarioBaseActualizado': num('trabajo_escenario_base_actualizado')}


# ------------------------------------------------------------------ validar
_SQLITE_INT64_MIN = -(1 << 63)
_SQLITE_INT64_MAX = (1 << 63) - 1


def _numero(v, que, minimo=None, maximo=None, entero=False):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise DatosInvalidos(f'{que}: debe ser un número.')
    if entero:
        if v != int(v):
            raise DatosInvalidos(f'{que}: debe ser un número entero.')
        v = int(v)
        if v < _SQLITE_INT64_MIN or v > _SQLITE_INT64_MAX:
            raise DatosInvalidos(f'{que}: entero fuera de rango SQLite int64.')
    else:
        try:
            v = float(v)
        except OverflowError:
            raise DatosInvalidos(f'{que}: número demasiado grande.')
        if not math.isfinite(v) or abs(v) > 1e18:
            raise DatosInvalidos(f'{que}: número fuera de rango.')
    if (minimo is not None and v < minimo) or (maximo is not None and v > maximo):
        raise DatosInvalidos(f'{que}: fuera de rango ({v}).')
    return v


def _texto(v, que, largo, vacio_ok=True):
    if v is None:
        v = ''
    if not isinstance(v, str) or len(v) > largo or (not vacio_ok and not v.strip()):
        raise DatosInvalidos(f'{que}: debe ser un texto de hasta {largo} caracteres' + ('' if vacio_ok else ' y no vacío') + '.')
    return v


def _validar_escenarios(lista):
    if not isinstance(lista, list) or len(lista) > 500:
        raise DatosInvalidos('escenarios: debe ser una lista de hasta 500.')
    vistos, filas = set(), []
    for i, s in enumerate(lista):
        donde = f'escenarios[{i}]'
        if not isinstance(s, dict):
            raise DatosInvalidos(f'{donde}: debe ser un objeto.')
        eid = _texto(s.get('id'), f'{donde}.id', 80, vacio_ok=False)
        if eid in vistos:
            raise DatosInvalidos(f'{donde}.id: repetido ({eid}).')
        vistos.add(eid)
        nombre = _texto(s.get('name'), f'{donde}.name', 300, vacio_ok=False)
        color = s.get('color')
        color = None if color is None else _texto(color, f'{donde}.color', 40)
        creado = None if s.get('createdAt') is None else _numero(s['createdAt'], f'{donde}.createdAt', 0, _SQLITE_INT64_MAX, entero=True)
        actualizado = None if s.get('updatedAt') is None else _numero(s['updatedAt'], f'{donde}.updatedAt', 0, _SQLITE_INT64_MAX, entero=True)
        ov = s.get('overrides') or {}
        if not isinstance(ov, dict) or len(ov) > 20000:
            raise DatosInvalidos(f'{donde}.overrides: debe ser un objeto de hasta 20.000 ajustes.')
        ajustes = []
        for clave, a in ov.items():
            que = f'{donde}.overrides[{clave[:60]}]'
            if not isinstance(a, dict) or not isinstance(clave, str) or not clave or len(clave) > 400:
                raise DatosInvalidos(f'{que}: ajuste mal formado.')
            poda = None if a.get('targetPrune') is None else _numero(a['targetPrune'], f'{que}.targetPrune', 1, 53, entero=True)
            kg = None if a.get('targetYield') is None else _numero(a['targetYield'], f'{que}.targetYield', 0)
            otros = {k: v for k, v in a.items() if k not in ('targetPrune', 'targetYield')}
            try:
                otros_json = json.dumps(otros, ensure_ascii=False, allow_nan=False) if otros else None
            except (TypeError, ValueError) as e:
                raise DatosInvalidos(f'{que}: trae un campo no serializable ({e}).')
            ajustes.append((eid, clave, poda, kg, otros_json))
        otros = {k: v for k, v in s.items() if k not in CAMPOS_ESCENARIO}
        try:
            extra = json.dumps(otros, ensure_ascii=False, allow_nan=False) if otros else None
        except (TypeError, ValueError) as e:
            raise DatosInvalidos(f'{donde}: trae un campo que no se puede guardar ({e}).')
        filas.append(((eid, i, nombre, color, _texto(s.get('description'), f'{donde}.description', 20000), creado, actualizado, extra), ajustes))
    return filas


def _validar_precios(precios):
    if not isinstance(precios, dict):
        raise DatosInvalidos('precios: debe ser un objeto {convencional: [...], organico: [...]}.')
    filas = []
    for clave, serie in precios.items():
        if clave not in PRECIO_CONDICION:
            raise DatosInvalidos(f'precios.{clave}: condición desconocida (solo {", ".join(PRECIO_CONDICION)}).')
        if not isinstance(serie, list) or len(serie) > 52:
            raise DatosInvalidos(f'precios.{clave}: debe ser una lista de hasta 52 semanas.')
        for semana, v in enumerate(serie, start=1):
            if v is not None:  # vacío = sin precio (nunca 0 inventado)
                filas.append((PRECIO_CONDICION[clave], semana, _numero(v, f'precios.{clave}[{semana}]', 0, 100)))
    return filas


def _validar_curvas(lista):
    if not isinstance(lista, list) or len(lista) > 500:
        raise DatosInvalidos('curvas: debe ser una lista de hasta 500.')
    filas = []
    for i, c in enumerate(lista):
        donde = f'curvas[{i}]'
        if not isinstance(c, dict):
            raise DatosInvalidos(f'{donde}: debe ser un objeto.')
        variedad = _texto(c.get('variety'), f'{donde}.variety', 200, vacio_ok=False)
        empresa, modulo = _texto(c.get('company'), f'{donde}.company', 100), _texto(c.get('module'), f'{donde}.module', 100)
        modo = _texto(c.get('mode') or 'relative', f'{donde}.mode', 40, vacio_ok=False)
        activa = c.get('enabled')
        if activa is not None and not isinstance(activa, bool):
            raise DatosInvalidos(f'{donde}.enabled: debe ser verdadero o falso.')
        pts = c.get('points')
        if not isinstance(pts, list) or not 1 <= len(pts) <= 400:
            raise DatosInvalidos(f'{donde}.points: debe ser una lista de 1 a 400 puntos.')
        puntos = []
        for j, p in enumerate(pts):
            if not isinstance(p, dict):
                raise DatosInvalidos(f'{donde}.points[{j}]: debe ser un objeto {{week, value}}.')
            puntos.append((j, _numero(p.get('week'), f'{donde}.points[{j}].week', -104, 156, entero=True), _numero(p.get('value'), f'{donde}.points[{j}].value')))
        otros = {k: v for k, v in c.items() if k not in ('company', 'module', 'variety', 'mode', 'enabled', 'points')}
        try:
            extra = json.dumps(otros, ensure_ascii=False, allow_nan=False) if otros else None
        except (TypeError, ValueError) as e:
            raise DatosInvalidos(f'{donde}: trae un campo que no se puede guardar ({e}).')
        filas.append(((i, empresa, modulo, variedad, modo, 0 if activa is False else 1, extra), puntos))
    return filas


def _validar_tipos_anio(tipos):
    if not isinstance(tipos, dict) or len(tipos) > 100:
        raise DatosInvalidos('tiposAnio: debe ser un objeto {campaña: 0 o 2} de hasta 100 campañas.')
    filas = []
    for campania, tipo in tipos.items():
        _texto(campania, 'tiposAnio.campaña', 20, vacio_ok=False)
        t = _numero(tipo, f'tiposAnio[{campania}]', 0, 2, entero=True)  # 0 frío, 1 neutral, 2 caliente
        if t != 1:
            filas.append((campania, t))
    return filas


# ------------------------------------------------------------------ guardar
def guardar(db_ruta, cuerpo):
    """Reemplaza lo que traiga `cuerpo`: 'escenarios' [...], 'precios' {...} (+ 'preciosActualizado' ms), 'curvas' [...] y/o 'tiposAnio' {campaña: 0|1|2}
    (el 1, neutral, no se guarda: es lo normal). Todo o nada. Devuelve cuántas filas escribió de cada cosa (lo que no vino no aparece)."""
    claves = {'escenarios', 'precios', 'curvas', 'tiposAnio', 'escenarioBase'}
    if not isinstance(cuerpo, dict) or not (claves & set(cuerpo)):
        raise DatosInvalidos('Falta «escenarios», «precios», «curvas», «tiposAnio» o «escenarioBase».')
    esc = _validar_escenarios(cuerpo['escenarios']) if 'escenarios' in cuerpo else None
    pre = _validar_precios(cuerpo['precios']) if 'precios' in cuerpo else None
    cur = _validar_curvas(cuerpo['curvas']) if 'curvas' in cuerpo else None
    tip = _validar_tipos_anio(cuerpo['tiposAnio']) if 'tiposAnio' in cuerpo else None
    base = _texto(cuerpo['escenarioBase'], 'escenarioBase', 80) if 'escenarioBase' in cuerpo else None   # id del escenario elegido como presupuesto; '' o null = el del Excel
    ahora = int(dt.datetime.now().timestamp() * 1000)
    # Cuándo se editó cada cosa en el navegador (ms): el navegador lo manda para que, al abrir, gane lo más reciente; sin él, ahora.
    estampas = {k: (_numero(cuerpo[f'{k}Actualizado'], f'{k}Actualizado', 0, entero=True) if cuerpo.get(f'{k}Actualizado') is not None else ahora) for k in ('precios', 'curvas', 'tiposAnio', 'escenarioBase')}
    estampa = estampas['precios']
    with _candado:
        if os.path.exists(db_ruta) and _version(db_ruta) != VERSION_ESQUEMA:
            raise BaseDeOtraVersion('La base es de otra versión del esquema: reinicia el servidor para actualizarla.')
        db = abrir_base(db_ruta)
        escrito = {}
        try:
            db.execute('begin immediate')
            if esc is not None:
                db.execute('delete from escenario')  # los ajustes se van en cascada
                db.executemany('insert into escenario(escenario_id, orden, nombre, color, descripcion, creado, actualizado, extra) values(?,?,?,?,?,?,?,?)', [e for e, _ in esc])
                db.executemany('insert into escenario_ajuste(escenario_id, clave, poda_objetivo, kg_planta_digitado, extra) values(?,?,?,?,?)', [a for _, aj in esc for a in aj])
                db.execute("insert or replace into parametro(clave, valor) values('trabajo_escenarios_actualizado', ?)", (str(ahora),))
                escrito['escenarios'] = len(esc)
            if pre is not None:
                db.execute('delete from precio')
                db.executemany('insert into precio(condicion, semana, usd_kg) values(?,?,?)', pre)
                db.execute("insert or replace into parametro(clave, valor) values('trabajo_precios_actualizado', ?)", (str(estampa),))
                escrito['precios'] = len(pre)
            if cur is not None:
                db.execute('delete from curva_propia')  # los puntos se van en cascada
                for (orden, empresa, modulo, variedad, modo, activa, extra), puntos in cur:
                    cid = db.execute('insert into curva_propia(orden, empresa, modulo, variedad, modo, activa, extra) values(?,?,?,?,?,?,?)',
                                     (orden, empresa, modulo, variedad, modo, activa, extra)).lastrowid
                    db.executemany('insert into curva_propia_semana(curva_id, orden, semana, valor) values(?,?,?,?)', [(cid, *p) for p in puntos])
                db.execute("insert or replace into parametro(clave, valor) values('trabajo_curvas_actualizado', ?)", (str(estampas['curvas']),))
                escrito['curvas'] = len(cur)
            if tip is not None:
                db.execute('delete from tipo_anio')
                db.executemany('insert into tipo_anio(campania, tipo) values(?,?)', tip)
                db.execute("insert or replace into parametro(clave, valor) values('trabajo_tipos_anio_actualizado', ?)", (str(estampas['tiposAnio']),))
                escrito['tiposAnio'] = len(tip)
            if 'escenarioBase' in cuerpo:
                db.execute("insert or replace into parametro(clave, valor) values('trabajo_escenario_base', ?)", (base,))
                db.execute("insert or replace into parametro(clave, valor) values('trabajo_escenario_base_actualizado', ?)", (str(estampas['escenarioBase']),))
                escrito['escenarioBase'] = 1 if base else 0
            db.execute('commit')
        except Exception:
            if db.in_transaction:
                db.execute('rollback')
            raise
        finally:
            db.close()
    return escrito
