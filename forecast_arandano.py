"""
Módulo de Forecast Arándano (Fase 1 · MVP):
- Convierte SOLO las hojas de Arándano del Excel «Forecast vs Wish List» a archivos Parquet limpios en datos/forecast/
  (excluye Palta y Espárrago).
- Sincroniza esos Parquet hacia tablas propias aisladas en datos/forecast_arandano.db (sin tocar datos/dashboard.db).
- Entrega un payload JSON consolidado para GET /api/forecast/datos en servidor.py.

Uso CLI:
  python forecast_arandano.py --excel "C:\\ruta\\al\\Forecast.xlsx"
  python forecast_arandano.py --verificar
"""

import argparse
import datetime
import hashlib
import json
import math
import os
import pathlib
import re
import sqlite3
import sys
import threading
import unicodedata

_ESCENARIOS_LOCK = threading.Lock()
_SQLITE_SYNC_LOCK = threading.Lock()

DIRECTORY = os.path.dirname(os.path.abspath(__file__))
FORECAST_DIR = os.path.join(DIRECTORY, "datos", "forecast")
FORECAST_DB = os.path.join(DIRECTORY, "datos", "forecast_arandano.db")

PARQUET_CORTES = os.path.join(FORECAST_DIR, "forecast_cortes.parquet")
PARQUET_FILAS = os.path.join(FORECAST_DIR, "forecast_arandano_filas.parquet")
PARQUET_SEMANAS = os.path.join(FORECAST_DIR, "forecast_arandano_semanas.parquet")
PARQUET_PARAM = os.path.join(FORECAST_DIR, "forecast_arandano_param_enos.parquet")
PARQUET_ALERTAS = os.path.join(FORECAST_DIR, "forecast_arandano_alertas.parquet")
META_JSON = os.path.join(FORECAST_DIR, "forecast_meta.json")

# Catálogo estándar de 53 semanas de campaña (Sem 17 inicio -> Sem 52 -> Sem 1 -> Sem 17 fin)
SEMANA_CATALOGO_STD = (
    [(1, 17, "Sem 17")]
    + [(w - 16, w, f"Sem {w}") for w in range(18, 53)]
    + [(w + 36, w, f"Sem {w}") for w in range(1, 17)]
    + [(53, 17, "Sem 17 (fin)")]
)
SEMANA_POR_ORDEN = {o: (n, etq) for o, n, etq in SEMANA_CATALOGO_STD}


def semana_iso_a_orden(semana_iso):
    """Mapea semana ISO 1..52 del simulador (ciclo may–abr) al orden_sem 2..53 del Forecast."""
    w = int(semana_iso)
    if w == 53:
        w = 52
    if 18 <= w <= 52:
        return w - 16
    if 1 <= w <= 16:
        return w + 36
    if w == 17:
        return 53
    return None

SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS forecast_meta (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS forecast_corte (
  corte_id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  origen TEXT NOT NULL,
  origen_detalle TEXT NOT NULL,
  motivo TEXT NOT NULL,
  campanias_tocadas TEXT NOT NULL,
  campanias_totales TEXT NOT NULL,
  totales_json TEXT NOT NULL,
  num_filas INTEGER NOT NULL,
  huella TEXT NOT NULL,
  es_activo INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS forecast_fila (
  fila_id INTEGER PRIMARY KEY,
  excel_row INTEGER NOT NULL,
  anio INTEGER NOT NULL,
  campania TEXT NOT NULL,
  campania_raw TEXT NOT NULL,
  fundo TEXT NOT NULL,
  opcion TEXT NOT NULL,
  modulo TEXT NOT NULL,
  variedad TEXT NOT NULL,
  condicion TEXT NOT NULL,
  version TEXT NOT NULL,
  licenciatario TEXT NOT NULL,
  licenciatario_std TEXT NOT NULL,
  ha REAL NOT NULL,
  kg_planta REAL,
  fase_enos TEXT NOT NULL,
  impacto REAL,
  kg_planta_ajustado REAL,
  plantas REAL,
  toneladas REAL NOT NULL,
  t_ha REAL,
  poda INTEGER,
  instalacion INTEGER,
  transicion INTEGER,
  inicio_cosecha INTEGER,
  fin_cosecha INTEGER,
  acumulado REAL,
  validacion_ok INTEGER NOT NULL,
  plantas_ha REAL,
  num_campania INTEGER,
  fecha_siembra TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ff_camp_ver ON forecast_fila(campania, version, fundo);
CREATE TABLE IF NOT EXISTS forecast_semana (
  fila_id INTEGER NOT NULL,
  orden_sem INTEGER NOT NULL,
  semana_num INTEGER NOT NULL,
  semana_etiqueta TEXT NOT NULL,
  toneladas REAL NOT NULL,
  PRIMARY KEY (fila_id, orden_sem)
);
CREATE INDEX IF NOT EXISTS idx_fs_orden ON forecast_semana(orden_sem);
CREATE TABLE IF NOT EXISTS forecast_param_enos (
  param_id INTEGER PRIMARY KEY,
  variedad TEXT NOT NULL,
  edad_campania INTEGER NOT NULL,
  plantas_ha REAL,
  kg_plt_conv REAL,
  t_ha_conv REAL,
  kg_plt_org REAL,
  t_ha_org REAL,
  f_neutro REAL,
  f_nino_mod REAL,
  f_nino_fuerte REAL,
  f_nino_muy_fuerte REAL,
  f_nina_fuerte REAL,
  f_nina_muy_fuerte REAL
);
CREATE TABLE IF NOT EXISTS forecast_alerta (
  alerta_id INTEGER PRIMARY KEY,
  severidad TEXT NOT NULL,
  categoria TEXT NOT NULL,
  hoja TEXT NOT NULL,
  referencia TEXT NOT NULL,
  campania TEXT NOT NULL,
  detalle TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS forecast_escenario (
  escenario_id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  color TEXT NOT NULL,
  config_json TEXT NOT NULL,
  resumen_json TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
"""


_EXCEL_ERR_RE = re.compile(
    r"^#(?:REF!|DIV/0!|VALUE!|N/A|NAME\?|NUM!|NULL!|SPILL!|CALC!|GETTING_DATA|FIELD!|UNKNOWN!)$",
    re.IGNORECASE,
)
_CTRL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_INT64_MIN = -(1 << 63)
_INT64_MAX = (1 << 63) - 1


def _parse_numero_texto(raw_str, estricto=False):
    s = raw_str.strip()
    if not s or s in ("-", "—"):
        return None
    if _EXCEL_ERR_RE.match(s):
        if estricto:
            raise ValueError(f"Error de fórmula Excel ({s})")
        return None
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        if re.fullmatch(r"[+-]?\d{1,3}(?:,\d{3})+", s):
            s = s.replace(",", "")
        elif s.count(",") == 1 and re.fullmatch(r"[+-]?\d+,\d+", s):
            s = s.replace(",", ".")
        else:
            if estricto:
                raise ValueError(f"Formato numérico ambiguo: {raw_str!r}")
            return None
    try:
        fv = float(s)
    except ValueError:
        if estricto:
            raise ValueError(f"Valor no numérico: {raw_str!r}")
        return None
    if math.isnan(fv) or math.isinf(fv):
        if estricto:
            raise ValueError(f"Valor inválido (NaN/Inf): {raw_str!r}")
        return None
    return fv


def _num(v):
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        fv = float(v)
        return None if (math.isnan(fv) or math.isinf(fv)) else fv
    return _parse_numero_texto(str(v), estricto=False)


def _num_valido(v, etiqueta="valor"):
    """Valida que el número no sea NaN, Inf, booleano, error de fórmula Excel ni negativo."""
    if v is None:
        return None
    if isinstance(v, bool):
        raise ValueError(f"{etiqueta} inválido (booleano).")
    if isinstance(v, (int, float)):
        fv = float(v)
    else:
        try:
            fv = _parse_numero_texto(str(v), estricto=True)
        except ValueError as e:
            raise ValueError(f"{etiqueta}: {e}")
        if fv is None:
            return None
    if math.isnan(fv) or math.isinf(fv):
        raise ValueError(f"{etiqueta} inválido (NaN/Inf): {v!r}")
    if fv < 0:
        raise ValueError(f"{etiqueta} no puede ser negativo: {fv}")
    return fv


def _int(v):
    n = _num(v)
    if n is None:
        return None
    if abs(n) > _INT64_MAX:
        return None
    return int(round(n))


def _str(v):
    if v is None or isinstance(v, bool):
        return ""
    if isinstance(v, float):
        if math.isnan(v) or math.isinf(v):
            return ""
        if v.is_integer() and abs(v) <= _INT64_MAX:
            return str(int(v))
    txt = _CTRL_CHARS_RE.sub("", str(v)).strip()
    if _EXCEL_ERR_RE.match(txt):
        return ""
    return txt


def _fecha_iso(v):
    if isinstance(v, (datetime.datetime, datetime.date)):
        return v.strftime("%Y-%m-%d")
    s = _str(v)
    return s[:10] if len(s) >= 10 and s[4:5] == "-" else s


def normalizar_campania(camp_raw, anio):
    """Convierte 'Camp. 29/30', 'Camp. 2026/2027', '2026/27' o año 29 -> '29/30' / '26/27'; None si es inválida."""
    s = _str(camp_raw)
    m = re.search(r"(?<![\d/])(?:20)?(\d{2})\s*/\s*(?:20)?(\d{2})(?![\d/])", s)
    if m:
        y1, y2 = int(m.group(1)), int(m.group(2))
        if y2 == (y1 + 1) % 100:
            return f"{y1:02d}/{y2:02d}"
        return None
    if anio is not None and not isinstance(anio, bool):
        try:
            yf = float(anio)
            if math.isfinite(yf) and 0 <= yf <= 2099:
                a = int(yf)
                a = a - 2000 if a >= 2000 else a
                if 0 <= a <= 99:
                    return f"{a:02d}/{(a + 1) % 100:02d}"
        except (TypeError, ValueError, OverflowError):
            pass
    return None


def _norm_clave(s):
    """Normaliza texto en minúsculas y sin tildes para cruzar variedades/fundos con Hoja4."""
    txt = unicodedata.normalize("NFD", _str(s).lower())
    txt = "".join(c for c in txt if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", txt).strip()


def es_fase_bloqueada(raw):
    """Identifica campañas vigentes ya castigadas en los datos base ('Fuerte' sin Niño/Niña)."""
    low = _str(raw).lower()
    return (
        low == "fuerte"
        or low.startswith("fuerte (")
        or "castigada" in low
        or "bloqueada" in low
    )


def normalizar_enos(raw):
    s = _str(raw)
    if not s:
        return ""
    low = s.lower()
    mapping = {
        "neutro": "Neutro",
        "niño moderado": "Niño Moderado",
        "niño fuerte": "Niño Fuerte",
        "niño muy fuerte": "Niño Muy Fuerte",
        "niña fuerte": "Niña Fuerte",
        "niña muy fuerte": "Niña Muy Fuerte",
        "fuerte": "Fuerte (Base castigada)",
        "fuerte (revisar)": "Fuerte (Base castigada)",
        "fuerte (base castigada)": "Fuerte (Base castigada)",
    }
    return mapping.get(low, s)


def _extraer_hoja4_rango(ws, min_col, max_col, nina_combinada=True):
    """Lee tablas paramétricas de Hoja4 manejando celdas combinadas verticales (Q:AB o fallback A:M)."""
    rows = list(
        ws.iter_rows(
            min_row=1,
            max_row=120,
            min_col=min_col,
            max_col=max_col,
            values_only=True,
        )
    )
    tiene_hdr = any(
        any(_norm_clave(c) == "variedad" for c in row if c is not None)
        and any(
            "neutro" in _norm_clave(c) or "plantas" in _norm_clave(c)
            for c in row
            if c is not None
        )
        for row in rows[:25]
    )
    if not tiene_hdr:
        return []

    out = []
    vistos = set()
    pid = 0
    cur_var = ""
    cur_enos = [None, None, None, None, None, None]  # neu, nm, nf, nmf, naf, namf

    for r in rows:
        if not r or all(x is None for x in r):
            cur_var = ""
            cur_enos = [None, None, None, None, None, None]
            continue

        c0 = _str(r[0]) if len(r) > 0 else ""
        if _norm_clave(c0) == "variedad":
            cur_var = ""
            cur_enos = [None, None, None, None, None, None]
            continue

        edad = _int(r[1]) if len(r) > 1 else None
        if c0:
            cur_var = c0
            cur_enos = [None, None, None, None, None, None]
        if not cur_var or edad is None or not (1 <= edad <= 10):
            continue

        k_h4 = (_norm_clave(cur_var), edad)
        if k_h4 in vistos:
            continue

        pl_ha = _num_valido(r[2], f"Hoja4 {cur_var} Plantas/ha") if len(r) > 2 else None
        kg_c = _num_valido(r[3], f"Hoja4 {cur_var} Año {edad} kg Conv") if len(r) > 3 else None
        tha_c = _num_valido(r[4], f"Hoja4 {cur_var} Año {edad} t/ha Conv") if len(r) > 4 else None
        kg_o = _num_valido(r[5], f"Hoja4 {cur_var} Año {edad} kg Org") if len(r) > 5 else None
        tha_o = _num_valido(r[6], f"Hoja4 {cur_var} Año {edad} t/ha Org") if len(r) > 6 else None

        f_neu = _num_valido(r[7], f"Hoja4 {cur_var} Año {edad} Neutro") if len(r) > 7 else None
        f_nm = _num_valido(r[8], f"Hoja4 {cur_var} Año {edad} Niño Mod") if len(r) > 8 else None
        f_nf = _num_valido(r[9], f"Hoja4 {cur_var} Año {edad} Niño Fuerte") if len(r) > 9 else None
        f_nmf = _num_valido(r[10], f"Hoja4 {cur_var} Año {edad} Niño Muy Fuerte") if len(r) > 10 else None
        f_naf = _num_valido(r[11], f"Hoja4 {cur_var} Año {edad} Niña Fuerte") if len(r) > 11 else None
        if nina_combinada:
            f_namf = f_naf
        else:
            f_namf = (
                _num_valido(r[12], f"Hoja4 {cur_var} Año {edad} Niña Muy Fuerte")
                if len(r) > 12
                else f_naf
            )

        # Forward-fill solo de multiplicadores ENOS combinados verticalmente dentro de la misma variedad
        raw_enos = [f_neu, f_nm, f_nf, f_nmf, f_naf, f_namf]
        eff_enos = []
        for idx_e, val_e in enumerate(raw_enos):
            if val_e is not None:
                cur_enos[idx_e] = val_e
                eff_enos.append(val_e)
            else:
                eff_enos.append(cur_enos[idx_e])

        if eff_enos[0] is None and kg_c is None and kg_o is None:
            continue

        vistos.add(k_h4)
        pid += 1
        out.append({
            "param_id": pid,
            "variedad": cur_var,
            "edad_campania": edad,
            "plantas_ha": pl_ha,
            "kg_plt_conv": kg_c,
            "t_ha_conv": tha_c,
            "kg_plt_org": kg_o,
            "t_ha_org": tha_o,
            "f_neutro": eff_enos[0],
            "f_nino_mod": eff_enos[1],
            "f_nino_fuerte": eff_enos[2],
            "f_nino_muy_fuerte": eff_enos[3],
            "f_nina_fuerte": eff_enos[4],
            "f_nina_muy_fuerte": eff_enos[5] if eff_enos[5] is not None else eff_enos[4],
        })
    return out


MIX_VARIEDADES_ENOS = {
    "f_neutro": 1.0,
    "f_nino_mod": 0.80,
    "f_nino_fuerte": 0.70,
    "f_nino_muy_fuerte": 0.60,
    "f_nina_fuerte": 1.10,
    "f_nina_muy_fuerte": 1.10,
}


def asegurar_mix_variedades(param_enos):
    """Agrega el perfil oficial 'Mix de Variedades' (100/80/70/60/110%) si no existe en Hoja4."""
    out = list(param_enos or [])
    if any(_norm_clave(p.get("variedad")) == "mix de variedades" for p in out):
        return out
    max_pid = max((int(p.get("param_id") or 0) for p in out), default=0)
    for edad in (1, 2, 3):
        max_pid += 1
        out.append({
            "param_id": max_pid,
            "variedad": "Mix de Variedades",
            "edad_campania": edad,
            "plantas_ha": None,
            "kg_plt_conv": None,
            "t_ha_conv": None,
            "kg_plt_org": None,
            "t_ha_org": None,
            **MIX_VARIEDADES_ENOS,
        })
    return out


def leer_hoja4_oficial(ws):
    """Lee Hoja4 exclusivamente desde las tablas oficiales Q:AB (fallback a A:M solo si Q:AB no existe) + Mix de Variedades."""
    params_q_ab = _extraer_hoja4_rango(ws, min_col=17, max_col=28, nina_combinada=True)
    base = params_q_ab if params_q_ab else _extraer_hoja4_rango(ws, min_col=1, max_col=14, nina_combinada=False)
    return asegurar_mix_variedades(base) if base else []


def _orden_camp_num(camp):
    m = re.match(r"^(\d{2})/(\d{2})$", _str(camp))
    return int(m.group(1)) if m else 999


def variedades_mix_actual_anteriores(filas):
    """Variedades operativas presentes en la campaña vigente ('Fuerte' bloqueada) o anteriores."""
    bloq_ords = [
        _orden_camp_num(f.get("campania"))
        for f in (filas or [])
        if f.get("version") == "OPERACIONES" and es_fase_bloqueada(f.get("fase_enos"))
    ]
    if bloq_ords:
        corte_ord = max(bloq_ords)
    else:
        ords = sorted(
            {
                _orden_camp_num(f.get("campania"))
                for f in (filas or [])
                if f.get("version") == "OPERACIONES"
            }
        )
        corte_ord = ords[0] if ords else -1
    return {
        _norm_clave(f.get("variedad"))
        for f in (filas or [])
        if f.get("version") == "OPERACIONES"
        and _norm_clave(f.get("variedad"))
        and _orden_camp_num(f.get("campania")) <= corte_ord
    }


def construir_ref_hoja4(param_enos):
    """Construye mapa normalizado (variedad_norm, edad) -> dict de factores ENOS."""
    ref = {}
    for p in param_enos or []:
        k = (_norm_clave(p.get("variedad")), int(p.get("edad_campania") or 3))
        f_naf = p.get("f_nina_fuerte")
        f_namf = p.get("f_nina_muy_fuerte")
        ref[k] = {
            "Neutro": p.get("f_neutro"),
            "Niño Moderado": p.get("f_nino_mod"),
            "Niño Fuerte": p.get("f_nino_fuerte"),
            "Niño Muy Fuerte": p.get("f_nino_muy_fuerte"),
            "Niña Fuerte": f_naf,
            "Niña Muy Fuerte": f_namf if f_namf is not None else f_naf,
        }
    return ref


def resolver_ref_hoja4(enos_ref, fundo, variedad, edad, vars_mix=None):
    """Resuelve factores ENOS:
    1) '<Variedad> / <Fundo>' (p. ej. Apex / Qali),
    2) '<Variedad>',
    3) 'Mix de Variedades' (si existe en campaña actual o anteriores),
    4) 'Nueva Variedad' (si solo entra en campañas futuras)."""
    ed = min(max(int(edad or 3), 1), 3)
    vn = _norm_clave(variedad)
    fn = _norm_clave(fundo)
    if vn and fn:
        hit_f = enos_ref.get((f"{vn} / {fn}", ed))
        if hit_f:
            return hit_f, "fundo"
    if vn:
        hit_v = enos_ref.get((vn, ed))
        if hit_v:
            return hit_v, "exacto"
    if vars_mix and vn in vars_mix:
        hit_mix = enos_ref.get(("mix de variedades", ed))
        if hit_mix:
            return hit_mix, "mix_variedades"
    hit_nv = enos_ref.get(("nueva variedad", ed))
    if hit_nv:
        return hit_nv, "nueva_variedad"
    return None, None


def _semana_num(etiqueta):
    m = re.search(r"(\d+)", str(etiqueta or ""))
    if not m:
        return 0
    val = int(m.group(1))
    return 17 if val == 172 else val


def aplicar_reglas_enos_hoja4(filas, semanas, param_enos):
    """Recalcula automáticamente Impacto, kg/planta ajustado, toneladas, t/ha y semanas
    según Hoja4 (Q:AB) + Mix de Variedades para todas las campañas NO bloqueadas ('Fuerte').
    Devuelve lista de tuplas con las filas ajustadas."""
    enos_ref = construir_ref_hoja4(param_enos)
    if not enos_ref:
        return []
    vars_mix = variedades_mix_actual_anteriores(filas)

    sem_by_fid = {}
    for s in semanas or []:
        sem_by_fid.setdefault(s["fila_id"], []).append(s)

    ajustadas = []
    for f in filas or []:
        if f.get("version") != "OPERACIONES":
            continue
        fe = f.get("fase_enos") or ""
        if not fe or es_fase_bloqueada(fe):
            continue
        edad = min(max(int(f.get("num_campania") or 3), 1), 3)
        ref_map, origen = resolver_ref_hoja4(
            enos_ref, f.get("fundo"), f.get("variedad"), edad, vars_mix=vars_mix
        )
        if not ref_map or fe not in ref_map or ref_map[fe] is None:
            continue
        imp_new = float(ref_map[fe])
        imp_old = f.get("impacto")
        if imp_old is not None and abs(float(imp_old) - imp_new) <= 1e-6:
            continue

        imp_old_f = float(imp_old) if (imp_old is not None and float(imp_old) > 0) else 1.0
        ratio = imp_new / imp_old_f
        ton_old = float(f.get("toneladas") or 0.0)
        ha = float(f.get("ha") or 0.0)
        pl = float(f.get("plantas") or 0.0)
        kg_base = f.get("kg_planta")

        if kg_base is not None and pl > 0:
            kg_aj_new = float(kg_base) * imp_new
            ton_new = (kg_aj_new * pl) / 1000.0
        else:
            ton_new = ton_old * ratio
            kg_aj_new = (
                float(f["kg_planta_ajustado"]) * ratio
                if f.get("kg_planta_ajustado") is not None
                else None
            )
        t_ha_new = (ton_new / ha) if ha > 0 else f.get("t_ha")

        sem_list = sem_by_fid.get(f["fila_id"], [])
        sem_ratio = (ton_new / ton_old) if ton_old > 1e-9 else ratio
        acum_new = 0.0
        for s in sem_list:
            s["toneladas"] = round(float(s["toneladas"]) * sem_ratio, 8)
            acum_new += s["toneladas"]
        if not sem_list:
            acum_new = ton_new

        f["impacto"] = round(imp_new, 8)
        f["kg_planta_ajustado"] = round(kg_aj_new, 8) if kg_aj_new is not None else None
        f["toneladas"] = round(ton_new, 8)
        f["t_ha"] = round(t_ha_new, 8) if t_ha_new is not None else None
        f["acumulado"] = round(acum_new, 8)
        ajustadas.append((
            f.get("excel_row") or f.get("fila_id"),
            f["campania"],
            f["fundo"],
            f["modulo"],
            f["variedad"],
            edad,
            origen,
            fe,
            round(imp_old_f, 4),
            round(imp_new, 4),
            round(ton_old, 4),
            round(ton_new, 4),
            round(ton_new - ton_old, 4),
        ))
    return ajustadas


def extraer_desde_excel(excel_path):
    """Extrae SOLO Arándano (BD_ARA + Hoja4 + MANTENEDOR) con auditoría de anomalías."""
    import openpyxl

    if not os.path.exists(excel_path):
        raise FileNotFoundError(f"No existe el archivo Excel: {excel_path}")

    wb = openpyxl.load_workbook(excel_path, read_only=True, data_only=True)
    try:
        if "BD_ARA" not in wb.sheetnames:
            if {"Resumen_Plurianual", "Matriz_Toneladas"} & set(wb.sheetnames):  # lo que baja «Exportar Excel» del Forecast (forecast.js)
                raise ValueError(
                    "Este archivo es una exportación del dashboard (reporte «Resumen_Plurianual / Matriz_Toneladas»), no el Excel fuente: "
                    "sube el Excel del Forecast que tiene la hoja 'BD_ARA' (p. ej. «… Forecast vs Wish List …xlsx»)."
                )
            raise ValueError(f"El archivo Excel no contiene la hoja 'BD_ARA' (trae: {', '.join(wb.sheetnames[:6])}).")

        # 1. Leer MANTENEDOR (Licenciatario -> LIC_STD)
        lic_map = {}
        if "MANTENEDOR" in wb.sheetnames:
            for r in wb["MANTENEDOR"].iter_rows(min_row=2, max_col=2, values_only=True):
                if len(r) < 2:
                    continue
                k, val = _str(r[0]), _str(r[1])
                if k and val:
                    lic_map[k.lower()] = val

        # 2. Leer Hoja4 desde las tablas oficiales Q:AB (fallback a A:M si Q:AB no existe)
        param_enos = leer_hoja4_oficial(wb["Hoja4"]) if "Hoja4" in wb.sheetnames else []

        # 3. Leer BD_ARA detectando automáticamente la fila de encabezados (filas 1..15)
        ws = wb["BD_ARA"]
        hdr_row_num = None
        hdr = None
        scan_rows = list(ws.iter_rows(min_row=1, max_row=15, min_col=1, max_col=90, values_only=True))
        for r_i, row_vals in enumerate(scan_rows, start=1):
            names_low = {str(h).strip().lower() for h in row_vals if h is not None}
            if "fundo" in names_low and "variedad" in names_low and ({"t", "toneladas", "ha"} & names_low):
                hdr_row_num = r_i
                hdr = row_vals
                break
        if hdr is None:
            raise ValueError("No se encontraron encabezados válidos ('Fundo', 'Variedad', 't'/'ha') en las primeras 15 filas de 'BD_ARA'.")

        idx = {str(h).strip(): i for i, h in enumerate(hdr) if h is not None}
        idx_low = {str(h).strip().lower(): i for i, h in enumerate(hdr) if h is not None}

        def col_get(row_tuple, *col_names):
            for col_name in col_names:
                pos = idx.get(col_name)
                if pos is None:
                    pos = idx_low.get(col_name.lower())
                if pos is not None and pos < len(row_tuple):
                    return row_tuple[pos]
            return None

        raw_week_cols = []
        for i, h in enumerate(hdr):
            if h is not None:
                lbl = str(h).strip()
                mw = re.match(r"^sem\.?\s*(\d{1,3})(?:\s*\(fin\))?$", lbl, re.IGNORECASE)
                if mw:
                    sn_raw = int(mw.group(1))
                    sn = 17 if sn_raw == 172 else sn_raw
                    if 1 <= sn <= 53:
                        raw_week_cols.append((i, sn, lbl))

        week_cols = []
        visto_sem17 = False
        hay_dos_sem17 = sum(1 for _, sn, _ in raw_week_cols if sn == 17) >= 2
        for pos_w, (col_i, sn, lbl) in enumerate(raw_week_cols):
            if sn == 17:
                if (hay_dos_sem17 and not visto_sem17) or (not hay_dos_sem17 and pos_w == 0 and len(raw_week_cols) > 1):
                    ord_s = 1
                else:
                    ord_s = 53
                visto_sem17 = True
            else:
                ord_s = semana_iso_a_orden(sn)
            if ord_s is not None:
                week_cols.append((col_i, ord_s, sn, lbl))

        filas = []
        semanas = []
        wl_camps = set()
        op_camps = set()

        fid = 0
        for offset, r in enumerate(ws.iter_rows(min_row=hdr_row_num + 1, min_col=1, max_col=len(hdr), values_only=True), start=hdr_row_num + 1):
            if offset - hdr_row_num > 100000:
                raise ValueError("La hoja BD_ARA excede el máximo de 100,000 filas permitidas.")
            if not r or all(x is None for x in r[: min(12, len(r))]):
                continue
            if _str(col_get(r, "Año")).lower() in ("año", "ano"):
                break  # otra tabla debajo con su propio encabezado (curvas del Wish List «Año | Criterio | …»): fin de la tabla principal
            cultivo_raw = _str(col_get(r, "Cultivo", "Especie", "Producto"))
            if cultivo_raw:
                c_norm = cultivo_raw.lower().replace("á", "a")
                if c_norm not in ("arandano", "arandanos", "blueberry", "blueberries"):
                    continue
            anio = _int(col_get(r, "Año"))
            fundo = _str(col_get(r, "Fundo"))
            camp_raw = _str(col_get(r, "Campaña"))
            if anio is None and not fundo and not camp_raw:
                continue
            if not fundo or fundo.lower().startswith("total"):
                continue
            camp = normalizar_campania(camp_raw, anio)
            if not camp or not re.fullmatch(r"\d{2}/\d{2}", camp):
                continue
            ver_raw = _str(col_get(r, "VERSIÓN", "Versión", "Version")).upper()
            if ver_raw and ver_raw not in ("OPERACIONES", "COMERCIAL"):
                continue
            version = "COMERCIAL" if (ver_raw == "COMERCIAL" or fundo.lower() == "wish list") else "OPERACIONES"
            anio = int(camp[:2])
            fid += 1
            # Columna 'Opción' de Excel se ignora en la lógica de la app (versionamiento propio en Parquets)
            opcion = ""
            modulo = _str(col_get(r, "Mód", "Mód.", "Módulo", "Modulo"))
            variedad = _str(col_get(r, "Variedad"))
            condicion = _str(col_get(r, "Condición", "Condicion"))
            ha_v = _num_valido(col_get(r, "ha", "Ha"), f"Fila {offset} (ha)")
            ha = 0.0 if ha_v is None else ha_v
            kg_plt = _num(col_get(r, "kg/Planta", "Kg/Planta"))
            enos_raw = _str(col_get(r, "Fase ENOS"))
            fase_enos = normalizar_enos(enos_raw)
            impacto = _num(col_get(r, "Impacto"))
            kg_plt_aj = _num(col_get(r, "Kg/planta Ajustado", "Kg/Planta Ajustado"))
            plantas = _num_valido(col_get(r, "Plantas"), f"Fila {offset} (Plantas)")
            ton_v = _num_valido(col_get(r, "t", "Toneladas"), f"Fila {offset} (t)")
            ton = 0.0 if ton_v is None else ton_v
            t_ha = _num(col_get(r, "t/ha"))
            if t_ha is None and ha > 0 and ton > 0:
                t_ha = ton / ha
            lic = _str(col_get(r, "Licenciatario"))
            lic_std = _str(col_get(r, "LICENCIATARIO STD", "Licenciatario Std")) or lic_map.get(lic.lower(), lic)
            poda = _int(col_get(r, "Poda"))
            instalacion = _int(col_get(r, "Instalación", "Instalacion"))
            transicion = _int(col_get(r, "Transición", "Transicion"))
            ini_cos = _int(col_get(r, "Inicio Cosecha"))
            fin_cos = _int(col_get(r, "Fin de Cosecha", "Fin Cosecha"))
            acum = _num(col_get(r, "Acumulado"))
            pl_ha = _num(col_get(r, "plantas/ha", "Plantas/ha"))
            if pl_ha is None and ha > 0 and plantas is not None and plantas > 0:
                pl_ha = plantas / ha
            num_camp = _int(col_get(r, "N° Campaña", "N° Camp.", "N Campana"))
            f_siembra = _fecha_iso(col_get(r, "F. Siembra", "Fecha de Siembra"))

            sem_map = {}
            for col_i, orden_s, sem_num, sem_lbl in week_cols:
                raw_sv = r[col_i] if col_i < len(r) else None
                sv = _num_valido(raw_sv, f"Fila {offset} ({sem_lbl})")
                if sv is not None and sv > 1e-9:
                    sem_map[orden_s] = sem_map.get(orden_s, 0.0) + sv
            sem_sum = 0.0
            for orden_s, sv in sorted(sem_map.items()):
                sem_sum += sv
                sn_std, lbl_std = SEMANA_POR_ORDEN.get(orden_s, (orden_s, f"Sem {orden_s}"))
                semanas.append({
                    "fila_id": fid,
                    "orden_sem": orden_s,
                    "semana_num": sn_std,
                    "semana_etiqueta": lbl_std,
                    "toneladas": round(sv, 8),
                })

            if acum is None:
                acum = sem_sum
            diff_val = abs((acum or 0.0) - ton)
            val_ok = 1 if (ton == 0 and diff_val < 0.05) or (ton > 0 and diff_val <= max(0.5, ton * 0.002)) else 0

            if version == "OPERACIONES":
                op_camps.add(camp)
            elif version == "COMERCIAL":
                wl_camps.add(camp)

            filas.append({
                "fila_id": fid,
                "excel_row": offset,
                "anio": anio or 0,
                "campania": camp,
                "campania_raw": camp_raw,
                "fundo": fundo,
                "opcion": opcion,
                "modulo": modulo,
                "variedad": variedad,
                "condicion": condicion,
                "version": version,
                "licenciatario": lic,
                "licenciatario_std": lic_std,
                "ha": round(ha, 8),
                "kg_planta": round(kg_plt, 8) if kg_plt is not None else None,
                "fase_enos": fase_enos,
                "impacto": round(impacto, 8) if impacto is not None else None,
                "kg_planta_ajustado": round(kg_plt_aj, 8) if kg_plt_aj is not None else None,
                "plantas": round(plantas, 6) if plantas is not None else None,
                "toneladas": round(ton, 8),
                "t_ha": round(t_ha, 8) if t_ha is not None else None,
                "poda": poda,
                "instalacion": instalacion,
                "transicion": transicion,
                "inicio_cosecha": ini_cos,
                "fin_cosecha": fin_cos,
                "acumulado": round(acum, 8) if acum is not None else None,
                "validacion_ok": val_ok,
                "plantas_ha": round(pl_ha, 6) if pl_ha is not None else None,
                "num_campania": num_camp,
                "fecha_siembra": f_siembra,
            })

        aplicar_reglas_enos_hoja4(filas, semanas, param_enos)
        alertas = recalcular_alertas(filas, param_enos)
        totales = calcular_totales_control(filas)

        meta = {
            "archivo_origen": os.path.basename(excel_path),
            "generado_en": datetime.datetime.now().isoformat(timespec="seconds"),
            "solo_cultivo": "Arándano",
            "total_filas": len(filas),
            "total_semanas": len(semanas),
            "total_param_enos": len(param_enos),
            "total_alertas": len(alertas),
            "campanias": sorted(op_camps | wl_camps),
            "campanias_comercial": sorted(wl_camps),
            "totales_control": totales,
        }
        return filas, semanas, param_enos, alertas, meta
    finally:
        wb.close()


def calcular_totales_control(filas):
    """Calcula totales de control por campaña (ACP, Qali, Wish List y ha) a 4 decimales."""
    totales = {}
    for f in filas:
        c = f["campania"]
        t = totales.setdefault(c, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
        if f["version"] == "OPERACIONES":
            if str(f["fundo"]).lower() == "qali":
                t["qali_t"] += float(f["toneladas"] or 0.0)
                t["qali_ha"] += float(f["ha"] or 0.0)
            else:
                t["acp_t"] += float(f["toneladas"] or 0.0)
                t["acp_ha"] += float(f["ha"] or 0.0)
        else:
            t["wl_t"] += float(f["toneladas"] or 0.0)
    for c in totales:
        for k in totales[c]:
            totales[c][k] = round(totales[c][k], 4)
    return totales


def recalcular_alertas(filas, param_enos):
    """Recalcula alertas consolidadas de auditoría a partir de filas + Hoja4 oficial (Q:AB + Mix de Variedades)."""
    enos_ref = construir_ref_hoja4(param_enos)
    vars_mix = variedades_mix_actual_anteriores(filas)

    bad_case_rows = []
    enos_fuerte_rows = []
    enos_mismatch_rows = []
    nino_positivo_rows = []
    vars_heredan_mix = {}
    vars_heredan_nv = {}
    vars_sin_hoja4 = {}
    val_diff_rows = []
    op_camps = set()
    wl_camps = set()

    for f in filas:
        camp = f["campania"]
        ver = f["version"]
        row_ref = f.get("excel_row") or f.get("fila_id") or 0
        if ver == "OPERACIONES":
            op_camps.add(camp)
        elif ver == "COMERCIAL":
            wl_camps.add(camp)

        camp_raw = f.get("campania_raw") or ""
        if camp_raw.startswith("camp."):
            bad_case_rows.append((row_ref, camp_raw, camp))
        fase_enos = f.get("fase_enos") or ""
        impacto = f.get("impacto")
        ton = float(f.get("toneladas") or 0.0)
        variedad = f.get("variedad") or ""
        fundo = f.get("fundo") or ""

        if es_fase_bloqueada(fase_enos):
            enos_fuerte_rows.append((row_ref, camp, impacto))
        elif ver == "OPERACIONES" and variedad and enos_ref:
            edad_key = min(max(f.get("num_campania") or 3, 1), 3)
            ref_map, origen_ref = resolver_ref_hoja4(enos_ref, fundo, variedad, edad_key, vars_mix=vars_mix)
            if origen_ref == "mix_variedades":
                vars_heredan_mix[variedad] = vars_heredan_mix.get(variedad, 0) + 1
            elif origen_ref == "nueva_variedad" and _norm_clave(variedad) != "nueva variedad":
                vars_heredan_nv[variedad] = vars_heredan_nv.get(variedad, 0) + 1
            elif ref_map is None:
                vars_sin_hoja4[variedad] = vars_sin_hoja4.get(variedad, 0) + 1

            if fase_enos and impacto is not None:
                es_nino_pos = fase_enos.startswith("Niño") and impacto > 1.005
                if es_nino_pos:
                    nino_positivo_rows.append((row_ref, camp, fundo, f["modulo"], variedad, fase_enos, round(impacto, 4), round(ton, 4)))
                elif ref_map and fase_enos in ref_map and ref_map[fase_enos] is not None:
                    expected = ref_map[fase_enos]
                    if abs(impacto - expected) > 0.015:
                        enos_mismatch_rows.append((row_ref, camp, fundo, f["modulo"], variedad, fase_enos, round(impacto, 4), round(expected, 4)))

        if not f.get("validacion_ok", 1) and ton > 0.1:
            val_diff_rows.append((row_ref, camp, fundo, f["modulo"], variedad, round(ton, 4), round(float(f.get("acumulado") or 0.0), 4)))

    alertas = []
    aid = 0

    def add_alerta(sev, cat, hoja, ref, camp, det):
        nonlocal aid
        aid += 1
        alertas.append({
            "alerta_id": aid,
            "severidad": sev,
            "categoria": cat,
            "hoja": hoja,
            "referencia": ref,
            "campania": camp,
            "detalle": det,
        })

    if bad_case_rows:
        sample = ", ".join(f"CB{r}" for r, _, _ in bad_case_rows[:8])
        add_alerta(
            "aviso",
            "Normalización de campaña",
            "BD_ARA",
            f"{sample} ({len(bad_case_rows)} filas)",
            ", ".join(sorted({x[2] for x in bad_case_rows})),
            f"Se detectaron {len(bad_case_rows)} filas con 'camp.' en minúscula (parte la campaña en tablas dinámicas). El cargador las unificó automáticamente.",
        )
    if enos_fuerte_rows:
        r_min = min(r for r, _, _ in enos_fuerte_rows)
        r_max = max(r for r, _, _ in enos_fuerte_rows)
        camps_bloq = ", ".join(sorted({x[1] for x in enos_fuerte_rows}))
        add_alerta(
            "info",
            "Campaña vigente bloqueada (Fuerte)",
            "BD_ARA",
            f"J{r_min}:K{r_max} ({len(enos_fuerte_rows)} filas)",
            camps_bloq,
            f"La campaña {camps_bloq} usa 'Fuerte (Base castigada)' porque sus rendimientos base ya incluyen el castigo climático vigente. El Simulador la bloquea automáticamente para evitar doble castigo.",
        )
    if enos_mismatch_rows:
        refs = ", ".join(f"K{r} ({fu} {v} {c}: {imp} vs {exp})" for r, c, fu, _, v, _, imp, exp in enos_mismatch_rows[:6])
        add_alerta(
            "revisar",
            "Desfase Impacto ENOS vs Hoja4 (Q:AB)",
            "BD_ARA / Hoja4 Q:AB",
            f"{len(enos_mismatch_rows)} celdas ({refs})",
            ", ".join(sorted({x[1] for x in enos_mismatch_rows})),
            f"Hay {len(enos_mismatch_rows)} filas donde la columna Impacto (K) de BD_ARA difiere del multiplicador oficial de Hoja4 (columnas Q:AB, considerando perfiles Qali y herencia 'Nueva Variedad').",
        )
    if nino_positivo_rows:
        refs = ", ".join(f"K{r} ({v} Mód {m}: {imp} · {t} t)" for r, _, _, m, v, _, imp, t in nino_positivo_rows[:6])
        add_alerta(
            "revisar",
            "Impacto > 1.00 en fase Niño",
            "BD_ARA",
            f"{len(nino_positivo_rows)} celdas ({refs})",
            ", ".join(sorted({x[1] for x in nino_positivo_rows})),
            f"En {len(nino_positivo_rows)} filas con Fase ENOS Niño Moderado figura Impacto = 1.10 (+10%) en BD_ARA, cuando el factor oficial de Mix de Variedades es 80% (0.80).",
        )
    if vars_heredan_mix or vars_heredan_nv:
        partes = []
        if vars_heredan_mix:
            partes.append(
                "Mix de Variedades (vigentes/anteriores · 100/80/70/60/110%): "
                + ", ".join(f"{v} ({n})" for v, n in sorted(vars_heredan_mix.items()))
            )
        if vars_heredan_nv:
            partes.append(
                "Nueva Variedad (solo futuras): "
                + ", ".join(f"{v} ({n})" for v, n in sorted(vars_heredan_nv.items()))
            )
        add_alerta(
            "info",
            "Herencia Mix de Variedades / Nueva Variedad",
            "Hoja4 Q:AB",
            f"{len(vars_heredan_mix) + len(vars_heredan_nv)} variedades",
            "Varias",
            " · ".join(partes) + ".",
        )
    if vars_sin_hoja4:
        lista_v = ", ".join(f"{v} ({n})" for v, n in sorted(vars_sin_hoja4.items()))
        add_alerta(
            "aviso",
            "Variedades sin referencia en Hoja4",
            "BD_ARA / Hoja4",
            f"{len(vars_sin_hoja4)} variedades",
            "Varias",
            f"Variedades operativas sin coincidencia ni fila 'Nueva Variedad' en Hoja4: {lista_v}.",
        )
    if val_diff_rows:
        refs = ", ".join(f"BX{r} ({c} {v}: sem {ac} vs t {t})" for r, c, _, _, v, t, ac in val_diff_rows[:5])
        add_alerta(
            "revisar",
            "Suma semanal vs Total toneladas",
            "BD_ARA",
            f"{len(val_diff_rows)} filas ({refs})",
            ", ".join(sorted({x[1] for x in val_diff_rows})),
            f"En {len(val_diff_rows)} filas la suma de semanas (Acumulado BX) difiere del total de toneladas (N).",
        )
    no_wl_camps = sorted(op_camps - wl_camps)
    if no_wl_camps:
        add_alerta(
            "info",
            "Horizonte sin Wish List",
            "BD_ARA",
            f"{len(no_wl_camps)} campañas",
            f"{no_wl_camps[0]}–{no_wl_camps[-1]}" if len(no_wl_camps) > 1 else no_wl_camps[0],
            f"Las campañas {', '.join(no_wl_camps)} tienen proyección operativa (ACP + Qali) pero no incluyen filas comerciales de Wish List.",
        )
    add_alerta(
        "info",
        "Total general del Excel",
        "Forecast Arándano",
        "A98:BL98",
        "Todas",
        "En la hoja 'Forecast Arándano' del Excel, la fila Total general suma ACP + Qali + Wish List (duplicando el volumen). En este dashboard la oferta (OPERACIONES) y la demanda (Wish List) se muestran siempre separadas.",
    )
    return alertas


def escribir_parquets(filas, semanas, param_enos, alertas, meta):
    """Compatibilidad CLI: escribe un corte oficial en el almacén acumulativo v2 de 5 Parquets."""
    import forecast_cortes

    with forecast_cortes.operacion():
        corte = forecast_cortes.registrar_desde_cli(
            filas, semanas, param_enos, alertas, meta, forecast_dir=FORECAST_DIR, db_path=FORECAST_DB
        )
    return corte


def huella_parquets(forecast_dir=FORECAST_DIR):
    h = hashlib.sha256()
    paths = [
        os.path.join(forecast_dir, "forecast_arandano_filas.parquet"),
        os.path.join(forecast_dir, "forecast_arandano_semanas.parquet"),
        os.path.join(forecast_dir, "forecast_arandano_param_enos.parquet"),
        os.path.join(forecast_dir, "forecast_arandano_alertas.parquet"),
        os.path.join(forecast_dir, "forecast_meta.json"),
    ]
    c_path = os.path.join(forecast_dir, "forecast_cortes.parquet")
    if os.path.exists(c_path):
        paths.insert(0, c_path)
    for p in paths:
        if not os.path.exists(p):
            return None
        st = os.stat(p)
        h.update(f"{os.path.basename(p)}:{st.st_size}:{int(st.st_mtime_ns)}|".encode("utf-8"))
    return h.hexdigest()


def sincronizar_sqlite_desde_parquet(db_path=FORECAST_DB, forzar=False, forecast_dir=FORECAST_DIR):
    """Sincroniza el corte activo de los 5 Parquets acumulativos (migrando v1->v2 si aplica) hacia SQLite."""
    import forecast_cortes

    with _SQLITE_SYNC_LOCK:
        if os.path.exists(os.path.join(forecast_dir, "forecast_arandano_filas.parquet")):
            forecast_cortes.asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)

        huella = huella_parquets(forecast_dir)
        if not huella:
            return {"disponible": False, "motivo": "No existen los archivos Parquet en datos/forecast/."}

        if not forzar and os.path.exists(db_path):
            try:
                con = sqlite3.connect(db_path, timeout=20)
                try:
                    con.execute("PRAGMA busy_timeout = 20000")
                    row = con.execute("SELECT valor FROM forecast_meta WHERE clave='huella_parquet'").fetchone()
                    has_corte_tbl = con.execute(
                        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='forecast_corte'"
                    ).fetchone()
                    if row and row[0] == huella and has_corte_tbl:
                        return {"disponible": True, "estado": "sin_cambios", "huella": huella}
                finally:
                    con.close()
            except sqlite3.Error:
                pass

        cortes, activo_id, filas, semanas, params, alertas, meta = forecast_cortes.leer_estado_activo_parquets(
            forecast_dir=forecast_dir
        )

        os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
        con = sqlite3.connect(db_path, timeout=20, isolation_level=None)
        try:
            con.execute("PRAGMA busy_timeout = 20000")
            con.executescript(SCHEMA_SQL)
            con.execute("BEGIN IMMEDIATE")
            try:
                con.execute("DELETE FROM forecast_semana")
                con.execute("DELETE FROM forecast_fila")
                con.execute("DELETE FROM forecast_param_enos")
                con.execute("DELETE FROM forecast_alerta")
                con.execute("DELETE FROM forecast_corte")
                con.execute("DELETE FROM forecast_meta")

                con.executemany(
                    """INSERT INTO forecast_corte (
                        corte_id, nombre, tipo, creado_en, origen, origen_detalle, motivo,
                        campanias_tocadas, campanias_totales, totales_json, num_filas, huella, es_activo
                    ) VALUES (
                        :corte_id, :nombre, :tipo, :creado_en, :origen, :origen_detalle, :motivo,
                        :campanias_tocadas, :campanias_totales, :totales_json, :num_filas, :huella, :es_activo
                    )""",
                    [{**c, "es_activo": 1 if c.get("es_activo") else 0} for c in cortes],
                )
                con.executemany(
                    """INSERT INTO forecast_fila (
                        fila_id, excel_row, anio, campania, campania_raw, fundo, opcion, modulo, variedad,
                        condicion, version, licenciatario, licenciatario_std, ha, kg_planta, fase_enos,
                        impacto, kg_planta_ajustado, plantas, toneladas, t_ha, poda, instalacion,
                        transicion, inicio_cosecha, fin_cosecha, acumulado, validacion_ok, plantas_ha,
                        num_campania, fecha_siembra
                    ) VALUES (
                        :fila_id, :excel_row, :anio, :campania, :campania_raw, :fundo, :opcion, :modulo, :variedad,
                        :condicion, :version, :licenciatario, :licenciatario_std, :ha, :kg_planta, :fase_enos,
                        :impacto, :kg_planta_ajustado, :plantas, :toneladas, :t_ha, :poda, :instalacion,
                        :transicion, :inicio_cosecha, :fin_cosecha, :acumulado, :validacion_ok, :plantas_ha,
                        :num_campania, :fecha_siembra
                    )""",
                    filas,
                )
                con.executemany(
                    "INSERT INTO forecast_semana (fila_id, orden_sem, semana_num, semana_etiqueta, toneladas) VALUES (:fila_id, :orden_sem, :semana_num, :semana_etiqueta, :toneladas)",
                    semanas,
                )
                con.executemany(
                    """INSERT INTO forecast_param_enos (
                        param_id, variedad, edad_campania, plantas_ha, kg_plt_conv, t_ha_conv,
                        kg_plt_org, t_ha_org, f_neutro, f_nino_mod, f_nino_fuerte,
                        f_nino_muy_fuerte, f_nina_fuerte, f_nina_muy_fuerte
                    ) VALUES (
                        :param_id, :variedad, :edad_campania, :plantas_ha, :kg_plt_conv, :t_ha_conv,
                        :kg_plt_org, :t_ha_org, :f_neutro, :f_nino_mod, :f_nino_fuerte,
                        :f_nino_muy_fuerte, :f_nina_fuerte, :f_nina_muy_fuerte
                    )""",
                    params,
                )
                con.executemany(
                    "INSERT INTO forecast_alerta (alerta_id, severidad, categoria, hoja, referencia, campania, detalle) VALUES (:alerta_id, :severidad, :categoria, :hoja, :referencia, :campania, :detalle)",
                    alertas,
                )
                con.execute("INSERT INTO forecast_meta (clave, valor) VALUES ('huella_parquet', ?)", (huella,))
                con.execute("INSERT INTO forecast_meta (clave, valor) VALUES ('corte_activo_id', ?)", (activo_id or "",))
                con.execute(
                    "INSERT INTO forecast_meta (clave, valor) VALUES ('meta_json', ?)",
                    (json.dumps({k: v for k, v in meta.items() if k != "anomalias_detalle"}, ensure_ascii=False),),
                )
                con.execute("COMMIT")
            except Exception:
                con.execute("ROLLBACK")
                raise
        finally:
            con.close()
        return {
            "disponible": True,
            "estado": "cargado",
            "huella": huella,
            "corte_activo_id": activo_id,
            "cortes": len(cortes),
            "filas": len(filas),
            "semanas": len(semanas),
        }


def leer_forecast_api(db_path=FORECAST_DB, corte_id=None, forecast_dir=FORECAST_DIR):
    """Sincroniza desde Parquet si hace falta y devuelve el payload JSON para /api/forecast/datos."""
    if corte_id:
        import forecast_cortes

        return forecast_cortes.leer_corte_payload(corte_id, forecast_dir=forecast_dir, db_path=db_path)

    try:
        sync = sincronizar_sqlite_desde_parquet(db_path=db_path, forecast_dir=forecast_dir)
    except ImportError:
        sync = {"disponible": False}
    if not sync.get("disponible") and not os.path.exists(db_path):
        return None
    uri_ro = pathlib.Path(db_path).resolve().as_uri() + "?mode=ro"
    con = sqlite3.connect(uri_ro, uri=True, timeout=20)
    con.execute("PRAGMA busy_timeout = 20000")
    con.row_factory = sqlite3.Row
    try:
        meta_row = con.execute("SELECT valor FROM forecast_meta WHERE clave='meta_json'").fetchone()
        meta = json.loads(meta_row[0]) if meta_row else {}
        has_corte_tbl = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='forecast_corte'"
        ).fetchone()
        corte_row = con.execute("SELECT * FROM forecast_corte WHERE es_activo = 1 LIMIT 1").fetchone() if has_corte_tbl else None
        corte_activo = None
        if corte_row:
            corte_activo = {
                "corte_id": corte_row["corte_id"],
                "nombre": corte_row["nombre"],
                "tipo": corte_row["tipo"],
                "creado_en": corte_row["creado_en"],
                "origen": corte_row["origen"],
                "origen_detalle": corte_row["origen_detalle"],
                "motivo": corte_row["motivo"],
                "campanias_tocadas": json.loads(corte_row["campanias_tocadas"] or "[]"),
                "campanias_totales": json.loads(corte_row["campanias_totales"] or "[]"),
                "num_filas": corte_row["num_filas"],
                "huella": corte_row["huella"],
                "es_activo": True,
            }
        filas = [dict(r) for r in con.execute("SELECT * FROM forecast_fila ORDER BY anio, version, fundo, modulo, variedad")]
        semanas_por_fila = {}
        etiquetas_sem = {}
        for r in con.execute("SELECT fila_id, orden_sem, semana_num, semana_etiqueta, toneladas FROM forecast_semana ORDER BY fila_id, orden_sem"):
            etiquetas_sem[r["orden_sem"]] = [r["semana_num"], r["semana_etiqueta"]]
            semanas_por_fila.setdefault(str(r["fila_id"]), []).append([r["orden_sem"], r["toneladas"]])
        params = [dict(r) for r in con.execute("SELECT * FROM forecast_param_enos ORDER BY variedad, edad_campania")]
        alertas = [dict(r) for r in con.execute("SELECT * FROM forecast_alerta ORDER BY alerta_id")]
        return {
            "disponible": True,
            "fuente": "parquet->sqlite",
            "corteActivo": corte_activo,
            "meta": meta,
            "semanasCatalogo": [
                {"orden": k, "num": v[0], "etiqueta": v[1]} for k, v in sorted(etiquetas_sem.items())
            ],
            "filas": filas,
            "semanasPorFila": semanas_por_fila,
            "paramEnos": params,
            "alertas": alertas,
        }
    finally:
        con.close()


# ------------------------------------------------------------------ Escenarios Estratégicos de Forecast (Fase 2)
ESCENARIOS_FILE = "forecast_escenarios.json"


def _ruta_escenarios(forecast_dir=FORECAST_DIR):
    return os.path.join(forecast_dir, ESCENARIOS_FILE)


def _validar_sin_nan(obj, max_depth=32):
    """Rechaza cualquier NaN/Infinity anidado o profundidad excesiva (iterativo, sin RecursionError)."""
    stack = [(obj, 0)]
    while stack:
        cur, depth = stack.pop()
        if depth > max_depth:
            raise ValueError(f"La configuración excede la profundidad máxima permitida ({max_depth}).")
        if isinstance(cur, float) and (math.isnan(cur) or math.isinf(cur)):
            raise ValueError("El escenario contiene valores numéricos inválidos (NaN/Inf).")
        if isinstance(cur, dict):
            for v in cur.values():
                stack.append((v, depth + 1))
        elif isinstance(cur, list):
            for v in cur:
                stack.append((v, depth + 1))


def _sincronizar_escenarios_sqlite(items, db_path=FORECAST_DB):
    if not db_path:
        return
    os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
    con = sqlite3.connect(db_path, timeout=30)
    try:
        con.execute("PRAGMA busy_timeout = 15000")
        con.executescript(SCHEMA_SQL)
        con.execute("DELETE FROM forecast_escenario")
        con.executemany(
            """INSERT INTO forecast_escenario (
                escenario_id, nombre, descripcion, color, config_json, resumen_json, creado_en, actualizado_en
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                (
                    it["escenario_id"],
                    it["nombre"],
                    it["descripcion"],
                    it["color"],
                    json.dumps(it["config"], ensure_ascii=False, allow_nan=False),
                    json.dumps(it["resumen"], ensure_ascii=False, allow_nan=False),
                    it["creado_en"],
                    it["actualizado_en"],
                )
                for it in items
            ],
        )
        con.commit()
    finally:
        con.close()


