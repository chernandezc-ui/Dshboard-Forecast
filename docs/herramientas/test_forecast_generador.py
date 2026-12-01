"""Pruebas automatizadas de Fase 1: Generador Plurianual desde Catastro.

Verifica:
- Los 7 guardrails (G1..G7) en forecast_generador.py
- Los 5 eventos de campo (EXPANSION, RECAMBIO, CAMBIO_CONDICION, BARBECHO, RETIRO)
- Persistencia atómica JSON + espejo SQLite (con recuperación desde SQLite)
- Previsualización, publicación (con respaldo automático y rollback) en directorio temporal
- Backtest / Modo Espejo sobre los datos reales (solo lectura)

Uso:
    python docs/herramientas/test_forecast_generador.py
"""

import os
import shutil
import sqlite3
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import forecast_arandano as fa
import forecast_cortes as fc
import forecast_generador as fg


def _param_enos_demo():
    """Parámetros Hoja4 mínimos pero completos (incluye Sekoya Pop, Mix de Variedades y Nueva Variedad)."""
    rows = []
    perfiles = [
        ("Sekoya Pop", 6100.0, {1: (2.2, 2.0), 2: (4.8, 4.4), 3: (6.0, 5.5)}, (1.0, 0.85, 0.75, 0.65, 1.10)),
        ("Mix de Variedades", 6000.0, {1: (2.0, 1.8), 2: (4.0, 3.6), 3: (5.0, 4.5)}, (1.0, 0.80, 0.70, 0.60, 1.10)),
        ("Nueva Variedad", 6100.0, {1: (2.5, 2.2), 2: (5.0, 4.5), 3: (6.0, 5.5)}, (1.0, 0.85, 0.75, 0.65, 1.10)),
    ]
    for var, pl, kgs, fenos in perfiles:
        for anio in (1, 2, 3):
            kc, ko = kgs[anio]
            rows.append({
                "variedad": var,
                "edad_campania": anio,
                "plantas_ha": pl,
                "kg_plt_conv": kc,
                "kg_plt_org": ko,
                "f_neutro": fenos[0],
                "f_nino_mod": fenos[1],
                "f_nino_fuerte": fenos[2],
                "f_nino_muy_fuerte": fenos[3],
                "f_nina_fuerte": fenos[4],
                "f_nina_muy_fuerte": fenos[4],
            })
    return rows


