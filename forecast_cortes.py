"""
Motor de Cortes Acumulativos en Parquet y Puente Proceso -> Forecast (Arándano).

Diseño: docs/superpowers/specs/2026-11-23-forecast-cortes-y-puente-design.md

Invariantes:
- En `datos/forecast/` siempre existen exactamente 5 archivos Parquet fijos (compresión zstd):
    1. forecast_cortes.parquet
    2. forecast_arandano_filas.parquet
    3. forecast_arandano_semanas.parquet
    4. forecast_arandano_param_enos.parquet
    5. forecast_arandano_alertas.parquet
  más `forecast_meta.json` con el resumen del corte activo.
- Toda escritura es atómica (*.tmp -> os.replace) bajo un candado threading.Lock (409 si ocupado).
- Máximo 5 cortes automáticos inactivos (poda y compactación automática); los cortes oficiales solo se borran a mano.
- Nunca abre ni modifica `datos/dashboard.db`.
"""

import contextlib
import datetime as dt
import hashlib
import json
import math
import os
import re
import tempfile
import threading
import unicodedata
import zipfile

import pyarrow as pa
import pyarrow.parquet as pq

import forecast_arandano as fa

MAX_CORTES_AUTOMATICOS = 5
_CANDADO = threading.Lock()
_IO_LOCK = threading.RLock()


class Ocupado(Exception):
    """Ya hay otra operación de escritura sobre el Forecast en curso (HTTP 409)."""


class CorteInvalido(Exception):
    """Corte inexistente (404), operación no permitida (400) o datos inválidos (422)."""

    def __init__(self, mensaje, codigo=400):
        super().__init__(mensaje)
        self.codigo = codigo


@contextlib.contextmanager
def operacion():
    """Exclusión mutua para escrituras de cortes, cargas Excel y puente."""
    if not _CANDADO.acquire(blocking=False):
        raise Ocupado("Hay otra operación sobre Forecast Arándano en curso: espera unos segundos e intenta de nuevo.")
    try:
        yield
    finally:
        _CANDADO.release()


# ------------------------------------------------------------------ Esquemas Arrow fijos
SCHEMA_CORTES = pa.schema([
    ("corte_id", pa.string()),
    ("nombre", pa.string()),
    ("tipo", pa.string()),
    ("creado_en", pa.string()),
    ("origen", pa.string()),
    ("origen_detalle", pa.string()),
    ("motivo", pa.string()),
    ("campanias_tocadas", pa.string()),
    ("campanias_totales", pa.string()),
    ("totales_json", pa.string()),
    ("num_filas", pa.int64()),
    ("huella", pa.string()),
    ("es_activo", pa.bool_()),
])

SCHEMA_FILAS = pa.schema([
    ("corte_id", pa.string()),
    ("fila_id", pa.int64()),
    ("excel_row", pa.int64()),
    ("anio", pa.int64()),
    ("campania", pa.string()),
    ("campania_raw", pa.string()),
    ("fundo", pa.string()),
    ("opcion", pa.string()),
    ("modulo", pa.string()),
    ("variedad", pa.string()),
    ("condicion", pa.string()),
    ("version", pa.string()),
    ("licenciatario", pa.string()),
    ("licenciatario_std", pa.string()),
    ("ha", pa.float64()),
    ("kg_planta", pa.float64()),
    ("fase_enos", pa.string()),
    ("impacto", pa.float64()),
    ("kg_planta_ajustado", pa.float64()),
    ("plantas", pa.float64()),
    ("toneladas", pa.float64()),
    ("t_ha", pa.float64()),
    ("poda", pa.int64()),
    ("instalacion", pa.int64()),
    ("transicion", pa.int64()),
    ("inicio_cosecha", pa.int64()),
    ("fin_cosecha", pa.int64()),
    ("acumulado", pa.float64()),
    ("validacion_ok", pa.int64()),
    ("plantas_ha", pa.float64()),
    ("num_campania", pa.int64()),
    ("fecha_siembra", pa.string()),
])

SCHEMA_SEMANAS = pa.schema([
    ("corte_id", pa.string()),
    ("fila_id", pa.int64()),
    ("orden_sem", pa.int64()),
    ("semana_num", pa.int64()),
    ("semana_etiqueta", pa.string()),
    ("toneladas", pa.float64()),
])

SCHEMA_PARAM = pa.schema([
    ("corte_id", pa.string()),
    ("param_id", pa.int64()),
    ("variedad", pa.string()),
    ("edad_campania", pa.int64()),
    ("plantas_ha", pa.float64()),
    ("kg_plt_conv", pa.float64()),
    ("t_ha_conv", pa.float64()),
    ("kg_plt_org", pa.float64()),
    ("t_ha_org", pa.float64()),
    ("f_neutro", pa.float64()),
    ("f_nino_mod", pa.float64()),
    ("f_nino_fuerte", pa.float64()),
    ("f_nino_muy_fuerte", pa.float64()),
    ("f_nina_fuerte", pa.float64()),
    ("f_nina_muy_fuerte", pa.float64()),
])

SCHEMA_ALERTAS = pa.schema([
    ("corte_id", pa.string()),
    ("alerta_id", pa.int64()),
    ("severidad", pa.string()),
    ("categoria", pa.string()),
    ("hoja", pa.string()),
    ("referencia", pa.string()),
    ("campania", pa.string()),
    ("detalle", pa.string()),
])


# ------------------------------------------------------------------ Rutas y utilidades
def _rutas(forecast_dir=fa.FORECAST_DIR):
    return {
        "cortes": os.path.join(forecast_dir, "forecast_cortes.parquet"),
        "filas": os.path.join(forecast_dir, "forecast_arandano_filas.parquet"),
        "semanas": os.path.join(forecast_dir, "forecast_arandano_semanas.parquet"),
        "param": os.path.join(forecast_dir, "forecast_arandano_param_enos.parquet"),
        "alertas": os.path.join(forecast_dir, "forecast_arandano_alertas.parquet"),
        "meta": os.path.join(forecast_dir, "forecast_meta.json"),
    }


def _slug(texto):
    s = unicodedata.normalize("NFD", str(texto or "").lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:36] or "corte"


def _nuevo_corte_id(nombre, existentes):
    ahora = dt.datetime.now()
    base = f"{ahora:%Y%m%d-%H%M%S}_{_slug(nombre)}"
    cid = base
    n = 1
    while cid in existentes:
        n += 1
        cid = f"{base}-{n}"
    return cid, ahora.isoformat(timespec="seconds")


def _validar_id(corte_id):
    if not re.fullmatch(r"[0-9A-Za-z_\-]{1,100}", str(corte_id or "")):
        raise CorteInvalido("Identificador de corte no válido.", 404)
    return str(corte_id)


def _clave_natural(fundo, modulo, variedad, condicion):
    def norm(s):
        txt = fa._str(s)
        txt = unicodedata.normalize("NFD", txt)
        txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
        return re.sub(r"\s+", " ", txt.strip()).lower()

    return (norm(fundo), norm(modulo), norm(variedad), norm(condicion))


def _clave_campania(campania, fundo, modulo, variedad, condicion):
    return (str(campania or "").strip(),) + _clave_natural(fundo, modulo, variedad, condicion)


def _orden_camp(c):
    m = re.match(r"^(\d{2})/(\d{2})$", str(c or ""))
    return int(m.group(1)) if m else 999


def _sin_corte_id(rows):
    return [{k: v for k, v in r.items() if k != "corte_id"} for r in rows]


def _con_corte_id(rows, corte_id):
    return [{**r, "corte_id": corte_id} for r in rows]


def _normalizar_para_schema(rows, schema):
    _i64_max = (1 << 63) - 1
    cols = {}
    for field in schema:
        name = field.name
        t = field.type
        vals = []
        for r in rows:
            v = r.get(name)
            if v is None:
                if pa.types.is_string(t):
                    vals.append("")
                elif pa.types.is_boolean(t):
                    vals.append(False)
                else:
                    vals.append(None)
            elif pa.types.is_string(t):
                vals.append(str(v))
            elif pa.types.is_boolean(t):
                vals.append(bool(v))
            elif pa.types.is_integer(t):
                fv = float(v)
                if math.isnan(fv) or math.isinf(fv) or abs(fv) > _i64_max:
                    vals.append(None)
                else:
                    vals.append(int(round(fv)))
            elif pa.types.is_floating(t):
                fv = float(v)
                vals.append(None if (math.isnan(fv) or math.isinf(fv)) else fv)
            else:
                vals.append(v)
        cols[name] = pa.array(vals, type=t)
    return pa.table(cols, schema=schema)


def huella_contenido(filas, semanas, param_enos):
    """SHA-256 determinista del contenido lógico de un corte (independiente de corte_id)."""
    f_clean = sorted(
        _sin_corte_id(filas),
        key=lambda x: (
            str(x.get("campania") or ""),
            str(x.get("version") or ""),
            str(x.get("fundo") or ""),
            str(x.get("condicion") or ""),
            str(x.get("modulo") or ""),
            str(x.get("variedad") or ""),
            int(x.get("fila_id") or 0),
        ),
    )
    s_clean = sorted(
        _sin_corte_id(semanas),
        key=lambda x: (int(x.get("fila_id") or 0), int(x.get("orden_sem") or 0)),
    )
    p_clean = sorted(
        _sin_corte_id(param_enos),
        key=lambda x: (str(x.get("variedad") or ""), int(x.get("edad_campania") or 0)),
    )
    blob = json.dumps({"f": f_clean, "s": s_clean, "p": p_clean}, sort_keys=True, ensure_ascii=False, allow_nan=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def _construir_meta_activo(corte, filas, semanas, param_enos, alertas):
    op_camps = {f["campania"] for f in filas if f["version"] == "OPERACIONES"}
    wl_camps = {f["campania"] for f in filas if f["version"] == "COMERCIAL"}
    camps = sorted(op_camps | wl_camps, key=_orden_camp)
    totales = json.loads(corte["totales_json"]) if isinstance(corte["totales_json"], str) else corte["totales_json"]
    return {
        "corte_activo_id": corte["corte_id"],
        "corte_activo_nombre": corte["nombre"],
        "corte_activo_tipo": corte["tipo"],
        "archivo_origen": corte["origen_detalle"] or corte["nombre"],
        "generado_en": corte["creado_en"],
        "solo_cultivo": "Arándano",
        "total_filas": len(filas),
        "total_semanas": len(semanas),
        "total_param_enos": len(param_enos),
        "total_alertas": len(alertas),
        "campanias": camps,
        "campanias_comercial": sorted(wl_camps, key=_orden_camp),
        "totales_control": totales,
        "huella_corte_activo": corte["huella"],
    }


def _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=fa.FORECAST_DIR):
    """Reescribe los 5 Parquets acumulativos (zstd) + forecast_meta.json de forma atómica."""
    os.makedirs(forecast_dir, exist_ok=True)
    r = _rutas(forecast_dir)
    activo = next((c for c in cortes if c.get("es_activo")), None)
    if not activo and cortes:
        cortes[0]["es_activo"] = True
        activo = cortes[0]
    if not activo:
        raise CorteInvalido("No se puede dejar el almacén de cortes vacío.", 400)

    aid = activo["corte_id"]
    act_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == aid])
    act_sem = _sin_corte_id([x for x in all_semanas if x["corte_id"] == aid])
    act_param = _sin_corte_id([x for x in all_params if x["corte_id"] == aid])
    act_al = _sin_corte_id([x for x in all_alertas if x["corte_id"] == aid])
    meta = _construir_meta_activo(activo, act_filas, act_sem, act_param, act_al)

    tmps = []
    suf_tmp = f".{os.getpid()}.{threading.get_ident()}.tmp"
    with _IO_LOCK:
        try:
            # Escribir y commitear datos PRIMERO y el catálogo ARCHIVO_CORTES + meta AL FINAL
            # para evitar que un fallo a mitad de reemplazo apunte a un corte activo sin filas.
            pairs = [
                (r["filas"], _normalizar_para_schema(all_filas, SCHEMA_FILAS)),
                (r["semanas"], _normalizar_para_schema(all_semanas, SCHEMA_SEMANAS)),
                (r["param"], _normalizar_para_schema(all_params, SCHEMA_PARAM)),
                (r["alertas"], _normalizar_para_schema(all_alertas, SCHEMA_ALERTAS)),
                (r["cortes"], _normalizar_para_schema(cortes, SCHEMA_CORTES)),
            ]
            for dest, tbl in pairs:
                tmp = dest + suf_tmp
                tmps.append((tmp, dest))
                pq.write_table(tbl, tmp, compression="zstd")

            tmp_meta = r["meta"] + suf_tmp
            tmps.append((tmp_meta, r["meta"]))
            with open(tmp_meta, "w", encoding="utf-8") as f:
                json.dump(meta, f, ensure_ascii=False, indent=2, allow_nan=False)

            for tmp, dest in tmps:
                os.replace(tmp, dest)
            tmps.clear()
        finally:
            for tmp, _ in tmps:
                if os.path.exists(tmp):
                    try:
                        os.remove(tmp)
                    except OSError:
                        pass
    return meta


def _leer_todo_parquets(forecast_dir=fa.FORECAST_DIR):
    r = _rutas(forecast_dir)
    with _IO_LOCK:
        if not os.path.exists(r["cortes"]):
            return None
        cortes = pq.read_table(r["cortes"]).to_pylist()
        if not cortes:
            return None
        all_filas = pq.read_table(r["filas"]).to_pylist()
        all_semanas = pq.read_table(r["semanas"]).to_pylist()
        all_params = pq.read_table(r["param"]).to_pylist()
        all_alertas = pq.read_table(r["alertas"]).to_pylist()
        return cortes, all_filas, all_semanas, all_params, all_alertas


def _clave_orden_corte(c):
    """Orden cronológico exacto incluso con sufijos -2 .. -12 en el mismo segundo."""
    cid = str(c.get("corte_id") or "")
    m = re.match(r"^(.*?)-(\d+)$", cid)
    base, seq = (m.group(1), int(m.group(2))) if m else (cid, 1)
    return (str(c.get("creado_en") or ""), base, seq)


def _podar_en_memoria(cortes, all_filas, all_semanas, all_params, all_alertas):
    """Mantiene máximo MAX_CORTES_AUTOMATICOS cortes automáticos inactivos; devuelve ids podados."""
    autos_inactivos = sorted(
        [c for c in cortes if c["tipo"] == "automatico" and not c.get("es_activo")],
        key=_clave_orden_corte,
        reverse=True,
    )
    excedentes = {c["corte_id"] for c in autos_inactivos[MAX_CORTES_AUTOMATICOS:]}
    if not excedentes:
        return cortes, all_filas, all_semanas, all_params, all_alertas, []
    return (
        [c for c in cortes if c["corte_id"] not in excedentes],
        [x for x in all_filas if x["corte_id"] not in excedentes],
        [x for x in all_semanas if x["corte_id"] not in excedentes],
        [x for x in all_params if x["corte_id"] not in excedentes],
        [x for x in all_alertas if x["corte_id"] not in excedentes],
        sorted(excedentes),
    )


