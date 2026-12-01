"""Prueba de leer_podas (servidor.py) con un parquet de juguete: python docs/herramientas/test_podas.py"""
import os
import sys
import tempfile

import pyarrow as pa
import pyarrow.parquet as pq

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
import servidor

tabla = pa.table({
    'serie': ['Real', 'Presupuesto', 'Final', 'real', 'Real', 'Real'],
    'fundo': ['ACP', 'ACP', 'ACP', 'ACP', 'ACP', 'ACP'],
    'campania': [16.0, 26.0, 26.0, 26.0, 99.0, 17.0],
    'sector': [6.0, 6.0, 6.0, None, 8.0, 6.0],
    'modulo': [9.1, 1.0, 1.0, 10.0, 11.0, 2.0],
    'variedad': ['Biloxi', 'Sekoya Pop', 'Sekoya Pop', ' Madeira ', 'Ventura', ''],
    'anio_poda': [2015.0, 2026.0, 2026.0, 2025.0, 2098.0, 2016.0],
    'sem_poda': [47.0, 2.0, 2.0, 50.0, 3.0, 5.0],
})
with tempfile.TemporaryDirectory() as d:
    ruta = os.path.join(d, 'x_historico_podas.parquet')
    pq.write_table(tabla, ruta)
    filas = servidor.leer_podas(ruta)
    assert servidor.archivo_podas(d) == ruta, 'encuentra el parquet con «podas» en el nombre'

assert len(filas) == 3, 'solo la serie Real (sin importar mayúsculas) y sin variedad vacía'
assert filas[0] == {'company': 'ACP', 'campaign': '16/17', 'module': '9.1', 'variety': 'Biloxi', 'sector': '6', 'year': 2015, 'week': 47}
assert filas[1]['module'] == '10' and filas[1]['variety'] == 'Madeira' and filas[1]['sector'] == '' and filas[1]['campaign'] == '26/27' and filas[1]['year'] == 2025
assert filas[2]['campaign'] == '99/00', 'la campaña 99 pasa a 99/00'
print('leer_podas: ok')
