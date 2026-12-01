"""
Pruebas unitarias e integración aisladas para el motor de Cortes Acumulativos
en Parquet y el Puente Proceso -> Forecast (Arándano).

Todas las pruebas corren en tempfile.TemporaryDirectory() sin tocar `datos/`.
"""

import io
import json
import os
import shutil
import tempfile
import unittest

import openpyxl
import pyarrow as pa
import pyarrow.parquet as pq

import forecast_arandano as fa
import forecast_cortes as fc


def _crear_excel_bd_ara(filas_datos, fila_header=8, incluir_hoja4=False):
    """Genera un archivo .xlsx en memoria con hoja BD_ARA (formato completo o parcial)."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "BD_ARA"

    headers = [
        "Año", "Campaña", "Fundo", "Opción", "Módulo", "Variedad",
        "Condición", "Versión", "Licenciatario", "Ha", "Kg/Planta",
        "Fase ENOS", "Impacto", "Kg/Planta Ajustado", "Plantas", "Toneladas",
        "t/ha", "Poda", "Instalación", "Transición", "Inicio Cosecha",
        "Fin Cosecha", "Acumulado", "Validación", "Plantas/ha",
        "N° Camp.", "Fecha de Siembra",
        "Sem 18", "Sem 19", "Sem 40", "Sem 1", "Sem 17",
    ]
    for c_idx, h in enumerate(headers, start=1):
        ws.cell(row=fila_header, column=c_idx, value=h)

    for offset, row in enumerate(filas_datos, start=1):
        r_idx = fila_header + offset
        vals = [
            row.get("anio", int(row["campania"][:2])),
            f"Camp. {row['campania']}",
            row["fundo"],
            row.get("opcion", "A"),
            row["modulo"],
            row["variedad"],
            row["condicion"],
            row.get("version", "OPERACIONES"),
            row.get("licenciatario", "FALL CREEK"),
            row["ha"],
            row.get("kg_planta", 3.0),
            row.get("fase_enos", "Neutro"),
            row.get("impacto", 1.0),
            row.get("kg_planta_ajustado", 3.0),
            row.get("plantas", row["ha"] * 6000),
            row["toneladas"],
            row["toneladas"] / row["ha"] if row["ha"] else 0.0,
            row.get("poda", 20),
            row.get("instalacion"),
            row.get("transicion"),
            row.get("inicio_cosecha", 35),
            row.get("fin_cosecha", 10),
            row["toneladas"],
            "OK",
            6000.0,
            row.get("num_campania", 2),
            row.get("fecha_siembra", "2024-06-01"),
            row.get("s18", 0.0),
            row.get("s19", 0.0),
            row.get("s40", row["toneladas"] * 0.6),
            row.get("s1", row["toneladas"] * 0.4),
            row.get("s17_fin", 0.0),
        ]
        for c_idx, v in enumerate(vals, start=1):
            ws.cell(row=r_idx, column=c_idx, value=v)

    if incluir_hoja4:
        w4 = wb.create_sheet("Hoja4")
        w4.cell(row=2, column=1, value="Variedad")
        w4.cell(row=2, column=2, value="Campaña")
        w4.cell(row=2, column=3, value="Plantas/Ha")
        w4.cell(row=2, column=4, value="Kg/Plt Conv")
        w4.cell(row=2, column=5, value="t/ha Conv")
        w4.cell(row=2, column=6, value="Kg/Plt Org")
        w4.cell(row=2, column=7, value="t/ha Org")
        w4.cell(row=2, column=8, value="Neutro")
        w4.cell(row=2, column=9, value="Niño Mod")
        w4.cell(row=2, column=10, value="Niño Fuerte")
        w4.cell(row=2, column=11, value="Niño Muy Fuerte")
        w4.cell(row=2, column=12, value="Niña Fuerte")
        w4.cell(row=2, column=13, value="Niña Muy Fuerte")
        w4.cell(row=3, column=1, value="Sekoya Pop")
        w4.cell(row=3, column=2, value=2)
        w4.cell(row=3, column=3, value=6000)
        w4.cell(row=3, column=4, value=3.2)
        w4.cell(row=3, column=5, value=19.2)
        w4.cell(row=3, column=6, value=2.9)
        w4.cell(row=3, column=7, value=17.4)
        for col, fac in enumerate([1.0, 0.9, 0.75, 0.65, 1.05, 1.1], start=8):
            w4.cell(row=3, column=col, value=fac)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _escribir_parquets_v1(forecast_dir, filas, semanas, params, alertas):
    """Crea un juego de Parquets en formato v1 (sin forecast_cortes.parquet ni columna corte_id)."""
    os.makedirs(forecast_dir, exist_ok=True)
    pq.write_table(pa.Table.from_pylist(filas), os.path.join(forecast_dir, "forecast_arandano_filas.parquet"))
    pq.write_table(pa.Table.from_pylist(semanas), os.path.join(forecast_dir, "forecast_arandano_semanas.parquet"))
    pq.write_table(pa.Table.from_pylist(params), os.path.join(forecast_dir, "forecast_arandano_param_enos.parquet"))
    pq.write_table(pa.Table.from_pylist(alertas), os.path.join(forecast_dir, "forecast_arandano_alertas.parquet"))
    meta = {
        "archivo_origen": "Forecast_Prueba_v1.xlsx",
        "generado_en": "2026-11-23T10:00:00",
        "solo_cultivo": "Arándano",
        "total_filas": len(filas),
        "totales_control": fa.calcular_totales_control(filas),
    }
    with open(os.path.join(forecast_dir, "forecast_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)


class TestForecastCortes(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.fdir = os.path.join(self.tmp.name, "forecast")
        self.db = os.path.join(self.tmp.name, "forecast_arandano.db")
        os.makedirs(self.fdir, exist_ok=True)

        # Sembrar estado inicial con 2 campañas (26/27 y 27/28), ACP + Qali + Wish List
        xlsx_init = _crear_excel_bd_ara(
            [
                {"campania": "26/27", "fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 50.0, "toneladas": 1000.0, "fase_enos": "Fuerte (revisar)", "impacto": 0.8},
                {"campania": "26/27", "fundo": "Qali", "modulo": "Q1", "variedad": "Biloxi", "condicion": "Orgánico", "ha": 20.0, "toneladas": 300.0, "fase_enos": "Fuerte (revisar)", "impacto": 0.8},
                {"campania": "26/27", "fundo": "Wish List", "modulo": "", "variedad": "Sekoya Pop", "condicion": "Convencional", "version": "COMERCIAL", "ha": 1.0, "toneladas": 1250.0},
                {"campania": "27/28", "fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 50.0, "toneladas": 1200.0},
                {"campania": "27/28", "fundo": "Wish List", "modulo": "", "variedad": "Sekoya Pop", "condicion": "Convencional", "version": "COMERCIAL", "ha": 1.0, "toneladas": 1150.0},
            ],
            fila_header=8,
            incluir_hoja4=True,
        )
        filas, semanas, params, alertas, _ = fc._parsear_excel_bytes("Forecast_Prueba_v1.xlsx", xlsx_init)
        _escribir_parquets_v1(self.fdir, filas, semanas, params, alertas)

    def tearDown(self):
        self.tmp.cleanup()

    def _contar_parquets(self):
        return sorted(f for f in os.listdir(self.fdir) if f.endswith(".parquet"))

    def test_01_migracion_v1_a_v2_transparente_y_5_parquets_fijos(self):
        # Antes: 4 parquets v1 (sin forecast_cortes.parquet)
        self.assertEqual(len(self._contar_parquets()), 4)

        res = fc.asegurar_v2(forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(res["migrado"])
        self.assertEqual(len(self._contar_parquets()), 5)
        self.assertIn("forecast_cortes.parquet", self._contar_parquets())

        # Segunda llamada idempotente
        res2 = fc.asegurar_v2(forecast_dir=self.fdir, db_path=self.db)
        self.assertFalse(res2["migrado"])

        # Verificar API completa
        payload = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        self.assertIsNotNone(payload)
        self.assertTrue(payload["disponible"])
        self.assertEqual(payload["corteActivo"]["tipo"], "oficial")
        self.assertAlmostEqual(payload["meta"]["totales_control"]["26/27"]["acp_t"], 1000.0, places=4)
        self.assertAlmostEqual(payload["meta"]["totales_control"]["26/27"]["qali_t"], 300.0, places=4)
        self.assertAlmostEqual(payload["meta"]["totales_control"]["26/27"]["wl_t"], 1250.0, places=4)

    def test_02_poda_automatica_y_invariante_5_parquets_tras_10_cortes(self):
        fc.asegurar_v2(forecast_dir=self.fdir, db_path=self.db)
        # Crear 2 cortes oficiales adicionales + 8 actualizaciones automáticas
        fc.guardar_corte_oficial("Oficial A", "Base A", forecast_dir=self.fdir, db_path=self.db)
        for i in range(1, 9):
            payload = {
                "campania": "27/28",
                "fuente_nombre": f"Escenario {i}",
                "alcance_version": "OPERACIONES",
                "conservar_bloques_solo_forecast": True,
                "filas_operaciones": [
                    {"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 50.0, "plantas": 300000.0, "toneladas": 1200.0 + i * 10.0, "semanas": {"40": 700.0 + i * 10.0, "1": 500.0}}
                ],
            }
            fc.aplicar_puente(payload, forecast_dir=self.fdir, db_path=self.db)

        # Invariante estricta: SIEMPRE 5 archivos .parquet en disco
        self.assertEqual(len(self._contar_parquets()), 5)

        lista = fc.listar_cortes(forecast_dir=self.fdir, db_path=self.db)
        cortes = lista["cortes"]
        oficiales = [c for c in cortes if c["tipo"] == "oficial"]
        autos_inactivos = [c for c in cortes if c["tipo"] == "automatico" and not c["es_activo"]]
        self.assertEqual(len(oficiales), 2)  # Corte inicial + Oficial A jamás podados
        self.assertLessEqual(len(autos_inactivos), fc.MAX_CORTES_AUTOMATICOS)
        self.assertEqual(lista["resumenAlmacen"]["archivosParquet"], 5)

    def test_03_merge_selectivo_excel_actualiza_solo_par_campania_version_y_agrega_40_41(self):
        # 1) Subir Excel parcial que SOLO actualiza 27/28 OPERACIONES (sin tocar 26/27 ni 27/28 COMERCIAL/Wish List)
        xlsx_parcial = _crear_excel_bd_ara(
            [
                {"campania": "27/28", "fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 55.0, "toneladas": 1500.0},
            ],
            fila_header=1,  # Encabezado en fila 1 (plantilla parcial)
        )
        prev = fc.previsualizar_excel("actualizacion_2728.xlsx", xlsx_parcial, modo="merge_selectivo", forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(prev["valido"])
        self.assertEqual([x["campania"] for x in prev["campaniasActualizadas"]], ["27/28"])
        self.assertEqual(prev["campaniasConservadas"], ["26/27"])
        self.assertAlmostEqual(prev["campaniasActualizadas"][0]["delta_t"], 300.0, places=4)
        # Wish List de 27/28 debe conservarse intacto (1150 t)
        self.assertAlmostEqual(prev["campaniasActualizadas"][0]["wl_despues"], 1150.0, places=4)

        fc.aplicar_excel("actualizacion_2728.xlsx", xlsx_parcial, modo="merge_selectivo", nombre_corte="Cierre 27/28", forecast_dir=self.fdir, db_path=self.db)
        datos = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["26/27"]["acp_t"], 1000.0, places=4)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["27/28"]["acp_t"], 1500.0, places=4)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["27/28"]["wl_t"], 1150.0, places=4)

        # 2) Subir Excel parcial que AGREGA nueva campaña 40/41 (encabezado en fila 1)
        xlsx_4041 = _crear_excel_bd_ara(
            [
                {"campania": "40/41", "fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 60.0, "toneladas": 2100.0},
            ],
            fila_header=1,
        )
        prev2 = fc.previsualizar_excel("nueva_4041.xlsx", xlsx_4041, modo="merge_selectivo", forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(prev2["valido"])
        self.assertEqual([x["campania"] for x in prev2["campaniasNuevas"]], ["40/41"])
        self.assertEqual(prev2["campaniasConservadas"], ["26/27", "27/28"])

        fc.aplicar_excel("nueva_4041.xlsx", xlsx_4041, modo="merge_selectivo", forecast_dir=self.fdir, db_path=self.db)
        datos2 = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        self.assertEqual(datos2["meta"]["campanias"], ["26/27", "27/28", "40/41"])
        self.assertAlmostEqual(datos2["meta"]["totales_control"]["40/41"]["acp_t"], 2100.0, places=4)
        # Verificar que las semanas parciales (Sem 40, Sem 1) quedaron alineadas al orden canónico (24 y 37)
        f4041 = next(f for f in datos2["filas"] if f["campania"] == "40/41")
        sems_4041 = dict(datos2["semanasPorFila"][str(f4041["fila_id"])])
        self.assertAlmostEqual(sems_4041[24], 2100.0 * 0.6, places=4)
        self.assertAlmostEqual(sems_4041[37], 2100.0 * 0.4, places=4)

    def test_04_puente_proceso_agrupa_tramos_mapea_semanas_y_protege_qali(self):
        # Escenario con 2 tramos del mismo bloque (ACP Mód 1 Sekoya Pop) + 1 bloque nuevo, SIN Qali
        payload_base = {
            "campania": "26/27",
            "fuente_nombre": "Escenario Poda Temprana",
            "alcance_version": "OPERACIONES",
            "conservar_bloques_solo_forecast": True,
            "filas_operaciones": [
                {"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 30.0, "plantas": 180000.0, "toneladas": 650.0, "poda": 18, "semanas": {"18": 50.0, "52": 400.0, "1": 200.0}},
                {"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 20.0, "plantas": 120000.0, "toneladas": 450.0, "poda": 20, "semanas": {"52": 250.0, "17": 200.0}},
                {"fundo": "ACP", "modulo": "99", "variedad": "Nueva Var", "condicion": "Orgánico", "ha": 10.0, "plantas": 60000.0, "toneladas": 150.0, "semanas": {"40": 150.0}},
            ],
        }
        prev = fc.previsualizar_puente(payload_base, forecast_dir=self.fdir, db_path=self.db)
        # Forecast 26/27 tenía 1000 (ACP) + 300 (Qali) = 1300 t.
        # Nuevo: 1100 (ACP M1) + 150 (ACP M99) + 300 (Qali conservado) = 1550 t => delta = +250 t.
        self.assertAlmostEqual(prev["resumen"]["t_forecast"], 1300.0, places=4)
        self.assertAlmostEqual(prev["resumen"]["t_resultado_final"], 1550.0, places=4)
        self.assertAlmostEqual(prev["resumen"]["delta_t"], 250.0, places=4)
        # Consistencia matemática: suma de delta_t de filasDiff == resumen.delta_t
        self.assertAlmostEqual(sum(r["delta_t"] for r in prev["filasDiff"]), prev["resumen"]["delta_t"], places=4)

        estados = {(r["fundo"], r["modulo"]): r["estado"] for r in prev["filasDiff"]}
        self.assertEqual(estados[("ACP", "1")], "modificado")
        self.assertEqual(estados[("ACP", "99")], "nuevo")
        self.assertEqual(estados[("Qali", "Q1")], "solo_forecast_conservado")

        # Aplicar con conservar_bloques_solo_forecast=True y validar mapeo de semanas y herencia ENOS
        fc.aplicar_puente(payload_base, forecast_dir=self.fdir, db_path=self.db)
        datos = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["26/27"]["acp_t"], 1250.0, places=4)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["26/27"]["qali_t"], 300.0, places=4)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["26/27"]["wl_t"], 1250.0, places=4)

        fila_m1 = next(f for f in datos["filas"] if f["campania"] == "26/27" and f["fundo"] == "ACP" and f["modulo"] == "1")
        self.assertEqual(fila_m1["fase_enos"], "Fuerte (Base castigada)")  # normalizar_enos unifica «Fuerte (revisar)»
        self.assertAlmostEqual(fila_m1["impacto"], 0.8, places=4)
        sems_m1 = dict(datos["semanasPorFila"][str(fila_m1["fila_id"])])
        # Sem 18 -> orden 2, Sem 52 -> orden 36, Sem 1 -> orden 37, Sem 17 -> orden 53
        self.assertAlmostEqual(sems_m1[2], 50.0, places=4)
        self.assertAlmostEqual(sems_m1[36], 650.0, places=4)
        self.assertAlmostEqual(sems_m1[37], 200.0, places=4)
        self.assertAlmostEqual(sems_m1[53], 200.0, places=4)

        # El puente ya no puede borrar bloques del Forecast: conservar_bloques_solo_forecast=False se rechaza (422)
        payload_sin_qali = {**payload_base, "conservar_bloques_solo_forecast": False}
        with self.assertRaises(fc.CorteInvalido) as ctx_borrar:
            fc.previsualizar_puente(payload_sin_qali, forecast_dir=self.fdir, db_path=self.db)
        self.assertEqual(ctx_borrar.exception.codigo, 422)

        # Valores negativos rechazados con 422
        payload_malo = {
            **payload_base,
            "filas_operaciones": [{"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": -5.0, "toneladas": 100.0}],
        }
        with self.assertRaises(fc.CorteInvalido) as ctx:
            fc.previsualizar_puente(payload_malo, forecast_dir=self.fdir, db_path=self.db)
        self.assertEqual(ctx.exception.codigo, 422)

    def test_05_diferencias_restaurar_eliminar_y_candado_409(self):
        fc.asegurar_v2(forecast_dir=self.fdir, db_path=self.db)
        inicial = fc.listar_cortes(forecast_dir=self.fdir, db_path=self.db)["cortes"][0]

        # Modificar 27/28 via puente
        fc.aplicar_puente(
            {
                "campania": "27/28",
                "fuente_nombre": "Ajuste Q4",
                "filas_operaciones": [{"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 50.0, "plantas": 300000.0, "toneladas": 1800.0}],
            },
            forecast_dir=self.fdir,
            db_path=self.db,
        )
        diff = fc.diferencias_corte(inicial["corte_id"], forecast_dir=self.fdir, db_path=self.db)
        c2728 = next(x for x in diff["porCampania"] if x["campania"] == "27/28")
        self.assertAlmostEqual(c2728["delta_t"], 600.0, places=4)

        # Restaurar corte inicial
        rest = fc.restaurar_corte(inicial["corte_id"], forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(rest["ok"])
        datos = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["27/28"]["acp_t"], 1200.0, places=4)

        # Eliminar el corte activo debe fallar con 400
        activo_id = datos["corteActivo"]["corte_id"]
        with self.assertRaises(fc.CorteInvalido) as ctx:
            fc.eliminar_corte(activo_id, forecast_dir=self.fdir, db_path=self.db)
        self.assertEqual(ctx.exception.codigo, 400)

        # Eliminar un corte inactivo debe funcionar y mantener 5 parquets
        cortes_ahora = fc.listar_cortes(forecast_dir=self.fdir, db_path=self.db)["cortes"]
        inactivo = next(c for c in cortes_ahora if not c["es_activo"])
        elim = fc.eliminar_corte(inactivo["corte_id"], forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(elim["ok"])
        self.assertEqual(len(self._contar_parquets()), 5)

        # Candado concurrente -> Ocupado
        with fc.operacion():
            with self.assertRaises(fc.Ocupado):
                with fc.operacion():
                    pass

    def test_07_parser_se_detiene_en_segunda_tabla_de_bd_ara(self):
        """Bajo la tabla principal, BD_ARA puede traer otra tabla con su propio encabezado «Año | Criterio | …» (curvas del Wish List):
        el lector termina ahí en vez de leerla como bloques (antes fallaba con «Plantas: 'HORTIFRUT'»)."""
        raw = _crear_excel_bd_ara([
            {"campania": "26/27", "fundo": "ACP", "modulo": "1", "variedad": "Ventura", "condicion": "Convencional", "ha": 10.0, "toneladas": 100.0},
        ])
        wb = openpyxl.load_workbook(io.BytesIO(raw))
        ws = wb["BD_ARA"]
        ws.cell(row=11, column=1, value="Año")
        ws.cell(row=11, column=2, value="Criterio")
        ws.cell(row=12, column=1, value=26)
        ws.cell(row=12, column=2, value="Camp. 26/27")
        ws.cell(row=12, column=3, value="WISH LIST")
        ws.cell(row=12, column=15, value="HORTIFRUT")  # columna «Plantas» de la tabla principal
        buf = io.BytesIO()
        wb.save(buf)
        prev = fc.previsualizar_excel("dos_tablas.xlsx", buf.getvalue(), forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(prev["valido"], prev["errores"])
        self.assertEqual(prev["filasArchivo"], 1)

    def test_08_puente_sin_cambios_no_crea_corte(self):
        """Un escenario que no cambia nada (snapshot) no puede pisar el Forecast: la vista previa dice sin_cambios y aplicar da 422."""
        fc.asegurar_v2(forecast_dir=self.fdir, db_path=self.db)
        datos = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        num_por_orden = {s["orden"]: s["num"] for s in datos["semanasCatalogo"]}
        f = next(x for x in datos["filas"] if x["campania"] == "27/28" and x["fundo"] == "ACP")
        payload = {
            "campania": "27/28",
            "fuente_nombre": "Snapshot sin cambios",
            "alcance_version": "OPERACIONES",
            "conservar_bloques_solo_forecast": True,
            "filas_operaciones": [{
                "fundo": f["fundo"], "modulo": f["modulo"], "variedad": f["variedad"], "condicion": f["condicion"],
                "ha": f["ha"], "plantas": f["plantas"], "toneladas": f["toneladas"],
                "semanas": {str(num_por_orden[o]): t for o, t in datos["semanasPorFila"][str(f["fila_id"])]},
            }],
        }
        prev = fc.previsualizar_puente(payload, forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(prev["resumen"]["sin_cambios"])
        antes = len(fc.listar_cortes(forecast_dir=self.fdir, db_path=self.db)["cortes"])
        with self.assertRaises(fc.CorteInvalido) as ctx:
            fc.aplicar_puente(payload, forecast_dir=self.fdir, db_path=self.db)
        self.assertEqual(ctx.exception.codigo, 422)
        self.assertEqual(len(fc.listar_cortes(forecast_dir=self.fdir, db_path=self.db)["cortes"]), antes)

        # Con un cambio real sí se publica
        payload["filas_operaciones"][0]["toneladas"] = f["toneladas"] + 50.0
        payload["filas_operaciones"][0]["semanas"] = {"40": f["toneladas"] + 50.0}
        self.assertFalse(fc.previsualizar_puente(payload, forecast_dir=self.fdir, db_path=self.db)["resumen"]["sin_cambios"])

    def test_09_puente_aplica_enos_del_forecast(self):
        """Lo publicado llega sin clima: el Forecast le aplica su impacto ENOS (bloque existente o Hoja4 si es nuevo); una fase bloqueada no."""
        base = [
            {"campania": "28/29", "version": "OPERACIONES", "fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop",
             "condicion": "Convencional", "fase_enos": "Niña Fuerte", "impacto": 1.15},
            {"campania": "26/27", "version": "OPERACIONES", "fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop",
             "condicion": "Convencional", "fase_enos": "Fuerte (Base castigada)", "impacto": 0.8},
        ]
        params = [{"variedad": "Apex", "edad_campania": 3, "f_neutro": 1.0, "f_nino_mod": 0.9, "f_nino_fuerte": 0.85,
                   "f_nino_muy_fuerte": 0.8, "f_nina_fuerte": 1.1, "f_nina_muy_fuerte": 1.1}]
        bloque = lambda var, mod: {"fundo": "ACP", "modulo": mod, "variedad": var, "condicion": "Convencional",
                                   "ha": 10.0, "plantas": 50000.0, "toneladas": 100.0, "semanas": {"40": 100.0}}
        pl = lambda camp, filas: {"campania": camp, "alcance_version": "OPERACIONES", "conservar_bloques_solo_forecast": True, "filas_operaciones": filas}

        _, _, _, _, filas, sems, _ = fc._normalizar_puente_payload(pl("28/29", [bloque("Sekoya Pop", "1"), bloque("Apex", "8")]), base, params)
        por_var = {f["variedad"]: f for f in filas}
        self.assertAlmostEqual(por_var["Sekoya Pop"]["toneladas"], 115.0, places=6)  # 100 × 1,15 del bloque del Forecast
        self.assertAlmostEqual(por_var["Sekoya Pop"]["kg_planta"], 2.0, places=6)  # kg/planta base: 115 t / 50.000 plantas / 1,15
        self.assertAlmostEqual(por_var["Apex"]["toneladas"], 110.0, places=6)  # bloque nuevo: Hoja4 Apex Niña Fuerte 1,10
        self.assertAlmostEqual(sum(s["toneladas"] for s in sems if s["fila_id"] == por_var["Sekoya Pop"]["fila_id"]), 115.0, places=6)

        _, _, _, _, filas_b, _, _ = fc._normalizar_puente_payload(pl("26/27", [bloque("Sekoya Pop", "1")]), base, params)
        self.assertAlmostEqual(filas_b[0]["toneladas"], 100.0, places=6)  # «Fuerte» bloqueada: no se vuelve a castigar

    def test_06_escenarios_estrategicos_fase2_crud(self):
        fc.asegurar_v2(forecast_dir=self.fdir, db_path=self.db)
        self.assertEqual(fa.listar_escenarios_forecast(forecast_dir=self.fdir, db_path=self.db), [])

        esc = fa.guardar_escenario_forecast(
            {
                "nombre": "Estrés Niño Fuerte 27/28",
                "descripcion": "Simulación climática adversa",
                "color": "#d97706",
                "config": {
                    "enosPorCampania": {"27/28": "Niño Fuerte"},
                    "paramOverrides": {"Sekoya Pop|2": {"f_nino_fuerte": 0.72}},
                    "proyectos": {"incluirQali": True, "incluirNuevaVariedad": False, "tercerosActivo": False, "tercerosTon": 0},
                },
                "resumen": {"deltaComercialT": -320.5},
            },
            forecast_dir=self.fdir,
            db_path=self.db,
        )
        eid = esc["escenario_id"]
        self.assertEqual(len(fa.listar_escenarios_forecast(forecast_dir=self.fdir, db_path=self.db)), 1)
        # Invariante: sigue habiendo exactamente 5 archivos .parquet
        self.assertEqual(len(self._contar_parquets()), 5)

        # Actualizar mismo escenario
        esc2 = fa.guardar_escenario_forecast(
            {
                "escenario_id": eid,
                "nombre": "Estrés Niño Fuerte 27/28 v2",
                "descripcion": "Actualizado",
                "config": {"enosPorCampania": {"27/28": "Niño Muy Fuerte"}},
            },
            forecast_dir=self.fdir,
            db_path=self.db,
        )
        self.assertEqual(esc2["escenario_id"], eid)
        self.assertEqual(esc2["nombre"], "Estrés Niño Fuerte 27/28 v2")

        # Eliminar escenario
        elim = fa.eliminar_escenario_forecast(eid, forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(elim["ok"])
        self.assertEqual(fa.listar_escenarios_forecast(forecast_dir=self.fdir, db_path=self.db), [])
        with self.assertRaises(KeyError):
            fa.eliminar_escenario_forecast(eid, forecast_dir=self.fdir, db_path=self.db)


if __name__ == "__main__":
    unittest.main()