def _crear_registro_corte(corte_id, nombre, tipo, creado_en, origen, origen_detalle, motivo, campanias_tocadas, filas, semanas, param_enos, es_activo):
    totales = fa.calcular_totales_control(filas)
    camps_tot = sorted({f["campania"] for f in filas}, key=_orden_camp)
    return {
        "corte_id": corte_id,
        "nombre": nombre,
        "tipo": tipo,
        "creado_en": creado_en,
        "origen": origen,
        "origen_detalle": origen_detalle or "",
        "motivo": motivo or "",
        "campanias_tocadas": json.dumps(sorted(set(campanias_tocadas), key=_orden_camp), ensure_ascii=False),
        "campanias_totales": json.dumps(camps_tot, ensure_ascii=False),
        "totales_json": json.dumps(totales, ensure_ascii=False),
        "num_filas": len(filas),
        "huella": huella_contenido(filas, semanas, param_enos),
        "es_activo": bool(es_activo),
    }


def _serializar_corte_publico(c):
    totales = json.loads(c["totales_json"]) if isinstance(c["totales_json"], str) else c["totales_json"]
    camps_com = [k for k in totales if _orden_camp(k) <= 33]
    total_com_t = round(sum(totales[k].get("acp_t", 0.0) + totales[k].get("qali_t", 0.0) for k in camps_com), 4)
    total_all_t = round(sum(totales[k].get("acp_t", 0.0) + totales[k].get("qali_t", 0.0) for k in totales), 4)
    return {
        "corte_id": c["corte_id"],
        "nombre": c["nombre"],
        "tipo": c["tipo"],
        "creado_en": c["creado_en"],
        "origen": c["origen"],
        "origen_detalle": c["origen_detalle"],
        "motivo": c["motivo"],
        "campanias_tocadas": json.loads(c["campanias_tocadas"]) if isinstance(c["campanias_tocadas"], str) else c["campanias_tocadas"],
        "campanias_totales": json.loads(c["campanias_totales"]) if isinstance(c["campanias_totales"], str) else c["campanias_totales"],
        "totales": totales,
        "total_comercial_t": total_com_t,
        "total_horizonte_t": total_all_t,
        "num_filas": int(c["num_filas"]),
        "huella": c["huella"],
        "es_activo": bool(c.get("es_activo")),
    }


# ------------------------------------------------------------------ Migración v1 -> v2 y lectura
def asegurar_v2(forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    """Migra de forma transparente e idempotente Parquets v1 (sin corte_id) al esquema acumulativo v2."""
    with _IO_LOCK:
        r = _rutas(forecast_dir)
        if os.path.exists(r["cortes"]):
            return {"migrado": False, "estado": "ya_v2"}
        if not os.path.exists(r["filas"]):
            return {"migrado": False, "estado": "sin_datos"}

        filas_tbl = pq.read_table(r["filas"])
        if "corte_id" in filas_tbl.column_names:
            return {"migrado": False, "estado": "inconsistente_sin_catalogo"}
        filas = filas_tbl.to_pylist()
        semanas = pq.read_table(r["semanas"]).to_pylist() if os.path.exists(r["semanas"]) else []
        params = pq.read_table(r["param"]).to_pylist() if os.path.exists(r["param"]) else []
        alertas = pq.read_table(r["alertas"]).to_pylist() if os.path.exists(r["alertas"]) else []
        meta_v1 = {}
        if os.path.exists(r["meta"]):
            try:
                with open(r["meta"], encoding="utf-8") as f:
                    meta_v1 = json.load(f)
            except Exception:
                meta_v1 = {}

        origen_det = meta_v1.get("archivo_origen") or "Forecast Arándano inicial"
        creado_en = meta_v1.get("generado_en") or dt.datetime.now().isoformat(timespec="seconds")
        nombre = "Corte inicial · " + os.path.splitext(origen_det)[0][:48]
        cid = f"{dt.datetime.now():%Y%m%d-%H%M%S}_corte-inicial"
        camps = sorted({f["campania"] for f in filas}, key=_orden_camp)

        corte = _crear_registro_corte(
            corte_id=cid,
            nombre=nombre,
            tipo="oficial",
            creado_en=creado_en,
            origen="migracion_v1",
            origen_detalle=origen_det,
            motivo="Migración automática del corte inicial a Parquet acumulativo v2",
            campanias_tocadas=camps,
            filas=filas,
            semanas=semanas,
            param_enos=params,
            es_activo=True,
        )
        _escribir_todo_atomico(
            [corte],
            _con_corte_id(filas, cid),
            _con_corte_id(semanas, cid),
            _con_corte_id(params, cid),
            _con_corte_id(alertas, cid),
            forecast_dir=forecast_dir,
        )
        return {"migrado": True, "corte_id": cid}


def leer_estado_activo_parquets(forecast_dir=fa.FORECAST_DIR):
    """Devuelve (cortes, activo_id, filas, semanas, params, alertas, meta) del corte activo."""
    r = _rutas(forecast_dir)
    if not os.path.exists(r["cortes"]):
        asegurar_v2(forecast_dir=forecast_dir)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay datos Parquet en datos/forecast/.", 404)
    cortes, all_filas, all_semanas, all_params, all_alertas = data
    activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
    aid = activo["corte_id"]
    act_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == aid])
    act_sem = _sin_corte_id([x for x in all_semanas if x["corte_id"] == aid])
    act_param = _sin_corte_id([x for x in all_params if x["corte_id"] == aid])
    act_al = _sin_corte_id([x for x in all_alertas if x["corte_id"] == aid])
    meta = _construir_meta_activo(activo, act_filas, act_sem, act_param, act_al)
    return cortes, aid, act_filas, act_sem, act_param, act_al, meta


def leer_corte_payload(corte_id, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    """Devuelve el payload en el mismo formato que /api/forecast/datos para cualquier corte_id."""
    cid = _validar_id(corte_id)
    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay cortes guardados.", 404)
    cortes, all_filas, all_semanas, all_params, all_alertas = data
    corte = next((c for c in cortes if c["corte_id"] == cid), None)
    if not corte:
        raise CorteInvalido(f"No existe el corte «{cid}».", 404)

    filas = sorted(
        _sin_corte_id([x for x in all_filas if x["corte_id"] == cid]),
        key=lambda r: (r["anio"], r["version"], r["fundo"], r["modulo"], r["variedad"]),
    )
    sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == cid])
    params = sorted(
        _sin_corte_id([x for x in all_params if x["corte_id"] == cid]),
        key=lambda r: (r["variedad"], r["edad_campania"]),
    )
    alertas = sorted(
        _sin_corte_id([x for x in all_alertas if x["corte_id"] == cid]),
        key=lambda r: r["alerta_id"],
    )
    semanas_por_fila = {}
    etiquetas_sem = {}
    for s in sorted(sems, key=lambda x: (x["fila_id"], x["orden_sem"])):
        etiquetas_sem[s["orden_sem"]] = [s["semana_num"], s["semana_etiqueta"]]
        semanas_por_fila.setdefault(str(s["fila_id"]), []).append([s["orden_sem"], s["toneladas"]])

    return {
        "disponible": True,
        "fuente": "parquet_corte",
        "corteActivo": _serializar_corte_publico(corte),
        "meta": _construir_meta_activo(corte, filas, sems, params, alertas),
        "semanasCatalogo": [
            {"orden": k, "num": v[0], "etiqueta": v[1]} for k, v in sorted(etiquetas_sem.items())
        ],
        "filas": filas,
        "semanasPorFila": semanas_por_fila,
        "paramEnos": params,
        "alertas": alertas,
    }


def registrar_desde_cli(filas, semanas, param_enos, alertas, meta, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    """Usado por forecast_arandano.py --excel: crea/actualiza en el almacén acumulativo v2."""
    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if data:
        cortes, all_filas, all_semanas, all_params, all_alertas = data
        cortes, all_filas, all_semanas, all_params, all_alertas = _asegurar_respaldo_auto(
            cortes, all_filas, all_semanas, all_params, all_alertas, motivo="Respaldo previo a carga CLI"
        )
        for c in cortes:
            c["es_activo"] = False
    else:
        cortes, all_filas, all_semanas, all_params, all_alertas = [], [], [], [], []

    origen_det = meta.get("archivo_origen") or "Forecast.xlsx"
    nombre = "Carga Excel · " + os.path.splitext(origen_det)[0][:48]
    cid, creado_en = _nuevo_corte_id(nombre, {c["corte_id"] for c in cortes})
    camps = sorted({f["campania"] for f in filas}, key=_orden_camp)
    nuevo = _crear_registro_corte(
        corte_id=cid,
        nombre=nombre,
        tipo="oficial",
        creado_en=creado_en,
        origen="excel_completo",
        origen_detalle=origen_det,
        motivo="Carga completa desde CLI forecast_arandano.py",
        campanias_tocadas=camps,
        filas=filas,
        semanas=semanas,
        param_enos=param_enos,
        es_activo=True,
    )
    cortes.append(nuevo)
    all_filas.extend(_con_corte_id(filas, cid))
    all_semanas.extend(_con_corte_id(semanas, cid))
    all_params.extend(_con_corte_id(param_enos, cid))
    all_alertas.extend(_con_corte_id(alertas, cid))

    cortes, all_filas, all_semanas, all_params, all_alertas, _ = _podar_en_memoria(
        cortes, all_filas, all_semanas, all_params, all_alertas
    )
    _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=forecast_dir)
    fa.sincronizar_sqlite_desde_parquet(db_path=db_path, forzar=True, forecast_dir=forecast_dir)
    return _serializar_corte_publico(nuevo)


# ------------------------------------------------------------------ Respaldo automático y Merge
def _asegurar_respaldo_auto(cortes, all_filas, all_semanas, all_params, all_alertas, motivo):
    """Antes de modificar el corte activo, asegura que el estado actual tenga respaldo automático (deduplicado por huella)."""
    activo = next((c for c in cortes if c.get("es_activo")), None)
    if not activo:
        return cortes, all_filas, all_semanas, all_params, all_alertas

    # Si el corte activo YA es oficial o el automático más reciente ya tiene su misma huella, no hace falta duplicar
    if activo["tipo"] == "oficial":
        return cortes, all_filas, all_semanas, all_params, all_alertas
    autos = sorted(
        [c for c in cortes if c["tipo"] == "automatico"],
        key=lambda x: (x["creado_en"], x["corte_id"]),
        reverse=True,
    )
    if autos and autos[0]["huella"] == activo["huella"]:
        return cortes, all_filas, all_semanas, all_params, all_alertas

    aid = activo["corte_id"]
    act_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == aid])
    act_sem = _sin_corte_id([x for x in all_semanas if x["corte_id"] == aid])
    act_param = _sin_corte_id([x for x in all_params if x["corte_id"] == aid])
    act_al = _sin_corte_id([x for x in all_alertas if x["corte_id"] == aid])
    cid, creado_en = _nuevo_corte_id("respaldo-auto", {c["corte_id"] for c in cortes})
    respaldo = _crear_registro_corte(
        corte_id=cid,
        nombre=f"Auto · {dt.datetime.now():%d/%m/%Y %H:%M}",
        tipo="automatico",
        creado_en=creado_en,
        origen=activo["origen"],
        origen_detalle=activo["origen_detalle"],
        motivo=motivo,
        campanias_tocadas=json.loads(activo["campanias_tocadas"]),
        filas=act_filas,
        semanas=act_sem,
        param_enos=act_param,
        es_activo=False,
    )
    cortes.append(respaldo)
    all_filas.extend(_con_corte_id(act_filas, cid))
    all_semanas.extend(_con_corte_id(act_sem, cid))
    all_params.extend(_con_corte_id(act_param, cid))
    all_alertas.extend(_con_corte_id(act_al, cid))
    return cortes, all_filas, all_semanas, all_params, all_alertas


def _renumerar_filas_y_semanas(filas_list, sem_by_old_fid):
    """Asigna fila_id consecutivos 1..N y remapea sus semanas asociadas."""
    out_filas = []
    out_sems = []
    for new_fid, f in enumerate(filas_list, start=1):
        old_fid = f["fila_id"]
        nf = {**f, "fila_id": new_fid}
        out_filas.append(nf)
        for s in sem_by_old_fid.get(old_fid, []):
            out_sems.append({**s, "fila_id": new_fid})
    return out_filas, out_sems


def _merge_selectivo(base_filas, base_semanas, new_filas, new_semanas, modo="merge_selectivo", conservar_keys_por_camp=None):
    """
    Combina base + nuevos respetando el modo:
    - 'reemplazar_todo': devuelve únicamente new_filas/new_semanas.
    - 'merge_selectivo': reemplaza solo los pares (campania, version) presentes en new_filas,
      salvo bloques en `conservar_keys_por_camp` (set de (campania, version, fundo, mod, var, cond) a conservar).
    """
    if modo == "reemplazar_todo":
        new_sem_map = {}
        for s in new_semanas:
            new_sem_map.setdefault(s["fila_id"], []).append(s)
        return _renumerar_filas_y_semanas(new_filas, new_sem_map)

    pares_entrantes = {(f["campania"], f["version"]) for f in new_filas}
    base_sem_map = {}
    for s in base_semanas:
        base_sem_map.setdefault(s["fila_id"], []).append(s)
    new_sem_map = {}
    for s in new_semanas:
        new_sem_map.setdefault(s["fila_id"], []).append(s)

    combinadas = []
    sem_map_comb = {}
    temp_id = 0

    for f in base_filas:
        par = (f["campania"], f["version"])
        mantener = par not in pares_entrantes
        if not mantener and conservar_keys_por_camp:
            ck = (f["campania"], f["version"]) + _clave_natural(f["fundo"], f["modulo"], f["variedad"], f["condicion"])
            if ck in conservar_keys_por_camp:
                mantener = True
        if mantener:
            temp_id += 1
            old_fid = f["fila_id"]
            combinadas.append({**f, "fila_id": temp_id})
            sem_map_comb[temp_id] = [{**s, "fila_id": temp_id} for s in base_sem_map.get(old_fid, [])]

    for f in new_filas:
        temp_id += 1
        old_fid = f["fila_id"]
        combinadas.append({**f, "fila_id": temp_id})
        sem_map_comb[temp_id] = [{**s, "fila_id": temp_id} for s in new_sem_map.get(old_fid, [])]

    combinadas.sort(key=lambda r: (_orden_camp(r["campania"]), r["version"], r["fundo"], r["condicion"], r["modulo"], r["variedad"]))
    return _renumerar_filas_y_semanas(combinadas, sem_map_comb)


