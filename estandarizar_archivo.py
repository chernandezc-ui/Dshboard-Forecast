"""
Archivo estandarizado del presupuesto de arándano (formato estándar v1).

Convierte los archivos de hoy a UN solo .xlsx con pestañas y columnas fijas, y genera la plantilla vacía:
  - el forecast («automatización del forecast.xlsx»): Programacion, Curva_Proyectada, Tiempos, Curvas en ejecución, Wish List;
  - las fechas de siembra («Fechas_Siembra.xlsx»);
  - la matriz de semanas óptimas de poda (bloque «Variedad | Semana | Año Frío | Año Neutral | Año Caliente» del F-PYA.001), opcional.

Los archivos de origen solo se LEEN (nunca se modifican). Se toman los valores ya calculados por Excel: el origen tiene que estar
guardado desde Excel (una fórmula sin valor guardado se avisa y queda vacía).

El archivo resultante se puede subir tal cual en «Carga de Datos» de la app, en los tres campos: Presupuesto, Matriz de poda y
Fechas de siembra (por eso «Fechas_Siembra» es la primera hoja: la app lee las fechas de la primera hoja; Excel abre en «LEEME»).

Uso (desde esta carpeta):
  python estandarizar_archivo.py
  python estandarizar_archivo.py --matriz "F-PYA.001 ....xlsx"
  python estandarizar_archivo.py --forecast otro.xlsx --siembra otras_fechas.xlsx --salida Presupuesto_Estandar.xlsx
  python estandarizar_archivo.py --solo-plantilla
"""
import argparse
import datetime as dt
import os
import re
import sys
import unicodedata
import warnings

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo

warnings.filterwarnings('ignore')

FORMATO = 'Formato estándar v1 (16/10/2026)'

# Definición del formato: hojas, columnas y para qué sirve cada una
# (columna, obligatoria, descripción)
COLS = {
    'Fechas_Siembra': [
        ('Fundo', True, 'Empresa: ACP, Qali…'),
        ('Módulo', True, 'Igual que «Mód» de Programacion (1, 9.1, 13.2, Q1…)'),
        ('Variedad', True, 'Escrita igual que en Programacion'),
        ('Siembra', True, 'Fecha de siembra (fecha de Excel, AAAA-MM-DD o DD/MM/AAAA)'),
    ],
    'Programacion': [
        ('Año', True, 'Dos dígitos del año en que empieza la campaña (26 = campaña 26/27)'),
        ('Campaña', True, 'Campaña con el formato 26/27'),
        ('Fundo', True, 'Empresa: ACP, Qali…'),
        ('Mód', True, 'Módulo (1, 9.1, 13.2, I+D, Q1…)'),
        ('Variedad', True, 'Nombre de la variedad (una sola escritura en todo el libro)'),
        ('Condición', True, 'Convencional u Orgánico'),
        ('ha', True, 'Hectáreas del bloque'),
        ('kg/Planta', False, 'Rendimiento por planta (informativo; el kg sale de «t»)'),
        ('Plantas', True, 'Plantas del bloque (para kg/planta)'),
        ('t', True, 'Toneladas presupuestadas del bloque (valor, no fórmula sin calcular)'),
        ('Poda', True, 'Semana de poda (1-52)'),
        ('Instalación', False, 'Semana de instalación (bloques nuevos)'),
        ('Licenciatario', False, 'Licenciatario detallado'),
        ('Licenciatario STD', True, 'Breeder estandarizado (SEKOYA, HORTIFRUT, OZ BLUE, LIBRE…): filtro y cruce con Wish List'),
        ('Sector', False, 'Sector del bloque: activa el filtro Sector'),
        ('Transición', False, 'Semanas de formación propias del bloque: mandan sobre la hoja Tiempos'),
        ('Inicio Cosecha', False, 'Semana de inicio de cosecha propia (1-52, o 17-69 como el Excel): manda sobre poda + formación'),
        ('Poda fin', False, 'Semana en que termina la poda si dura varias semanas'),
    ],
    'Curva_Proyectada': [
        ('Fundo', True, 'Empresa'),
        ('Variedad', True, 'Escrita igual que en Programacion'),
        ('Sem_Poda', True, 'Semana de poda a la que corresponde la curva'),
        ('Item', True, 'Semana relativa de cosecha (1 = primera semana de cosecha)'),
        ('Curva', True, 'Fracción del kg de esa semana (cada Fundo + Variedad + Sem_Poda suma 1)'),
        ('Sector', False, 'Normalmente vacío (solo «Test block» lo usa)'),
    ],
    'Tiempos': [
        ('Fundo', True, 'Empresa'),
        ('Variedad', True, 'Escrita igual que en Programacion'),
        ('Sem_Poda', True, 'Semana de poda'),
        ('Semanas_de_Formación', True, 'Semanas desde la poda hasta el inicio de cosecha'),
        ('Semanas_de_Cosecha', False, 'Duración de la cosecha (informativo)'),
        ('Semana_Campaña', False, 'Semanas de la campaña (informativo)'),
    ],
    'Campañas': [
        ('Campaña', True, 'Campaña con el formato 26/27'),
        ('Kg_Control', True, 'Kilos oficiales de la campaña (la cifra de control): la carga rechaza el archivo si la suma de «t» de Programacion de esa campaña no coincide (± 1 kg). Solo se listan las campañas que tienen cifra oficial'),
    ],
    'Matriz_Poda': [
        ('Variedad', True, 'Escrita igual que en Programacion'),
        ('Semana', True, 'Semana de poda (1-52)'),
        ('Año Frío', True, 'Factor de rendimiento en año frío (1,00 = semana óptima; 0 a 2)'),
        ('Año Neutral', True, 'Factor en año neutral (el que usa la app)'),
        ('Año Caliente', True, 'Factor en año caliente'),
    ],
}
# Columnas de semana de las hojas anchas: la campaña va de la semana 17 a la 16 del año siguiente.
WEEKS_CAMPAIGN = list(range(17, 53)) + list(range(1, 17))
EXEC_HEAD = ['Año', 'Módulo', 'Variedad']
WISH_HEAD = ['Año', 'Criterio', 'Condicion', 'Aporte_Licenciatario', 'Licenciatario_STD', 'Licenciatario_Detallado']

