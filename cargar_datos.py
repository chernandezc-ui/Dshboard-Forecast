"""
Cargador de datos del dashboard: lleva los archivos de archivos/ a la base SQLite datos/dashboard.db (esquema esquema_datos.sql).

Lo usa servidor.py solo si se pide (--cargar o --forzar-carga) o la primera vez, y también se puede correr solo:
  python cargar_datos.py                      (carga solo si algún archivo cambió)
  python cargar_datos.py --forzar             (carga aunque no hayan cambiado)
  python cargar_datos.py --xlsx archivos/Presupuesto_Estandar_2026-10-16.xlsx --db prueba.db

Qué hace:
  1. Busca el presupuesto estandarizado (archivos/Presupuesto_Estandar_*.xlsx, el más reciente) y, si su hoja Matriz_Poda viene vacía, la matriz de poda en un
     Excel maestro F-PYA.001 de la misma carpeta. De ese mismo F-PYA.001 sale el detalle del Excel (hoja «Histórico Cosecha», tabla detalle_excel). Además, el BI de cosecha (el .db más reciente con la tabla `cosecha` en BD/ o en datos/) y el parquet de podas
     (*podas*.parquet en BD/, archivos/ o datos/); si faltan, solo se avisa y el resto se carga igual.
  2. Calcula la huella (SHA-256) de esos archivos. Si es la de la última carga buena, no hace nada.
  3. Si cambió algo: en UNA transacción borra las tablas de datos, las vuelve a escribir y corre los controles. Si falla un control grave, deshace todo
     (la base anterior sigue intacta). El trabajo de la persona (escenario*, curva_propia*, tipo_anio, precio; ver trabajo_bd.py) nunca se toca, ni al cambiar la versión del esquema.
Los archivos de origen solo se leen. Necesita openpyxl (viene en python_portable); sin él, servidor.py avisa y sigue sin cargar.
"""
import argparse
import collections
import datetime as dt
import glob
import hashlib
import importlib
import json
import os
import re
import sqlite3
import sys
import time
import unicodedata
import warnings

import openpyxl

warnings.filterwarnings('ignore')

RAIZ = os.path.dirname(os.path.abspath(__file__))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)  # para importar estandarizar_archivo (la lectura de la matriz de poda)
import controles_datos  # noqa: E402
import cosecha_bi  # noqa: E402 (después de poner RAIZ en sys.path: el Python portable no incluye la carpeta del script)
import versiones_bd  # noqa: E402
from trabajo_bd import ESQUEMA, VERSION_ESQUEMA, abrir_base, hay_trabajo, respaldar  # noqa: E402,F401 (abrir_base crea o actualiza la base conservando escenarios y precios)
# Tablas de datos de los archivos, de las hijas a las madres (el orden en que se pueden borrar con las claves foráneas encendidas)
TABLAS_DATOS = ('wish_semana', 'wish_list', 'curva_ejecucion_semana', 'curva_ejecucion', 'curva_perfil', 'perfil', 'matriz_poda', 'detalle_excel', 'cosecha_semana', 'poda_real',
                'programacion_tramo', 'bloque_campania', 'bloque', 'modulo', 'variedad', 'licenciatario', 'campania', 'fundo')


def clean(s):
    s = unicodedata.normalize('NFD', str(s if s is not None else '')).lower()
    return ''.join(ch for ch in s if ch.isalnum() and not unicodedata.combining(ch))


def clave(s):
    return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFD', str(s).lower()).encode('ascii', 'ignore').decode())


def modulo_txt(m):
    """El módulo SIEMPRE es texto. En el archivo viaja como número (1, 9.1…): 9.1 → '9.1', 1.0 → '1'. Un «11.10» escrito como número se vería como «11.1»."""
    if isinstance(m, float):
        return str(int(m)) if m == int(m) else repr(m)
    return str(m).strip()


def num(v):
    return None if v in (None, '') else v


def camp_de_anio(a):
    return f'{int(a):02d}/{(int(a) + 1) % 100:02d}'


# ------------------------------------------------------------------ archivos y huella
def encontrar_fuentes(carpeta_archivos):
    """(presupuesto estandarizado más reciente, [Excel maestro F-PYA.001 de la carpeta, del más nuevo al más viejo])."""
    est = sorted(f for f in glob.glob(os.path.join(carpeta_archivos, 'Presupuesto_Estandar_*.xlsx')) if not os.path.basename(f).startswith('~$'))
    fpya = sorted((f for f in glob.glob(os.path.join(carpeta_archivos, '*F-PYA.001*.xlsx')) if not os.path.basename(f).startswith('~$')), key=os.path.getmtime, reverse=True)
    return (est[-1] if est else None), fpya


