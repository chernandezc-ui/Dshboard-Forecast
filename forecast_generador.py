"""
Motor Generador Plurianual desde Catastro — Forecast Arándano (Fase 1).

Capacidades:
- Persiste planes catastrales en `datos/forecast/forecast_planes_catastro.json` (escritura atómica)
  con espejo SQLite en `datos/forecast_arandano.db` (tabla `forecast_plan_catastro`), sin romper
  la regla de los 5 Parquets fijos.
- Genera filas `OPERACIONES` y curvas de 53 semanas para campañas futuras (`>= 28/29` por defecto)
  reutilizando `forecast_arandano.py` (Hoja4 Q:AB + Mix de Variedades + bloqueo Fuerte).
- Aplica los 7 guardrails obligatorios antes de generar o publicar.
- Incluye Modo Espejo / Backtest automático para validar fidelidad contra el `BD_ARA` vigente.

Uso CLI:
  python forecast_generador.py --backtest
  python forecast_generador.py --backtest --desde 27/28
"""

import argparse
import collections
import datetime as dt
import hashlib
import json
import math
import os
import re
import sqlite3
import threading

import forecast_arandano as fa

_PLANES_LOCK = threading.Lock()
PLANES_FILE = "forecast_planes_catastro.json"
SCHEMA_VERSION = 1
CAMP_RE = re.compile(r"^(\d{2})/(\d{2})$")
TIPOS_EVENTO = {"EXPANSION", "RECAMBIO", "CAMBIO_CONDICION", "BARBECHO", "RETIRO"}
ESTADOS_BLOQUE = {"aprobado", "propuesto"}
CONDICIONES_VALIDAS = {"Convencional", "Orgánico"}
TOL_HA = 0.015

SCHEMA_PLAN_SQL = """
CREATE TABLE IF NOT EXISTS forecast_plan_catastro (
  plan_id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  huella TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
"""


class GeneradorError(Exception):
    """Error controlado del motor generador con código HTTP y detalle estructurado."""

    def __init__(self, mensaje, status=422, detalles=None):
        super().__init__(mensaje)
        self.status = status
        self.detalles = detalles or []


# --------------------------------------------------------------------------- Utilidades de campaña y texto

def _orden_camp(c):
    m = CAMP_RE.match(str(c or "").strip())
    if not m:
        return None
    y1, y2 = int(m.group(1)), int(m.group(2))
    if y2 != (y1 + 1) % 100:
        return None
    return y1


def _camp_desde_ord(y1):
    return f"{y1:02d}/{(y1 + 1) % 100:02d}"


def _rango_campanias(desde, hasta):
    o1 = _orden_camp(desde)
    o2 = _orden_camp(hasta)
    if o1 is None or o2 is None:
        raise GeneradorError(f"Rango de campañas inválido: {desde!r}..{hasta!r}. Usa formato 'YY/YY'.", 400)
    if o2 < o1:
        raise GeneradorError(f"La campaña final ({hasta}) no puede ser anterior a la inicial ({desde}).", 400)
    if o2 - o1 > 25:
        raise GeneradorError("El horizonte máximo permitido es de 25 campañas.", 400)
    return [_camp_desde_ord(y) for y in range(o1, o2 + 1)]


def _norm_cond(raw):
    s = fa._str(raw)
    low = fa._norm_clave(s)
    if low.startswith("org"):
        return "Orgánico"
    if low.startswith("conv"):
        return "Convencional"
    return s


def _float_pos(v, nombre, permitir_cero=False, permitir_none=False):
    if v is None or v == "":
        if permitir_none:
            return None
        raise GeneradorError(f"Falta {nombre}.", 422)
    if isinstance(v, bool):
        raise GeneradorError(f"{nombre} no puede ser booleano.", 422)
    try:
        fv = float(v)
    except (TypeError, ValueError):
        raise GeneradorError(f"{nombre} inválido: {v!r}.", 422)
    if not math.isfinite(fv):
        raise GeneradorError(f"{nombre} debe ser finito.", 422)
    if fv < 0 or (not permitir_cero and fv <= 0):
        raise GeneradorError(f"{nombre} debe ser {'>= 0' if permitir_cero else '> 0'} (recibido {fv}).", 422)
    return fv


def _edad_desde_fecha_siembra(fecha_siembra, campania):
    """Calcula edad agronómica (Año 1, 2, 3...) de una siembra respecto al inicio de campaña (1 de mayo)."""
    fs = fa._fecha_iso(fecha_siembra)
    ord_c = _orden_camp(campania)
    if not fs or ord_c is None or len(fs) < 7:
        return None
    m = re.match(r"^(\d{4})-(\d{2})", fs)
    if not m:
        return None
    anio_s, mes_s = int(m.group(1)), int(m.group(2))
    anio_camp = 2000 + ord_c
    # Una siembra de may..dic del año X entra como Año 1 en la campaña (X+1)/(X+2);
    # una siembra de ene..abr del año X entra como Año 1 en la campaña X/(X+1).
    anio_primera = anio_s + 1 if mes_s >= 5 else anio_s
    edad = anio_camp - anio_primera + 1
    return edad if edad >= 1 else 0


def _clave_bloque(fundo, modulo, variedad, condicion, cohorte=""):
    partes = [
        fa._str(fundo),
        fa._str(modulo),
        fa._str(variedad),
        _norm_cond(condicion),
    ]
    if fa._str(cohorte):
        partes.append(fa._str(cohorte))
    return "|".join(partes)


def _clave_modulo(fundo, modulo):
    return (fa._norm_clave(fundo), fa._norm_clave(modulo))


# --------------------------------------------------------------------------- Biblioteca de curvas 53 semanas

