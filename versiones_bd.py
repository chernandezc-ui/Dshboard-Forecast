"""
Versiones de la base en parquet: copias de lo que hay cargado (datos de entrada, histórico y trabajo de la persona) para conservar el histórico al cargar datos nuevos,
compararlas con lo actual, restaurarlas y eliminarlas. Diseño: docs/superpowers/specs/2026-11-23-versiones-parquet-design.md

Una versión es la carpeta datos/versiones/<AAAAMMDD-HHMMSS>_<nombre>/ con:
  manifiesto.json   nombre, tipo (automatica | con_nombre), creada, motivo, esquema, kg por campaña, filas por archivo, huella y origen (de qué archivos salió)
  <tabla>.parquet   las listas que consume cargar_datos.Escritor.escribir (programacion, curva_proyectada, tiempos, fechas_siembra, matriz_poda, detalle_excel, curvas_ejecucion,
                    wish_list, cosecha_semana, cosecha_productividad, poda_real) con claves naturales (campaña, fundo, módulo, variedad…), no con ids de la base
  escenarios / precios / curvas_propias / tipo_anio .parquet   el trabajo de la persona en el momento de guardar (se guarda; no se aplica al restaurar)
Las curvas por semana (curvas_ejecucion, wish_list) van en formato largo: una fila por (curva, semana).
La carpeta se escribe como <id>.tmp y se renombra al final: una versión a medias nunca aparece en listar().
"""
import contextlib
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import threading
import unicodedata

import pyarrow as pa
import pyarrow.parquet as pq

RAIZ = os.path.dirname(os.path.abspath(__file__))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)  # el Python portable (modo embebido) no incluye la carpeta del script
import lectura_estandar  # noqa: E402
import trabajo_bd  # noqa: E402
from trabajo_bd import VERSION_ESQUEMA  # noqa: E402

MAX_AUTOMATICAS = 5
# (archivo parquet, clave de la lista en `hojas`) de las hojas que son una lista de filas tal cual
TABLAS_PLANAS = (('programacion', 'P'), ('curva_proyectada', 'C'), ('tiempos', 'T'), ('fechas_siembra', 'S'), ('matriz_poda', 'M'), ('detalle_excel', 'D'), ('poda_real', 'PR'))
ARCHIVOS_DATOS = ('programacion', 'curva_proyectada', 'tiempos', 'fechas_siembra', 'matriz_poda', 'detalle_excel', 'poda_real',
                  'curvas_ejecucion', 'wish_list', 'cosecha_semana', 'cosecha_productividad')
ARCHIVOS_OPCIONALES = ('campanias',)  # las cifras de control de cada campaña; las versiones guardadas antes de que existieran no lo traen y se leen igual
ARCHIVOS_TRABAJO = ('escenarios', 'precios', 'curvas_propias', 'tipo_anio')
FIJAS_EJECUCION = ('Año', 'Módulo', 'Variedad')
FIJAS_WISH = ('Año', 'Criterio', 'Condicion', 'Aporte', 'STD', 'Detallado')
COLS_COSECHA = ('campania', 'modulo', 'variedad', 'sector', 'semana', 'kg')
COLS_PRODUCTIVIDAD = ('campania', 'modulo', 'variedad', 'sector', 'kg', 'ha', 'plantas')


class VersionInvalida(Exception):
    """La versión no existe (404) o está dañada (422)."""

    def __init__(self, mensaje, codigo=404):
        super().__init__(mensaje)
        self.codigo = codigo


def carpeta(db_ruta):
    """datos/versiones/ para la base de siempre (dashboard.db). Otra base en la misma carpeta (una copia de prueba) tiene la suya, versiones_<nombre>/: así no se mezclan versiones."""
    base = os.path.abspath(db_ruta)
    nombre = os.path.splitext(os.path.basename(base))[0]
    return os.path.join(os.path.dirname(base), 'versiones' if nombre == 'dashboard' else f'versiones_{nombre}')