def encontrar_historicos(carpeta_bd, carpeta_archivos, carpeta_datos=None):
    """(BI de cosecha más reciente de la carpeta de bases o de datos/, parquet de podas más reciente de la carpeta de bases, de archivos/ o de datos/); None donde no haya.
    `carpeta_datos` es la de la base (datos/): el BI y el parquet pueden vivir ahí junto a dashboard.db."""
    return cosecha_bi.archivo_bi(carpeta_bd, carpeta_datos), cosecha_bi.archivo_podas(carpeta_bd, carpeta_archivos, carpeta_datos)


def huella(archivos):
    """SHA-256 del nombre y el contenido de cada archivo, en orden: cambia si cambia cualquiera de ellos."""
    h = hashlib.sha256()
    for f in sorted(archivos):
        h.update(os.path.basename(f).encode('utf-8') + b'\0')
        with open(f, 'rb') as fh:
            for bloque in iter(lambda: fh.read(1 << 20), b''):
                h.update(bloque)
    return h.hexdigest()


# ------------------------------------------------------------------ lectura de las hojas
def leer_hojas(xlsx, fpya, avisos):
    """Las hojas del estandarizado como listas de filas: Programacion, Curva_Proyectada, Tiempos, Fechas_Siembra, Matriz_Poda, Curvas en ejecución y Wish List."""
    wb = openpyxl.load_workbook(xlsx, data_only=True)
    leeme = [r[0] for r in wb['LEEME'].iter_rows(min_row=1, max_row=3, values_only=True)] if 'LEEME' in wb.sheetnames else []
    h = {'formato': next((x for x in leeme if x and str(x).startswith('Formato estándar')), '(sin marca de formato)')}

    def hoja(nombre):
        k = clean(nombre)
        return next((wb[n] for n in wb.sheetnames if clean(n) == k), None)

    def tabla(nombre):
        ws = hoja(nombre)
        if ws is None:
            avisos.append(f'Falta la hoja «{nombre}».')
            return []
        rows = list(ws.iter_rows(values_only=True))
        return [dict(zip(rows[0], r)) for r in rows[1:] if any(v not in (None, '') for v in r)]

    h['P'], h['C'], h['T'], h['S'], h['M'] = (tabla(n) for n in ('Programacion', 'Curva_Proyectada', 'Tiempos', 'Fechas_Siembra', 'Matriz_Poda'))
    # La cifra de control de cada campaña sale del Excel (hoja «Campañas»: Campaña y Kg_Control), no del código: la carga rechaza un archivo cuya suma de Programacion no la cumple.
    h['K'] = tabla('Campañas') if hoja('Campañas') is not None else []
    if not h['K']:
        avisos.append('El estándar no trae cifras de control (hoja «Campañas»): los datos se cargan sin compararlos con una cifra oficial.')
    h['matriz_origen'] = None
    est = importlib.import_module('estandarizar_archivo')
    if not h['M']:
        for f in fpya:
            h['M'] = est.read_matriz(f, lambda m: None)
            if h['M']:
                h['matriz_origen'] = os.path.basename(f)
                break
    if not h['M']:
        avisos.append('Matriz_Poda sin filas: la tabla matriz_poda queda vacía (el estandarizado la trae vacía y no hay un F-PYA.001 con la matriz en archivos/).')
    h['D'], h['detalle_origen'] = [], None  # el detalle del Excel (hoja «Histórico Cosecha»): del F-PYA.001 más nuevo que la traiga
    for f in fpya:
        h['D'] = est.read_detalle(f, lambda m: None)
        if h['D']:
            h['detalle_origen'] = os.path.basename(f)
            break
    if not h['D']:
        avisos.append('Sin detalle del Excel: detalle_excel queda vacía (no hay un F-PYA.001 con la hoja «Histórico Cosecha» en archivos/).')
    h['E'] = _leer_semanas(hoja('Curvas en ejecución'), 0, lambda r, sem: {'Año': r[0], 'Módulo': r[1], 'Variedad': r[2], 'sem': sem})
    # En Wish List la fila 1 trae rótulos «Año 1», «Año 2»; el encabezado de verdad está en la fila 2
    h['W'] = _leer_semanas(hoja('Wish List'), 1, lambda r, sem: {'Año': r[0], 'Criterio': r[1], 'Condicion': r[2], 'Aporte': r[3], 'STD': r[4], 'Detallado': r[5], 'sem': sem})
    return h


