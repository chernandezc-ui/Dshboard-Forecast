// Suite Adversarial / Destructiva (Modelo Elephant-Goldfish) para:
//   - forecastMotor.js
//   - forecastBD.js
//   - forecastPuente.js / forecastSimulador.js (invariantes críticas)
// Ejecutable 100% offline con: node docs/herramientas/test_forecast_motor_adversarial.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ForecastMotor = require("../../forecastMotor.js");

function cargarForecastBD(fetchImpl) {
  const code = fs.readFileSync(
    path.resolve("forecastBD.js"),
    "utf8",
  );
  const sandbox = {
    fetch: fetchImpl || (() => Promise.reject(new Error("no fetch"))),
    encodeURIComponent,
    URLSearchParams,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(`${code}\nthis.__EXPORT__ = ForecastBD;`, sandbox);
  return sandbox.__EXPORT__;
}

const baseFixture = () => ({
  meta: { campanias: ["27/28", "28/29", "29/30"] },
  semanasCatalogo: [
    { orden: 10, num: 26, etiqueta: "Sem 26" },
    { orden: 24, num: 40, etiqueta: "Sem 40" },
  ],
  paramEnos: [
    {
      param_id: 1,
      variedad: "Sekoya Pop",
      edad_campania: 1,
      plantas_ha: 6169,
      kg_plt_conv: 2.5,
      t_ha_conv: 15.4225,
      kg_plt_org: 2.2,
      t_ha_org: 13.5718,
      f_neutro: 1.0,
      f_nino_mod: 0.8,
      f_nino_fuerte: 0.75,
      f_nino_muy_fuerte: 0.65,
      f_nina_fuerte: 1.15,
      f_nina_muy_fuerte: 1.15,
    },
    {
      param_id: 2,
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
      licenciatario_std: "SEKOYA",
      ha: 100,
      plantas: 616900,
      kg_planta: 5.0,
      fase_enos: "Niña Fuerte",
      impacto: 1.15,
      kg_planta_ajustado: 5.75,
      toneladas: 3547.175,
      t_ha: 35.47175,
      num_campania: 3,
    },
    {
      fila_id: 2,
      anio: 28,
      campania: "28/29",
      fundo: "Qali",
      modulo: "Q1",
      variedad: "Sekoya Pop",
      condicion: "Orgánico",
      version: "OPERACIONES",
      licenciatario_std: "SEKOYA",
      ha: 50,
      plantas: 308450,
      kg_planta: 2.2,
      fase_enos: "Niña Fuerte",
      impacto: 1.15,
      kg_planta_ajustado: 2.53,
      toneladas: 780.3785,
      t_ha: 15.60757,
      num_campania: 1,
    },
  ],
  semanasPorFila: {
    "1": [[10, 1547.175], [24, 2000]],
    "2": [[10, 780.3785]],
  },
});

const resultados = [];
async function prueba(nombre, fn) {
  try {
    await fn();
    resultados.push({ nombre, ok: true });
    console.log(`PASS  ${nombre}`);
  } catch (err) {
    resultados.push({ nombre, ok: false, error: err.message });
    console.log(`FAIL  ${nombre}\n      -> ${err.message}`);
  }
}

await prueba("C-01 Prototype pollution y whitelist en paramOverrides", () => {
  const data = baseFixture();
  const cfg = {
    enosPorCampania: JSON.parse('{"__proto__":"Neutro","constructor":"Niño Fuerte"}'),
    paramOverrides: JSON.parse('{"sekoya pop|3":{"__proto__":1,"param_id":999,"variedad":123,"kg_plt_conv":5.5}}'),
  };
  const r = ForecastMotor.simularDataset(data, cfg);
  assert.equal(({}).polluted, undefined);
  const p3 = r.data.paramEnos.find((x) => x.edad_campania === 3);
  assert.equal(p3.param_id, 2, "param_id no debe poder sobrescribirse");
  assert.equal(p3.variedad, "Sekoya Pop", "variedad no debe poder sobrescribirse");
  assert.equal(p3.kg_plt_conv, 5.5);
});

await prueba("C-02 Normalizacion de claves paramOverrides y num_campania=0 no salta a Año 3", () => {
  const data = baseFixture();
  data.filas.push({
    ...data.filas[0],
    fila_id: 3,
    modulo: "99",
    num_campania: 0,
    kg_planta: 2.5,
    toneladas: 100,
    ha: 10,
    plantas: 61690,
  });
  const cfg = ForecastMotor.crearConfigVacia();
  // Clave con mayúsculas como viene de test_forecast_cortes.py / usuario
  cfg.paramOverrides["Sekoya Pop|3"] = { kg_plt_conv: 6.0 };
  const r = ForecastMotor.simularDataset(data, cfg);
  const f1 = r.data.filas.find((x) => x.fila_id === 1);
  const f3 = r.data.filas.find((x) => x.fila_id === 3);
  // f1 (edad 3) sí debe cambiar a 6.0 * 1.15 * 616900 / 1000 = 4256.61
  assert.ok(Math.abs(f1.toneladas - 4256.61) < 1e-4, `f1 esperado 4256.61, llego ${f1.toneladas}`);
  // f3 (num_campania=0) NO debe heredar override de Año 3!
  assert.equal(f3.toneladas, 100, `f3 (edad 0) no debio saltar a Año 3, llego ${f3.toneladas}`);
});

await prueba("C-03 tercerosTon Infinity rechazado, filas 0t->Nt conservan suma semanal, fila_id string seguro", () => {
  const data = baseFixture();
  const cfgInf = ForecastMotor.crearConfigVacia();
  cfgInf.proyectos.tercerosActivo = true;
  cfgInf.proyectos.tercerosTon = Infinity;
  const rInf = ForecastMotor.simularDataset(data, cfgInf);
  assert.equal(rInf.resumen.activo, false, "Infinity en tercerosTon debe descartarse");

  // Fila con toneladas=0 y luego override kg_plt_conv=4.0 -> semanas deben sumar nuevoTon
  const dataZero = baseFixture();
  dataZero.filas[0].toneladas = 0;
  dataZero.filas[0].kg_planta = 0;
  dataZero.semanasPorFila["1"] = [];
  const cfgZ = ForecastMotor.crearConfigVacia();
  cfgZ.paramOverrides["sekoya pop|3"] = { kg_plt_conv: 4.0 };
  const rZ = ForecastMotor.simularDataset(dataZero, cfgZ);
  const fZ = rZ.data.filas.find((x) => x.fila_id === 1);
  const sumSem = (rZ.data.semanasPorFila["1"] || []).reduce((s, x) => s + x[1], 0);
  assert.ok(Math.abs(sumSem - fZ.toneladas) < 1e-4, `Suma semanal ${sumSem} != toneladas ${fZ.toneladas}`);

  // fila_id string + Terceros no debe concatenar strings ("101")
  const dataStr = baseFixture();
  dataStr.filas[0].fila_id = "10";
  const cfgT = ForecastMotor.crearConfigVacia();
  cfgT.proyectos.tercerosActivo = true;
  cfgT.proyectos.tercerosTon = 500;
  cfgT.proyectos.tercerosDesde = "28/29";
  const rT = ForecastMotor.simularDataset(dataStr, cfgT);
  const ters = rT.data.filas.filter((x) => x.fundo === "Terceros");
  assert.equal(typeof ters[0].fila_id, "number");
  assert.equal(ters[0].fila_id, 11);
});

await prueba("C-04 Terceros NO infla t/ha ni kg/Planta y NO desaparece en distribucionSemanal (solo Qali)", () => {
  const ForecastBD = cargarForecastBD();
  const data = baseFixture();
  // Quitar ACP para probar catálogo sin orden 24 (solo orden 10 en Qali)
  data.filas = [data.filas[1]];
  data.semanasCatalogo = [{ orden: 10, num: 26, etiqueta: "Sem 26" }];
  data.semanasPorFila = { "2": [[10, 780.3785]] };

  const cfg = ForecastMotor.crearConfigVacia();
  cfg.proyectos.tercerosActivo = true;
  cfg.proyectos.tercerosTon = 5000;
  cfg.proyectos.tercerosDesde = "28/29";
  const r = ForecastMotor.simularDataset(data, cfg);

  const filtros = { extendido: false, incluirQali: true };
  const ops = ForecastBD.filtrarOperaciones(r.data, filtros);
  const res = ForecastBD.resumenPorCampania(r.data, ops, [], filtros);
  const s28 = res.serie.find((x) => x.campania === "28/29");

  // t/ha debe seguir siendo 780.3785 / 50 = 15.60757 (NO (780.3785 + 5000)/50 = 115.60!)
  assert.ok(Math.abs(s28.tHa - 15.60757) < 1e-4, `t/ha inflado por Terceros: ${s28.tHa}`);
  assert.ok(Math.abs(res.kpis.tHaProm - 15.60757) < 1e-4, `KPI tHaProm inflado por Terceros: ${res.kpis.tHaProm}`);

  // distribucionSemanal debe mostrar las 5000 t de Terceros (no 0!)
  const sem = ForecastBD.distribucionSemanal(r.data, ops, [], "28/29");
  const sumTerSem = sem.terceros.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumTerSem - 5000) < 1e-4, `Terceros desaparecio en distribucionSemanal: ${sumTerSem}`);
});