GREEN = '0F6A57'
HEAD_FONT = Font(bold=True, color='FFFFFF')
HEAD_FILL = PatternFill('solid', fgColor=GREEN)
OPT_FILL = PatternFill('solid', fgColor='51645C')


def clean(s):
    s = unicodedata.normalize('NFD', str(s if s is not None else '')).lower()
    return ''.join(ch for ch in s if ch.isalnum() and not unicodedata.combining(ch))


def pick(row, names):
    for n in names:
        k = clean(n)
        if k in row and row[k] not in (None, ''):
            return row[k]
    return None


def campaign_label(year, raw=None):
    """'Camp. 26/27', '2026/2027', '2026/27' o 26 -> '26/27'."""
    import math
    import re
    txt = str(raw or '')
    m = re.search(r'(?<![\d/])(?:20)?(\d{2})\s*/\s*(?:20)?(\d{2})(?![\d/])', txt)
    if m:
        y1, y2 = int(m.group(1)), int(m.group(2))
        if y2 == (y1 + 1) % 100:
            return f'{y1:02d}/{y2:02d}'
    if isinstance(year, bool) or year is None:
        return None
    try:
        yf = float(year)
        if not math.isfinite(yf) or yf < 0 or yf > 2099:
            return None
        y = int(yf)
        y = y - 2000 if y >= 2000 else y
        if not 0 <= y <= 99:
            return None
        return f'{y:02d}/{(y + 1) % 100:02d}'
    except (TypeError, ValueError, OverflowError):
        return None


class Aviso:
    def __init__(self):
        self.items = []

    def __call__(self, txt):
        self.items.append(txt)


# Lectura de los archivos de origen (solo lectura)
def table_rows(ws, aviso, hoja):
    """Filas de la primera Tabla de Excel de la hoja (o del rango usado) como dicts con claves normalizadas."""
    tables = list(ws.tables.values())
    ref = tables[0].ref if tables else ws.dimensions
    if not ref:
        return []
    cells = ws[ref]
    if not isinstance(cells, tuple) or not cells:
        return []
    first = cells[0]
    if not isinstance(first, tuple):
        return []
    head = [c.value for c in first]
    out = []
    for r in cells[1:]:
        vals = [c.value for c in r]
        if all(v in (None, '') for v in vals):
            continue
        out.append({clean(h): v for h, v in zip(head, vals) if h is not None})
    return out


def check_formulas(path, sheet, aviso):
    """Fórmulas sin valor guardado (el archivo no se guardó desde Excel después de cambiarlo)."""
    wf = openpyxl.load_workbook(path, read_only=True)
    wv = openpyxl.load_workbook(path, read_only=True, data_only=True)
    n = 0
    for rf, rv in zip(wf[sheet].iter_rows(values_only=True), wv[sheet].iter_rows(values_only=True)):
        for f, v in zip(rf, rv):
            if isinstance(f, str) and f.startswith('=') and v is None:
                n += 1
    if n:
        aviso(f'{sheet}: {n} fórmula(s) sin valor calculado (abre el archivo en Excel y guárdalo): quedan vacías.')