def _leer_semanas(ws, fila_cab, fila):
    """Una fila por línea de la hoja, con un diccionario semana (1-52) → valor sacado de las columnas numéricas del encabezado."""
    import math
    if ws is None:
        return []
    rows = list(ws.iter_rows(values_only=True))
    if len(rows) <= fila_cab:
        return []
    cab = rows[fila_cab]
    cols = []
    for i, v in enumerate(cab):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            continue
        iv = int(v)
        if 1 <= iv <= 52:
            cols.append((i, iv))
    out = []
    for r in rows[fila_cab + 1:]:
        if all(v in (None, '') for v in r):
            continue
        sem = {}
        for i, w in cols:
            if i < len(r):
                val = r[i]
                if not isinstance(val, bool) and isinstance(val, (int, float)) and math.isfinite(val):
                    sem[w] = sem.get(w, 0.0) + float(val)
        out.append(fila(r, sem))
    return out


# ------------------------------------------------------------------ escritura
class Escritor:
    """Resuelve cada nombre una sola vez (fundo, módulo, variedad, breeder, bloque…) y escribe las tablas de datos."""

    def __init__(self, db):
        self.db = db
        self.cache = {}
        self.lic_conflicto = set()
        self.fundo_de_modulo = collections.defaultdict(set)  # módulo → fundos, para «Curvas en ejecución» (no trae fundo)
        self.curva_dup = 0
        self.ej_sin_bloque, self.ej_semanas = [], 0
        self.cosecha_dup = 0

    def uno(self, sql, args, ins):
        k = (sql, args)
        if k not in self.cache:
            r = self.db.execute(sql, args).fetchone()
            self.cache[k] = r[0] if r else self.db.execute(ins[0], ins[1]).lastrowid
        return self.cache[k]

    def fundo(self, n):
        return self.uno('select fundo_id from fundo where nombre=?', (n,), ('insert into fundo(nombre) values(?)', (n,)))

    def lic(self, n):
        return self.uno('select licenciatario_id from licenciatario where nombre=?', (n,), ('insert into licenciatario(nombre) values(?)', (n,)))

    def variedad(self, n):
        c = clave(n)
        return self.uno('select variedad_id from variedad where clave=?', (c,), ('insert into variedad(nombre,clave) values(?,?)', (str(n).strip(), c)))

    def modulo(self, f, m):
        m = modulo_txt(m)
        t = 'vivero' if m.lower() in ('vivero', 'test block', 'incubadora') else 'produccion'
        fid = self.fundo(f)
        return self.uno('select modulo_id from modulo where fundo_id=? and nombre=?', (fid, m), ('insert into modulo(fundo_id,nombre,tipo) values(?,?,?)', (fid, m, t)))

    def bloque(self, f, m, v):
        mid, vid = self.modulo(f, m), self.variedad(v)
        return self.uno('select bloque_id from bloque where modulo_id=? and variedad_id=?', (mid, vid), ('insert into bloque(modulo_id,variedad_id) values(?,?)', (mid, vid)))

    def campania(self, c):
        self.db.execute('insert or ignore into campania(campania,anio_inicio) values(?,?)', (c, 2000 + int(c[:2])))

    def bc(self, bid, camp, cond, lid):
        self.campania(camp)
        return self.uno('select bc_id from bloque_campania where bloque_id=? and campania=? and condicion=?', (bid, camp, cond),
                        ('insert into bloque_campania(bloque_id,campania,condicion,licenciatario_id) values(?,?,?,?)', (bid, camp, cond, lid)))

    def perfil(self, f, v, sp):
        fid, vid = self.fundo(f), self.variedad(v)
        return self.uno('select perfil_id from perfil where fundo_id=? and variedad_id=? and sem_poda=?', (fid, vid, sp), ('insert into perfil(fundo_id,variedad_id,sem_poda) values(?,?,?)', (fid, vid, sp)))

    def escribir(self, h):
        self.programacion(h['P'])
        self.perfiles(h['T'], h['C'])
        self.siembra(h['S'])
        self.matriz(h['M'])
        self.detalle(h['D'])
        self.ejecucion(h['E'])
        self.wish(h['W'])
        self.cosecha(h['H'], h['HP'])
        self.podas(h['PR'])
        for r in h['K']:  # la cifra oficial de cada campaña, tal como la trae el Excel
            self.db.execute('update campania set kg_control=? where campania=?', (r['Kg_Control'], r['Campaña']))

    def programacion(self, P):
        for r in P:
            camp = r['Campaña']
            bid = self.bloque(r['Fundo'], r['Mód'], r['Variedad'])
            l = self.lic(r['Licenciatario STD']) if r.get('Licenciatario STD') else None
            b = self.bc(bid, camp, r['Condición'], l)
            if l is not None:
                cur = self.db.execute('select licenciatario_id from bloque_campania where bc_id=?', (b,)).fetchone()[0]
                if cur is not None and cur != l:
                    self.lic_conflicto.add((camp, r['Fundo'], modulo_txt(r['Mód']), r['Variedad']))
            self.fundo_de_modulo[modulo_txt(r['Mód']).lower()].add(r['Fundo'])
            ins = num(r.get('Instalación'))
            self.db.execute('insert into programacion_tramo(bc_id,ha,plantas,toneladas,poda_semana,poda_fin,licenciatario_origen,instalacion,sector,transicion,inicio_cosecha) values(?,?,?,?,?,?,?,?,?,?,?)',
                            (b, r['ha'], r['Plantas'], r['t'] or 0, num(r['Poda']), num(r.get('Poda fin')), r.get('Licenciatario'),
                             None if ins is None else int(ins), num(r.get('Sector')), num(r.get('Transición')), num(r.get('Inicio Cosecha'))))

    def perfiles(self, T, C):
        """Tiempos y Curva_Proyectada comparten la clave (Fundo + Variedad + Sem_Poda): un solo perfil."""
        for r in T:
            p = self.perfil(r['Fundo'], r['Variedad'], r['Sem_Poda'])
            self.db.execute('update perfil set semanas_formacion=?,semanas_cosecha=? where perfil_id=?', (num(r['Semanas_de_Formación']), num(r.get('Semanas_de_Cosecha')), p))
        for r in C:
            p = self.perfil(r['Fundo'], r['Variedad'], r['Sem_Poda'])
            try:
                self.db.execute('insert into curva_perfil(perfil_id,sector,item,curva) values(?,?,?,?)', (p, r.get('Sector') or '', r['Item'], num(r['Curva'])))
            except sqlite3.IntegrityError:
                self.curva_dup += 1

    def siembra(self, S):
        for r in S:
            bid = self.bloque(r['Fundo'], r['Módulo'], r['Variedad'])
            s = r['Siembra']
            self.db.execute('update bloque set siembra=? where bloque_id=?', (s.date().isoformat() if isinstance(s, (dt.datetime, dt.date)) and hasattr(s, 'date') else (str(s)[:10] if s else None), bid))

    def matriz(self, M):
        for r in M:
            v = self.variedad(r['Variedad'])
            vals = [r['Año Frío'], r['Año Neutral'], r['Año Caliente']]
            self.db.execute('insert or replace into matriz_poda values(?,?,?,?,?,?,?,?)', (v, int(r['Semana']), *vals, *vals))

    def detalle(self, D):
        self.db.executemany('insert into detalle_excel(empresa,modulo,variedad,campania,poda,sem_camp,condicion,kg,t_ha,kg_planta) values(?,?,?,?,?,?,?,?,?,?)',
                            [(r['empresa'], r['module'], r['variety'], r['campaign'], r['poda'], r['semCamp'], r['cond'], r['kg'], r['tha'], r['kpl']) for r in D])

    def ejecucion(self, E):
        """La hoja no trae fundo: se resuelve con Programacion (el módulo debe ser de un solo fundo)."""
        for r in E:
            camp = camp_de_anio(r['Año'])
            fs = self.fundo_de_modulo.get(modulo_txt(r['Módulo']).lower(), set())
            if len(fs) != 1:
                self.ej_sin_bloque.append(f"{camp} Mód {modulo_txt(r['Módulo'])} {r['Variedad']}" + (' (módulo en varios fundos)' if len(fs) > 1 else ' (el módulo no está en Programacion)'))
                continue
            bid = self.bloque(next(iter(fs)), r['Módulo'], r['Variedad'])
            self.campania(camp)
            ce = self.db.execute('insert into curva_ejecucion(campania,bloque_id) values(?,?)', (camp, bid)).lastrowid
            self.db.executemany('insert into curva_ejecucion_semana values(?,?,?)', [(ce, w, v) for w, v in r['sem'].items()])
            self.ej_semanas += len(r['sem'])

    def wish(self, W):
        """Una fila por campaña × condición × breeder STD × breeder detallado."""
        for r in W:
            camp = camp_de_anio(r['Año'])
            self.campania(camp)
            wid = self.db.execute('insert into wish_list(campania,condicion,licenciatario_id,licenciatario_detallado,criterio,aporte_licenciatario) values(?,?,?,?,?,?)',
                                  (camp, r['Condicion'], self.lic(r['STD']), r['Detallado'] or '', r['Criterio'], None if r['Aporte'] is None else round(float(r['Aporte']), 6))).lastrowid
            self.db.executemany('insert into wish_semana values(?,?,?)', [(wid, w, v) for w, v in r['sem'].items()])

    def cosecha(self, hist, prod):
        """El BI semanal. El BI no trae empresa (se asume ACP, como el histórico de siempre) ni condición ni breeder: bloque_campania.condicion = '' y sin licenciatario.
        Las hectáreas y las plantas de cada campaña + módulo + variedad + sector van en su primera semana (no se duplican)."""
        medidas = {(c, m, v, s): (ha, pl) for c, m, v, s, _kg, ha, pl in prod}
        dadas = set()
        for camp, mod, var, sector, sem, kg in hist:
            k = (camp, mod, var, sector)
            ha, pl = (None, None) if k in dadas else medidas.get(k, (None, None))
            dadas.add(k)
            bc = self.bc(self.bloque('ACP', mod, var), camp, '', None)
            try:
                self.db.execute('insert into cosecha_semana values(?,?,?,?,?,?)', (bc, sector, sem, kg, ha, None if pl is None else int(pl)))
            except sqlite3.IntegrityError:  # dos escrituras de la misma variedad en el mismo módulo y sector (hoy no pasa)
                self.cosecha_dup += 1

    def podas(self, PR):
        for p in PR:
            bid = self.bloque(p['fundo'], p['modulo'], p['variedad'])
            self.campania(p['campania'])
            self.db.execute('insert into poda_real(bloque_id,campania,serie,sector,anio_poda,sem_poda) values(?,?,?,?,?,?)',
                            (bid, p['campania'], p['serie'], p['sector'], p['anio'], p['semana']))


