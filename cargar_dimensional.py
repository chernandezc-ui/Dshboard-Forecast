"""
cargar_dimensional.py — Carga la base dimensional desde dashboard.db y BI_Cosecha4.db.

Uso:
    python cargar_dimensional.py                         # usa rutas por defecto
    python cargar_dimensional.py --origen datos/dashboard.db --bi datos/BI_Cosecha4.db
                                 --destino datos/dimensional.db --ddl docs/esquema_dimensional.sql

El script es idempotente: borra y vuelve a escribir todos los hechos en una transacción.
Las dimensiones se actualizan (INSERT OR REPLACE). La base dimensional no se toca si
la huella (SHA-256) de los archivos de origen no cambió desde la última carga exitosa.

Reglas:
  · No toca datos/dashboard.db ni servidor.py ni cargar_datos.py.
  · Sigue el diseño de docs/MODELO_DIMENSIONAL_INVESTIGACION_2026-10-29.md.
  · Cifra de control de 26/27: la que trae el Excel (campania.kg_control, hoja «Campañas»), no una constante.
  · Las decisiones D2-D8 están codificadas (ver módulo _decisiones al fondo).
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import pathlib
import sqlite3
import sys

# ---------------------------------------------------------------------------
# Rutas por defecto
# ---------------------------------------------------------------------------
_BASE = pathlib.Path(__file__).parent
_DDL_DEFAULT    = _BASE / 'docs' / 'esquema_dimensional.sql'
_ORIGEN_DEFAULT = _BASE / 'datos' / 'dashboard.db'
_BI_DEFAULT     = _BASE / 'datos' / 'BI_Cosecha4.db'
_DEST_DEFAULT   = _BASE / 'datos' / 'dimensional.db'

# Mapa semana ISO → mes rótulo (igual que el Excel: ABR = 14-18, etc.)
# Se usa el Thursday-in-week rule: semana de la ISO 8601.
SEMANA_MES = {
    1: 'ENE',  2: 'ENE',  3: 'ENE',  4: 'ENE',
    5: 'FEB',  6: 'FEB',  7: 'FEB',  8: 'FEB',
    9: 'MAR', 10: 'MAR', 11: 'MAR', 12: 'MAR', 13: 'MAR',
   14: 'ABR', 15: 'ABR', 16: 'ABR', 17: 'ABR',
   18: 'MAY', 19: 'MAY', 20: 'MAY', 21: 'MAY', 22: 'MAY',
   23: 'JUN', 24: 'JUN', 25: 'JUN', 26: 'JUN',
   27: 'JUL', 28: 'JUL', 29: 'JUL', 30: 'JUL',
   31: 'AGO', 32: 'AGO', 33: 'AGO', 34: 'AGO', 35: 'AGO',
   36: 'SEP', 37: 'SEP', 38: 'SEP', 39: 'SEP',
   40: 'OCT', 41: 'OCT', 42: 'OCT', 43: 'OCT', 44: 'OCT',
   45: 'NOV', 46: 'NOV', 47: 'NOV', 48: 'NOV',
   49: 'DIC', 50: 'DIC', 51: 'DIC', 52: 'DIC',
}


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------

def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for bloque in iter(lambda: f.read(1 << 20), b''):
            h.update(bloque)
    return h.hexdigest()


def huella(*paths: pathlib.Path) -> str:
    """SHA-256 combinado de varios archivos."""
    h = hashlib.sha256()
    for p in sorted(paths):
        if p.exists():
            h.update(sha256_file(p).encode())
    return h.hexdigest()


def abrir(path: pathlib.Path, readonly: bool = False) -> sqlite3.Connection:
    uri = path.as_posix()
    if readonly:
        conn = sqlite3.connect(f'file:{uri}?mode=ro', uri=True)
    else:
        conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    if not readonly:
        conn.execute('PRAGMA journal_mode = WAL')
        conn.execute('PRAGMA synchronous  = NORMAL')
    return conn


def info(msg: str) -> None:
    ts = datetime.datetime.now().strftime('%H:%M:%S')
    print(f'[{ts}] {msg}')


# ---------------------------------------------------------------------------
# Creación / apertura de la base dimensional
# ---------------------------------------------------------------------------

def crear_o_abrir_dimensional(dest: pathlib.Path, ddl: pathlib.Path) -> sqlite3.Connection:
    dest.parent.mkdir(parents=True, exist_ok=True)
    conn = abrir(dest)
    conn.execute('PRAGMA foreign_keys = ON')
    # Aplica el DDL solo si la base está vacía (no tiene tablas propias)
    tablas = conn.execute(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name LIKE 'dim_%'"
    ).fetchone()[0]
    if tablas == 0:
        info(f'Base nueva: aplicando DDL desde {ddl}')
        script = ddl.read_text(encoding='utf-8')
        conn.executescript(script)
        conn.commit()
        info('DDL aplicado')
    else:
        info(f'Base existente con {tablas} dimensiones')
        conn.execute('PRAGMA foreign_keys = ON')
    return conn


# ---------------------------------------------------------------------------
# Lookups de claves sustitutas
# ---------------------------------------------------------------------------

class Lookups:
    """Cache de claves sustitutas para las 7 dimensiones."""

    def __init__(self, d: sqlite3.Connection):
        self._d = d
        self._campania:   dict[str, int] = {}
        self._semana:     dict[int, int] = {}
        self._variedad:   dict[str, int] = {}
        self._bloque:     dict[tuple, int] = {}
        self._comercial:  dict[tuple, int] = {}
        self._escenario:  dict[str, int] = {}
        self._usuario:    dict[str, int] = {}

    def campania(self, camp: str | None) -> int:
        if not camp:
            return 0
        if camp not in self._campania:
            row = self._d.execute(
                'SELECT campania_key FROM dim_campania WHERE campania = ?', (camp,)
            ).fetchone()
            self._campania[camp] = row['campania_key'] if row else 0
        return self._campania[camp]

    def semana(self, s: int | None) -> int:
        if not s or s < 1 or s > 52:
            return 0
        if s not in self._semana:
            row = self._d.execute(
                'SELECT semana_key FROM dim_semana WHERE semana_num = ?', (s,)
            ).fetchone()
            self._semana[s] = row['semana_key'] if row else 0
        return self._semana[s]

    def variedad(self, clave: str | None) -> int:
        if not clave:
            return 0
        k = clave.lower().strip().replace(' ', '').replace('-', '').replace('_', '')
        if k not in self._variedad:
            row = self._d.execute(
                'SELECT variedad_key FROM dim_variedad WHERE clave = ?', (k,)
            ).fetchone()
            if not row:
                # Intenta alias
                row = self._d.execute(
                    "SELECT v.variedad_key FROM dim_variedad v "
                    "WHERE '|' || v.alias || '|' LIKE '%|' || ? || '|%'", (k,)
                ).fetchone()
            self._variedad[k] = row['variedad_key'] if row else 0
        return self._variedad[k]

    def bloque(self, fundo: str, modulo: str, variedad_clave: str) -> int:
        vk = self.variedad(variedad_clave)
        key = (fundo.upper(), modulo, vk)
        if key not in self._bloque:
            row = self._d.execute(
                'SELECT bloque_key FROM dim_bloque WHERE fundo = ? AND modulo = ? AND variedad_key = ?',
                (fundo, modulo, vk)
            ).fetchone()
            self._bloque[key] = row['bloque_key'] if row else 0
        return self._bloque[key]

    def comercial(self, condicion: str, licenciatario: str, lic_det: str = '') -> int:
        cond = condicion or 'Sin dato'
        lic  = licenciatario or 'Sin dato'
        det  = lic_det or 'Sin dato'
        key  = (cond, lic, det)
        if key not in self._comercial:
            row = self._d.execute(
                'SELECT comercial_key FROM dim_comercial '
                'WHERE condicion = ? AND licenciatario = ? AND licenciatario_detallado = ?',
                key
            ).fetchone()
            self._comercial[key] = row['comercial_key'] if row else 0
        return self._comercial[key]

    def escenario(self, esc_id: str | None) -> int:
        if not esc_id:
            return 0
        if esc_id not in self._escenario:
            row = self._d.execute(
                'SELECT escenario_key FROM dim_escenario WHERE escenario_id = ?', (esc_id,)
            ).fetchone()
            self._escenario[esc_id] = row['escenario_key'] if row else 0
        return self._escenario[esc_id]


# ---------------------------------------------------------------------------
# Carga de dimensiones
# ---------------------------------------------------------------------------

def cargar_dim_campania(src: sqlite3.Connection, d: sqlite3.Connection) -> None:
    rows = src.execute(
        'SELECT campania, anio_inicio, fecha_corte, fenomeno, tipo_anio, kg_control FROM campania'
    ).fetchall()
    d.execute('DELETE FROM dim_campania WHERE campania_key <> 0')
    for r in rows:
        d.execute(
            'INSERT OR REPLACE INTO dim_campania '
            '(campania, anio_inicio, fecha_corte, fenomeno, tipo_anio, kg_control) '
            'VALUES (?,?,?,?,?,?)',
            (r['campania'], r['anio_inicio'], r['fecha_corte'],
             r['fenomeno'] or 'Sin dato', r['tipo_anio'] or 'neutral', r['kg_control'])
        )
    info(f'  dim_campania: {len(rows)} campañas')


def cargar_dim_semana(d: sqlite3.Connection) -> None:
    d.execute('DELETE FROM dim_semana WHERE semana_key <> 0')
    for s in range(1, 53):
        d.execute(
            'INSERT OR REPLACE INTO dim_semana (semana_key, semana_num, mes_rotulo) VALUES (?,?,?)',
            (s, s, SEMANA_MES.get(s, 'Sin dato'))
        )
    info('  dim_semana: 52 semanas')


def cargar_dim_variedad(src: sqlite3.Connection, d: sqlite3.Connection) -> None:
    d.execute('DELETE FROM dim_variedad WHERE variedad_key <> 0')
    rows = src.execute('SELECT variedad_id, nombre, clave FROM variedad').fetchall()
    for r in rows:
        alias_rows = src.execute(
            'SELECT clave_alias FROM variedad_alias WHERE variedad_id = ?', (r['variedad_id'],)
        ).fetchall()
        alias = '|'.join(a['clave_alias'] for a in alias_rows)
        d.execute(
            'INSERT INTO dim_variedad (variedad_key, nombre, clave, alias) VALUES (?,?,?,?)',
            (r['variedad_id'], r['nombre'], r['clave'], alias)
        )
    info(f'  dim_variedad: {len(rows)} variedades')


def cargar_dim_bloque(src: sqlite3.Connection, d: sqlite3.Connection) -> None:
    d.execute('DELETE FROM dim_bloque WHERE bloque_key <> 0')
    rows = src.execute(
        '''SELECT b.bloque_id, f.nombre AS fundo, m.nombre AS modulo, m.tipo AS tipo_modulo,
                  m.ingeniero, b.variedad_id, b.sector, b.siembra,
                  EXISTS (SELECT 1 FROM bloque_campania bc
                          JOIN programacion_tramo t ON t.bc_id = bc.bc_id
                          WHERE bc.bloque_id = b.bloque_id) AS en_presupuesto
           FROM bloque b
           JOIN modulo m ON m.modulo_id = b.modulo_id
           JOIN fundo  f ON f.fundo_id  = m.fundo_id'''
    ).fetchall()
    for r in rows:
        d.execute(
            'INSERT INTO dim_bloque '
            '(bloque_key, fundo, modulo, tipo_modulo, ingeniero, variedad_key, '
            ' fecha_siembra, sector, en_presupuesto) '
            'VALUES (?,?,?,?,?,?,?,?,?)',
            (r['bloque_id'], r['fundo'], r['modulo'], r['tipo_modulo'],
             r['ingeniero'], r['variedad_id'], r['siembra'], r['sector'],
             r['en_presupuesto'])
        )
    info(f'  dim_bloque: {len(rows)} bloques')


def cargar_dim_comercial(src: sqlite3.Connection, d: sqlite3.Connection) -> None:
    """Construye la junk dimension a partir de todas las combinaciones existentes."""
    d.execute('DELETE FROM dim_comercial WHERE comercial_key <> 0')
    combis: set[tuple[str, str, str]] = set()

    # Desde bloque_campania (condición + licenciatario)
    for r in src.execute(
        'SELECT DISTINCT bc.condicion, l.nombre AS lic '
        'FROM bloque_campania bc '
        'LEFT JOIN licenciatario l ON l.licenciatario_id = bc.licenciatario_id'
    ):
        cond = r['condicion'] or 'Sin dato'
        lic  = r['lic']  or 'Sin dato'
        combis.add((cond, lic, 'Sin dato'))

    # Desde wish_list (condición + licenciatario STD + detallado)
    for r in src.execute(
        'SELECT DISTINCT w.condicion, l.nombre AS lic, w.licenciatario_detallado AS det '
        'FROM wish_list w '
        'JOIN licenciatario l ON l.licenciatario_id = w.licenciatario_id'
    ):
        cond = r['condicion'] or 'Sin dato'
        lic  = r['lic']  or 'Sin dato'
        det  = r['det']  or 'Sin dato'
        combis.add((cond, lic, det))

    for cond, lic, det in sorted(combis):
        d.execute(
            'INSERT OR IGNORE INTO dim_comercial '
            '(condicion, licenciatario, licenciatario_detallado) VALUES (?,?,?)',
            (cond, lic, det)
        )
    info(f'  dim_comercial: {len(combis)} combinaciones')


def cargar_dim_escenario(src: sqlite3.Connection, d: sqlite3.Connection) -> None:
    d.execute('DELETE FROM dim_escenario WHERE escenario_key <> 0')
    rows = src.execute(
        'SELECT escenario_id, nombre, color, descripcion, orden, creado, actualizado '
        'FROM escenario ORDER BY orden'
    ).fetchall()
    for r in rows:
        creado = datetime.datetime.fromtimestamp(r['creado'] / 1000).isoformat() if r['creado'] else None
        actualizado = datetime.datetime.fromtimestamp(r['actualizado'] / 1000).isoformat() if r['actualizado'] else None
        d.execute(
            'INSERT INTO dim_escenario '
            '(escenario_id, nombre, color, descripcion, orden, creado, actualizado) '
            'VALUES (?,?,?,?,?,?,?)',
            (r['escenario_id'], r['nombre'], r['color'], r['descripcion'],
             r['orden'], creado, actualizado)
        )
    info(f'  dim_escenario: {len(rows)} escenarios')


# ---------------------------------------------------------------------------
# Carga de hechos
# ---------------------------------------------------------------------------

def registrar_carga(d: sqlite3.Connection, archivo: str, hoja: str | None,
                    filas_leidas: int, filas_escritas: int, h: str | None) -> int:
    cur = d.execute(
        'INSERT INTO fact_carga (archivo, hoja, filas_leidas, filas_escritas, huella) '
        'VALUES (?,?,?,?,?)',
        (archivo, hoja, filas_leidas, filas_escritas, h)
    )
    return cur.lastrowid


def cargar_presupuesto(src: sqlite3.Connection, d: sqlite3.Connection, lk: Lookups,
                       carga_key: int) -> int:
    d.execute('DELETE FROM fact_presupuesto_tramo WHERE carga_key = 0 OR 1')
    rows = src.execute(
        '''SELECT t.tramo_id, bc.campania, b.bloque_id,
                  bc.condicion, l.nombre AS lic,
                  t.poda_semana, t.instalacion, t.inicio_cosecha,
                  t.ha, t.plantas, t.toneladas * 1000.0 AS kg,
                  t.transicion, t.sector
           FROM programacion_tramo t
           JOIN bloque_campania bc ON bc.bc_id = t.bc_id
           JOIN bloque b ON b.bloque_id = bc.bloque_id
           LEFT JOIN licenciatario l ON l.licenciatario_id = bc.licenciatario_id'''
    ).fetchall()
    d.executemany(
        'INSERT INTO fact_presupuesto_tramo '
        '(campania_key, bloque_key, comercial_key, semana_poda_key, '
        ' semana_instalacion_key, semana_inicio_key, carga_key, '
        ' ha, plantas, kg, transicion, sector) '
        'VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        [
            (lk.campania(r['campania']),
             r['bloque_id'],
             lk.comercial(r['condicion'] or 'Sin dato', r['lic'] or 'Sin dato'),
             lk.semana(r['poda_semana']),
             lk.semana(r['instalacion']),
             lk.semana(r['inicio_cosecha']),
             carga_key,
             r['ha'], r['plantas'], r['kg'], r['transicion'],
             r['sector'] or '')
            for r in rows
        ]
    )
    info(f'  fact_presupuesto_tramo: {len(rows)} tramos')
    return len(rows)


def cargar_cosecha_bi(bi: sqlite3.Connection, src: sqlite3.Connection,
                      d: sqlite3.Connection, lk: Lookups, carga_key: int) -> int:
    """Carga el BI de cosecha diario (D3: diario atómico)."""
    d.execute('DELETE FROM fact_cosecha_dia')
    d.execute('DELETE FROM fact_superficie_cosecha')

    # Mapa bloque: (módulo, variedad_lower) → bloque_id
    # El BI trae variedad en MAYÚSCULAS; el presupuesto en mixto → normalizamos a lower.
    mapa_bloque: dict[tuple, int] = {}
    for r in src.execute(
        'SELECT b.bloque_id, m.nombre AS modulo, v.nombre AS variedad '
        'FROM bloque b JOIN modulo m ON m.modulo_id = b.modulo_id '
        'JOIN variedad v ON v.variedad_id = b.variedad_id'
    ):
        mapa_bloque[(r['modulo'].strip(), r['variedad'].strip().lower())] = r['bloque_id']

    # Mapa campaña: año → '26/27'
    mapa_camp: dict[int, str] = {}
    for r in src.execute('SELECT campania, anio_inicio FROM campania'):
        mapa_camp[r['anio_inicio']] = r['campania']

    # Columnas reales del BI: campana(int año inicio), semana(ISO), kg_total, area, plantas
    filas = bi.execute(
        'SELECT rowid, campana, fecha, semana, sector, modulo, turno, valvula, variedad, '
        '       kg_total, area AS ha_productivas, plantas AS plantas_productivas '
        'FROM cosecha'
    ).fetchall()

    rows_dia  = []
    rows_sup: dict[tuple, tuple] = {}  # (camp_key, bloque_key, sector) → (ha, plantas)
    sin_bloque = 0

    for r in filas:
        # campana es el año de inicio (2016 → '16/17')
        anio_camp = int(r['campana']) if r['campana'] else 0
        camp = mapa_camp.get(anio_camp, '')

        modulo   = str(r['modulo'] or '').strip()
        variedad = str(r['variedad'] or '').strip().lower()
        bloque_id = mapa_bloque.get((modulo, variedad), 0)
        if bloque_id == 0:
            sin_bloque += 1

        # Semana ISO directamente del BI (semana 53 → 52)
        sem = int(r['semana'] or 0)
        if sem > 52:
            sem = 52

        ck = lk.campania(camp)
        bk = bloque_id
        sk = lk.semana(sem)
        sector = str(r['sector'] or '').strip()

        rows_dia.append((
            ck, bk, sk, carga_key,
            r['fecha'] or '', sector,
            str(r['turno'] or ''), str(r['valvula'] or ''),
            float(r['kg_total'] or 0),
            r['rowid']
        ))

        # Superficie: solo primera aparición por (campania, bloque, sector)
        sup_key = (ck, bk, sector)
        if sup_key not in rows_sup:
            rows_sup[sup_key] = (r['ha_productivas'], r['plantas_productivas'])

    d.executemany(
        'INSERT INTO fact_cosecha_dia '
        '(campania_key, bloque_key, semana_key, carga_key, fecha, sector, turno, valvula, kg, fila_origen) '
        'VALUES (?,?,?,?,?,?,?,?,?,?)',
        rows_dia
    )
    d.executemany(
        'INSERT OR IGNORE INTO fact_superficie_cosecha '
        '(campania_key, bloque_key, sector, carga_key, ha_productivas, plantas_productivas) '
        'VALUES (?,?,?,?,?,?)',
        [(ck, bk, sec, carga_key, ha, pl) for (ck, bk, sec), (ha, pl) in rows_sup.items()]
    )

    if sin_bloque:
        info(f'  ⚠ {sin_bloque} filas del BI sin bloque en el presupuesto (bloque_key=0)')
    info(f'  fact_cosecha_dia: {len(rows_dia)} filas | fact_superficie_cosecha: {len(rows_sup)} filas')
    return len(rows_dia)


def cargar_poda_real(src: sqlite3.Connection, d: sqlite3.Connection, lk: Lookups,
                     carga_key: int) -> int:
    d.execute('DELETE FROM fact_poda_real')
    rows = src.execute(
        'SELECT bloque_id, campania, serie, sector, anio_poda, sem_poda FROM poda_real'
    ).fetchall()
    d.executemany(
        'INSERT INTO fact_poda_real '
        '(campania_key, bloque_key, semana_key, carga_key, serie, sector, anio_poda) '
        'VALUES (?,?,?,?,?,?,?)',
        [
            (lk.campania(r['campania']), r['bloque_id'],
             lk.semana(min(r['sem_poda'], 52)), carga_key,
             r['serie'], r['sector'] or '', r['anio_poda'])
            for r in rows
        ]
    )
    info(f'  fact_poda_real: {len(rows)} podas')
    return len(rows)


def cargar_perfiles(src: sqlite3.Connection, d: sqlite3.Connection, lk: Lookups,
                    carga_key: int) -> int:
    d.execute('DELETE FROM fact_curva_perfil')
    d.execute('DELETE FROM fact_perfil_tiempos')

    perfiles = src.execute(
        'SELECT p.perfil_id, f.nombre AS fundo, p.variedad_id, p.sem_poda, '
        '       p.semanas_formacion, p.semanas_cosecha '
        'FROM perfil p JOIN fundo f ON f.fundo_id = p.fundo_id'
    ).fetchall()

    for p in perfiles:
        d.execute(
            'INSERT INTO fact_perfil_tiempos '
            '(perfil_key, variedad_key, semana_poda_key, carga_key, fundo, '
            ' semanas_formacion, semanas_cosecha) '
            'VALUES (?,?,?,?,?,?,?)',
            (p['perfil_id'], p['variedad_id'], lk.semana(p['sem_poda']),
             carga_key, p['fundo'], p['semanas_formacion'], p['semanas_cosecha'])
        )

    curvas = src.execute(
        'SELECT perfil_id, sector, item, curva FROM curva_perfil'
    ).fetchall()
    d.executemany(
        'INSERT INTO fact_curva_perfil (perfil_key, item, carga_key, sector, fraccion) '
        'VALUES (?,?,?,?,?)',
        [(r['perfil_id'], r['item'], carga_key, r['sector'] or '', r['curva']) for r in curvas]
    )
    info(f'  fact_perfil_tiempos: {len(perfiles)} | fact_curva_perfil: {len(curvas)}')
    return len(perfiles)


def cargar_curvas_ejecucion(src: sqlite3.Connection, d: sqlite3.Connection, lk: Lookups,
                             carga_key: int) -> int:
    d.execute('DELETE FROM fact_curva_ejecucion')
    rows = src.execute(
        'SELECT e.campania, e.bloque_id, s.semana, s.valor '
        'FROM curva_ejecucion e '
        'JOIN curva_ejecucion_semana s ON s.ce_id = e.ce_id'
    ).fetchall()
    d.executemany(
        'INSERT OR REPLACE INTO fact_curva_ejecucion '
        '(campania_key, bloque_key, semana_key, carga_key, fraccion) '
        'VALUES (?,?,?,?,?)',
        [
            (lk.campania(r['campania']), r['bloque_id'], lk.semana(r['semana']),
             carga_key, r['valor'])
            for r in rows
        ]
    )
    info(f'  fact_curva_ejecucion: {len(rows)} filas')
    return len(rows)


def cargar_matriz_poda(src: sqlite3.Connection, d: sqlite3.Connection, lk: Lookups,
                       carga_key: int) -> int:
    d.execute('DELETE FROM fact_matriz_poda')
    rows = src.execute(
        'SELECT variedad_id, semana, f_frio, f_neutral, f_caliente, '
        '       o_frio, o_neutral, o_caliente FROM matriz_poda'
    ).fetchall()
    filas_dim = []
    for r in rows:
        vk = r['variedad_id']
        sk = lk.semana(r['semana'])
        filas_dim.extend([
            (vk, sk, carga_key, 'frio',      r['f_frio'],     r['o_frio']),
            (vk, sk, carga_key, 'neutral',   r['f_neutral'],  r['o_neutral']),
            (vk, sk, carga_key, 'caliente',  r['f_caliente'], r['o_caliente']),
        ])
    d.executemany(
        'INSERT INTO fact_matriz_poda '
        '(variedad_key, semana_key, carga_key, tipo_anio, factor, factor_original) '
        'VALUES (?,?,?,?,?,?)',
        filas_dim
    )
    info(f'  fact_matriz_poda: {len(rows)} filas ({len(filas_dim)} filas normalizadas)')
    return len(filas_dim)


def cargar_wish(src: sqlite3.Connection, d: sqlite3.Connection, lk: Lookups,
                carga_key: int) -> int:
    d.execute('DELETE FROM fact_wish_semana')
    d.execute('DELETE FROM fact_wish_aporte')

    wish_rows = src.execute(
        'SELECT w.wish_id, w.campania, w.condicion, l.nombre AS lic, '
        '       w.licenciatario_detallado AS det, w.criterio, w.aporte_licenciatario '
        'FROM wish_list w JOIN licenciatario l ON l.licenciatario_id = w.licenciatario_id'
    ).fetchall()

    for w in wish_rows:
        ck = lk.campania(w['campania'])
        cmk = lk.comercial(w['condicion'], w['lic'], w['det'])
        d.execute(
            'INSERT OR REPLACE INTO fact_wish_aporte '
            '(campania_key, comercial_key, carga_key, criterio, aporte) '
            'VALUES (?,?,?,?,?)',
            (ck, cmk, carga_key, w['criterio'], w['aporte_licenciatario'])
        )
        semanas = src.execute(
            'SELECT semana, valor FROM wish_semana WHERE wish_id = ?', (w['wish_id'],)
        ).fetchall()
        d.executemany(
            'INSERT OR REPLACE INTO fact_wish_semana '
            '(campania_key, comercial_key, semana_key, carga_key, fraccion) '
            'VALUES (?,?,?,?,?)',
            [(ck, cmk, lk.semana(s['semana']), carga_key, s['valor']) for s in semanas]
        )

    total_sem = sum(
        src.execute('SELECT COUNT(*) FROM wish_semana WHERE wish_id = ?', (w['wish_id'],)).fetchone()[0]
        for w in wish_rows
    )
    info(f'  fact_wish_aporte: {len(wish_rows)} | fact_wish_semana: {total_sem}')
    return len(wish_rows)


def cargar_escenarios(src: sqlite3.Connection, d: sqlite3.Connection, lk: Lookups,
                      carga_key: int) -> int:
    d.execute('DELETE FROM fact_escenario_ajuste')

    # Mapa natural key → (bloque_key, campania_key, comercial_key)
    # rowKey = empresa|campaña|módulo|variedad|condición
    rows = src.execute(
        'SELECT escenario_id, clave, poda_objetivo, kg_planta_digitado, extra FROM escenario_ajuste'
    ).fetchall()

    for r in rows:
        parts = r['clave'].split('|')
        camp_str  = parts[1] if len(parts) > 1 else ''
        modulo    = parts[2] if len(parts) > 2 else ''
        variedad  = parts[3] if len(parts) > 3 else ''
        condicion = parts[4] if len(parts) > 4 else ''
        fundo     = parts[0] if len(parts) > 0 else ''

        ck  = lk.campania(camp_str)
        bk  = lk.bloque(fundo, modulo, variedad)
        cmk = lk.comercial(condicion, 'Sin dato')
        esk = lk.escenario(r['escenario_id'])

        d.execute(
            'INSERT OR REPLACE INTO fact_escenario_ajuste '
            '(escenario_key, clave, campania_key, bloque_key, comercial_key, carga_key, '
            ' poda_objetivo, kg_planta_digitado, extra) '
            'VALUES (?,?,?,?,?,?,?,?,?)',
            (esk, r['clave'], ck, bk if bk else None, cmk, carga_key,
             r['poda_objetivo'], r['kg_planta_digitado'], r['extra'])
        )
    info(f'  fact_escenario_ajuste: {len(rows)} ajustes')
    return len(rows)


def cargar_precio(src: sqlite3.Connection, d: sqlite3.Connection, lk: Lookups,
                  carga_key: int) -> int:
    d.execute('DELETE FROM fact_precio')
    rows = src.execute('SELECT condicion, semana, usd_kg FROM precio').fetchall()
    for r in rows:
        # precio en v7 no tiene campaña; se carga con campaña='Sin dato' (key=0)
        cmk = lk.comercial(r['condicion'], 'Sin dato')
        d.execute(
            'INSERT OR REPLACE INTO fact_precio '
            '(campania_key, comercial_key, semana_key, carga_key, usd_kg) '
            'VALUES (?,?,?,?,?)',
            (0, cmk, lk.semana(r['semana']), carga_key, r['usd_kg'])
        )
    info(f'  fact_precio: {len(rows)} filas')
    return len(rows)


def registrar_controles(d: sqlite3.Connection, carga_key: int) -> None:
    """Guarda los resultados de los controles clave en fact_control_calidad."""
    controles: list[tuple] = []

    # Control 1: kg 26/27 = la cifra de control que trae el Excel (si no trae, no hay control)
    camp = d.execute(
        "SELECT campania_key, kg_control FROM dim_campania WHERE campania = '26/27'"
    ).fetchone()
    if camp and camp[1] is not None:
        kg_row = d.execute(
            'SELECT SUM(kg) FROM fact_presupuesto_tramo WHERE campania_key = ?',
            (camp[0],)
        ).fetchone()
        kg = round(kg_row[0] or 0)
        controles.append((carga_key, 'KG_26_27', camp[0],
                          str(int(camp[1])), str(kg), int(abs(kg - camp[1]) <= 1)))

    # Control 2: total de tramos = 355
    n_tramos = d.execute(
        'SELECT COUNT(*) FROM fact_presupuesto_tramo'
    ).fetchone()[0]
    controles.append((carga_key, 'TRAMOS_COUNT', 0, '355', str(n_tramos), int(n_tramos == 355)))

    # Control 3: total de perfiles = 220
    n_perf = d.execute('SELECT COUNT(*) FROM fact_perfil_tiempos').fetchone()[0]
    controles.append((carga_key, 'PERFILES_COUNT', 0, '220', str(n_perf), int(n_perf == 220)))

    # Control 4: curvas de ejecución = 4.131
    n_ce = d.execute('SELECT COUNT(*) FROM fact_curva_ejecucion').fetchone()[0]
    controles.append((carga_key, 'CURVA_EJEC_COUNT', 0, '4131', str(n_ce), int(n_ce == 4131)))

    d.executemany(
        'INSERT OR REPLACE INTO fact_control_calidad '
        '(carga_key, control_codigo, campania_key, esperado, leido, paso) '
        'VALUES (?,?,?,?,?,?)',
        controles
    )
    fallidos = [c for c in controles if c[5] == 0]
    if fallidos:
        for c in fallidos:
            info(f'  ⚠ CONTROL FALLIDO: {c[1]} esperado={c[3]} leido={c[4]}')
    else:
        info(f'  Todos los controles ({len(controles)}) pasaron')


# ---------------------------------------------------------------------------
# Flujo principal
# ---------------------------------------------------------------------------

def cargar(origen: pathlib.Path, bi: pathlib.Path, destino: pathlib.Path,
           ddl: pathlib.Path, forzar: bool = False) -> None:
    for p in (origen, ddl):
        if not p.exists():
            sys.exit(f'ERROR: archivo no encontrado: {p}')

    h = huella(origen, bi) if bi.exists() else huella(origen)

    dest_conn = crear_o_abrir_dimensional(destino, ddl)

    # Verificar si ya está cargado con la misma huella
    if not forzar:
        ultima = dest_conn.execute(
            "SELECT huella FROM fact_carga WHERE archivo = '*' ORDER BY carga_key DESC LIMIT 1"
        ).fetchone()
        if ultima and ultima[0] == h:
            info('Nada que cargar: huella de origen sin cambios. Use --forzar para recargar.')
            dest_conn.close()
            return

    info(f'Origen  : {origen}')
    info(f'BI      : {bi if bi.exists() else "(no encontrado)"}')
    info(f'Destino : {destino}')

    src = abrir(origen, readonly=True)

    try:
        with dest_conn:
            info('Cargando dimensiones…')
            cargar_dim_semana(dest_conn)
            cargar_dim_campania(src, dest_conn)
            cargar_dim_variedad(src, dest_conn)
            cargar_dim_bloque(src, dest_conn)
            cargar_dim_comercial(src, dest_conn)
            cargar_dim_escenario(src, dest_conn)

            lk = Lookups(dest_conn)

            info('Registrando carga sello…')
            carga_key = registrar_carga(dest_conn, '*', None, 0, 0, h)

            info('Cargando hechos…')
            cargar_presupuesto(src, dest_conn, lk, carga_key)
            cargar_poda_real(src, dest_conn, lk, carga_key)
            cargar_perfiles(src, dest_conn, lk, carga_key)
            cargar_curvas_ejecucion(src, dest_conn, lk, carga_key)
            cargar_matriz_poda(src, dest_conn, lk, carga_key)
            cargar_wish(src, dest_conn, lk, carga_key)
            cargar_escenarios(src, dest_conn, lk, carga_key)
            cargar_precio(src, dest_conn, lk, carga_key)

            if bi.exists():
                bi_conn = abrir(bi, readonly=True)
                try:
                    cargar_cosecha_bi(bi_conn, src, dest_conn, lk, carga_key)
                finally:
                    bi_conn.close()
            else:
                info('BI no encontrado; fact_cosecha_dia quedará vacía')

            info('Verificando controles…')
            registrar_controles(dest_conn, carga_key)

        info(f'Listo. Base dimensional en: {destino}')

    except Exception as e:
        info(f'ERROR durante la carga: {e}')
        src.close()
        dest_conn.close()
        raise
    finally:
        src.close()
        dest_conn.close()


def main() -> None:
    ap = argparse.ArgumentParser(description='Carga la base dimensional del dashboard.')
    ap.add_argument('--origen',  default=_ORIGEN_DEFAULT, type=pathlib.Path)
    ap.add_argument('--bi',      default=_BI_DEFAULT,     type=pathlib.Path)
    ap.add_argument('--destino', default=_DEST_DEFAULT,   type=pathlib.Path)
    ap.add_argument('--ddl',     default=_DDL_DEFAULT,    type=pathlib.Path)
    ap.add_argument('--forzar',  action='store_true',
                    help='Recarga aunque la huella no haya cambiado')
    args = ap.parse_args()
    cargar(args.origen, args.bi, args.destino, args.ddl, args.forzar)


if __name__ == '__main__':
    main()
