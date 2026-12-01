"""Suite Red-Team Destructiva Ronda 2 (Modelo Elephant-Goldfish) — Backend, Seguridad HTTP y Datos.

Prueba todos los hallazgos de alta severidad descubiertos por los 4 agentes Goldfish
en aislamiento total (TemporaryDirectory + servidor HTTP efímero en puerto 0).
NUNCA escribe en datos/ real del workspace.

Ejecucion:
    python -m unittest docs/herramientas/test_redteam_r2_backend.py -v
"""

from __future__ import annotations

import base64
import functools
import http.client
import io
import json
import math
import os
import sqlite3
import sys
import tempfile
import threading
import unittest
from unittest import mock
import zipfile
from http.server import ThreadingHTTPServer

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import openpyxl  # noqa: E402
import pyarrow.parquet as pq  # noqa: E402

import cosecha_bi  # noqa: E402
import estandarizar_archivo  # noqa: E402
import forecast_arandano as fa  # noqa: E402
import forecast_cortes as fc  # noqa: E402
import servidor  # noqa: E402
import trabajo_bd  # noqa: E402
import versiones_bd  # noqa: E402


def _xlsx_bytes(bd_rows, hoja4_rows=None, headers=None, hoja4_headers=None) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "BD_ARA"
    hdr = headers or [
        "AÑO", "Campaña", "Fundo", "Opción", "Mód.", "Variedad", "Condición",
        "VERSIÓN", "Licenciatario", "ha", "kg/Planta", "Fase ENOS", "Impacto",
        "kg/Planta Ajustado", "Plantas", "t", "t/ha", "Poda", "Acumulado",
        "Validación", "Plantas/ha", "N° Campaña", "Fecha de Siembra",
        "Sem 26", "Sem 40",
    ]
    ws.append(hdr)
    for r in bd_rows:
        ws.append(r)

    if hoja4_rows is not None:
        ws4 = wb.create_sheet("Hoja4")
        ws4.append(hoja4_headers or [
            "Variedad", "Campaña", "Plantas/Ha", "Conv kg/Plt", "Conv t/ha",
            "Org kg/Plt", "Org t/ha", "Neutro", "Niño Mod", "Niño Fuerte",
            "Niño Muy Fuerte", "Niña Fuerte", "Niña Muy Fuerte",
        ])
        for r in hoja4_rows:
            ws4.append(r)

    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


def _fila_bd_valida(
    anio=27, camp="27/28", fundo="ACP", opc="A", mod="1", var="Sekoya Pop",
    cond="Convencional", ver="OPERACIONES", lic="SEKOYA", ha=10.0, kg_plt=5.0,
    enos="Neutro", imp=1.0, kg_aj=5.0, pl=60000.0, ton=300.0, tha=30.0,
    poda=10, acum=300.0, val="OK", pl_ha=6000.0, ncamp=3, fsiembra="2023-05-01",
    s26=100.0, s40=200.0,
):
    return [
        anio, camp, fundo, opc, mod, var, cond, ver, lic, ha, kg_plt, enos,
        imp, kg_aj, pl, ton, tha, poda, acum, val, pl_ha, ncamp, fsiembra,
        s26, s40,
    ]


