"""
Carga el archivo estandarizado (formato estándar v1, ver estandarizar_archivo.py) en una base SQLite y corre los controles de carga.

Fue el prototipo de la fase 1 del plan (docs/archivados/INFORME_BASE_DE_DATOS_LOCAL.md, §10). La lógica vive ahora en cargar_datos.py (la raíz del proyecto), que es lo que usa
servidor.py al iniciar; este archivo solo conserva el comando de siempre (siempre carga, aunque el archivo no haya cambiado, y empieza de una base nueva).

Uso (desde la carpeta del proyecto):
  python docs/herramientas/cargar_estandar_a_sqlite.py
  python docs/herramientas/cargar_estandar_a_sqlite.py --xlsx archivos/Presupuesto_Estandar_2026-10-16.xlsx --matriz "archivos/8.- F-PYA.001 ... .xlsx" --db salida.db

Sale con código 1 si falla algún control grave (los AVISO son problemas de datos ya conocidos).
"""
import argparse
import os
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))
sys.path.insert(0, RAIZ)
import cargar_datos  # noqa: E402

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--xlsx', default=None, help='archivo estandarizado (por defecto, el Presupuesto_Estandar_*.xlsx más reciente de archivos/)')
ap.add_argument('--matriz', default=None, help='F-PYA.001 con el bloque de la matriz de poda (solo si la hoja Matriz_Poda del archivo viene vacía; sin esto se busca en archivos/)')
ap.add_argument('--db', default=os.path.join(AQUI, 'estandar_v3.db'))
a = ap.parse_args()
if os.path.exists(a.db):
    os.remove(a.db)
inf = cargar_datos.actualizar(a.db, os.path.join(RAIZ, 'archivos'), xlsx=a.xlsx, fpya=[a.matriz] if a.matriz else None, forzar=True)
if inf['estado'] == 'sin_archivos':
    sys.exit(inf['avisos'][0] + ' Indícalo con --xlsx.')
cargar_datos.imprimir_informe(inf, a.db)
sys.exit(0 if inf['ok'] else 1)