def _sanear_lista_escenarios(data):
    if not isinstance(data, list):
        return None
    out = []
    for it in data:
        if (
            isinstance(it, dict)
            and isinstance(it.get("escenario_id"), str)
            and it["escenario_id"].strip()
            and isinstance(it.get("nombre"), str)
            and it["nombre"].strip()
        ):
            out.append({
                "escenario_id": it["escenario_id"].strip(),
                "nombre": it["nombre"].strip(),
                "descripcion": str(it.get("descripcion") or ""),
                "color": str(it.get("color") or "#0b5a4b"),
                "config": it["config"] if isinstance(it.get("config"), dict) else {},
                "resumen": it["resumen"] if isinstance(it.get("resumen"), dict) else {},
                "creado_en": str(it.get("creado_en") or ""),
                "actualizado_en": str(it.get("actualizado_en") or ""),
            })
    return out


def _leer_escenarios_sqlite(db_path):
    import pathlib

    items = []
    if not db_path or not os.path.exists(db_path):
        return items
    try:
        con = sqlite3.connect(pathlib.Path(db_path).resolve().as_uri() + "?mode=ro", uri=True, timeout=15)
        con.row_factory = sqlite3.Row
    except sqlite3.Error:
        return items
    try:
        exists = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='forecast_escenario'"
        ).fetchone()
        if exists:
            for r in con.execute("SELECT * FROM forecast_escenario ORDER BY actualizado_en DESC"):
                try:
                    cfg = json.loads(r["config_json"] or "{}")
                except Exception:
                    cfg = {}
                try:
                    res = json.loads(r["resumen_json"] or "{}")
                except Exception:
                    res = {}
                items.append({
                    "escenario_id": r["escenario_id"],
                    "nombre": r["nombre"],
                    "descripcion": r["descripcion"],
                    "color": r["color"],
                    "config": cfg if isinstance(cfg, dict) else {},
                    "resumen": res if isinstance(res, dict) else {},
                    "creado_en": r["creado_en"],
                    "actualizado_en": r["actualizado_en"],
                })
    finally:
        con.close()
    return items