def read_forecast(path, aviso):
    wb = openpyxl.load_workbook(path, data_only=True)
    need = ['Programacion', 'Curva_Proyectada', 'Tiempos']
    falta = [s for s in need if s not in wb.sheetnames]
    if falta:
        sys.exit(f'ERROR: al forecast le faltan las hojas {falta}.')
    for s in need:
        check_formulas(path, s, aviso)

    prog = []
    for o in table_rows(wb['Programacion'], aviso, 'Programacion'):
        camp = campaign_label(pick(o, ['Año']), pick(o, ['Campaña', 'Campana']))
        anio = int(camp[:2]) if camp else pick(o, ['Año'])
        prog.append({
            'Año': anio, 'Campaña': camp, 'Fundo': pick(o, ['Fundo']), 'Mód': pick(o, ['Mód', 'Modulo', 'Módulo']),
            'Variedad': pick(o, ['Variedad']), 'Condición': pick(o, ['Condición', 'Condicion']), 'ha': pick(o, ['ha']),
            'kg/Planta': pick(o, ['kg/Planta']), 'Plantas': pick(o, ['Plantas']), 't': pick(o, ['t']), 'Poda': pick(o, ['Poda']),
            'Instalación': pick(o, ['Instalación', 'Instalacion']), 'Licenciatario': pick(o, ['Licenciatario']),
            'Licenciatario STD': pick(o, ['Licenciatario STD']), 'Sector': pick(o, ['Sector']),
            'Transición': pick(o, ['Transición', 'Transicion']), 'Inicio Cosecha': pick(o, ['Inicio Cosecha', 'Inicio_Cosecha']),
            'Poda fin': pick(o, ['Poda fin', 'Poda_Fin']),
        })
    curva = [{
        'Fundo': pick(o, ['Fundo']), 'Variedad': pick(o, ['Variedad']), 'Sem_Poda': pick(o, ['Sem_Poda']),
        'Item': pick(o, ['Item']), 'Curva': pick(o, ['Curva']), 'Sector': pick(o, ['Sector']),
    } for o in table_rows(wb['Curva_Proyectada'], aviso, 'Curva_Proyectada')]
    tiempos = [{
        'Fundo': pick(o, ['Fundo']), 'Variedad': pick(o, ['Variedad']), 'Sem_Poda': pick(o, ['Sem_Poda']),
        'Semanas_de_Formación': pick(o, ['Semanas_de_Formación']), 'Semanas_de_Cosecha': pick(o, ['Semanas_de_Cosecha']),
        'Semana_Campaña': pick(o, ['Semana_Campaña']),
    } for o in table_rows(wb['Tiempos'], aviso, 'Tiempos')]

    # Hojas anchas opcionales
    exec_ = None
    name = next((n for n in wb.sheetnames if 'curvasenejecucion' in clean(n)), None)
    if name:
        exec_ = read_wide(wb[name], ['ano', 'variedad'], EXEC_HEAD, aviso, name)
    else:
        aviso('El forecast no trae «Curvas en ejecución»: la hoja queda vacía (todo se reparte con la curva proyectada).')
    wish = None
    name = next((n for n in wb.sheetnames if 'wish' in clean(n)), None)
    if name:
        wish = read_wide(wb[name], ['ano', 'criterio'], WISH_HEAD, aviso, name)
    else:
        aviso('El forecast no trae «Wish List»: la hoja queda vacía.')
    return prog, curva, tiempos, exec_, wish


def read_wide(ws, must, fixed, aviso, hoja):
    """Hoja ancha (encabezado + una columna por semana): devuelve filas {fijas..., semana: valor}."""
    rows = list(ws.iter_rows(values_only=True))
    h = next((i for i, r in enumerate(rows[:10]) if all(m in [clean(v) for v in r] for m in must)), None)
    if h is None:
        aviso(f'{hoja}: no encontré el encabezado ({", ".join(must)}): la hoja queda vacía.')
        return []
    head = rows[h]
    fixed_idx = {}
    for i, v in enumerate(head):
        k = clean(v)
        for f in fixed:
            if k == clean(f) and f not in fixed_idx:
                fixed_idx[f] = i
    # Una semana repetida en el encabezado (la 17 al principio y al final de la ventana de 53 columnas) cae en la misma casilla:
    # se suman, igual que la app (wishlist.js / app.js).
    week_idx = {}
    for i, v in enumerate(head):
        if isinstance(v, (int, float)) and 1 <= v <= 53:
            week_idx.setdefault(52 if int(v) == 53 else int(v), []).append(i)
    out = []
    for r in rows[h + 1:]:
        if all(v in (None, '') for v in r):
            continue
        d = {f: (r[i] if i < len(r) else None) for f, i in fixed_idx.items()}
        for w, idxs in week_idx.items():
            vals = [r[i] for i in idxs if i < len(r) and isinstance(r[i], (int, float))]
            d[w] = sum(vals) if vals else None
        out.append(d)
    return out


def read_siembra(path, aviso):
    wb = openpyxl.load_workbook(path, data_only=True)
    out = []
    for o in table_rows(wb.worksheets[0], aviso, 'Fechas de siembra'):
        out.append({'Fundo': pick(o, ['Fundo', 'Empresa']), 'Módulo': pick(o, ['Módulo', 'Modulo', 'Mód']),
                    'Variedad': pick(o, ['Variedad']), 'Siembra': pick(o, ['Siembra', 'Fecha de siembra', 'Fecha siembra'])})
    return out


