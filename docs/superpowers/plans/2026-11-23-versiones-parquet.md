# Versiones de la base en parquet: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guardar la base completa del dashboard como versiones en parquet para conservar el histórico al cargar datos nuevos, y poder comparar, restaurar y eliminar versiones desde «Carga de Datos».

**Architecture:** Un módulo nuevo `versiones_bd.py` guarda cada versión como una carpeta `datos/versiones/<id>/` con un parquet por hoja de entrada del cargador, el histórico y el trabajo de la persona. El cargador (`cargar_datos.py`) se parte en «leer» y «aplicar» (`aplicar_hojas`), de modo que cargar, restaurar y comparar reutilizan el mismo código y los mismos controles. El servidor expone `/api/versiones`; la página suma un panel «Versiones» (`versionesBD.js`) que compara con una curva punteada y una tabla de diferencias.

**Tech Stack:** Python 3 portable (`python_portable`), SQLite, `pyarrow` 24 (ya incluido), `http.server`; JavaScript clásico sin bundler, ECharts, Tabulator y el motor de Excel propio (`exportarExcel.js`).

**Diseño aprobado:** `docs/superpowers/specs/2026-11-23-versiones-parquet-design.md`. Lo que este plan cambia respecto del diseño está en la Tarea 13.

---

## Reglas de este proyecto (leer antes de empezar)

- **No hay git** en este proyecto (el `git` del equipo falla con «dubious ownership» y los documentos dicen que no se usa). En lugar de commits, **cada tarea termina corriendo sus pruebas** y la Tarea 13 anota todo en `docs/CAMBIOS_2026-10-07.md`. No hagas commits.
- **Nunca modifiques ni borres `datos/dashboard.db`** ni los Excel de `archivos/`. Todas las pruebas usan bases temporales. Solo la Tarea 14 toca la base real y **pide permiso antes**.
- **Al cambiar un `.js` o `.css`, sube en 1 su `?v=N`** en `index.html`. Los números cambian porque otras sesiones también editan: lee el valor actual con `grep -n "archivo.js" index.html` y suma 1; no copies los números de este plan.
- **Saltos de línea:** `docs/CAMBIOS_2026-10-07.md` es CRLF, todo lo demás LF. La herramienta Edit los conserva.
- **Pruebas de Python:** `python_portable/python.exe -I docs/herramientas/test_versiones_bd.py` (desde la carpeta del proyecto). Imprimen `OK` o `FALLA` por comprobación y terminan con `TODO BIEN`.
- **aislop** corre solo después de cada edición: arregla lo que marque en las líneas que tocaste (funciones de más de 80 líneas, más de 6 parámetros, `.get(..., {})` encadenado).
- Responder en español, textos de pantalla en español simple.

## Validación previa de este plan (23/11/2026)

Antes de entregarlo se comprobó que los pasos funcionan, sin tocar el proyecto: se extrajo su código y se aplicó en una **copia aislada** del proyecto.

- **Python (Tareas 1 a 8):** todas las ediciones se aplican limpio sobre el código real y `test_versiones_bd.py` termina en `TODO BIEN` (siete bloques, unas 70 comprobaciones).
- **Con una copia de la base real:** la conversión base → versión → base es fiel (todos los controles pasan; `cosecha_semana` 8.385, `poda_real` 301, `detalle_excel` 247; la huella es estable). Cargar el estándar de noviembre **sin BI ni parquet** deja `27/28 = 32.326.230` y el histórico intacto, `diferencias` contra la versión de agosto da `−7.100.646` kg (37 bloques en `cambio`, 2 `nuevo` y 2 `quitado`, otras campañas sin cambio) y restaurar agosto vuelve a `39.426.876`.
- **JavaScript (Tareas 9 a 12):** la sintaxis de `versionesBD.js` (con todas sus ediciones) y de `probar_versiones.js` pasa `node --check`. **No se ejecutó en el navegador**: eso es lo que verifican los pasos de las Tareas 9 a 12.

## Estructura de archivos

| Archivo | Acción | Responsabilidad |
|---|---|---|
| `lectura_estandar.py` | Crear (Tarea 1) | Lee la base y arma las hojas del presupuesto en el formato que usa la página. Sale de `servidor.py` sin cambiar su comportamiento |
| `versiones_bd.py` | Crear (Tareas 2, 4, 5, 6, 7) | Versiones en parquet: guardar, listar, leer, eliminar, podar, convertir la base, restaurar, comparar |
| `cargar_datos.py` | Modificar (Tareas 3, 5) | `aplicar_hojas` (escribe + controla) y `actualizar` con versión de seguridad e histórico conservado |
| `servidor.py` | Modificar (Tareas 1, 8) | Importa `lectura_estandar`; rutas `/api/versiones` |
| `versionesBD.js` | Crear (Tareas 9, 10, 11) | Panel «Versiones», comparar y tabla de diferencias |
| `versiones.css` | Crear (Tarea 9) | Estilos del panel y de la tabla |
| `datosBD.js` | Modificar (Tarea 10) | Expone `armarPresupuesto` |
| `escenario.js` | Modificar (Tarea 10) | Una línea que agrega la curva de la versión al gráfico semanal |
| `index.html` | Modificar (Tareas 9, 11) | Panel, ventana de diferencias, carga de scripts y versiones |
| `docs/herramientas/test_versiones_bd.py` | Crear (Tareas 2-8) | Pruebas de Python |
| `docs/herramientas/probar_versiones.js` | Crear (Tarea 12) | Prueba de la página (consola) |

---

### Task 0: Línea base antes de tocar nada

**Files:** ninguno (solo se ejecuta y se anota).

- [ ] **Step 1: Correr las pruebas de Python que existen y anotar el resultado**

```bash
for t in test_trabajo_bd test_podas test_historico_qali test_detalle_excel test_cargar_datos test_cargar_historicos; do echo "=== $t"; timeout 200 python_portable/python.exe -I docs/herramientas/$t.py 2>&1 | tail -2; done
```

Expected: `test_trabajo_bd`, `test_historico_qali` y `test_detalle_excel` terminan con `TODO BIEN`; `test_podas` imprime `leer_podas: ok`; `test_cargar_datos` y `test_cargar_historicos` **fallan con `KeyError`** porque `archivos/` ya no trae el estándar ni el BI (es un fallo anterior, no tuyo; no lo arregles).

- [ ] **Step 2: Guardar una foto de lo que hoy entrega `leer_estandar` (solo lectura de `datos/dashboard.db`)**

```bash
python_portable/python.exe -I -c "import sys, json; sys.path.insert(0, '.'); import servidor; json.dump(servidor.leer_estandar('datos/dashboard.db'), open('docs/superpowers/plans/_estandar_antes.json', 'w', encoding='utf-8'), ensure_ascii=False, sort_keys=True); print('foto guardada')"
```

Expected: `foto guardada`. Esta foto se compara en la Tarea 1 y se borra al terminarla.

---

### Task 1: Mover la lectura del estándar a `lectura_estandar.py`

`versiones_bd.py` necesita `leer_estandar` y hoy vive en `servidor.py`. Importarlo de ahí sería circular, así que se mueve sin cambiar una coma de su comportamiento.

**Files:**
- Create: `lectura_estandar.py`
- Modify: `servidor.py` (quitar de la línea `SQL_PROGRAMACION = '''` a la anterior a `def resumen_historico`; agregar un `import`)

- [ ] **Step 1: Crear `lectura_estandar.py`**

```python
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
```

- [ ] **Step 2: Quitar ese bloque de `servidor.py` y dejar un `import`**

El bloque va desde la línea `SQL_PROGRAMACION = '''` hasta la línea anterior a `def resumen_historico(ruta, filas):`. Este script lo corta por esas dos marcas:

```bash
python_portable/python.exe -I - <<'EOF'
p = 'servidor.py'
s = open(p, encoding='utf-8').read()
i = s.index('SQL_PROGRAMACION = ' + "'" * 3)
j = s.index('def resumen_historico(ruta, filas):')
imp = ('from lectura_estandar import SQL_CURVA, SQL_EJECUCION, SQL_PROGRAMACION, SQL_TIEMPOS, SQL_WISH, detalle_excel, leer_detalle, leer_estandar, semanas  '
       '# noqa: E402,F401 (se movieron a lectura_estandar.py; se siguen exponiendo aquí)\n\n\n')
open(p, 'w', encoding='utf-8', newline='\n').write(s[:i] + imp + s[j:])
print('ok')
EOF
```

Expected: `ok`.

- [ ] **Step 3: Comprobar que lo que entrega `leer_estandar` no cambió**

```bash
python_portable/python.exe -I -c "import sys, json; sys.path.insert(0, '.'); import servidor; a = json.load(open('docs/superpowers/plans/_estandar_antes.json', encoding='utf-8')); b = json.loads(json.dumps(servidor.leer_estandar('datos/dashboard.db'), ensure_ascii=False, sort_keys=True)); print('IGUAL' if a == b else 'DISTINTO')"
```

Expected: `IGUAL`. Si dice `DISTINTO`, deshaz el paso 2 (vuelve a pegar el bloque) y revisa que `lectura_estandar.py` sea copia exacta.

- [ ] **Step 4: Correr las pruebas que dependen de esas funciones y borrar la foto**

```bash
for t in test_detalle_excel test_historico_qali; do echo "=== $t"; python_portable/python.exe -I docs/herramientas/$t.py 2>&1 | tail -1; done
rm docs/superpowers/plans/_estandar_antes.json
```

Expected: ambas terminan en `TODO BIEN`.

---

### Task 2: `versiones_bd.py` — formato parquet, guardar, listar, leer, eliminar

**Files:**
- Create: `versiones_bd.py`
- Create: `docs/herramientas/test_versiones_bd.py`

- [ ] **Step 1: Escribir la prueba (falla porque `versiones_bd` no existe)**

Crear `docs/herramientas/test_versiones_bd.py`:

```python
"""
Prueba de las versiones de la base en parquet (versiones_bd.py). Usa bases temporales en una carpeta temporal: nunca toca datos/dashboard.db.

Comprueba, en orden:
  1. Guardar, leer, listar, eliminar, versiones dañadas y el tope de 5 automáticas.
  (cada tarea del plan agrega su bloque antes de la marca final)

Uso (desde la carpeta del proyecto):  python_portable\\python.exe -I docs\\herramientas\\test_versiones_bd.py
"""
import copy
import datetime as dt
import json
import os
import sqlite3
import sys
import tempfile
import warnings

import pyarrow.parquet as pq

warnings.filterwarnings('ignore')
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
sys.path.insert(0, RAIZ)
import cargar_datos  # noqa: E402
import trabajo_bd  # noqa: E402
import versiones_bd  # noqa: E402

fallas = []
KG_DEMO = 3500  # kg de 26/27 de hojas_demo: el control «Base oficial» del cargador se prueba con esta cifra y no con la real (18.727.481)


def ok(cond, msg):
    print(('  OK    ' if cond else '  FALLA ') + msg)
    if not cond:
        fallas.append(msg)


def hojas_demo(kg_extra=0.0, poda=5):
    """Un presupuesto mínimo (3 bloques en 26/27 y 27/28) con todo lo que lee el cargador, más histórico y podas. `kg_extra` suma toneladas a ACP Mód. 1 de 27/28."""
    def p(anio, fundo, mod, var, cond, ha, plantas, t, poda_, lic, std):
        return {'Año': anio, 'Campaña': f'{anio}/{anio + 1}', 'Fundo': fundo, 'Mód': mod, 'Variedad': var, 'Condición': cond, 'ha': ha, 'kg/Planta': t * 1000 / plantas,
                'Plantas': plantas, 't': t, 'Poda': poda_, 'Instalación': None, 'Licenciatario': lic, 'Licenciatario STD': std, 'Sector': None, 'Transición': None,
                'Inicio Cosecha': None, 'Poda fin': None}
    # Los módulos van como texto: un parquet guarda un solo tipo por columna y pasa a texto los módulos mezclados (1, 9.1, «I+D»); así lo leído es idéntico a lo guardado.
    P = [p(26, 'ACP', '1', 'Sekoya Pop', 'Convencional', 10.0, 1000, 2.0, poda, 'NORTH BAY', 'SEKOYA'),
         p(26, 'ACP', '2', 'Magica', 'Orgánico', 5.0, 500, 1.0, 6, 'OZ BLUE', 'OZ BLUE'),
         p(26, 'QALI', 'Q1', 'Rocio', 'Orgánico', 3.0, 300, 0.5, 2, 'HORTIFRUT', 'HORTIFRUT'),
         p(27, 'ACP', '1', 'Sekoya Pop', 'Convencional', 10.0, 1000, 3.0 + kg_extra, poda, 'NORTH BAY', 'SEKOYA'),
         p(27, 'ACP', '2', 'Magica', 'Orgánico', 5.0, 500, 1.5, 6, 'OZ BLUE', 'OZ BLUE'),
         p(27, 'QALI', 'Q1', 'Rocio', 'Orgánico', 3.0, 300, 0.7, 2, 'HORTIFRUT', 'HORTIFRUT')]
    perfiles = [('ACP', 'Sekoya Pop', poda), ('ACP', 'Magica', 6)]
    return {
        'P': P,
        'C': [{'Fundo': f, 'Variedad': v, 'Sem_Poda': sp, 'Item': i + 1, 'Curva': c, 'Sector': None} for f, v, sp in perfiles for i, c in enumerate((0.1, 0.2, 0.3, 0.4))],
        'T': [{'Fundo': f, 'Variedad': v, 'Sem_Poda': sp, 'Semanas_de_Formación': 24, 'Semanas_de_Cosecha': 4, 'Semana_Campaña': 52} for f, v, sp in perfiles],
        'S': [{'Fundo': 'ACP', 'Módulo': '1', 'Variedad': 'Sekoya Pop', 'Siembra': dt.datetime(2019, 5, 1)}],
        'M': [{'Variedad': 'Sekoya Pop', 'Semana': w, 'Año Frío': 1.0, 'Año Neutral': 1.0, 'Año Caliente': 0.9} for w in (1, 2, 3)],
        'D': [{'empresa': 'ACP', 'module': '1', 'variety': 'Sekoya Pop', 'campaign': '25/26', 'poda': 5, 'semCamp': 52, 'cond': 'Convencional', 'kg': 1000.0, 'tha': 1.0, 'kpl': 1.0}],
        'E': [{'Año': 27, 'Módulo': 'Q1', 'Variedad': 'Rocio', 'sem': {17: 0.5, 18: 0.5}}],
        'W': [{'Año': 27, 'Criterio': 'Total', 'Condicion': 'Convencional', 'Aporte': 0.5, 'STD': 'SEKOYA', 'Detallado': 'NORTH BAY', 'sem': {17: 0.5, 18: 0.5}}],
        'H': [('25/26', '1', 'Sekoya Pop', '', 20, 300.0), ('26/27', '1', 'Sekoya Pop', '', 20, 500.0), ('26/27', '1', 'Sekoya Pop', '', 21, 700.0)],
        'HP': [('25/26', '1', 'Sekoya Pop', '', 300.0, 10.0, 1000), ('26/27', '1', 'Sekoya Pop', '', 1200.0, 10.0, 1000)],
        'PR': [{'serie': 'Real', 'fundo': 'ACP', 'campania': '26/27', 'sector': '', 'modulo': '1', 'variedad': 'Sekoya Pop', 'anio': 2026, 'semana': 5}],
        'formato': 'Formato estándar v1 (demo)', 'matriz_origen': None, 'detalle_origen': 'demo.xlsx', 'bi': 'BI_demo.db', 'podas': 'podas_demo.parquet', 'podas_descartadas': 0,
    }


tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)  # en Windows una conexión sin cerrar bloquea el borrado


def base_nueva(nombre):
    """Una base vacía con el esquema vigente en <tmp>/<nombre>/dashboard.db (sus versiones quedan en <tmp>/<nombre>/versiones/)."""
    ruta = os.path.join(tmp.name, nombre, 'dashboard.db')
    trabajo_bd.abrir_base(ruta).close()
    return ruta


def carpeta_de(db_ruta, vid):
    return os.path.join(os.path.dirname(db_ruta), 'versiones', vid)


print('1. Guardar, leer, listar y eliminar')
ok(versiones_bd._columna([1, 9.1, 'I+D']) == ['1', '9.1', 'I+D'], 'una columna con tipos mezclados (módulos 1, 9.1, I+D) pasa a texto')
ok(versiones_bd._columna([1.0, 2.5, None]) == [1.0, 2.5, None] and versiones_bd._columna([1, 2]) == [1, 2], 'las columnas numéricas se quedan como están')
db1 = base_nueva('a')
orig = hojas_demo()
m = versiones_bd.guardar(db1, orig, 'Ppto de prueba', 'con_nombre', 'prueba')
ok(m['tipo'] == 'con_nombre' and m['nombre'] == 'Ppto de prueba', 'el manifiesto trae el nombre y el tipo')
ok(m['kg'] == {'26/27': 3500, '27/28': 5200}, f"kg por campaña {m['kg']}")
esperados = {'manifiesto.json'} | {n + '.parquet' for n in versiones_bd.ARCHIVOS_DATOS}
ok(set(os.listdir(carpeta_de(db1, m['id']))) == esperados, 'la carpeta trae un parquet por tabla y el manifiesto')
leida = versiones_bd.leer(db1, m['id'])
ok(versiones_bd._tablas_de(leida) == versiones_bd._tablas_de(orig), 'leer devuelve las mismas tablas que se guardaron')
ok(leida['E'][0]['sem'] == {17: 0.5, 18: 0.5} and isinstance(leida['H'][0], tuple), 'las curvas por semana y el histórico vuelven con su forma')
ok(leida['bi'] == 'BI_demo.db' and leida['detalle_origen'] == 'demo.xlsx' and leida['podas'] == 'podas_demo.parquet', 'el origen (BI, detalle, podas) vuelve en la lectura')
ok([v['id'] for v in versiones_bd.listar(db1)] == [m['id']], 'listar muestra la versión')

a1 = versiones_bd.guardar_automatica(db1, orig, 'carga 1')
a2 = versiones_bd.guardar_automatica(db1, orig, 'carga 2')
ok(a1['id'] == a2['id'], 'una automática igual a la anterior no se repite')
for i in range(1, 8):
    versiones_bd.guardar_automatica(db1, hojas_demo(kg_extra=i), f'carga {i + 2}')
lista = versiones_bd.listar(db1)
ok(sum(1 for v in lista if v['tipo'] == 'automatica') == versiones_bd.MAX_AUTOMATICAS, 'quedan solo las últimas 5 automáticas')
ok(any(v['id'] == m['id'] for v in lista), 'la versión con nombre no se borra sola')
ok(versiones_bd.ultima(db1)['kg']['27/28'] == 12200, 'ultima() es la automática más reciente')

dan = versiones_bd.guardar(db1, orig, 'Dañada', 'con_nombre')
os.remove(os.path.join(carpeta_de(db1, dan['id']), 'tiempos.parquet'))
ok(next(v for v in versiones_bd.listar(db1) if v['id'] == dan['id'])['danada'] is True, 'una carpeta sin un parquet aparece como dañada')
for hacer, que in ((lambda: versiones_bd.leer(db1, dan['id']), 'leer una dañada'), (lambda: versiones_bd.leer(db1, '../x'), 'un id con ../'), (lambda: versiones_bd.leer(db1, 'no-existe'), 'un id que no existe')):
    try:
        hacer()
        ok(False, f'{que} debía dar VersionInvalida')
    except versiones_bd.VersionInvalida as e:
        ok(True, f'{que} da VersionInvalida ({e.codigo})')
versiones_bd.eliminar(db1, dan['id'])
ok(not os.path.exists(carpeta_de(db1, dan['id'])), 'eliminar borra la carpeta')

con = sqlite3.connect(db1)
con.execute("insert into precio(condicion, semana, usd_kg) values('Convencional', 1, 3.5)")
con.commit()
con.close()
tm = versiones_bd.guardar(db1, orig, 'Con trabajo', 'con_nombre', trabajo=versiones_bd._trabajo(db1))
ok(set(os.listdir(carpeta_de(db1, tm['id']))) == esperados | {n + '.parquet' for n in versiones_bd.ARCHIVOS_TRABAJO}, 'con trabajo, la carpeta suma sus parquets')
ok(pq.read_table(os.path.join(carpeta_de(db1, tm['id']), 'precios.parquet')).num_rows == 1, 'solo se guardan las semanas que tienen precio')

# <<<FIN DE LAS PRUEBAS>>>
tmp.cleanup()
print('TODO BIEN' if not fallas else f'FALLARON {len(fallas)}: ' + '; '.join(fallas))
sys.exit(1 if fallas else 0)
```

- [ ] **Step 2: Correr y ver que falla**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -3
```

Expected: `ModuleNotFoundError: No module named 'versiones_bd'`.

- [ ] **Step 3: Crear `versiones_bd.py` (núcleo)**

```python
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
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sqlite3
import sys
import unicodedata

import pyarrow as pa
import pyarrow.parquet as pq

RAIZ = os.path.dirname(os.path.abspath(__file__))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)  # el Python portable (modo embebido) no incluye la carpeta del script
import trabajo_bd  # noqa: E402
from trabajo_bd import VERSION_ESQUEMA  # noqa: E402

MAX_AUTOMATICAS = 5
# (archivo parquet, clave de la lista en `hojas`) de las hojas que son una lista de filas tal cual
TABLAS_PLANAS = (('programacion', 'P'), ('curva_proyectada', 'C'), ('tiempos', 'T'), ('fechas_siembra', 'S'), ('matriz_poda', 'M'), ('detalle_excel', 'D'), ('poda_real', 'PR'))
ARCHIVOS_DATOS = ('programacion', 'curva_proyectada', 'tiempos', 'fechas_siembra', 'matriz_poda', 'detalle_excel', 'poda_real',
                  'curvas_ejecucion', 'wish_list', 'cosecha_semana', 'cosecha_productividad')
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
    """datos/versiones/, junto a la base."""
    return os.path.join(os.path.dirname(os.path.abspath(db_ruta)), 'versiones')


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
    o = m['origen']
    hojas.update(formato=o['formato'] or '(versión guardada)', matriz_origen=o['matriz_origen'], detalle_origen=o['detalle_origen'], bi=o['bi'], podas=o['podas'], podas_descartadas=0)
    return hojas


def eliminar(db_ruta, vid):
    shutil.rmtree(_ruta_version(db_ruta, vid))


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


# --- FIN versiones_bd ---
```

- [ ] **Step 4: Correr y ver que pasa**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -25
```

Expected: todas las líneas `OK` y `TODO BIEN`. Si una línea dice `FALLA`, lee su mensaje: lo más probable es un tipo mezclado en una columna (revisa `_columna`).

---

### Task 3: `cargar_datos.aplicar_hojas` — partir «leer» de «aplicar»

Hoy `actualizar` lee los archivos y escribe en la base en una sola función. Se extrae la parte que escribe, porque restaurar una versión necesita escribir `hojas` sin leer ningún Excel.

**Files:**
- Modify: `cargar_datos.py` (la función `actualizar`, líneas ~376-442)
- Modify: `docs/herramientas/test_versiones_bd.py`

- [ ] **Step 1: Agregar la prueba (antes de la marca final)**

Reemplazar la línea `# <<<FIN DE LAS PRUEBAS>>>` por:

```python
print('2. aplicar_hojas escribe unas hojas en la base con los controles de siempre')
db2 = base_nueva('b')
inf = cargar_datos.aplicar_hojas(db2, hojas_demo(), 'demo.xlsx', 'huella-demo', [], KG_DEMO)
ok(inf['estado'] == 'cargado' and inf['ok'], f"estado {inf['estado']}" + ('' if inf['ok'] else ': ' + '; '.join(c['nombre'] for c in inf['controles'] if not c['ok'] and c['grave'])))
ok(inf['kg'].get('26/27') == 3500 and inf['kg'].get('27/28') == 5200, f"kg por campaña {inf['kg']}")
ok(inf['tablas']['cosecha_semana'] == 3 and inf['tablas']['poda_real'] == 1 and inf['tablas']['detalle_excel'] == 1, 'trae el histórico, las podas y el detalle')
malo = cargar_datos.aplicar_hojas(db2, hojas_demo(kg_extra=1), 'malo.xlsx', 'h2', [], 9999)
ok(malo['estado'] == 'fallo' and not malo['ok'], 'un control grave roto (kg 26/27 ≠ oficial) da «fallo»')
con = sqlite3.connect(db2)
ok(abs(con.execute('select sum(toneladas) from programacion_tramo').fetchone()[0] - 8.7) < 1e-9, 'y la base anterior queda intacta (rollback)')
con.close()

# <<<FIN DE LAS PRUEBAS>>>
```

(`8.7` = 3.5 t de 26/27 + 5.2 t de 27/28 del presupuesto demo.)

- [ ] **Step 2: Correr y ver que falla**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -4
```

Expected: `AttributeError: module 'cargar_datos' has no attribute 'aplicar_hojas'`.

- [ ] **Step 3: Agregar `aplicar_hojas` justo antes de `def actualizar`**

Insertar con Edit (reemplazar `def actualizar(db_ruta, carpeta_archivos, xlsx=None, fpya=None, forzar=False, bi=None, podas=None):` por el bloque siguiente, que incluye esa misma línea de definición ya con el parámetro nuevo `kg_oficial`):

```python
def aplicar_hojas(db_ruta, hojas, nombre_origen, h, avisos, kg_oficial=None, t0=None):
    """Escribe `hojas` (lo que dan leer_hojas, el BI y el parquet de podas, o una versión guardada) en la base, en UNA transacción: borra las tablas de datos, las vuelve a escribir y corre
    los controles; si falla uno grave, deshace todo. `nombre_origen` y `h` (huella) quedan anotados en la tabla `carga`. Devuelve el informe con estado 'cargado' o 'fallo'."""
    kg_oficial = KG_26_27_OFICIAL if kg_oficial is None else kg_oficial
    t0 = t0 or time.time()
    if os.path.exists(db_ruta) and hay_trabajo(db_ruta):
        respaldar(db_ruta, 'antes_de_carga')  # escenarios y precios nunca se tocan, pero una copia cuesta poco (se guardan las últimas 5)
    db = abrir_base(db_ruta)
    esc = Escritor(db)
    try:
        db.execute('begin')
        for t in TABLAS_DATOS:
            db.execute(f'delete from {t}')
        esc.escribir(hojas)
        controles = controles_datos.controlar(db, hojas, esc, kg_oficial)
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