# ------------------------------------------------------------------ Operaciones de Cortes
def listar_cortes(forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    r = _rutas(forecast_dir)
    with _IO_LOCK:
        if not os.path.exists(r["cortes"]):
            return {"cortes": [], "corteActivoId": None, "resumenAlmacen": {"archivosParquet": 0, "oficiales": 0, "automaticos": 0, "maxAutomaticos": MAX_CORTES_AUTOMATICOS}}
        cortes = pq.read_table(r["cortes"]).to_pylist()
    if not cortes:
        return {"cortes": [], "corteActivoId": None, "resumenAlmacen": {"archivosParquet": 0, "oficiales": 0, "automaticos": 0, "maxAutomaticos": MAX_CORTES_AUTOMATICOS}}
    cortes_ord = sorted(cortes, key=_clave_orden_corte, reverse=True)
    pub = [_serializar_corte_publico(c) for c in cortes_ord]
    activo_id = next((c["corte_id"] for c in pub if c["es_activo"]), pub[0]["corte_id"] if pub else None)
    n_pq = sum(1 for k in ("cortes", "filas", "semanas", "param", "alertas") if os.path.exists(r[k]))
    return {
        "cortes": pub,
        "corteActivoId": activo_id,
        "resumenAlmacen": {
            "archivosParquet": n_pq,
            "oficiales": sum(1 for c in pub if c["tipo"] == "oficial"),
            "automaticos": sum(1 for c in pub if c["tipo"] == "automatico" and not c["es_activo"]),
            "maxAutomaticos": MAX_CORTES_AUTOMATICOS,
        },
    }


def guardar_corte_oficial(nombre, motivo="", forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    nombre = str(nombre or "").strip()
    if not (1 <= len(nombre) <= 80):
        raise CorteInvalido("Escribe un nombre de 1 a 80 caracteres para el corte oficial.", 400)
    motivo = str(motivo or "").strip()[:200]

    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay un Forecast cargado para guardar como corte.", 404)
    cortes, all_filas, all_semanas, all_params, all_alertas = data
    activo = next((c for c in cortes if c.get("es_activo")), None)
    if not activo:
        raise CorteInvalido("No se encontró el corte activo.", 404)

    aid = activo["corte_id"]
    act_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == aid])
    act_sem = _sin_corte_id([x for x in all_semanas if x["corte_id"] == aid])
    act_param = _sin_corte_id([x for x in all_params if x["corte_id"] == aid])
    act_al = _sin_corte_id([x for x in all_alertas if x["corte_id"] == aid])

    for c in cortes:
        c["es_activo"] = False

    cid, creado_en = _nuevo_corte_id(nombre, {c["corte_id"] for c in cortes})
    nuevo = _crear_registro_corte(
        corte_id=cid,
        nombre=nombre,
        tipo="oficial",
        creado_en=creado_en,
        origen="manual",
        origen_detalle=activo["origen_detalle"],
        motivo=motivo or "Corte oficial guardado manualmente",
        campanias_tocadas=json.loads(activo["campanias_totales"]),
        filas=act_filas,
        semanas=act_sem,
        param_enos=act_param,
        es_activo=True,
    )
    cortes.append(nuevo)
    all_filas.extend(_con_corte_id(act_filas, cid))
    all_semanas.extend(_con_corte_id(act_sem, cid))
    all_params.extend(_con_corte_id(act_param, cid))
    all_alertas.extend(_con_corte_id(act_al, cid))

    cortes, all_filas, all_semanas, all_params, all_alertas, _ = _podar_en_memoria(
        cortes, all_filas, all_semanas, all_params, all_alertas
    )
    _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=forecast_dir)
    fa.sincronizar_sqlite_desde_parquet(db_path=db_path, forzar=True, forecast_dir=forecast_dir)
    return _serializar_corte_publico(nuevo)


def _agrupar_bloques_op(filas, campania=None):
    """Agrupa filas OPERACIONES por (campania, fundo, modulo, variedad, condicion)."""
    acc = {}
    for f in filas:
        if f["version"] != "OPERACIONES":
            continue
        if campania and f["campania"] != campania:
            continue
        k = _clave_campania(f["campania"], f["fundo"], f["modulo"], f["variedad"], f["condicion"])
        g = acc.get(k)
        if not g:
            g = {
                "campania": f["campania"],
                "fundo": f["fundo"],
                "condicion": f["condicion"],
                "modulo": f["modulo"],
                "variedad": f["variedad"],
                "licenciatario": f.get("licenciatario_std") or "",
                "ha": 0.0,
                "toneladas": 0.0,
                "plantas": 0.0,
                "poda": f.get("poda"),
            }
            acc[k] = g
        g["ha"] += float(f.get("ha") or 0.0)
        g["toneladas"] += float(f.get("toneladas") or 0.0)
        g["plantas"] += float(f.get("plantas") or 0.0)
    for g in acc.values():
        g["t_ha"] = (g["toneladas"] / g["ha"]) if g["ha"] > 0 else None
        g["kg_planta"] = ((g["toneladas"] * 1000.0) / g["plantas"]) if g["plantas"] > 0 else None
    return acc


def _diff_bloques(map_base, map_nuevo, label_solo_base="quitado", label_solo_nuevo="nuevo"):
    claves = set(map_base.keys()) | set(map_nuevo.keys())
    out = []
    for k in claves:
        b = map_base.get(k)
        n = map_nuevo.get(k)
        ref = n or b
        t_b = b["toneladas"] if b else 0.0
        t_n = n["toneladas"] if n else 0.0
        ha_b = b["ha"] if b else 0.0
        ha_n = n["ha"] if n else 0.0
        dt_val = t_n - t_b
        dha_val = ha_n - ha_b
        if b is None:
            estado = label_solo_nuevo
        elif n is None:
            estado = label_solo_base
        elif abs(dt_val) > 0.005 or abs(dha_val) > 0.005:
            estado = "modificado"
        else:
            estado = "igual"
        out.append({
            "campania": ref["campania"],
            "fundo": ref["fundo"],
            "condicion": ref["condicion"],
            "modulo": ref["modulo"],
            "variedad": ref["variedad"],
            "estado": estado,
            "t_base": round(t_b, 4),
            "t_nuevo": round(t_n, 4),
            "delta_t": round(dt_val, 4),
            "ha_base": round(ha_b, 4),
            "ha_nuevo": round(ha_n, 4),
            "delta_ha": round(dha_val, 4),
            "kpl_base": round(b["kg_planta"], 4) if (b and b["kg_planta"] is not None) else None,
            "kpl_nuevo": round(n["kg_planta"], 4) if (n and n["kg_planta"] is not None) else None,
        })
    out.sort(key=lambda r: (-abs(r["delta_t"]), _orden_camp(r["campania"]), r["fundo"], r["modulo"], r["variedad"]))
    return out


def diferencias_corte(corte_id, campania=None, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    """Compara un corte guardado (base) contra el corte activo (actual)."""
    cid = _validar_id(corte_id)
    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay cortes guardados.", 404)
    cortes, all_filas, _, _, _ = data
    corte = next((c for c in cortes if c["corte_id"] == cid), None)
    if not corte:
        raise CorteInvalido(f"No existe el corte «{cid}».", 404)
    activo = next((c for c in cortes if c.get("es_activo")), cortes[0])

    f_corte = _sin_corte_id([x for x in all_filas if x["corte_id"] == cid])
    f_activo = _sin_corte_id([x for x in all_filas if x["corte_id"] == activo["corte_id"]])

    tot_c = fa.calcular_totales_control(f_corte)
    tot_a = fa.calcular_totales_control(f_activo)
    camps = sorted(set(tot_c.keys()) | set(tot_a.keys()), key=_orden_camp)
    if campania:
        camps = [c for c in camps if c == campania]

    por_camp = []
    for c in camps:
        tc = tot_c.get(c, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
        ta = tot_a.get(c, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
        of_c = tc["acp_t"] + tc["qali_t"]
        of_a = ta["acp_t"] + ta["qali_t"]
        ha_c = tc["acp_ha"] + tc["qali_ha"]
        ha_a = ta["acp_ha"] + ta["qali_ha"]
        por_camp.append({
            "campania": c,
            "t_corte": round(of_c, 4),
            "t_actual": round(of_a, 4),
            "delta_t": round(of_a - of_c, 4),
            "ha_corte": round(ha_c, 4),
            "ha_actual": round(ha_a, 4),
            "delta_ha": round(ha_a - ha_c, 4),
            "wl_corte": round(tc["wl_t"], 4),
            "wl_actual": round(ta["wl_t"], 4),
        })

    bloques = _diff_bloques(_agrupar_bloques_op(f_corte, campania), _agrupar_bloques_op(f_activo, campania))
    return {
        "corte": _serializar_corte_publico(corte),
        "activo": _serializar_corte_publico(activo),
        "porCampania": por_camp,
        "bloques": bloques,
    }


def restaurar_corte(corte_id, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    """Restaura un corte anterior creando antes un respaldo automático y registrando un nuevo corte activo lineal."""
    cid = _validar_id(corte_id)
    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay cortes guardados.", 404)
    cortes, all_filas, all_semanas, all_params, all_alertas = data
    objetivo = next((c for c in cortes if c["corte_id"] == cid), None)
    if not objetivo:
        raise CorteInvalido(f"No existe el corte «{cid}».", 404)
    if objetivo.get("es_activo"):
        raise CorteInvalido("Ese corte ya es el corte activo.", 400)

    obj_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == cid])
    obj_sem = _sin_corte_id([x for x in all_semanas if x["corte_id"] == cid])
    obj_param = _sin_corte_id([x for x in all_params if x["corte_id"] == cid])
    obj_al = _sin_corte_id([x for x in all_alertas if x["corte_id"] == cid])
    if not obj_filas:
        raise CorteInvalido(f"El corte «{objetivo['nombre']}» no contiene filas válidas.", 422)

    cortes, all_filas, all_semanas, all_params, all_alertas = _asegurar_respaldo_auto(
        cortes, all_filas, all_semanas, all_params, all_alertas, motivo=f"Respaldo antes de restaurar «{objetivo['nombre']}»"
    )
    for c in cortes:
        c["es_activo"] = False

    nuevo_id, creado_en = _nuevo_corte_id(f"restaurado-{objetivo['nombre']}", {c["corte_id"] for c in cortes})
    nuevo = _crear_registro_corte(
        corte_id=nuevo_id,
        nombre=f"Restaurado: {objetivo['nombre']}"[:80],
        tipo="automatico",
        creado_en=creado_en,
        origen="restauracion",
        origen_detalle=objetivo["nombre"],
        motivo=f"Restauración desde corte {cid}",
        campanias_tocadas=json.loads(objetivo["campanias_totales"]),
        filas=obj_filas,
        semanas=obj_sem,
        param_enos=obj_param,
        es_activo=True,
    )
    cortes.append(nuevo)
    all_filas.extend(_con_corte_id(obj_filas, nuevo_id))
    all_semanas.extend(_con_corte_id(obj_sem, nuevo_id))
    all_params.extend(_con_corte_id(obj_param, nuevo_id))
    all_alertas.extend(_con_corte_id(obj_al, nuevo_id))

    cortes, all_filas, all_semanas, all_params, all_alertas, podados = _podar_en_memoria(
        cortes, all_filas, all_semanas, all_params, all_alertas
    )
    _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=forecast_dir)
    fa.sincronizar_sqlite_desde_parquet(db_path=db_path, forzar=True, forecast_dir=forecast_dir)
    return {
        "ok": True,
        "corteNuevo": _serializar_corte_publico(nuevo),
        "restauradoDe": _serializar_corte_publico(objetivo),
        "podados": podados,
    }


def eliminar_corte(corte_id, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    """Elimina un corte no activo y compacta los 5 Parquets acumulativos."""
    cid = _validar_id(corte_id)
    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay cortes guardados.", 404)
    cortes, all_filas, all_semanas, all_params, all_alertas = data
    objetivo = next((c for c in cortes if c["corte_id"] == cid), None)
    if not objetivo:
        raise CorteInvalido(f"No existe el corte «{cid}».", 404)
    if objetivo.get("es_activo"):
        raise CorteInvalido("No se puede eliminar el corte activo. Restaura otro corte antes de eliminarlo.", 400)

    cortes = [c for c in cortes if c["corte_id"] != cid]
    all_filas = [x for x in all_filas if x["corte_id"] != cid]
    all_semanas = [x for x in all_semanas if x["corte_id"] != cid]
    all_params = [x for x in all_params if x["corte_id"] != cid]
    all_alertas = [x for x in all_alertas if x["corte_id"] != cid]

    _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=forecast_dir)
    fa.sincronizar_sqlite_desde_parquet(db_path=db_path, forzar=True, forecast_dir=forecast_dir)
    return {"ok": True, "eliminado": cid, "nombre": objetivo["nombre"]}


# ------------------------------------------------------------------ Flujo 1: Carga Excel (completo o parcial)
_MAX_ZIP_ENTRIES = 2000
_MAX_ZIP_UNCOMPRESSED = 100 * 1024 * 1024  # 100 MB


def _validar_zip_seguro(ruta_zip):
    """Protección anti ZIP-bomb antes de entregar el archivo a openpyxl."""
    try:
        with zipfile.ZipFile(ruta_zip, "r") as zf:
            infos = zf.infolist()
            if len(infos) > _MAX_ZIP_ENTRIES:
                raise CorteInvalido("Archivo Excel sospechoso (demasiadas entradas internas).", 422)
            total_uncomp = 0
            total_comp = 0
            for info in infos:
                if info.file_size > _MAX_ZIP_UNCOMPRESSED:
                    raise CorteInvalido("Archivo Excel sospechoso (tamaño descomprimido excede 100 MB).", 422)
                total_uncomp += info.file_size
                total_comp += max(1, info.compress_size)
                if total_uncomp > _MAX_ZIP_UNCOMPRESSED:
                    raise CorteInvalido("Archivo Excel sospechoso (tamaño descomprimido total excede 100 MB).", 422)
            if total_uncomp > 10 * 1024 * 1024 and (total_uncomp / max(1, total_comp)) > 200:
                raise CorteInvalido("Archivo Excel rechazado por ratio de compresión anómalo (ZIP bomb).", 422)
    except zipfile.BadZipFile as e:
        raise CorteInvalido(f"Archivo Excel inválido o corrupto: {e}", 422)


def _merge_param_enos(base_params, new_params, modo):
    """En merge_selectivo fusiona/actualiza Hoja4 por (variedad, edad) sin borrar las demás variedades."""
    if not new_params:
        return list(base_params or [])
    if modo == "reemplazar_todo" or not base_params:
        return list(new_params)
    by_key = {}
    order = []
    for p in base_params:
        k = (str(p.get("variedad") or "").strip().lower(), int(p.get("edad_campania") or 0))
        by_key[k] = dict(p)
        order.append(k)
    for p in new_params:
        k = (str(p.get("variedad") or "").strip().lower(), int(p.get("edad_campania") or 0))
        if k not in by_key:
            order.append(k)
        by_key[k] = dict(p)
    merged = []
    for idx_p, k in enumerate(order, start=1):
        row = dict(by_key[k])
        row["param_id"] = idx_p
        merged.append(row)
    return merged


def _parsear_excel_bytes(nombre_archivo, raw_bytes):
    import xml.etree.ElementTree as ET
    import zlib

    if not isinstance(nombre_archivo, str):
        raise CorteInvalido("El nombre de archivo debe ser texto.", 400)
    if not raw_bytes:
        raise CorteInvalido("El archivo recibido está vacío.", 400)
    suf = os.path.splitext(nombre_archivo or "forecast.xlsx")[1].lower()
    if suf not in (".xlsx", ".xlsm"):
        raise CorteInvalido("Solo se admiten archivos Excel (.xlsx / .xlsm).", 422)
    tmp_fd, tmp_path = tempfile.mkstemp(suffix=suf)
    try:
        with os.fdopen(tmp_fd, "wb") as f:
            f.write(raw_bytes)
        _validar_zip_seguro(tmp_path)
        try:
            filas, semanas, param_enos, alertas, meta = fa.extraer_desde_excel(tmp_path)
        except ModuleNotFoundError as e:
            raise CorteInvalido(f"Falta openpyxl para leer archivos Excel ({e}).", 501)
        except (
            zipfile.BadZipFile,
            ET.ParseError,
            SyntaxError,
            zlib.error,
            ValueError,
            KeyError,
            IndexError,
            OverflowError,
            OSError,
        ) as e:
            raise CorteInvalido(f"Archivo Excel inválido o dañado: {e}", 422)
        except Exception as e:
            if isinstance(e, CorteInvalido):
                raise
            if type(e).__module__.startswith(("lxml", "openpyxl", "xml")):
                raise CorteInvalido(f"Archivo Excel inválido o dañado: {e}", 422)
            raise
        meta["archivo_origen"] = os.path.basename(nombre_archivo or "forecast.xlsx")
        return filas, semanas, param_enos, alertas, meta
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


def previsualizar_excel(nombre_archivo, raw_bytes, modo="merge_selectivo", forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    if modo not in ("merge_selectivo", "reemplazar_todo"):
        raise CorteInvalido("Modo inválido: usa 'merge_selectivo' o 'reemplazar_todo'.", 400)
    try:
        new_filas, new_semanas, new_params, _, _ = _parsear_excel_bytes(nombre_archivo, raw_bytes)
    except Exception as e:
        return {
            "valido": False,
            "errores": [str(e)],
            "campaniasActualizadas": [],
            "campaniasNuevas": [],
            "campaniasConservadas": [],
            "actualizaHoja4": False,
            "alertas": [],
        }

    if not new_filas:
        return {
            "valido": False,
            "errores": ["La hoja 'BD_ARA' no contiene filas válidas de Arándano."],
            "campaniasActualizadas": [],
            "campaniasNuevas": [],
            "campaniasConservadas": [],
            "actualizaHoja4": False,
            "alertas": [],
        }

    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if data:
        cortes, all_filas, all_semanas, all_params, _ = data
        activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
        base_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == activo["corte_id"]])
        base_sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == activo["corte_id"]])
        base_params = _sin_corte_id([x for x in all_params if x["corte_id"] == activo["corte_id"]])
    else:
        base_filas, base_sems, base_params = [], [], []

    merged_filas, _ = _merge_selectivo(base_filas, base_sems, new_filas, new_semanas, modo=modo)
    final_params = _merge_param_enos(base_params, new_params, modo=modo)
    alertas = fa.recalcular_alertas(merged_filas, final_params)

    tot_antes = fa.calcular_totales_control(base_filas)
    tot_desp = fa.calcular_totales_control(merged_filas)
    camps_antes = set(tot_antes.keys())
    camps_in = sorted({f["campania"] for f in new_filas}, key=_orden_camp)
    vers_por_camp = {}
    for f in new_filas:
        vers_por_camp.setdefault(f["campania"], set()).add(f["version"])

    actualizadas = []
    nuevas = []
    for c in camps_in:
        tb = tot_antes.get(c, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
        ta = tot_desp.get(c, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
        t_b = tb["acp_t"] + tb["qali_t"]
        t_a = ta["acp_t"] + ta["qali_t"]
        ha_b = tb["acp_ha"] + tb["qali_ha"]
        ha_a = ta["acp_ha"] + ta["qali_ha"]
        item = {
            "campania": c,
            "versiones": sorted(vers_por_camp[c]),
            "t_antes": round(t_b, 4),
            "t_despues": round(t_a, 4),
            "delta_t": round(t_a - t_b, 4),
            "ha_antes": round(ha_b, 4),
            "ha_despues": round(ha_a, 4),
            "delta_ha": round(ha_a - ha_b, 4),
            "wl_despues": round(ta["wl_t"], 4),
        }
        if c in camps_antes:
            actualizadas.append(item)
        else:
            nuevas.append(item)

    conservadas = [] if modo == "reemplazar_todo" else sorted(camps_antes - set(camps_in), key=_orden_camp)
    eliminadas = sorted(camps_antes - set(camps_in), key=_orden_camp) if modo == "reemplazar_todo" else []
    return {
        "valido": True,
        "errores": [],
        "modo": modo,
        "nombreArchivo": os.path.basename(nombre_archivo or "forecast.xlsx"),
        "filasArchivo": len(new_filas),
        "campaniasActualizadas": actualizadas,
        "campaniasNuevas": nuevas,
        "campaniasConservadas": conservadas,
        "campaniasEliminadas": eliminadas,
        "actualizaHoja4": bool(new_params),
        "alertas": alertas,
    }


def aplicar_excel(nombre_archivo, raw_bytes, modo="merge_selectivo", nombre_corte="", motivo="", forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    if modo not in ("merge_selectivo", "reemplazar_todo"):
        raise CorteInvalido("Modo inválido: usa 'merge_selectivo' o 'reemplazar_todo'.", 400)
    new_filas, new_semanas, new_params, _, _ = _parsear_excel_bytes(nombre_archivo, raw_bytes)
    if not new_filas:
        raise CorteInvalido("La hoja 'BD_ARA' no contiene filas válidas de Arándano.", 422)

    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if data:
        cortes, all_filas, all_semanas, all_params, all_alertas = data
        cortes, all_filas, all_semanas, all_params, all_alertas = _asegurar_respaldo_auto(
            cortes, all_filas, all_semanas, all_params, all_alertas, motivo=f"Respaldo antes de cargar {os.path.basename(nombre_archivo)}"
        )
        activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
        base_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == activo["corte_id"]])
        base_sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == activo["corte_id"]])
        base_params = _sin_corte_id([x for x in all_params if x["corte_id"] == activo["corte_id"]])
        for c in cortes:
            c["es_activo"] = False
    else:
        cortes, all_filas, all_semanas, all_params, all_alertas = [], [], [], [], []
        base_filas, base_sems, base_params = [], [], []

    merged_filas, merged_sems = _merge_selectivo(base_filas, base_sems, new_filas, new_semanas, modo=modo)
    final_params = _merge_param_enos(base_params, new_params, modo=modo)
    final_alertas = fa.recalcular_alertas(merged_filas, final_params)

    camps_tocadas = sorted({f["campania"] for f in new_filas}, key=_orden_camp)
    fname = os.path.basename(nombre_archivo or "forecast.xlsx")
    nombre_limpio = str(nombre_corte or "").strip()[:80]
    tipo = "oficial" if nombre_limpio else "automatico"
    nombre_final = nombre_limpio or f"Excel ({', '.join(camps_tocadas[:3])}{'…' if len(camps_tocadas) > 3 else ''}) · {dt.datetime.now():%d/%m %H:%M}"[:80]
    origen = "excel_completo" if modo == "reemplazar_todo" else "excel_parcial"

    cid, creado_en = _nuevo_corte_id(nombre_final, {c["corte_id"] for c in cortes})
    nuevo = _crear_registro_corte(
        corte_id=cid,
        nombre=nombre_final,
        tipo=tipo,
        creado_en=creado_en,
        origen=origen,
        origen_detalle=fname,
        motivo=str(motivo or "").strip()[:200] or f"Carga Excel ({modo}): {fname}",
        campanias_tocadas=camps_tocadas,
        filas=merged_filas,
        semanas=merged_sems,
        param_enos=final_params,
        es_activo=True,
    )
    cortes.append(nuevo)
    all_filas.extend(_con_corte_id(merged_filas, cid))
    all_semanas.extend(_con_corte_id(merged_sems, cid))
    all_params.extend(_con_corte_id(final_params, cid))
    all_alertas.extend(_con_corte_id(final_alertas, cid))

    cortes, all_filas, all_semanas, all_params, all_alertas, podados = _podar_en_memoria(
        cortes, all_filas, all_semanas, all_params, all_alertas
    )
    _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=forecast_dir)
    fa.sincronizar_sqlite_desde_parquet(db_path=db_path, forzar=True, forecast_dir=forecast_dir)
    return {
        "ok": True,
        "corte": _serializar_corte_publico(nuevo),
        "campaniasTocadas": camps_tocadas,
        "podados": podados,
    }


