# Forecast Arándano — Cortes Acumulativos Parquet y Puente Proceso → Forecast · Implementation Plan

> **For agentic workers:** Implementing directly task-by-task with TDD (`docs/herramientas/test_forecast_cortes.py`) and live browser verification (`frontend-excellence-workflow` Stages 01–07).

**Goal:** Build operational Excel ingestion (full or partial per campaign), cumulative 5-file Parquet cut versioning (auto + named cuts with pruning, diff, restore, delete), and an auditable `Escenarios y Wish List → Forecast` bridge with block-by-block comparison.

**Architecture:** All Forecast cuts live in a fixed set of 5 `zstd`-compressed Parquet files in `datos/forecast/` partitioned logically by `corte_id`, synced to `datos/forecast_arandano.db` (strictly isolated from `datos/dashboard.db`). Scenario math is never duplicated in Python: `forecastPuente.js` extracts exact adjusted curves from `escenario.js` (`curveForRow` / `baseCurveFor`) and sends them to `/api/forecast/puente/*` for preview and selective merge.

**Tech Stack:** Python 3 (`pyarrow`, `openpyxl`, `sqlite3`, `http.server`), Vanilla JS (`forecastBD.js`, `forecastPuente.js`, `forecast.js`, `escenario.js`, `exportarExcel.js`), HTML5/CSS3 (`index.html`, `styles.css`).

**Spec:** [2026-11-23-forecast-cortes-y-puente-design.md](../specs/2026-11-23-forecast-cortes-y-puente-design.md)

---

### Task 1: Refactor `forecast_arandano.py` for partial Excel parsing & v2 SQLite sync
- [ ] **Files:** Modify `forecast_arandano.py`
- [ ] Auto-detect `BD_ARA` header row within rows `1..15` (finding row containing `Fundo`, `Variedad`, and `t` or `ha`) so both full workbooks (row 8) and clean partial campaign files (row 1) parse identically.
- [ ] Extract reusable helpers `calcular_totales_control(filas)`, `calcular_alertas(filas, param_enos, extra_meta)` and `SEMANA_CATALOGO_STD` (53 weeks `orden_sem 1..53`).
- [ ] Add `forecast_corte` table to `SCHEMA_SQL` and update `sincronizar_sqlite_desde_parquet()` + `leer_forecast_api()` to work seamlessly with v2 (`corte_id`) Parquets via `forecast_cortes.py` (triggering transparent v1→v2 migration automatically).

### Task 2: Create `forecast_cortes.py` (5-Parquet cumulative store, merge, diff, bridge)
- [ ] **Files:** Create `forecast_cortes.py`
- [ ] Implement `Ocupado`, `CorteInvalido`, `operacion()` lock, `MAX_CORTES_AUTOMATICOS = 5`, atomic write helper (`.tmp` → `os.replace` with `compression="zstd"`), and SHA-256 `huella_contenido()`.
- [ ] Implement `asegurar_v2(forecast_dir, db_path)` for automatic one-time migration of existing v1 Parquets into the initial official cut.
- [ ] Implement cut lifecycle: `listar_cortes()`, `leer_corte(corte_id)`, `guardar_corte_oficial(nombre, motivo)`, `diferencias_corte(corte_id, campania)`, `restaurar_corte(corte_id)`, `eliminar_corte(corte_id)`, `podar_automaticos()`.
- [ ] Implement Excel ingestion: `previsualizar_excel(nombre_archivo, raw_bytes, modo)` and `aplicar_excel(nombre_archivo, raw_bytes, modo, nombre_corte, motivo)` with selective merge by `(campania, version)`.
- [ ] Implement Process bridge: `previsualizar_puente(payload)` and `aplicar_puente(payload)` with block grouping, `fase_enos`/`impacto`/`fecha_siembra` inheritance, `conservar_bloques_solo_forecast`, and block-by-block diff.

### Task 3: Automated Python Test Suite (`docs/herramientas/test_forecast_cortes.py`)
- [ ] **Files:** Create `docs/herramientas/test_forecast_cortes.py`
- [ ] Test v1→v2 migration, fixed 5-Parquet file count across 10 cuts, pruning to 5 automatic cuts while keeping all official cuts, selective 1-campaign merge preserving other campaigns & Wish List, adding new campaign `40/41`, Process→Forecast bridge (multi-tramo aggregation, week mapping `1..52 → orden_sem`, `Qali` preservation, block diff), restore & delete guards (`400` on active cut), and concurrency lock (`409`).
- [ ] Run: `python -m unittest docs/herramientas/test_forecast_cortes.py -v` → Expected: ALL PASS.

### Task 4: Expose `/api/forecast/*` endpoints in `servidor.py`
- [ ] **Files:** Modify `servidor.py`
- [ ] Wire `GET`, `POST`, `DELETE` for `/api/forecast/datos`, `/api/forecast/cortes`, `/api/forecast/cortes/<id>/diferencias`, `/api/forecast/cortes/<id>/restaurar`, `/api/forecast/cortes/<id>`, `/api/forecast/cargar/previsualizar`, `/api/forecast/cargar/aplicar`, `/api/forecast/puente/previsualizar`, `/api/forecast/puente/aplicar`.
- [ ] Enforce `host_permitido()`, `rechaza_escritura()`, `25 MB` payload limit for `/cargar/*`, and `forecast_cortes.operacion()` (`409`).
- [ ] Verify `python -m py_compile forecast_arandano.py forecast_cortes.py servidor.py`.

### Task 5: Build Frontend UI (`forecastBD.js`, `forecastPuente.js`, `forecast.js`, `index.html`, `styles.css`)
- [ ] **Files:** Create `forecastPuente.js`; Modify `forecastBD.js`, `forecast.js`, `index.html`, `styles.css`
- [ ] Extend `forecastBD.js` with fetch helpers for all `/api/forecast/*` endpoints and cache invalidation.
- [ ] Implement `forecastPuente.js`: extract campaign rows & 52-week curves directly from `escenario.js` (`baseCurveFor`/`curveForRow`/`podaEfectiva`), render 3 cards inside the new **«Cortes y Puente»** subtab (Actualizar Forecast: *Desde Excel* / *Desde Escenarios y Wish List*, Historial de Cortes, Comparador de Cortes with `.xlsx` export).
- [ ] Wire 5th subtab in `index.html` + `forecast.js`, display active cut badge in `#fcSourceBadge`, add `ForecastView.recargar()`, and style responsively in `styles.css` (`1440 / 1024 / 768 / 375px`).
- [ ] Verify `node --check forecastBD.js forecastPuente.js forecast.js`.

### Task 6: Migration Verification & Live Browser QA (Stages 06–07)
- [ ] Run `python forecast_arandano.py --verificar` to migrate `datos/forecast/` v1→v2 and verify exact 5 `.parquet` files and exact control totals.
- [ ] Restart/confirm local `servidor.py` on port `8791` and verify live in browser across `1440x900`, `1024x768`, `768x1024`, `375x812`: `0` console errors, `0` HTTP `>= 400`, `0 px` horizontal overflow, live bridge preview, cut save/compare/delete round-trip, and Excel export.
