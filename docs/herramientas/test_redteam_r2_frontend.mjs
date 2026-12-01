// Suite Red-Team Destructiva Ronda 2 (Modelo Elephant-Goldfish) — Frontend, Math, XSS & XLSX
// Ejecutable 100% offline con: node docs/herramientas/test_redteam_r2_frontend.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ForecastMotor = require("../../forecastMotor.js");

function cargarScriptEnSandbox(relPath, exportExpr, extra = {}) {
  const code = fs.readFileSync(path.resolve(relPath), "utf8");
  const sandbox = {
    console,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    DataView,
    ArrayBuffer,
    Map,
    Set,
    Date,
    Math,
    Number,
    String,
    JSON,
    encodeURIComponent,
    URLSearchParams,
    ...extra,
  };
  vm.createContext(sandbox);
  vm.runInContext(`${code}\nthis.__OUT__ = (${exportExpr});`, sandbox);
  return sandbox.__OUT__;
}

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

await prueba("R2-F01 exportarExcel: XML ilegal (U+FFFE), hojas duplicadas/History/comillas, Formula Injection y lastRow 150k", async () => {
  const { XlBook, XlSheet, xlEsc, xlSheetName } = cargarScriptEnSandbox(
    "exportarExcel.js",
    "{ XlBook, XlSheet, xlEsc, xlSheetName }",
  );

  // 1) Caracteres XML 1.0 ilegales \uFFFE y \uFFFF deben eliminarse y ' escaparse
  const escaped = xlEsc("A\uFFFEB\uFFFF'C");
  assert.ok(!escaped.includes("\uFFFE") && !escaped.includes("\uFFFF"), `xlEsc dejó U+FFFE/U+FFFF: ${JSON.stringify(escaped)}`);
  assert.ok(!escaped.includes("'"), "xlEsc no escapó comilla simple '");

  // 2) Hojas con comillas externas, History y duplicados tras limpiar controles
  const taken = new Set();
  const s1 = xlSheetName("Hoja", taken);
  const s2 = xlSheetName("Hoja\u0001", taken);
  assert.notEqual(s1, s2, `Colisión de nombres de hoja tras limpiar controles: ${s1} === ${s2}`);
  const sQuote = xlSheetName("'Resumen'", taken);
  assert.ok(!sQuote.startsWith("'") && !sQuote.endsWith("'"), `Nombre de hoja conserva comillas externas: ${sQuote}`);
  const sHist = xlSheetName("History", taken);
  assert.notEqual(sHist.toLowerCase(), "history", "Excel prohíbe nombre reservado 'History'");

  // 3) Formula Injection neutralizada en celdas texto (=, +, -, @)
  const book = new XlBook({ title: "Test" });
  const sh = book.addSheet("Datos");
  sh.set(1, 1, "=CMD|' /C calc'!A0");
  sh.set(2, 1, "+1+1");
  sh.set(3, 1, "@SUM(A1:A2)");
  const xmlBytes = await book.build();
  const binStr = new TextDecoder("latin1").decode(xmlBytes);
  assert.ok(!binStr.includes(">=CMD"), "Fórmula =CMD no fue neutralizada en Excel");
  assert.ok(!binStr.includes(">+1+1<"), "Fórmula +1+1 no fue neutralizada en Excel");
  assert.ok(!binStr.includes(">@SUM("), "Fórmula @SUM no fue neutralizada en Excel");

  // 4) lastRow() con 150,000 filas NO debe explotar con RangeError: Maximum call stack size exceeded
  const big = new XlSheet("Grande");
  for (let r = 1; r <= 150000; r++) {
    big.cells.set(r, new Map([[1, { v: r, t: "n", s: 0 }]]));
  }
  assert.equal(big.lastRow(), 150000);
});

await prueba("R2-F02 calendario.js calcularInicioCosecha envuelve siempre en 1..52 (poda=41, formacion=11 -> 52, no 0)", () => {
  const cal = cargarScriptEnSandbox("calendario.js", "{ calcularInicioCosecha, calcularSemanaRelativa }");
  assert.equal(cal.calcularInicioCosecha(41, 11), 52, "poda=41, form=11 devolvió 0 en vez de 52");
  assert.equal(cal.calcularInicioCosecha(41, 10), 51, "poda=41, form=10 devolvió -1 en vez de 51");
  const wLong = cal.calcularInicioCosecha(50, 60);
  assert.ok(wLong >= 1 && wLong <= 52, `poda=50, form=60 fuera de 1..52: ${wLong}`);
});