# ------------------------------------------------------------------ orquestación
def ultima_huella(db_ruta, cualquier_version=False):
    """La huella de la última carga buena, o None (sin base o sin cargas). Con otra versión del esquema da None (hay que volver a cargar: abrir_base la actualiza conservando escenarios
    y precios), salvo con `cualquier_version`, que la lee igual (para decidir si basta la migración aditiva)."""
    if not os.path.exists(db_ruta):
        return None
    try:
        con = sqlite3.connect(f'file:{db_ruta}?mode=ro', uri=True)
        try:
            if not cualquier_version and con.execute('pragma user_version').fetchone()[0] != VERSION_ESQUEMA:
                return None
            r = con.execute("select huella from carga where hoja='*' order by carga_id desc limit 1").fetchone()
        finally:
            con.close()
        return r[0] if r else None
    except sqlite3.Error:
        return None


def falta_detalle(db_ruta):
    """¿Es una base v7 (o v8 sin la tabla detalle_excel)? Lo único nuevo de la v8 es esa tabla: migrar_aditivo la agrega sin recargar nada. Solo vale mientras el esquema vigente sea la v8."""
    if VERSION_ESQUEMA != 8 or not os.path.exists(db_ruta):
        return False
    try:
        con = sqlite3.connect(f'file:{db_ruta}?mode=ro', uri=True)
        try:
            return con.execute('pragma user_version').fetchone()[0] in (7, 8) and not con.execute("select 1 from sqlite_master where type='table' and name='detalle_excel'").fetchone()
        finally:
            con.close()
    except sqlite3.Error:
        return False


