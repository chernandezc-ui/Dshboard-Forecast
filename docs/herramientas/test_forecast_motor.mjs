// Pruebas unitarias automatizadas para ForecastMotor (Fase 2 · ENOS, Hoja4 y Proyectos)
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ForecastMotor = require("../../forecastMotor.js");

const dataBase = {
  meta: { campanias: ["27/28", "28/29", "29/30"] },
  paramEnos: [
    {
      param_id: 1,
      variedad: "Sekoya Pop",
      edad_campania: 3,
      plantas_ha: 6169,
      kg_plt_conv: 5.0,
      t_ha_conv: 30.845,
      kg_plt_org: 4.5,
      t_ha_org: 27.7605,
      f_neutro: 1.0,
      f_nino_mod: 0.8,
      f_nino_fuerte: 0.75,
      f_nino_muy_fuerte: 0.65,
      f_nina_fuerte: 1.15,
      f_nina_muy_fuerte: 1.15,
    },
    {
      param_id: 2,
      variedad: "Nueva Variedad",
      edad_campania: 1,
      plantas_ha: 6100,
      kg_plt_conv: 2.8,
      t_ha_conv: 17.08,
      kg_plt_org: 2.5,
      t_ha_org: 15.25,
      f_neutro: 1.0,
      f_nino_mod: 0.9,
      f_nino_fuerte: 0.85,
      f_nino_muy_fuerte: 0.8,
      f_nina_fuerte: 1.1,
      f_nina_muy_fuerte: 1.1,
    },
  ],
  filas: [
    {
      fila_id: 1,
      anio: 28,
      campania: "28/29",
      fundo: "ACP",
      modulo: "1",
      variedad: "Sekoya Pop",
      condicion: "Convencional",
      version: "OPERACIONES",
      ha: 100,
      plantas: 616900,
      kg_planta: 5.0,
      fase_enos: "Niña Fuerte",
      impacto: 1.15,
      kg_planta_ajustado: 5.75,
      toneladas: 3547.175,
      t_ha: 35.47175,
      num_campania: 4,
    },
    {
      fila_id: 2,
      anio: 28,
      campania: "28/29",
      fundo: "ACP",
      modulo: "2",
      variedad: "Madeira",
      condicion: "Orgánico",
      version: "OPERACIONES",
      ha: 20,
      plantas: 100000,
      kg_planta: 3.0,
      fase_enos: "Niña Fuerte",
      impacto: 1.1,
      kg_planta_ajustado: 3.3,
      toneladas: 330.0,
      t_ha: 16.5,
      num_campania: 3,
    },
    {
      fila_id: 3,
      anio: 29,
      campania: "29/30",
      fundo: "ACP",
      modulo: "13",
      variedad: "Nueva Variedad",
      condicion: "Convencional",
      version: "OPERACIONES",
      ha: 50,
      plantas: 305000,
      kg_planta: 2.8,
      fase_enos: "Neutro",
      impacto: 1.0,
      kg_planta_ajustado: 2.8,
      toneladas: 854.0,
      t_ha: 17.08,
      num_campania: 1,
    },
    {
      fila_id: 4,
      anio: 28,
      campania: "28/29",
      fundo: "Wish List",
      modulo: "",
      variedad: "SEKOYA",
      condicion: "Convencional",
      version: "COMERCIAL",
      ha: 1,
      plantas: 0,
      kg_planta: null,
      fase_enos: "",
      impacto: null,
      kg_planta_ajustado: null,
      toneladas: 3800.0,
      t_ha: null,
      num_campania: null,
    },
  ],
  semanasPorFila: {
    "1": [[24, 2000], [30, 1547.175]],
    "2": [[24, 330]],
    "3": [[24, 854]],
    "4": [[24, 3800]],
  },
};

// 1. Sin cambios -> referencia intacta, 0 deriva
{
  const r = ForecastMotor.simularDataset(dataBase, ForecastMotor.crearConfigVacia());
  assert.equal(r.resumen.activo, false);
  assert.equal(r.data, dataBase);
}

// 2. Cambio de Fase ENOS en 28/29 a Niño Fuerte (Sekoya Pop 0.75, Madeira fallback 0.70, Wish List intacto)
{
  const cfg = ForecastMotor.crearConfigVacia();
  cfg.enosPorCampania["28/29"] = "Niño Fuerte";
  const r = ForecastMotor.simularDataset(dataBase, cfg);
  assert.equal(r.resumen.activo, true);
  const f1 = r.data.filas.find((x) => x.fila_id === 1);
  const f2 = r.data.filas.find((x) => x.fila_id === 2);
  const f4 = r.data.filas.find((x) => x.fila_id === 4);
  // Sekoya Pop: 5.0 * 0.75 * 616900 / 1000 = 2313.375
  assert.ok(Math.abs(f1.toneladas - 2313.375) < 1e-6);
  // Madeira (fuera de Hoja4): 3.0 * 0.70 * 100000 / 1000 = 210.0
  assert.ok(Math.abs(f2.toneladas - 210.0) < 1e-6);
  // Wish List no cambia
  assert.equal(f4.toneladas, 3800.0);
  // Suma semanal escalada == toneladas nuevas
  const semSum1 = r.data.semanasPorFila["1"].reduce((s, x) => s + x[1], 0);
  assert.ok(Math.abs(semSum1 - f1.toneladas) < 1e-6);
}

// 3. Edición de Hoja4 (kg_plt_conv de Sekoya Pop Camp 3+: 5.0 -> 6.0)
{
  const cfg = ForecastMotor.crearConfigVacia();
  cfg.paramOverrides[ForecastMotor.paramKey("Sekoya Pop", 3)] = { kg_plt_conv: 6.0 };
  const r = ForecastMotor.simularDataset(dataBase, cfg);
  const f1 = r.data.filas.find((x) => x.fila_id === 1);
  // 6.0 * 1.15 * 616900 / 1000 = 4256.61
  assert.ok(Math.abs(f1.toneladas - 4256.61) < 1e-6);
  const p1 = r.data.paramEnos.find((x) => x.param_id === 1);
  assert.ok(Math.abs(p1.t_ha_conv - 37.014) < 1e-6);
}

// 4. Proyectos opcionales: apagar Nueva Variedad + encender Terceros 500 t desde 28/29
{
  const cfg = ForecastMotor.crearConfigVacia();
  cfg.proyectos.incluirNuevaVariedad = false;
  cfg.proyectos.tercerosActivo = true;
  cfg.proyectos.tercerosTon = 500;
  cfg.proyectos.tercerosDesde = "28/29";
  const r = ForecastMotor.simularDataset(dataBase, cfg);
  assert.equal(r.resumen.bloquesExcluidos, 1);
  assert.equal(r.resumen.tercerosAgregadoT, 1000); // 28/29 + 29/30
  assert.equal(r.data.filas.some((x) => x.variedad === "Nueva Variedad"), false);
  const ters = r.data.filas.filter((x) => x.fundo === "Terceros");
  assert.equal(ters.length, 2);
}

console.log("ForecastMotor tests: ALL 4 SUITES PASSED!");