def read_matriz(path, aviso):
    """Mismo criterio que la app (matrizPoda.js): busca «Variedad | Semana | Año Frío | Año Neutral | Año Caliente» y lee hacia abajo."""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    names = sorted(wb.sheetnames, key=lambda n: 0 if 'matric' in clean(n) else (1 if 'curva' in clean(n) else 2))
    for n in names:
        rows = [list(r) for r in wb[n].iter_rows(values_only=True)]
        for ri, row in enumerate(rows):
            for c in range(len(row) - 4):
                if clean(row[c]) != 'variedad' or clean(row[c + 1]) != 'semana':
                    continue
                cols = {}
                for k in range(c + 2, c + 5):
                    t = clean(row[k])
                    if 'frio' in t:
                        cols['f'] = k
                    elif 'neutral' in t:
                        cols['n'] = k
                    elif 'caliente' in t:
                        cols['c'] = k
                if len(cols) < 3:
                    continue
                out = []
                for g in rows[ri + 1:]:
                    if c >= len(g) or g[c] in (None, ''):
                        break
                    out.append({'Variedad': g[c], 'Semana': g[c + 1], 'Año Frío': g[cols['f']],
                                'Año Neutral': g[cols['n']], 'Año Caliente': g[cols['c']]})
                if out:
                    return out
    aviso('No encontré la matriz de poda en el archivo indicado: la hoja Matriz_Poda queda vacía.')
    return []


def _txt(v):
    """Como String(v ?? "") de JavaScript: 2019.0 → '2019' (openpyxl devuelve flotantes donde la página veía enteros)."""
    if v is None:
        return ''
    return str(int(v)) if isinstance(v, float) and v == int(v) else str(v)


def _n0(v):
    """Texto sin tildes, en minúsculas y con los espacios colapsados (para comparar encabezados)."""
    s = ''.join(c for c in unicodedata.normalize('NFD', _txt(v)) if not unicodedata.combining(c))
    return ' '.join(s.lower().split())


DETALLE_COLUMNAS = {'poda': 'poda', 'sem. de campana': 'semCamp', 'condicion': 'cond', 'kg': 'kg', 't/ha': 'tha', 'kg/plt': 'kpl', 'kg/planta': 'kpl'}


def read_detalle(path, aviso):
    """El detalle del Excel de presupuesto F-PYA.001: la hoja «Histórico Cosecha» tiene una fila por módulo y variedad y, de costado, un grupo de columnas por campaña
    (Poda, Siembra, Sem. de campaña, Condición, kg, t/ha, kg/Plt; las de 2016-2018 solo traen kg, t/ha y kg/Planta). El rótulo de cada grupo (la campaña, «19/20» o «2019»)
    está en la fila de arriba de «Fundo | Módulo | Variedad». Es la misma lectura que hacía la página (excelDetailFromGrid de app.js); las filas salen con las mismas
    claves que ella usaba: empresa, module, variety, campaign, poda, semCamp, cond, kg, tha, kpl. Sin la hoja o sin esa forma: [] y un aviso."""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    hoja = next((n for n in wb.sheetnames if _n0(n) == 'historico cosecha'), None)
    if hoja is None:
        aviso('Sin hoja «Histórico Cosecha» en el F-PYA.001: el detalle del Excel queda vacío.')
        return []
    grid = [list(r) for r in wb[hoja].iter_rows(values_only=True)]
    celda = lambda fila, j: fila[j] if j is not None and 0 <= j < len(fila) else None
    hr = next((i for i, r in enumerate(grid) if any(_n0(v) == 'fundo' for v in r) and any(_n0(v) == 'variedad' for v in r)), -1)
    if hr < 1:
        aviso('La hoja «Histórico Cosecha» no trae «Fundo» y «Variedad» en el encabezado: el detalle del Excel queda vacío.')
        return []
    cab, arriba = grid[hr], grid[hr - 1]
    cf, cm, cv = (next((j for j, v in enumerate(cab) if _n0(v) == n), -1) for n in ('fundo', 'modulo', 'variedad'))
    if min(cf, cm, cv) < 0:
        aviso('La hoja «Histórico Cosecha» no trae «Fundo», «Módulo» y «Variedad»: el detalle del Excel queda vacío.')
        return []
    marcas = [(j, _txt(v).strip()) for j, v in enumerate(arriba) if j > cv and v not in (None, '')]
    grupos, vistas = [], set()
    for k, (j0, rotulo) in enumerate(marcas):
        if re.fullmatch(r'\d{2}/\d{2}', rotulo, re.ASCII):
            camp = rotulo
        elif re.fullmatch(r'20\d{2}', rotulo, re.ASCII):
            camp = f'{int(rotulo) - 2000:02d}/{int(rotulo) - 1999:02d}'
        else:
            continue
        if camp in vistas:
            continue
        cols = {}
        for j in range(j0, marcas[k + 1][0] if k + 1 < len(marcas) else len(cab)):
            nombre = DETALLE_COLUMNAS.get(_n0(celda(cab, j)))
            if nombre and nombre not in cols:
                cols[nombre] = j
        if 'kg' in cols:
            vistas.add(camp)
            grupos.append((camp, cols))
    if not grupos:
        aviso('La hoja «Histórico Cosecha» no trae un grupo de columnas por campaña: el detalle del Excel queda vacío.')
        return []
    es_num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
    out = []
    for fila in grid[hr + 1:]:
        empresa = _txt(celda(fila, cf)).strip().upper()
        modulo, variedad = celda(fila, cm), _txt(celda(fila, cv)).strip()
        if empresa not in ('ACP', 'QALI') or modulo in (None, '') or not variedad:
            continue
        for camp, cols in grupos:
            n = lambda k: celda(fila, cols.get(k)) if es_num(celda(fila, cols.get(k))) else None
            cond = celda(fila, cols.get('cond'))
            rec = {'empresa': empresa, 'module': _txt(modulo), 'variety': variedad, 'campaign': camp, 'poda': n('poda'), 'semCamp': n('semCamp'),
                   'cond': _txt(cond).strip() if cond else None, 'kg': n('kg'), 'tha': n('tha'), 'kpl': n('kpl')}
            if rec['kg'] is not None or rec['poda'] is not None or rec['semCamp'] is not None:
                out.append(rec)
    return out