def migrar_aditivo(db_ruta, fpya):
    """Migración v7 → v8 SIN recargar los datos: respaldo en datos/respaldo/, crea la tabla detalle_excel (con el detalle del F-PYA.001 de `fpya`, o vacía si no hay), sube user_version a 8 y anota
    el detalle en el último informe de carga. No toca ninguna otra tabla (presupuesto, histórico, podas, escenarios, precios…); todo en una transacción. Devuelve {respaldo, detalle, filas}."""
    respaldo = respaldar(db_ruta, 'antes_de_v8')
    est = importlib.import_module('estandarizar_archivo')
    filas, origen = [], None
    for f in fpya:
        filas = est.read_detalle(f, lambda m: None)
        if filas:
            origen = os.path.basename(f)
            break
    with open(ESQUEMA, encoding='utf-8') as f:
        ddl = re.search(r'CREATE TABLE detalle_excel \(.*?\n\);', f.read(), re.S).group(0)
    db = sqlite3.connect(db_ruta, isolation_level=None, timeout=10)
    try:
        db.execute('begin immediate')
        db.execute(ddl)
        Escritor(db).detalle(filas)
        fila = db.execute("select valor from parametro where clave='ultimo_informe_carga'").fetchone()
        if fila:
            inf = json.loads(fila[0])
            inf['detalle'] = origen
            inf.setdefault('tablas', {})['detalle_excel'] = len(filas)
            db.execute("update parametro set valor=? where clave='ultimo_informe_carga'", (json.dumps(inf, ensure_ascii=False),))
        if origen:
            db.execute('insert into carga(archivo,hoja,tabla,filas) values(?,?,?,?)', (origen, 'detalle_excel', 'detalle_excel', len(filas)))
        db.execute('pragma user_version = 8')
        db.execute('commit')
    except Exception:
        if db.in_transaction:
            db.execute('rollback')
        raise
    finally:
        db.close()
    return {'respaldo': respaldo, 'detalle': origen, 'filas': len(filas)}