# ------------------------------------------------------------------ parquet
def _txt(v):
    if isinstance(v, float) and v == int(v):
        return str(int(v))
    if isinstance(v, (dt.datetime, dt.date)):
        return v.isoformat()
    return str(v)


def _columna(valores):
    """Una columna de parquet tiene un solo tipo: si mezcla (p. ej. módulos 1, 9.1 e «I+D»), todo pasa a texto con la misma regla que usa el cargador (1.0 → «1»)."""
    tipos = {type(v) for v in valores if v is not None}
    if len(tipos) <= 1 or tipos <= {int, float}:
        return list(valores)
    return [None if v is None else _txt(v) for v in valores]


def _escribir_tabla(filas, ruta, columnas=None):
    columnas = columnas or list(dict.fromkeys(k for f in filas for k in f)) or ['_vacia']  # una tabla sin filas ni columnas (p. ej. sin detalle del Excel) igual deja su archivo
    pq.write_table(pa.table({c: _columna([f.get(c) for f in filas]) for c in columnas}), ruta, compression='zstd')


def _leer_tabla(ruta):
    return pq.read_table(ruta).to_pylist()


def _largo(filas, fijas):
    """Hoja ancha (una fila por curva con {semana: valor}) → filas largas (fila, fijas…, semana, valor). Una curva sin semanas deja una fila con semana nula."""
    out = []
    for i, f in enumerate(filas):
        base = {'fila': i, **{k: f[k] for k in fijas}}
        for sem, v in (f['sem'] or {None: None}).items():
            out.append({**base, 'semana': sem, 'valor': v})
    return out


def _ancho(filas, fijas):
    por_fila = {}
    for f in filas:
        r = por_fila.setdefault(f['fila'], {**{k: f[k] for k in fijas}, 'sem': {}})
        if f['semana'] is not None:
            r['sem'][int(f['semana'])] = f['valor']
    return [por_fila[k] for k in sorted(por_fila)]


def _tablas_de(hojas):
    """{archivo: lista de filas (dict)} de lo que se guarda de unas `hojas` (las del cargador)."""
    t = {nombre: hojas[k] for nombre, k in TABLAS_PLANAS}
    t['curvas_ejecucion'] = _largo(hojas['E'], FIJAS_EJECUCION)
    t['wish_list'] = _largo(hojas['W'], FIJAS_WISH)
    t['cosecha_semana'] = [dict(zip(COLS_COSECHA, r)) for r in hojas['H']]
    t['cosecha_productividad'] = [dict(zip(COLS_PRODUCTIVIDAD, r)) for r in hojas['HP']]
    t['campanias'] = list(hojas['K'])
    return t


def _tablas_trabajo(trabajo):
    return {
        'escenarios': [{'id': str(e['id']), 'nombre': e['name'], 'json': json.dumps(e, ensure_ascii=False)} for e in trabajo['escenarios']],
        'precios': [{'clave': c, 'semana': i + 1, 'usd': v} for c, vals in trabajo['precios'].items() for i, v in enumerate(vals) if v is not None],
        'curvas_propias': [{'orden': i, 'json': json.dumps(c, ensure_ascii=False)} for i, c in enumerate(trabajo['curvas'])],
        'tipo_anio': [{'campania': c, 'tipo': v} for c, v in trabajo['tiposAnio'].items()],
    }


def _huella(tablas):
    return hashlib.sha256(json.dumps(tablas, sort_keys=True, default=str, ensure_ascii=False).encode('utf-8')).hexdigest()


def _kg_por_campania(P):
    kg = {}
    for r in P:
        kg[r['Campaña']] = kg.get(r['Campaña'], 0.0) + (r['t'] or 0) * 1000
    return {c: round(v) for c, v in sorted(kg.items())}


def _slug(nombre):
    s = unicodedata.normalize('NFD', nombre.lower()).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')[:40] or 'version'