await prueba("R2-F03 forecastMotor.js: impacto='', impacto='N/A', tercerosTon=1e308 y plantas_ha consistentes", () => {
  const base = {
    meta: { campanias: ["27/28", "28/29", "29/30"] },
    semanasCatalogo: [{ orden: 10, num: 26, etiqueta: "Sem 26" }],
    paramEnos: [
      {
        param_id: 1, variedad: "Biloxi", edad_campania: 3, plantas_ha: 5000,
        kg_plt_conv: 3.0, t_ha_conv: 15.0, kg_plt_org: 2.5, t_ha_org: 12.5,
        f_neutro: 1.0, f_nino_mod: 0.8, f_nino_fuerte: "N/A", f_nino_muy_fuerte: 0.6,
        f_nina_fuerte: 1.15, f_nina_muy_fuerte: 1.15,
      },
    ],
    filas: [
      {
        fila_id: 1, anio: 27, campania: "27/28", fundo: "ACP", modulo: "1",
        variedad: "Biloxi", condicion: "Convencional", version: "OPERACIONES",
        licenciatario_std: "LIBRE", ha: 10, plantas: 50000, kg_planta: 3.0,
        fase_enos: "Neutro", impacto: "", kg_planta_ajustado: 3.0,
        toneladas: 150, t_ha: 15, num_campania: 3,
      },
    ],
    semanasPorFila: { "1": [[10, 150]] },
  };

  // 1) impacto="" con edición kg_plt_conv=4.0 NO debe borrar producción a 0 t
  const r1 = ForecastMotor.simularDataset(base, {
    paramOverrides: { "biloxi|3": { kg_plt_conv: 4.0 } },
  });
  assert.ok(r1.data.filas[0].toneladas > 190, `impacto="" borró toneladas a ${r1.data.filas[0].toneladas}`);

  // 2) f_nino_fuerte="N/A" NO debe envenenar simComT con NaN
  const r2 = ForecastMotor.simularDataset(base, {
    enosPorCampania: { "27/28": "Niño Fuerte" },
  });
  assert.ok(Number.isFinite(r2.resumen.simComT), `simComT envenenado con NaN: ${r2.resumen.simComT}`);

  // 3) tercerosTon=1e308 NO debe desbordar a Infinity (debe descartarse -> activo=false)
  const r3 = ForecastMotor.simularDataset(base, {
    proyectos: { incluirNuevaVariedad: true, tercerosActivo: true, tercerosTon: 1e308, tercerosDesde: "27/28" },
  });
  assert.equal(r3.resumen.activo, false, `tercerosTon=1e308 debió descartarse, simComT=${r3.resumen.simComT}`);

  // 4) plantas_ha en paramOverrides: si se acepta, debe reflejarse en toneladas (no 0 cambio silencioso)
  const r4 = ForecastMotor.simularDataset(base, {
    paramOverrides: { "biloxi|3": { plantas_ha: 8000 } },
  });
  if (r4.resumen.activo) {
    assert.ok(r4.data.filas[0].toneladas > 200, `plantas_ha=8000 fue aceptado pero ignorado: ${r4.data.filas[0].toneladas}`);
  }
});