def aplicar_hojas(db_ruta, hojas, nombre_origen, h, avisos, t0=None):
    """Escribe `hojas` (lo que dan leer_hojas, el BI y el parquet de podas, o una versión guardada) en la base, en UNA transacción: borra las tablas de datos, las vuelve a escribir y corre
    los controles; si falla uno grave, deshace todo. `nombre_origen` y `h` (huella) quedan anotados en la tabla `carga`. Devuelve el informe con estado 'cargado' o 'fallo'."""
    t0 = t0 or time.time()
    if os.path.exists(db_ruta) and hay_trabajo(db_ruta):
        respaldar(db_ruta, 'antes_de_carga')  # escenarios y precios nunca se tocan, pero una copia cuesta poco (se guardan las últimas 5)
    db = abrir_base(db_ruta)
    esc = Escritor(db)
    try:
        db.execute('begin immediate')
        for t in TABLAS_DATOS:
            db.execute(f'delete from {t}')
        esc.escribir(hojas)
        controles = controles_datos.controlar(db, hojas, esc)
        ok = all(c_ok or not grave for _, c_ok, _, grave in controles)
        informe = _informe(db, hojas, nombre_origen, avisos, controles, h)
        if ok:
            for hoja, n in (('Programacion', len(hojas['P'])), ('Curva_Proyectada', len(hojas['C'])), ('Tiempos', len(hojas['T'])), ('Fechas_Siembra', len(hojas['S'])),
                            ('Matriz_Poda', len(hojas['M'])), ('Curvas en ejecución', len(hojas['E'])), ('Wish List', len(hojas['W']))):
                db.execute('insert into carga(archivo,hoja,tabla,filas) values(?,?,?,?)', (nombre_origen, hoja, hoja, n))
            for arch, hoja, n in ((hojas['bi'], 'cosecha', len(hojas['H'])), (hojas['podas'], 'podas', len(hojas['PR'])), (hojas['detalle_origen'], 'detalle_excel', len(hojas['D']))):
                if arch:
                    db.execute('insert into carga(archivo,hoja,tabla,filas) values(?,?,?,?)', (arch, hoja, hoja, n))
            db.execute("insert into carga(archivo,hoja,tabla,filas,huella) values(?,?,?,?,?)", (nombre_origen, '*', '*', sum(len(hojas[k]) for k in 'PCTSMEW'), h))
            db.execute("insert or replace into parametro(clave,valor) values('ultimo_informe_carga', ?)", (json.dumps(informe, ensure_ascii=False),))
            db.execute('commit')
        else:
            db.execute('rollback')
    except Exception:
        if db.in_transaction:
            db.execute('rollback')
        raise
    finally:
        db.close()
    informe.update(estado='cargado' if ok else 'fallo', ok=ok, segundos=round(time.time() - t0, 2))
    return informe