def _float_no_neg(raw, etiqueta):
    """Convierte a float rechazando bool, dict/list, NaN, Inf y negativos con CorteInvalido(422)."""
    if raw is None or raw == "":
        return 0.0
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        raise CorteInvalido(f"Valor inválido para {etiqueta}.", 422)
    try:
        val = float(raw)
    except (TypeError, ValueError):
        raise CorteInvalido(f"Valor no numérico para {etiqueta}.", 422)
    if math.isnan(val) or math.isinf(val) or val < 0:
        raise CorteInvalido(f"Valor inválido para {etiqueta}.", 422)
    return val


def _poda_valida(raw, etiqueta):
    if raw is None or raw == "":
        return None
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        raise CorteInvalido(f"Valor inválido de poda en {etiqueta}.", 422)
    try:
        val = float(raw)
    except (TypeError, ValueError):
        raise CorteInvalido(f"Valor no numérico de poda en {etiqueta}.", 422)
    if math.isnan(val) or math.isinf(val) or val < 0 or val > 60:
        raise CorteInvalido(f"Semana de poda fuera de rango (0..60) en {etiqueta}.", 422)
    return int(round(val))


def _extraer_semanas_map(sems_in, etiqueta):
    """Normaliza semanas (dict o lista de pares [sem, t]) validando estrictamente y acumulando por orden_sem."""
    if not sems_in:
        return {}
    if isinstance(sems_in, dict):
        pares = list(sems_in.items())
    elif isinstance(sems_in, list):
        pares = []
        for par in sems_in:
            if not isinstance(par, (list, tuple)) or len(par) != 2:
                raise CorteInvalido(f"Par semanal inválido en {etiqueta}.", 422)
            pares.append((par[0], par[1]))
    else:
        raise CorteInvalido(f"Formato de semanas inválido en {etiqueta}.", 422)

    out = {}
    for k_sem, v_t in pares:
        val_t = _float_no_neg(v_t, f"semana {k_sem} ({etiqueta})")
        if isinstance(k_sem, bool):
            raise CorteInvalido(f"Número de semana inválido: {k_sem}.", 422)
        try:
            sem_f = float(k_sem)
            if not math.isfinite(sem_f) or sem_f != int(sem_f):
                raise ValueError
            sem_int = int(sem_f)
        except (TypeError, ValueError):
            raise CorteInvalido(f"Número de semana inválido: {k_sem}.", 422)
        ord_s = fa.semana_iso_a_orden(sem_int)
        if ord_s is None:
            raise CorteInvalido(f"Semana ISO fuera de rango (1..53): {k_sem}.", 422)
        if val_t > 1e-9:
            nuevo = out.get(ord_s, 0.0) + val_t
            if not math.isfinite(nuevo):
                raise CorteInvalido(f"Desbordamiento numérico en semanas de {etiqueta}.", 422)
            out[ord_s] = nuevo
    return out