def actualizar(db_ruta, carpeta_archivos, xlsx=None, fpya=None, forzar=False, bi=None, podas=None, kg_oficial=None):
```

- [ ] **Step 4: Cambiar el final de `actualizar` para que use `aplicar_hojas`**

Dentro de `actualizar`, el bloque que va desde `    if os.path.exists(db_ruta) and hay_trabajo(db_ruta):` hasta `    return informe` (justo antes de `def _informe`) son ~30 líneas que ahora viven en `aplicar_hojas`. Para no depender de copiar ese bloque a mano, este script lo corta por sus marcas (busca la primera coincidencia **después** de `def actualizar(`, así que no toca la copia que está dentro de `aplicar_hojas`):

```bash
python_portable/python.exe -I - <<'EOF'
p = 'cargar_datos.py'
s = open(p, encoding='utf-8').read()
a = s.index('def actualizar(')
i = s.index('    if os.path.exists(db_ruta) and hay_trabajo(db_ruta):', a)
j = s.index('\n\n\ndef _informe(', i)
nuevo = '    return aplicar_hojas(db_ruta, hojas, os.path.basename(xlsx), h, avisos, kg_oficial, t0)'
open(p, 'w', encoding='utf-8', newline='\n').write(s[:i] + nuevo + s[j:])
print('ok')
EOF
```

Expected: `ok`. Y en el docstring de `actualizar`, agrega al final de la línea que describe los parámetros: ``; `kg_oficial`: la cifra de control de 26/27 (por defecto KG_26_27_OFICIAL; las pruebas usan otra)``.

- [ ] **Step 5: Correr las pruebas**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -12
python_portable/python.exe -I -c "import sys; sys.path.insert(0, '.'); import cargar_datos; print('cargar_datos importa bien')"
```

Expected: el bloque 2 con todo `OK`, `TODO BIEN`, y `cargar_datos importa bien`.

---

### Task 4: `versiones_bd.exportar_desde_base` — conversión única (base → hojas)

La base de hoy se cargó antes de que existieran las versiones y ya no tiene el BI ni el parquet de podas. Para crear su primera versión hay que reconstruir las listas del cargador desde sus tablas. Se prueba con **ida y vuelta**: base → hojas → base → hojas debe dar el mismo contenido.

**Files:**
- Modify: `versiones_bd.py`
- Modify: `docs/herramientas/test_versiones_bd.py`

- [ ] **Step 1: Agregar la prueba (antes de la marca final)**

Reemplazar `# <<<FIN DE LAS PRUEBAS>>>` por:

```python
print('3. Conversión única: base → hojas → base')
dbA = base_nueva('c')
cargar_datos.aplicar_hojas(dbA, hojas_demo(), 'demo.xlsx', 'h1', [], KG_DEMO)
expA = versiones_bd.exportar_desde_base(dbA)
ok(len(expA['P']) == 6 and len(expA['H']) == 3 and len(expA['HP']) == 2 and len(expA['PR']) == 1 and len(expA['D']) == 1, 'la exportación trae todas las filas')
ok(expA['E'][0]['sem'] == {17: 0.5, 18: 0.5} and expA['W'][0]['sem'] == {17: 0.5, 18: 0.5}, 'las curvas por semana vuelven con semanas enteras')
dbB = base_nueva('d')
infB = cargar_datos.aplicar_hojas(dbB, expA, 'exportada', 'h2', [], KG_DEMO)
ok(infB['ok'], 'la base se vuelve a cargar con lo exportado y pasa los controles' + ('' if infB['ok'] else ': ' + '; '.join(c['nombre'] for c in infB['controles'] if not c['ok'] and c['grave'])))
expB = versiones_bd.exportar_desde_base(dbB)
ok(versiones_bd.huella_hojas(expA) == versiones_bd.huella_hojas(expB), 'exportar de nuevo da el mismo contenido (la ida y vuelta es estable)')
infA = cargar_datos.aplicar_hojas(base_nueva('e'), hojas_demo(), 'demo.xlsx', 'h1', [], KG_DEMO)
ok(infB['tablas'] == infA['tablas'] and infB['kg'] == infA['kg'], 'mismas filas por tabla y mismos kg que la carga original')

# <<<FIN DE LAS PRUEBAS>>>
```

- [ ] **Step 2: Correr y ver que falla**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -3
```

Expected: `AttributeError: module 'versiones_bd' has no attribute 'exportar_desde_base'`.

- [ ] **Step 3: Implementar**

En `versiones_bd.py`, con Edit: agregar el import. Reemplazar

```python
import trabajo_bd  # noqa: E402
from trabajo_bd import VERSION_ESQUEMA  # noqa: E402
```

por

```python
import lectura_estandar  # noqa: E402
import trabajo_bd  # noqa: E402
from trabajo_bd import VERSION_ESQUEMA  # noqa: E402
```

Y reemplazar la línea `# --- FIN versiones_bd ---` por:

```python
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
    finally:
        con.close()
    informe = json.loads(fila[0]) if fila else {}
    return {
        'P': est['programacion'], 'C': est['curva_proyectada'], 'T': est['tiempos'], 'S': est['fechas_siembra'], 'M': est['matriz_poda'], 'D': est['detalle_excel'],
        'E': [{'Año': e['Año'], 'Módulo': e['Módulo'], 'Variedad': e['Variedad'], 'sem': {int(s): v for s, v in e['semanas'].items()}} for e in est['curvas_ejecucion']],
        'W': [{'Año': w['Año'], 'Criterio': w['Criterio'], 'Condicion': w['Condicion'], 'Aporte': w['Aporte_Licenciatario'], 'STD': w['Licenciatario_STD'],
               'Detallado': w['Licenciatario_Detallado'], 'sem': {int(s): v for s, v in w['semanas'].items()}} for w in est['wish_list']],
        'H': cosecha, 'HP': productividad, 'PR': podas,
        'formato': informe.get('formato', '(desde la base)'), 'matriz_origen': informe.get('matriz'), 'detalle_origen': informe.get('detalle'),
        'bi': informe.get('bi'), 'podas': informe.get('podas'), 'podas_descartadas': 0,
    }


# --- FIN versiones_bd ---
```

- [ ] **Step 4: Correr y ver que pasa**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -12
```

Expected: el bloque 3 con todo `OK` y `TODO BIEN`. Si «exportar de nuevo da el mismo contenido» falla, imprime `[k for k in versiones_bd._tablas_de(expA) if versiones_bd._tablas_de(expA)[k] != versiones_bd._tablas_de(expB)[k]]` para ver qué tabla difiere (lo normal: un tipo, por ejemplo `Mód` en texto contra número).

---

### Task 5: `actualizar` guarda el «antes», conserva el histórico y guarda el «después»

**Files:**
- Modify: `versiones_bd.py`
- Modify: `cargar_datos.py`
- Modify: `docs/herramientas/test_versiones_bd.py`

- [ ] **Step 1: Agregar la prueba (antes de la marca final)**

Reemplazar `# <<<FIN DE LAS PRUEBAS>>>` por:

```python
print('4. Una recarga sin BI ni parquet conserva el histórico (cargar_datos.actualizar)')
db5 = base_nueva('f')
cargar_datos.aplicar_hojas(db5, hojas_demo(), 'demo.xlsx', 'h1', [], KG_DEMO)  # la base «de hoy»: con histórico y sin versiones todavía
carpeta_arch = os.path.join(tmp.name, 'archivos')
os.makedirs(carpeta_arch)
with open(os.path.join(carpeta_arch, 'Presupuesto_Estandar_demo.xlsx'), 'wb') as f:
    f.write(b'no es un excel de verdad: leer_hojas se sustituye en la prueba')
nuevas = hojas_demo(kg_extra=2)
nuevas.update(H=[], HP=[], PR=[], D=[], bi=None, podas=None, detalle_origen=None)  # el estándar nuevo no trae histórico y sus fuentes ya no están
leer_hojas_real = cargar_datos.leer_hojas
cargar_datos.leer_hojas = lambda x, f, a: copy.deepcopy(nuevas)
try:
    inf = cargar_datos.actualizar(db5, carpeta_arch, forzar=True, kg_oficial=KG_DEMO)
finally:
    cargar_datos.leer_hojas = leer_hojas_real
ok(inf['estado'] == 'cargado' and inf['ok'], f"estado {inf['estado']}")
ok(inf['kg']['27/28'] == 7200, f"27/28 pasó a {inf['kg']['27/28']} kg (la carga nueva)")
ok(inf['tablas']['cosecha_semana'] == 3 and inf['tablas']['poda_real'] == 1 and inf['tablas']['detalle_excel'] == 1, 'el histórico, las podas y el detalle se conservaron')
ok(any('Histórico conservado' in a for a in inf['avisos']), 'el informe dice de dónde salió el histórico')
tipos = [v['tipo'] for v in versiones_bd.listar(db5)]
ok(tipos.count('automatica') == 2, f'hay dos automáticas: el estado anterior y el resultado ({tipos})')
ok(versiones_bd.ultima(db5)['kg']['27/28'] == 7200, 'la última automática es la carga nueva')

h2 = hojas_demo()
h2.update(H=[('26/27', '1', 'Sekoya Pop', '', 30, 1.0)], HP=[], PR=[], D=[])
avisos2 = []
versiones_bd.completar_historico(db5, h2, 'BI_nuevo.db', None, avisos2)  # hay BI nuevo: manda el nuevo
ok(h2['H'] == [('26/27', '1', 'Sekoya Pop', '', 30, 1.0)] and h2['PR'] and any('poda real' in a for a in avisos2) and not any('cosecha semanal' in a for a in avisos2),
   'con un BI nuevo manda el BI nuevo; lo que sigue sin archivo se completa de la versión')

# <<<FIN DE LAS PRUEBAS>>>
```

- [ ] **Step 2: Correr y ver que falla**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -3
```

Expected: `AttributeError: ... 'completar_historico'` (o un fallo del bloque 4).

- [ ] **Step 3: Agregar a `versiones_bd.py` (antes de la marca final)**

Reemplazar `# --- FIN versiones_bd ---` por:

```python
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
    por_tomar = [('H', 'cosecha semanal del BI', not bi and not hojas['H']), ('PR', 'poda real', not podas and not hojas['PR']), ('D', 'detalle del Excel', not hojas['D'])]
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
        else:
            hojas['detalle_origen'] = v['detalle_origen']


# --- FIN versiones_bd ---
```

- [ ] **Step 4: Cambiar `cargar_datos.py` (cuatro ediciones)**

(a) Import. Reemplazar `import cosecha_bi  # noqa: E402 (después de poner RAIZ en sys.path: el Python portable no incluye la carpeta del script)` por la misma línea seguida de `\nimport versiones_bd  # noqa: E402`.

(b) Versión de seguridad antes de leer. Reemplazar

```python
    avisos = []
    hojas = leer_hojas(xlsx, fpya, avisos)
```

por

```python
    avisos = []
    versiones_bd.asegurar_version_actual(db_ruta)  # el «antes»: si no se puede guardar, la excepción detiene la carga y la base sigue como estaba
    hojas = leer_hojas(xlsx, fpya, avisos)
```

(c) Histórico conservado. Son cuatro ediciones de una sola línea cada una (así no dependen de los espacios de las líneas largas). El orden importa: la asignación de `hojas['bi']` tiene que ir **antes** de `completar_historico` (que puede cambiarla) y ese aviso antes del de «Sin …».

1. Quitar de su lugar la línea de abajo (reemplazarla, junto con su salto de línea, por nada):

```python
    hojas['bi'], hojas['podas'] = (os.path.basename(f) if f else None for f in (bi, podas))
```

2. Antes de la línea que empieza `    avisos += [f'Sin {que}: {tabla} queda vacía.' for que, tabla, f in ((`, insertar (reemplazar ese comienzo por las dos líneas nuevas seguidas de él mismo):

```python
    hojas['bi'], hojas['podas'] = (os.path.basename(f) if f else None for f in (bi, podas))
    versiones_bd.completar_historico(db_ruta, hojas, bi, podas, avisos)  # sin archivo nuevo, el histórico sale de la última versión: nunca se vacía
    avisos += [f'Sin {que}: {tabla} queda vacía.' for que, tabla, f in ((
```

3. En esa misma línea `avisos += …`, reemplazar `'cosecha_semana', bi),` por `'cosecha_semana', bi or hojas['H']),`.

4. En la línea siguiente, reemplazar `'poda_real', podas)) if not f]` por `'poda_real', podas or hojas['PR'])) if not f]`.

Así «Sin BI…» y «Sin parquet de podas…» solo se avisan cuando de verdad queda vacío (ni archivo nuevo ni versión de donde tomarlo).

(d) La versión del resultado. Reemplazar `    return aplicar_hojas(db_ruta, hojas, os.path.basename(xlsx), h, avisos, kg_oficial, t0)` por:

```python
    informe = aplicar_hojas(db_ruta, hojas, os.path.basename(xlsx), h, avisos, kg_oficial, t0)
    if informe['ok']:
        versiones_bd.guardar_automatica(db_ruta, hojas, f'Carga de {os.path.basename(xlsx)}')
    return informe
```

Y en el docstring de la cabecera del archivo, en el punto 3 (`Si cambió algo: …`), agrega al final: `Antes guarda una versión del estado actual y, si falta el BI, el parquet de podas o el detalle del Excel, los toma de la última versión (versiones_bd.py); al terminar bien guarda otra con el resultado.`

- [ ] **Step 5: Correr las pruebas**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -14
```

Expected: el bloque 4 con todo `OK` y `TODO BIEN`.

---

### Task 6: `restaurar`, `guardar_con_nombre`, `operacion` y la línea de comandos

**Files:**
- Modify: `versiones_bd.py`
- Modify: `docs/herramientas/test_versiones_bd.py`

- [ ] **Step 1: Agregar la prueba (antes de la marca final)**

Reemplazar `# <<<FIN DE LAS PRUEBAS>>>` por:

```python
print('5. Restaurar, guardar con nombre y la exclusión mutua')
ok(versiones_bd.guardar_con_nombre(db5, 'Ppto base 27/28')['kg']['27/28'] == 7200, 'guardar con nombre copia lo que está cargado (la última automática)')
primera = [v for v in versiones_bd.listar(db5) if v['tipo'] == 'automatica'][-1]
ok(primera['kg']['27/28'] == 5200, 'la primera automática es el estado anterior (27/28 = 5.200 kg)')
con = sqlite3.connect(db5)
con.execute("insert into precio(condicion, semana, usd_kg) values('Convencional', 2, 4.2)")
con.commit()
con.close()
huella_antes = cargar_datos.ultima_huella(db5)
r = versiones_bd.restaurar(db5, primera['id'], KG_DEMO)
ok(r['ok'] and r['kg']['27/28'] == 5200, f"restaurar vuelve 27/28 a 5.200 kg ({r['kg']})")
con = sqlite3.connect(db5)
ok(con.execute('select count(*) from precio').fetchone()[0] == 1 and con.execute('select count(*) from cosecha_semana').fetchone()[0] == 3, 'el trabajo (precios) y el histórico siguen ahí')
con.close()
ok(cargar_datos.ultima_huella(db5) == huella_antes, 'la huella de carga no cambia (reiniciar el servidor no recarga el Excel de archivos/)')
ok(versiones_bd.ultima(db5)['kg']['27/28'] == 5200, 'y se guardó una automática del resultado')
mal = versiones_bd.restaurar(db5, primera['id'], 1)
ok(not mal['ok'] and mal['estado'] == 'fallo', 'un control grave roto no restaura')
con = sqlite3.connect(db5)
ok(abs(con.execute("select sum(t.toneladas) from programacion_tramo t join bloque_campania bc using(bc_id) where bc.campania='27/28'").fetchone()[0] - 5.2) < 1e-9, 'y la base queda como estaba')
con.close()
for nombre_malo in ('', '   ', 'x' * 81):
    try:
        versiones_bd.guardar_con_nombre(db5, nombre_malo)
        ok(False, f'un nombre de {len(nombre_malo)} caracteres debía dar ValueError')
    except ValueError:
        ok(True, f'un nombre de {len(nombre_malo)} caracteres da ValueError')
with versiones_bd.operacion():
    try:
        with versiones_bd.operacion():
            ok(False, 'una segunda operación a la vez debía dar Ocupado')
    except versiones_bd.Ocupado:
        ok(True, 'una segunda operación a la vez da Ocupado')

# <<<FIN DE LAS PRUEBAS>>>
```

- [ ] **Step 2: Correr y ver que falla**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -3
```

Expected: `AttributeError: ... 'guardar_con_nombre'`.

- [ ] **Step 3: Implementar en `versiones_bd.py`**

Imports (dos Edit). Reemplazar `import datetime as dt\nimport hashlib` por `import contextlib\nimport datetime as dt\nimport hashlib`; y `import sys\nimport unicodedata` por `import sys\nimport threading\nimport unicodedata`.

Reemplazar `# --- FIN versiones_bd ---` por:

```python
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
    nombre = (nombre or '').strip()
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


def restaurar(db_ruta, vid, kg_oficial=None):
    """Vuelve los datos de la base a los de una versión; el trabajo de la persona no se toca. Pasa por el mismo cargador y sus controles: si falla uno grave, la base queda como estaba.
    La huella de la carga queda la de la última carga, para que reiniciar el servidor no vuelva a cargar el Excel que esté en archivos/. Si sale bien, guarda una automática del resultado."""
    import cargar_datos  # aquí y no arriba: cargar_datos importa versiones_bd
    hojas = leer(db_ruta, vid)
    m = _manifiesto(_ruta_version(db_ruta, vid))
    aviso = f'Restaurada la versión «{m["nombre"]}» ({m["creada"][:16].replace("T", " ")}).'
    informe = cargar_datos.aplicar_hojas(db_ruta, hojas, f'Versión «{m["nombre"]}»', cargar_datos.ultima_huella(db_ruta, cualquier_version=True), [aviso], kg_oficial)
    if informe['ok']:
        guardar_automatica(db_ruta, hojas, f'Restauración de «{m["nombre"]}»')
    return informe


# --- FIN versiones_bd ---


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
```

- [ ] **Step 4: Correr las pruebas y la línea de comandos**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -16
python_portable/python.exe -I versiones_bd.py --db docs/superpowers/plans/no_existe/dashboard.db --listar
```

Expected: el bloque 5 con todo `OK` y `TODO BIEN`; el segundo comando no imprime nada y termina sin error (no hay carpeta de versiones).

---

### Task 7: `estandar_de_version` y `diferencias`

**Files:**
- Modify: `versiones_bd.py`
- Modify: `docs/herramientas/test_versiones_bd.py`

- [ ] **Step 1: Agregar la prueba (antes de la marca final)**

Reemplazar `# <<<FIN DE LAS PRUEBAS>>>` por:

```python
print('6. El estándar y las diferencias de una versión')
est = versiones_bd.estandar_de_version(db5, primera['id'])
ok(abs(sum(r['t'] for r in est['programacion'] if r['Campaña'] == '27/28') - 5.2) < 1e-9, 'estandar_de_version trae el presupuesto guardado (27/28 = 5,2 t)')
ok(est['origen']['archivo'] == primera['nombre'] and len(est['curvas_ejecucion']) == 1 and len(est['wish_list']) == 1, 'con su origen, sus curvas en ejecución y su Wish List')
ok(isinstance(est['curvas_ejecucion'][0]['semanas'], dict), 'en la forma que lee la página')
cargar_datos.aplicar_hojas(db5, hojas_demo(kg_extra=2, poda=7), 'otra.xlsx', 'h9', [], KG_DEMO)  # lo actual: ACP Mód. 1 con la poda 7 y 27/28 con +2 t
d = versiones_bd.diferencias(db5, primera['id'])
ok(len(d['filas']) == 2 and {f['campania'] for f in d['filas']} == {'26/27', '27/28'}, f"solo salen los 2 bloques que cambiaron ({len(d['filas'])})")
f2728 = next(f for f in d['filas'] if f['campania'] == '27/28')
ok(f2728['delta'] == 2000 and f2728['kg_version'] == 3000 and f2728['poda_version'] == 5 and f2728['poda_actual'] == 7 and f2728['estado'] == 'cambio', 'kg, poda y estado del bloque que cambió')
ok(d['resumen']['27/28'] == {'version': 5200.0, 'actual': 7200.0, 'delta': 2000.0}, f"resumen de 27/28 {d['resumen']['27/28']}")
ok(d['version']['nombre'] == primera['nombre'], 'dice contra qué versión se comparó')

# <<<FIN DE LAS PRUEBAS>>>
```

- [ ] **Step 2: Correr y ver que falla**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -3
```

Expected: `AttributeError: ... 'estandar_de_version'`.

- [ ] **Step 3: Implementar en `versiones_bd.py`**

Import: reemplazar `import sys\nimport threading\nimport unicodedata` por `import sys\nimport tempfile\nimport threading\nimport unicodedata`.

Reemplazar `# --- FIN versiones_bd ---` (la que está antes de `def main`) por:

```python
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


# --- FIN versiones_bd ---
```

- [ ] **Step 4: Correr todas las pruebas de Python**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -10
for t in test_trabajo_bd test_historico_qali test_detalle_excel; do echo "=== $t"; python_portable/python.exe -I docs/herramientas/$t.py 2>&1 | tail -1; done
```

Expected: `TODO BIEN` en las cuatro.

---

### Task 8: API del servidor (`/api/versiones`)

**Files:**
- Modify: `servidor.py`
- Modify: `docs/herramientas/test_versiones_bd.py`

- [ ] **Step 1: Agregar la prueba (antes de la marca final)**

Reemplazar `# <<<FIN DE LAS PRUEBAS>>>` por:

```python
print('7. La API del servidor')
import http.client  # noqa: E402
import threading  # noqa: E402
from http.server import ThreadingHTTPServer  # noqa: E402

import servidor  # noqa: E402

db7 = base_nueva('g')
cargar_datos.aplicar_hojas(db7, hojas_demo(), 'demo.xlsx', 'h1', [], KG_DEMO)
versiones_bd.asegurar_version_actual(db7)
db_anterior = servidor.DevHTTPRequestHandler.db_datos
servidor.DevHTTPRequestHandler.db_datos = db7
httpd = ThreadingHTTPServer(('127.0.0.1', 0), servidor.DevHTTPRequestHandler)
puerto = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()


def http_(metodo, ruta, cuerpo=None, con_json=True, cabeceras=None):
    c = http.client.HTTPConnection('127.0.0.1', puerto, timeout=30)
    cab = {**({'Content-Type': 'application/json'} if con_json else {}), **(cabeceras or {})}
    c.request(metodo, ruta, body=None if cuerpo is None else json.dumps(cuerpo), headers=cab)
    r = c.getresponse()
    datos = r.read()
    c.close()
    return r.status, (json.loads(datos) if datos else None)


try:
    st, o = http_('GET', '/api/versiones')
    ok(st == 200 and len(o['versiones']) == 1 and o['versiones'][0]['tipo'] == 'automatica', 'GET /api/versiones lista la automática')
    st, o = http_('POST', '/api/versiones', {'nombre': 'Ppto API'})
    ok(st == 200 and o['version']['nombre'] == 'Ppto API', 'POST /api/versiones guarda una versión con nombre')
    vid = o['version']['id']
    ok(http_('POST', '/api/versiones', {'nombre': ''})[0] == 400, 'un nombre vacío da 400')
    ok(http_('POST', '/api/versiones', {'nombre': 'x'}, con_json=False)[0] == 415, 'sin application/json da 415')
    ok(http_('POST', '/api/versiones', {'nombre': 'x'}, cabeceras={'Origin': 'http://otra-pagina.com'})[0] == 403, 'un Origin ajeno da 403')
    st, o = http_('GET', f'/api/versiones/{vid}/estandar')
    ok(st == 200 and len(o['programacion']) == 6 and o['origen']['archivo'] == 'Ppto API', 'GET …/estandar trae el presupuesto de la versión')
    st, o = http_('GET', f'/api/versiones/{vid}/diferencias')
    ok(st == 200 and o['filas'] == [], 'GET …/diferencias sin cambios no trae filas')
    ok(http_('GET', '/api/versiones/no-existe/estandar')[0] == 404, 'una versión que no existe da 404')
    with versiones_bd.operacion():
        ok(http_('POST', '/api/versiones', {'nombre': 'otra'})[0] == 409, 'con otra operación en curso da 409')
    st, o = http_('POST', f'/api/versiones/{vid}/restaurar', {})
    ok(st == 422 and 'Base oficial' in o['error'], 'restaurar con la cifra oficial real (≠ la de la demo) falla con 422 y no toca la base')
    ok(http_('DELETE', f'/api/versiones/{vid}', {})[0] == 200, 'DELETE elimina la versión')
    ok(http_('DELETE', f'/api/versiones/{vid}', {})[0] == 404, 'y una segunda vez da 404')
finally:
    httpd.shutdown()
    httpd.server_close()
    servidor.DevHTTPRequestHandler.db_datos = db_anterior

# <<<FIN DE LAS PRUEBAS>>>
```

- [ ] **Step 2: Correr y ver que falla**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -4
```

Expected: fallos del bloque 7 (`GET /api/versiones` devuelve 404/501 porque la ruta no existe).

- [ ] **Step 3: Editar `servidor.py` (cuatro ediciones)**

(a) Import con guarda. Reemplazar

```python
import trabajo_bd  # noqa: E402
from cosecha_bi import SQL_BASE, SQL_HIST, SQL_PROD, abrir, tablas  # noqa: E402
```

por

```python
import trabajo_bd  # noqa: E402
try:
    import versiones_bd  # noqa: E402
except ImportError:  # sin pyarrow no hay versiones: el servidor arranca igual y /api/versiones lo dice
    versiones_bd = None
from cosecha_bi import SQL_BASE, SQL_HIST, SQL_PROD, abrir, tablas  # noqa: E402
```

(b) Ruta GET. Reemplazar

```python
        if url.path == '/api/trabajo':
            return self.api_trabajo_leer()
```

por

```python
        if url.path.startswith('/api/versiones'):
            return self.api_versiones('GET', url)
        if url.path == '/api/trabajo':
            return self.api_trabajo_leer()
```

(c) Reutilizar la regla de escritura en `api_trabajo_guardar`. Reemplazar

```python
        origen = self.headers.get('Origin')
        if origen and (urllib.parse.urlparse(origen).hostname or '').lower() not in ('localhost', '127.0.0.1'):
            return responder_json(self, 403, {'error': 'Origen no permitido.'})
        if not (self.headers.get('Content-Type') or '').lower().startswith('application/json'):
            return responder_json(self, 415, {'error': 'El cuerpo debe ser application/json.'})
```

por

```python
        if self.rechaza_escritura():
            return
```

(d) Métodos nuevos. Reemplazar

```python
        self.api_trabajo_guardar()

    def api_trabajo_leer(self):
```

por

```python
        self.api_trabajo_guardar()

    def do_POST(self):
        if not self.host_permitido():
            return
        url = urllib.parse.urlparse(self.path)
        if not url.path.startswith('/api/versiones'):
            return self.send_error(404, 'Ruta desconocida')
        self.api_versiones('POST', url)

    def do_DELETE(self):
        if not self.host_permitido():
            return
        url = urllib.parse.urlparse(self.path)
        if not url.path.startswith('/api/versiones'):
            return self.send_error(404, 'Ruta desconocida')
        self.api_versiones('DELETE', url)

    def rechaza_escritura(self):
        """Escribir es lo delicado: solo JSON y, si trae Origin, de localhost (otra página web no puede escribir aquí). Responde el error y devuelve True si hay que rechazar."""
        origen = self.headers.get('Origin')
        if origen and (urllib.parse.urlparse(origen).hostname or '').lower() not in ('localhost', '127.0.0.1'):
            responder_json(self, 403, {'error': 'Origen no permitido.'})
            return True
        if not (self.headers.get('Content-Type') or '').lower().startswith('application/json'):
            responder_json(self, 415, {'error': 'El cuerpo debe ser application/json.'})
            return True
        return False

    def leer_json(self, limite=65536):
        """El cuerpo JSON de la petición ({} si viene vacío); tiene que ser un objeto."""
        largo = int(self.headers.get('Content-Length') or 0)
        if largo > limite:
            raise ValueError('El cuerpo es demasiado grande.')
        cuerpo = json.loads(self.rfile.read(largo).decode('utf-8')) if largo else {}
        if not isinstance(cuerpo, dict):
            raise ValueError('El cuerpo debe ser un objeto JSON.')
        return cuerpo

    def api_versiones(self, metodo, url):
        if versiones_bd is None:
            return responder_json(self, 501, {'error': 'Falta pyarrow para guardar y leer versiones (viene en python_portable; si usas otro Python: pip install pyarrow).'})
        try:
            partes = [p for p in url.path.split('/') if p][2:]  # /api/versiones/<id>/<acción>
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
```

Y en el docstring de la cabecera de `servidor.py`, justo antes de la línea `Carpeta de las bases (la primera que exista de estas):`, agregar:

```
- Versiones de la base en parquet (datos/versiones/, versiones_bd.py; necesita pyarrow):
    GET /api/versiones                     → las versiones (automáticas y con nombre) con sus kg por campaña
    POST /api/versiones {nombre}           → guarda lo cargado como versión con nombre
    GET /api/versiones/<id>/estandar       → los datos de esa versión en la forma de /api/datos/estandar (para compararla en la página)
    GET /api/versiones/<id>/diferencias    → sus diferencias contra lo cargado, bloque por bloque
    POST /api/versiones/<id>/restaurar     → vuelve los datos a los de esa versión (el trabajo de la persona no se toca)
    DELETE /api/versiones/<id>             → la elimina
  Las que escriben, solo con application/json y de una en una (409 si hay otra en curso).
```

- [ ] **Step 4: Correr las pruebas**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -16
for t in test_trabajo_bd test_historico_qali test_detalle_excel; do echo "=== $t"; python_portable/python.exe -I docs/herramientas/$t.py 2>&1 | tail -1; done
```

Expected: el bloque 7 con todo `OK` y `TODO BIEN`; `test_trabajo_bd` sigue en `TODO BIEN` (la refactorización de `api_trabajo_guardar` no debe cambiar nada).

---

### Task 9: Panel «Versiones» (lista, guardar, restaurar, eliminar)

**Files:**
- Create: `versiones.css`
- Create: `versionesBD.js`
- Modify: `index.html`

- [ ] **Step 1: Crear `versiones.css`**

```css
/* Panel «Versiones de la base» (versionesBD.js) y la ventana de diferencias */
.versiones-bd {
  margin-top: 18px;
}
.versiones-bd[hidden] {
  display: none;
}
.versiones-nueva {
  display: flex;
  gap: 8px;
  margin: 8px 0;
}
.versiones-nueva input {
  flex: 1;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid #d5e1dc;
  border-radius: 6px;
  font: inherit;
}
.versiones-msg {
  min-height: 1.2em;
  margin: 0 0 6px;
  font-size: 0.85em;
  color: #5d6f68;
}
.versiones-lista {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.versiones-fila {
  display: grid;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid #d5e1dc;
  border-radius: 8px;
  background: #fff;
}
.versiones-fila.comparando {
  border-color: #6b7a86;
  box-shadow: inset 3px 0 0 #6b7a86;
}
.versiones-fila.danada {
  border-style: dashed;
  opacity: 0.7;
}
.versiones-info small {
  display: block;
  color: #5d6f68;
}
.versiones-chip {
  padding: 1px 6px;
  border-radius: 10px;
  background: #e3f4ec;
  color: #0b5a4b;
  font-size: 0.75em;
}
.versiones-acciones {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.versiones-acciones .btn {
  padding: 4px 8px;
  font-size: 0.85em;
}
.versiones-vacia {
  color: #5d6f68;
  font-size: 0.9em;
}
.versiones-res {
  width: 100%;
  margin-bottom: 8px;
  border-collapse: collapse;
}
.versiones-res th,
.versiones-res td {
  padding: 4px 8px;
  border-bottom: 1px solid #d5e1dc;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.versiones-res th:first-child,
.versiones-res td:first-child {
  text-align: left;
}
```

- [ ] **Step 2: Crear `versionesBD.js` (lista, guardar, restaurar, eliminar)**

```javascript
// VERSIONES DE LA BASE (parquet): panel dentro de «Carga de Datos».
// El servidor (servidor.py + versiones_bd.py) guarda una copia en parquet de lo cargado: una automática al terminar cada carga o restauración y las que se guardan con nombre.
// Aquí se las lista y se puede guardar una con nombre, volver a una (restaurar: los datos vuelven a los de la versión y tu trabajo —escenarios, precios, curvas propias— no se toca)
// o eliminarla. Sin servidor (doble clic en index.html o `python -m http.server`) el panel no aparece.
//   GET /api/versiones · POST /api/versiones {nombre} · POST /api/versiones/<id>/restaurar · DELETE /api/versiones/<id>
// Depende de app.js (fmt, showToast, escapeHtml, rows), escenario.js (confirmDiscardAdjustments) y datosBD.js (DatosBD.recargar), que se cargan antes.
const Versiones = (() => {
  const S = { estado: "inicio", lista: [], ocupado: false };

  async function pedir(url, opciones = {}) {
    const escribe = opciones.method && opciones.method !== "GET";
    const r = await fetch(url, {
      cache: "no-store",
      ...opciones,
      headers: escribe ? { "Content-Type": "application/json" } : undefined,
    });
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("json"))
      throw Object.assign(new Error("sin servidor"), { sinServidor: true }); // un servidor estático devuelve HTML o 404: no hay API
    const o = await r.json();
    if (!r.ok)
      throw Object.assign(new Error(o.error || `Error ${r.status}`), {
        codigo: r.status,
      });
    return o;
  }

  const cuando = (iso) => {
    const d = new Date(iso);
    return isNaN(d)
      ? ""
      : d.toLocaleString("es-PE", {
          dateStyle: "short",
          timeStyle: "short",
          hour12: false,
        });
  };
  const TIPOS = {
    con_nombre: "con nombre",
    automatica: "automática",
    danada: "dañada",
  };
  const msg = (t) => {
    const el = $("versionesMsg");
    if (el) el.textContent = t || "";
  };

  // Los kg de 26/27 y 27/28 (o, si no están, de las dos últimas campañas) de una versión.
  function kgTxt(kg) {
    const camps = Object.keys(kg || {}).sort();
    const vistas = camps.filter((c) => c === "26/27" || c === "27/28");
    return (vistas.length ? vistas : camps.slice(-2))
      .map((c) => `${c}: ${fmt(kg[c])} kg`)
      .join(" · ");
  }

  function fila(v) {
    const botones = v.danada
      ? ""
      : `<button type="button" class="btn ghost" data-acc="restaurar">Restaurar</button>`;
    return `<li class="versiones-fila${v.danada ? " danada" : ""}" data-id="${escapeHtml(v.id)}">
      <div class="versiones-info"><strong>${escapeHtml(v.nombre)}</strong> <span class="versiones-chip">${TIPOS[v.tipo] || ""}</span>
        <small>${v.danada ? "No se puede leer: elimínala." : `${cuando(v.creada)} · ${kgTxt(v.kg)}`}</small></div>
      <div class="versiones-acciones">${botones}<button type="button" class="btn ghost" data-acc="eliminar">Eliminar</button></div></li>`;
  }

  function render() {
    const caja = $("versionesBd");
    if (!caja) return;
    caja.hidden = ["inicio", "file", "sin-servidor"].includes(S.estado);
    if (caja.hidden) return;
    $("versionesLista").innerHTML = S.lista.length
      ? S.lista.map(fila).join("")
      : '<li class="versiones-vacia">Todavía no hay versiones guardadas.</li>';
    $("versionGuardar").disabled = S.ocupado;
    $("versionesLista")
      .querySelectorAll("button")
      .forEach((b) => (b.disabled = S.ocupado));
  }

  async function cargarLista() {
    S.lista = (await pedir("/api/versiones")).versiones;
  }

  // Una operación a la vez en pantalla: bloquea los botones, muestra qué se hace y deja el error en un aviso.
  async function operar(texto, hacer) {
    S.ocupado = true;
    msg(texto);
    render();
    try {
      await hacer();
    } catch (e) {
      showToast(e.message, "err");
    } finally {
      S.ocupado = false;
      msg("");
      render();
    }
  }

  async function guardar() {
    const nombre = ($("versionNombre").value || "").trim();
    if (!nombre) return showToast("Escribe un nombre para la versión.", "warn");
    await operar("Guardando la versión…", async () => {
      await pedir("/api/versiones", {
        method: "POST",
        body: JSON.stringify({ nombre }),
      });
      $("versionNombre").value = "";
      await cargarLista();
      showToast(`Versión «${nombre}» guardada.`, "ok");
    });
  }

  // kg por campaña de lo que se ve ahora (el presupuesto cargado en la página).
  function kgActuales() {
    const o = {};
    rows.forEach((r) => {
      o[r.campaign] = (o[r.campaign] || 0) + (+r.kg || 0);
    });
    return o;
  }

  async function restaurar(id) {
    const v = S.lista.find((x) => x.id === id);
    if (!v || !confirmDiscardAdjustments()) return;
    const hoy = kgActuales();
    const lineas =
      Object.keys(v.kg)
        .sort()
        .filter((c) => c in hoy && Math.round(hoy[c]) !== v.kg[c])
        .map((c) => `${c}: ${fmt(hoy[c])} → ${fmt(v.kg[c])} kg`)
        .join("\n") || "Los kg de todas las campañas quedan igual.";
    if (
      !window.confirm(
        `¿Volver a «${v.nombre}»?\n\n${lineas}\n\nTu trabajo (escenarios, precios, curvas propias) no se toca. Antes se hace un respaldo.`,
      )
    )
      return;
    await operar("Restaurando…", async () => {
      await pedir(`/api/versiones/${encodeURIComponent(id)}/restaurar`, {
        method: "POST",
        body: "{}",
      });
      await DatosBD.recargar(); // vuelve a leer el presupuesto restaurado
      await cargarLista();
      showToast(
        `Datos vueltos a «${v.nombre}». Si el archivo malo sigue en archivos/, sácalo de ahí: si no, se vuelve a cargar cuando cambie cualquier archivo.`,
        "ok",
      );
    });
  }

  async function eliminar(id) {
    const v = S.lista.find((x) => x.id === id);
    if (!v || !window.confirm(`¿Eliminar la versión «${v.nombre}»? No se puede deshacer.`)) return;
    await operar("Eliminando…", async () => {
      await pedir(`/api/versiones/${encodeURIComponent(id)}`, {
        method: "DELETE",
        body: "{}",
      });
      await cargarLista();
      showToast(`Versión «${v.nombre}» eliminada.`, "ok");
    });
  }

  const ACCIONES = { restaurar, eliminar };

  function wire() {
    $("versionGuardar")?.addEventListener("click", guardar);
    $("versionNombre")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") guardar();
    });
    $("versionesLista")?.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-acc]");
      const li = e.target.closest("li[data-id]");
      if (b && li && ACCIONES[b.dataset.acc]) ACCIONES[b.dataset.acc](li.dataset.id);
    });
    // Al entrar a Carga de Datos se vuelve a pedir la lista (una carga nueva guarda una versión automática).
    $("openDataDrawer")?.addEventListener("click", () => {
      if (S.estado === "ok")
        cargarLista()
          .then(render)
          .catch(() => {});
    });
  }

  async function init() {
    if (location.protocol === "file:") {
      S.estado = "file";
      return render();
    }
    try {
      await cargarLista();
      S.estado = "ok";
    } catch (e) {
      S.estado = e.sinServidor ? "sin-servidor" : "error";
      console.warn("Versiones de la base no disponibles:", e.message);
    }
    render();
  }

  return {
    init: () => {
      wire();
      return init();
    },
    estado: () => ({ ...S }),
    kgActuales,
  };
})();

Versiones.init();
```

- [ ] **Step 3: Editar `index.html` (tres ediciones)**

(a) La hoja de estilos. Reemplazar `    <link rel="stylesheet" href="tabulator.min.css" />` por:

```html
    <link rel="stylesheet" href="tabulator.min.css" />
    <link rel="stylesheet" href="versiones.css?v=1" />
```

(b) El panel, justo antes del título «Presupuesto» del cajón. Reemplazar `        <h3 style="margin-top: 18px">Presupuesto</h3>` por:

```html
        <div class="versiones-bd" id="versionesBd" hidden>
          <h3>Versiones de la base</h3>
          <p class="drawer-note">
            Copias en parquet de lo cargado: se guarda una sola cuando termina
            cada carga. Vuelve a una versión o elimínala si una carga vino con
            un error. Tus escenarios y precios no se tocan.
          </p>
          <div class="versiones-nueva">
            <input
              id="versionNombre"
              type="text"
              maxlength="80"
              placeholder="Nombre, p. ej. Ppto Nov 27/28"
              aria-label="Nombre de la versión"
            />
            <button id="versionGuardar" type="button" class="btn ghost">
              Guardar versión
            </button>
          </div>
          <p class="versiones-msg" id="versionesMsg" aria-live="polite"></p>
          <ul class="versiones-lista" id="versionesLista"></ul>
        </div>
        <h3 style="margin-top: 18px">Presupuesto</h3>
```

(c) La carga del script. Busca la línea actual con `grep -n "datosBD.js" index.html`: hay una en `<link rel="preload" …>` y otra en `_loadScript("datosBD.js?v=N"),`. Reemplaza esta última (con el `N` que tenga) por ella misma seguida de otra línea:

```javascript
            _loadScript("datosBD.js?v=N"),
            _loadScript("versionesBD.js?v=1"),
```

- [ ] **Step 4: Probar en el navegador con una base de prueba**

Preparar el entorno (copia de la base, versión de ejemplo y servidor de prueba; `$SCRATCH` es una carpeta temporal fuera del proyecto):

```bash
SCRATCH="$(mktemp -d)"; echo "$SCRATCH"
cp datos/dashboard.db "$SCRATCH/prueba.db"
python_portable/python.exe -I versiones_bd.py --db "$SCRATCH/prueba.db" --guardar-actual "Prueba de panel"
python_portable/python.exe servidor.py --datos "$SCRATCH/prueba.db" --puerto 8799 --sin-navegador --sin-carga
```

(el último comando se queda corriendo: úsalo en segundo plano). Luego, con `playwright-cli` desde esa carpeta (`cd "$SCRATCH"`, así las capturas quedan ahí y no en el proyecto):

```bash
playwright-cli open http://localhost:8799/index.html
playwright-cli resize 1440 900
playwright-cli click "getByRole('button', { name: 'Entendido' })"
playwright-cli click "#openDataDrawer"
playwright-cli screenshot --filename=panel_versiones.png
playwright-cli console error
```

Expected: en la captura, el cajón «Carga de Datos» muestra «Versiones de la base» con una fila «Prueba de panel» (chip «con nombre») y los botones Restaurar y Eliminar; `console error` sin errores (puede haber un `404 /api/podas` si la copia no trae poda real: no es de este cambio). Prueba también: escribir un nombre y pulsar «Guardar versión» (aparece una fila más) y «Eliminar» (pide confirmación y la quita). Apaga el servidor y `playwright-cli close-all` al terminar.

---

### Task 10: Comparar — curva punteada en el gráfico semanal

**Files:**
- Modify: `datosBD.js` (exponer `armarPresupuesto`)
- Modify: `versionesBD.js`
- Modify: `escenario.js` (una línea de código en `simLineSeries`)
- Modify: `index.html` (subir `?v=` de `datosBD.js`, `versionesBD.js` y `escenario.js`)

- [ ] **Step 1: Exponer `armarPresupuesto` en `datosBD.js`**

Reemplazar `    recargar: () => iniciar({ forzar: true }),` por:

```javascript
    recargar: () => iniciar({ forzar: true }),
    armarPresupuesto, // versionesBD.js arma con él el presupuesto de una versión para compararlo (no toca nada guardado)
```

- [ ] **Step 2: Agregar `comparar` y `serieLinea` a `versionesBD.js`**

(a) Estado. Reemplazar `  const S = { estado: "inicio", lista: [], ocupado: false };` por:

```javascript
  const S = { estado: "inicio", lista: [], comparando: null, ocupado: false };
```

(b) Botón en cada fila. Reemplazar

```javascript
      : `<button type="button" class="btn ghost" data-acc="restaurar">Restaurar</button>`;
    return `<li class="versiones-fila${v.danada ? " danada" : ""}" data-id="${escapeHtml(v.id)}">
```

por

```javascript
      : `<button type="button" class="btn ghost" data-acc="comparar">${S.comparando && S.comparando.id === v.id ? "Quitar curva" : "Comparar"}</button>
      <button type="button" class="btn ghost" data-acc="restaurar">Restaurar</button>`;
    return `<li class="versiones-fila${S.comparando && S.comparando.id === v.id ? " comparando" : ""}${v.danada ? " danada" : ""}" data-id="${escapeHtml(v.id)}">
```

(c) La lista se limpia si la versión comparada ya no existe. Reemplazar

```javascript
    S.lista = (await pedir("/api/versiones")).versiones;
```

por

```javascript
    S.lista = (await pedir("/api/versiones")).versiones;
    if (S.comparando && !S.lista.some((v) => v.id === S.comparando.id))
      S.comparando = null;
```

(d) La función y su registro. Reemplazar `  const ACCIONES = { restaurar, eliminar };` por:

```javascript
  const redibujar = () => {
    if (typeof scheduleRenderSim === "function") scheduleRenderSim();
  };

  // Compara una versión con lo actual: se arma su presupuesto con el mismo código que lee el del servidor y se dibuja como una curva más. Solo vive en memoria.
  async function comparar(id) {
    const v = S.lista.find((x) => x.id === id);
    if (!v) return;
    if (S.comparando && S.comparando.id === id) {
      S.comparando = null;
      render();
      return redibujar();
    }
    await operar("Leyendo la versión…", async () => {
      const d = await pedir(`/api/versiones/${encodeURIComponent(id)}/estandar`);
      S.comparando = {
        id,
        nombre: v.nombre,
        rows: DatosBD.armarPresupuesto(d).data.rows,
      };
      redibujar();
      showToast(
        `Comparando con «${v.nombre}»: curva punteada en el gráfico semanal de Escenarios (con una sola campaña a la vista).`,
        "ok",
      );
    });
  }

  // La curva de la versión elegida para la línea semanal de Escenarios (la pide simLineSeries de escenario.js). Solo con UNA campaña a la vista. Es la curva del Excel de esa versión
  // (baseCurve de cada bloque) con los mismos filtros de arriba, sin ajustes ni tipo de año: así no se mezcla con el escenario que se esté editando.
  function serieLinea(camps, rot) {
    const c = S.comparando;
    if (!c || camps.length !== 1) return null;
    const suma = (rs) => simCurveSum(rs, baseCurve);
    const arr = suma(filterRows(c.rows, ESCENARIO_FILTER_FIELDS));
    const total = arr.reduce((s, v) => s + v, 0);
    const delta = total - suma(filteredRows()).reduce((s, v) => s + v, 0);
    return {
      name: `Versión «${c.nombre}» · ${fmt(total)} kg (${delta > 0 ? "+" : delta < 0 ? "−" : ""}${fmt(Math.abs(delta))} vs actual)`,
      data: rot(arr),
      width: 2.5,
      markers: false,
      color: "#6b7a86",
      dash: "dot",
      z: 2,
    };
  }

  const ACCIONES = { comparar, restaurar, eliminar };
```

(e) Exportar. Reemplazar

```javascript
    estado: () => ({ ...S }),
    kgActuales,
```

por

```javascript
    estado: () => ({ ...S }),
    kgActuales,
    serieLinea,
```

- [ ] **Step 3: Una línea en `escenario.js`**

En `simLineSeries`, antes de la línea que dibuja los precios. Reemplazar

```javascript
  wishPriceLines(rot, wm ? wm.c.conds : []).forEach((s) => tr.push(s));
  return tr;
}
```

por

```javascript
  const version =
    typeof Versiones !== "undefined" ? Versiones.serieLinea(camps, rot) : null; // la versión de la base que se está comparando (versionesBD.js), con una sola campaña
  if (version) tr.push(version);
  wishPriceLines(rot, wm ? wm.c.conds : []).forEach((s) => tr.push(s));
  return tr;
}
```

- [ ] **Step 4: Subir las versiones en `index.html`**

```bash
grep -n "datosBD.js\|versionesBD.js\|escenario.js" index.html
```

Sube en 1 el `?v=` de `datosBD.js` (en sus dos líneas), de `escenario.js` y de `versionesBD.js`.

- [ ] **Step 5: Probar en el navegador (mismo entorno de la Tarea 9)**

Con la página abierta y la versión «Prueba de panel» creada:

```bash
playwright-cli click "#openDataDrawer"
playwright-cli click "getByRole('button', { name: 'Comparar' })"
playwright-cli eval "echarts.getInstanceByDom(document.getElementById('mainChart')).getOption().series.map(s => s.name)"
playwright-cli console error
```

Expected: la lista de series incluye `Versión «Prueba de panel» · … kg (… vs actual)`; como la versión es copia de lo actual, la diferencia es `0 vs actual` y la curva punteada queda sobre la del presupuesto. «Quitar curva» la saca. Con dos campañas elegidas arriba, la curva no se dibuja (por diseño). `console error` sin errores nuevos.

---

### Task 11: «Ver diferencias» — tabla bloque por bloque y Excel

**Files:**
- Modify: `index.html` (la ventana)
- Modify: `versionesBD.js`

- [ ] **Step 1: La ventana en `index.html`**

Antes de la ventana de «Revisión de datos». Reemplazar `    <div id="dataQualityModal" class="modal-overlay" hidden>` por:

```html
    <div id="versionesDifModal" class="modal-overlay" hidden>
      <div
        class="modal-box"
        style="width: min(1100px, 94vw)"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vdTitle"
      >
        <div class="modal-head">
          <strong id="vdTitle">Diferencias con la versión</strong>
        </div>
        <div class="modal-body">
          <div id="vdResumen"></div>
          <div id="vdTabla"></div>
        </div>
        <div class="modal-foot">
          <button id="vdExcel" class="btn ghost" type="button">
            Exportar a Excel
          </button>
          <button id="vdCerrar" class="btn primary" type="button">
            Cerrar
          </button>
        </div>
      </div>
    </div>

    <div id="dataQualityModal" class="modal-overlay" hidden>
```

- [ ] **Step 2: El botón y la lógica en `versionesBD.js`**

(a) El botón en cada fila. Reemplazar

```javascript
      <button type="button" class="btn ghost" data-acc="restaurar">Restaurar</button>`;
```

por

```javascript
      <button type="button" class="btn ghost" data-acc="dif">Ver diferencias</button>
      <button type="button" class="btn ghost" data-acc="restaurar">Restaurar</button>`;
```

(b) La lógica. Reemplazar `  const ACCIONES = { comparar, restaurar, eliminar };` por:

```javascript
  // Diferencias de una versión contra lo cargado (las calcula el servidor): una tabla bloque por bloque que se puede ordenar y llevar a Excel.
  let _dif = null; // { nombre, resumen, filas } de la ventana abierta
  let _tabla = null;
  const signo = (n) => (n > 0 ? "+" : n < 0 ? "−" : "");
  const kgFmt = (c) => fmt(c.getValue());
  const haFmt = (c) =>
    c.getValue() == null ? "" : Number(c.getValue()).toFixed(1);
  const COLUMNAS_DIF = [
    { title: "Campaña", field: "campania", width: 90 },
    { title: "Empresa", field: "fundo", width: 90 },
    { title: "Módulo", field: "modulo", width: 90 },
    { title: "Variedad", field: "variedad" },
    { title: "Estado", field: "estado", width: 90 },
    { title: "kg versión", field: "kg_version", hozAlign: "right", formatter: kgFmt },
    { title: "kg actual", field: "kg_actual", hozAlign: "right", formatter: kgFmt },
    {
      title: "Cambio kg",
      field: "delta",
      hozAlign: "right",
      formatter: (c) => signo(c.getValue()) + fmt(Math.abs(c.getValue())),
    },
    { title: "Poda versión", field: "poda_version", hozAlign: "right", width: 100 },
    { title: "Poda actual", field: "poda_actual", hozAlign: "right", width: 100 },
    { title: "ha versión", field: "ha_version", hozAlign: "right", width: 100, formatter: haFmt },
    { title: "ha actual", field: "ha_actual", hozAlign: "right", width: 100, formatter: haFmt },
  ];

  function abrirDiferencias() {
    $("vdTitle").textContent = `Diferencias: «${_dif.nombre}» contra lo actual`;
    const filasRes = Object.keys(_dif.resumen)
      .map((c) => {
        const r = _dif.resumen[c];
        return `<tr><td>${escapeHtml(c)}</td><td>${fmt(r.version)}</td><td>${fmt(r.actual)}</td><td>${signo(r.delta)}${fmt(Math.abs(r.delta))}</td></tr>`;
      })
      .join("");
    $("vdResumen").innerHTML = `<table class="versiones-res"><thead><tr><th>Campaña</th><th>Versión (kg)</th><th>Actual (kg)</th><th>Cambio (kg)</th></tr></thead><tbody>${filasRes}</tbody></table>
      <p class="drawer-note">Cambio = actual menos versión. «nuevo» = está ahora y no estaba en la versión; «quitado» = estaba y ya no está. Los bloques iguales no salen.</p>`;
    $("versionesDifModal").hidden = false;
    if (_tabla) _tabla.destroy();
    _tabla = new Tabulator("#vdTabla", {
      data: _dif.filas,
      layout: "fitColumns",
      height: "45vh",
      placeholder: "No hay diferencias: lo guardado y lo actual son iguales.",
      initialSort: [{ column: "delta", dir: "asc" }],
      columns: COLUMNAS_DIF,
    });
  }

  async function verDiferencias(id) {
    const v = S.lista.find((x) => x.id === id);
    await operar("Calculando las diferencias…", async () => {
      const d = await pedir(`/api/versiones/${encodeURIComponent(id)}/diferencias`);
      _dif = { nombre: v ? v.nombre : id, ...d };
      abrirDiferencias();
    });
  }

  async function exportarDiferencias() {
    if (!_dif) return;
    const book = new XlBook({ title: "Diferencias de versión" });
    const sh = book.addSheet("Diferencias");
    sh.set(1, 1, `Diferencias: «${_dif.nombre}» contra lo actual (cambio = actual − versión)`, XL.title);
    xlTable(sh, 3, 1, {
      headers: ["Campaña", "Empresa", "Módulo", "Variedad", "Condición", "Estado", "kg versión", "kg actual", "Cambio kg", "Poda versión", "Poda actual", "ha versión", "ha actual"],
      rows: _dif.filas.map((f) => [f.campania, f.fundo, f.modulo, f.variedad, f.condicion, f.estado, f.kg_version, f.kg_actual, f.delta, f.poda_version, f.poda_actual, f.ha_version, f.ha_actual]),
      formats: ["text", "text", "text", "text", "text", "text", "int", "int", "int", "int", "int", "dec1", "dec1"],
    });
    await book.download(`Diferencias_${_dif.nombre.replace(/[^\w-]+/g, "_")}.xlsx`);
  }

  const ACCIONES = { comparar, dif: verDiferencias, restaurar, eliminar };
```

(c) Cerrar y exportar. Reemplazar `    $("versionGuardar")?.addEventListener("click", guardar);` por:

```javascript
    $("versionGuardar")?.addEventListener("click", guardar);
    $("vdCerrar")?.addEventListener("click", () => {
      $("versionesDifModal").hidden = true;
    });
    $("vdExcel")?.addEventListener("click", exportarDiferencias);
```

- [ ] **Step 3: Subir `?v=` de `versionesBD.js` en `index.html` y probar**

Con el mismo entorno de la Tarea 9, haz que lo actual difiera de la versión «Prueba de panel» (suma 100 t a ACP Mód. 1 de 27/28 en la copia):

```bash
python_portable/python.exe -I - <<'EOF'
import sys
sys.path.insert(0, '.')
import os
import cargar_datos
import versiones_bd
db = os.path.join(os.environ['SCRATCH'], 'prueba.db')
h = versiones_bd.exportar_desde_base(db)
for r in h['P']:
    if r['Campaña'] == '27/28' and str(r['Fundo']).upper() == 'ACP' and str(r['Mód']) == '1':
        r['t'] += 100
print(cargar_datos.aplicar_hojas(db, h, 'prueba_dif.xlsx', 'x', [])['estado'])
EOF
```

Expected: `cargado`. Recarga la página, abre «Carga de Datos» y pulsa «Ver diferencias» en «Prueba de panel»:

```bash
playwright-cli reload
playwright-cli click "getByRole('button', { name: 'Entendido' })"
playwright-cli click "#openDataDrawer"
playwright-cli click "getByRole('button', { name: 'Ver diferencias' })"
playwright-cli screenshot --filename=diferencias.png
playwright-cli click "#vdExcel"
playwright-cli console error
```

Expected: en la captura, la ventana muestra el resumen de campañas (27/28 con **Cambio +100,000**) y una tabla con una fila de ACP Módulo 1 con **Cambio kg +100,000**; «Exportar a Excel» baja `Diferencias_Prueba_de_panel.xlsx` sin errores de consola.

---

### Task 12: Pruebas del navegador, ida y vuelta con la base real y Firefox

**Files:**
- Create: `docs/herramientas/probar_versiones.js`

- [ ] **Step 1: Crear `docs/herramientas/probar_versiones.js`**

```javascript
// Prueba de las versiones de la base: el panel «Versiones» de «Carga de Datos», la curva de comparación del gráfico semanal y la ventana de diferencias.
// Se corre en la consola de la página, abierta en un servidor de PRUEBA con una copia de la base (nunca el de la persona):
//   python_portable\python.exe servidor.py --datos <copia>.db --puerto 8799 --sin-navegador --sin-carga
// Crea una versión con nombre, la compara, abre las diferencias y la elimina: deja todo como estaba.
// Uso: probarVersiones()   → un texto con lo comprobado, o lanza «FALLA: …»
async function probarVersiones() {
  const falla = (m) => {
    throw new Error("FALLA: " + m);
  };
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const hasta = async (cond, que, ms = 10000) => {
    for (let t = 0; t < ms; t += 200) {
      if (cond()) return;
      await esperar(200);
    }
    falla("no pasó a tiempo: " + que);
  };
  if (typeof Versiones === "undefined") falla("no está cargado versionesBD.js");
  if (Versiones.estado().estado !== "ok")
    falla("el panel no está disponible (¿hay servidor? estado: " + Versiones.estado().estado + ")");
  const confirmOriginal = window.confirm;
  window.confirm = () => true; // las confirmaciones de restaurar y eliminar
  const nombre = "Prueba automática " + Date.now();
  const filaDe = () =>
    [...document.querySelectorAll("#versionesLista li")].find((li) => li.textContent.includes(nombre));
  const series = () =>
    echarts.getInstanceByDom(document.getElementById("mainChart")).getOption().series;
  try {
    document.getElementById("openDataDrawer").click();
    const antes = Versiones.estado().lista.length;
    // 1. guardar una versión con nombre desde el panel
    document.getElementById("versionNombre").value = nombre;
    document.getElementById("versionGuardar").click();
    await hasta(() => filaDe(), "la versión guardada no aparece en la lista");
    if (Versiones.estado().lista.length !== antes + 1) falla("la lista no creció en una");
    // 2. comparar: la curva punteada aparece en el gráfico semanal (con una sola campaña a la vista)
    filaDe().querySelector('[data-acc="comparar"]').click();
    await hasta(() => Versiones.estado().comparando, "no se armó la comparación");
    await hasta(
      () => series().some((s) => s.name.startsWith("Versión «" + nombre)),
      "la curva de la versión no está en el gráfico (¿hay una sola campaña a la vista?)",
    );
    const curva = series().find((s) => s.name.startsWith("Versión «"));
    if (curva.data.length !== 52) falla("la curva de la versión no trae 52 semanas");
    // 3. quitar la curva
    filaDe().querySelector('[data-acc="comparar"]').click();
    await hasta(() => !series().some((s) => s.name.startsWith("Versión «")), "la curva sigue después de «Quitar curva»");
    // 4. ver diferencias: una versión igual a lo actual no trae filas, pero sí el resumen por campaña
    filaDe().querySelector('[data-acc="dif"]').click();
    await hasta(() => !document.getElementById("versionesDifModal").hidden, "no se abrió la ventana de diferencias");
    if (!document.querySelector("#vdResumen tbody tr")) falla("el resumen por campaña está vacío");
    document.getElementById("vdCerrar").click();
    if (!document.getElementById("versionesDifModal").hidden) falla("la ventana de diferencias no se cerró");
    // 5. eliminar
    filaDe().querySelector('[data-acc="eliminar"]').click();
    await hasta(() => !filaDe(), "la versión no se eliminó");
    if (Versiones.estado().lista.length !== antes) falla("la lista no volvió a su tamaño");
  } finally {
    window.confirm = confirmOriginal;
  }
  return "versiones: guardar, comparar (curva de 52 semanas), quitar la curva, diferencias y eliminar, bien";
}
```

- [ ] **Step 2: Ida y vuelta con la base real (solo lectura de `datos/dashboard.db`)**

Es la prueba que decide si la conversión única es segura para la Tarea 14.

```bash
SCRATCH="$(mktemp -d)"; echo "$SCRATCH"
cp datos/dashboard.db "$SCRATCH/real.db"
SCRATCH="$SCRATCH" python_portable/python.exe -I - <<'EOF'
import os, sys, tempfile
sys.path.insert(0, '.')
import cargar_datos, trabajo_bd, versiones_bd
real = os.path.join(os.environ['SCRATCH'], 'real.db')
a = versiones_bd.exportar_desde_base(real)
b_ruta = os.path.join(tempfile.mkdtemp(), 'b.db')
trabajo_bd.abrir_base(b_ruta).close()
inf = cargar_datos.aplicar_hojas(b_ruta, a, 'ida y vuelta', 'x', [])
print('estado:', inf['estado'], '| controles graves rotos:', [c['nombre'] for c in inf['controles'] if not c['ok'] and c['grave']])
print('misma huella tras la vuelta:', versiones_bd.huella_hojas(a) == versiones_bd.huella_hojas(versiones_bd.exportar_desde_base(b_ruta)))
print('kg por campaña:', inf['kg'])
print('filas por tabla:', {k: v for k, v in inf['tablas'].items() if k in ('programacion_tramo', 'cosecha_semana', 'poda_real', 'detalle_excel', 'matriz_poda', 'curva_perfil')})
EOF
```

Expected: `estado: cargado`, `controles graves rotos: []`, `misma huella tras la vuelta: True`, `27/28` en `39,426,876` y `26/27` en `18,727,481`, y `cosecha_semana 8385`, `poda_real 301`, `detalle_excel 247`. **Si algo no cuadra, no sigas a la Tarea 14**: la conversión no es fiel y hay que arreglarla primero (compara tabla por tabla con `versiones_bd._tablas_de`).

- [ ] **Step 3: Correr `probar_versiones.js` en Chrome y Firefox**

Servidor de prueba con la copia (la de arriba) y una versión de partida; `correr_una.js` trae la prueba con `fetch` (el servidor sirve toda la carpeta del proyecto):

```bash
cat > "$SCRATCH/correr_una.js" <<'EOF'
async page => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload(); await page.waitForTimeout(4000);
  const b = page.getByRole('button', { name: 'Entendido' }); if (await b.count()) await b.click();
  return await page.evaluate(async () => { const s = await fetch('/docs/herramientas/probar_versiones.js').then(r => r.text()); (0, eval)(s); return await probarVersiones(); });
}
EOF
python_portable/python.exe -I versiones_bd.py --db "$SCRATCH/real.db" --guardar-actual "Partida"
python_portable/python.exe servidor.py --datos "$SCRATCH/real.db" --puerto 8799 --sin-navegador --sin-carga &
sleep 4
for b in chromium firefox webkit; do
  playwright-cli -s=$b open http://localhost:8799/index.html --browser=$b >/dev/null
  echo "=== $b"; playwright-cli -s=$b --raw run-code --filename="$SCRATCH/correr_una.js"
  playwright-cli -s=$b console error | grep -E "Total|\[ERROR\]"
done
```

Expected, para cada navegador: `"versiones: guardar, comparar (curva de 52 semanas), quitar la curva, diferencias y eliminar, bien"` y `Errors: 0` o solo el `404 /api/podas` de la copia (si la copia no trae poda real). Si un navegador no está instalado, `playwright-cli install-browser <nombre>` (pide permiso para descargar).

- [ ] **Step 4: Capturas en cuatro anchos (flujo de verificación visual del proyecto)**

```bash
for w in 375 768 1024 1440; do
  playwright-cli resize $w 900
  playwright-cli click "#openDataDrawer"
  playwright-cli screenshot --filename="panel_$w.png"
  playwright-cli click "#closeDrawer"
done
```

Revisa las cuatro: el panel no debe desbordar horizontalmente (botones en varias líneas, nombre legible). Si desborda en 375, ajusta `.versiones-acciones` o `.versiones-nueva` en `versiones.css` (por ejemplo `flex-wrap: wrap` en `.versiones-nueva`) y vuelve a capturar. Al terminar: `playwright-cli close-all`, apaga el servidor de prueba y no dejes nada en `datos/`.

- [ ] **Step 5: Correr todas las pruebas de Python una última vez**

```bash
python_portable/python.exe -I docs/herramientas/test_versiones_bd.py 2>&1 | tail -3
for t in test_trabajo_bd test_historico_qali test_detalle_excel; do echo "=== $t"; python_portable/python.exe -I docs/herramientas/$t.py 2>&1 | tail -1; done
```

Expected: `TODO BIEN` en las cuatro.

---

### Task 13: Documentación

**Files:**
- Modify: `docs/superpowers/specs/2026-11-23-versiones-parquet-design.md`
- Modify: `docs/CAMBIOS_2026-10-07.md` (CRLF), `docs/INDICE_DOCUMENTACION.md`, `docs/PROXIMOS_AVANCES.md`, `docs/CONTEXTO_PARA_AGENTE.md`

- [ ] **Step 1: Actualizar el diseño con lo que cambió al implementar**

Tres ediciones en el diseño:

(a) Reemplazar `` `escenarios`, `escenario_ajustes`, `precios`, `curvas_propias`, `tipo_anio` y `escenario_base`. Se guarda `` por `` `escenarios` (cada fila lleva sus ajustes dentro, en JSON), `precios`, `curvas_propias` y `tipo_anio`; el escenario base va en el manifiesto. Se guarda ``.

(b) Reemplazar `con la diferencia de kg contra el presupuesto actual en la tarjeta. Respeta los filtros de campaña, empresa y variedad.` por `con la diferencia de kg contra el presupuesto actual en el nombre de la curva. Solo se dibuja con **una** campaña a la vista; respeta los filtros de empresa, módulo y variedad, y es la curva del Excel de la versión (sin ajustes ni tipo de año).`

(c) En la sección 5.2, reemplazar `3. Se pasan los **datos de entrada de la versión** por el mismo cargador (mismos controles). El trabajo actual **no se toca**.` por `3. Se pasan los **datos de entrada de la versión** por el mismo cargador (mismos controles). El trabajo actual **no se toca**. La huella de la carga queda la de la última carga: reiniciar el servidor **no** vuelve a cargar el Excel que esté en \`archivos/\`; si el Excel malo sigue ahí, hay que sacarlo.`

- [ ] **Step 2: Anotar la tanda en `CAMBIOS` (CRLF), `PROXIMOS_AVANCES` y el índice**

```bash
python_portable/python.exe -I - <<'EOF'
import re


def anexar(ruta, texto):
    b = open(ruta, 'rb').read()
    crlf = b.count(b'\r\n') > b.count(b'\n') - b.count(b'\r\n')
    t = texto.replace('\r\n', '\n').replace('\n', '\r\n' if crlf else '\n')
    if not b.endswith(b'\n'):
        t = ('\r\n' if crlf else '\n') + t
    open(ruta, 'wb').write(b + t.encode('utf-8'))
    print(ruta, 'CRLF' if crlf else 'LF', 'ok')


texto = open('docs/CAMBIOS_2026-10-07.md', encoding='utf-8').read()
n = max(int(x) for x in re.findall(r'^## (\d+)\.', texto, re.M)) + 1
anexar('docs/CAMBIOS_2026-10-07.md', f"""
## {n}. Versiones de la base en parquet: conservar el histórico, comparar, restaurar y eliminar — 23/11/2026

- **Qué se hizo:** `versiones_bd.py` guarda cada carga como una versión en `datos/versiones/<id>/` (un parquet por hoja de entrada del cargador, el histórico y el trabajo, más `manifiesto.json`). `cargar_datos.py` se partió en leer y aplicar (`aplicar_hojas`): antes de cargar se asegura el «antes», si falta el BI, el parquet de podas o el detalle del Excel se toman de la última versión (el histórico ya no se vacía) y al terminar bien se guarda otra versión con el resultado. La lectura de la base para la página pasó a `lectura_estandar.py` sin cambios. Servidor: `/api/versiones` (listar, guardar con nombre, datos de una versión, diferencias, restaurar, eliminar). Página: panel «Versiones» en «Carga de Datos» (`versionesBD.js`, `versiones.css`), curva punteada de la versión en el gráfico semanal de Escenarios (con una sola campaña a la vista) y tabla de diferencias exportable a Excel.
- **Decisiones del usuario:** automáticas (últimas 5) y con nombre; comparar con curva y tabla; restaurar conserva el trabajo (escenarios, precios, curvas propias); eliminar con confirmación. Diseño: `docs/superpowers/specs/2026-11-23-versiones-parquet-design.md`; plan: `docs/superpowers/plans/2026-11-23-versiones-parquet.md`.
- **Pruebas:** `docs/herramientas/test_versiones_bd.py` (Python, bases temporales) y `docs/herramientas/probar_versiones.js` (consola, en Chrome, Firefox y WebKit); ida y vuelta de la conversión con una copia de la base real.
- **Límites:** `pyarrow` pasa a ser obligatorio para cargar datos (sin él, el servidor arranca pero no carga ni guarda versiones). Comparar dibuja una sola curva con una campaña a la vista. Restaurar no vuelve a cargar el Excel que esté en `archivos/`; si el Excel malo sigue ahí hay que sacarlo.
""")
anexar('docs/PROXIMOS_AVANCES.md', f"""
## 14. Pendientes tras la entrada {n} (versiones de la base en parquet)
1. Si se quiere comparar **dos versiones entre sí** (hoy solo versión contra lo actual), restaurar **una sola tabla** o **restaurar también el trabajo**: está fuera del alcance de la primera entrega (diseño, sección 10).
2. La curva de comparación sale con **una** campaña a la vista y sin tipo de año; con varias campañas no se dibuja.
3. Sin papelera: eliminar una versión es definitivo.
4. Probar en Edge y en Excel real el libro «Diferencias_…xlsx» (solo se comprobó que se genera sin errores).
""")
anexar('docs/INDICE_DOCUMENTACION.md', f"""
| `../versiones_bd.py` + `../lectura_estandar.py` + `../versionesBD.js` + `../versiones.css` + `herramientas/test_versiones_bd.py` + `herramientas/probar_versiones.js` | **Versiones de la base en parquet (entrada {n}):** copias de lo cargado en `datos/versiones/` (automática al terminar cada carga o restauración, últimas 5, y con nombre) para conservar el histórico, comparar (curva y tabla de diferencias), restaurar y eliminar. Diseño y plan en `superpowers/specs/` y `superpowers/plans/`. CLI: `python_portable\\\\python.exe versiones_bd.py --listar` | Vigente |
""")
EOF
```

Expected: tres líneas `… ok` (`CAMBIOS` en `CRLF`, las otras en `LF`). La fila del índice queda al final del archivo; muévela junto a las demás filas de herramientas si te molesta (es solo de orden).

- [ ] **Step 3: Actualizar el contexto para la próxima sesión**

En `docs/CONTEXTO_PARA_AGENTE.md`, en «Reglas de trabajo», agrega un punto:

```markdown
- **Versiones de la base (entrada de CAMBIOS más reciente):** cada carga guarda una copia en parquet en `datos/versiones/` (`versiones_bd.py`). Si falta el BI, el parquet de podas o el detalle del Excel, el cargador los toma de la última versión: ya no se vacía el histórico. Para volver atrás: `python_portable\python.exe versiones_bd.py --listar` y `--restaurar <id>` (o el botón «Restaurar» de «Carga de Datos»); restaurar no toca escenarios ni precios. `pyarrow` es obligatorio para cargar datos.
```

Y actualiza la frase «(siguiente: entrada N)» al número siguiente.

---

### Task 14: Puesta en marcha en la base real (pedir permiso antes)

Esta tarea **toca `datos/dashboard.db`**. No la ejecutes sin que el usuario lo confirme en el chat (dile: «voy a guardar tu base actual como "Ppto Ago 27/28 (septiembre)" y a cargar el presupuesto de noviembre; antes hago un respaldo»). Pídele también que **cierre su servidor** (`iniciar_servidor.bat`).

**Files:** ninguno (se usan los comandos de las tareas anteriores).

- [ ] **Step 1: Confirmar el estado de partida**

```bash
ls archivos/pendiente_de_cargar/ ; ls archivos/Presupuesto_Estandar_*.xlsx 2>/dev/null | wc -l
```

Expected: `Presupuesto_Estandar_2026-11-23.xlsx` en `pendiente_de_cargar/` y `0` archivos `Presupuesto_Estandar_*.xlsx` sueltos en `archivos/`. Y que la ida y vuelta de la Tarea 12 (paso 2) dio `True`.

- [ ] **Step 2: Respaldo y la versión «Ppto Ago 27/28 (septiembre)»**

```bash
python_portable/python.exe -I -c "import sys; sys.path.insert(0, '.'); import trabajo_bd; print(trabajo_bd.respaldar('datos/dashboard.db', 'antes_de_versiones'))"
python_portable/python.exe -I versiones_bd.py --guardar-actual "Ppto Ago 27/28 (septiembre)"
python_portable/python.exe -I versiones_bd.py --listar
```

Expected: la ruta del respaldo, `Guardada: <id>` y una lista con **una** versión (la con nombre, `27/28: 39,426,876 kg`). La automática «Estado anterior a las versiones» (la conversión única) se crea sola en el paso 3, justo antes de cargar.

- [ ] **Step 3: Cargar el presupuesto de noviembre**

```bash
cp archivos/pendiente_de_cargar/Presupuesto_Estandar_2026-11-23.xlsx archivos/
python_portable/python.exe -I cargar_datos.py
```

Expected: `Archivo: Presupuesto_Estandar_2026-11-23.xlsx`, estado `cargado`, `27/28` en `32,326,230` y `26/27` en `18,727,481`; en las tablas `cosecha_semana 8385`, `poda_real 301` y `detalle_excel 247`; y entre los avisos, dos líneas `Histórico conservado: …` (cosecha semanal del BI y poda real; el detalle del Excel sale del F-PYA de septiembre, que sigue en `archivos/`). Tarda unos 3 segundos y la lista de versiones queda con **tres**: la con nombre (39,426,876), «Estado anterior a las versiones» (39,426,876) y una automática nueva (32,326,230). Si en cambio dice `fallo` o `cosecha_semana 0`, **para**: restaura con `python_portable/python.exe -I versiones_bd.py --restaurar <id de la con nombre>` y revisa el informe.

- [ ] **Step 4: Verificar con la herramienta nueva**

```bash
python_portable/python.exe -I - <<'EOF'
import sys
sys.path.insert(0, '.')
import versiones_bd
db = 'datos/dashboard.db'
ago = next(v for v in versiones_bd.listar(db) if v['nombre'].startswith('Ppto Ago'))
d = versiones_bd.diferencias(db, ago['id'])
r = d['resumen']['27/28']
print('27/28 versión', round(r['version']), '| actual', round(r['actual']), '| cambio', round(r['delta']))
print('bloques que cambian:', len(d['filas']), {e: sum(1 for f in d['filas'] if f['estado'] == e) for e in ('cambio', 'nuevo', 'quitado')})
print('otras campañas sin cambio:', all(abs(v['delta']) < 1 for c, v in d['resumen'].items() if c != '27/28'))
EOF
```

Expected: `27/28 versión 39426876 | actual 32326230 | cambio -7100646`; `bloques: 41 {'cambio': 37, 'nuevo': 2, 'quitado': 2}` (Qali Q1: entran Apex y Sekoya Pop, salen Rocío e Imperial); y `otras campañas sin cambio: True`.

- [ ] **Step 5: Revisar en pantalla y dejar la entrada anotada**

Pídele al usuario que abra `iniciar_servidor.bat`, recargue con Ctrl+F5 y revise «Carga de Datos» → «Versiones de la base» (deben salir las tres versiones) y «Comparar» con «Ppto Ago 27/28 (septiembre)» en Escenarios con 27/28. Cuando lo confirme, agrega en la entrada de `CAMBIOS` de la Tarea 13: `Puesta en marcha (fecha): base real con 27/28 de noviembre (32.326.230 kg), histórico intacto (8.385 filas de cosecha, 301 podas, 247 de detalle) y versión «Ppto Ago 27/28 (septiembre)» guardada`, y en `PROXIMOS_AVANCES.md` §13 marca como hecho el punto 1 («Cargar … en la base real»).

**Si algo sale mal:** `python_portable/python.exe -I versiones_bd.py --restaurar <id de Ppto Ago>`, saca `Presupuesto_Estandar_2026-11-23.xlsx` de `archivos/` (devuélvelo a `pendiente_de_cargar/`) y, en el peor caso, copia de vuelta el respaldo de `datos/respaldo/dashboard_antes_de_versiones_*.db` sobre `datos/dashboard.db` con el servidor cerrado.

---

## Cobertura del diseño

| Sección del diseño | Tareas |
|---|---|
| §3 Qué es una versión (carpeta, manifiesto, parquets, claves naturales, trabajo) | 2 |
| §4 Componentes | 1, 2, 3, 8, 9 |
| §5.1 Cargar sin perder el histórico (antes, tomar lo que falta, controles, después) | 3, 5 |
| §5.2 Restaurar (respaldo, mismo cargador, trabajo intacto, rollback) | 3, 6, 9 |
| §5.3 Eliminar (confirmación, tope de 5 automáticas) | 2, 9 |
| §5.4 Primera versión (conversión única, ida y vuelta) | 4, 12, 14 |
| §6 API | 8 |
| §7 Pantalla (panel, curva, diferencias, Excel) | 9, 10, 11 |
| §8 Errores y límites (versión dañada, candado, pyarrow) | 2, 6, 8 |
| §9 Pruebas (Python y navegador) | 2-8, 12 |
| §10 Fuera de alcance | 13 (PROXIMOS_AVANCES §14) |

Cambios respecto del diseño (anotados en la Tarea 13): los ajustes de los escenarios van dentro de su fila en JSON; la curva de comparación solo con una campaña a la vista; la diferencia de kg va en el nombre de la curva; restaurar conserva la huella de la última carga.

## Ajustes hechos al ejecutar el plan (23/11/2026, Tareas 0 a 13)

El código final difiere del de los bloques de arriba en estos puntos, todos encontrados al ejecutar y verificar:

1. **`versiones_bd.carpeta()`** usa `versiones/` solo para `dashboard.db`; cualquier otra base usa `versiones_<nombre>/`. Sin esto, `test_detalle_excel` (varias bases en una carpeta temporal) fallaba 4 comprobaciones porque una base heredaba el detalle de las versiones de otra. Se agregó la comprobación «otra base en la misma carpeta no comparte las versiones».
2. **`servidor.py`** importa solo `detalle_excel` y `leer_estandar` de `lectura_estandar` (los demás nombres no se usaban; aislop los marcaba).
3. **Marcadores de trabajo** (`# --- FIN versiones_bd ---` y `# <<<FIN DE LAS PRUEBAS>>>`) se quitaron de los archivos finales.
4. **`probar_versiones.js`:** la curva se compara con el número de semanas de las otras series (el gráfico muestra solo las semanas de la campaña: 48 en 26/27, no 52) y siempre borra la versión de prueba que creó, aunque la prueba se corte a medias.
5. **Ventana de diferencias:** `.modal-box` limita el ancho a 560 px, así que `versiones.css` la lleva a 1.280 px (sin estilo en línea en el HTML) y las columnas tienen títulos cortos («kg vers.», «Poda act.») y anchos fijos para que quepan.
6. **Versiones de los archivos** al terminar: `versiones.css?v=3`, `versionesBD.js?v=4`, `datosBD.js?v=6`, `escenario.js?v=203`.