# Revisión de coincidencias (las mismas reglas con que la app une las hojas)
def revisar(prog, curva, tiempos, exec_, wish, siembra, matriz, aviso):
    def kfv(f, v):
        return (clean(f), str(v).strip())
    tiempos_k = {(kfv(o['Fundo'], o['Variedad']), o['Sem_Poda']) for o in tiempos}
    curva_k = {(kfv(o['Fundo'], o['Variedad']), o['Sem_Poda']) for o in curva}
    tiempos_fv = {kfv(o['Fundo'], o['Variedad']) for o in tiempos}
    curva_fv = {kfv(o['Fundo'], o['Variedad']) for o in curva}
    # Como la app: por bloque (Campaña + Fundo + Mód + Variedad + Condición), con la poda de más kg; los bloques con curva real
    # («Curvas en ejecución») no usan Tiempos ni Curva_Proyectada.
    con_exec = {(campaign_label(e.get('Año')), str(e.get('Módulo')).strip().lower(), clean(e.get('Variedad'))) for e in (exec_ or [])}
    bloques = {}
    for o in prog:
        k = (o['Campaña'], o['Fundo'], str(o['Mód']), o['Variedad'], o['Condición'])
        b = bloques.setdefault(k, {'o': o, 'podas': {}, 'manual': False})
        if o['Poda'] is not None:
            b['podas'][o['Poda']] = b['podas'].get(o['Poda'], 0) + (o['t'] or 0)
        b['manual'] = b['manual'] or o['Transición'] is not None or o['Inicio Cosecha'] is not None
    sin_t, sin_c = set(), set()
    for (camp, fundo, mod, var, cond), b in bloques.items():
        if not b['podas'] or (camp, mod.strip().lower(), clean(var)) in con_exec:
            continue
        poda = max(b['podas'].items(), key=lambda x: x[1])[0]
        fv = kfv(fundo, var)
        if (fv, poda) not in tiempos_k and not b['manual']:
            sin_t.add(f"{var} ({fundo}) poda {poda}" + ('' if fv in tiempos_fv else ' — la variedad no está en Tiempos'))
        if (fv, poda) not in curva_k:
            sin_c.add(f"{var} ({fundo}) poda {poda}" + ('' if fv in curva_fv else ' — la variedad no está en Curva_Proyectada'))
    for s in sorted(sin_t):
        aviso(f'Programacion → Tiempos sin la semana exacta (la app usa la más cercana): {s}')
    for s in sorted(sin_c):
        aviso(f'Programacion → Curva_Proyectada sin la semana exacta (la app usa la más cercana): {s}')
    if exec_:
        bloques = {(campaign_label(o['Año']), str(o['Mód']).strip().lower(), clean(o['Variedad'])) for o in prog}
        for e in exec_:
            k = (campaign_label(e.get('Año')), str(e.get('Módulo')).strip().lower(), clean(e.get('Variedad')))
            tot = sum(v for w, v in e.items() if isinstance(w, int) and isinstance(v, (int, float)))
            if k not in bloques:
                aviso(f"Curvas en ejecución sin bloque en Programacion (la app no la usa): {k[0]} Mód {e.get('Módulo')} {e.get('Variedad')}")
            if tot and abs(tot - 1) > 0.001:
                aviso(f"Curvas en ejecución: {k[0]} Mód {e.get('Módulo')} {e.get('Variedad')} suma {tot:.3f} (debe sumar 1)")
    nombres = {clean(o['Variedad']): o['Variedad'] for o in prog if o['Variedad']}
    for hoja, filas in (('Fechas_Siembra', siembra), ('Matriz_Poda', matriz)):
        otras = sorted({str(o['Variedad']) for o in filas if o['Variedad'] and clean(o['Variedad']) not in nombres})
        if otras:
            aviso(f'{hoja}: variedades que no están en Programacion: {", ".join(otras)}')