# ------------------------------------------------------------------ Flujo 2: Puente Proceso -> Forecast
def _normalizar_puente_payload(payload, base_filas, base_params=()):
    if not isinstance(payload, dict):
        raise CorteInvalido("Payload de puente inválido.", 400)
    campania = str(payload.get("campania") or "").strip()
    if not re.fullmatch(r"\d{2}/\d{2}", campania) or int(campania[3:5]) != (int(campania[0:2]) + 1) % 100:
        raise CorteInvalido("La campaña debe tener formato 'XX/YY' consecutivo (ej. '26/27').", 422)

    alcance = str(payload.get("alcance_version") or "OPERACIONES").strip().upper()
    if alcance not in ("OPERACIONES", "OPERACIONES_Y_WL"):
        raise CorteInvalido("alcance_version debe ser 'OPERACIONES' o 'OPERACIONES_Y_WL'.", 400)

    raw_cons = payload.get("conservar_bloques_solo_forecast", True)
    if not isinstance(raw_cons, bool):
        raise CorteInvalido("conservar_bloques_solo_forecast debe ser booleano (true/false).", 422)
    if not raw_cons:
        raise CorteInvalido(
            "El puente solo reemplaza los bloques que el escenario cambió: no puede borrar bloques del Forecast "
            "(conservar_bloques_solo_forecast debe ser true).",
            422,
        )
    conservar_solo_fc = raw_cons
    fuente_nombre = str(payload.get("fuente_nombre") or "Escenarios y Wish List").strip()[:80]
    raw_ops = payload.get("filas_operaciones")
    if not isinstance(raw_ops, list) or not raw_ops:
        raise CorteInvalido("Debe enviar al menos una fila en 'filas_operaciones'.", 422)

    # Indexar metadatos heredables del corte activo para esta campaña
    base_camp_ops = [f for f in base_filas if f["campania"] == campania and f["version"] == "OPERACIONES"]
    herencia_bloque = {}
    enos_camp = "Neutro"
    impacto_camp = 1.0
    for f in base_camp_ops:
        if f.get("fase_enos"):
            enos_camp = f["fase_enos"]
        if f.get("impacto") is not None:
            impacto_camp = float(f["impacto"])
        ck = _clave_natural(f["fundo"], f["modulo"], f["variedad"], f["condicion"])
        herencia_bloque.setdefault(ck, f)

    # Agrupar posibles múltiples tramos del mismo bloque desde Escenarios
    agrupados = {}
    anio = int(campania[:2])
    for idx_r, r in enumerate(raw_ops, start=1):
        if not isinstance(r, dict):
            raise CorteInvalido(f"Fila #{idx_r} inválida.", 422)
        cultivo_r = fa._str(r.get("cultivo"))
        if cultivo_r and cultivo_r.lower().replace("á", "a") not in ("arandano", "arandanos", "blueberry", "blueberries"):
            raise CorteInvalido(f"Solo se admite cultivo Arándano (fila #{idx_r}: {cultivo_r}).", 422)
        fundo = fa._str(r.get("fundo"))
        modulo = fa._str(r.get("modulo"))
        variedad = fa._str(r.get("variedad"))
        condicion = fa._str(r.get("condicion")) or "Convencional"
        if not fundo or not variedad:
            raise CorteInvalido(f"Fila #{idx_r} sin fundo o variedad.", 422)
        if fundo.lower() in ("wish list", "wishlist"):
            raise CorteInvalido(f"Fila #{idx_r}: 'Wish List' no puede enviarse en filas_operaciones.", 422)
        if fundo.lower() == "qali":
            fundo = "Qali"
        elif fundo.lower() == "acp":
            fundo = "ACP"
        if condicion.lower().replace("á", "a") == "organico":
            condicion = "Orgánico"
        elif condicion.lower() == "convencional":
            condicion = "Convencional"

        etq_fila = f"{fundo} Mód {modulo} {variedad}"
        ha = _float_no_neg(r.get("ha"), f"ha en {etq_fila}")
        plantas = _float_no_neg(r.get("plantas"), f"plantas en {etq_fila}")
        toneladas = _float_no_neg(r.get("toneladas"), f"toneladas en {etq_fila}")
        poda_r = _poda_valida(r.get("poda"), etq_fila)

        ck = _clave_natural(fundo, modulo, variedad, condicion)
        g = agrupados.get(ck)
        if not g:
            g = {
                "fundo": fundo,
                "modulo": modulo,
                "variedad": variedad,
                "condicion": condicion,
                "licenciatario": fa._str(r.get("licenciatario")),
                "ha": 0.0,
                "plantas": 0.0,
                "toneladas": 0.0,
                "poda": poda_r,
                "fecha_siembra": fa._str(r.get("fecha_siembra"))[:10],
                "semanas_map": {},  # orden_sem -> t
            }
            agrupados[ck] = g
        g["ha"] += ha
        g["plantas"] += plantas
        g["toneladas"] += toneladas
        if not (math.isfinite(g["ha"]) and math.isfinite(g["plantas"]) and math.isfinite(g["toneladas"])):
            raise CorteInvalido(f"Desbordamiento numérico en {etq_fila}.", 422)
        if g["poda"] is None and poda_r is not None:
            g["poda"] = poda_r
        if not g["fecha_siembra"] and r.get("fecha_siembra"):
            g["fecha_siembra"] = fa._str(r.get("fecha_siembra"))[:10]
        if not g["licenciatario"] and r.get("licenciatario"):
            g["licenciatario"] = fa._str(r.get("licenciatario"))

        for ord_s, val_t in _extraer_semanas_map(r.get("semanas"), etq_fila).items():
            nuevo_s = g["semanas_map"].get(ord_s, 0.0) + val_t
            if not math.isfinite(nuevo_s):
                raise CorteInvalido(f"Desbordamiento numérico semanal en {etq_fila}.", 422)
            g["semanas_map"][ord_s] = nuevo_s

    # Bloques que el Forecast no tiene: su factor ENOS sale de Hoja4 (variedad × fase), con la misma regla del cargador.
    ref_hoja4 = fa.construir_ref_hoja4(base_params)
    vars_mix = fa.variedades_mix_actual_anteriores(base_filas)

    # Construir filas y semanas estándar del Forecast
    new_filas = []
    new_semanas = []
    fid = 0
    for ck, g in sorted(agrupados.items(), key=lambda x: (x[1]["fundo"], x[1]["condicion"], x[1]["modulo"], x[1]["variedad"])):
        fid += 1
        her = herencia_bloque.get(ck)
        fase_enos = fa.normalizar_enos((her.get("fase_enos") if her else None) or enos_camp)
        impacto = float(her["impacto"]) if (her and her.get("impacto") is not None) else impacto_camp
        if not her and ref_hoja4:
            ref, _ = fa.resolver_ref_hoja4(ref_hoja4, g["fundo"], g["variedad"], 3, vars_mix=vars_mix)
            if ref and ref.get(fase_enos) is not None:
                impacto = float(ref[fase_enos])
        # Lo que llega de Escenarios es la curva sin clima (año neutral; desde 28/29 sin matriz de poda): el Forecast le pone su ENOS, como en
        # BD_ARA (t = kg/planta × impacto × plantas). Una campaña bloqueada («Fuerte», base ya castigada) no se vuelve a castigar.
        f_enos = 1.0 if fa.es_fase_bloqueada(fase_enos) else impacto
        opcion = ""
        f_siembra = g["fecha_siembra"] or (her.get("fecha_siembra") if her else "") or ""
        num_camp = her.get("num_campania") if her else None

        ha = round(g["ha"], 8)
        plantas = round(g["plantas"], 6) if g["plantas"] > 0 else None
        ton = round(g["toneladas"] * f_enos, 8)
        t_ha = round(ton / ha, 8) if ha > 0 else None
        pl_ha = round(g["plantas"] / ha, 6) if (ha > 0 and g["plantas"] > 0) else None
        kg_plt_aj = round((ton * 1000.0) / g["plantas"], 8) if g["plantas"] > 0 else None
        kg_plt = round(kg_plt_aj / impacto, 8) if (kg_plt_aj is not None and impacto > 0) else kg_plt_aj

        acum = 0.0
        for ord_s, sv in sorted(g["semanas_map"].items()):
            sv = sv * f_enos
            acum += sv
            sem_num, sem_etq = fa.SEMANA_POR_ORDEN.get(ord_s, (ord_s, f"Sem {ord_s}"))
            new_semanas.append({
                "fila_id": fid,
                "orden_sem": ord_s,
                "semana_num": sem_num,
                "semana_etiqueta": sem_etq,
                "toneladas": round(sv, 8),
            })
        if not g["semanas_map"]:
            acum = ton
        diff_v = abs(acum - ton)
        val_ok = 1 if (ton == 0 and diff_v < 0.05) or (ton > 0 and diff_v <= max(0.5, ton * 0.002)) else 0

        lic = g["licenciatario"] or (her.get("licenciatario") if her else "") or ""
        lic_std = (her.get("licenciatario_std") if her and her.get("licenciatario_std") else "") or g["licenciatario"] or lic
        poda_val = g["poda"] if g["poda"] is not None else (her.get("poda") if her else None)

        new_filas.append({
            "fila_id": fid,
            "excel_row": 0,
            "anio": anio,
            "campania": campania,
            "campania_raw": f"Camp. {campania}",
            "fundo": g["fundo"],
            "opcion": opcion,
            "modulo": g["modulo"],
            "variedad": g["variedad"],
            "condicion": g["condicion"],
            "version": "OPERACIONES",
            "licenciatario": lic,
            "licenciatario_std": lic_std,
            "ha": ha,
            "kg_planta": kg_plt,
            "fase_enos": fase_enos,
            "impacto": round(impacto, 8),
            "kg_planta_ajustado": kg_plt_aj,
            "plantas": plantas,
            "toneladas": ton,
            "t_ha": t_ha,
            "poda": poda_val,
            "instalacion": her.get("instalacion") if her else None,
            "transicion": her.get("transicion") if her else None,
            "inicio_cosecha": her.get("inicio_cosecha") if her else None,
            "fin_cosecha": her.get("fin_cosecha") if her else None,
            "acumulado": round(acum, 8),
            "validacion_ok": val_ok,
            "plantas_ha": pl_ha,
            "num_campania": num_camp,
            "fecha_siembra": f_siembra,
        })

    # Wish List opcional si alcance == 'OPERACIONES_Y_WL' y vienen filas_wl
    raw_wl = payload.get("filas_wl") if alcance == "OPERACIONES_Y_WL" else None
    if isinstance(raw_wl, list) and raw_wl:
        for r in raw_wl:
            if not isinstance(r, dict):
                continue
            ton = _float_no_neg(r.get("toneladas"), "toneladas Wish List")
            fid += 1
            cond = str(r.get("condicion") or "Convencional").strip()
            var = str(r.get("variedad") or r.get("licenciatario") or "LIBRE").strip()
            wl_sem_map = _extraer_semanas_map(r.get("semanas"), f"Wish List {var}")
            acum = 0.0
            for ord_s, val_t in sorted(wl_sem_map.items()):
                acum += val_t
                sem_num, sem_etq = fa.SEMANA_POR_ORDEN.get(ord_s, (ord_s, f"Sem {ord_s}"))
                new_semanas.append({
                    "fila_id": fid,
                    "orden_sem": ord_s,
                    "semana_num": sem_num,
                    "semana_etiqueta": sem_etq,
                    "toneladas": round(val_t, 8),
                })
            new_filas.append({
                "fila_id": fid,
                "excel_row": 0,
                "anio": anio,
                "campania": campania,
                "campania_raw": f"Camp. {campania}",
                "fundo": "Wish List",
                "opcion": "",
                "modulo": "",
                "variedad": var,
                "condicion": cond,
                "version": "COMERCIAL",
                "licenciatario": var,
                "licenciatario_std": var,
                "ha": 1.0,
                "kg_planta": None,
                "fase_enos": "",
                "impacto": None,
                "kg_planta_ajustado": None,
                "plantas": None,
                "toneladas": round(ton, 8),
                "t_ha": None,
                "poda": None,
                "instalacion": None,
                "transicion": None,
                "inicio_cosecha": None,
                "fin_cosecha": None,
                "acumulado": round(acum if acum > 0 else ton, 8),
                "validacion_ok": 1,
                "plantas_ha": 0.0,
                "num_campania": None,
                "fecha_siembra": "",
            })

    # Claves solo en Forecast (para conservarlas si conservar_solo_fc=True)
    claves_in_op = set(agrupados.keys())
    conservar_keys = set()
    if conservar_solo_fc:
        for f in base_camp_ops:
            ck = _clave_natural(f["fundo"], f["modulo"], f["variedad"], f["condicion"])
            if ck not in claves_in_op:
                conservar_keys.add((campania, "OPERACIONES") + ck)

    return campania, fuente_nombre, alcance, conservar_solo_fc, new_filas, new_semanas, conservar_keys


def _hay_cambios_campania(base_filas, base_sems, merged_filas, merged_sems, campania, tol=0.005):
    """¿El puente cambia algo en la campaña? Compara bloque a bloque (OPERACIONES y Wish List) toneladas, ha y curva semanal."""

    def mapa(filas, sems):
        sem_by = {}
        for x in sems:
            w = sem_by.setdefault(x["fila_id"], {})
            w[x["orden_sem"]] = w.get(x["orden_sem"], 0.0) + float(x["toneladas"] or 0.0)
        out = {}
        for f in filas:
            if f["campania"] != campania:
                continue
            k = (f["version"],) + _clave_natural(f["fundo"], f["modulo"], f["variedad"], f["condicion"])
            t, ha, w = out.get(k, (0.0, 0.0, {}))
            for o, v in sem_by.get(f["fila_id"], {}).items():
                w[o] = w.get(o, 0.0) + v
            out[k] = (t + float(f.get("toneladas") or 0.0), ha + float(f.get("ha") or 0.0), w)
        return out

    a, b = mapa(base_filas, base_sems), mapa(merged_filas, merged_sems)
    if set(a) != set(b):
        return True
    for k, (t1, h1, w1) in a.items():
        t2, h2, w2 = b[k]
        if abs(t1 - t2) > tol or abs(h1 - h2) > tol:
            return True
        if any(abs(w1.get(o, 0.0) - w2.get(o, 0.0)) > tol for o in set(w1) | set(w2)):
            return True
    return False


def previsualizar_puente(payload, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if data:
        cortes, all_filas, all_semanas, all_params, _ = data
        activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
        base_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == activo["corte_id"]])
        base_sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == activo["corte_id"]])
        base_params = _sin_corte_id([x for x in all_params if x["corte_id"] == activo["corte_id"]])
    else:
        base_filas, base_sems, base_params = [], [], []

    campania, fuente_nombre, alcance, conservar_solo_fc, new_filas, new_semanas, conservar_keys = _normalizar_puente_payload(
        payload, base_filas, base_params
    )
    merged_filas, merged_sems = _merge_selectivo(
        base_filas, base_sems, new_filas, new_semanas, modo="merge_selectivo", conservar_keys_por_camp=conservar_keys
    )

    map_fc = _agrupar_bloques_op(base_filas, campania)
    map_proc = _agrupar_bloques_op(new_filas, campania)
    label_solo = "solo_forecast_conservado" if conservar_solo_fc else "solo_forecast_eliminado"
    filas_diff = _diff_bloques(map_fc, map_proc, label_solo_base=label_solo, label_solo_nuevo="nuevo")
    if conservar_solo_fc:
        for fd in filas_diff:
            if fd["estado"] == "solo_forecast_conservado":
                fd["t_nuevo"] = fd["t_base"]
                fd["delta_t"] = 0.0
                fd["ha_nuevo"] = fd["ha_base"]
                fd["delta_ha"] = 0.0
                fd["kpl_nuevo"] = fd["kpl_base"]
        filas_diff.sort(key=lambda r: (-abs(r["delta_t"]), r["estado"] == "igual", _orden_camp(r["campania"]), r["fundo"], r["modulo"], r["variedad"]))

    tot_fc = fa.calcular_totales_control(base_filas).get(campania, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
    tot_fin = fa.calcular_totales_control(merged_filas).get(campania, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
    tot_proc_raw = fa.calcular_totales_control(new_filas).get(campania, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})

    t_fc = tot_fc["acp_t"] + tot_fc["qali_t"]
    t_proc = tot_proc_raw["acp_t"] + tot_proc_raw["qali_t"]
    t_fin = tot_fin["acp_t"] + tot_fin["qali_t"]
    ha_fc = tot_fc["acp_ha"] + tot_fc["qali_ha"]
    ha_fin = tot_fin["acp_ha"] + tot_fin["qali_ha"]

    return {
        "campania": campania,
        "fuenteNombre": fuente_nombre,
        "alcanceVersion": alcance,
        "conservarBloquesSoloForecast": conservar_solo_fc,
        "resumen": {
            "t_forecast": round(t_fc, 4),
            "t_proceso_enviado": round(t_proc, 4),
            "t_resultado_final": round(t_fin, 4),
            "delta_t": round(t_fin - t_fc, 4),
            "ha_forecast": round(ha_fc, 4),
            "ha_resultado_final": round(ha_fin, 4),
            "delta_ha": round(ha_fin - ha_fc, 4),
            "bloques_modificados": sum(1 for x in filas_diff if x["estado"] == "modificado"),
            "bloques_nuevos": sum(1 for x in filas_diff if x["estado"] == "nuevo"),
            "bloques_solo_forecast": sum(1 for x in filas_diff if x["estado"].startswith("solo_forecast")),
            "bloques_iguales": sum(1 for x in filas_diff if x["estado"] == "igual"),
            "sin_cambios": not _hay_cambios_campania(base_filas, base_sems, merged_filas, merged_sems, campania),
        },
        "filasDiff": filas_diff,
    }


def aplicar_puente(payload, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if data:
        cortes, all_filas, all_semanas, all_params, all_alertas = data
        activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
        base_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == activo["corte_id"]])
        base_sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == activo["corte_id"]])
        base_params = _sin_corte_id([x for x in all_params if x["corte_id"] == activo["corte_id"]])
    else:
        cortes, all_filas, all_semanas, all_params, all_alertas = [], [], [], [], []
        base_filas, base_sems, base_params = [], [], []

    campania, fuente_nombre, alcance, conservar_solo_fc, new_filas, new_semanas, conservar_keys = _normalizar_puente_payload(
        payload, base_filas, base_params
    )
    merged_filas, merged_sems = _merge_selectivo(
        base_filas, base_sems, new_filas, new_semanas, modo="merge_selectivo", conservar_keys_por_camp=conservar_keys
    )
    if not _hay_cambios_campania(base_filas, base_sems, merged_filas, merged_sems, campania):
        raise CorteInvalido(f"Sin cambios respecto del Forecast vigente en {campania}: no se crea ningún corte.", 422)

    if cortes:
        cortes, all_filas, all_semanas, all_params, all_alertas = _asegurar_respaldo_auto(
            cortes, all_filas, all_semanas, all_params, all_alertas, motivo=f"Respaldo antes de publicar {campania} desde {fuente_nombre}"
        )
        for c in cortes:
            c["es_activo"] = False

    final_alertas = fa.recalcular_alertas(merged_filas, base_params)

    nombre_limpio = str(payload.get("nombre_corte") or "").strip()[:80]
    tipo = "oficial" if nombre_limpio else "automatico"
    nombre_final = nombre_limpio or f"Puente {campania} ({fuente_nombre}) · {dt.datetime.now():%d/%m %H:%M}"[:80]
    motivo = str(payload.get("motivo") or "").strip()[:200] or f"Publicado desde Escenarios ({fuente_nombre}) · {alcance}"

    cid, creado_en = _nuevo_corte_id(nombre_final, {c["corte_id"] for c in cortes})
    nuevo = _crear_registro_corte(
        corte_id=cid,
        nombre=nombre_final,
        tipo=tipo,
        creado_en=creado_en,
        origen="puente_proceso",
        origen_detalle=f"{fuente_nombre} ({campania})",
        motivo=motivo,
        campanias_tocadas=[campania],
        filas=merged_filas,
        semanas=merged_sems,
        param_enos=base_params,
        es_activo=True,
    )
    cortes.append(nuevo)
    all_filas.extend(_con_corte_id(merged_filas, cid))
    all_semanas.extend(_con_corte_id(merged_sems, cid))
    all_params.extend(_con_corte_id(base_params, cid))
    all_alertas.extend(_con_corte_id(final_alertas, cid))

    cortes, all_filas, all_semanas, all_params, all_alertas, podados = _podar_en_memoria(
        cortes, all_filas, all_semanas, all_params, all_alertas
    )
    _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=forecast_dir)
    fa.sincronizar_sqlite_desde_parquet(db_path=db_path, forzar=True, forecast_dir=forecast_dir)
    return {
        "ok": True,
        "corte": _serializar_corte_publico(nuevo),
        "campania": campania,
        "podados": podados,
    }