await prueba("R2-F04 forecastBD.js: trim de campania/fundo, Qali con espacios, ACP/acp unificado y semanas string/undefined", () => {
  const ForecastBD = cargarScriptEnSandbox("forecastBD.js", "ForecastBD", { fetch: () => Promise.reject(new Error("no")) });
  const data = {
    meta: { campanias: ["27/28 "] },
    semanasCatalogo: [{ orden: 10, num: 26, etiqueta: "Sem 26" }],
    semanasPorFila: {
      "1": [[10, "12.5"], [10, undefined]],
      "2": [[10, 50]],
      "3": [[10, 100]],
    },
    filas: [
      { fila_id: 1, campania: "27/28 ", fundo: "acp", condicion: "Conv", modulo: "1", variedad: "V1", version: "OPERACIONES", ha: 10, plantas: 50000, toneladas: 100 },
      { fila_id: 2, campania: "27/28", fundo: "ACP", condicion: "Conv", modulo: "2", variedad: "V1", version: "OPERACIONES", ha: 10, plantas: 50000, toneladas: 50 },
      { fila_id: 3, campania: "27/28", fundo: "Qali ", condicion: "Conv", modulo: "Q1", variedad: "V1", version: "OPERACIONES", ha: 5, plantas: 25000, toneladas: 80 },
    ],
  };

  // Qali con espacio final DEBE ser excluido cuando incluirQali=false
  const opsNoQali = ForecastBD.filtrarOperaciones(data, { extendido: false, incluirQali: false });
  assert.equal(opsNoQali.length, 2, `Esperado 2 filas (sin 'Qali ' y con '27/28 '), llegaron ${opsNoQali.length}`);

  // 'acp' y 'ACP' deben unirse en un solo grupo de fundo en Matriz
  const mat = ForecastBD.matrizExcelJerarquica(opsNoQali, [], ["27/28"]);
  assert.equal(mat.fundos.length, 1, `acp y ACP se separaron en ${mat.fundos.length} fundos distintos`);

  // distribucionSemanal debe sumar numéricamente (no concatenar "012.5undefined")
  const sem = ForecastBD.distribucionSemanal(data, opsNoQali, [], "27/28");
  assert.equal(typeof sem.acp[0], "number", `sem.acp[0] no es número: ${JSON.stringify(sem.acp[0])}`);
  assert.ok(Math.abs(sem.acp[0] - 62.5) < 1e-6, `sem.acp[0] esperado 62.5, llegó ${sem.acp[0]}`);
});

await prueba("R2-F05 Guardias XSS, estado y sincronizacion en mapa.html, forecastPuente, forecastSimulador, wishlist, escenario, historicoVista y trabajoBD", () => {
  const mapa = fs.readFileSync(path.resolve("mapa.html"), "utf8");
  assert.ok(mapa.includes("escapeHtml(") && mapa.includes("escapeHtml(f.name)"), "mapa.html no escapa f.name en tooltip Leaflet (XSS)");
  assert.ok(mapa.includes("ha_prod") && mapa.includes("base_prune"), "mapa.html no lee campos reales ha_prod/base_prune");
  assert.ok(!mapa.includes('"Sem 32 - Sem 48"'), "mapa.html sigue hardcodeando 'Sem 32 - Sem 48'");

  const puente = fs.readFileSync(path.resolve("forecastPuente.js"), "utf8");
  assert.ok(puente.includes("_fileSeq"), "forecastPuente.js no protege race condition de FileReader (#fcpExcelFile)");
  assert.ok(puente.includes("invalidar"), "forecastPuente.js no expone invalidar() para cambios en Escenarios/Versiones");
  assert.ok(!puente.includes("${r.bloques_modificados} mod"), "forecastPuente.js interpola bloques_modificados sin coerción/escape");

  const sim = fs.readFileSync(path.resolve("forecastSimulador.js"), "utf8");
  assert.ok(sim.includes("resetearPorCambioCorte"), "forecastSimulador.js no resetea al cambiar de corte");
  assert.ok(sim.includes("baseRow[field] != null"), "forecastSimulador.js falla al editar null -> 0% (Number(null)===0)");
  assert.ok(sim.includes("if (S.ocupado) return"), "forecastSimulador.js permite doble-clic sin guardia S.ocupado");

  const wish = fs.readFileSync(path.resolve("wishlist.js"), "utf8");
  assert.ok(wish.includes("if (!vs)"), "wishlist.js crashea en wishRenderGapChart cuando vs es undefined");
  assert.ok(wish.includes("d.dUsdPct == null ?"), "wishlist.js imprime 0.0% falso cuando d.dUsdPct es null");

  const hist = fs.readFileSync(path.resolve("historicoVista.js"), "utf8");
  assert.ok(!hist.includes("(100 * pk) / tot") || hist.includes("tot > 0"), "historicoVista.js divide por tot=0 generando NaN %");

  const trab = fs.readFileSync(path.resolve("trabajoBD.js"), "utf8");
  assert.ok(trab.includes("e.status === 400") || trab.includes("res.status === 400"), "trabajoBD.js reencola infinitamente rechazos HTTP 400");
});

const fallos = resultados.filter((r) => !r.ok);
console.log(`\nResumen Red-Team R2 Frontend: ${resultados.length - fallos.length}/${resultados.length} PASS, ${fallos.length} FAIL`);
if (fallos.length > 0) process.exit(1);