def actualizar(db_ruta, carpeta_archivos, xlsx=None, fpya=None, forzar=False, bi=None, podas=None):
    """Carga si algún archivo cambió. `fpya`: los Excel maestros donde buscar la matriz de poda (por defecto, los de la carpeta); `bi`: el .db del BI de cosecha y `podas`: el parquet de
    podas (sin ellos no se cargan el histórico ni la poda real). Devuelve el informe: {estado: 'omitido'|'cargado'|'fallo'|'sin_archivos'|'migrado' (solo se agregó detalle_excel a una base v7), ok, controles, avisos, tablas, kg, archivo, matriz, segundos}."""
    t0 = time.time()
    est, fpya_carpeta = encontrar_fuentes(carpeta_archivos)
    xlsx = xlsx or est
    fpya = fpya if fpya is not None else fpya_carpeta
    hay_xlsx = bool(xlsx) and os.path.exists(xlsx)
    h = huella([xlsx] + fpya + [f for f in (bi, podas) if f]) if hay_xlsx else None
    # Base v7 (sin detalle_excel): si no hay que recargar por otra razón (no hay estandarizado, o la huella es la misma), basta agregar la tabla; recargar vaciaría lo que hoy no se pueda releer (BI, parquet)
    if falta_detalle(db_ruta) and (not hay_xlsx or (not forzar and ultima_huella(db_ruta, cualquier_version=True) == h)):
        m = migrar_aditivo(db_ruta, fpya)
        avisos = [] if m['detalle'] else ['Sin detalle del Excel: detalle_excel se creó vacía (no hay un F-PYA.001 con la hoja «Histórico Cosecha» en archivos/).']
        return {'estado': 'migrado', 'ok': True, 'archivo': os.path.basename(xlsx) if hay_xlsx else None, 'avisos': avisos, 'segundos': round(time.time() - t0, 2), **m}
    if not hay_xlsx:
        return {'estado': 'sin_archivos', 'ok': False, 'avisos': [f'No encontré Presupuesto_Estandar_*.xlsx en {carpeta_archivos}.']}
    if not forzar and ultima_huella(db_ruta) == h:
        return {'estado': 'omitido', 'ok': True, 'archivo': os.path.basename(xlsx), 'huella': h, 'segundos': round(time.time() - t0, 2)}
    avisos = []
    versiones_bd.asegurar_version_actual(db_ruta)  # el «antes»: si no se puede guardar, la excepción detiene la carga y la base sigue como estaba
    hojas = leer_hojas(xlsx, fpya, avisos)
    hojas['H'], hojas['HP'], hojas['PR'], hojas['podas_descartadas'] = [], [], [], 0
    try:
        if bi:
            hojas['H'], hojas['HP'] = cosecha_bi.leer_bi(bi)
        if podas:
            hojas['PR'], hojas['podas_descartadas'] = cosecha_bi.leer_podas(podas)
    except ImportError:
        avisos.append('Falta pyarrow para leer el parquet de podas: poda_real queda vacía.')
    except Exception as e:  # un BI o un parquet dañado: no se carga nada (la base anterior sigue) y se dice cuál
        objetivo = bi if (isinstance(e, sqlite3.Error) and bi) else (podas or bi)
        malo = os.path.basename(objetivo) if objetivo else 'archivo histórico'
        return {'estado': 'fallo', 'ok': False, 'archivo': os.path.basename(xlsx), 'avisos': avisos, 'segundos': round(time.time() - t0, 2),
                'controles': [{'nombre': f'No se pudo leer {malo}', 'ok': False, 'detalle': f'{type(e).__name__}: {e}', 'grave': True}]}
    hojas['bi'], hojas['podas'] = (os.path.basename(f) if f else None for f in (bi, podas))
    versiones_bd.completar_historico(db_ruta, hojas, bi, podas, avisos)  # sin archivo nuevo, el histórico sale de la última versión: nunca se vacía
    avisos += [f'Sin {que}: {tabla} queda vacía.' for que, tabla, f in (('BI de cosecha (un .db con la tabla `cosecha` en la carpeta de bases o en datos/)', 'cosecha_semana', bi or hojas['H']),
                                                                        ('parquet de podas (*podas*.parquet en la carpeta de bases, en archivos/ o en datos/)', 'poda_real', podas or hojas['PR'])) if not f]
    informe = aplicar_hojas(db_ruta, hojas, os.path.basename(xlsx), h, avisos, t0)
    if informe['ok']:
        versiones_bd.guardar_automatica(db_ruta, hojas, f'Carga de {os.path.basename(xlsx)}')
    return informe