await prueba("C-05 ForecastBD resiste nulls, strings numericos, separador | y campanias duplicadas", () => {
  const ForecastBD = cargarForecastBD();
  const data = {
    meta: { campanias: ["28/29", "28/29"] },
    semanasCatalogo: [],
    semanasPorFila: {},
    filas: [
      { fila_id: 1, campania: "28/29", fundo: null, condicion: "Conv", modulo: 1, variedad: null, version: "OPERACIONES", ha: "10", toneladas: "100", plantas: 1000 },
      { fila_id: 2, campania: "28/29", fundo: "ACP", condicion: "Conv", modulo: "1|A", variedad: "B", version: "OPERACIONES", ha: 10, toneladas: 100, plantas: 1000 },
      { fila_id: 3, campania: "28/29", fundo: "ACP", condicion: "Conv", modulo: "1", variedad: "A|B", version: "OPERACIONES", ha: 10, toneladas: 200, plantas: 1000 },
    ],
  };
  const f = { extendido: false, incluirQali: false };
  const ops = ForecastBD.filtrarOperaciones(data, f);
  const res = ForecastBD.resumenPorCampania(data, ops, [], f);
  assert.equal(res.camps.length, 1, "Campaña duplicada no deduplicada");
  assert.equal(res.kpis.totalT, 400, `totalT esperado 400 (no concatenacion/duplicado), llego ${res.kpis.totalT}`);
  const mat = ForecastBD.matrizForecast(ops, res.camps);
  assert.equal(mat.length, 3, `Colision de clave | fusiono bloques distintos: ${mat.length} filas`);
});

