"""
test_dimensional.py — Verifica que la base dimensional cumpla las restricciones de diseño.

Uso:
    python docs/herramientas/test_dimensional.py
    python docs/herramientas/test_dimensional.py --dim datos/dimensional.db

Salida:
    OK / FAIL por prueba. Código de salida 0 si todo pasa, 1 si alguna falla.
"""

from __future__ import annotations

import argparse
import pathlib
import sqlite3
import sys

_BASE = pathlib.Path(__file__).parent.parent.parent
_DIM_DEFAULT = _BASE / 'datos' / 'dimensional.db'

TOLERANCIA_KG   = 1.0   # ±1 kg aceptable por redondeos


# ---------------------------------------------------------------------------
# Infraestructura
# ---------------------------------------------------------------------------

_resultados: list[tuple[str, bool, str]] = []


def prueba(nombre: str, cond: bool, detalle: str = '') -> bool:
    _resultados.append((nombre, cond, detalle))
    estado = 'OK  ' if cond else 'FAIL'
    suf = f'  ({detalle})' if detalle else ''
    print(f'  [{estado}] {nombre}{suf}')
    return cond


def conn_dim(path: pathlib.Path) -> sqlite3.Connection:
    if not path.exists():
        sys.exit(f'ERROR: base dimensional no encontrada en {path}\n'
                 '       Ejecuta cargar_dimensional.py primero.')
    c = sqlite3.connect(str(path))
    c.row_factory = sqlite3.Row
    c.execute('PRAGMA foreign_keys = ON')
    return c


# ---------------------------------------------------------------------------
# Bloque 1: estructura mínima
# ---------------------------------------------------------------------------