def unificar_variedad(filas, prog, aviso, hoja):
    """Una sola escritura de cada variedad: si solo cambian mayúsculas o acentos, se usa la de Programacion."""
    nombres = {}
    for o in prog:
        if o['Variedad']:
            nombres.setdefault(clean(o['Variedad']), o['Variedad'])
    cambios = {}
    for o in filas or []:
        v = o.get('Variedad')
        if v is None:
            continue
        ok = nombres.get(clean(v))
        if ok and ok != v:
            cambios[v] = ok
            o['Variedad'] = ok
    for a, b in cambios.items():
        aviso(f'{hoja}: «{a}» se escribió como «{b}» (igual que en Programacion).')


# Escritura
def write_table(ws, name, cols, rows):
    heads = [c[0] for c in cols]
    for j, h in enumerate(heads, 1):
        cell = ws.cell(1, j, h)
        cell.font = HEAD_FONT
        cell.fill = HEAD_FILL if cols[j - 1][1] else OPT_FILL
        cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    data = rows or [{}]  # una Tabla de Excel necesita al menos una fila
    for i, r in enumerate(data, 2):
        for j, h in enumerate(heads, 1):
            v = r.get(h)
            cell = ws.cell(i, j, v)
            if isinstance(v, (dt.datetime, dt.date)):
                cell.number_format = 'yyyy-mm-dd'
    ref = f'A1:{get_column_letter(len(heads))}{len(data) + 1}'
    t = Table(displayName=name, ref=ref)
    t.tableStyleInfo = TableStyleInfo(name='TableStyleLight9', showRowStripes=True)
    ws.add_table(t)
    ws.freeze_panes = 'A2'
    for j, h in enumerate(heads, 1):
        ws.column_dimensions[get_column_letter(j)].width = max(10, min(28, len(h) + 4))
    ws.row_dimensions[1].height = 30


def write_wide(ws, fixed, rows, label_row=None):
    """Hoja ancha sin Tabla de Excel (los encabezados de semana son números). label_row: fila de rótulos encima (Wish List)."""
    r0 = 1
    if label_row:
        for j, v in enumerate(label_row, 1):
            ws.cell(1, j, v)
        r0 = 2
    heads = fixed + WEEKS_CAMPAIGN
    for j, h in enumerate(heads, 1):
        cell = ws.cell(r0, j, h)
        cell.font = HEAD_FONT
        cell.fill = HEAD_FILL
        cell.alignment = Alignment(horizontal='center')
    for i, r in enumerate(rows or [], r0 + 1):
        for j, h in enumerate(heads, 1):
            v = r.get(h)
            if v not in (None, ''):
                ws.cell(i, j, v)
    ws.freeze_panes = ws.cell(r0 + 1, len(fixed) + 1)
    for j in range(1, len(fixed) + 1):
        ws.column_dimensions[get_column_letter(j)].width = 16
    for j in range(len(fixed) + 1, len(heads) + 1):
        ws.column_dimensions[get_column_letter(j)].width = 7