def _leer_escenarios_archivo(forecast_dir=FORECAST_DIR, db_path=None):
    ruta = _ruta_escenarios(forecast_dir)
    if os.path.exists(ruta):
        try:
            with open(ruta, encoding="utf-8") as f:
                raw = json.load(f)
            saneados = _sanear_lista_escenarios(raw)
            if saneados is not None and (saneados or raw == []):
                return saneados
        except Exception as e:  # JSON dañado o ilegible: respaldo de SQLite, y queda registrado
            print(f"forecast_escenarios.json ilegible ({e}); se usa el respaldo de SQLite.", file=sys.stderr)
            return _leer_escenarios_sqlite(db_path) if db_path else []
    # Respaldo resiliente desde SQLite si el JSON faltaba, estaba corrupto o traía elementos inválidos
    if db_path:
        return _leer_escenarios_sqlite(db_path)
    return []


def _escribir_escenarios_archivo(items, forecast_dir=FORECAST_DIR):
    os.makedirs(forecast_dir, exist_ok=True)
    ruta = _ruta_escenarios(forecast_dir)
    tmp = f"{ruta}.{os.getpid()}.{threading.get_ident()}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(items, f, ensure_ascii=False, indent=2, allow_nan=False)
        os.replace(tmp, ruta)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError as e:  # el temporal huérfano no afecta los datos; solo se avisa
                print(f"No se pudo borrar el temporal {tmp}: {e}", file=sys.stderr)