def test_estructura(d: sqlite3.Connection) -> None:
    print('\n── Bloque 1: estructura ──')
    dims   = [r[0] for r in d.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'dim_%'")]
    hechos = [r[0] for r in d.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'fact_%'")]

    esperadas_dim  = {'dim_campania','dim_semana','dim_variedad','dim_bloque',
                      'dim_comercial','dim_escenario','dim_usuario'}
    esperados_fact = {'fact_presupuesto_tramo','fact_cosecha_dia','fact_superficie_cosecha',
                      'fact_poda_real','fact_perfil_tiempos','fact_curva_perfil',
                      'fact_curva_ejecucion','fact_matriz_poda','fact_wish_semana',
                      'fact_wish_aporte','fact_precio','fact_escenario_ajuste',
                      'fact_curva_propia_punto','fact_evento_uso','fact_carga',
                      'fact_control_calidad'}

    prueba('7 dimensiones presentes', set(dims) >= esperadas_dim,
           f'faltan: {esperadas_dim - set(dims)}')
    prueba('16 hechos presentes', set(hechos) >= esperados_fact,
           f'faltan: {esperados_fact - set(hechos)}')


# ---------------------------------------------------------------------------
# Bloque 2: miembros «Sin dato»
# ---------------------------------------------------------------------------

def test_sin_dato(d: sqlite3.Connection) -> None:
    print('\n── Bloque 2: miembros "Sin dato" (clave 0) ──')
    for tabla in ('dim_campania','dim_semana','dim_variedad','dim_bloque',
                  'dim_comercial','dim_escenario','dim_usuario'):
        pk_col = tabla.replace('dim_', '') + '_key'
        row = d.execute(f'SELECT * FROM {tabla} WHERE {pk_col} = 0').fetchone()
        prueba(f'{tabla} tiene key=0', row is not None)


# ---------------------------------------------------------------------------
# Bloque 3: volúmenes mínimos
# ---------------------------------------------------------------------------

def test_volumenes(d: sqlite3.Connection) -> None:
    print('\n── Bloque 3: volúmenes mínimos ──')

    def n(tabla: str) -> int:
        return d.execute(f'SELECT COUNT(*) FROM {tabla}').fetchone()[0]

    prueba('dim_campania ≥ 9',     n('dim_campania')       >= 9)
    prueba('dim_semana = 53',      n('dim_semana')          == 53,   # 52 + 0
           f'encontrado: {n("dim_semana")}')
    prueba('dim_variedad ≥ 70',    n('dim_variedad')        >= 70)
    prueba('dim_bloque ≥ 150',     n('dim_bloque')          >= 150)

    prueba('fact_presupuesto ≥ 300', n('fact_presupuesto_tramo') >= 300,
           f'{n("fact_presupuesto_tramo")} tramos')
    prueba('fact_perfil_tiempos ≥ 200', n('fact_perfil_tiempos') >= 200,
           f'{n("fact_perfil_tiempos")} perfiles')
    prueba('fact_curva_perfil ≥ 6000', n('fact_curva_perfil') >= 6000,
           f'{n("fact_curva_perfil")} puntos de curva')
    prueba('fact_curva_ejecucion ≥ 4000', n('fact_curva_ejecucion') >= 4000,
           f'{n("fact_curva_ejecucion")} puntos de ejecución')
    prueba('fact_wish_semana ≥ 4000', n('fact_wish_semana') >= 4000,
           f'{n("fact_wish_semana")} semanas Wish')
    prueba('fact_poda_real ≥ 250', n('fact_poda_real') >= 250,
           f'{n("fact_poda_real")} podas')

    # Matriz poda: 300 var×semana × 3 tipos = 900
    n_mat = n('fact_matriz_poda')
    prueba('fact_matriz_poda = 900', n_mat == 900,
           f'encontrado: {n_mat}')


# ---------------------------------------------------------------------------
# Bloque 4: cifras de control del negocio
# ---------------------------------------------------------------------------

def test_cifras_negocio(d: sqlite3.Connection) -> None:
    print('\n── Bloque 4: cifras de negocio ──')

    camp_key = d.execute(
        "SELECT campania_key, kg_control FROM dim_campania WHERE campania = '26/27'"
    ).fetchone()
    if not camp_key:
        prueba('dim_campania tiene 26/27', False, 'campaña no encontrada')
        return

    kg_row = d.execute(
        'SELECT SUM(kg) FROM fact_presupuesto_tramo WHERE campania_key = ?',
        (camp_key[0],)
    ).fetchone()
    kg = round(kg_row[0] or 0, 0)
    control = camp_key[1]  # la cifra de control viene del Excel (campania.kg_control)
    prueba('KG 26/27 = cifra de control del Excel',
           control is not None and abs(kg - control) <= TOLERANCIA_KG,
           f'leído: {int(kg):,}, control: {control}')

    # 38 bloques únicos en 26/27 (66 en total entre todas las campañas)
    n_bloques = d.execute(
        'SELECT COUNT(DISTINCT bloque_key) FROM fact_presupuesto_tramo WHERE campania_key = ?',
        (camp_key[0],)
    ).fetchone()[0]
    prueba('38 bloques en 26/27', n_bloques == 38, f'leído: {n_bloques}')

    # 66 bloques únicos en todas las campañas
    n_bloques_tot = d.execute(
        'SELECT COUNT(DISTINCT bloque_key) FROM fact_presupuesto_tramo WHERE campania_key <> 0'
    ).fetchone()[0]
    prueba('66 bloques únicos en presupuesto completo', n_bloques_tot == 66, f'leído: {n_bloques_tot}')

    # 9 campañas con datos de presupuesto
    n_camp_pres = d.execute(
        'SELECT COUNT(DISTINCT campania_key) FROM fact_presupuesto_tramo '
        'WHERE campania_key <> 0'
    ).fetchone()[0]
    prueba('9 campañas en presupuesto', n_camp_pres == 9, f'leído: {n_camp_pres}')

    # Suma total 9 campañas = 488.371.986
    kg_total = round(
        d.execute('SELECT SUM(kg) FROM fact_presupuesto_tramo WHERE campania_key <> 0').fetchone()[0] or 0
    )
    prueba(f'KG total 9 campañas = 488,371,986',
           abs(kg_total - 488_371_986) <= 10,
           f'leído: {int(kg_total):,}')


# ---------------------------------------------------------------------------
# Bloque 5: integridad referencial (hechos no apuntan a key=0 donde no aplica)
# ---------------------------------------------------------------------------

def test_integridad(d: sqlite3.Connection) -> None:
    print('\n── Bloque 5: integridad referencial ──')

    def sin_cero(tabla: str, fk: str, excluir: str = '') -> tuple[int, int]:
        """Total de filas del hecho y cuántas tienen fk=0 (que indica clave no resuelta)."""
        total = d.execute(f'SELECT COUNT(*) FROM {tabla}').fetchone()[0]
        ceros = d.execute(f'SELECT COUNT(*) FROM {tabla} WHERE {fk} = 0').fetchone()[0]
        return total, ceros

    for (tabla, fk, tolerancia) in [
        ('fact_presupuesto_tramo',  'campania_key', 0),
        ('fact_presupuesto_tramo',  'bloque_key',   0),
        ('fact_poda_real',          'campania_key', 0),
        ('fact_poda_real',          'bloque_key',   0),
        ('fact_curva_ejecucion',    'campania_key', 0),
        ('fact_curva_ejecucion',    'bloque_key',   0),
        ('fact_cosecha_dia',        'campania_key', 100),   # algunos días sin campaña mapeable
        ('fact_cosecha_dia',        'bloque_key',   700),   # 674 filas de módulos Test Block/Incubadora (bloques experimentales)
    ]:
        total, ceros = sin_cero(tabla, fk)
        if total == 0:
            prueba(f'{tabla}.{fk} resuelto', True, 'tabla vacía')
        else:
            pct = round(ceros / total * 100, 1)
            prueba(f'{tabla}.{fk} ≤ {tolerancia} sin resolver',
                   ceros <= tolerancia,
                   f'{ceros}/{total} ({pct}%)')


# ---------------------------------------------------------------------------
# Bloque 6: calidad de los datos
# ---------------------------------------------------------------------------

def test_calidad(d: sqlite3.Connection) -> None:
    print('\n── Bloque 6: calidad de los datos ──')

    # Curvas de perfil que no suman 1
    mal_curvas = d.execute(
        'SELECT COUNT(*) FROM v_control_curva_perfil'
    ).fetchone()[0]
    prueba('Curvas de perfil suman 1', mal_curvas == 0,
           f'{mal_curvas} perfiles con suma ≠ 1')

    # dim_semana: semanas 1-52 con mes_rotulo válido
    meses_validos = {'ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'}
    meses_invalidos = d.execute(
        "SELECT COUNT(*) FROM dim_semana WHERE semana_num BETWEEN 1 AND 52 "
        "AND mes_rotulo NOT IN ('ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC')"
    ).fetchone()[0]
    prueba('dim_semana: meses rótulo válidos', meses_invalidos == 0,
           f'{meses_invalidos} semanas con mes inválido')

    # Matriz poda: factores > 0
    factores_cero = d.execute(
        'SELECT COUNT(*) FROM fact_matriz_poda WHERE factor <= 0 OR factor IS NULL'
    ).fetchone()[0]
    prueba('fact_matriz_poda: factores > 0', factores_cero == 0,
           f'{factores_cero} filas con factor ≤ 0')

    # fact_carga: hay al menos 1 carga real (key > 0)
    n_cargas = d.execute(
        'SELECT COUNT(*) FROM fact_carga WHERE carga_key > 0'
    ).fetchone()[0]
    prueba('fact_carga: al menos 1 carga registrada', n_cargas > 0,
           f'{n_cargas} cargas')

    # Controles de calidad registrados en la última carga
    ultima_carga = d.execute(
        "SELECT carga_key FROM fact_carga WHERE archivo = '*' ORDER BY carga_key DESC LIMIT 1"
    ).fetchone()
    if ultima_carga:
        n_ctrl = d.execute(
            'SELECT COUNT(*) FROM fact_control_calidad WHERE carga_key = ?',
            (ultima_carga[0],)
        ).fetchone()[0]
        n_fallo = d.execute(
            'SELECT COUNT(*) FROM fact_control_calidad WHERE carga_key = ? AND paso = 0',
            (ultima_carga[0],)
        ).fetchone()[0]
        prueba(f'{n_ctrl} controles registrados en última carga', n_ctrl > 0)
        prueba('Todos los controles pasaron', n_fallo == 0,
               f'{n_fallo} controles fallidos')


# ---------------------------------------------------------------------------
# Bloque 7: vistas de métricas
# ---------------------------------------------------------------------------

def test_vistas(d: sqlite3.Connection) -> None:
    print('\n── Bloque 7: vistas de métricas ──')

    for vista in ('v_presupuesto','v_cosecha_semanal','v_rendimiento',
                  'v_real_vs_presupuesto','v_control_kg','v_control_curva_perfil'):
        try:
            n = d.execute(f'SELECT COUNT(*) FROM {vista}').fetchone()[0]
            prueba(f'{vista} es consultable ({n} filas)', True)
        except Exception as e:
            prueba(f'{vista} es consultable', False, str(e))

    # v_control_kg no debe reportar diferencias
    diferencias = d.execute('SELECT COUNT(*) FROM v_control_kg').fetchone()[0]
    prueba('v_control_kg: sin diferencias con kg_control', diferencias == 0,
           f'{diferencias} campañas con diferencia')


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> None:
    ap = argparse.ArgumentParser(description='Verifica la base dimensional.')
    ap.add_argument('--dim', default=_DIM_DEFAULT, type=pathlib.Path)
    args = ap.parse_args()

    print(f'Base dimensional: {args.dim}')
    d = conn_dim(args.dim)

    test_estructura(d)
    test_sin_dato(d)
    test_volumenes(d)
    test_cifras_negocio(d)
    test_integridad(d)
    test_calidad(d)
    test_vistas(d)

    d.close()

    total   = len(_resultados)
    fallidos = [r for r in _resultados if not r[1]]
    print(f'\n── Resumen: {total - len(fallidos)}/{total} pasaron ──')
    if fallidos:
        print('Fallidos:')
        for nombre, _, detalle in fallidos:
            print(f'  · {nombre}' + (f': {detalle}' if detalle else ''))
        sys.exit(1)
    else:
        print('Todas las pruebas pasaron.')


if __name__ == '__main__':
    main()