def _base_demo():
    """Corte sintético con 26/27 (Fuerte), 27/28 (Neutro), 28/29 (Niña Fuerte) + Wish List."""
    filas = [
        {
            "fila_id": 1, "version": "OPERACIONES", "campania": "26/27", "fundo": "ACP",
            "condicion": "Convencional", "modulo": "1", "variedad": "Sekoya Pop",
            "licenciatario_std": "FALL CREEK", "ha": 50.0, "kg_planta": 6.0,
            "fase_enos": "Fuerte (Base castigada)", "impacto": 0.75, "kg_planta_ajustado": 4.5,
            "plantas": 300000.0, "toneladas": 1350.0, "t_ha": 27.0, "poda": 10,
            "instalacion": None, "transicion": None, "inicio_cosecha": 25, "fin_cosecha": 50,
            "acumulado": 1350.0, "validacion_ok": 1, "plantas_ha": 6000.0,
            "num_campania": 4, "fecha_siembra": "2022-11-01",
        },
        {
            "fila_id": 2, "version": "OPERACIONES", "campania": "27/28", "fundo": "ACP",
            "condicion": "Convencional", "modulo": "1", "variedad": "Sekoya Pop",
            "licenciatario_std": "FALL CREEK", "ha": 50.0, "kg_planta": 6.0,
            "fase_enos": "Neutro", "impacto": 1.0, "kg_planta_ajustado": 6.0,
            "plantas": 300000.0, "toneladas": 1800.0, "t_ha": 36.0, "poda": 10,
            "instalacion": None, "transicion": None, "inicio_cosecha": 25, "fin_cosecha": 50,
            "acumulado": 1800.0, "validacion_ok": 1, "plantas_ha": 6000.0,
            "num_campania": 5, "fecha_siembra": "2022-11-01",
        },
        {
            "fila_id": 3, "version": "OPERACIONES", "campania": "28/29", "fundo": "ACP",
            "condicion": "Convencional", "modulo": "1", "variedad": "Sekoya Pop",
            "licenciatario_std": "FALL CREEK", "ha": 50.0, "kg_planta": 6.0,
            "fase_enos": "Niña Fuerte", "impacto": 1.10, "kg_planta_ajustado": 6.6,
            "plantas": 300000.0, "toneladas": 1980.0, "t_ha": 39.6, "poda": 10,
            "instalacion": None, "transicion": None, "inicio_cosecha": 25, "fin_cosecha": 50,
            "acumulado": 1980.0, "validacion_ok": 1, "plantas_ha": 6000.0,
            "num_campania": 6, "fecha_siembra": "2022-11-01",
        },
        {
            "fila_id": 4, "version": "COMERCIAL", "campania": "28/29", "fundo": "Wish List",
            "condicion": "Convencional", "modulo": "Wish List", "variedad": "Wish List",
            "licenciatario_std": "COMERCIAL", "ha": 1.0, "kg_planta": None,
            "fase_enos": "", "impacto": None, "kg_planta_ajustado": None,
            "plantas": None, "toneladas": 2500.0, "t_ha": None, "poda": None,
            "instalacion": None, "transicion": None, "inicio_cosecha": None, "fin_cosecha": None,
            "acumulado": 2500.0, "validacion_ok": 1, "plantas_ha": 0.0,
            "num_campania": None, "fecha_siembra": "",
        },
    ]
    # Curva semanal simple (10 semanas) para fila_id 2
    semanas = []
    pesos = [0.05, 0.10, 0.15, 0.20, 0.15, 0.12, 0.10, 0.06, 0.04, 0.03]
    for idx, p in enumerate(pesos, start=20):
        semanas.append({"fila_id": 2, "orden_sem": idx, "semana": idx, "toneladas": round(1800.0 * p, 6)})
    return filas, semanas, _param_enos_demo()


def _plan_base():
    return {
        "nombre": "Plan Test",
        "campania_ancla": "27/28",
        "desde_campania": "28/29",
        "hasta_campania": "30/31",
        "incluir_propuestos": False,
        "enos_por_campania": {"28/29": "Niña Fuerte", "29/30": "Neutro", "30/31": "Moderado"},
        "catastro": [
            {
                "bloque_id": "ACP|1|Sekoya Pop|Convencional",
                "fundo": "ACP",
                "modulo": "1",
                "variedad": "Sekoya Pop",
                "condicion": "Convencional",
                "licenciatario_std": "FALL CREEK",
                "ha": 50.0,
                "plantas_ha": 6000.0,
                "fecha_siembra": "2022-11-01",
                "num_campania_base": 5,
                "kg_plt_neutro_propio": 6.0,
                "poda_sem": 10,
            }
        ],
        "eventos": [],
    }


def _assert_error(fn, expected_status, substr, label):
    try:
        fn()
    except fg.GeneradorError as e:
        assert e.status == expected_status, f"{label}: esperaba status {expected_status}, recibió {e.status} ({e})"
        assert substr.lower() in str(e).lower(), f"{label}: esperaba '{substr}' en '{e}'"
        print(f"  [OK] {label} -> HTTP {e.status}: {e}")
        return
    raise AssertionError(f"{label}: no lanzó GeneradorError")