def listar_escenarios_forecast(forecast_dir=FORECAST_DIR, db_path=FORECAST_DB):
    """Lista los escenarios estratégicos guardados del Forecast (Fase 2)."""
    with _ESCENARIOS_LOCK:
        items = _leer_escenarios_archivo(forecast_dir, db_path=db_path)
        items.sort(key=lambda x: (x.get("actualizado_en") or "", x.get("escenario_id") or ""), reverse=True)
        return items


def guardar_escenario_forecast(payload, forecast_dir=FORECAST_DIR, db_path=FORECAST_DB):
    """Crea o actualiza un escenario estratégico de Forecast (ENOS + Hoja4 + Proyectos Opcionales)."""
    if not isinstance(payload, dict):
        raise ValueError("Payload de escenario inválido.")
    raw_nom = payload.get("nombre")
    if not isinstance(raw_nom, str):
        raise ValueError("El nombre del escenario debe ser texto.")
    nombre = _CTRL_CHARS_RE.sub("", raw_nom).strip()
    if not (1 <= len(nombre) <= 80):
        raise ValueError("Escribe un nombre de 1 a 80 caracteres para el escenario.")
    raw_desc = payload.get("descripcion")
    descripcion = _CTRL_CHARS_RE.sub("", raw_desc).strip()[:240] if isinstance(raw_desc, str) else ""
    color = str(payload.get("color") or "#0b5a4b").strip()
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        color = "#0b5a4b"
    config = payload.get("config")
    if not isinstance(config, dict):
        raise ValueError("Falta la configuración del escenario ('config').")
    resumen = payload.get("resumen") if isinstance(payload.get("resumen"), dict) else {}
    _validar_sin_nan(config)
    _validar_sin_nan(resumen)

    with _ESCENARIOS_LOCK:
        items = _leer_escenarios_archivo(forecast_dir, db_path=db_path)
        ahora = datetime.datetime.now().isoformat(timespec="seconds")
        eid_req = str(payload.get("escenario_id") or "").strip()

        if eid_req:
            if not re.fullmatch(r"[0-9A-Za-z_\-]{1,80}", eid_req):
                raise ValueError("Identificador de escenario no válido.")
            existente = next((x for x in items if x["escenario_id"] == eid_req), None)
            if existente:
                existente.update({
                    "nombre": nombre,
                    "descripcion": descripcion,
                    "color": color,
                    "config": config,
                    "resumen": resumen,
                    "actualizado_en": ahora,
                })
                _escribir_escenarios_archivo(items, forecast_dir=forecast_dir)
                _sincronizar_escenarios_sqlite(items, db_path=db_path)
                return existente

        if len(items) >= 200:
            raise ValueError("Límite máximo de 200 escenarios guardados alcanzado.")

        slug = re.sub(r"[^a-z0-9]+", "-", nombre.lower()).strip("-")[:32] or "esc"
        base_id = f"{datetime.datetime.now():%Y%m%d-%H%M%S}_{slug}"
        existentes = {x["escenario_id"] for x in items}
        eid = base_id
        n = 1
        while eid in existentes:
            n += 1
            eid = f"{base_id}-{n}"

        nuevo = {
            "escenario_id": eid,
            "nombre": nombre,
            "descripcion": descripcion,
            "color": color,
            "config": config,
            "resumen": resumen,
            "creado_en": ahora,
            "actualizado_en": ahora,
        }
        items.insert(0, nuevo)
        _escribir_escenarios_archivo(items, forecast_dir=forecast_dir)
        _sincronizar_escenarios_sqlite(items, db_path=db_path)
        return nuevo