def _crear_zip_bomba_bytes() -> bytes:
    """ZIP pequeño (< 60 KB) que declara > 120 MB descomprimidos."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        # 125 MB de ceros comprimen en ~125 KB
        zf.writestr("xl/worksheets/sheet1.xml", b"0" * (125 * 1024 * 1024))
    return buf.getvalue()


def _crear_xlsx_xml_corrupto() -> bytes:
    """ZIP válido con estructura .xlsx pero XML interno malformado (dispara ET.ParseError)."""
    raw = _xlsx_bytes([_fila_bd_valida()])
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw), "r") as zin, zipfile.ZipFile(out, "w") as zout:
        for item in zin.infolist():
            if item.filename == "xl/workbook.xml":
                zout.writestr(item, b"<workbook><unclosed")
            else:
                zout.writestr(item, zin.read(item.filename))
    return out.getvalue()


class TestRedTeamR2HTTP(unittest.TestCase):
    """Ataques agresivos contra servidor.py, trabajo_bd.py y versiones_bd.py."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.base = cls.tmp.name
        cls.db_datos = os.path.join(cls.base, "dashboard.db")
        cls.forecast_dir = os.path.join(cls.base, "forecast")
        cls.forecast_db = os.path.join(cls.base, "forecast_arandano.db")
        cls.carpeta_bd = os.path.join(cls.base, "BD")
        os.makedirs(cls.forecast_dir, exist_ok=True)
        os.makedirs(cls.carpeta_bd, exist_ok=True)

        # Sembrar un corte Forecast válido
        raw = _xlsx_bytes(
            [_fila_bd_valida()],
            hoja4_rows=[["Sekoya Pop", 3, 6000, 5.0, 30.0, 4.5, 27.0, 1.0, 0.9, 0.85, 0.8, 1.15, 1.15]],
        )
        xlsx_path = os.path.join(cls.base, "seed.xlsx")
        with open(xlsx_path, "wb") as f:
            f.write(raw)
        filas, sems, params, alertas, meta = fa.extraer_desde_excel(xlsx_path)
        fc.registrar_desde_cli(filas, sems, params, alertas, meta, forecast_dir=cls.forecast_dir, db_path=cls.forecast_db)

        # Inicializar dashboard.db vacío con esquema de trabajo
        trabajo_bd.guardar(cls.db_datos, {"escenarios": []})

        orig_leer = fa.leer_forecast_api
        orig_list_e = fa.listar_escenarios_forecast
        orig_save_e = fa.guardar_escenario_forecast
        orig_del_e = fa.eliminar_escenario_forecast
        orig_list_c = fc.listar_cortes
        orig_save_c = fc.guardar_corte_oficial
        orig_prev_x = fc.previsualizar_excel
        orig_apl_x = fc.aplicar_excel

        cls._patches = [
            mock.patch.object(fa, "FORECAST_DIR", cls.forecast_dir),
            mock.patch.object(fa, "FORECAST_DB", cls.forecast_db),
            mock.patch.object(fa, "leer_forecast_api", side_effect=lambda corte_id=None, **kw: orig_leer(db_path=cls.forecast_db, corte_id=corte_id, forecast_dir=cls.forecast_dir)),
            mock.patch.object(fa, "listar_escenarios_forecast", side_effect=lambda **kw: orig_list_e(forecast_dir=cls.forecast_dir, db_path=cls.forecast_db)),
            mock.patch.object(fa, "guardar_escenario_forecast", side_effect=lambda p, **kw: orig_save_e(p, forecast_dir=cls.forecast_dir, db_path=cls.forecast_db)),
            mock.patch.object(fa, "eliminar_escenario_forecast", side_effect=lambda eid, **kw: orig_del_e(eid, forecast_dir=cls.forecast_dir, db_path=cls.forecast_db)),
            mock.patch.object(fc, "listar_cortes", side_effect=lambda **kw: orig_list_c(forecast_dir=cls.forecast_dir, db_path=cls.forecast_db)),
            mock.patch.object(fc, "guardar_corte_oficial", side_effect=lambda n, m="", **kw: orig_save_c(n, m, forecast_dir=cls.forecast_dir, db_path=cls.forecast_db)),
            mock.patch.object(fc, "previsualizar_excel", side_effect=lambda n, b, modo="merge_selectivo", **kw: orig_prev_x(n, b, modo=modo, forecast_dir=cls.forecast_dir, db_path=cls.forecast_db)),
            mock.patch.object(fc, "aplicar_excel", side_effect=lambda n, b, modo="merge_selectivo", nombre_corte="", motivo="", **kw: orig_apl_x(n, b, modo=modo, nombre_corte=nombre_corte, motivo=motivo, forecast_dir=cls.forecast_dir, db_path=cls.forecast_db)),
        ]
        for p in cls._patches:
            p.start()

        class _TestHandler(servidor.DevHTTPRequestHandler):
            carpeta_bd = cls.carpeta_bd
            db_datos = cls.db_datos
            def log_message(self, *args):
                pass

        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), _TestHandler)
        cls.port = cls.srv.server_address[1]
        cls.thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        for p in cls._patches:
            p.stop()
        cls.tmp.cleanup()

    def _req(self, method: str, path: str, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        hdrs = dict(headers or {})
        try:
            conn.request(method, path, body=body, headers=hdrs)
            resp = conn.getresponse()
            raw = resp.read()
            return resp.status, dict(resp.getheaders()), raw
        finally:
            conn.close()

    def test_R2_S01_no_exponer_bd_parquets_python_ni_listado_directorios(self):
        rutas_prohibidas = [
            "/datos/",
            "/datos/dashboard.db",
            "/datos/forecast/forecast_cortes.parquet",
            "/servidor.py",
            "/trabajo_bd.py",
            "/forecast_cortes.py",
            "/archivos/",
            "/docs/",
            "/.claude/",
        ]
        for ruta in rutas_prohibidas:
            st, _, _ = self._req("GET", ruta)
            self.assertIn(
                st, (403, 404),
                f"FUGA CRÍTICA: GET {ruta} respondió HTTP {st} en vez de 403/404",
            )
            st_h, _, _ = self._req("HEAD", ruta)
            self.assertIn(
                st_h, (403, 404),
                f"FUGA CRÍTICA: HEAD {ruta} respondió HTTP {st_h} en vez de 403/404",
            )
        # Archivos públicos del frontend SÍ deben servir 200
        st_idx, _, _ = self._req("GET", "/index.html")
        self.assertEqual(st_idx, 200, "index.html debe seguir respondiendo 200")
        st_js, _, _ = self._req("GET", "/forecastMotor.js")
        self.assertEqual(st_js, 200, "forecastMotor.js debe seguir respondiendo 200")

    def test_R2_S02_put_trabajo_rechaza_nan_en_extra_content_length_negativo_y_overflow(self):
        # 1) NaN en clave extra de escenario no debe envenenar SQLite ni romper GET /api/trabajo
        body_nan = b'{"escenarios":[{"id":"e_nan","name":"Poison","createdAt":1,"overrides":{},"extraBad":NaN}]}'
        st, _, _ = self._req(
            "PUT", "/api/trabajo", body=body_nan,
            headers={
                "Content-Type": "application/json",
                "Origin": f"http://127.0.0.1:{self.port}",
            },
        )
        self.assertEqual(st, 400, f"PUT /api/trabajo aceptó NaN con status {st}")
        st_get, _, _ = self._req("GET", "/api/trabajo")
        self.assertEqual(st_get, 200, f"GET /api/trabajo quedó roto con {st_get}")

        # 2) Content-Length negativo debe devolver 400 (no rfile.read(-1))
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.putrequest("PUT", "/api/trabajo")
            conn.putheader("Host", f"127.0.0.1:{self.port}")
            conn.putheader("Origin", f"http://127.0.0.1:{self.port}")
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Content-Length", "-1")
            conn.endheaders()
            resp = conn.getresponse()
            resp.read()
            self.assertEqual(resp.status, 400, f"Content-Length:-1 en PUT /api/trabajo devolvió {resp.status}")
        finally:
            conn.close()

        # 3) Entero > 2^63 en createdAt debe devolver 400, nunca 500 OverflowError
        body_ovf = json.dumps({
            "escenarios": [{"id": "e_ovf", "name": "Big", "createdAt": 10**25, "overrides": {}}]
        }).encode()
        st_ovf, _, _ = self._req(
            "PUT", "/api/trabajo", body=body_ovf,
            headers={
                "Content-Type": "application/json",
                "Origin": f"http://127.0.0.1:{self.port}",
            },
        )
        self.assertEqual(st_ovf, 400, f"createdAt=10**25 devolvió {st_ovf} (esperado 400, no 500)")

    def test_R2_S03_origin_puerto_esquema_malformado_prefijo_versiones_y_tipos(self):
        # 1) Origin sin puerto explícito (puerto 80) cuando servidor corre en self.port != 80 -> 403
        st_p80, _, _ = self._req(
            "POST", "/api/forecast/cortes", body=b'{"nombre":"x"}',
            headers={"Content-Type": "application/json", "Origin": "http://localhost"},
        )
        self.assertEqual(st_p80, 403, f"Origin http://localhost (puerto 80) pasó con {st_p80}")

        # 2) Origin https:// en servidor HTTP plano -> 403
        st_https, _, _ = self._req(
            "POST", "/api/forecast/cortes", body=b'{"nombre":"x"}',
            headers={"Content-Type": "application/json", "Origin": f"https://localhost:{self.port}"},
        )
        self.assertEqual(st_https, 403, f"Origin https:// pasó con {st_https}")

        # 3) Origin con puerto inválido (>65535) debe devolver 403 (no crashear conexión)
        st_bad_port, _, _ = self._req(
            "POST", "/api/forecast/cortes", body=b'{"nombre":"x"}',
            headers={"Content-Type": "application/json", "Origin": "http://localhost:99999"},
        )
        self.assertEqual(st_bad_port, 403, f"Origin puerto 99999 devolvió {st_bad_port}")

        # 4) Prefijo /api/versionesHack -> 404 (no 200)
        st_v, _, _ = self._req("GET", "/api/versionesHack")
        self.assertEqual(st_v, 404, f"GET /api/versionesHack devolvió {st_v}")

        # 5) POST /api/versiones con nombre entero (123) -> 400 (no 500 AttributeError)
        st_vn, _, _ = self._req(
            "POST", "/api/versiones", body=b'{"nombre":123}',
            headers={
                "Content-Type": "application/json",
                "Origin": f"http://127.0.0.1:{self.port}",
            },
        )
        self.assertIn(st_vn, (400, 404), f"POST /api/versiones nombre:123 devolvió {st_vn}")

        # 6) Transfer-Encoding: chunked en /api/forecast/cortes -> rechazado (411 o 501), no 200
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.putrequest("POST", "/api/forecast/cortes")
            conn.putheader("Host", f"127.0.0.1:{self.port}")
            conn.putheader("Origin", f"http://127.0.0.1:{self.port}")
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Transfer-Encoding", "chunked")
            conn.endheaders()
            conn.send(b'2\r\n{}\r\n0\r\n\r\n')
            resp = conn.getresponse()
            resp.read()
            self.assertIn(resp.status, (400, 411, 501), f"chunked devolvió {resp.status}")
        finally:
            conn.close()

    def test_R2_S04_zip_bomb_xml_corrupto_y_recursion_escenarios_sin_500(self):
        # 1) XML corrupto dentro de .xlsx válido -> 422 en aplicar (no 500 ET.ParseError)
        bad_xml_b64 = base64.b64encode(_crear_xlsx_xml_corrupto()).decode("ascii")
        st_xml, _, _ = self._req(
            "POST", "/api/forecast/cargar/aplicar",
            body=json.dumps({
                "nombre_archivo": "corrupto.xlsx",
                "contenido_base64": bad_xml_b64,
                "modo": "merge_selectivo",
            }).encode(),
            headers={
                "Content-Type": "application/json",
                "Origin": f"http://127.0.0.1:{self.port}",
            },
        )
        self.assertEqual(st_xml, 422, f"XML corrupto en aplicar devolvió {st_xml} (esperado 422)")

        # 2) ZIP Bomb (>100 MB descomprimido) -> 422 instantáneo (no OOM/500)
        bomb_b64 = base64.b64encode(_crear_zip_bomba_bytes()).decode("ascii")
        st_bomb, _, _ = self._req(
            "POST", "/api/forecast/cargar/aplicar",
            body=json.dumps({
                "nombre_archivo": "bomba.xlsx",
                "contenido_base64": bomb_b64,
                "modo": "merge_selectivo",
            }).encode(),
            headers={
                "Content-Type": "application/json",
                "Origin": f"http://127.0.0.1:{self.port}",
            },
        )
        self.assertEqual(st_bomb, 422, f"ZIP bomb devolvió {st_bomb} (esperado 422)")

        # 3) JSON profundamente anidado (1200 niveles) -> 400 (no 500 RecursionError)
        deep = '{"nombre":"Deep","config":' + '{"a":' * 1200 + '1' + '}' * 1200 + '}'
        st_deep, _, _ = self._req(
            "POST", "/api/forecast/escenarios",
            body=deep.encode(),
            headers={
                "Content-Type": "application/json",
                "Origin": f"http://127.0.0.1:{self.port}",
            },
        )
        self.assertEqual(st_deep, 400, f"JSON 1200 niveles devolvió {st_deep} (esperado 400, no 500)")


class TestRedTeamR2DataPipeline(unittest.TestCase):
    """Fuzzing destructivo del pipeline de datos, Parquets, Excel y Puente."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.fdir = os.path.join(self.tmp.name, "forecast")
        self.fdb = os.path.join(self.tmp.name, "forecast_arandano.db")
        os.makedirs(self.fdir, exist_ok=True)
        raw = _xlsx_bytes(
            [_fila_bd_valida(cond="Orgánico", mod="1", ton=300.0, s26=100.0, s40=200.0)],
            hoja4_rows=[
                ["Sekoya Pop", 3, 6000, 5.0, 30.0, 4.5, 27.0, 1.0, 0.9, 0.85, 0.8, 1.15, 1.15],
                ["Biloxi", 3, 5000, 3.5, 17.5, 3.2, 16.0, 1.0, 0.7, 0.65, 0.53, 1.15, 1.15],
            ],
        )
        self.seed_xlsx = os.path.join(self.tmp.name, "seed.xlsx")
        with open(self.seed_xlsx, "wb") as f:
            f.write(raw)
        filas, sems, params, alertas, meta = fa.extraer_desde_excel(self.seed_xlsx)
        fc.registrar_desde_cli(filas, sems, params, alertas, meta, forecast_dir=self.fdir, db_path=self.fdb)

    def tearDown(self):
        self.tmp.cleanup()

    def test_R2_D01_coma_decimal_espanola_y_errores_formula_excel(self):
        # "1,25" jamás debe convertirse en 125.0
        self.assertAlmostEqual(fa._num("1,25"), 1.25, places=6, msg='"1,25" se corrompió a 125.0')
        self.assertAlmostEqual(fa._num_valido("0,85", "f"), 0.85, places=6)
        self.assertAlmostEqual(fa._num("1,234.56"), 1234.56, places=6)

        # Errores de fórmula Excel (#REF!, #DIV/0!, #VALUE!, #N/A) deben rechazarse explícitamente
        for err_tok in ("#REF!", "#DIV/0!", "#VALUE!", "#N/A", "#NAME?", "#NUM!", "#SPILL!"):
            with self.assertRaises(ValueError, msg=f"_num_valido tragó {err_tok} como None"):
                fa._num_valido(err_tok, "toneladas")
            self.assertEqual(
                fa._str(err_tok), "",
                msg=f"_str ingirió error de fórmula {err_tok} como texto",
            )

    def test_R2_D02_escenarios_json_corrupto_o_null_no_borra_escenarios_previos(self):
        fa.guardar_escenario_forecast({"nombre": "Esc 1", "config": {}}, forecast_dir=self.fdir, db_path=self.fdb)
        fa.guardar_escenario_forecast({"nombre": "Esc 2", "config": {}}, forecast_dir=self.fdir, db_path=self.fdb)

        # Corromper forecast_escenarios.json en disco
        esc_path = os.path.join(self.fdir, "forecast_escenarios.json")
        with open(esc_path, "w", encoding="utf-8") as f:
            f.write("{json truncado")

        # Guardar Esc 3 NO debe destruir Esc 1 y Esc 2 (debe recuperar desde SQLite)
        fa.guardar_escenario_forecast({"nombre": "Esc 3", "config": {}}, forecast_dir=self.fdir, db_path=self.fdb)
        lista = fa.listar_escenarios_forecast(forecast_dir=self.fdir, db_path=self.fdb)
        nombres = {x["nombre"] for x in lista}
        self.assertEqual(nombres, {"Esc 1", "Esc 2", "Esc 3"}, f"Se perdieron escenarios previos: {nombres}")

        # JSON con [null] no debe romper listar ni guardar con 500
        with open(esc_path, "w", encoding="utf-8") as f:
            f.write("[null, 123]")
        lista2 = fa.listar_escenarios_forecast(forecast_dir=self.fdir, db_path=self.fdb)
        self.assertIsInstance(lista2, list)

    def test_R2_D03_fuga_multicultivo_version_desconocida_y_wishlist_en_puente(self):
        # 1) Excel con columna Cultivo="Palta" o VERSIÓN="BORRADOR" no debe contaminar Arándano
        hdrs = [
            "Cultivo", "AÑO", "Campaña", "Fundo", "Opción", "Mód.", "Variedad",
            "Condición", "VERSIÓN", "Licenciatario", "ha", "kg/Planta", "Fase ENOS",
            "Impacto", "kg/Planta Ajustado", "Plantas", "t", "t/ha", "Poda",
            "Acumulado", "Validación", "Plantas/ha", "N° Campaña", "Fecha de Siembra",
            "Sem 26", "Sem 40",
        ]
        raw = _xlsx_bytes(
            [
                ["Arándano"] + _fila_bd_valida(var="Sekoya Pop", ton=300.0),
                ["Palta"] + _fila_bd_valida(var="Hass", ton=999.0),
                ["Arándano"] + _fila_bd_valida(var="Biloxi", ver="BORRADOR", ton=888.0),
            ],
            headers=hdrs,
        )
        p = os.path.join(self.tmp.name, "multicultivo.xlsx")
        with open(p, "wb") as f:
            f.write(raw)
        filas, _, _, _, _ = fa.extraer_desde_excel(p)
        vars_ing = {r["variedad"] for r in filas}
        self.assertNotIn("Hass", vars_ing, "Palta se filtró al Forecast de Arándano")
        self.assertNotIn("Biloxi", vars_ing, "VERSIÓN=BORRADOR se forzó a OPERACIONES")

        # 2) Puente con fundo="Wish List" en filas_operaciones debe rechazarse (422)
        with self.assertRaises(fc.CorteInvalido):
            fc.previsualizar_puente(
                {
                    "campania": "27/28",
                    "fuente_nombre": "Test",
                    "filas_operaciones": [{
                        "fundo": "Wish List", "modulo": "1", "variedad": "Sekoya Pop",
                        "condicion": "Convencional", "ha": 0, "plantas": 0,
                        "toneladas": 200, "semanas": {"40": 200},
                    }],
                },
                forecast_dir=self.fdir,
                db_path=self.fdb,
            )

    def test_R2_D04_normalizacion_campanias_4_digitos_mixtas_e_imposibles(self):
        self.assertEqual(
            estandarizar_archivo.campaign_label(None, "2026/2027"), "26/27",
            "estandarizar_archivo corrompió 2026/2027 a 26/20",
        )
        self.assertEqual(
            fa.normalizar_campania("2026/27", None), "26/27",
            "forecast_arandano descartó 2026/27",
        )
        self.assertEqual(
            fa.normalizar_campania("Camp. 2026/2027", None), "26/27",
        )
        # Campañas imposibles o fechas no deben aceptarse como campañas
        self.assertIsNone(fa.normalizar_campania("26/99", None))
        self.assertIsNone(fa.normalizar_campania("01/05/2026", None))

    def test_R2_D05_sem_auxiliar_hoja4_merge_selectivo_poda_overflow_y_puente_normalizacion(self):
        # 1) Columna auxiliar "Sem 40 %" no debe sumarse a Sem 40
        hdrs = [
            "AÑO", "Campaña", "Fundo", "Opción", "Mód.", "Variedad", "Condición",
            "VERSIÓN", "Licenciatario", "ha", "kg/Planta", "Fase ENOS", "Impacto",
            "kg/Planta Ajustado", "Plantas", "t", "t/ha", "Poda", "Acumulado",
            "Validación", "Plantas/ha", "N° Campaña", "Fecha de Siembra",
            "Sem 26", "Sem 40", "Sem 40 %",
        ]
        raw = _xlsx_bytes([_fila_bd_valida(s26=100.0, s40=200.0) + [0.66]], headers=hdrs)
        p = os.path.join(self.tmp.name, "sem_pct.xlsx")
        with open(p, "wb") as f:
            f.write(raw)
        _, sems, _, _, _ = fa.extraer_desde_excel(p)
        tot_sems = sum(s["toneladas"] for s in sems)
        self.assertAlmostEqual(tot_sems, 300.0, places=4, msg=f"Sem 40 % sumó basura: {tot_sems}")

        # 2) merge_selectivo con 1 variedad en Hoja4 NO debe borrar Biloxi de Hoja4
        raw_parcial = _xlsx_bytes(
            [_fila_bd_valida(camp="40/41", anio=40, ton=150.0, s26=50.0, s40=100.0, acum=150.0)],
            hoja4_rows=[["Nueva Var", 3, 6100, 5.0, 30.5, 4.5, 27.45, 1.0, 0.9, 0.85, 0.8, 1.1, 1.1]],
        )
        res_apl = fc.aplicar_excel(
            "parcial.xlsx",
            raw_parcial,
            modo="merge_selectivo",
            forecast_dir=self.fdir,
            db_path=self.fdb,
        )
        datos = fc.leer_corte_payload(res_apl["corte"]["corte_id"], forecast_dir=self.fdir)
        vars_h4 = {x["variedad"] for x in datos["paramEnos"]}
        self.assertIn("Biloxi", vars_h4, f"merge_selectivo borró Biloxi de Hoja4: {vars_h4}")
        self.assertIn("Nueva Var", vars_h4)

        # 3) poda=1e30 debe rechazarse con CorteInvalido (422) tanto en preview como en apply
        with self.assertRaises(fc.CorteInvalido):
            fc.previsualizar_puente(
                {
                    "campania": "27/28",
                    "fuente_nombre": "Test",
                    "filas_operaciones": [{
                        "fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop",
                        "condicion": "Orgánico", "ha": 10, "plantas": 60000,
                        "toneladas": 300, "poda": 1e30, "semanas": {"40": 300},
                    }],
                },
                forecast_dir=self.fdir,
                db_path=self.fdb,
            )

        # 4) conservar_bloques_solo_forecast="false" (string) no debe volverse True
        with self.assertRaises(fc.CorteInvalido):
            fc.previsualizar_puente(
                {
                    "campania": "27/28",
                    "fuente_nombre": "Test",
                    "conservar_bloques_solo_forecast": "false",
                    "filas_operaciones": [{
                        "fundo": "ACP", "modulo": "1", "variedad": "Sekoya Pop",
                        "condicion": "Orgánico", "ha": 10, "plantas": 60000,
                        "toneladas": 300, "semanas": {"40": 300},
                    }],
                },
                forecast_dir=self.fdir,
                db_path=self.fdb,
            )

        # 5) modulo=1.0 y condicion="Organico" sin tilde deben emparejar con "1"/"Orgánico" (sin duplicar!)
        prev = fc.previsualizar_puente(
            {
                "campania": "27/28",
                "fuente_nombre": "Test",
                "conservar_bloques_solo_forecast": True,
                "filas_operaciones": [{
                    "fundo": "ACP", "modulo": 1.0, "variedad": "Sekoya Pop",
                    "condicion": "Organico", "ha": 10, "plantas": 60000,
                    "toneladas": 310, "semanas": {"40": 310},
                }],
            },
            forecast_dir=self.fdir,
            db_path=self.fdb,
        )
        self.assertAlmostEqual(
            prev["resumen"]["t_resultado_final"], 310.0, places=3,
            msg=f"Duplicación por modulo=1.0/sin tilde: {prev['resumen']['t_resultado_final']}",
        )

    def test_R2_D06_cosecha_bi_nan_huella_none_y_orden_atomico_catalogo_al_final(self):
        # 1) cosecha_bi.poda_normalizada no debe crashear ni devolver 'nan'
        res_poda = cosecha_bi.poda_normalizada(
            {"serie": "ACP", "fundo": "ACP", "campania": 2025, "sem_poda": 10,
             "anio_poda": 2025, "modulo": float("nan"), "variedad": "Biloxi"},
        )
        self.assertIsNone(res_poda, f"modulo=NaN debía descartarse (None), devolvió {res_poda}")
        res_poda_str = cosecha_bi.poda_normalizada(
            {"serie": "ACP", "fundo": "ACP", "campania": 2025, "sem_poda": 10,
             "anio_poda": 2025, "modulo": "M-12", "variedad": "Biloxi"},
        )
        self.assertEqual(res_poda_str["modulo"], "M-12")

        # 2) huella_contenido no debe lanzar TypeError cuando hay valores None
        h = fc.huella_contenido(
            [{"campania": None, "version": None, "fundo": None, "condicion": None,
              "modulo": None, "variedad": None, "ha": 0, "plantas": 0, "toneladas": 0}],
            [],
            [],
        )
        self.assertIsInstance(h, str)

        # 3) _escribir_todo_atomico debe escribir forecast_cortes.parquet al FINAL (tras filas/semanas)
        import inspect
        src = inspect.getsource(fc._escribir_todo_atomico)
        idx_cortes = src.find("ARCHIVO_CORTES")
        idx_filas = src.find("ARCHIVO_FILAS")
        self.assertGreater(
            idx_cortes, idx_filas,
            "forecast_cortes.parquet debe reemplazarse DESPUÉS de forecast_arandano_filas.parquet",
        )


if __name__ == "__main__":
    unittest.main()