def test_guardrails():
    print("\n1) Probando los 7 guardrails (G1..G7) y los 5 eventos de campo...")
    bf, bs, bp = _base_demo()

    # G1: Recambio parcial que excede ha del bloque -> 422
    p_g1 = _plan_base()
    p_g1["eventos"] = [{
        "tipo": "RECAMBIO", "campania": "29/30",
        "bloque_origen": "ACP|1|Sekoya Pop|Convencional",
        "ha": 60.0, "variedad": "Nueva Variedad", "condicion": "Convencional", "estado": "aprobado",
    }]
    _assert_error(lambda: fg.generar_proyeccion(p_g1, bf, bs, bp), 422, "G1", "G1 exceso ha en RECAMBIO")

    # G2: Bloqueo estricto de 26/27 y protección por defecto de 27/28
    p_g2a = _plan_base()
    p_g2a["desde_campania"] = "26/27"
    _assert_error(lambda: fg.generar_proyeccion(p_g2a, bf, bs, bp, permitir_campania_operativa=True), 422, "G2", "G2 bloqueo absoluto 26/27")

    p_g2b = _plan_base()
    p_g2b["desde_campania"] = "27/28"
    _assert_error(lambda: fg.generar_proyeccion(p_g2b, bf, bs, bp, permitir_campania_operativa=False), 422, "G2", "G2 protección 27/28 sin permiso")

    # G3: Falta fecha_siembra y num_campania_base -> 422 (sin fallback silencioso)
    p_g3 = _plan_base()
    p_g3["catastro"][0]["fecha_siembra"] = ""
    p_g3["catastro"][0]["num_campania_base"] = None
    _assert_error(lambda: fg.generar_proyeccion(p_g3, bf, bs, bp), 422, "G3", "G3 sin fecha_siembra ni num_campania_base")

    # G4: Variedad sin Hoja4 y sin kg_plt_neutro_propio -> 422
    p_g4 = _plan_base()
    p_g4["catastro"][0]["variedad"] = "Variedad Inexistente XYZ"
    p_g4["catastro"][0]["kg_plt_neutro_propio"] = None
    p_g4["catastro"][0]["plantas_ha"] = None
    # Quitar fallback 'Nueva Variedad' y 'Mix de Variedades' para forzar G4
    bp_vacio = [r for r in bp if r["variedad"] == "Sekoya Pop"]
    _assert_error(lambda: fg.generar_proyeccion(p_g4, bf, bs, bp_vacio), 422, "G4", "G4 sin densidad ni kg/planta")

    # G5: Evento 'propuesto' excluido por defecto e incluido si incluir_propuestos=True
    p_g5 = _plan_base()
    p_g5["eventos"] = [{
        "tipo": "EXPANSION", "campania": "29/30",
        "fundo": "ACP", "modulo": "16", "variedad": "Nueva Variedad",
        "condicion": "Convencional", "ha": 20.0, "estado": "propuesto",
    }]
    f_sin, _, d_sin = fg.generar_proyeccion(p_g5, bf, bs, bp)
    assert d_sin["eventos_ignorados_propuestos"] == 1
    assert not any(r["modulo"] == "16" for r in f_sin), "G5: evento propuesto no debió entrar"

    p_g5["incluir_propuestos"] = True
    f_con, _, d_con = fg.generar_proyeccion(p_g5, bf, bs, bp)
    assert d_con["eventos_aplicados"] == 1
    assert any(r["modulo"] == "16" and r["campania"] == "29/30" for r in f_con), "G5: evento propuesto debió entrar con flag"
    print("  [OK] G5 estado='propuesto' excluido por defecto e incluido con flag")

    # G6 + 5 eventos completos (RECAMBIO parcial con barbecho + CAMBIO_CONDICION + EXPANSION + BARBECHO + RETIRO)
    p_full = _plan_base()
    p_full["hasta_campania"] = "31/32"
    p_full["enos_por_campania"]["31/32"] = "Neutro"
    p_full["eventos"] = [
        # Recambio parcial 20 ha con 1 campaña de barbecho en 29/30 -> produce Año 1 en 30/31
        {
            "tipo": "RECAMBIO", "campania": "29/30",
            "bloque_origen": "ACP|1|Sekoya Pop|Convencional",
            "ha": 20.0, "variedad": "Nueva Variedad", "condicion": "Convencional",
            "barbecho_campanias": 1, "estado": "aprobado",
        },
        # Cambio de condición del remanente (30 ha) a Orgánico en 30/31
        {
            "tipo": "CAMBIO_CONDICION", "campania": "30/31",
            "bloque_origen": "ACP|1|Sekoya Pop|Convencional",
            "condicion": "Orgánico", "estado": "aprobado",
        },
        # Expansión en módulo nuevo 16 en 30/31
        {
            "tipo": "EXPANSION", "campania": "30/31",
            "fundo": "ACP", "modulo": "16", "variedad": "Nueva Variedad",
            "condicion": "Convencional", "ha": 10.0, "estado": "aprobado",
        },
        # Barbecho de 1 campaña sobre el remanente en 31/32
        {
            "tipo": "BARBECHO", "campania": "31/32",
            "bloque_origen": "ACP|1|Sekoya Pop|Convencional",
            "barbecho_campanias": 1, "estado": "aprobado",
        },
    ]
    filas_g, sems_g, diag_g = fg.generar_proyeccion(p_full, bf, bs, bp)
    # Verificar que en 29/30 el nuevo sub-bloque está en barbecho (0 t) y suma de ha en Mód 1 = 50 ha
    f_2930 = [r for r in filas_g if r["campania"] == "29/30" and r["modulo"] == "1"]
    assert abs(sum(r["ha"] for r in f_2930) - 50.0) < 1e-4, "Mód 1 debe conservar 50 ha en 29/30"
    rec_2930 = [r for r in f_2930 if r["variedad"] == "Nueva Variedad"][0]
    assert rec_2930["toneladas"] == 0.0, "Sub-bloque recién recambiado con barbecho=1 debe dar 0 t en 29/30"
    # En 30/31 produce Año 1
    rec_3031 = [r for r in filas_g if r["campania"] == "30/31" and r["modulo"] == "1" and r["variedad"] == "Nueva Variedad"][0]
    assert rec_3031["toneladas"] > 0 and rec_3031["num_campania"] == 1
    # En 30/31 el remanente pasó a Orgánico
    rem_3031 = [r for r in filas_g if r["campania"] == "30/31" and r["modulo"] == "1" and r["variedad"] == "Sekoya Pop"][0]
    assert rem_3031["condicion"] == "Orgánico" and abs(rem_3031["ha"] - 30.0) < 1e-4
    # En 31/32 el remanente está en barbecho (0 t)
    rem_3132 = [r for r in filas_g if r["campania"] == "31/32" and r["modulo"] == "1" and r["variedad"] == "Sekoya Pop"][0]
    assert rem_3132["toneladas"] == 0.0
    # G6: brechaWishList calculada en 28/29 sin emitir filas COMERCIAL
    assert all(r["version"] == "OPERACIONES" for r in filas_g)
    bw_28 = next(x for x in diag_g["brecha_wish_list"] if x["campania"] == "28/29")
    assert abs(bw_28["wish_list_t"] - 2500.0) < 1e-4
    assert abs(bw_28["brecha_t"] - (bw_28["oferta_generada_t"] - 2500.0)) < 1e-2
    # G7: suma semanal == toneladas por fila
    by_fid = {}
    for s in sems_g:
        by_fid[s["fila_id"]] = by_fid.get(s["fila_id"], 0.0) + s["toneladas"]
    for r in filas_g:
        if r["toneladas"] > 0:
            assert abs(by_fid.get(r["fila_id"], 0.0) - r["toneladas"]) <= max(0.01, r["toneladas"] * 0.002)
    print("  [OK] G6 (Wish List intacto + brecha) y G7 (eventos combinados + coherencia semanal)")

    # G7: Evento contradictorio (RETIRO y luego BARBECHO sobre bloque ya retirado) -> 422
    p_g7 = _plan_base()
    p_g7["eventos"] = [
        {"tipo": "RETIRO", "campania": "29/30", "bloque_origen": "ACP|1|Sekoya Pop|Convencional", "estado": "aprobado"},
        {"tipo": "BARBECHO", "campania": "30/31", "bloque_origen": "ACP|1|Sekoya Pop|Convencional", "estado": "aprobado"},
    ]
    _assert_error(lambda: fg.generar_proyeccion(p_g7, bf, bs, bp), 422, "G7", "G7 evento sobre bloque retirado")


