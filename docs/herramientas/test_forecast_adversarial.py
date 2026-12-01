"""
Suite Adversarial / Destructiva (Modelo Elephant-Goldfish) para:
  - forecast_arandano.py
  - forecast_cortes.py
  - servidor.py (/api/forecast/* HTTP + Seguridad)

Diseñada específicamente para INTENTAR ROMPER el sistema en un directorio temporal
aislado (nunca toca `datos/` real).
"""

import base64
import http.client
import io
import json
import os
import socket
import tempfile
import threading
import unittest
from unittest import mock

import openpyxl

import forecast_arandano as fa
import forecast_cortes as fc
import servidor


def _excel_custom(headers, rows, extra_sheets=None):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "BD_ARA"
    for c_i, h in enumerate(headers, start=1):
        ws.cell(row=1, column=c_i, value=h)
    for r_i, row in enumerate(rows, start=2):
        for c_i, v in enumerate(row, start=1):
            ws.cell(row=r_i, column=c_i, value=v)
    for sname, srows in (extra_sheets or {}).items():
        ws2 = wb.create_sheet(sname)
        for r_i, row in enumerate(srows, start=1):
            for c_i, v in enumerate(row, start=1):
                ws2.cell(row=r_i, column=c_i, value=v)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _base_excel():
    headers = [
        "Año", "Campaña", "Fundo", "Opción", "Mód", "Variedad",
        "Condición", "VERSIÓN", "Licenciatario", "ha", "kg/Planta",
        "Fase ENOS", "Impacto", "Kg/planta Ajustado", "Plantas", "t",
        "t/ha", "Poda", "N° Campaña", "Sem 40", "Sem 1",
    ]
    rows = [
        [26, "Camp. 26/27", "ACP", "A", "1", "Sekoya Pop", "Convencional", "OPERACIONES", "FALL CREEK", 50.0, 3.0, "Neutro", 1.0, 3.0, 300000.0, 900.0, 18.0, 20, 2, 500.0, 400.0],
        [26, "Camp. 26/27", "Qali", "A", "Q1", "Biloxi", "Orgánico", "OPERACIONES", "LIBRE", 20.0, 2.5, "Neutro", 1.0, 2.5, 100000.0, 250.0, 12.5, 22, 3, 150.0, 100.0],
        [26, "Camp. 26/27", "Wish List", "A", "", "Sekoya Pop", "Convencional", "COMERCIAL", "FALL CREEK", 1.0, None, "", None, None, None, 1100.0, None, None, None, 600.0, 500.0],
    ]
    hoja4 = [
        ["Variedad", "Campaña", "Plantas/Ha", "Kg/Plt Conv", "t/ha Conv", "Kg/Plt Org", "t/ha Org", "Neutro", "Niño Mod", "Niño Fuerte", "Niño Muy Fuerte", "Niña Fuerte", "Niña Muy Fuerte"],
        ["Sekoya Pop", 2, 6000, 3.5, 21.0, 3.0, 18.0, 1.0, 0.8, 0.75, 0.65, 1.15, 1.15],
    ]
    return _excel_custom(headers, rows, {"Hoja4": hoja4})