def _trabajo(db_ruta):
    """El trabajo de la persona (escenarios, precios, curvas propias, tipo de año, escenario base) o None si la base no está disponible."""
    t = trabajo_bd.leer(db_ruta)
    return t if t['disponible'] else None


# ------------------------------------------------------------------ guardar, listar, leer, eliminar
def _manifiesto(d):
    try:
        with open(os.path.join(d, 'manifiesto.json'), encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _completa(d):
    return all(os.path.exists(os.path.join(d, n + '.parquet')) for n in ARCHIVOS_DATOS)


def guardar(db_ruta, hojas, nombre, tipo, motivo='', trabajo=None):
    """Escribe una versión nueva con esas `hojas` (y el `trabajo` si se pasa) y devuelve su manifiesto."""
    tablas = _tablas_de(hojas)
    ahora = dt.datetime.now()
    base = os.path.join(carpeta(db_ruta), f'{ahora:%Y%m%d-%H%M%S}_{_slug(nombre)}')
    destino, n = base, 1
    while os.path.exists(destino):  # dos versiones en el mismo segundo
        n += 1
        destino = f'{base}-{n}'
    os.makedirs(destino + '.tmp')
    manifiesto = {
        'id': os.path.basename(destino), 'nombre': nombre, 'tipo': tipo, 'creada': ahora.isoformat(timespec='microseconds'), 'motivo': motivo,
        'esquema': VERSION_ESQUEMA, 'kg': _kg_por_campania(hojas['P']), 'filas': {k: len(f) for k, f in tablas.items()}, 'huella': _huella(tablas),
        'origen': {k: hojas.get(k) for k in ('formato', 'matriz_origen', 'detalle_origen', 'bi', 'podas')},
        'trabajo': {'escenario_base': trabajo['escenarioBase']} if trabajo else None,
    }
    try:
        for archivo, filas in {**tablas, **(_tablas_trabajo(trabajo) if trabajo else {})}.items():
            _escribir_tabla(filas, os.path.join(destino + '.tmp', archivo + '.parquet'))
        with open(os.path.join(destino + '.tmp', 'manifiesto.json'), 'w', encoding='utf-8') as f:
            json.dump(manifiesto, f, ensure_ascii=False, indent=1)
        os.replace(destino + '.tmp', destino)
    except Exception:
        shutil.rmtree(destino + '.tmp', ignore_errors=True)
        raise
    return manifiesto


def listar(db_ruta):
    """Los manifiestos de las versiones, de la más nueva a la más vieja; una carpeta sin manifiesto o sin algún parquet sale como dañada."""
    base = carpeta(db_ruta)
    if not os.path.isdir(base):
        return []
    out = []
    for nombre in os.listdir(base):
        d = os.path.join(base, nombre)
        if not os.path.isdir(d) or nombre.endswith('.tmp'):
            continue
        m = _manifiesto(d)
        if m and _completa(d):
            out.append({**m, 'danada': False})
        else:
            out.append({'id': nombre, 'nombre': nombre, 'tipo': 'danada', 'creada': (m or {}).get('creada', ''), 'kg': {}, 'danada': True})
    return sorted(out, key=lambda v: (v['creada'], v['id']), reverse=True)


def ultima(db_ruta):
    """El manifiesto de la versión automática más reciente que se puede leer, o None."""
    return next((v for v in listar(db_ruta) if v['tipo'] == 'automatica' and not v['danada']), None)


def _ruta_version(db_ruta, vid):
    if not re.fullmatch(r'[0-9A-Za-z_\-]{1,100}', str(vid)):
        raise VersionInvalida('Identificador de versión no válido.', 404)
    d = os.path.join(carpeta(db_ruta), vid)
    if not os.path.isdir(d):
        raise VersionInvalida(f'No existe la versión «{vid}».', 404)
    return d


def leer(db_ruta, vid):
    """Las `hojas` de una versión, tal como las recibe el cargador."""
    d = _ruta_version(db_ruta, vid)
    m = _manifiesto(d)
    if not m or not _completa(d):
        raise VersionInvalida(f'La versión «{vid}» está dañada o incompleta: elimínala.', 422)
    t = {n: _leer_tabla(os.path.join(d, n + '.parquet')) for n in ARCHIVOS_DATOS}
    hojas = {k: t[nombre] for nombre, k in TABLAS_PLANAS}
    hojas['E'] = _ancho(t['curvas_ejecucion'], FIJAS_EJECUCION)
    hojas['W'] = _ancho(t['wish_list'], FIJAS_WISH)
    hojas['H'] = [tuple(r[c] for c in COLS_COSECHA) for r in t['cosecha_semana']]
    hojas['HP'] = [tuple(r[c] for c in COLS_PRODUCTIVIDAD) for r in t['cosecha_productividad']]
    archivo_k = os.path.join(d, 'campanias.parquet')
    hojas['K'] = _leer_tabla(archivo_k) if os.path.exists(archivo_k) else []
    o = m['origen']
    hojas.update(formato=o['formato'] or '(versión guardada)', matriz_origen=o['matriz_origen'], detalle_origen=o['detalle_origen'], bi=o['bi'], podas=o['podas'], podas_descartadas=0)
    return hojas


def eliminar(db_ruta, vid):
    shutil.rmtree(_ruta_version(db_ruta, vid))


def renombrar(db_ruta, vid, nombre):
    """Cambia el nombre visible de una versión (actualiza su manifiesto.json de forma atómica sin cambiar su carpeta ni su tipo)."""
    if not isinstance(nombre, str):
        raise ValueError('Escribe un nombre de 1 a 80 caracteres.')
    nombre = nombre.strip()
    if not 1 <= len(nombre) <= 80:
        raise ValueError('Escribe un nombre de 1 a 80 caracteres.')
    d = _ruta_version(db_ruta, vid)
    m = _manifiesto(d)
    if not m or not _completa(d):
        raise VersionInvalida(f'La versión «{vid}» está dañada o incompleta.', 422)
    m['nombre'] = nombre
    ruta_m = os.path.join(d, 'manifiesto.json')
    tmp = ruta_m + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(m, f, ensure_ascii=False, indent=1)
    os.replace(tmp, ruta_m)
    return {**m, 'danada': False}


def podar_automaticas(db_ruta):
    """Borra las automáticas más viejas y deja las últimas MAX_AUTOMATICAS (las versiones con nombre no se tocan). Devuelve los ids borrados."""
    viejas = [v for v in listar(db_ruta) if v['tipo'] == 'automatica'][MAX_AUTOMATICAS:]
    for v in viejas:
        eliminar(db_ruta, v['id'])
    return [v['id'] for v in viejas]


def guardar_automatica(db_ruta, hojas, motivo):
    """Guarda una versión automática de estas `hojas` (con el trabajo de ahora), salvo que sean idénticas a la última automática."""
    previa = ultima(db_ruta)
    if previa and previa['huella'] == _huella(_tablas_de(hojas)):
        return previa
    m = guardar(db_ruta, hojas, f'Automática {dt.datetime.now():%d/%m/%Y %H:%M}', 'automatica', motivo, trabajo=_trabajo(db_ruta))
    podar_automaticas(db_ruta)
    return m


def huella_hojas(hojas):
    """La huella (SHA-256) del contenido de unas `hojas`: dos versiones con el mismo contenido tienen la misma."""
    return _huella(_tablas_de(hojas))


# ------------------------------------------------------------------ conversión desde la base
_UNIONES = '''JOIN bloque_campania bc ON bc.bc_id = c.bc_id JOIN bloque b ON b.bloque_id = bc.bloque_id
              JOIN modulo m ON m.modulo_id = b.modulo_id JOIN variedad v ON v.variedad_id = b.variedad_id'''
SQL_COSECHA = f'''SELECT bc.campania, m.nombre, v.nombre, c.sector, c.semana, c.kg FROM cosecha_semana c {_UNIONES}
                  ORDER BY bc.campania, m.nombre, v.nombre, c.sector, c.semana'''
SQL_PRODUCTIVIDAD = f'''SELECT bc.campania, m.nombre, v.nombre, c.sector,
                               (SELECT SUM(c2.kg) FROM cosecha_semana c2 WHERE c2.bc_id = c.bc_id AND c2.sector = c.sector), c.ha_productivas, c.plantas_productivas
                        FROM cosecha_semana c {_UNIONES} WHERE c.ha_productivas IS NOT NULL OR c.plantas_productivas IS NOT NULL
                        ORDER BY bc.campania, m.nombre, v.nombre, c.sector'''
SQL_PODAS = '''SELECT p.serie, f.nombre, p.campania, p.sector, m.nombre, v.nombre, p.anio_poda, p.sem_poda FROM poda_real p JOIN bloque b ON b.bloque_id = p.bloque_id
               JOIN modulo m ON m.modulo_id = b.modulo_id JOIN fundo f ON f.fundo_id = m.fundo_id JOIN variedad v ON v.variedad_id = b.variedad_id ORDER BY p.poda_id'''


def exportar_desde_base(db_ruta):
    """Las `hojas` del cargador reconstruidas desde las tablas de una base ya cargada (conversión única para la primera versión). Las semanas con más de una fila de
    cosecha quedan ordenadas por semana: las hectáreas y plantas van en la de menor semana, como las dejó el cargador."""
    est = lectura_estandar.leer_estandar(db_ruta)
    con = sqlite3.connect(f'file:{db_ruta}?mode=ro', uri=True)
    try:
        cosecha = [tuple(r) for r in con.execute(SQL_COSECHA)]
        productividad = [tuple(r) for r in con.execute(SQL_PRODUCTIVIDAD)]
        podas = [dict(zip(('serie', 'fundo', 'campania', 'sector', 'modulo', 'variedad', 'anio', 'semana'), r)) for r in con.execute(SQL_PODAS)]
        fila = con.execute("select valor from parametro where clave='ultimo_informe_carga'").fetchone()
        controles = [{'Campaña': c, 'Kg_Control': kg} for c, kg in con.execute('select campania, kg_control from campania where kg_control is not null order by campania')]
    finally:
        con.close()
    informe = json.loads(fila[0]) if fila else {}
    return {
        'P': est['programacion'], 'C': est['curva_proyectada'], 'T': est['tiempos'], 'S': est['fechas_siembra'], 'M': est['matriz_poda'], 'D': est['detalle_excel'],
        'E': [{'Año': e['Año'], 'Módulo': e['Módulo'], 'Variedad': e['Variedad'], 'sem': {int(s): v for s, v in e['semanas'].items()}} for e in est['curvas_ejecucion']],
        'W': [{'Año': w['Año'], 'Criterio': w['Criterio'], 'Condicion': w['Condicion'], 'Aporte': w['Aporte_Licenciatario'], 'STD': w['Licenciatario_STD'],
               'Detallado': w['Licenciatario_Detallado'], 'sem': {int(s): v for s, v in w['semanas'].items()}} for w in est['wish_list']],
        'H': cosecha, 'HP': productividad, 'PR': podas, 'K': controles,
        'formato': informe.get('formato', '(desde la base)'), 'matriz_origen': informe.get('matriz'), 'detalle_origen': informe.get('detalle'),
        'bi': informe.get('bi'), 'podas': informe.get('podas'), 'podas_descartadas': 0,
    }


# ------------------------------------------------------------------ al cargar datos
def _tiene_datos(db_ruta):
    """¿La base existe, es del esquema vigente y ya tiene presupuesto cargado? (una base de otra versión del esquema se actualiza al reiniciar el servidor y no se convierte aquí)."""
    if not os.path.exists(db_ruta):
        return False
    con = sqlite3.connect(f'file:{db_ruta}?mode=ro', uri=True)
    try:
        if con.execute('pragma user_version').fetchone()[0] != VERSION_ESQUEMA:
            return False
        return con.execute('select exists (select 1 from programacion_tramo)').fetchone()[0] == 1
    except sqlite3.Error:
        return False
    finally:
        con.close()


def asegurar_version_actual(db_ruta):
    """Antes de una carga: si la base ya tiene datos y todavía no hay ninguna versión automática, guarda una con la conversión única (así siempre hay un «antes» al que volver y un
    histórico del que tomar lo que falte). Si no se puede guardar, la excepción detiene la carga. Devuelve el manifiesto de la última automática, o None si no había nada que guardar."""
    if not _tiene_datos(db_ruta):
        return None
    return ultima(db_ruta) or guardar(db_ruta, exportar_desde_base(db_ruta), 'Estado anterior a las versiones', 'automatica', 'Conversión única de la base ya cargada',
                                      trabajo=_trabajo(db_ruta))


def completar_historico(db_ruta, hojas, bi, podas, avisos):
    """Lo que no tiene archivo de origen (sin BI nuevo, sin parquet de podas, sin detalle del Excel) se toma de la última versión automática: una recarga no vacía el histórico.
    Si hay un BI, un parquet o un detalle nuevos, mandan los nuevos."""
    por_tomar = [('H', 'cosecha semanal del BI', not bi and not hojas['H']), ('PR', 'poda real', not podas and not hojas['PR']), ('D', 'detalle del Excel', not hojas['D']),
                 ('M', 'matriz de poda', not hojas['M'])]
    por_tomar = [(k, que) for k, que, falta in por_tomar if falta]
    previa = ultima(db_ruta) if por_tomar else None
    if not previa:
        return
    v = leer(db_ruta, previa['id'])
    for k, que in por_tomar:
        if not v[k]:
            continue
        hojas[k] = v[k]
        avisos.append(f'Histórico conservado: {que} tomado de la versión «{previa["nombre"]}» (no hay archivo nuevo).')
        if k == 'H':
            hojas['HP'], hojas['bi'] = v['HP'], v['bi']
        elif k == 'PR':
            hojas['podas'] = v['podas']
        elif k == 'D':
            hojas['detalle_origen'] = v['detalle_origen']
            avisos[:] = [a for a in avisos if not a.startswith('Sin detalle del Excel')]  # ya no está vacío: ese aviso de la lectura dejó de valer
        else:
            hojas['matriz_origen'] = v['matriz_origen']
            avisos[:] = [a for a in avisos if not a.startswith('Matriz_Poda sin filas')]


# ------------------------------------------------------------------ guardar con nombre, restaurar y exclusión mutua
class Ocupado(Exception):
    """Ya hay otra operación de versiones en curso."""


_CANDADO = threading.Lock()


@contextlib.contextmanager
def operacion():
    """Las operaciones que escriben (guardar, restaurar, eliminar) se hacen de una en una: si hay otra en curso, Ocupado."""
    if not _CANDADO.acquire(blocking=False):
        raise Ocupado('Hay otra operación de versiones en curso: espera a que termine.')
    try:
        yield
    finally:
        _CANDADO.release()


def guardar_con_nombre(db_ruta, nombre):
    """«Guardar versión»: copia lo que está cargado (la última automática; si todavía no hay ninguna, la conversión única de la base) con el trabajo de ahora y el nombre dado."""
    if not isinstance(nombre, str):
        raise ValueError('Escribe un nombre de 1 a 80 caracteres.')
    nombre = nombre.strip()
    if not 1 <= len(nombre) <= 80:
        raise ValueError('Escribe un nombre de 1 a 80 caracteres.')
    previa = ultima(db_ruta)
    if previa:
        hojas = leer(db_ruta, previa['id'])
    elif _tiene_datos(db_ruta):
        hojas = exportar_desde_base(db_ruta)
    else:
        raise ValueError('Todavía no hay datos cargados que guardar.')
    return guardar(db_ruta, hojas, nombre, 'con_nombre', 'Guardada a mano', trabajo=_trabajo(db_ruta))


def restaurar(db_ruta, vid):
    """Vuelve los datos de la base a los de una versión; el trabajo de la persona no se toca. Pasa por el mismo cargador y sus controles: si falla uno grave, la base queda como estaba.
    Hay dos huellas: la del sello de la carga queda la de la última carga (así reiniciar el servidor no vuelve a cargar el Excel que esté en archivos/) y la que informa la API
    (/api/datos/estado) pasa a ser la de la versión, para que cualquier página abierta, de otro navegador o de antes, vea que los datos cambiaron y los vuelva a leer.
    Si sale bien, guarda una automática del resultado."""
    import cargar_datos  # aquí y no arriba: cargar_datos importa versiones_bd
    hojas = leer(db_ruta, vid)
    m = _manifiesto(_ruta_version(db_ruta, vid))
    avisos = [f'Restaurada la versión «{m["nombre"]}» ({m["creada"][:16].replace("T", " ")}).']
    if not hojas['K']:
        avisos.append('La versión no trae cifras de control (se guardó antes de que existieran): se restaura sin compararla con una cifra oficial.')
    with trabajo_bd._candado:
        informe = cargar_datos.aplicar_hojas(db_ruta, hojas, f'Versión «{m["nombre"]}»', cargar_datos.ultima_huella(db_ruta, cualquier_version=True), avisos)
        if informe['ok']:
            informe['huella'] = m['huella']
            con = sqlite3.connect(db_ruta, timeout=15)
            try:
                con.execute('PRAGMA busy_timeout = 15000')
                con.execute("update parametro set valor=? where clave='ultimo_informe_carga'", (json.dumps(informe, ensure_ascii=False, allow_nan=False),))
                con.commit()
            finally:
                con.close()
    if informe['ok']:
        guardar_automatica(db_ruta, hojas, f'Restauración de «{m["nombre"]}»')
    return informe


# ------------------------------------------------------------------ comparar
def estandar_de_version(db_ruta, vid):
    """Los datos de una versión en la misma forma que /api/datos/estandar: se escriben en una base temporal con el mismo Escritor del cargador y se leen con lectura_estandar."""
    import cargar_datos
    hojas = leer(db_ruta, vid)
    m = _manifiesto(_ruta_version(db_ruta, vid))
    carpeta_tmp = tempfile.mkdtemp(prefix='version_')
    try:
        ruta = os.path.join(carpeta_tmp, 'version.db')
        db = trabajo_bd.abrir_base(ruta)
        try:
            db.execute('begin')
            cargar_datos.Escritor(db).escribir(hojas)
            db.execute('commit')
        finally:
            db.close()
        est = lectura_estandar.leer_estandar(ruta)
    finally:
        shutil.rmtree(carpeta_tmp, ignore_errors=True)
    est['origen'] = {'archivo': m['nombre'], 'matriz': m['origen']['matriz_origen'], 'detalle': m['origen']['detalle_origen'], 'huella': m['huella'], 'cargado': m['creada']}
    return est


def _bloques(programacion):
    """{(campaña, fundo, módulo, variedad, condición): {kg, ha, poda}}: los tramos de un bloque se suman y la poda es la del tramo con más kg."""
    out = {}
    for r in programacion:
        k = (r['Campaña'], str(r['Fundo']).upper(), str(r['Mód']).strip(), str(r['Variedad']).strip().lower(), r['Condición'] or '')
        x = out.setdefault(k, {'kg': 0.0, 'ha': 0.0, 'poda': None, 'mayor': -1.0, 'variedad': r['Variedad']})
        kg = (r['t'] or 0) * 1000
        x['kg'] += kg
        x['ha'] += r['ha'] or 0
        if kg > x['mayor']:
            x['mayor'], x['poda'] = kg, r['Poda']
    return out


def diferencias(db_ruta, vid):
    """Lo guardado en una versión contra lo que hay cargado, bloque por bloque. `delta` = actual − versión. Estado «nuevo» (está ahora y no estaba en la versión), «quitado» (estaba y ya no
    está) o «cambio» (kg, poda u hectáreas distintos); los bloques iguales no salen. `resumen` = kg por campaña de cada lado."""
    a = _bloques(estandar_de_version(db_ruta, vid)['programacion'])
    b = _bloques(lectura_estandar.leer_estandar(db_ruta)['programacion'])
    filas = []
    for k in sorted(set(a) | set(b)):
        x, y = a.get(k), b.get(k)
        kg_v, kg_a = (x['kg'] if x else 0.0), (y['kg'] if y else 0.0)
        fila = {'campania': k[0], 'fundo': k[1], 'modulo': k[2], 'variedad': (x or y)['variedad'], 'condicion': k[4], 'kg_version': kg_v, 'kg_actual': kg_a, 'delta': kg_a - kg_v,
                'poda_version': x['poda'] if x else None, 'poda_actual': y['poda'] if y else None, 'ha_version': x['ha'] if x else None, 'ha_actual': y['ha'] if y else None,
                'estado': 'nuevo' if x is None else 'quitado' if y is None else 'cambio'}
        igual = fila['estado'] == 'cambio' and abs(fila['delta']) < 0.5 and fila['poda_version'] == fila['poda_actual'] and abs(x['ha'] - y['ha']) < 1e-6
        if not igual:
            filas.append(fila)
    resumen = {}
    for lado, bloques in (('version', a), ('actual', b)):
        for k, v in bloques.items():
            resumen.setdefault(k[0], {'version': 0.0, 'actual': 0.0, 'delta': 0.0})[lado] += v['kg']
    for r in resumen.values():
        r['delta'] = r['actual'] - r['version']
    m = _manifiesto(_ruta_version(db_ruta, vid))
    return {'version': {'id': m['id'], 'nombre': m['nombre'], 'creada': m['creada']}, 'resumen': dict(sorted(resumen.items())), 'filas': filas}


def main():
    import argparse
    ap = argparse.ArgumentParser(description='Versiones de la base en parquet (datos/versiones/).')
    ap.add_argument('--db', default=os.path.join(RAIZ, 'datos', 'dashboard.db'), help='la base (por defecto datos/dashboard.db)')
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument('--listar', action='store_true', help='lista las versiones')
    g.add_argument('--guardar-actual', metavar='NOMBRE', help='guarda lo que hay cargado como una versión con nombre')
    g.add_argument('--restaurar', metavar='ID', help='vuelve los datos a los de esa versión (el trabajo no se toca)')
    g.add_argument('--eliminar', metavar='ID', help='elimina esa versión')
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')
    with operacion():
        if a.listar:
            for v in listar(a.db):
                print(f"{v['id']:60} {v['tipo']:10} {v['nombre']}  {v['kg']}")
        elif a.guardar_actual:
            print('Guardada:', guardar_con_nombre(a.db, a.guardar_actual)['id'])
        elif a.restaurar:
            inf = restaurar(a.db, a.restaurar)
            print('Restaurada' if inf['ok'] else 'NO se restauró (falló un control grave; la base quedó como estaba)', inf['kg'])
            sys.exit(0 if inf['ok'] else 1)
        else:
            eliminar(a.db, a.eliminar)
            print('Eliminada')


if __name__ == '__main__':
    main()