def test_persistencia_json_y_sqlite():
    print("\n2) Probando persistencia atómica JSON + espejo SQLite...")
    with tempfile.TemporaryDirectory() as tmp:
        fdir = os.path.join(tmp, "forecast")
        dbp = os.path.join(tmp, "forecast_arandano.db")
        plan = _plan_base()
        saved = fg.guardar_plan(plan, forecast_dir=fdir, db_path=dbp)
        pid = saved["plan_id"]
        assert saved["huella"] and len(saved["huella"]) == 16

        # Listar desde JSON
        lista = fg.listar_planes(forecast_dir=fdir, db_path=dbp)
        assert len(lista) == 1 and lista[0]["plan_id"] == pid

        # Verificar que existe en SQLite
        con = sqlite3.connect(dbp)
        cnt = con.execute("SELECT COUNT(*) FROM forecast_plan_catastro WHERE plan_id=?", (pid,)).fetchone()[0]
        con.close()
        assert cnt == 1

        # Borrar JSON y verificar recuperación transparente desde SQLite
        os.remove(os.path.join(fdir, fg.PLANES_FILE))
        recup = fg.listar_planes(forecast_dir=fdir, db_path=dbp)
        assert len(recup) == 1 and recup[0]["plan_id"] == pid

        # Eliminar plan
        fg.eliminar_plan(pid, forecast_dir=fdir, db_path=dbp)
        assert fg.listar_planes(forecast_dir=fdir, db_path=dbp) == []
        print("  [OK] Guardar, listar, recuperar desde espejo SQLite y eliminar")


