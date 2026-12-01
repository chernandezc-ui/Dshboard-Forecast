"""
Lectura de la base cargada (datos/dashboard.db) en la forma que usa la página: las hojas del presupuesto estandarizado y el detalle del Excel.
Antes vivía en servidor.py; se movió aquí (sin cambios) para que versiones_bd.py pueda leer una base temporal sin importar el servidor.
"""
import json

from cosecha_bi import abrir, tablas

SQL_PROGRAMACION = '''
SELECT c.anio_inicio % 100, bc.campania, f.nombre, m.nombre, v.nombre, bc.condicion, t.ha, t.toneladas * 1000.0 / NULLIF(t.plantas, 0), t.plantas, t.toneladas, t.poda_semana,
       t.instalacion, t.licenciatario_origen, l.nombre, t.sector, t.transicion, t.inicio_cosecha, t.poda_fin
FROM programacion_tramo t JOIN bloque_campania bc ON bc.bc_id = t.bc_id JOIN bloque b ON b.bloque_id = bc.bloque_id JOIN modulo m ON m.modulo_id = b.modulo_id
JOIN fundo f ON f.fundo_id = m.fundo_id JOIN variedad v ON v.variedad_id = b.variedad_id JOIN campania c ON c.campania = bc.campania
LEFT JOIN licenciatario l ON l.licenciatario_id = bc.licenciatario_id ORDER BY t.tramo_id'''
SQL_CURVA = '''
SELECT f.nombre, v.nombre, p.sem_poda, c.item, c.curva, c.sector FROM curva_perfil c JOIN perfil p ON p.perfil_id = c.perfil_id
JOIN fundo f ON f.fundo_id = p.fundo_id JOIN variedad v ON v.variedad_id = p.variedad_id ORDER BY c.rowid'''
SQL_TIEMPOS = '''
SELECT f.nombre, v.nombre, p.sem_poda, p.semanas_formacion, p.semanas_cosecha FROM perfil p
JOIN fundo f ON f.fundo_id = p.fundo_id JOIN variedad v ON v.variedad_id = p.variedad_id ORDER BY p.perfil_id'''
SQL_EJECUCION = '''
SELECT e.ce_id, e.campania, m.nombre, v.nombre FROM curva_ejecucion e JOIN bloque b ON b.bloque_id = e.bloque_id JOIN modulo m ON m.modulo_id = b.modulo_id
JOIN variedad v ON v.variedad_id = b.variedad_id ORDER BY e.ce_id'''
SQL_WISH = '''
SELECT w.wish_id, w.campania, w.criterio, w.condicion, w.aporte_licenciatario, l.nombre, w.licenciatario_detallado FROM wish_list w
JOIN licenciatario l ON l.licenciatario_id = w.licenciatario_id ORDER BY w.wish_id'''


def semanas(db, sql, ident):
    """{semana: valor} de una curva por semana (curva_ejecucion_semana o wish_semana), en el orden en que se cargó."""
    return {str(s): v for s, v in db.execute(sql, (ident,))}


def leer_detalle(db):
    """El detalle del Excel de presupuesto (F-PYA.001) con la forma que la página usa en XDET.rows. [] si no está cargado (o la base es de una versión anterior)."""
    if 'detalle_excel' not in tablas(db):
        return []
    return [dict(zip(('empresa', 'module', 'variety', 'campaign', 'poda', 'semCamp', 'cond', 'kg', 'tha', 'kpl'), r)) for r in db.execute(
        'SELECT empresa, modulo, variedad, campania, poda, sem_camp, condicion, kg, t_ha, kg_planta FROM detalle_excel ORDER BY detalle_id')]


def detalle_excel(ruta):
    """{archivo, filas}: el F-PYA.001 del que salió el detalle y sus filas."""
    db = abrir(ruta)
    try:
        fila = db.execute("select valor from parametro where clave='ultimo_informe_carga'").fetchone()
        return {'archivo': (json.loads(fila[0]) if fila else {}).get('detalle'), 'filas': leer_detalle(db)}
    finally:
        db.close()


def leer_estandar(ruta):
    """Las hojas del presupuesto estandarizado, con las columnas del Excel (los nombres de columna que lee la página al subir el archivo)."""
    db = abrir(ruta)
    try:
        fila = db.execute("select valor from parametro where clave='ultimo_informe_carga'").fetchone()
        informe = json.loads(fila[0]) if fila else {}
        cols = ('Año', 'Campaña', 'Fundo', 'Mód', 'Variedad', 'Condición', 'ha', 'kg/Planta', 'Plantas', 't', 'Poda', 'Instalación', 'Licenciatario', 'Licenciatario STD', 'Sector', 'Transición', 'Inicio Cosecha', 'Poda fin')
        return {
            'origen': {k: informe.get(k) for k in ('archivo', 'matriz', 'detalle', 'huella', 'cargado')},  # de qué archivos salió: la página lo guarda para saber cuándo volver a leer
            'programacion': [dict(zip(cols, r)) for r in db.execute(SQL_PROGRAMACION)],
            'curva_proyectada': [dict(zip(('Fundo', 'Variedad', 'Sem_Poda', 'Item', 'Curva', 'Sector'), r)) for r in db.execute(SQL_CURVA)],
            'tiempos': [dict(zip(('Fundo', 'Variedad', 'Sem_Poda', 'Semanas_de_Formación', 'Semanas_de_Cosecha'), r)) for r in db.execute(SQL_TIEMPOS)],
            'curvas_ejecucion': [{'Año': int(camp[:2]), 'Módulo': mod, 'Variedad': var, 'semanas': semanas(db, 'select semana, valor from curva_ejecucion_semana where ce_id=? order by rowid', ce)}
                                 for ce, camp, mod, var in db.execute(SQL_EJECUCION).fetchall()],
            'wish_list': [{'Año': int(camp[:2]), 'Criterio': crit, 'Condicion': cond, 'Aporte_Licenciatario': aporte, 'Licenciatario_STD': std, 'Licenciatario_Detallado': det,
                           'semanas': semanas(db, 'select semana, valor from wish_semana where wish_id=? order by rowid', wid)}
                          for wid, camp, crit, cond, aporte, std, det in db.execute(SQL_WISH).fetchall()],
            'fechas_siembra': [dict(zip(('Fundo', 'Módulo', 'Variedad', 'Siembra'), r)) for r in db.execute(
                '''SELECT f.nombre, m.nombre, v.nombre, b.siembra FROM bloque b JOIN modulo m ON m.modulo_id = b.modulo_id JOIN fundo f ON f.fundo_id = m.fundo_id
                   JOIN variedad v ON v.variedad_id = b.variedad_id WHERE b.siembra IS NOT NULL ORDER BY b.bloque_id''')],
            'matriz_poda': [dict(zip(('Variedad', 'Semana', 'Año Frío', 'Año Neutral', 'Año Caliente'), r)) for r in db.execute(
                '''SELECT v.nombre, x.semana, x.o_frio, x.o_neutral, x.o_caliente FROM matriz_poda x JOIN variedad v ON v.variedad_id = x.variedad_id ORDER BY x.rowid''')],
            'detalle_excel': leer_detalle(db),
        }
    finally:
        db.close()