await prueba("C-06 Efecto colateral Hoja4 y kg_planta=0 no destruyen bloques intactos", () => {
  const data = baseFixture();
  // Bloque con kg_planta = 0 pero toneladas = 200 (p. ej. ingreso directo sin kg/planta)
  data.filas[0].kg_planta = 0;
  data.filas[0].toneladas = 200;
  const cfg = ForecastMotor.crearConfigVacia();
  cfg.enosPorCampania["28/29"] = "Neutro";
  const r = ForecastMotor.simularDataset(data, cfg);
  const f1 = r.data.filas.find((x) => x.fila_id === 1);
  // Debe escalar proporcionalmente (200 * 1.0 / 1.15 = 173.913), NO aniquilar a 0!
  assert.ok(f1.toneladas > 170, `kg_planta=0 aniquilo toneladas a ${f1.toneladas}`);
});

await prueba("C-07 Carrera asincrona de cache en ForecastBD.cargar() no sobrescribe con corte obsoleto", async () => {
  let call = 0;
  const ForecastBD = cargarForecastBD(() => {
    call += 1;
    const myCall = call;
    const delay = myCall === 1 ? 60 : 5;
    const cid = myCall === 1 ? "corte_viejo" : "corte_nuevo";
    return new Promise((resolve) =>
      setTimeout(
        () =>
          resolve({
            ok: true,
            json: async () => ({ disponible: true, corteActivo: { corte_id: cid } }),
          }),
        delay,
      ),
    );
  });

  const p1 = ForecastBD.cargar(false);
  await new Promise((r) => setTimeout(r, 10));
  ForecastBD.invalidarCache();
  const p2 = ForecastBD.cargar(true);
  await Promise.all([p1, p2]);
  const cached = await ForecastBD.cargar(false);
  assert.equal(cached.corteActivo.corte_id, "corte_nuevo", `Cache contaminada con ${cached.corteActivo.corte_id}`);
});