def write_leeme(ws, origen, avisos, conteos):
    ws.column_dimensions['A'].width = 24
    ws.column_dimensions['B'].width = 14
    ws.column_dimensions['C'].width = 100
    r = 1

    def line(a='', b='', c='', bold=False, fill=None):
        nonlocal r
        for j, v in enumerate((a, b, c), 1):
            cell = ws.cell(r, j, v)
            cell.alignment = Alignment(wrap_text=True, vertical='top')
            if bold:
                cell.font = Font(bold=True, color='FFFFFF' if fill else '123A30')
            if fill:
                cell.fill = fill
        r += 1

    line('Presupuesto de arándano · archivo estandarizado', bold=True)
    line(FORMATO)
    line('Generado', dt.datetime.now().strftime('%Y-%m-%d %H:%M') if origen else '(plantilla vacía)')
    for k, v in (origen or {}).items():
        line(k, '', v)
    line()
    line('Cómo se usa', bold=True)
    line('', '', 'Súbelo en «Carga de Datos» de la app: el MISMO archivo sirve en Presupuesto, Matriz de poda y Fechas de siembra.')
    line('', '', 'Programacion, Curva_Proyectada, Tiempos, Matriz_Poda y Fechas_Siembra son Tablas de Excel: agrega filas dentro de la Tabla. «Curvas en ejecución» y «Wish List» son hojas anchas (una columna por semana, de la 17 a la 16 del año siguiente).')
    line('', '', 'Fechas_Siembra va como primera hoja a propósito: la app lee las fechas de siembra de la primera hoja. No cambies el orden ni los nombres de las hojas o columnas.')
    line('', '', 'Si usas fórmulas, guarda el archivo desde Excel antes de subirlo (la app lee el último valor calculado).')
    line()
    line('Qué tiene que coincidir', bold=True)
    for a, c in (
        ('Programacion ↔ Tiempos y Curva_Proyectada', 'Fundo + Variedad + semana de poda (Poda = Sem_Poda). Sin match exacto, la app usa la semana registrada más cercana y avisa.'),
        ('Programacion ↔ Curvas en ejecución', 'Año (26 = 26/27) + Módulo + Variedad = Campaña + Mód + Variedad. Mayúsculas y acentos dan igual; «13» no es «13.1». Cada fila suma 1. Con su fila, el bloque se reparte con la curva real.'),
        ('Programacion ↔ Wish List', 'Año + Condición + Licenciatario STD.'),
        ('Programacion ↔ Matriz_Poda', 'Variedad. Sin factor para una variedad o semana, mover la poda no cambia los kg.'),
        ('Programacion ↔ Fechas_Siembra', 'Fundo + Módulo + Variedad.'),
        ('Nombres', 'Una sola escritura de cada variedad y módulo en todo el libro.'),
    ):
        line(a, '', c)
    line()
    line('Columnas', bold=True)
    line('Hoja', 'Obligatoria', 'Columna — para qué sirve', bold=True, fill=HEAD_FILL)
    for hoja, cols in COLS.items():
        for name, req, desc in cols:
            line(hoja, 'sí' if req else 'opcional', f'{name} — {desc}')
    line('Curvas en ejecución', 'opcional', 'Año, Módulo, Variedad y una columna por semana (17…52, 1…16) con la fracción de los kg de esa semana.')
    line('Wish List', 'opcional', 'Fila 2: Año, Criterio, Condicion, Aporte_Licenciatario, Licenciatario_STD, Licenciatario_Detallado y una columna por semana con la fracción del pedido.')
    if conteos:
        line()
        line('Contenido de este archivo', bold=True)
        for k, v in conteos.items():
            line(k, '', v)
    if origen is not None:
        line()
        line(f'Revisión al convertir ({len(avisos)})', bold=True)
        if not avisos:
            line('', '', 'Sin avisos: todas las hojas coinciden.')
        for a in avisos:
            line('', '', a)


def build(path_out, prog=None, curva=None, tiempos=None, exec_=None, wish=None, siembra=None, matriz=None,
          origen=None, avisos=(), wish_labels=None, campanias=None):
    wb = openpyxl.Workbook()
    ws0 = wb.active
    ws0.title = 'Fechas_Siembra'
    write_table(ws0, 'Fechas_Siembra', COLS['Fechas_Siembra'], siembra)
    leeme = wb.create_sheet('LEEME')
    write_table(wb.create_sheet('Programacion'), 'Programacion', COLS['Programacion'], prog)
    write_table(wb.create_sheet('Curva_Proyectada'), 'Curva_Proyectada', COLS['Curva_Proyectada'], curva)
    write_table(wb.create_sheet('Tiempos'), 'Tiempos', COLS['Tiempos'], tiempos)
    write_wide(wb.create_sheet('Curvas en ejecución'), EXEC_HEAD, exec_)
    write_wide(wb.create_sheet('Wish List'), WISH_HEAD, wish, label_row=wish_labels)
    write_table(wb.create_sheet('Matriz_Poda'), 'Matriz_Poda', COLS['Matriz_Poda'], matriz)
    write_table(wb.create_sheet('Campañas'), 'Campanias', COLS['Campañas'], campanias)
    conteos = None
    if origen is not None:
        conteos = {
            'Programacion': f'{len(prog)} filas · {sum((o["t"] or 0) for o in prog) * 1000:,.0f} kg · campañas {", ".join(sorted({o["Campaña"] for o in prog if o["Campaña"]}))}',
            'Curva_Proyectada': f'{len(curva)} filas',
            'Tiempos': f'{len(tiempos)} filas',
            'Curvas en ejecución': f'{len(exec_ or [])} curvas',
            'Wish List': f'{len(wish or [])} filas',
            'Matriz_Poda': f'{len(matriz or [])} filas' + ('' if matriz else ' (vacía: indica el F-PYA.001 con --matriz)'),
            'Fechas_Siembra': f'{len(siembra or [])} filas',
            'Campañas': (f'{len(campanias)} cifras de control: ' + ', '.join(f'{c["Campaña"]} = {c["Kg_Control"]:,.0f} kg' for c in campanias)) if campanias else 'sin cifras de control (indícalas con --control 26/27=18727481)',
        }
    write_leeme(leeme, origen, list(avisos), conteos)
    wb.active = wb.sheetnames.index('LEEME')
    for ws in wb.worksheets:
        ws.sheet_view.tabSelected = ws.title == 'LEEME'
    wb.save(path_out)