# --------------------------------------------------------------------------- Generador Plurianual desde Catastro

def _extraer_plan_payload(payload):
    if not isinstance(payload, dict):
        raise CorteInvalido("El payload debe ser un objeto JSON.", 400)
    plan = payload.get("plan") if isinstance(payload.get("plan"), dict) else payload
    permitir_op = bool(payload.get("permitir_campania_operativa", False))
    return plan, permitir_op


def obtener_espejo_activo(desde_campania="28/29", hasta_campania="39/40", forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    import forecast_generador as fg

    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay corte activo en datos/forecast/ para construir el Modo Espejo.", 404)
    cortes, all_filas, all_semanas, all_params, _ = data
    activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
    aid = activo["corte_id"]
    base_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == aid])
    base_sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == aid])
    base_params = _sin_corte_id([x for x in all_params if x["corte_id"] == aid])
    return fg.ejecutar_backtest_espejo(
        base_filas,
        base_sems,
        base_params,
        desde_campania=desde_campania,
        hasta_campania=hasta_campania,
    )


def previsualizar_generador(payload, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    import forecast_generador as fg

    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay corte activo en datos/forecast/ para previsualizar el generador.", 404)
    cortes, all_filas, all_semanas, all_params, _ = data
    activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
    aid = activo["corte_id"]
    base_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == aid])
    base_sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == aid])
    base_params = _sin_corte_id([x for x in all_params if x["corte_id"] == aid])

    plan, permitir_op = _extraer_plan_payload(payload)
    new_filas, new_sems, diag = fg.generar_proyeccion(
        plan,
        base_filas,
        base_sems,
        base_params,
        permitir_campania_operativa=permitir_op,
    )
    camps = diag["campanias_generadas"]

    merged_filas, _ = _merge_selectivo(
        base_filas, base_sems, new_filas, new_sems, modo="merge_selectivo"
    )
    alertas_fin = fa.recalcular_alertas(merged_filas, base_params)

    tot_base = fa.calcular_totales_control(base_filas)
    tot_fin = fa.calcular_totales_control(merged_filas)

    por_campania = []
    tot_base_t = 0.0
    tot_fin_t = 0.0
    for c in camps:
        tb = tot_base.get(c, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
        tf = tot_fin.get(c, {"acp_t": 0.0, "qali_t": 0.0, "wl_t": 0.0, "acp_ha": 0.0, "qali_ha": 0.0})
        t_b = tb["acp_t"] + tb["qali_t"]
        t_f = tf["acp_t"] + tf["qali_t"]
        ha_b = tb["acp_ha"] + tb["qali_ha"]
        ha_f = tf["acp_ha"] + tf["qali_ha"]
        tot_base_t += t_b
        tot_fin_t += t_f
        por_campania.append({
            "campania": c,
            "ha_base": round(ha_b, 4),
            "ha_generada": round(ha_f, 4),
            "delta_ha": round(ha_f - ha_b, 4),
            "t_base": round(t_b, 4),
            "t_generada": round(t_f, 4),
            "delta_t": round(t_f - t_b, 4),
            "delta_pct": round(((t_f - t_b) / t_b) * 100.0, 2) if t_b > 0 else 0.0,
            "wl_t": round(tf["wl_t"], 4),
        })

    # Diff por bloque sobre las campañas generadas (compacto: sin semanas)
    map_base = {}
    map_nuevo = {}
    for c in camps:
        map_base.update(_agrupar_bloques_op(base_filas, c))
        map_nuevo.update(_agrupar_bloques_op(new_filas, c))
    filas_diff = _diff_bloques(map_base, map_nuevo, label_solo_base="retirado", label_solo_nuevo="nuevo")

    return {
        "corteBase": activo["corte_id"],
        "campanias": camps,
        "resumen": {
            "campanias_generadas": len(camps),
            "t_base_total": round(tot_base_t, 4),
            "t_generada_total": round(tot_fin_t, 4),
            "delta_t_total": round(tot_fin_t - tot_base_t, 4),
            "delta_pct_total": round(((tot_fin_t - tot_base_t) / tot_base_t) * 100.0, 2) if tot_base_t > 0 else 0.0,
            "bloques_modificados": sum(1 for x in filas_diff if x["estado"] == "modificado"),
            "bloques_nuevos": sum(1 for x in filas_diff if x["estado"] == "nuevo"),
            "bloques_retirados": sum(1 for x in filas_diff if x["estado"] == "retirado"),
            "bloques_iguales": sum(1 for x in filas_diff if x["estado"] == "igual"),
            "alertas_revisar": sum(1 for a in alertas_fin if str(a.get("severidad") or "").lower() == "revisar"),
            "eventos_aplicados": diag["eventos_aplicados"],
            "eventos_ignorados_propuestos": diag["eventos_ignorados_propuestos"],
        },
        "porCampania": por_campania,
        "filasDiff": filas_diff,
        "brechaWishList": diag["brecha_wish_list"],
        "alertas": alertas_fin,
    }


def aplicar_generador(payload, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    import forecast_generador as fg

    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay corte activo en datos/forecast/ para publicar desde el generador.", 404)
    cortes, all_filas, all_semanas, all_params, all_alertas = data
    activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
    aid = activo["corte_id"]
    base_filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == aid])
    base_sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == aid])
    base_params = _sin_corte_id([x for x in all_params if x["corte_id"] == aid])

    plan, permitir_op = _extraer_plan_payload(payload)
    new_filas, new_sems, diag = fg.generar_proyeccion(
        plan,
        base_filas,
        base_sems,
        base_params,
        permitir_campania_operativa=permitir_op,
    )
    camps = diag["campanias_generadas"]

    plan_nombre = str(plan.get("nombre") or "Plan Catastro").strip()[:60]
    rango_lbl = f"{camps[0]}–{camps[-1]}" if len(camps) > 1 else camps[0]

    # Guardrail G7: respaldo automático antes de publicar y jamás sobrescribir un corte oficial
    cortes, all_filas, all_semanas, all_params, all_alertas = _asegurar_respaldo_auto(
        cortes,
        all_filas,
        all_semanas,
        all_params,
        all_alertas,
        motivo=f"Respaldo antes de publicar Generador ({plan_nombre} · {rango_lbl})",
    )
    for c in cortes:
        c["es_activo"] = False

    merged_filas, merged_sems = _merge_selectivo(
        base_filas, base_sems, new_filas, new_sems, modo="merge_selectivo"
    )
    final_alertas = fa.recalcular_alertas(merged_filas, base_params)

    nombre_limpio = str(payload.get("nombre_corte") or "").strip()[:80]
    tipo = "oficial" if nombre_limpio else "automatico"
    nombre_final = nombre_limpio or f"Generador {plan_nombre} ({rango_lbl}) · {dt.datetime.now():%d/%m %H:%M}"[:80]
    motivo = str(payload.get("motivo") or "").strip()[:200] or f"Generado desde Catastro ({plan_nombre}, {diag['eventos_aplicados']} eventos)"

    cid, creado_en = _nuevo_corte_id(nombre_final, {c["corte_id"] for c in cortes})
    nuevo = _crear_registro_corte(
        corte_id=cid,
        nombre=nombre_final,
        tipo=tipo,
        creado_en=creado_en,
        origen="generador_catastro",
        origen_detalle=f"{plan_nombre} ({rango_lbl})",
        motivo=motivo,
        campanias_tocadas=camps,
        filas=merged_filas,
        semanas=merged_sems,
        param_enos=base_params,
        es_activo=True,
    )
    cortes.append(nuevo)
    all_filas.extend(_con_corte_id(merged_filas, cid))
    all_semanas.extend(_con_corte_id(merged_sems, cid))
    all_params.extend(_con_corte_id(base_params, cid))
    all_alertas.extend(_con_corte_id(final_alertas, cid))

    cortes, all_filas, all_semanas, all_params, all_alertas, podados = _podar_en_memoria(
        cortes, all_filas, all_semanas, all_params, all_alertas
    )
    _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=forecast_dir)
    fa.sincronizar_sqlite_desde_parquet(db_path=db_path, forzar=True, forecast_dir=forecast_dir)
    return {
        "ok": True,
        "corte": _serializar_corte_publico(nuevo),
        "campanias": camps,
        "brechaWishList": diag["brecha_wish_list"],
        "podados": podados,
    }


# --------------------------------------------------------------------------- Editor Directo de Datos (100% navegador, sin Excel)