def _informe(db, hojas, xlsx, avisos, controles, h):
    q1 = lambda s: db.execute(s).fetchone()[0]
    return {
        'archivo': os.path.basename(xlsx), 'formato': hojas['formato'], 'matriz': hojas['matriz_origen'], 'detalle': hojas['detalle_origen'], 'bi': hojas['bi'], 'podas': hojas['podas'], 'huella': h,
        'tablas': {t: q1(f'select count(*) from {t}') for t in ('fundo', 'modulo', 'variedad', 'licenciatario', 'campania', 'bloque', 'bloque_campania', 'programacion_tramo', 'perfil', 'curva_perfil',
                                                                  'wish_list', 'wish_semana', 'curva_ejecucion', 'curva_ejecucion_semana', 'matriz_poda', 'detalle_excel', 'cosecha_semana', 'poda_real')},
        'kg': {c: round(k) for c, k in db.execute('select campania, kg from v_total_campania order by 1')},
        'historico_campanias': [c for (c,) in db.execute('select distinct bc.campania from cosecha_semana s join bloque_campania bc using(bc_id) order by 1')],
        'controles': [{'nombre': n, 'ok': ok, 'detalle': d, 'grave': g} for n, ok, d, g in controles],
        'avisos': list(avisos),
        'cargado': dt.datetime.now().isoformat(timespec='seconds'),
    }


def imprimir_informe(inf, db_ruta=None, out=print):
    """El informe en texto, como lo imprimía el prototipo (docs/herramientas/cargar_estandar_a_sqlite.py)."""
    if out is print and hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')  # los controles llevan «→» y «—»: la consola de Windows (cp1252) no los imprime
    out(f"Archivo: {inf.get('archivo')}\nFormato: {inf.get('formato')}" + (f"\nBase: {db_ruta} ({os.path.getsize(db_ruta) // 1024} KB)" if db_ruta and os.path.exists(db_ruta) else '') + '\n')
    out('Tablas:', inf['tablas'])
    out('Kg por campaña:', {c: f'{k:,}' for c, k in inf['kg'].items()})
    out('\nControles:')
    for c in inf['controles']:
        out(f'  [{"OK " if c["ok"] else ("FALLA" if c["grave"] else "AVISO")}] {c["nombre"]}' + (f' — {c["detalle"]}' if c['detalle'] else ''))
    if inf['avisos']:
        out('\nAvisos:')
        for x in inf['avisos']:
            out('  -', x)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--xlsx', default=None, help='presupuesto estandarizado (por defecto, el Presupuesto_Estandar_*.xlsx más reciente de archivos/)')
    ap.add_argument('--archivos', default=os.path.join(RAIZ, 'archivos'), help='carpeta de los archivos de origen')
    ap.add_argument('--bd', default=os.path.join(RAIZ, 'BD'), help='carpeta de las bases (donde buscar el BI de cosecha y el parquet de podas; también se busca en la carpeta de --db, datos/)')
    ap.add_argument('--db', default=os.path.join(RAIZ, 'datos', 'dashboard.db'))
    ap.add_argument('--forzar', action='store_true', help='cargar aunque ningún archivo haya cambiado')
    a = ap.parse_args(argv)
    bi, podas = encontrar_historicos(a.bd, a.archivos, os.path.dirname(os.path.abspath(a.db)))
    inf = actualizar(a.db, a.archivos, xlsx=a.xlsx, forzar=a.forzar, bi=bi, podas=podas)
    if inf['estado'] == 'omitido':
        print(f"Sin cambios en {inf['archivo']} (huella {inf['huella'][:12]}…): no se carga. Usa --forzar para cargar igual.")
        return 0
    if inf['estado'] == 'sin_archivos':
        print(inf['avisos'][0])
        return 1
    imprimir_informe(inf, a.db)
    print(f"\n{'Cargado' if inf['ok'] else 'NO SE CARGÓ (falló un control grave: la base anterior sigue igual)'} en {inf['segundos']} s.")
    return 0 if inf['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