def eliminar_escenario_forecast(escenario_id, forecast_dir=FORECAST_DIR, db_path=FORECAST_DB):
    """Elimina un escenario guardado del Forecast."""
    eid = str(escenario_id or "").strip()
    if not re.fullmatch(r"[0-9A-Za-z_\-]{1,80}", eid):
        raise KeyError("Identificador de escenario no válido.")
    with _ESCENARIOS_LOCK:
        items = _leer_escenarios_archivo(forecast_dir, db_path=db_path)
        nuevos = [x for x in items if x["escenario_id"] != eid]
        if len(nuevos) == len(items):
            raise KeyError(f"No existe el escenario «{eid}».")
        _escribir_escenarios_archivo(nuevos, forecast_dir=forecast_dir)
        _sincronizar_escenarios_sqlite(nuevos, db_path=db_path)
        return {"ok": True, "eliminado": eid}


def main():
    p = argparse.ArgumentParser(description="Convierte Forecast Arándano (Excel) a Parquet y SQLite propio.")
    p.add_argument("--excel", help="Ruta al archivo Excel fuente (solo se procesan hojas de Arándano).")
    p.add_argument("--forzar-sqlite", action="store_true", help="Reconstruye datos/forecast_arandano.db desde Parquet.")
    p.add_argument("--verificar", action="store_true", help="Muestra resumen de control de los datos cargados.")
    args = p.parse_args()

    if args.excel:
        filas, semanas, param_enos, alertas, meta = extraer_desde_excel(args.excel)
        escribir_parquets(filas, semanas, param_enos, alertas, meta)
        sync = sincronizar_sqlite_desde_parquet(forzar=True)
        print(f"Parquets escritos en: {FORECAST_DIR}")
        print(f"SQLite sincronizado: {FORECAST_DB} -> {sync}")
        print(f"Filas: {meta['total_filas']} | Semanas >0: {meta['total_semanas']} | Param ENOS: {meta['total_param_enos']} | Alertas: {meta['total_alertas']}")
        print("\n=== ALERTAS DE AUDITORÍA PARA SUPERVISOR ===")
        for a in alertas:
            print(f"  [{a['severidad']}] {a['categoria']} ({a['campania']}): {a['detalle']}")
        print("\n=== TOTALES DE CONTROL POR CAMPAÑA (toneladas) ===")
        for c, t in sorted(meta["totales_control"].items()):
            print(f"  {c}: ACP={t['acp_t']:12,.4f} t ({t['acp_ha']:9.4f} ha) | Qali={t['qali_t']:10,.4f} t ({t['qali_ha']:8.4f} ha) | Oferta={t['acp_t']+t['qali_t']:12,.4f} t | WL={t['wl_t']:12,.4f} t")

    elif args.forzar_sqlite or args.verificar:
        sync = sincronizar_sqlite_desde_parquet(forzar=args.forzar_sqlite)
        print("Sync:", sync)
        data = leer_forecast_api()
        if data:
            print("Payload API listo:", data["meta"]["archivo_origen"], "| filas:", len(data["filas"]), "| semanasCatalogo:", len(data["semanasCatalogo"]))
    else:
        p.print_help()


if __name__ == "__main__":
    main()