def test_preview_publicar_y_rollback_en_temp():
    print("\n3) Probando previsualizar_generador, aplicar_generador y rollback en copia temporal...")
    if not os.path.exists(fa.FORECAST_DIR):
        print("  [SKIP] No existe datos/forecast/")
        return

    with tempfile.TemporaryDirectory() as tmp:
        fdir = os.path.join(tmp, "forecast")
        shutil.copytree(fa.FORECAST_DIR, fdir)
        dbp = os.path.join(tmp, "forecast_arandano.db")

        # 1. Extraer plan espejo 28/29..30/31 y agregar una expansión controlada en 29/30
        espejo = fc.obtener_espejo_activo("28/29", "30/31", forecast_dir=fdir, db_path=dbp)
        plan = espejo["plan"]
        plan["nombre"] = "Plan Expansión Test"
        plan["eventos"].append({
            "evento_id": "ev-test-exp",
            "tipo": "EXPANSION",
            "campania": "29/30",
            "fundo": "ACP",
            "modulo": "99",
            "variedad": "Nueva Variedad",
            "condicion": "Convencional",
            "ha": 25.0,
            "estado": "aprobado",
        })

        # 2. Previsualizar (no debe crear cortes nuevos ni mutar Parquets)
        cortes_antes = fc.listar_cortes(forecast_dir=fdir, db_path=dbp)["cortes"]
        prev = fc.previsualizar_generador({"plan": plan}, forecast_dir=fdir, db_path=dbp)
        cortes_post_prev = fc.listar_cortes(forecast_dir=fdir, db_path=dbp)["cortes"]
        assert len(cortes_antes) == len(cortes_post_prev), "Preview no debe mutar cortes"
        assert prev["campanias"] == ["28/29", "29/30", "30/31"]
        assert prev["resumen"]["bloques_nuevos"] >= 1
        assert "filasDiff" in prev and "brechaWishList" in prev

        # 3. Publicar como corte nuevo (debe crear respaldo automático y preservar 26/27 + Wish List)
        corte_orig_id = next(c["corte_id"] for c in cortes_antes if c["es_activo"])
        pub = fc.aplicar_generador(
            {"plan": plan, "nombre_corte": "Oficial Generador Test", "motivo": "Prueba automatizada"},
            forecast_dir=fdir,
            db_path=dbp,
        )
        assert pub["ok"] and pub["corte"]["tipo"] == "oficial"
        assert pub["corte"]["origen"] == "generador_catastro"
        assert pub["corte"]["corte_id"] != corte_orig_id

        # Verificar que 26/27 y Wish List quedaron intactos en el nuevo corte
        leido = fc._leer_todo_parquets(fdir)
        _, all_f, _, _, _ = leido
        f_orig = [x for x in all_f if x["corte_id"] == corte_orig_id]
        f_new = [x for x in all_f if x["corte_id"] == pub["corte"]["corte_id"]]
        t26_orig = sum(x["toneladas"] or 0 for x in f_orig if x["version"] == "OPERACIONES" and x["campania"] == "26/27")
        t26_new = sum(x["toneladas"] or 0 for x in f_new if x["version"] == "OPERACIONES" and x["campania"] == "26/27")
        assert abs(t26_orig - t26_new) < 1e-4, "26/27 debió quedar intacta"
        wl_orig = sum(x["toneladas"] or 0 for x in f_orig if x["version"] == "COMERCIAL")
        wl_new = sum(x["toneladas"] or 0 for x in f_new if x["version"] == "COMERCIAL")
        assert abs(wl_orig - wl_new) < 1e-4, "Wish List (COMERCIAL) debió quedar intacto"

        # Verificar que seguimos teniendo exactamente los 5 Parquets fijos
        parquets = sorted(p for p in os.listdir(fdir) if p.endswith(".parquet"))
        assert len(parquets) == 5, f"Deben seguir existiendo exactamente 5 Parquets, hay {parquets}"

        # 4. Rollback al corte original (revierte el módulo 99 y restaura estado previo)
        rb = fc.restaurar_corte(corte_orig_id, forecast_dir=fdir, db_path=dbp)
        assert rb["ok"]
        cortes_fin = fc.listar_cortes(forecast_dir=fdir, db_path=dbp)["cortes"]
        activo_fin = next(c["corte_id"] for c in cortes_fin if c["es_activo"])
        assert activo_fin != pub["corte"]["corte_id"]
        _, all_f_rb, _, _, _ = fc._leer_todo_parquets(fdir)
        f_rb = [x for x in all_f_rb if x["corte_id"] == activo_fin]
        assert not any(x["modulo"] == "99" for x in f_rb), "Rollback debió revertir el módulo 99"
        print("  [OK] Preview, publicación oficial, 5 Parquets intactos, 26/27 + Wish List intactos y rollback")


def test_backtest_real():
    print("\n4) Verificando Backtest / Modo Espejo sobre corte real (28/29..39/40)...")
    rep = fc.obtener_espejo_activo("28/29", "39/40")
    r = rep["resumen"]
    assert r["max_delta_ha"] <= 0.01, f"Max Delta Ha excesivo: {r['max_delta_ha']}"
    assert abs(r["delta_pct_total"]) <= 1.0, f"Delta % total excesivo: {r['delta_pct_total']}"
    assert r["error_semanal_l1_pct"] <= 5.0, f"Error semanal L1 excesivo: {r['error_semanal_l1_pct']}"
    print(
        f"  [OK] Backtest real: max_delta_ha={r['max_delta_ha']:.4f}, "
        f"delta_total={r['delta_pct_total']:+.2f}%, L1_semanal={r['error_semanal_l1_pct']:.2f}%"
    )


if __name__ == "__main__":
    test_guardrails()
    test_persistencia_json_y_sqlite()
    test_preview_publicar_y_rollback_en_temp()
    test_backtest_real()
    print("\nTODAS LAS PRUEBAS DE FASE 1 PASARON OK.")