def aplicar_editor_directo(payload, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    """Guarda cambios directos desde la pestaña «Gestión de Datos» como un nuevo corte Parquet + SQLite.
    Soporta: editar bloques (ha, plantas_ha, kg_planta, poda, condicion, variedad, edad, siembra),
    agregar nuevos bloques, retirar bloques, cambiar fase ENOS por campaña (>= 27/28) y editar Hoja4 Q:AB.
    Siempre crea respaldo automático del corte previo y protege 25/26, 26/27 y Wish List (COMERCIAL).
    """
    import forecast_generador as fg

    if not isinstance(payload, dict):
        raise CorteInvalido("El payload del editor debe ser un objeto JSON.", 400)
    fa._validar_sin_nan(payload)

    def _num_finito(raw, campo, minimo=0.0, maximo=None):
        if isinstance(raw, bool):
            raise CorteInvalido(f"Valor booleano inválido en {campo}.", 422)
        try:
            v = float(raw)
        except (TypeError, ValueError):
            raise CorteInvalido(f"Número inválido en {campo}: {raw!r}.", 422)
        if not math.isfinite(v) or v < minimo or (maximo is not None and v > maximo):
            raise CorteInvalido(f"Valor fuera de rango en {campo}: {raw!r}.", 422)
        return v

    def _poda_entera(raw):
        if isinstance(raw, bool):
            raise CorteInvalido("Semana de poda inválida.", 422)
        try:
            v = int(float(raw))
        except (TypeError, ValueError):
            raise CorteInvalido(f"Semana de poda inválida: {raw!r}.", 422)
        if v < 1 or v > 52:
            raise CorteInvalido(f"La semana de poda debe estar entre 1 y 52 (recibido: {v}).", 422)
        return v

    def _camp_editable(camp_str):
        ck = str(camp_str or "").strip()
        if not re.fullmatch(r"\d{2}/\d{2}", ck):
            raise CorteInvalido(f"Formato de campaña inválido: {ck!r}.", 422)
        oc = _orden_camp(ck)
        if oc is None or oc < 27 or oc >= 900:
            raise CorteInvalido(f"La campaña {ck} está protegida (≤ 26/27) y no admite ediciones.", 422)
        return ck, oc

    def _canon_fundo_ed(raw):
        s = str(raw or "").strip()
        low = fa._norm_clave(s)
        if not low or "wish" in low:
            raise CorteInvalido(f"Fundo inválido para OPERACIONES: {s!r}.", 422)
        if low == "acp" or "cerro prieto" in low:
            return "ACP"
        if low == "qali":
            return "Qali"
        return s

    def _canon_cond_ed(raw):
        low = fa._norm_clave(raw)
        if low.startswith("org"):
            return "Orgánico"
        if low.startswith("conv"):
            return "Convencional"
        raise CorteInvalido(f"Condición inválida: {raw!r} (use Convencional u Orgánico).", 422)

    FASES_EDITOR_VALIDAS = {"Neutro", "Niño Moderado", "Niño Fuerte", "Niño Muy Fuerte", "Niña Fuerte", "Niña Muy Fuerte"}

    cambios_filas = payload.get("cambiosFilas")
    nuevas_filas = payload.get("nuevasFilas")
    raw_elim = payload.get("eliminarFilaIds")
    enos_por_camp = payload.get("enosPorCampania")
    param_cambios = payload.get("paramEnosCambios")
    cambios_wl = payload.get("cambiosWishList")
    aplicar_h4_bloques = bool(payload.get("aplicarHoja4ABloques", False))

    if cambios_filas is None: cambios_filas = []
    if nuevas_filas is None: nuevas_filas = []
    if raw_elim is None: raw_elim = []
    if enos_por_camp is None: enos_por_camp = {}
    if param_cambios is None: param_cambios = []
    if cambios_wl is None: cambios_wl = []

    if (
        not isinstance(cambios_filas, list)
        or not isinstance(nuevas_filas, list)
        or not isinstance(raw_elim, list)
        or not isinstance(enos_por_camp, dict)
        or not isinstance(param_cambios, list)
        or not isinstance(cambios_wl, list)
    ):
        raise CorteInvalido("Tipos de datos inválidos en el payload del editor.", 400)

    eliminar_ids = {int(x) for x in raw_elim if not isinstance(x, bool) and str(x).isdigit()}

    if not (cambios_filas or nuevas_filas or eliminar_ids or enos_por_camp or param_cambios or cambios_wl):
        raise CorteInvalido("No hay cambios pendientes para guardar.", 400)

    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay corte activo en datos/forecast/ para editar.", 404)

    cortes, all_filas, all_semanas, all_params, all_alertas = data
    activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
    aid = activo["corte_id"]
    filas = [dict(x) for x in _sin_corte_id([r for r in all_filas if r["corte_id"] == aid])]
    sems = [dict(x) for x in _sin_corte_id([r for r in all_semanas if r["corte_id"] == aid])]
    params = [dict(x) for x in _sin_corte_id([r for r in all_params if r["corte_id"] == aid])]

    lib_curvas = fg.construir_biblioteca_curvas(filas, sems)
    campanias_tocadas = set()

    # 1) Aplicar ediciones a Hoja4 (param_enos)
    param_idx = {(fa._norm_clave(p.get("variedad")), int(p.get("edad_campania") or 3)): p for p in params}
    param_editado = False
    param_editados_campos = {}
    for pc in param_cambios:
        if not isinstance(pc, dict):
            continue
        k = (fa._norm_clave(pc.get("variedad")), int(pc.get("edad_campania") or 3))
        p_row = param_idx.get(k)
        if not p_row:
            continue
        for fld in ("plantas_ha", "kg_plt_conv", "kg_plt_org", "f_neutro", "f_nino_mod", "f_nino_fuerte", "f_nino_muy_fuerte", "f_nina_fuerte"):
            if fld in pc and pc[fld] is not None and pc[fld] != "":
                max_v = 2.0 if fld.startswith("f_") else None
                val = _num_finito(pc[fld], f"Hoja4.{fld}", minimo=0.0, maximo=max_v)
                p_row[fld] = round(val, 6)
                if fld == "f_nina_fuerte":
                    p_row["f_nina_muy_fuerte"] = round(val, 6)
                param_editado = True
                if fld in ("plantas_ha", "kg_plt_conv", "kg_plt_org"):
                    param_editados_campos.setdefault(k, set()).add(fld)

    def _fila_protegida(f_row):
        c_str = str(f_row.get("campania") or "").strip()
        oc = _orden_camp(c_str)
        return fa.es_fase_bloqueada(f_row.get("fase_enos")) or oc is None or oc < 27

    # 2) Eliminar bloques solicitados (solo OPERACIONES y nunca <= 26/27)
    if eliminar_ids:
        filas_filtradas = []
        ids_eliminados_reales = set()
        for f in filas:
            fid = int(f["fila_id"])
            if fid in eliminar_ids and f.get("version") == "OPERACIONES":
                if _fila_protegida(f):
                    raise CorteInvalido(f"La campaña {f.get('campania')} está protegida y no puede eliminarse.", 422)
                ids_eliminados_reales.add(fid)
                campanias_tocadas.add(f["campania"])
                continue
            filas_filtradas.append(f)
        filas = filas_filtradas
        if ids_eliminados_reales:
            sems = [s for s in sems if int(s["fila_id"]) not in ids_eliminados_reales]

    # 3) Aplicar cambios de Fase ENOS por campaña (>= 27/28)
    enos_norm_map = {}
    for camp_k, fase_v in enos_por_camp.items():
        ck, _ = _camp_editable(camp_k)
        fase_n = fa.normalizar_enos(fase_v)
        if fase_n not in FASES_EDITOR_VALIDAS:
            raise CorteInvalido(f"Fase ENOS inválida para {ck}: {fase_v!r}.", 422)
        enos_norm_map[ck] = fase_n
        campanias_tocadas.add(ck)

    # 4) Aplicar ediciones directas por fila_id
    cambios_map = {}
    for cf in cambios_filas:
        if isinstance(cf, dict) and cf.get("fila_id") is not None and not isinstance(cf.get("fila_id"), bool):
            cambios_map[int(cf["fila_id"])] = cf

    sems_por_fid = {}
    for s in sems:
        sems_por_fid.setdefault(int(s["fila_id"]), []).append(s)

    fids_reescalar = set()
    for f in filas:
        if f.get("version") != "OPERACIONES":
            continue
        fid = int(f["fila_id"])
        camp = str(f.get("campania") or "")
        bloqueada = _fila_protegida(f)

        if camp in enos_norm_map and not bloqueada:
            f["fase_enos"] = enos_norm_map[camp]
            fids_reescalar.add(fid)

        cf = cambios_map.get(fid)
        if cf:
            if bloqueada:
                raise CorteInvalido(f"La campaña {camp} está protegida y no admite ediciones directas.", 422)
            if "ha" in cf and cf["ha"] is not None:
                f["ha"] = round(_num_finito(cf["ha"], f"ha fila {fid}", minimo=0.0), 8)
            if "plantas_ha" in cf and cf["plantas_ha"] is not None:
                f["plantas_ha"] = round(_num_finito(cf["plantas_ha"], f"plantas_ha fila {fid}", minimo=0.0), 6)
            if "kg_planta" in cf and cf["kg_planta"] is not None:
                f["kg_planta"] = round(_num_finito(cf["kg_planta"], f"kg_planta fila {fid}", minimo=0.0), 6)
            if "poda" in cf and cf["poda"] not in (None, ""):
                f["poda"] = _poda_entera(cf["poda"])
            if "condicion" in cf and cf["condicion"]:
                f["condicion"] = _canon_cond_ed(cf["condicion"])
            if "variedad" in cf and cf["variedad"]:
                f["variedad"] = str(cf["variedad"]).strip()
            if "licenciatario_std" in cf and cf["licenciatario_std"]:
                f["licenciatario_std"] = str(cf["licenciatario_std"]).strip()
                f["licenciatario"] = f["licenciatario_std"]
            if "num_campania" in cf and cf["num_campania"] not in (None, ""):
                f["num_campania"] = int(_num_finito(cf["num_campania"], "num_campania", minimo=1, maximo=40))
            if "fecha_siembra" in cf and cf["fecha_siembra"] is not None:
                f["fecha_siembra"] = str(cf["fecha_siembra"]).strip()
            campanias_tocadas.add(camp)
            fids_reescalar.add(fid)

    # 5) Agregar nuevos bloques
    max_fid = max((int(f["fila_id"]) for f in filas), default=0)
    enos_default_camp = {}
    lic_por_var = {}
    for f in filas:
        if f.get("version") == "OPERACIONES":
            if f.get("fase_enos") and f["campania"] not in enos_default_camp:
                enos_default_camp[f["campania"]] = f["fase_enos"]
            vn = fa._norm_clave(f.get("variedad"))
            if vn and f.get("licenciatario_std") and vn not in lic_por_var:
                lic_por_var[vn] = f["licenciatario_std"]

    for nf in nuevas_filas:
        if not isinstance(nf, dict):
            continue
        camp, ord_c = _camp_editable(nf.get("campania"))
        fundo = _canon_fundo_ed(nf.get("fundo") or "ACP")
        modulo = str(nf.get("modulo") or "").strip()
        variedad = str(nf.get("variedad") or "").strip()
        condicion = _canon_cond_ed(nf.get("condicion") or "Convencional")
        ha_v = _num_finito(nf.get("ha"), "ha bloque nuevo", minimo=0.0001)
        pl_ha = _num_finito(nf.get("plantas_ha") if nf.get("plantas_ha") is not None else 6100.0, "plantas_ha bloque nuevo", minimo=1.0)
        kg_plt = _num_finito(nf.get("kg_planta") if nf.get("kg_planta") is not None else 0.0, "kg_planta bloque nuevo", minimo=0.0)
        if not modulo or not variedad:
            raise CorteInvalido("Todo bloque nuevo requiere módulo y variedad.", 422)
        max_fid += 1
        fase = enos_norm_map.get(camp) or enos_default_camp.get(camp) or "Neutro"
        poda_v = _poda_entera(nf["poda"]) if nf.get("poda") not in (None, "") else 10
        lic_v = str(nf.get("licenciatario_std") or "").strip() or lic_por_var.get(fa._norm_clave(variedad)) or "LIBRE"
        nueva = {
            "fila_id": max_fid,
            "excel_row": 0,
            "anio": ord_c,
            "campania": camp,
            "campania_raw": camp,
            "fundo": fundo,
            "opcion": "",
            "modulo": modulo,
            "variedad": variedad,
            "condicion": condicion,
            "version": "OPERACIONES",
            "licenciatario": lic_v,
            "licenciatario_std": lic_v,
            "ha": round(ha_v, 8),
            "kg_planta": round(kg_plt, 6),
            "fase_enos": fase,
            "impacto": 1.0,
            "kg_planta_ajustado": round(kg_plt, 6),
            "plantas": round(ha_v * pl_ha, 4),
            "toneladas": 0.0,
            "t_ha": 0.0,
            "poda": poda_v,
            "instalacion": None,
            "transicion": 20,
            "inicio_cosecha": ((poda_v + 20 - 1) % 52) + 1,
            "fin_cosecha": ((poda_v + 40 - 1) % 52) + 1,
            "acumulado": 0.0,
            "validacion_ok": 1,
            "plantas_ha": round(pl_ha, 6),
            "num_campania": int(_num_finito(nf.get("num_campania") or 1, "num_campania", minimo=1, maximo=40)),
            "fecha_siembra": str(nf.get("fecha_siembra") or "").strip(),
        }
        filas.append(nueva)
        sems_por_fid[max_fid] = []
        fids_reescalar.add(max_fid)
        campanias_tocadas.add(camp)

    # 5b) Propagación opcional de kg/plt y Plt/ha de Hoja4 a bloques futuros (>= 28/29)
    bloques_propagados_h4 = 0
    if aplicar_h4_bloques and param_editados_campos:
        def _clave_h4_para_fila(f_row):
            edad = min(max(int(f_row.get("num_campania") or 3), 1), 3)
            vn = fa._norm_clave(f_row.get("variedad"))
            fn = fa._norm_clave(f_row.get("fundo"))
            for cand in ((f"{vn} / {fn}", edad), (vn, edad), ("mix de variedades", edad), ("nueva variedad", edad)):
                if cand in param_idx:
                    return cand
            return None

        for f in filas:
            if f.get("version") != "OPERACIONES" or _fila_protegida(f):
                continue
            oc = _orden_camp(f.get("campania"))
            if oc is None or oc < 28:
                continue
            k_h4 = _clave_h4_para_fila(f)
            if not k_h4 or k_h4 not in param_editados_campos:
                continue
            p_row = param_idx[k_h4]
            ed_flds = param_editados_campos[k_h4]
            tocado = False
            if "plantas_ha" in ed_flds and p_row.get("plantas_ha") is not None:
                f["plantas_ha"] = round(float(p_row["plantas_ha"]), 6)
                tocado = True
            es_org = fa._norm_clave(f.get("condicion")).startswith("org")
            kg_fld = "kg_plt_org" if es_org else "kg_plt_conv"
            if kg_fld in ed_flds and p_row.get(kg_fld) is not None:
                f["kg_planta"] = round(float(p_row[kg_fld]), 6)
                tocado = True
            if tocado:
                fids_reescalar.add(int(f["fila_id"]))
                campanias_tocadas.add(str(f.get("campania") or ""))
                bloques_propagados_h4 += 1

    # 6) Aplicar reglas oficiales Hoja4 Q:AB para recalcular impactos ENOS (respetando <= 26/27 protegidas)
    if param_editado or enos_norm_map or fids_reescalar:
        fa.aplicar_reglas_enos_hoja4(filas, sems, params)

    # 7) Recalcular toneladas y reescalar/reconstruir semanas SIN duplicar (fila_id, orden_sem)
    fids_reemplazar_sems = set()
    nuevas_sems_reemplazo = []
    for f in filas:
        if f.get("version") != "OPERACIONES":
            continue
        fid = int(f["fila_id"])
        camp = str(f.get("campania") or "")
        if _fila_protegida(f):
            continue
        if not (param_editado or fid in fids_reescalar or camp in enos_norm_map):
            continue
        ha_v = float(f.get("ha") or 0.0)
        pl_ha = float(f.get("plantas_ha") or 0.0)
        kg_base = float(f.get("kg_planta") or 0.0)
        imp = float(f.get("impacto") if f.get("impacto") is not None else 1.0)
        plantas = ha_v * pl_ha
        kg_aj = kg_base * imp
        ton = (kg_aj * plantas) / 1000.0
        t_ha = (ton / ha_v) if ha_v > 0 else 0.0

        f["plantas"] = round(plantas, 4)
        f["kg_planta_ajustado"] = round(kg_aj, 8)
        f["toneladas"] = round(ton, 8)
        f["t_ha"] = round(t_ha, 8)

        lista_s = sems_por_fid.get(fid) or []
        sum_prev = sum(float(x.get("toneladas") or 0.0) for x in lista_s)
        fids_reemplazar_sems.add(fid)

        cf_row = cambios_map.get(fid)
        sems_kg_custom = cf_row.get("semanas_kg") if isinstance(cf_row, dict) else None
        if ton <= 1e-9:
            f["acumulado"] = 0.0
            f["validacion_ok"] = 1
        elif isinstance(sems_kg_custom, list) and len(sems_kg_custom) == 52 and sum(float(x or 0) for x in sems_kg_custom if not isinstance(x, bool)) > 1e-6:
            # Curva semanal desplazada explícitamente desde Gantt / Escenarios (52 semanas ISO en kg)
            por_orden = {}
            for w_idx, kg_w in enumerate(sems_kg_custom, start=1):
                v_kg = _num_finito(kg_w or 0.0, f"semanas_kg[{w_idx}]", minimo=0.0)
                if v_kg <= 1e-6:
                    continue
                ord_s = fa.semana_iso_a_orden(w_idx)
                if ord_s is not None:
                    por_orden[ord_s] = por_orden.get(ord_s, 0.0) + (v_kg / 1000.0)
            sum_c = sum(por_orden.values())
            pares_ord = sorted(por_orden.items())
            acum = 0.0
            for idx_c, (ord_s, t_raw) in enumerate(pares_ord):
                num_s, etq_s = fa.SEMANA_POR_ORDEN.get(ord_s, (ord_s, f"Sem {ord_s}"))
                if idx_c == len(pares_ord) - 1:
                    val_s = max(0.0, round(ton - acum, 6))
                else:
                    val_s = round((t_raw / sum_c) * ton, 6)
                    acum += val_s
                if val_s > 1e-9:
                    nuevas_sems_reemplazo.append({
                        "fila_id": fid,
                        "orden_sem": int(ord_s),
                        "semana_num": int(num_s),
                        "semana_etiqueta": etq_s,
                        "toneladas": val_s,
                    })
            acum_real = sum(x["toneladas"] for x in nuevas_sems_reemplazo if x["fila_id"] == fid)
            f["acumulado"] = round(acum_real, 8)
            f["validacion_ok"] = 1 if abs(acum_real - ton) <= max(0.05, ton * 0.002) else 0
        elif lista_s and sum_prev > 1e-9:
            ratio = ton / sum_prev
            acum = 0.0
            for idx_s, s_obj in enumerate(lista_s):
                if idx_s == len(lista_s) - 1:
                    val_s = max(0.0, round(ton - acum, 6))
                else:
                    val_s = round(float(s_obj["toneladas"]) * ratio, 6)
                    acum += val_s
                if val_s > 1e-9:
                    nuevas_sems_reemplazo.append({**s_obj, "toneladas": val_s})
            acum_real = sum(x["toneladas"] for x in nuevas_sems_reemplazo if x["fila_id"] == fid)
            f["acumulado"] = round(acum_real, 8)
            f["validacion_ok"] = 1 if abs(acum_real - ton) <= max(0.05, ton * 0.002) else 0
        else:
            curva = fg._resolver_curva(lib_curvas, f["fundo"], f["modulo"], f["variedad"], f["condicion"], poda_sem=f.get("poda"))
            acum = 0.0
            for idx_c, (ord_s, peso) in enumerate(curva):
                num_s, etq_s = fa.SEMANA_POR_ORDEN.get(ord_s, (ord_s, f"Sem {ord_s}"))
                if idx_c == len(curva) - 1:
                    val_s = max(0.0, round(ton - acum, 6))
                else:
                    val_s = round(ton * peso, 6)
                    acum += val_s
                if val_s > 1e-9:
                    nuevas_sems_reemplazo.append({
                        "fila_id": fid,
                        "orden_sem": int(ord_s),
                        "semana_num": int(num_s),
                        "semana_etiqueta": etq_s,
                        "toneladas": val_s,
                    })
            acum_real = sum(x["toneladas"] for x in nuevas_sems_reemplazo if x["fila_id"] == fid)
            f["acumulado"] = round(acum_real, 8)
            f["validacion_ok"] = 1 if abs(acum_real - ton) <= max(0.05, ton * 0.002) else 0

    # 7b) Aplicar ediciones directas al Wish List Comercial (filas COMERCIAL >= 27/28)
    wl_editadas = 0
    if cambios_wl:
        wl_map = {}
        for cw in cambios_wl:
            if not isinstance(cw, dict) or cw.get("fila_id") is None or isinstance(cw.get("fila_id"), bool):
                continue
            fid_w = int(cw["fila_id"])
            ton_w = _num_finito(cw.get("toneladas"), f"WishList.toneladas fila {fid_w}", minimo=0.0)
            wl_map[fid_w] = round(ton_w, 8)
        for f in filas:
            if f.get("version") != "COMERCIAL":
                continue
            fid = int(f["fila_id"])
            if fid not in wl_map:
                continue
            camp = str(f.get("campania") or "")
            oc = _orden_camp(camp)
            if oc is None or oc < 27:
                raise CorteInvalido(f"El Wish List de la campaña {camp} está protegido y no puede editarse.", 422)
            ton = wl_map[fid]
            f["toneladas"] = ton
            campanias_tocadas.add(camp)
            fids_reemplazar_sems.add(fid)
            wl_editadas += 1
            lista_s = sems_por_fid.get(fid) or []
            sum_prev = sum(float(x.get("toneladas") or 0.0) for x in lista_s)
            if ton <= 1e-9:
                f["acumulado"] = 0.0
                f["validacion_ok"] = 1
            elif lista_s and sum_prev > 1e-9:
                ratio = ton / sum_prev
                acum = 0.0
                for idx_s, s_obj in enumerate(lista_s):
                    if idx_s == len(lista_s) - 1:
                        val_s = max(0.0, round(ton - acum, 6))
                    else:
                        val_s = round(float(s_obj["toneladas"]) * ratio, 6)
                        acum += val_s
                    if val_s > 1e-9:
                        nuevas_sems_reemplazo.append({**s_obj, "toneladas": val_s})
                acum_real = sum(x["toneladas"] for x in nuevas_sems_reemplazo if x["fila_id"] == fid)
                f["acumulado"] = round(acum_real, 8)
                f["validacion_ok"] = 1 if abs(acum_real - ton) <= max(0.05, ton * 0.002) else 0
            else:
                # Si la fila COMERCIAL no tenía semanas previas, distribuir uniformemente en ventana pico (órdenes 20..40)
                ordenes_def = list(range(20, 41))
                acum = 0.0
                for idx_d, ord_s in enumerate(ordenes_def):
                    num_s, etq_s = fa.SEMANA_POR_ORDEN.get(ord_s, (ord_s, f"Sem {ord_s}"))
                    if idx_d == len(ordenes_def) - 1:
                        val_s = max(0.0, round(ton - acum, 6))
                    else:
                        val_s = round(ton / len(ordenes_def), 6)
                        acum += val_s
                    if val_s > 1e-9:
                        nuevas_sems_reemplazo.append({
                            "fila_id": fid,
                            "orden_sem": int(ord_s),
                            "semana_num": int(num_s),
                            "semana_etiqueta": etq_s,
                            "toneladas": val_s,
                        })
                acum_real = sum(x["toneladas"] for x in nuevas_sems_reemplazo if x["fila_id"] == fid)
                f["acumulado"] = round(acum_real, 8)
                f["validacion_ok"] = 1 if abs(acum_real - ton) <= max(0.05, ton * 0.002) else 0

    if fids_reemplazar_sems:
        sems = [s for s in sems if int(s["fila_id"]) not in fids_reemplazar_sems]
        sems.extend(nuevas_sems_reemplazo)

    # 8) Respaldo automático + nuevo corte + sincronización SQLite
    camps_ord = sorted(campanias_tocadas or {"Hoja4"}, key=lambda c: _orden_camp(c) or 999)
    resumen_cambios = []
    if cambios_filas:
        resumen_cambios.append(f"{len(cambios_filas)} bloque(s) editados")
    if nuevas_filas:
        resumen_cambios.append(f"{len(nuevas_filas)} nuevos")
    if eliminar_ids:
        resumen_cambios.append(f"{len(eliminar_ids)} retirados")
    if enos_norm_map:
        resumen_cambios.append(f"{len(enos_norm_map)} camp. ENOS")
    if param_editado:
        resumen_cambios.append(
            f"Hoja4 actualizada (+{bloques_propagados_h4} blq. ≥28/29)"
            if bloques_propagados_h4
            else "Hoja4 actualizada"
        )
    if wl_editadas:
        resumen_cambios.append(f"{wl_editadas} fila(s) Wish List")
    detalle_txt = " · ".join(resumen_cambios) or "Edición directa"

    cortes, all_filas, all_semanas, all_params, all_alertas = _asegurar_respaldo_auto(
        cortes, all_filas, all_semanas, all_params, all_alertas,
        motivo=f"Respaldo antes de edición web ({detalle_txt})",
    )
    for c in cortes:
        c["es_activo"] = False

    final_alertas = fa.recalcular_alertas(filas, params)
    nombre_limpio = str(payload.get("nombre_corte") or "").strip()[:80]
    tipo = "oficial" if nombre_limpio else "automatico"
    nombre_final = nombre_limpio or f"Edición Web ({', '.join(camps_ord[:3])}) · {dt.datetime.now():%d/%m %H:%M}"[:80]
    motivo = str(payload.get("motivo") or "").strip()[:200] or f"Editado en Gestión de Datos ({detalle_txt})"

    cid, creado_en = _nuevo_corte_id(nombre_final, {c["corte_id"] for c in cortes})
    nuevo = _crear_registro_corte(
        corte_id=cid,
        nombre=nombre_final,
        tipo=tipo,
        creado_en=creado_en,
        origen="editor_web",
        origen_detalle=detalle_txt[:120],
        motivo=motivo,
        campanias_tocadas=camps_ord,
        filas=filas,
        semanas=sems,
        param_enos=params,
        es_activo=True,
    )
    cortes.append(nuevo)
    all_filas.extend(_con_corte_id(filas, cid))
    all_semanas.extend(_con_corte_id(sems, cid))
    all_params.extend(_con_corte_id(params, cid))
    all_alertas.extend(_con_corte_id(final_alertas, cid))

    cortes, all_filas, all_semanas, all_params, all_alertas, podados = _podar_en_memoria(
        cortes, all_filas, all_semanas, all_params, all_alertas
    )
    _escribir_todo_atomico(cortes, all_filas, all_semanas, all_params, all_alertas, forecast_dir=forecast_dir)
    fa.sincronizar_sqlite_desde_parquet(db_path=db_path, forzar=True, forecast_dir=forecast_dir)
    return {
        "ok": True,
        "corte": _serializar_corte_publico(nuevo),
        "detalle": detalle_txt,
        "podados": podados,
    }


def exportar_corte_xlsx(corte_id=None, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    """Genera un archivo .xlsx limpio con 4 hojas del corte activo (o corte_id) sin tocar BD."""
    import io
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill, Alignment
    except ImportError as exc:
        raise CorteInvalido("Falta openpyxl en el entorno Python para exportar Excel.", 501) from exc

    asegurar_v2(forecast_dir=forecast_dir, db_path=db_path)
    data = _leer_todo_parquets(forecast_dir)
    if not data:
        raise CorteInvalido("No hay corte activo en datos/forecast/ para exportar.", 404)
    cortes, all_filas, all_semanas, all_params, _ = data
    if corte_id:
        cid = _validar_id(corte_id)
        corte = next((c for c in cortes if c["corte_id"] == cid), None)
        if not corte:
            raise CorteInvalido(f"No existe el corte «{cid}».", 404)
    else:
        corte = next((c for c in cortes if c.get("es_activo")), cortes[0])
        cid = corte["corte_id"]

    filas = _sin_corte_id([x for x in all_filas if x["corte_id"] == cid])
    sems = _sin_corte_id([x for x in all_semanas if x["corte_id"] == cid])
    params = _sin_corte_id([x for x in all_params if x["corte_id"] == cid])

    sems_por_fid = {}
    for s in sems:
        sems_por_fid.setdefault(int(s["fila_id"]), {})[int(s["orden_sem"])] = float(s.get("toneladas") or 0.0)

    ordenes = sorted(fa.SEMANA_POR_ORDEN.keys())
    sem_headers = [fa.SEMANA_POR_ORDEN[o][1] for o in ordenes]

    wb = Workbook()
    head_fill = PatternFill("solid", fgColor="0B5A4B")
    head_font = Font(bold=True, color="FFFFFF", size=10)
    head_align = Alignment(horizontal="center", vertical="center")

    def _estilizar_hoja(ws, ncols):
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
        for col_idx in range(1, ncols + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = head_fill
            cell.font = head_font
            cell.alignment = head_align

    # Hoja 1: Resumen por Campaña
    ws_res = wb.active
    ws_res.title = "Resumen_Campanias"
    res_hdr = ["Campaña", "Ha ACP", "Ha Qali", "Total Ha", "Oferta ACP (t)", "Oferta Qali (t)", "Total Oferta (t)", "Wish List (t)", "Brecha (t)", "Cobertura %"]
    ws_res.append(res_hdr)
    tot = fa.calcular_totales_control(filas)
    for c in sorted(tot.keys(), key=lambda x: _orden_camp(x) or 999):
        t = tot[c]
        ha_tot = t["acp_ha"] + t["qali_ha"]
        of_tot = t["acp_t"] + t["qali_t"]
        wl_t = t["wl_t"]
        cob = (of_tot / wl_t) if wl_t > 0 else None
        ws_res.append([
            c, round(t["acp_ha"], 2), round(t["qali_ha"], 2), round(ha_tot, 2),
            round(t["acp_t"], 2), round(t["qali_t"], 2), round(of_tot, 2),
            round(wl_t, 2), round(of_tot - wl_t, 2), round(cob * 100.0, 1) if cob is not None else None,
        ])
    _estilizar_hoja(ws_res, len(res_hdr))

    # Hoja 2: OPERACIONES
    ws_op = wb.create_sheet("OPERACIONES")
    op_hdr = [
        "Campaña", "Fundo", "Módulo", "Variedad", "Condición", "Licenciatario STD",
        "Ha", "Plt/ha", "Plantas", "kg/plt Neutro", "Fase ENOS", "Impacto ENOS",
        "kg/plt Ajustado", "Toneladas", "t/ha", "Poda", "Inicio Cosecha", "Fin Cosecha", "Edad",
    ] + sem_headers
    ws_op.append(op_hdr)
    ops = [f for f in filas if f.get("version") == "OPERACIONES"]
    ops.sort(key=lambda r: (_orden_camp(r.get("campania")) or 999, str(r.get("fundo") or ""), str(r.get("modulo") or ""), str(r.get("variedad") or "")))
    for f in ops:
        sm = sems_por_fid.get(int(f["fila_id"]), {})
        ws_op.append([
            f.get("campania"), f.get("fundo"), f.get("modulo"), f.get("variedad"),
            f.get("condicion"), f.get("licenciatario_std"),
            round(float(f.get("ha") or 0.0), 4), round(float(f.get("plantas_ha") or 0.0), 2),
            round(float(f.get("plantas") or 0.0), 1), round(float(f.get("kg_planta") or 0.0), 4),
            f.get("fase_enos"), round(float(f.get("impacto") if f.get("impacto") is not None else 1.0), 4),
            round(float(f.get("kg_planta_ajustado") or 0.0), 4), round(float(f.get("toneladas") or 0.0), 4),
            round(float(f.get("t_ha") or 0.0), 4), f.get("poda"),
            f.get("inicio_cosecha"), f.get("fin_cosecha"), f.get("num_campania"),
        ] + [round(sm.get(o, 0.0), 4) for o in ordenes])
    _estilizar_hoja(ws_op, len(op_hdr))

    # Hoja 3: Wish List Comercial
    ws_wl = wb.create_sheet("Wish_List_Comercial")
    wl_hdr = ["Campaña", "Condición", "Licenciatario STD", "Toneladas"] + sem_headers
    ws_wl.append(wl_hdr)
    wls = [f for f in filas if f.get("version") == "COMERCIAL"]
    wls.sort(key=lambda r: (_orden_camp(r.get("campania")) or 999, str(r.get("condicion") or ""), str(r.get("licenciatario_std") or "")))
    for f in wls:
        sm = sems_por_fid.get(int(f["fila_id"]), {})
        ws_wl.append([
            f.get("campania"), f.get("condicion"), f.get("licenciatario_std"),
            round(float(f.get("toneladas") or 0.0), 4),
        ] + [round(sm.get(o, 0.0), 4) for o in ordenes])
    _estilizar_hoja(ws_wl, len(wl_hdr))

    # Hoja 4: Parámetros Hoja4 (ENOS)
    ws_h4 = wb.create_sheet("Hoja4_ENOS")
    h4_hdr = ["Perfil / Variedad", "Edad", "Plt/ha", "kg/plt Conv", "kg/plt Org", "Neutro", "Niño Moderado", "Niño Fuerte", "Niño Muy Fuerte", "Niña Fuerte"]
    ws_h4.append(h4_hdr)
    for p in params:
        ws_h4.append([
            p.get("variedad"), p.get("edad_campania"), p.get("plantas_ha"),
            p.get("kg_plt_conv"), p.get("kg_plt_org"), p.get("f_neutro"),
            p.get("f_nino_mod"), p.get("f_nino_fuerte"), p.get("f_nino_muy_fuerte"), p.get("f_nina_fuerte"),
        ])
    _estilizar_hoja(ws_h4, len(h4_hdr))

    buf = io.BytesIO()
    wb.save(buf)
    slug = re.sub(r"[^A-Za-z0-9_-]+", "_", str(corte.get("nombre") or cid)).strip("_")[:50] or "corte"
    return buf.getvalue(), f"Forecast_{slug}.xlsx"