def construir_biblioteca_curvas(base_filas, base_semanas):
    """Construye curvas semanales normalizadas (suma = 1.0) en cascada desde el corte base:
    1) bloque exacto (fundo, modulo, variedad, condicion)
    2) (variedad, condicion, fundo)
    3) (variedad, condicion)
    4) (variedad)
    5) (fundo)
    6) global
    """
    sem_por_fid = collections.defaultdict(list)
    for s in base_semanas or []:
        t = float(s.get("toneladas") or 0.0)
        if t > 1e-9:
            sem_por_fid[int(s["fila_id"])].append((int(s["orden_sem"]), t))

    acum = {
        "bloque": collections.defaultdict(lambda: collections.defaultdict(float)),
        "vcf": collections.defaultdict(lambda: collections.defaultdict(float)),
        "vc": collections.defaultdict(lambda: collections.defaultdict(float)),
        "v": collections.defaultdict(lambda: collections.defaultdict(float)),
        "f": collections.defaultdict(lambda: collections.defaultdict(float)),
        "global": collections.defaultdict(float),
    }
    podas_por_clave = collections.defaultdict(list)

    for f in base_filas or []:
        if f.get("version") != "OPERACIONES":
            continue
        sems = sem_por_fid.get(int(f["fila_id"]))
        if not sems:
            continue
        fn = fa._norm_clave(f.get("fundo"))
        mn = fa._norm_clave(f.get("modulo"))
        vn = fa._norm_clave(f.get("variedad"))
        cn = fa._norm_clave(_norm_cond(f.get("condicion")))
        poda = f.get("poda")
        if poda is not None:
            podas_por_clave[(vn, cn, fn)].append(int(poda))
            podas_por_clave[(vn, cn)].append(int(poda))

        for ord_s, t in sems:
            acum["bloque"][(fn, mn, vn, cn)][ord_s] += t
            acum["vcf"][(vn, cn, fn)][ord_s] += t
            acum["vc"][(vn, cn)][ord_s] += t
            acum["v"][vn][ord_s] += t
            acum["f"][fn][ord_s] += t
            acum["global"][ord_s] += t

    def _norm_curva(d):
        tot = sum(d.values())
        if tot <= 1e-9:
            return None
        return [(ord_s, v / tot) for ord_s, v in sorted(d.items()) if v > 1e-12]

    lib = {
        "bloque": {k: _norm_curva(v) for k, v in acum["bloque"].items() if _norm_curva(v)},
        "vcf": {k: _norm_curva(v) for k, v in acum["vcf"].items() if _norm_curva(v)},
        "vc": {k: _norm_curva(v) for k, v in acum["vc"].items() if _norm_curva(v)},
        "v": {k: _norm_curva(v) for k, v in acum["v"].items() if _norm_curva(v)},
        "f": {k: _norm_curva(v) for k, v in acum["f"].items() if _norm_curva(v)},
        "global": _norm_curva(acum["global"]) or [(24, 1.0)],
        "poda_mediana": {
            k: sorted(vals)[len(vals) // 2] for k, vals in podas_por_clave.items() if vals
        },
    }
    return lib


def _resolver_curva(lib, fundo, modulo, variedad, condicion, poda_sem=None):
    fn = fa._norm_clave(fundo)
    mn = fa._norm_clave(modulo)
    vn = fa._norm_clave(variedad)
    cn = fa._norm_clave(_norm_cond(condicion))

    curva = (
        lib["bloque"].get((fn, mn, vn, cn))
        or lib["vcf"].get((vn, cn, fn))
        or lib["vc"].get((vn, cn))
        or lib["v"].get(vn)
        or lib["f"].get(fn)
        or lib["global"]
    )
    # Desplazamiento opcional por poda solo cuando no es curva de bloque exacto
    if poda_sem is not None and (fn, mn, vn, cn) not in lib["bloque"]:
        poda_ref = lib["poda_mediana"].get((vn, cn, fn)) or lib["poda_mediana"].get((vn, cn))
        if poda_ref is not None:
            delta = int(poda_sem) - int(poda_ref)
            if delta != 0 and abs(delta) <= 20:
                shifted = collections.defaultdict(float)
                for ord_s, pct in curva:
                    nuevo_ord = max(1, min(53, ord_s + delta))
                    shifted[nuevo_ord] += pct
                tot = sum(shifted.values())
                if tot > 1e-9:
                    return [(o, v / tot) for o, v in sorted(shifted.items())]
    return curva


# --------------------------------------------------------------------------- Resolución de Hoja4 (kg/plt, plantas/ha, ENOS)

def _construir_mapa_param_full(param_enos):
    """Mapa completo (variedad_norm, edad) -> registro Hoja4 (plantas_ha, kg_plt_conv/org, ENOS)."""
    out = {}
    for p in param_enos or []:
        k = (fa._norm_clave(p.get("variedad")), int(p.get("edad_campania") or 3))
        out[k] = p
    return out


def _resolver_param_full(param_full, fundo, variedad, edad, vars_mix):
    ed = min(max(int(edad or 3), 1), 3)
    vn = fa._norm_clave(variedad)
    fn = fa._norm_clave(fundo)
    if vn and fn:
        hit = param_full.get((f"{vn} / {fn}", ed))
        if hit:
            return hit, "fundo"
    if vn:
        hit = param_full.get((vn, ed))
        if hit:
            return hit, "exacto"
    if vars_mix and vn in vars_mix:
        hit = param_full.get(("mix de variedades", ed))
        if hit:
            return hit, "mix_variedades"
    hit = param_full.get(("nueva variedad", ed))
    if hit:
        return hit, "nueva_variedad"
    return None, None


def _factor_enos_desde_param(param_row, fase_enos):
    if not param_row or not fase_enos:
        return 1.0
    col_map = {
        "Neutro": "f_neutro",
        "Niño Moderado": "f_nino_mod",
        "Niño Fuerte": "f_nino_fuerte",
        "Niño Muy Fuerte": "f_nino_muy_fuerte",
        "Niña Fuerte": "f_nina_fuerte",
        "Niña Muy Fuerte": "f_nina_muy_fuerte",
    }
    col = col_map.get(fase_enos)
    if not col:
        return 1.0
    val = param_row.get(col)
    if val is None and col == "f_nina_muy_fuerte":
        val = param_row.get("f_nina_fuerte")
    return float(val) if val is not None else 1.0


# --------------------------------------------------------------------------- Motor Principal + 7 Guardrails

def generar_proyeccion(plan, base_filas, base_semanas, param_enos, permitir_campania_operativa=False):
    """Genera `(new_filas, new_semanas, diagnostico)` para campañas futuras aplicando los 7 guardrails.

    No muta `base_filas` ni `base_semanas`. Devuelve únicamente filas `OPERACIONES` del rango
    `desde_campania..hasta_campania` listas para `_merge_selectivo` en `forecast_cortes.py`.
    """
    if not isinstance(plan, dict):
        raise GeneradorError("El plan catastral debe ser un objeto JSON.", 400)

    camp_ancla = fa._str(plan.get("campania_ancla") or "27/28")
    desde = fa._str(plan.get("desde_campania") or "28/29")
    hasta = fa._str(plan.get("hasta_campania") or "39/40")
    incluir_propuestos = bool(plan.get("incluir_propuestos", False))
    enos_ov = plan.get("enos_por_campania") or {}
    if not isinstance(enos_ov, dict):
        raise GeneradorError("enos_por_campania debe ser un diccionario.", 400)

    ord_ancla = _orden_camp(camp_ancla)
    if ord_ancla is None:
        raise GeneradorError(f"campania_ancla inválida: {camp_ancla!r}.", 400)

    camps_gen = _rango_campanias(desde, hasta)
    ord_desde = _orden_camp(desde)
    if ord_desde <= ord_ancla:
        raise GeneradorError(
            f"Guardrail G2: desde_campania ({desde}) debe ser posterior a la campaña ancla ({camp_ancla}).",
            422,
        )

    # Guardrail G2: detectar campañas bloqueadas ('Fuerte · Base castigada') y campañas protegidas (25/26, 26/27, 27/28)
    enos_base_por_camp = {}
    camps_bloqueadas = set()
    for f in base_filas or []:
        if f.get("version") != "OPERACIONES":
            continue
        c = f.get("campania")
        fe = f.get("fase_enos") or ""
        if c and fe and c not in enos_base_por_camp:
            enos_base_por_camp[c] = fe
        if c and fa.es_fase_bloqueada(fe):
            camps_bloqueadas.add(c)

    for c in camps_gen:
        if c in camps_bloqueadas:
            raise GeneradorError(
                f"Guardrail G2: la campaña {c} está bloqueada ('Fuerte · Base castigada') y no puede regenerarse desde catastro.",
                422,
            )
        oc = _orden_camp(c)
        if oc <= 26:
            raise GeneradorError(
                f"Guardrail G2: la campaña {c} es histórica o vigente cerrada y está protegida contra sobreescritura.",
                422,
            )
        if oc == 27 and not permitir_campania_operativa:
            raise GeneradorError(
                "Guardrail G2: la campaña 27/28 tiene presupuesto operativo vigente. Inicia en 28/29 o envía permitir_campania_operativa=true explícitamente.",
                422,
            )

    raw_catastro = plan.get("catastro") or []
    raw_eventos = plan.get("eventos") or []
    if not isinstance(raw_catastro, list) or not raw_catastro:
        raise GeneradorError("El plan debe incluir al menos un bloque en 'catastro'.", 422)
    if not isinstance(raw_eventos, list):
        raise GeneradorError("'eventos' debe ser una lista.", 400)

    param_full = _construir_mapa_param_full(fa.asegurar_mix_variedades(param_enos))
    vars_mix = fa.variedades_mix_actual_anteriores(base_filas)
    curva_lib = construir_biblioteca_curvas(base_filas, base_semanas)

    # Cargar estado inicial de bloques vivos (Guardrail G5: filtrar 'propuesto' si incluir_propuestos=False)
    bloques_activos = {}  # bloque_id -> dict mutable
    techo_modulo = {}     # (fundo_norm, mod_norm) -> max ha físico aprobado
    bloques_sin_edad = []

    for idx, b in enumerate(raw_catastro, start=1):
        if not isinstance(b, dict):
            raise GeneradorError(f"Bloque #{idx} inválido.", 422)
        estado = fa._str(b.get("estado") or "aprobado").lower()
        if estado not in ESTADOS_BLOQUE:
            raise GeneradorError(f"Estado inválido en bloque #{idx}: {estado!r}.", 422)
        if estado == "propuesto" and not incluir_propuestos:
            continue

        fundo = fa._str(b.get("fundo"))
        modulo = fa._str(b.get("modulo"))
        variedad = fa._str(b.get("variedad"))
        condicion = _norm_cond(b.get("condicion"))
        if not fundo or not modulo or not variedad or condicion not in CONDICIONES_VALIDAS:
            raise GeneradorError(
                f"Bloque #{idx} incompleto (fundo/módulo/variedad/condición obligatorios).", 422
            )
        ha = _float_pos(b.get("ha"), f"ha de bloque {fundo} {modulo} {variedad}", permitir_cero=False)
        pl_ha = _float_pos(b.get("plantas_ha"), f"plantas_ha de {fundo} {modulo}", permitir_none=True)
        kg_prop = _float_pos(b.get("kg_plt_neutro_propio"), f"kg_plt_neutro_propio de {fundo} {modulo}", permitir_cero=True, permitir_none=True)
        bid = fa._str(b.get("bloque_id")) or _clave_bloque(fundo, modulo, variedad, condicion)
        if bid in bloques_activos:
            raise GeneradorError(f"Guardrail G1: bloque_id duplicado en catastro: {bid!r}.", 422)

        fs = fa._fecha_iso(b.get("fecha_siembra"))
        nc_base = fa._int(b.get("num_campania_base"))
        if nc_base is None and fs:
            nc_base = _edad_desde_fecha_siembra(fs, camp_ancla)
        if nc_base is None:
            bloques_sin_edad.append(bid)

        bloques_activos[bid] = {
            "bloque_id": bid,
            "fundo": fundo,
            "modulo": modulo,
            "variedad": variedad,
            "condicion": condicion,
            "licenciatario_std": fa._str(b.get("licenciatario_std")) or "LIBRE",
            "ha": ha,
            "plantas_ha": pl_ha,
            "fecha_siembra": fs,
            "edad_en_ancla": nc_base,
            "ancla_ord": ord_ancla,
            "kg_plt_neutro_propio": kg_prop,
            "usar_kg_propio": bool(b.get("usar_kg_propio", False)),
            "poda_sem": fa._int(b.get("poda_sem")),
            "barbecho_hasta_ord": -1,
            "activo": True,
            "es_nuevo": False,
        }
        mk = _clave_modulo(fundo, modulo)
        techo_modulo[mk] = techo_modulo.get(mk, 0.0) + ha
        if b.get("ha_techo_modulo") is not None:
            techo_modulo[mk] = max(techo_modulo[mk], float(b["ha_techo_modulo"]))

    # Indexar y validar eventos (Guardrail G7: línea de tiempo consistente)
    eventos_por_camp = collections.defaultdict(list)
    ev_vistos_retiro = set()
    eventos_ignorados_propuestos = 0
    eventos_aplicados = 0
    for idx, ev in enumerate(raw_eventos, start=1):
        if not isinstance(ev, dict):
            raise GeneradorError(f"Evento #{idx} inválido.", 422)
        estado = fa._str(ev.get("estado") or "aprobado").lower()
        if estado not in ESTADOS_BLOQUE:
            raise GeneradorError(f"Estado inválido en evento #{idx}: {estado!r}.", 422)
        if estado == "propuesto" and not incluir_propuestos:
            eventos_ignorados_propuestos += 1
            continue

        tipo = fa._str(ev.get("tipo")).upper()
        if tipo not in TIPOS_EVENTO:
            raise GeneradorError(f"Guardrail G7: tipo de evento inválido #{idx}: {tipo!r}.", 422)
        c_ev = fa._str(ev.get("campania"))
        oc_ev = _orden_camp(c_ev)
        if oc_ev is None or oc_ev < ord_desde or oc_ev > _orden_camp(hasta):
            raise GeneradorError(
                f"Guardrail G7: evento #{idx} ({tipo}) en campaña {c_ev!r} está fuera del horizonte {desde}..{hasta}.",
                422,
            )
        if tipo == "RETIRO":
            bo = fa._str(ev.get("bloque_origen"))
            if not bo:
                raise GeneradorError(f"Guardrail G7: evento RETIRO #{idx} requiere bloque_origen.", 422)
            if bo in ev_vistos_retiro:
                raise GeneradorError(f"Guardrail G7: evento RETIRO duplicado sobre el bloque {bo!r}.", 422)
            ev_vistos_retiro.add(bo)
        eventos_por_camp[c_ev].append(ev)
        eventos_aplicados += 1

    # Guardrail G3: si un bloque sin edad sobrevive al horizonte (no es retirado antes), abortar 422
    retirados_en_primera = {
        fa._str(ev.get("bloque_origen"))
        for ev in eventos_por_camp.get(desde, [])
        if fa._str(ev.get("tipo")).upper() == "RETIRO"
    }
    sin_edad_vivos = [b for b in bloques_sin_edad if b not in retirados_en_primera]
    if sin_edad_vivos:
        raise GeneradorError(
            f"Guardrail G3: {len(sin_edad_vivos)} bloque(s) carecen de fecha_siembra y num_campania_base (cero fallback silencioso a Año 3).",
            422,
            detalles=sin_edad_vivos[:20],
        )

    # Orden determinista de eventos dentro de una misma campaña: RETIRO -> RECAMBIO -> CAMBIO_CONDICION -> BARBECHO -> EXPANSION
    orden_tipo = {"RETIRO": 1, "RECAMBIO": 2, "CAMBIO_CONDICION": 3, "BARBECHO": 4, "EXPANSION": 5}

    new_filas = []
    new_semanas = []
    fid = 0
    errores_g4 = []
    advertencias_wl = []
    wl_por_camp = collections.defaultdict(float)
    for f in base_filas or []:
        if f.get("version") == "COMERCIAL":
            wl_por_camp[f["campania"]] += float(f.get("toneladas") or 0.0)

    for camp in camps_gen:
        oc = _orden_camp(camp)
        anio = oc
        fase_enos = fa.normalizar_enos(enos_ov.get(camp) or enos_base_por_camp.get(camp) or "Neutro")

        # 1) Aplicar eventos de la campaña
        evs = sorted(eventos_por_camp.get(camp, []), key=lambda x: orden_tipo.get(fa._str(x.get("tipo")).upper(), 9))
        for ev in evs:
            tipo = fa._str(ev.get("tipo")).upper()
            if tipo == "RETIRO":
                bo = fa._str(ev.get("bloque_origen"))
                blk = bloques_activos.get(bo)
                if not blk or not blk["activo"]:
                    raise GeneradorError(f"Guardrail G7: RETIRO en {camp} sobre bloque inexistente o ya retirado ({bo!r}).", 422)
                ha_ret = _float_pos(ev.get("ha"), f"ha de RETIRO {bo}", permitir_none=True)
                if ha_ret is None or ha_ret >= blk["ha"] - 1e-4:
                    blk["ha"] = 0.0
                    blk["activo"] = False
                else:
                    blk["ha"] = round(blk["ha"] - ha_ret, 8)

            elif tipo == "BARBECHO":
                bo = fa._str(ev.get("bloque_origen"))
                blk = bloques_activos.get(bo)
                if not blk or not blk["activo"]:
                    raise GeneradorError(f"Guardrail G7: BARBECHO en {camp} sobre bloque inactivo ({bo!r}).", 422)
                n_barb = max(1, min(3, fa._int(ev.get("barbecho_campanias")) or 1))
                blk["barbecho_hasta_ord"] = oc + n_barb - 1

            elif tipo == "CAMBIO_CONDICION":
                bo = fa._str(ev.get("bloque_origen"))
                blk = bloques_activos.get(bo)
                if not blk or not blk["activo"]:
                    raise GeneradorError(f"Guardrail G7: CAMBIO_CONDICION en {camp} sobre bloque inactivo ({bo!r}).", 422)
                nueva_cond = _norm_cond(ev.get("condicion"))
                if nueva_cond not in CONDICIONES_VALIDAS:
                    raise GeneradorError(f"Condición inválida en CAMBIO_CONDICION: {nueva_cond!r}.", 422)
                blk["condicion"] = nueva_cond
                if ev.get("kg_plt_override") is not None:
                    blk["kg_plt_neutro_propio"] = _float_pos(ev.get("kg_plt_override"), "kg_plt_override", permitir_cero=True)
                    blk["usar_kg_propio"] = True

            elif tipo == "RECAMBIO":
                bo = fa._str(ev.get("bloque_origen"))
                blk = bloques_activos.get(bo)
                if not blk or not blk["activo"]:
                    raise GeneradorError(f"Guardrail G7: RECAMBIO en {camp} sobre bloque inactivo ({bo!r}).", 422)
                ha_rec = _float_pos(ev.get("ha"), f"ha de RECAMBIO {bo}", permitir_none=True)
                if ha_rec is None:
                    ha_rec = blk["ha"]
                if ha_rec > blk["ha"] + TOL_HA:
                    raise GeneradorError(
                        f"Guardrail G1: RECAMBIO en {camp} intenta reemplazar {ha_rec:.2f} ha pero {bo} solo tiene {blk['ha']:.2f} ha activas.",
                        422,
                    )
                restante = blk["ha"] - ha_rec
                if restante <= 1e-4:
                    blk["ha"] = 0.0
                    blk["activo"] = False
                else:
                    blk["ha"] = round(restante, 8)

                var_dest = fa._str(ev.get("variedad"))
                cond_dest = _norm_cond(ev.get("condicion") or blk["condicion"])
                if not var_dest or cond_dest not in CONDICIONES_VALIDAS:
                    raise GeneradorError(f"RECAMBIO en {camp} requiere variedad y condición destino válidas.", 422)
                n_barb = max(0, min(2, fa._int(ev.get("barbecho_campanias")) or 0))
                cohorte = f"rec_{camp}"
                new_bid = _clave_bloque(blk["fundo"], blk["modulo"], var_dest, cond_dest, cohorte=cohorte)
                while new_bid in bloques_activos:
                    new_bid += "_x"
                bloques_activos[new_bid] = {
                    "bloque_id": new_bid,
                    "fundo": blk["fundo"],
                    "modulo": blk["modulo"],
                    "variedad": var_dest,
                    "condicion": cond_dest,
                    "licenciatario_std": fa._str(ev.get("licenciatario_std")) or blk["licenciatario_std"],
                    "ha": round(ha_rec, 8),
                    "plantas_ha": _float_pos(ev.get("plantas_ha"), "plantas_ha recambio", permitir_none=True),
                    "fecha_siembra": fa._fecha_iso(ev.get("fecha_siembra")) or f"{2000 + oc - 1 + n_barb}-11-01",
                    "edad_en_ancla": 1,
                    "ancla_ord": oc + n_barb,
                    "kg_plt_neutro_propio": _float_pos(ev.get("kg_plt_override"), "kg_plt_override", permitir_cero=True, permitir_none=True),
                    "usar_kg_propio": ev.get("kg_plt_override") is not None,
                    "poda_sem": fa._int(ev.get("poda_sem")) if ev.get("poda_sem") is not None else blk["poda_sem"],
                    "barbecho_hasta_ord": (oc + n_barb - 1) if n_barb > 0 else -1,
                    "activo": True,
                    "es_nuevo": True,
                }

            elif tipo == "EXPANSION":
                fundo = fa._str(ev.get("fundo"))
                modulo = fa._str(ev.get("modulo"))
                variedad = fa._str(ev.get("variedad"))
                condicion = _norm_cond(ev.get("condicion"))
                if not fundo or not modulo or not variedad or condicion not in CONDICIONES_VALIDAS:
                    raise GeneradorError(f"EXPANSION en {camp} requiere fundo, módulo, variedad y condición válidos.", 422)
                ha_new = _float_pos(ev.get("ha"), f"ha de EXPANSION {fundo} {modulo}")
                fs_ev = fa._fecha_iso(ev.get("fecha_siembra"))
                ed_ini = fa._int(ev.get("edad_inicial"))
                if ed_ini is None:
                    ed_ini = _edad_desde_fecha_siembra(fs_ev, camp) if fs_ev else 1
                if ed_ini is None or ed_ini < 1:
                    ed_ini = 1
                cohorte = f"exp_{camp}"
                new_bid = _clave_bloque(fundo, modulo, variedad, condicion, cohorte=cohorte)
                while new_bid in bloques_activos:
                    new_bid += "_x"
                bloques_activos[new_bid] = {
                    "bloque_id": new_bid,
                    "fundo": fundo,
                    "modulo": modulo,
                    "variedad": variedad,
                    "condicion": condicion,
                    "licenciatario_std": fa._str(ev.get("licenciatario_std")) or "LIBRE",
                    "ha": round(ha_new, 8),
                    "plantas_ha": _float_pos(ev.get("plantas_ha"), "plantas_ha expansion", permitir_none=True),
                    "fecha_siembra": fs_ev or f"{2000 + oc - 1}-11-01",
                    "edad_en_ancla": ed_ini,
                    "ancla_ord": oc,
                    "kg_plt_neutro_propio": _float_pos(ev.get("kg_plt_override"), "kg_plt_override", permitir_cero=True, permitir_none=True),
                    "usar_kg_propio": ev.get("kg_plt_override") is not None,
                    "poda_sem": fa._int(ev.get("poda_sem")),
                    "barbecho_hasta_ord": -1,
                    "activo": True,
                    "es_nuevo": True,
                }
                mk = _clave_modulo(fundo, modulo)
                techo_modulo[mk] = techo_modulo.get(mk, 0.0) + ha_new

        # Guardrail G1: invariante de superficie física por módulo en la campaña
        ha_por_mod = collections.defaultdict(float)
        for blk in bloques_activos.values():
            if blk["activo"] and blk["ha"] > 1e-6:
                ha_por_mod[_clave_modulo(blk["fundo"], blk["modulo"])] += blk["ha"]
        for mk, suma_ha in ha_por_mod.items():
            techo = techo_modulo.get(mk, 0.0)
            if suma_ha > techo + TOL_HA:
                raise GeneradorError(
                    f"Guardrail G1: en {camp} el módulo {mk[0]} {mk[1]} suma {suma_ha:.2f} ha y excede su techo físico ({techo:.2f} ha).",
                    422,
                )

        # 2) Calcular filas y semanas para cada bloque vivo
        oferta_camp_t = 0.0
        for blk in sorted(
            bloques_activos.values(),
            key=lambda x: (x["fundo"], x["condicion"], x["modulo"], x["variedad"], x["bloque_id"]),
        ):
            if not blk["activo"] or blk["ha"] <= 1e-6:
                continue
            en_barbecho = oc <= blk["barbecho_hasta_ord"]
            edad = blk["edad_en_ancla"] + (oc - blk["ancla_ord"])
            if edad < 1:
                en_barbecho = True
                edad = 1
            edad_h4 = min(max(edad, 1), 3)

            param_row, origen_h4 = _resolver_param_full(
                param_full, blk["fundo"], blk["variedad"], edad_h4, vars_mix
            )
            es_org = blk["condicion"] == "Orgánico"

            # Densidad: bloque existente conserva su plantas_ha; nuevo/recambio usa Hoja4
            pl_ha = blk["plantas_ha"]
            if pl_ha is None and param_row and param_row.get("plantas_ha"):
                pl_ha = float(param_row["plantas_ha"])
            if pl_ha is None or pl_ha <= 0:
                errores_g4.append(f"{camp} · {blk['bloque_id']}: sin plantas/ha (ni en bloque ni en Hoja4)")
                continue

            # kg/planta neutro: cascada (1) override/propio forzado -> (2) Hoja4 Q:AB -> (3) propio del catastro
            kg_h4 = None
            if param_row:
                kg_h4 = param_row.get("kg_plt_org") if es_org else param_row.get("kg_plt_conv")
                if kg_h4 is None:
                    kg_h4 = param_row.get("kg_plt_conv") if es_org else param_row.get("kg_plt_org")

            if blk["usar_kg_propio"] and blk["kg_plt_neutro_propio"] is not None:
                kg_base = float(blk["kg_plt_neutro_propio"])
            elif kg_h4 is not None:
                kg_base = float(kg_h4)
            elif blk["kg_plt_neutro_propio"] is not None:
                kg_base = float(blk["kg_plt_neutro_propio"])
            else:
                errores_g4.append(
                    f"{camp} · {blk['bloque_id']} (Año {edad_h4}): sin kg/planta base en Hoja4 ni en catastro"
                )
                continue

            impacto = _factor_enos_desde_param(param_row, fase_enos)
            ha = float(blk["ha"])
            plantas = ha * pl_ha

            if en_barbecho:
                kg_aj = 0.0
                ton = 0.0
                t_ha = 0.0
            else:
                kg_aj = kg_base * impacto
                ton = (kg_aj * plantas) / 1000.0
                t_ha = ton / ha if ha > 0 else 0.0

            fid += 1
            acum_sem = 0.0
            if ton > 1e-9:
                curva = _resolver_curva(
                    curva_lib, blk["fundo"], blk["modulo"], blk["variedad"], blk["condicion"], blk["poda_sem"]
                )
                for ord_s, pct in curva:
                    sv = round(ton * pct, 8)
                    if sv > 1e-9:
                        sn_std, lbl_std = fa.SEMANA_POR_ORDEN.get(ord_s, (ord_s, f"Sem {ord_s}"))
                        new_semanas.append({
                            "fila_id": fid,
                            "orden_sem": ord_s,
                            "semana_num": sn_std,
                            "semana_etiqueta": lbl_std,
                            "toneladas": sv,
                        })
                        acum_sem += sv

            # Guardrail G7: tolerancia estricta semanal vs anual
            if ton > 0.1 and abs(acum_sem - ton) > max(0.05, ton * 0.002):
                raise GeneradorError(
                    f"Guardrail G7: desfase semanal ({acum_sem:.2f} t) vs anual ({ton:.2f} t) en {camp} {blk['bloque_id']}.",
                    422,
                )

            oferta_camp_t += ton
            new_filas.append({
                "fila_id": fid,
                "excel_row": 0,
                "anio": anio,
                "campania": camp,
                "campania_raw": f"Camp. {camp}",
                "fundo": blk["fundo"],
                "opcion": "",
                "modulo": blk["modulo"],
                "variedad": blk["variedad"],
                "condicion": blk["condicion"],
                "version": "OPERACIONES",
                "licenciatario": blk["licenciatario_std"],
                "licenciatario_std": blk["licenciatario_std"],
                "ha": round(ha, 8),
                "kg_planta": round(kg_base, 8),
                "fase_enos": fase_enos,
                "impacto": round(impacto, 8),
                "kg_planta_ajustado": round(kg_aj, 8),
                "plantas": round(plantas, 6),
                "toneladas": round(ton, 8),
                "t_ha": round(t_ha, 8),
                "poda": blk["poda_sem"],
                "instalacion": None,
                "transicion": None,
                "inicio_cosecha": None,
                "fin_cosecha": None,
                "acumulado": round(acum_sem, 8),
                "validacion_ok": 1,
                "plantas_ha": round(pl_ha, 6),
                "num_campania": edad,
                "fecha_siembra": blk["fecha_siembra"],
            })

        # Guardrail G6: informar brecha contra Wish List (COMERCIAL no se muta)
        wl_t = wl_por_camp.get(camp, 0.0)
        if wl_t > 0:
            advertencias_wl.append({
                "campania": camp,
                "oferta_generada_t": round(oferta_camp_t, 4),
                "wish_list_t": round(wl_t, 4),
                "brecha_t": round(oferta_camp_t - wl_t, 4),
            })

    if errores_g4:
        raise GeneradorError(
            f"Guardrail G4: {len(errores_g4)} bloque(s) sin densidad o kg/planta base.",
            422,
            detalles=errores_g4[:20],
        )

    diag = {
        "campanias_generadas": camps_gen,
        "total_filas": len(new_filas),
        "total_semanas": len(new_semanas),
        "eventos_aplicados": eventos_aplicados,
        "eventos_ignorados_propuestos": eventos_ignorados_propuestos,
        "brecha_wish_list": advertencias_wl,
    }
    return new_filas, new_semanas, diag


# --------------------------------------------------------------------------- Extractor Automático + Modo Espejo (Backtest)

def extraer_plan_espejo_desde_corte(base_filas, campania_ancla="27/28", hasta_campania="39/40"):
    """Auto-inicializa un plan catastral + eventos inferidos año-a-año a partir del corte activo (`BD_ARA`).
    Cero digitación manual: detecta EXPANSION, RECAMBIO, CAMBIO_CONDICION y RETIRO.
    """
    ord_ancla = _orden_camp(campania_ancla)
    ord_hasta = _orden_camp(hasta_campania)
    if ord_ancla is None or ord_hasta is None or ord_hasta <= ord_ancla:
        raise GeneradorError("Rango inválido para extracción de plan espejo.", 400)

    ops = [f for f in (base_filas or []) if f.get("version") == "OPERACIONES"]
    por_camp = collections.defaultdict(list)
    kg_neutro_por_bloque = {}
    edad_ref_por_bloque = {}

    for f in ops:
        c = f["campania"]
        por_camp[c].append(f)
        k = (fa._norm_clave(f["fundo"]), fa._norm_clave(f["modulo"]), fa._norm_clave(f["variedad"]), fa._norm_clave(_norm_cond(f["condicion"])))
        # Guardar kg_planta neutro de campaña no bloqueada
        if not fa.es_fase_bloqueada(f.get("fase_enos")) and f.get("kg_planta") is not None:
            oc = _orden_camp(c)
            prev = kg_neutro_por_bloque.get(k)
            if prev is None or (oc is not None and abs(oc - ord_ancla) < abs(prev[0] - ord_ancla)):
                kg_neutro_por_bloque[k] = (oc or 0, float(f["kg_planta"]))
        if f.get("num_campania") is not None:
            oc = _orden_camp(c)
            if oc is not None and k not in edad_ref_por_bloque:
                edad_ref_por_bloque[k] = (oc, int(f["num_campania"]))

    # Agrupar por campaña en clave natural (fundo, modulo, variedad, condicion)
    def _agrupar_camp(filas_c):
        g = {}
        for f in filas_c:
            cond = _norm_cond(f["condicion"])
            bid = _clave_bloque(f["fundo"], f["modulo"], f["variedad"], cond)
            cur = g.get(bid)
            if cur is None:
                g[bid] = dict(f, condicion=cond, bloque_id=bid)
            else:
                ha_tot = float(cur["ha"]) + float(f["ha"])
                pl_tot = float(cur.get("plantas") or 0) + float(f.get("plantas") or 0)
                cur["ha"] = ha_tot
                cur["plantas"] = pl_tot
                cur["plantas_ha"] = (pl_tot / ha_tot) if ha_tot > 0 and pl_tot > 0 else cur.get("plantas_ha")
                cur["toneladas"] = float(cur["toneladas"]) + float(f["toneladas"])
        return g

    ancla_map = _agrupar_camp(por_camp.get(campania_ancla, []))
    if not ancla_map:
        raise GeneradorError(f"No hay filas OPERACIONES en la campaña ancla {campania_ancla}.", 422)

    catastro = []
    for bid, f in sorted(ancla_map.items()):
        kn = (fa._norm_clave(f["fundo"]), fa._norm_clave(f["modulo"]), fa._norm_clave(f["variedad"]), fa._norm_clave(f["condicion"]))
        nc = f.get("num_campania")
        if nc is None and kn in edad_ref_por_bloque:
            oc_ref, nc_ref = edad_ref_por_bloque[kn]
            nc = max(1, nc_ref + (ord_ancla - oc_ref))
        if nc is None and f.get("fecha_siembra"):
            nc = _edad_desde_fecha_siembra(f["fecha_siembra"], campania_ancla)
        if nc is None:
            nc = 3  # Solo para inferencia espejo de bloques históricos de 25/26 sin dato en Excel
        kg_neutro = kg_neutro_por_bloque[kn][1] if kn in kg_neutro_por_bloque else f.get("kg_planta")
        catastro.append({
            "bloque_id": bid,
            "fundo": f["fundo"],
            "modulo": f["modulo"],
            "variedad": f["variedad"],
            "condicion": f["condicion"],
            "licenciatario_std": f.get("licenciatario_std") or f.get("licenciatario") or "LIBRE",
            "ha": round(float(f["ha"]), 6),
            "plantas_ha": round(float(f["plantas_ha"]), 4) if f.get("plantas_ha") else None,
            "fecha_siembra": f.get("fecha_siembra") or "",
            "num_campania_base": int(nc),
            "kg_plt_neutro_propio": round(float(kg_neutro), 6) if kg_neutro is not None else None,
            "poda_sem": f.get("poda"),
            "estado": "aprobado",
        })

    # Inferir eventos año a año comparando prev_map vs cur_map
    eventos = []
    ev_seq = 0
    prev_estado = {b["bloque_id"]: dict(b) for b in catastro}  # bloque_id real en el motor -> estado
    # Mapa de clave lógica (fundo, mod, var, cond) -> bloque_id activo actual en el motor
    log_a_bid = {b["bloque_id"]: b["bloque_id"] for b in catastro}

    for oc in range(ord_ancla + 1, ord_hasta + 1):
        camp = _camp_desde_ord(oc)
        cur_map = _agrupar_camp(por_camp.get(camp, []))
        prev_keys = set(log_a_bid.keys())
        cur_keys = set(cur_map.keys())

        salientes = sorted(prev_keys - cur_keys)
        entrantes = sorted(cur_keys - prev_keys)
        usados_sal = set()
        usados_ent = set()

        # 1) Detectar CAMBIO_CONDICION (mismo fundo, modulo, variedad; distinta condicion)
        for sk in salientes:
            sb = prev_estado[log_a_bid[sk]]
            for ek in entrantes:
                if ek in usados_ent:
                    continue
                ef = cur_map[ek]
                if (
                    fa._norm_clave(sb["fundo"]) == fa._norm_clave(ef["fundo"])
                    and fa._norm_clave(sb["modulo"]) == fa._norm_clave(ef["modulo"])
                    and fa._norm_clave(sb["variedad"]) == fa._norm_clave(ef["variedad"])
                    and abs(sb["ha"] - float(ef["ha"])) <= 0.5
                ):
                    ev_seq += 1
                    bid_real = log_a_bid.pop(sk)
                    eventos.append({
                        "evento_id": f"ev-{ev_seq:03d}",
                        "tipo": "CAMBIO_CONDICION",
                        "campania": camp,
                        "bloque_origen": bid_real,
                        "condicion": ef["condicion"],
                        "estado": "aprobado",
                        "nota": f"Inferido: {sb['condicion']} → {ef['condicion']}",
                    })
                    sb["condicion"] = ef["condicion"]
                    log_a_bid[ek] = bid_real
                    usados_sal.add(sk)
                    usados_ent.add(ek)
                    break

        # 2) Detectar RECAMBIO (mismo fundo, modulo; distinta variedad; ha compatible)
        for sk in salientes:
            if sk in usados_sal:
                continue
            sb = prev_estado[log_a_bid[sk]]
            for ek in entrantes:
                if ek in usados_ent:
                    continue
                ef = cur_map[ek]
                if (
                    fa._norm_clave(sb["fundo"]) == fa._norm_clave(ef["fundo"])
                    and fa._norm_clave(sb["modulo"]) == fa._norm_clave(ef["modulo"])
                    and float(ef["ha"]) <= sb["ha"] + TOL_HA
                ):
                    ev_seq += 1
                    bid_real = log_a_bid[sk]
                    ha_rec = round(float(ef["ha"]), 6)
                    eventos.append({
                        "evento_id": f"ev-{ev_seq:03d}",
                        "tipo": "RECAMBIO",
                        "campania": camp,
                        "bloque_origen": bid_real,
                        "variedad": ef["variedad"],
                        "condicion": ef["condicion"],
                        "licenciatario_std": ef.get("licenciatario_std") or "LIBRE",
                        "ha": ha_rec,
                        "plantas_ha": round(float(ef["plantas_ha"]), 4) if ef.get("plantas_ha") else None,
                        "fecha_siembra": ef.get("fecha_siembra") or "",
                        "barbecho_campanias": 0,
                        "poda_sem": ef.get("poda"),
                        "estado": "aprobado",
                        "nota": f"Inferido: {sb['variedad']} → {ef['variedad']}",
                    })
                    new_bid = _clave_bloque(sb["fundo"], sb["modulo"], ef["variedad"], ef["condicion"], cohorte=f"rec_{camp}")
                    while new_bid in prev_estado:
                        new_bid += "_x"
                    prev_estado[new_bid] = {
                        "bloque_id": new_bid,
                        "fundo": sb["fundo"],
                        "modulo": sb["modulo"],
                        "variedad": ef["variedad"],
                        "condicion": ef["condicion"],
                        "ha": ha_rec,
                    }
                    log_a_bid[ek] = new_bid
                    if sb["ha"] - ha_rec <= 1e-4:
                        log_a_bid.pop(sk, None)
                    else:
                        sb["ha"] = round(sb["ha"] - ha_rec, 6)
                    usados_sal.add(sk)
                    usados_ent.add(ek)
                    break

        # 3) Salientes restantes -> RETIRO
        for sk in salientes:
            if sk in usados_sal:
                continue
            ev_seq += 1
            bid_real = log_a_bid.pop(sk)
            eventos.append({
                "evento_id": f"ev-{ev_seq:03d}",
                "tipo": "RETIRO",
                "campania": camp,
                "bloque_origen": bid_real,
                "estado": "aprobado",
                "nota": "Inferido por salida en BD_ARA",
            })

        # 4) Entrantes restantes -> EXPANSION
        for ek in entrantes:
            if ek in usados_ent:
                continue
            ef = cur_map[ek]
            ev_seq += 1
            new_bid = _clave_bloque(ef["fundo"], ef["modulo"], ef["variedad"], ef["condicion"], cohorte=f"exp_{camp}")
            while new_bid in prev_estado:
                new_bid += "_x"
            ev_exp = {
                "evento_id": f"ev-{ev_seq:03d}",
                "tipo": "EXPANSION",
                "campania": camp,
                "fundo": ef["fundo"],
                "modulo": ef["modulo"],
                "variedad": ef["variedad"],
                "condicion": ef["condicion"],
                "licenciatario_std": ef.get("licenciatario_std") or "LIBRE",
                "ha": round(float(ef["ha"]), 6),
                "plantas_ha": round(float(ef["plantas_ha"]), 4) if ef.get("plantas_ha") else None,
                "fecha_siembra": ef.get("fecha_siembra") or "",
                "edad_inicial": ef.get("num_campania") or 1,
                "poda_sem": ef.get("poda"),
                "estado": "aprobado",
                "nota": "Inferido por alta en BD_ARA",
            }
            if fa._norm_clave(ef["modulo"]) == "i+d" and ef.get("kg_planta") is not None:
                ev_exp["kg_plt_override"] = round(float(ef["kg_planta"]), 6)
            eventos.append(ev_exp)
            prev_estado[new_bid] = {
                "bloque_id": new_bid,
                "fundo": ef["fundo"],
                "modulo": ef["modulo"],
                "variedad": ef["variedad"],
                "condicion": ef["condicion"],
                "ha": round(float(ef["ha"]), 6),
            }
            log_a_bid[ek] = new_bid

        # 5) Ajustes de ha en bloques existentes (ampliación o reducción parcial en el mismo bloque)
        for ck in sorted(prev_keys & cur_keys):
            sb = prev_estado[log_a_bid[ck]]
            ef = cur_map[ck]
            diff_ha = round(float(ef["ha"]) - sb["ha"], 6)
            if diff_ha > TOL_HA:
                ev_seq += 1
                new_bid = _clave_bloque(ef["fundo"], ef["modulo"], ef["variedad"], ef["condicion"], cohorte=f"exp_{camp}")
                while new_bid in prev_estado:
                    new_bid += "_x"
                ev_amp = {
                    "evento_id": f"ev-{ev_seq:03d}",
                    "tipo": "EXPANSION",
                    "campania": camp,
                    "fundo": ef["fundo"],
                    "modulo": ef["modulo"],
                    "variedad": ef["variedad"],
                    "condicion": ef["condicion"],
                    "licenciatario_std": ef.get("licenciatario_std") or "LIBRE",
                    "ha": diff_ha,
                    "plantas_ha": round(float(ef["plantas_ha"]), 4) if ef.get("plantas_ha") else None,
                    "fecha_siembra": ef.get("fecha_siembra") or "",
                    "edad_inicial": ef.get("num_campania") or 1,
                    "poda_sem": ef.get("poda"),
                    "estado": "aprobado",
                    "nota": f"Ampliación parcial +{diff_ha:.2f} ha",
                }
                if fa._norm_clave(ef["modulo"]) == "i+d" and ef.get("kg_planta") is not None:
                    ev_amp["kg_plt_override"] = round(float(ef["kg_planta"]), 6)
                eventos.append(ev_amp)
                prev_estado[new_bid] = dict(sb, bloque_id=new_bid, ha=diff_ha)
                sb["ha"] = round(float(ef["ha"]), 6)
            elif diff_ha < -TOL_HA:
                ev_seq += 1
                eventos.append({
                    "evento_id": f"ev-{ev_seq:03d}",
                    "tipo": "RETIRO",
                    "campania": camp,
                    "bloque_origen": log_a_bid[ck],
                    "ha": round(-diff_ha, 6),
                    "estado": "aprobado",
                    "nota": f"Reducción parcial {diff_ha:.2f} ha",
                })
                sb["ha"] = round(float(ef["ha"]), 6)

    desde_camp = _camp_desde_ord(ord_ancla + 1)
    return {
        "plan_id": f"espejo-{campania_ancla.replace('/', '')}-{hasta_campania.replace('/', '')}",
        "nombre": f"Plan Espejo ({desde_camp}–{hasta_campania})",
        "descripcion": f"Auto-extraído desde corte activo (ancla {campania_ancla})",
        "schema_version": SCHEMA_VERSION,
        "campania_ancla": campania_ancla,
        "desde_campania": desde_camp,
        "hasta_campania": hasta_campania,
        "incluir_propuestos": False,
        "enos_por_campania": {},
        "catastro": catastro,
        "eventos": eventos,
    }


def ejecutar_backtest_espejo(base_filas, base_semanas, param_enos, desde_campania="28/29", hasta_campania="39/40"):
    """Ejecuta el Modo Espejo completo y devuelve métricas de fidelidad por campaña, bloque y semana."""
    ord_d = _orden_camp(desde_campania)
    if ord_d is None or ord_d <= 26:
        raise GeneradorError(f"desde_campania inválida para backtest: {desde_campania!r}.", 400)
    camp_ancla = _camp_desde_ord(ord_d - 1)

    plan = extraer_plan_espejo_desde_corte(base_filas, campania_ancla=camp_ancla, hasta_campania=hasta_campania)
    gen_filas, gen_sems, diag = generar_proyeccion(
        plan,
        base_filas,
        base_semanas,
        param_enos,
        permitir_campania_operativa=(ord_d == 27),
    )

    camps = diag["campanias_generadas"]
    camp_set = set(camps)

    def _agg(filas_src):
        by_c = collections.defaultdict(lambda: {"ha": 0.0, "t": 0.0})
        by_blk = collections.defaultdict(lambda: {"ha": 0.0, "t": 0.0})
        for f in filas_src:
            if f.get("version") != "OPERACIONES" or f.get("campania") not in camp_set:
                continue
            c = f["campania"]
            by_c[c]["ha"] += float(f["ha"] or 0.0)
            by_c[c]["t"] += float(f["toneladas"] or 0.0)
            bk = (c, f["fundo"], f["modulo"], f["variedad"], _norm_cond(f["condicion"]))
            by_blk[bk]["ha"] += float(f["ha"] or 0.0)
            by_blk[bk]["t"] += float(f["toneladas"] or 0.0)
        return by_c, by_blk

    real_c, real_blk = _agg(base_filas)
    gen_c, gen_blk = _agg(gen_filas)

    por_campania = []
    tot_real_t = 0.0
    tot_gen_t = 0.0
    max_delta_ha = 0.0
    for c in camps:
        rh, rt = real_c[c]["ha"], real_c[c]["t"]
        gh, gt = gen_c[c]["ha"], gen_c[c]["t"]
        dha = round(gh - rh, 4)
        dt_v = round(gt - rt, 4)
        pct = round((dt_v / rt) * 100.0, 4) if rt > 0 else 0.0
        max_delta_ha = max(max_delta_ha, abs(dha))
        tot_real_t += rt
        tot_gen_t += gt
        por_campania.append({
            "campania": c,
            "ha_real": round(rh, 4),
            "ha_generada": round(gh, 4),
            "delta_ha": dha,
            "t_real": round(rt, 4),
            "t_generada": round(gt, 4),
            "delta_t": dt_v,
            "delta_pct": pct,
        })

    # Excepciones por bloque (> 2% de diferencia en toneladas)
    excepciones = []
    for bk in sorted(set(real_blk.keys()) | set(gen_blk.keys())):
        rt = real_blk[bk]["t"]
        gt = gen_blk[bk]["t"]
        diff = gt - rt
        pct = (diff / rt * 100.0) if rt > 1e-6 else (100.0 if gt > 1e-6 else 0.0)
        if abs(pct) > 2.0 and abs(diff) > 1.0:
            excepciones.append({
                "campania": bk[0],
                "fundo": bk[1],
                "modulo": bk[2],
                "variedad": bk[3],
                "condicion": bk[4],
                "t_real": round(rt, 4),
                "t_generada": round(gt, 4),
                "delta_t": round(diff, 4),
                "delta_pct": round(pct, 2),
            })
    excepciones.sort(key=lambda x: -abs(x["delta_t"]))

    # Error semanal L1 sobre campañas generadas
    fid_camp_real = {int(f["fila_id"]): f["campania"] for f in base_filas if f.get("version") == "OPERACIONES" and f.get("campania") in camp_set}
    fid_camp_gen = {int(f["fila_id"]): f["campania"] for f in gen_filas}
    sem_real = collections.defaultdict(float)
    sem_gen = collections.defaultdict(float)
    for s in base_semanas or []:
        c = fid_camp_real.get(int(s["fila_id"]))
        if c:
            sem_real[(c, int(s["orden_sem"]))] += float(s["toneladas"] or 0.0)
    for s in gen_sems:
        c = fid_camp_gen.get(int(s["fila_id"]))
        if c:
            sem_gen[(c, int(s["orden_sem"]))] += float(s["toneladas"] or 0.0)

    l1_num = sum(abs(sem_gen[k] - sem_real[k]) for k in set(sem_real.keys()) | set(sem_gen.keys()))
    l1_den = sum(sem_real.values())
    l1_pct = round((l1_num / l1_den) * 100.0, 2) if l1_den > 0 else 0.0

    return {
        "plan": plan,
        "resumen": {
            "campania_ancla": camp_ancla,
            "desde_campania": desde_campania,
            "hasta_campania": hasta_campania,
            "num_bloques_catastro": len(plan["catastro"]),
            "num_eventos_inferidos": len(plan["eventos"]),
            "max_delta_ha": round(max_delta_ha, 4),
            "t_real_total": round(tot_real_t, 4),
            "t_generada_total": round(tot_gen_t, 4),
            "delta_t_total": round(tot_gen_t - tot_real_t, 4),
            "delta_pct_total": round(((tot_gen_t - tot_real_t) / tot_real_t) * 100.0, 4) if tot_real_t > 0 else 0.0,
            "error_semanal_l1_pct": l1_pct,
            "num_excepciones_gt_2pct": len(excepciones),
        },
        "porCampania": por_campania,
        "excepciones": excepciones[:40],
    }


# --------------------------------------------------------------------------- Persistencia Atómica JSON + Espejo SQLite

def _ruta_planes(forecast_dir=fa.FORECAST_DIR):
    return os.path.join(forecast_dir, PLANES_FILE)


def _huella_plan(plan):
    blob = json.dumps(plan, sort_keys=True, ensure_ascii=False, allow_nan=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:16]


def _sincronizar_planes_sqlite(items, db_path=fa.FORECAST_DB):
    if not db_path:
        return
    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    con = sqlite3.connect(db_path, timeout=15)
    try:
        con.executescript(SCHEMA_PLAN_SQL)
        con.execute("DELETE FROM forecast_plan_catastro")
        for it in items:
            con.execute(
                "INSERT INTO forecast_plan_catastro (plan_id, nombre, descripcion, plan_json, huella, actualizado_en) VALUES (?,?,?,?,?,?)",
                (
                    it["plan_id"],
                    it["nombre"],
                    it.get("descripcion", ""),
                    json.dumps(it, ensure_ascii=False, allow_nan=False),
                    it.get("huella", ""),
                    it.get("actualizado_en", ""),
                ),
            )
        con.commit()
    finally:
        con.close()


def _leer_planes_sqlite(db_path=fa.FORECAST_DB):
    if not db_path or not os.path.exists(db_path):
        return []
    con = sqlite3.connect(db_path, timeout=15)
    try:
        con.executescript(SCHEMA_PLAN_SQL)
        rows = con.execute("SELECT plan_json FROM forecast_plan_catastro ORDER BY actualizado_en DESC").fetchall()
        out = []
        for (raw,) in rows:
            try:
                obj = json.loads(raw)
                if isinstance(obj, dict) and obj.get("plan_id"):
                    out.append(obj)
            except ValueError:
                pass
        return out
    finally:
        con.close()


def _leer_planes_archivo(forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    ruta = _ruta_planes(forecast_dir)
    if os.path.exists(ruta):
        try:
            with open(ruta, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, list):
                return [x for x in data if isinstance(x, dict) and x.get("plan_id")]
        except (OSError, ValueError):
            pass
    return _leer_planes_sqlite(db_path)


def _escribir_planes_archivo(items, forecast_dir=fa.FORECAST_DIR):
    os.makedirs(forecast_dir, exist_ok=True)
    ruta = _ruta_planes(forecast_dir)
    tmp = f"{ruta}.{os.getpid()}.{threading.get_ident()}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(items, f, ensure_ascii=False, indent=2, allow_nan=False)
        os.replace(tmp, ruta)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def listar_planes(forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    with _PLANES_LOCK:
        items = _leer_planes_archivo(forecast_dir, db_path)
    items.sort(key=lambda x: str(x.get("actualizado_en") or ""), reverse=True)
    return items


def guardar_plan(payload, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    if not isinstance(payload, dict):
        raise GeneradorError("El plan debe enviarse como JSON.", 400)
    fa._validar_sin_nan(payload)
    nombre = fa._str(payload.get("nombre"))[:80]
    if not nombre:
        raise GeneradorError("Escribe un nombre para guardar el plan catastral.", 400)
    descripcion = fa._str(payload.get("descripcion"))[:240]
    catastro = payload.get("catastro")
    eventos = payload.get("eventos", [])
    if not isinstance(catastro, list) or not catastro:
        raise GeneradorError("El plan debe incluir la lista 'catastro'.", 422)
    if not isinstance(eventos, list):
        raise GeneradorError("'eventos' debe ser una lista.", 400)

    ahora = dt.datetime.now().isoformat(timespec="seconds")
    slug = re.sub(r"[^a-z0-9]+", "-", fa._norm_clave(nombre)).strip("-")[:28] or "plan"
    plan_id = fa._str(payload.get("plan_id")) or f"plan-{dt.datetime.now():%Y%m%d-%H%M%S}_{slug}"
    if not re.fullmatch(r"[A-Za-z0-9._-]{3,80}", plan_id):
        raise GeneradorError("plan_id inválido.", 400)

    registro = {
        "plan_id": plan_id,
        "nombre": nombre,
        "descripcion": descripcion,
        "schema_version": SCHEMA_VERSION,
        "campania_ancla": fa._str(payload.get("campania_ancla") or "27/28"),
        "desde_campania": fa._str(payload.get("desde_campania") or "28/29"),
        "hasta_campania": fa._str(payload.get("hasta_campania") or "39/40"),
        "incluir_propuestos": bool(payload.get("incluir_propuestos", False)),
        "enos_por_campania": payload.get("enos_por_campania") if isinstance(payload.get("enos_por_campania"), dict) else {},
        "catastro": catastro,
        "eventos": eventos,
        "actualizado_en": ahora,
    }
    registro["huella"] = _huella_plan({k: v for k, v in registro.items() if k not in ("actualizado_en", "huella")})

    with _PLANES_LOCK:
        items = _leer_planes_archivo(forecast_dir, db_path)
        items = [x for x in items if x.get("plan_id") != plan_id]
        items.insert(0, registro)
        _escribir_planes_archivo(items, forecast_dir)
        _sincronizar_planes_sqlite(items, db_path)
    return registro


def eliminar_plan(plan_id, forecast_dir=fa.FORECAST_DIR, db_path=fa.FORECAST_DB):
    pid = fa._str(plan_id)
    with _PLANES_LOCK:
        items = _leer_planes_archivo(forecast_dir, db_path)
        nuevos = [x for x in items if x.get("plan_id") != pid]
        if len(nuevos) == len(items):
            raise KeyError(f"No existe el plan catastral '{pid}'.")
        _escribir_planes_archivo(nuevos, forecast_dir)
        _sincronizar_planes_sqlite(nuevos, db_path)
    return {"ok": True, "plan_id": pid}


# --------------------------------------------------------------------------- CLI rápido de Backtest

def main():
    ap = argparse.ArgumentParser(description="Motor Generador Plurianual desde Catastro (Forecast Arándano)")
    ap.add_argument("--backtest", action="store_true", help="Ejecuta Modo Espejo contra el corte activo en datos/forecast/")
    ap.add_argument("--desde", default="28/29", help="Campaña de inicio de generación (default: 28/29)")
    ap.add_argument("--hasta", default="39/40", help="Campaña final de generación (default: 39/40)")
    args = ap.parse_args()

    if args.backtest:
        import forecast_cortes as fc

        leido = fc._leer_todo_parquets()
        if not leido:
            raise SystemExit("No hay Parquets activos en datos/forecast/.")
        cortes, all_filas, all_semanas, all_params, _ = leido
        activo = next((c for c in cortes if c.get("es_activo")), cortes[0])
        aid = activo["corte_id"]
        bf = fc._sin_corte_id([x for x in all_filas if x["corte_id"] == aid])
        bs = fc._sin_corte_id([x for x in all_semanas if x["corte_id"] == aid])
        bp = fc._sin_corte_id([x for x in all_params if x["corte_id"] == aid])

        rep = ejecutar_backtest_espejo(bf, bs, bp, desde_campania=args.desde, hasta_campania=args.hasta)
        r = rep["resumen"]
        print("=" * 72)
        print(f"MODO ESPEJO / BACKTEST ({r['desde_campania']} -> {r['hasta_campania']} | ancla {r['campania_ancla']})")
        print(f"Catastro: {r['num_bloques_catastro']} bloques | Eventos inferidos: {r['num_eventos_inferidos']}")
        print(f"Max |Delta Ha|: {r['max_delta_ha']:.4f} ha")
        print(f"Total Real: {r['t_real_total']:,.2f} t | Generado: {r['t_generada_total']:,.2f} t | Delta: {r['delta_t_total']:+,.2f} t ({r['delta_pct_total']:+.2f}%)")
        print(f"Error semanal L1: {r['error_semanal_l1_pct']:.2f}% | Excepciones >2%: {r['num_excepciones_gt_2pct']}")
        print("-" * 72)
        for row in rep["porCampania"]:
            print(
                f"  {row['campania']} | ha {row['ha_real']:7.1f} vs {row['ha_generada']:7.1f} (d={row['delta_ha']:+.2f})"
                f" | t {row['t_real']:9,.1f} vs {row['t_generada']:9,.1f} ({row['delta_pct']:+.2f}%)"
            )
        if rep["excepciones"]:
            print("-" * 72)
            print("Top excepciones (>2%):")
            for ex in rep["excepciones"][:10]:
                print(
                    f"  {ex['campania']} {ex['fundo']} Mód {ex['modulo']} {ex['variedad']} ({ex['condicion']}): "
                    f"real {ex['t_real']:,.1f} t vs gen {ex['t_generada']:,.1f} t ({ex['delta_pct']:+.1f}%)"
                )


if __name__ == "__main__":
    main()