def leer_control(opciones, prog, aviso):
    """Las cifras de control de `--control CAMPAÑA=KG` como filas de la hoja Campañas. Avisa si una no coincide con la suma de Programacion (la carga la rechazaría)."""
    filas = []
    for o in opciones:
        camp, _, kg = o.partition('=')
        if not re.fullmatch(r'\d{2}/\d{2}', camp.strip()) or not kg.strip().replace('.', '', 1).isdigit():
            sys.exit(f'ERROR: --control debe ser CAMPAÑA=KG (por ejemplo 26/27=18727481), no «{o}».')
        camp, kg = camp.strip(), float(kg)
        filas.append({'Campaña': camp, 'Kg_Control': kg})
        suma = sum((r['t'] or 0) * 1000 for r in prog if r['Campaña'] == camp)
        if abs(suma - kg) > 1:
            aviso(f'Cifra de control de {camp}: {kg:,.0f} kg, pero Programacion suma {suma:,.0f} kg: la carga rechazaría este archivo.')
    return filas


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description='Genera el archivo estandarizado del presupuesto y su plantilla.')
    ap.add_argument('--forecast', default=os.path.join(here, 'automatización del forecast.xlsx'))
    ap.add_argument('--siembra', default=os.path.join(here, 'Fechas_Siembra.xlsx'))
    ap.add_argument('--matriz', default=None, help='Excel F-PYA.001 (o cualquiera con el bloque de la matriz de poda)')
    ap.add_argument('--salida', default=os.path.join(here, f'Presupuesto_Estandar_{dt.date.today():%Y-%m-%d}.xlsx'))
    ap.add_argument('--plantilla', default=os.path.join(here, 'Plantilla_Presupuesto_Estandar_v1.xlsx'))
    ap.add_argument('--solo-plantilla', action='store_true')
    ap.add_argument('--control', action='append', default=[], metavar='CAMPAÑA=KG', help='cifra oficial de una campaña (se repite: --control 26/27=18727481 --control 27/28=32326230); va a la hoja Campañas y la carga la usa de control')
    a = ap.parse_args()

    build(a.plantilla, wish_labels=None)
    print(f'Plantilla: {a.plantilla}')
    if a.solo_plantilla:
        return

    for p in (a.forecast, a.siembra, a.matriz):
        if p and os.path.abspath(p) in (os.path.abspath(a.salida), os.path.abspath(a.plantilla)):
            sys.exit('ERROR: la salida no puede ser uno de los archivos de origen.')
    aviso = Aviso()
    prog, curva, tiempos, exec_, wish = read_forecast(a.forecast, aviso)
    siembra = read_siembra(a.siembra, aviso) if a.siembra and os.path.exists(a.siembra) else []
    if not siembra:
        aviso('Sin fechas de siembra: la hoja Fechas_Siembra queda vacía.')
    matriz = read_matriz(a.matriz, aviso) if a.matriz else []
    if not a.matriz:
        aviso('Sin matriz de poda (no se indicó el F-PYA.001 con --matriz): la hoja Matriz_Poda queda vacía.')
    unificar_variedad(exec_, prog, aviso, 'Curvas en ejecución')
    unificar_variedad(siembra, prog, aviso, 'Fechas_Siembra')
    unificar_variedad(matriz, prog, aviso, 'Matriz_Poda')
    revisar(prog, curva, tiempos, exec_, wish, siembra, matriz, aviso)

    # Rótulos de la fila 1 de Wish List («Año 1», «Año 2»), tal como vienen.
    wl = None
    wbv = openpyxl.load_workbook(a.forecast, data_only=True)
    name = next((n for n in wbv.sheetnames if 'wish' in clean(n)), None)
    if name:
        first = [c.value for c in wbv[name][1]]
        if not any(clean(v) in ('ano', 'criterio') for v in first):
            wl = [None] * len(WISH_HEAD) + [None] * len(WEEKS_CAMPAIGN)
            head2 = [c.value for c in wbv[name][2]]
            for j, h in enumerate(head2):
                if isinstance(h, (int, float)) and int(h) in WEEKS_CAMPAIGN and j < len(first):
                    pos = len(WISH_HEAD) + WEEKS_CAMPAIGN.index(int(h))
                    if wl[pos] is None:
                        wl[pos] = first[j]
    origen = {'Forecast': os.path.basename(a.forecast),
              'Fechas de siembra': os.path.basename(a.siembra) if siembra else '—',
              'Matriz de poda': os.path.basename(a.matriz) if a.matriz else '—'}
    campanias = leer_control(a.control, prog, aviso)
    build(a.salida, prog, curva, tiempos, exec_, wish, siembra, matriz, origen, aviso.items, wish_labels=wl, campanias=campanias)
    sys.stdout.reconfigure(encoding='utf-8')  # la consola de Windows (cp1252) no imprime «→» de los avisos
    print(f'Archivo estandarizado: {a.salida}')
    print(f'Avisos ({len(aviso.items)}):')
    for x in aviso.items:
        print('  -', x)


if __name__ == '__main__':
    main()