await prueba("C-08 Matriz jerarquica y Rendimientos NO inflan t/ha ni kg/Plt en Total General con Terceros", () => {
  const ForecastBD = cargarForecastBD();
  const data = baseFixture();
  const cfg = ForecastMotor.crearConfigVacia();
  cfg.proyectos.tercerosActivo = true;
  cfg.proyectos.tercerosTon = 5000;
  cfg.proyectos.tercerosDesde = "28/29";
  const r = ForecastMotor.simularDataset(data, cfg);
  const ops = ForecastBD.filtrarOperaciones(r.data, { extendido: false, incluirQali: true });
  const mat = ForecastBD.matrizExcelJerarquica(ops, [], ["28/29"]);
  const rend = ForecastBD.cuadroRendimientosExcel(ops, ["28/29"]);

  const baseTon = 3547.175 + 780.3785;
  const baseHa = 150;
  const basePl = 616900 + 308450;
  const expectedTha = baseTon / baseHa;
  const expectedKpl = (baseTon * 1000) / basePl;

  // Total toneladas sí incluye +5000 de Terceros
  assert.ok(Math.abs(mat.totalOferta.byCamp["28/29"].t - (baseTon + 5000)) < 1e-4);
  // Pero t/ha y kg/Planta NO deben estar inflados por Terceros (ha=0, plantas=0)
  assert.ok(Math.abs(mat.totalOferta.byCamp["28/29"].tha - expectedTha) < 1e-4, `Matriz tha inflado: ${mat.totalOferta.byCamp["28/29"].tha}`);
  assert.ok(Math.abs(mat.totalOferta.byCamp["28/29"].kpl - expectedKpl) < 1e-4, `Matriz kpl inflado: ${mat.totalOferta.byCamp["28/29"].kpl}`);
  assert.ok(Math.abs(rend.totalGeneral.byCamp["28/29"].tha - expectedTha) < 1e-4, `Rend tha inflado: ${rend.totalGeneral.byCamp["28/29"].tha}`);
  assert.ok(Math.abs(rend.totalGeneral.byCamp["28/29"].kpl - expectedKpl) < 1e-4, `Rend kpl inflado: ${rend.totalGeneral.byCamp["28/29"].kpl}`);
});

await prueba("C-09 Editar fase ENOS inactiva o condicion opuesta en Hoja4 NO altera filas ajenas", () => {
  const data = baseFixture();
  // Fila 1 es Convencional en Niña Fuerte. Editamos kg_plt_org y f_nino_fuerte (no aplican a Fila 1!)
  const cfg = ForecastMotor.crearConfigVacia();
  cfg.paramOverrides["sekoya pop|3"] = { kg_plt_org: 9.9, f_nino_fuerte: 0.5 };
  const r = ForecastMotor.simularDataset(data, cfg);
  const f1 = r.data.filas.find((x) => x.fila_id === 1);
  assert.equal(f1.toneladas, data.filas[0].toneladas, "Fila Convencional/Niña Fuerte no debio alterarse");
  assert.equal(f1._simulada, undefined, "Fila intacta no debio marcarse como _simulada");
});

await prueba("C-10 forecastPuente lee nombre_corte ANTES de conBloqueo y forecastSimulador trata vacio como base", () => {
  const puenteSrc = fs.readFileSync(path.resolve("forecastPuente.js"), "utf8");
  const idxFnPuente = puenteSrc.indexOf("async function confirmarPuenteClick()");
  const slicePuente = puenteSrc.slice(idxFnPuente, idxFnPuente + 500);
  assert.ok(
    slicePuente.indexOf("fcpPuenteNombre") > 0 &&
      slicePuente.indexOf("fcpPuenteNombre") < slicePuente.indexOf("await conBloqueo("),
    "confirmarPuenteClick debe leer #fcpPuenteNombre ANTES de await conBloqueo() (que borra el DOM)",
  );
  const idxFnExcel = puenteSrc.indexOf("async function confirmarExcelClick()");
  const sliceExcel = puenteSrc.slice(idxFnExcel, idxFnExcel + 500);
  assert.ok(
    sliceExcel.indexOf("fcpExcelNombre") > 0 &&
      sliceExcel.indexOf("fcpExcelNombre") < sliceExcel.indexOf("await conBloqueo("),
    "confirmarExcelClick debe leer #fcpExcelNombre ANTES de await conBloqueo() (que borra el DOM)",
  );
  assert.ok(
    puenteSrc.includes("r.licenciatario || r.breeder"),
    "extraerBloquesProceso debe leer fallback r.breeder",
  );
  const simSrc = fs.readFileSync(path.resolve("forecastSimulador.js"), "utf8");
  assert.ok(
    simSrc.includes('if (strVal === "")'),
    "Editor Hoja4 debe interceptar valor vacio para restaurar base sin escribir 0%",
  );
});

const fallos = resultados.filter((r) => !r.ok);
console.log(`\nResumen JS Adversarial: ${resultados.length - fallos.length}/${resultados.length} PASS, ${fallos.length} FAIL`);
if (fallos.length > 0) process.exit(1);