class TestForecastAdversarialBackend(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.fdir = os.path.join(self.tmp.name, "forecast")
        self.db = os.path.join(self.tmp.name, "forecast_arandano.db")
        os.makedirs(self.fdir, exist_ok=True)
        fc.aplicar_excel("base.xlsx", _base_excel(), modo="reemplazar_todo", nombre_corte="Base", forecast_dir=self.fdir, db_path=self.db)

    def tearDown(self):
        self.tmp.cleanup()

    def test_A01_semanas_duplicadas_52_53_y_sem_poda_no_rompen_sqlite(self):
        # 1) Excel con Sem 52 + Sem 53 (ambas -> orden_sem=36) + columna distractora "Sem Poda"
        xlsx = _excel_custom(
            ["Año", "Campaña", "Fundo", "Mód", "Variedad", "Condición", "VERSIÓN", "ha", "t", "Sem Poda", "Sem 52", "Sem 53"],
            [[27, "Camp. 27/28", "ACP", "1", "Sekoya Pop", "Convencional", "OPERACIONES", 10.0, 150.0, 22, 100.0, 50.0]],
        )
        fc.aplicar_excel("dup_sem.xlsx", xlsx, modo="merge_selectivo", forecast_dir=self.fdir, db_path=self.db)
        datos = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        f27 = next(f for f in datos["filas"] if f["campania"] == "27/28")
        sems = dict(datos["semanasPorFila"][str(f27["fila_id"])])
        # Sem 52 + Sem 53 agregadas en orden_sem=36 -> 150.0, y "Sem Poda" (22) NO se ingesta como semana
        self.assertAlmostEqual(sems[36], 150.0, places=4)
        self.assertAlmostEqual(sum(sems.values()), 150.0, places=4)

        # 2) Puente filas_wl con semanas 52 y 53 en el mismo bloque
        fc.aplicar_puente(
            {
                "campania": "26/27",
                "fuente_nombre": "WL 52+53",
                "alcance_version": "OPERACIONES_Y_WL",
                "filas_operaciones": [
                    {"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 50.0, "plantas": 300000.0, "toneladas": 900.0, "semanas": {"52": 500.0, "53": 400.0}}
                ],
                "filas_wl": [
                    {"condicion": "Convencional", "variedad": "SEKOYA", "toneladas": 150.0, "semanas": {"52": 100.0, "53": 50.0}}
                ],
            },
            forecast_dir=self.fdir,
            db_path=self.db,
        )
        datos2 = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        self.assertIsNotNone(datos2)

    def test_A02_nan_inf_y_negativos_en_excel_rechazados_sin_corromper_almacen(self):
        for bad_t, bad_ha, bad_sem in [("NaN", 10.0, 5.0), ("Infinity", 10.0, 5.0), (10.0, -5.0, 5.0), (-10.0, 5.0, -10.0)]:
            xlsx = _excel_custom(
                ["Año", "Campaña", "Fundo", "Mód", "Variedad", "Condición", "VERSIÓN", "ha", "t", "Sem 40"],
                [[27, "Camp. 27/28", "ACP", "1", "Sekoya Pop", "Convencional", "OPERACIONES", bad_ha, bad_t, bad_sem]],
            )
            prev = fc.previsualizar_excel("malo.xlsx", xlsx, forecast_dir=self.fdir, db_path=self.db)
            self.assertFalse(prev["valido"], f"Debió rechazar ({bad_t}, {bad_ha}, {bad_sem})")
            with self.assertRaises(fc.CorteInvalido) as ctx:
                fc.aplicar_excel("malo.xlsx", xlsx, forecast_dir=self.fdir, db_path=self.db)
            self.assertEqual(ctx.exception.codigo, 422)

        # El almacén original debe seguir 100% intacto y serializable en JSON estricto
        datos = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        json.dumps(datos, allow_nan=False)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["26/27"]["acp_t"], 900.0, places=4)

    def test_A03_puente_condicion_vacia_no_duplica_bloque_existente(self):
        payload = {
            "campania": "26/27",
            "fuente_nombre": "Cond Vacia",
            "conservar_bloques_solo_forecast": True,
            "filas_operaciones": [
                {"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "", "ha": 50.0, "plantas": 300000.0, "toneladas": 1200.0}
            ],
        }
        prev = fc.previsualizar_puente(payload, forecast_dir=self.fdir, db_path=self.db)
        # Base tenía 900 (ACP) + 250 (Qali) = 1150 -> debe quedar 1200 + 250 = 1450 (delta +300, NO +1200!)
        self.assertAlmostEqual(prev["resumen"]["t_resultado_final"], 1450.0, places=4)
        self.assertAlmostEqual(prev["resumen"]["delta_t"], 300.0, places=4)
        self.assertAlmostEqual(sum(r["delta_t"] for r in prev["filasDiff"]), prev["resumen"]["delta_t"], places=4)

        fc.aplicar_puente(payload, forecast_dir=self.fdir, db_path=self.db)
        datos = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        self.assertAlmostEqual(datos["meta"]["totales_control"]["26/27"]["acp_t"], 1200.0, places=4)

    def test_A04_puente_rechaza_inf_negativos_en_lista_bool_y_acepta_o_rechaza_wl_lista_sin_500(self):
        # 1) semanas lista con Infinity -> debe lanzar CorteInvalido(422) y NO tocar disco
        bad_list = {
            "campania": "26/27",
            "filas_operaciones": [
                {"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 10.0, "toneladas": 10.0, "semanas": [[40, float("inf")]]}
            ],
        }
        with self.assertRaises(fc.CorteInvalido) as ctx:
            fc.aplicar_puente(bad_list, forecast_dir=self.fdir, db_path=self.db)
        self.assertEqual(ctx.exception.codigo, 422)

        # 2) semanas lista con negativo -> 422
        bad_neg = {
            "campania": "26/27",
            "filas_operaciones": [
                {"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 10.0, "toneladas": 10.0, "semanas": [[40, -5.0]]}
            ],
        }
        with self.assertRaises(fc.CorteInvalido) as ctx2:
            fc.previsualizar_puente(bad_neg, forecast_dir=self.fdir, db_path=self.db)
        self.assertEqual(ctx2.exception.codigo, 422)

        # 3) ha tipo bool o dict -> 422 (no TypeError 500 ni aceptar True como 1.0)
        for bad_val in (True, {}, "abc"):
            p = {
                "campania": "26/27",
                "filas_operaciones": [{"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": bad_val, "toneladas": 10.0}],
            }
            with self.assertRaises(fc.CorteInvalido) as ctx3:
                fc.previsualizar_puente(p, forecast_dir=self.fdir, db_path=self.db)
            self.assertEqual(ctx3.exception.codigo, 422)

        # 4) filas_wl con semanas formato lista NO debe crashear con AttributeError (500)
        wl_list = {
            "campania": "26/27",
            "alcance_version": "OPERACIONES_Y_WL",
            "filas_operaciones": [{"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 50.0, "toneladas": 900.0}],
            "filas_wl": [{"condicion": "Convencional", "variedad": "SEKOYA", "toneladas": 100.0, "semanas": [[40, 100.0]]}],
        }
        prev = fc.previsualizar_puente(wl_list, forecast_dir=self.fdir, db_path=self.db)
        self.assertIn("resumen", prev)

    def test_A05_parser_excel_2026_2027_fila_total_hoja4_basura_y_zip_corrupto(self):
        # 1) "Camp. 2026/2027" debe normalizar a "26/27" (NUNCA "26/20")
        self.assertEqual(fa.normalizar_campania("Camp. 2026/2027", None), "26/27")
        self.assertEqual(fa.normalizar_campania("2028/2029", None), "28/29")

        # 2) Fila resumen "Total general" sin campaña NO debe ingerirse como campaña ""
        #    y Hoja4 basura sin encabezados válidos NO debe borrar los parámetros ENOS vigentes
        xlsx = _excel_custom(
            ["Año", "Campaña", "Fundo", "Mód", "Variedad", "Condición", "VERSIÓN", "ha", "t", "Sem 40"],
            [
                [27, "Camp. 2027/2028", "ACP", "1", "Sekoya Pop", "Convencional", "OPERACIONES", 10.0, 200.0, 200.0],
                [None, None, "Total general", None, None, None, None, 10.0, 200.0, 200.0],
            ],
            extra_sheets={"Hoja4": [["Nota borrador", 1, "texto"]]},
        )
        prev = fc.previsualizar_excel("con_total.xlsx", xlsx, forecast_dir=self.fdir, db_path=self.db)
        self.assertTrue(prev["valido"])
        self.assertEqual([c["campania"] for c in prev["campaniasNuevas"]], ["27/28"])
        self.assertFalse(prev["actualizaHoja4"], "Una Hoja4 borrador no debe pisar parámetros ENOS oficiales")

        fc.aplicar_excel("con_total.xlsx", xlsx, forecast_dir=self.fdir, db_path=self.db)
        datos = fa.leer_forecast_api(db_path=self.db, forecast_dir=self.fdir)
        self.assertNotIn("", datos["meta"]["totales_control"])
        self.assertGreater(len(datos["paramEnos"]), 0)

        # 3) Bytes no-ZIP en aplicar_excel -> CorteInvalido(422), NO BadZipFile 500
        with self.assertRaises(fc.CorteInvalido) as ctx:
            fc.aplicar_excel("roto.xlsx", b"esto-no-es-un-zip", forecast_dir=self.fdir, db_path=self.db)
        self.assertEqual(ctx.exception.codigo, 422)

    def test_A07_poda_mismo_segundo_conserva_cortes_mas_recientes(self):
        # Congelar tiempo para generar sufijos -2 .. -12 en el mismo segundo
        fixed_now = fa.datetime.datetime(2026, 11, 23, 16, 0, 0)
        with mock.patch("forecast_cortes.dt.datetime") as mdt:
            mdt.now.return_value = fixed_now
            for i in range(1, 13):
                fc.aplicar_puente(
                    {
                        "campania": "26/27",
                        "fuente_nombre": "MismoSegundo",
                        "filas_operaciones": [
                            {"fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop", "condicion": "Convencional", "ha": 50.0, "plantas": 300000.0, "toneladas": 900.0 + i * 10.0}
                        ],
                    },
                    forecast_dir=self.fdir,
                    db_path=self.db,
                )
        lista = fc.listar_cortes(forecast_dir=self.fdir, db_path=self.db)["cortes"]
        autos = [c for c in lista if c["tipo"] == "automatico"]
        # Deben sobrevivir los 6 más recientes (1 activo = 1020 t + 5 inactivos = 970..1010 t)
        acp_tons = sorted(round(c["totales"]["26/27"]["acp_t"], 1) for c in autos)
        self.assertEqual(acp_tons, [970.0, 980.0, 990.0, 1000.0, 1010.0, 1020.0])

    def test_A08_concurrencia_escenarios_sin_lost_updates_y_sin_nan(self):
        errores = []

        def worker(i):
            try:
                fa.guardar_escenario_forecast(
                    {"nombre": f"Escenario {i}", "config": {"enosPorCampania": {"26/27": "Neutro"}}},
                    forecast_dir=self.fdir,
                    db_path=self.db,
                )
            except Exception as e:
                errores.append(e)

        hilos = [threading.Thread(target=worker, args=(i,)) for i in range(10)]
        for t in hilos:
            t.start()
        for t in hilos:
            t.join()
        self.assertEqual(errores, [])
        self.assertEqual(len(fa.listar_escenarios_forecast(forecast_dir=self.fdir, db_path=self.db)), 10)

        # Escenario con NaN/Infinity debe rechazarse (nunca contaminar forecast_escenarios.json)
        with self.assertRaises(ValueError):
            fa.guardar_escenario_forecast(
                {"nombre": "Veneno", "config": {"proyectos": {"tercerosTon": float("nan")}}},
                forecast_dir=self.fdir,
                db_path=self.db,
            )


class TestForecastAdversarialHTTP(unittest.TestCase):
    """Pruebas HTTP reales contra ThreadingHTTPServer en puerto efímero 0 y directorio temporal aislado."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.fdir = os.path.join(self.tmp.name, "forecast")
        self.db = os.path.join(self.tmp.name, "forecast_arandano.db")
        os.makedirs(self.fdir, exist_ok=True)
        _orig_apl_x("base.xlsx", _base_excel(), modo="reemplazar_todo", nombre_corte="Base HTTP", forecast_dir=self.fdir, db_path=self.db)

        # Redirigir llamadas default de servidor.py al directorio temporal aislado
        self.patches = [
            mock.patch.object(fa, "FORECAST_DIR", self.fdir),
            mock.patch.object(fa, "FORECAST_DB", self.db),
            mock.patch.object(fa, "leer_forecast_api", side_effect=lambda corte_id=None, **kw: _orig_leer(db_path=self.db, corte_id=corte_id, forecast_dir=self.fdir)),
            mock.patch.object(fa, "listar_escenarios_forecast", side_effect=lambda **kw: _orig_list_esc(forecast_dir=self.fdir, db_path=self.db)),
            mock.patch.object(fa, "guardar_escenario_forecast", side_effect=lambda p, **kw: _orig_save_esc(p, forecast_dir=self.fdir, db_path=self.db)),
            mock.patch.object(fa, "eliminar_escenario_forecast", side_effect=lambda eid, **kw: _orig_del_esc(eid, forecast_dir=self.fdir, db_path=self.db)),
            mock.patch.object(fc, "listar_cortes", side_effect=lambda **kw: _orig_list_c(forecast_dir=self.fdir, db_path=self.db)),
            mock.patch.object(fc, "guardar_corte_oficial", side_effect=lambda n, m="", **kw: _orig_save_c(n, m, forecast_dir=self.fdir, db_path=self.db)),
            mock.patch.object(fc, "previsualizar_excel", side_effect=lambda n, b, modo="merge_selectivo", **kw: _orig_prev_x(n, b, modo=modo, forecast_dir=self.fdir, db_path=self.db)),
            mock.patch.object(fc, "aplicar_excel", side_effect=lambda n, b, modo="merge_selectivo", nombre_corte="", motivo="", **kw: _orig_apl_x(n, b, modo=modo, nombre_corte=nombre_corte, motivo=motivo, forecast_dir=self.fdir, db_path=self.db)),
        ]
        for p in self.patches:
            p.start()
            self.addCleanup(p.stop)

        class QuietHandler(servidor.DevHTTPRequestHandler):
            def log_message(self, fmt, *args):
                pass

        self.httpd = servidor.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.port = self.httpd.server_address[1]
        self.th = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.th.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def _req(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            resp = conn.getresponse()
            raw = resp.read()
            return resp.status, resp.getheader("Content-Type") or "", raw
        finally:
            conn.close()

    def test_B01_content_length_negativo_rechazado_400_y_escenarios_exceso_413(self):
        # Socket crudo con Content-Length: -1
        with socket.create_connection(("127.0.0.1", self.port), timeout=5) as sock:
            payload = b'{"nombre":"hack"}'
            req = (
                f"POST /api/forecast/cortes HTTP/1.1\r\n"
                f"Host: 127.0.0.1:{self.port}\r\n"
                f"Content-Type: application/json\r\n"
                f"Content-Length: -1\r\n"
                f"Connection: close\r\n\r\n"
            ).encode("ascii") + payload
            sock.sendall(req)
            sock.shutdown(socket.SHUT_WR)
            resp = b""
            while True:
                chunk = sock.recv(4096)
                if not chunk:
                    break
                resp += chunk
        status_line = resp.split(b"\r\n", 1)[0].decode("latin1")
        self.assertIn(" 400 ", status_line, f"Content-Length: -1 debió ser 400, llegó: {status_line}")

        # Escenarios > 512 KB -> 413 (no 400)
        big = json.dumps({"nombre": "X", "config": {"pad": "A" * (520 * 1024)}}).encode("utf-8")
        st, _, _ = self._req("POST", "/api/forecast/escenarios", body=big, headers={"Content-Type": "application/json"})
        self.assertEqual(st, 413)

    def test_B02_csrf_origin_userinfo_y_content_type_evil_rechazados(self):
        body = b'{"nombre":"CSRF"}'
        for bad_origin in ("https://evil.com", "null", "http://evil.com@localhost", "http://localhost:9999"):
            st, _, _ = self._req("POST", "/api/forecast/cortes", body=body, headers={"Content-Type": "application/json", "Origin": bad_origin})
            self.assertEqual(st, 403, f"Origin malicioso '{bad_origin}' debió devolver 403, llegó {st}")

        for bad_ct in ("text/plain", "application/json-evil", "application/x-www-form-urlencoded"):
            st, _, _ = self._req("POST", "/api/forecast/cortes", body=body, headers={"Content-Type": bad_ct})
            self.assertEqual(st, 415, f"Content-Type '{bad_ct}' debió devolver 415, llegó {st}")

    def test_B03_prefijo_ruta_y_traversal_y_sin_pyarrow(self):
        # /api/forecast_hack/cortes NO debe enrutar a api_forecast
        st, _, _ = self._req("GET", "/api/forecast_hack/cortes")
        self.assertEqual(st, 404)

        # Path traversal bloqueado
        st2, _, _ = self._req("DELETE", "/api/forecast/cortes/..%2F..%2Ftest", body=b"{}", headers={"Content-Type": "application/json"})
        self.assertIn(st2, (400, 404))

        # Sin pyarrow: GET /api/forecast/datos debe devolver 200 leyendo SQLite, y ?corte_id=X debe devolver 501
        with mock.patch.object(servidor, "forecast_cortes", None):
            st3, _, _ = self._req("GET", "/api/forecast/datos?corte_id=abc")
            self.assertEqual(st3, 501)

    def test_B04_type_confusion_base64_y_nan_json_rechazados_sin_500(self):
        for bad_body in (
            b'{"contenido_base64": 12345}',
            b'{"nombre_archivo": 999, "contenido_base64": "AAAA"}',
            b'{"nombre_archivo": "malo.xlsx", "contenido_base64": "bm8tZXMtemlw"}',
        ):
            st, _, _ = self._req("POST", "/api/forecast/cargar/aplicar", body=bad_body, headers={"Content-Type": "application/json"})
            self.assertIn(st, (400, 422), f"Payload {bad_body} devolvió HTTP {st} en vez de 400/422")

        # NaN literal en /api/forecast/escenarios debe ser rechazado (400) y nunca romper GET
        st_nan, _, _ = self._req("POST", "/api/forecast/escenarios", body=b'{"nombre":"Veneno","config":{"x":NaN}}', headers={"Content-Type": "application/json"})
        self.assertEqual(st_nan, 400)


# Guardar referencias originales antes de mock.patch en TestForecastAdversarialHTTP
_orig_leer = fa.leer_forecast_api
_orig_list_esc = fa.listar_escenarios_forecast
_orig_save_esc = fa.guardar_escenario_forecast
_orig_del_esc = fa.eliminar_escenario_forecast
_orig_list_c = fc.listar_cortes
_orig_save_c = fc.guardar_corte_oficial
_orig_prev_x = fc.previsualizar_excel
_orig_apl_x = fc.aplicar_excel


if __name__ == "__main__":
    unittest.main()
