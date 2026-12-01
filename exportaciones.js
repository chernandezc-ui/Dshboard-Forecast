// EXPORTAR A EXCEL — los libros .xlsx que arman los botones «Exportar a Excel» de Histórico, Escenarios y Wish List (una sola pantalla, dos botones) y Matriz y Curvas
// Cada botón baja UN libro con: una hoja «Resumen» (qué se exportó, con qué filtros y los números clave), las tablas ordenadas (con
// formato, filtros, encabezado fijo y totales) y gráficos NATIVOS de Excel que se leen de las mismas celdas. Dicen lo mismo que la
// pantalla: se arman con el mismo cálculo (productivityModel, wishModel, aggregate…), nunca con una copia aparte de los números.
// El motor de archivos (celdas, estilos, gráficos, zip) vive en exportarExcel.js.
//
// Depende de globals de la app (todos se usan dentro de funciones, nunca al cargar este archivo): $, rows, state, months, weeks, fmt,
// f1, uniq, clean, norm, showToast, activeFilterEntries, getFilterValue, filteredRows, aggregate, weekAxis, weekWindow, executionCurveRows,
// trimZeroEnds, baseCurve, baseCurveFor, baseLabel, curveForRow, podaEfectiva, podaKgRatio, podaKgDelta, gridCellModel, rowKey, productivityModel, productivityRows,
// sowingStartLabel, wishModel, wishCompareRows, wishGroupRows, wishWeekRevenue, _weekDetailCamp, PODA_MATRIX, las funciones de matrizPoda.js y, del Gantt de poda (gantt.js),
// ganttEditModel, ganttCalendarData, ganttMonthGroups, ganttWeekAt, ganttPos, ganttTarget, ganttBaseView, ganttBaseColor, GANTT_EDIT_UI, baseScenario.

const EXP_COLORS = [
  "0F6A57",
  "2F6FED",
  "FF922E",
  "8051B9",
  "E83737",
  "0B9E71",
  "C8341C",
  "148266",
];
const EXP_GREY = "9AA3AF";
const expCur = () =>
  String(currentScenarioColor() || "#0f6a57")
    .replace("#", "")
    .toUpperCase(); // color del «Escenario actual» (el mismo de pantalla)
const EXP_BASE = "FFC000"; // línea del presupuesto: amarillo fijo (Ppto), como en pantalla

const expSum = (a) => a.reduce((x, y) => x + (+y || 0), 0);
const expSlug = (s) =>
  String(s)
    .replace(/[/\\:*?"<>|]+/g, "-")
    .replace(/\s+/g, "_");

// «Campaña: 26/27 · Condición: Orgánico» de los filtros activos de una pantalla (clave de FILTER_GROUPS).
function expFilterText(key) {
  const e = activeFilterEntries(key);
  return e.length
    ? e.map((x) => `${x.label}: ${x.values.join(", ")}`).join(" · ")
    : "Sin filtros (todos los datos)";
}

// Texto de los avisos que la pantalla tiene a la vista (los que no están ocultos).
function expVisibleNotes(ids) {
  return ids
    .map((id) => $(id))
    .filter((el) => el && el.style.display !== "none" && el.textContent.trim())
    .map((el) => el.textContent.trim().replace(/\s+/g, " "));
}

// Mezcla un color con blanco (como se ve un fondo semitransparente en pantalla) -> 'RRGGBB'.
function expBlend(rgb, alpha) {
  return rgb
    .map((v) =>
      Math.round(255 * (1 - alpha) + v * alpha)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase();
}

// Escribe las notas (una por fila, combinadas a lo ancho) desde la fila r. Devuelve la fila siguiente libre.
function expNotes(sh, r, title, notes, span) {
  if (!notes.length) return r;
  sh.set(r, 1, title, XL.section);
  for (let c = 2; c <= span; c++) sh.set(r, c, null, XL.section);
  r++;
  notes.forEach((t) => {
    sh.set(r, 1, t, XL.note);
    sh.merge(r, 1, r, span);
    sh.height(r, Math.max(15, 15 * Math.ceil(t.length / (span * 11))));
    r++;
  });
  return r + 1;
}

// Una fila «etiqueta | valor» más ancha para resúmenes con texto largo.
function expSection(sh, r, text, span) {
  sh.set(r, 1, text, XL.section);
  for (let c = 2; c <= span; c++) sh.set(r, c, null, XL.section);
  return r + 1;
}

async function expSave(book, filename, okMsg) {
  try {
    await book.download(filename);
    showToast(okMsg || `Excel exportado: ${filename}`, "ok");
  } catch (e) {
    console.error(e);
    showToast("No se pudo crear el Excel: " + e.message, "err");
  }
}

// 1) HISTÓRICO — la matriz de productividad tal como se ve en pantalla + resumen por campaña + datos para tablas dinámicas
function buildHistoricoBook() {
  const m = productivityModel();
  if (!m.rows.length) return null;
  const book = new XlBook({
    title: "Histórico de productividad por módulo y variedad",
  });
  const subtitle = `${expFilterText("hist")} · Exportado el ${xlNow()}`;
  expHistMatriz(book, m, subtitle);
  expHistResumen(book, m, subtitle);
  expHistDatos(book);
  return { book, name: `Historico_Productividad_${xlStamp()}.xlsx` };
}

// Hoja «Productividad»: la matriz tal como se ve en pantalla, con su fila ACUMULADO y las notas.
function expHistMatriz(book, m, subtitle) {
  const nC = m.campsCols.length,
    c0 = 6,
    lastCol = 5 + 4 * nC; // 5 columnas fijas; por campaña: kg, t/ha, kg/planta, Edad
  const sh = book.addSheet("Productividad");
  sh.tab = XL_GREEN;
  xlTitle(
    sh,
    "Histórico de productividad por módulo y variedad",
    subtitle,
    Math.min(Math.max(lastCol, 8), 16),
  );
  const hr = 4;
  [
    "Empresa",
    "Módulo",
    "Variedad",
    "Condición",
    `ha ${m.currentLabel}`,
  ].forEach((t, j) => {
    sh.set(hr, 1 + j, null, XL.header);
    sh.set(hr + 1, 1 + j, t, j < 4 ? XL.headerLeft : XL.header);
  });
  sh.height(hr + 1, 32);
  m.campsCols.forEach((c, i) => {
    const col = c0 + 4 * i;
    const fill = c === m.realCurrent ? "148266" : XL_GREEN;
    sh.set(hr, col, c === m.realCurrent ? `${c} (referencia)` : c, {
      ...XL.header,
      fill,
    });
    [1, 2, 3].forEach((k) => sh.set(hr, col + k, null, { ...XL.header, fill }));
    sh.merge(hr, col, hr, col + 3);
    ["kg", "t/ha", "kg/planta", "Edad"].forEach((t, k) =>
      sh.set(hr + 1, col + k, t, XL.header),
    );
  });
  let r = hr + 2;
  m.rows.forEach((row, ri) => {
    const zebra = ri % 2 === 1 ? XL_GREY : null;
    const grey = row.noData ? { font: { color: "9AA3AF" } } : {}; // fila sin datos en las campañas mostradas: va al final y en gris
    const base = (extra) => ({
      border: "thin",
      ...(zebra ? { fill: zebra } : {}),
      ...grey,
      ...extra,
    });
    const x = row.x;
    sh.set(r, 1, x.empresa, base({}));
    sh.set(r, 2, String(x.module), base({ align: { h: "center" } }));
    sh.set(r, 3, x.variety, base({}));
    sh.set(r, 4, row.condText, base({})); // «Conv. → Org.» si el bloque cambia de condición entre campañas
    sh.set(r, 5, row.ha, base({ fmt: XL_FMT.dec1 }));
    m.campsCols.forEach((_, i) => {
      const col = c0 + 4 * i,
        cell = row.cells[i];
      if (!cell) {
        [0, 1, 2, 3].forEach((k) => sh.set(r, col + k, null, base({})));
        return;
      }
      const tint = row.mixed
        ? { convencional: "DAE9F8", organico: "FBE2D5" }[clean(cell.condition)]
        : null; // kg y Edad llevan el color de su condición
      const age = parseFloat(row.ages[i] && row.ages[i].text); // edad de la planta al inicio de esa campaña (— si no hay fecha de siembra)
      sh.set(
        r,
        col + 3,
        isFinite(age) ? age : "—",
        base({
          fmt: XL_FMT.dec1,
          align: { h: isFinite(age) ? "right" : "center" },
          ...(tint ? { fill: tint } : {}),
        }),
      );
      sh.set(
        r,
        col,
        cell.kg == null ? null : cell.kg,
        base({ fmt: XL_FMT.int, ...(tint ? { fill: tint } : {}) }),
      );
      sh.set(
        r,
        col + 1,
        cell.t_ha == null ? null : cell.t_ha,
        base({ fmt: XL_FMT.dec1 }),
      );
      sh.set(
        r,
        col + 2,
        cell.kg_plant == null ? null : cell.kg_plant,
        base({
          fmt: XL_FMT.dec2,
          ...(cell.kg_plant_estimated
            ? { font: { i: true, color: "A56B00" } }
            : {}),
        }),
      );
    });
    r++;
  });
  const lastData = r - 1;
  r = expHistTotales(sh, r, m, c0);
  sh.freezeAt(hr + 2, 5);
  sh.autoFilter(hr + 1, 1, lastData, lastCol);
  [9, 9, 22, m.rows.some((r) => r.mixed) ? 44 : 14, 10].forEach((w, j) =>
    sh.width(1 + j, w),
  ); // la columna Condición se ensancha si algún bloque cambia de condición
  for (let i = 0; i < nC; i++) {
    sh.width(c0 + 4 * i, 12);
    sh.width(c0 + 4 * i + 1, 9);
    sh.width(c0 + 4 * i + 2, 10);
    sh.width(c0 + 4 * i + 3, 7);
  }
  const notes = expHistNotas(m);
  expNotes(
    sh,
    r + 2,
    "Cómo leer esta tabla",
    notes,
    Math.min(Math.max(lastCol, 8), 12),
  );
}

// Filas ACUMULADO y, si hay, «Otros bloques del histórico» y TOTAL finca. Entra con la fila del ACUMULADO y devuelve la última fila escrita.
function expHistTotales(sh, r, m, c0) {
  const tot = { ...XL.total };
  ["ACUMULADO", "", "", ""].forEach((t, j) => sh.set(r, 1 + j, t, tot));
  sh.set(r, 5, m.haProd, { ...tot, fmt: XL_FMT.dec1 });
  m.sub.forEach((t, i) => {
    const col = c0 + 4 * i;
    if (!t.has) {
      [0, 1, 2, 3].forEach((k) => sh.set(r, col + k, null, tot));
      return;
    }
    sh.set(r, col, t.kg, { ...tot, fmt: XL_FMT.int });
    sh.set(r, col + 1, t.tha, { ...tot, fmt: XL_FMT.dec1 });
    sh.set(r, col + 2, t.kpl, { ...tot, fmt: XL_FMT.dec2 });
    sh.set(r, col + 3, null, tot);
  });
  // «Otros bloques del histórico» (kg de vivero / test / incubadora, que no están en el presupuesto) y TOTAL = ACUMULADO + otros bloques.
  if (m.others.some(Boolean)) {
    const oth = { ...XL.label };
    const put = (rr, name, name3, list, st) => {
      [name, "", name3, ""].forEach((t, j) => sh.set(rr, 1 + j, t, st));
      sh.set(rr, 5, null, st);
      list.forEach((t, i) => {
        const col = c0 + 4 * i;
        if (!t) {
          [0, 1, 2, 3].forEach((k) => sh.set(rr, col + k, null, st));
          return;
        }
        sh.set(rr, col, t.kg, { ...st, fmt: XL_FMT.int });
        sh.set(rr, col + 1, t.tha, { ...st, fmt: XL_FMT.dec1 });
        sh.set(rr, col + 2, t.kpl, { ...st, fmt: XL_FMT.dec2 });
        sh.set(rr, col + 3, null, st);
      });
    };
    put(r + 1, "Otros bloques", "del histórico", m.others, oth);
    put(r + 2, "TOTAL", "finca", m.total, tot);
    r += 2;
  }
  return r;
}

// Notas al pie de la matriz: solo salen las que aplican a los datos de esta selección.
function expHistNotas(m) {
  const notes = [
    "kg/planta en cursiva ámbar = estimado a partir de otras campañas (el bloque no trae el dato propio).",
    ...(m.othersExcludedKg > 0
      ? [
          `Con un filtro de Condición o Breeder no entran los bloques que solo están en el histórico de cosecha ni las filas «Otros bloques del histórico» y TOTAL finca: esos bloques (${fmt(m.othersExcludedKg)} kg en las campañas mostradas) no están en el presupuesto y no tienen condición ni breeder conocidos.`,
        ]
      : []),
    ...(m.rows.some((r) => r.noData)
      ? [
          "Filas en gris (al final) = bloques sin ningún dato en las campañas mostradas. No se quitó ninguna fila: no suman kg, y los kg y el ACUMULADO son los mismos.",
        ]
      : []),
    ...(m.rows.some((r) => r.mixed)
      ? [
          "Un bloque que cambia de condición entre campañas ocupa una sola fila: la columna Condición dice qué condición y en qué campañas (p. ej. «Convencional 26/27 · Orgánico 27/28–33/34») y los kg y la Edad de cada campaña llevan el color de su condición (azul = Convencional, naranja = Orgánico). Sus hectáreas cuentan una sola vez.",
        ]
      : []),
    ...(m.vig.on
      ? [
          `Orden: arriba los bloques vigentes (con kg en ${m.vig.cur}${m.vig.prev ? ` o en ${m.vig.prev}` : ""}: ${m.vig.n} de ${m.rows.length} filas) y debajo el resto. Es solo el orden: ninguna fila se quitó y los kg y el ACUMULADO son los mismos.`,
        ]
      : []),
    ...(m.others.some(Boolean)
      ? [
          "Otros bloques del histórico = kg de los bloques de vivero, test e incubadora que están en el histórico de cosecha pero no en el presupuesto (solo campañas anteriores al presupuesto). TOTAL = ACUMULADO + otros bloques = total de la finca. Con un filtro de Condición o Breeder no hay otros bloques: el histórico no trae esos datos.",
        ]
      : []),
    ...(m.rows.some((r) => r.x.histOnly)
      ? [
          "Los bloques que solo están en el histórico de cosecha (ya no están en el presupuesto) llevan Condición «—», sin hectáreas actuales: el archivo de cosecha no trae Condición, Breeder ni hectáreas de hoy.",
        ]
      : []),
    "Edad = años de la planta al 1 de mayo del año en que empieza esa campaña, según las fechas de siembra de la base del servidor («—» si no hay fecha o la sembraron después).",
    ...(m.haSin > 0 && m.realCurrent
      ? [
          `ha del ACUMULADO = hectáreas de los bloques con kg en ${m.currentLabel}; no incluye ${fmt(m.haSin)} ha de bloques sin kg en esa campaña (los que aún no producen).`,
        ]
      : []),
    "La fila ACUMULADO es cociente de totales (t/ha = kg ÷ 1000 ÷ ha totales; kg/planta = kg ÷ plantas totales), no un promedio de promedios, como el Excel del presupuesto.",
  ];
  m.sub.forEach((t, i) => {
    if (t.hist)
      notes.push(
        `${m.campsCols[i]}: viene del histórico de cosecha y solo de los bloques del presupuesto que tienen dato ahí; el kg acumulado (con *) no es el total de toda la finca.`,
      );
  });
  m.sub.forEach((t, i) => {
    if (t.sinHa)
      notes.push(
        `${m.campsCols[i]}: el t/ha acumulado no incluye ${t.sinHa} bloque${t.sinHa === 1 ? "" : "s"} con kg pero sin hectáreas.`,
      );
    if (t.sinPl)
      notes.push(
        `${m.campsCols[i]}: el kg/planta acumulado no incluye ${t.sinPl} bloque${t.sinPl === 1 ? "" : "s"} con kg pero sin plantas registradas.`,
      );
  });
  return notes;
}

// Hoja «Resumen por campaña» (con sus dos gráficos si hay más de una campaña).
function expHistResumen(book, m, subtitle) {
  const nC = m.campsCols.length;
  const rs = book.addSheet("Resumen por campaña");
  rs.tab = "2F6FED";
  rs.gridlines = false;
  const rr = xlTitle(rs, "Resumen por campaña", subtitle, 6);
  const sumRows = m.campsCols.map((c, i) => [
    c === m.realCurrent ? `${c} (referencia)` : c,
    m.sub[i].kg,
    m.sub[i].tha,
    m.sub[i].kpl,
  ]);
  const t = xlTable(rs, rr, 1, {
    headers: ["Campaña", "Total kg", "t/ha", "kg/planta"],
    rows: sumRows,
    formats: ["text", "int", "dec1", "dec2"],
    filter: false,
    freeze: false,
    align: ["left", "right", "right", "right"],
  });
  rs.width(1, 22);
  if (nC >= 2) {
    rs.addChart({
      type: "bar",
      title: "Total de kg por campaña",
      yTitle: "kg",
      at: { col: 6, row: 4 },
      size: { w: 560, h: 300 },
      rotate: 0,
      cats: { col: 1, r1: t.r1, r2: t.r2 },
      series: [
        { name: "Total kg", col: 2, r1: t.r1, r2: t.r2, color: XL_GREEN },
      ],
    });
    rs.addChart({
      type: "line",
      title: "Productividad (t/ha) por campaña",
      yTitle: "t/ha",
      yFmt: "0.0",
      at: { col: 6, row: 21 },
      size: { w: 560, h: 300 },
      rotate: 0,
      cats: { col: 1, r1: t.r1, r2: t.r2 },
      series: [
        {
          name: "t/ha",
          col: 3,
          r1: t.r1,
          r2: t.r2,
          color: "2F6FED",
          width: 2.5,
        },
      ],
    });
  } else {
    rs.set(
      t.r2 + 2,
      1,
      "Hay una sola campaña en esta selección: no hay serie para graficar. Quita el filtro de Campaña para comparar varias.",
      XL.note,
    );
    rs.merge(t.r2 + 2, 1, t.r2 + 2, 6);
  }
}

// Hoja «Datos»: una fila por bloque y campaña, para tablas dinámicas.
function expHistDatos(book) {
  const ds = book.addSheet("Datos");
  ds.tab = EXP_GREY;
  const data = [
    ...productivityRowsWithHistory(),
    ...productivityOtherRows(),
  ].sort(
    (a, b) =>
      campaignOrder(a.campaign) - campaignOrder(b.campaign) ||
      String(a.empresa).localeCompare(String(b.empresa)) ||
      String(a.module).localeCompare(String(b.module), "es", {
        numeric: true,
      }) ||
      String(a.variety).localeCompare(String(b.variety)),
  );
  xlTable(ds, 1, 1, {
    headers: [
      "Empresa",
      "Campaña",
      "Módulo",
      "Variedad",
      "Condición",
      "Breeder",
      "kg",
      "t/ha",
      "kg/planta",
      "kg/planta estimado",
      "ha",
      "Plantas",
      "Edad",
      "Origen",
    ],
    rows: data.map((r) => {
      const age = parseFloat(
        sowingAge(r.empresa, r.module, r.variety, r.campaign).text,
      );
      return [
        r.empresa,
        r.campaign,
        String(r.module),
        r.variety,
        r.condition || "",
        r.licenciatario || "",
        r.kg ?? null,
        r.t_ha ?? null,
        r.kg_plant ?? null,
        r.kg_plant_estimated ? "Sí" : "",
        r.ha ?? null,
        r.plantas ?? null,
        isFinite(age) ? age : null,
        r.other || r.histOnly
          ? "Histórico de cosecha (no está en el presupuesto)"
          : r.fromHistory
            ? "Histórico de cosecha"
            : "Presupuesto",
      ];
    }),
    formats: [
      "text",
      "text",
      "text",
      "text",
      "text",
      "text",
      "int",
      "dec2",
      "dec2",
      "text",
      "dec1",
      "int",
      "dec1",
      "text",
    ],
    freezeCols: 0,
  });
}

async function exportHistoricoExcel() {
  const built = buildHistoricoBook();
  if (!built) {
    showToast(
      "No hay datos de productividad para exportar con estos filtros.",
      "warn",
    );
    return;
  }
  await expSave(built.book, built.name);
}

// GANTT DE PODA — dos hojas que dicen lo mismo que la pestaña «Gantt de poda» de Escenarios (mismos filtros, «Ver todo», «Ver variedad» y escenarios elegidos allí):
// el Gantt (la semana de poda de cada módulo en el presupuesto y en cada escenario) y el calendario (ha podadas por semana). Salen de ganttEditModel y
// ganttCalendarData (gantt.js), las mismas funciones que dibujan la pantalla.
const expHex = (c) =>
  String(c || "")
    .replace("#", "")
    .toUpperCase();
const expRgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
const expInk = (hex) =>
  0.299 * expRgb(hex)[0] + 0.587 * expRgb(hex)[1] + 0.114 * expRgb(hex)[2] > 150
    ? "17332B"
    : "FFFFFF"; // texto legible sobre ese relleno

// Encabezado de dos filas: columnas fijas a la izquierda (títulos en la segunda fila), meses combinados y semanas «S41»… desde la columna c0. Devuelve la primera fila de datos.
function expWeekHeader(sh, r, c0, posList, fixedTitles) {
  fixedTitles.forEach((t, j) => {
    sh.set(r, 1 + j, null, XL.header);
    sh.set(r + 1, 1 + j, t, j === 0 ? XL.headerLeft : XL.header);
  });
  ganttMonthGroups(posList).forEach((m) => {
    for (let k = m.from; k <= m.to; k++)
      sh.set(r, c0 + k, k === m.from ? m.name : null, XL.header);
    if (m.to > m.from) sh.merge(r, c0 + m.from, r, c0 + m.to);
  });
  posList.forEach((p, k) => {
    sh.set(r + 1, c0 + k, `S${ganttWeekAt(p)}`, XL.header);
    sh.width(c0 + k, 5.5);
  });
  sh.height(r, 20).height(r + 1, 24);
  return r + 2;
}

function expGanttSheet(book, subtitle, gantt) {
  const { model } = gantt;
  if (!model.items.length) return;
  const pl = model.posList,
    c0 = 9; // columnas fijas: Empresa, Módulo, Variedad, Campaña, ha, Fila, Poda (sem.), Δ sem.
  const sh = book.addSheet("Gantt de poda");
  sh.tab = "E8832F";
  sh.gridlines = false;
  xlTitle(sh, "Gantt de poda · por módulo y campaña", subtitle, 8);
  sh.set(
    3,
    1,
    `La barra del presupuesto${baseScenario() ? ` («${baseScenario().name}»)` : ""} = su semana de poda; cada fila «↳» = un escenario que la mueve (+ = más tarde, − = antes).${GANTT_EDIT_UI.showAll ? " «Ver todo» está activo: los bloques fuera del filtro van en gris." : ""}`,
    XL.subtitle,
  );
  const baseName = baseScenario()
    ? `Presupuesto: ${baseScenario().name}`
    : "Presupuesto";
  const first = expWeekHeader(sh, 5, c0, pl, [
    "Empresa",
    "Módulo",
    "Variedad",
    "Campaña",
    "ha",
    "Fila",
    "Poda (sem.)",
    "Δ sem.",
  ]);
  let r = first,
    cur = null;
  const hectares = (it) => it.rs.reduce((a, b) => a + (+b.ha_prod || 0), 0);
  model.items.forEach((it) => {
    const isBase = it.kind === "base";
    if (isBase) cur = it;
    const week = isBase ? it.baseWeek : it.week;
    const shift =
      !isBase && it.baseWeek != null && week != null
        ? ganttPos(week) - ganttPos(it.baseWeek)
        : null;
    const grey = isBase
      ? cur.dim
        ? { color: "8B96A1" }
        : {}
      : { color: "6D7F78" };
    const txt = (c, v, extra = {}) =>
      sh.set(r, c, v, { border: "thin", font: grey, ...extra });
    txt(1, cur.company);
    txt(2, String(cur.module));
    txt(
      3,
      isBase
        ? it.variety
        : uniq(it.rs.map((b) => b.variety))
            .sort()
            .join(", "),
    );
    txt(4, cur.campaign);
    txt(5, hectares(it), { fmt: XL_FMT.dec1 });
    txt(
      6,
      isBase
        ? it.rs[0]._real || it.realBar
          ? "Poda real"
          : baseName
        : `↳ ${it.name}`,
      isBase ? { font: { ...grey, b: true } } : {},
    );
    txt(7, week, { align: { h: "center" } });
    txt(8, shift, { align: { h: "center" }, fmt: "+0;-0;0" });
    pl.forEach((_, k) => sh.set(r, c0 + k, null, { border: "thin" }));
    const paint = (k, v, hex) =>
      sh.set(r, c0 + k, v, {
        fill: hex,
        font: { b: true, sz: 9, color: expInk(hex) },
        align: { h: "center" },
        border: "thin",
      });
    if (isBase)
      it.segs.forEach((s) => {
        for (let k = s.col; k <= s.colEnd; k++)
          paint(k, k === s.col ? ganttWeekAt(pl[k]) : null, expHex(it.color));
      });
    else if (it.col != null)
      for (let k = it.col; k <= (it.colEnd ?? it.col); k++)
        paint(k, k === it.col ? it.text : null, expHex(it.color));
    r++;
  });
  const last = r - 1;
  [9, 9, 24, 9, 8, 30, 10, 8].forEach((w, j) => sh.width(1 + j, w));
  sh.freezeAt(first, 5).autoFilter(first - 1, 1, last, 8);
  expNotes(
    sh,
    last + 2,
    "Cómo leer esta hoja",
    [
      "Es la misma información de la pestaña «Gantt de poda» de Escenarios, con los filtros de arriba de esa pantalla y los escenarios que ese Gantt tiene elegidos. Con «Ver variedad» apagado una fila es un módulo (si sus variedades podan en semanas distintas salen varias filas).",
      "En la barra va la semana de poda; en las filas «↳», la diferencia con el presupuesto en semanas (+2 = dos semanas más tarde). La columna «Poda (sem.)» trae la semana exacta de cada fila y «Δ sem.» la diferencia, para filtrar y ordenar.",
      ...(model.sinPoda.length
        ? [
            `${model.sinPoda.length} bloque${model.sinPoda.length === 1 ? "" : "s"} sin semana de poda en el presupuesto no se dibuja${model.sinPoda.length === 1 ? "" : "n"}.`,
          ]
        : []),
    ],
    12,
  );
}

function expCalendarSheet(book, subtitle, gantt) {
  const { model, rowsView } = gantt;
  const { data, iso } = ganttCalendarData(rowsView, model);
  if (!data.length) return;
  const pl = model.posList,
    c0 = 2,
    nW = pl.length;
  const sh = book.addSheet("Calendario de poda");
  sh.tab = "FFC000";
  sh.gridlines = false;
  xlTitle(sh, "Calendario de poda · hectáreas podadas por semana", subtitle, 8);
  sh.set(
    3,
    1,
    "Lo planeado en la programación (no el avance real de campo). Un escenario mueve el bloque completo a la semana elegida; una poda de varias semanas reparte sus ha parejo entre esas semanas.",
    XL.subtitle,
  );
  let r = expWeekHeader(sh, 5, c0, pl, ["Campaña · escenario"]);
  sh.set(5, c0 + nW, null, XL.header);
  sh.set(6, c0 + nW, "Total ha", XL.header);
  const first = r;
  const mx = Math.max(
    0.01,
    ...data
      .flatMap((d) => [d.base, ...d.scs.map((x) => x.w)])
      .flatMap((w) => pl.map((p) => w.ha[p])),
  );
  const line = (w, label, hex) => {
    sh.set(r, 1, label, { border: "thin", font: { b: true } });
    pl.forEach((p, k) => {
      const v = w.ha[p];
      sh.set(r, c0 + k, v >= 0.05 ? v : null, {
        border: "thin",
        fmt: XL_FMT.dec1,
        align: { h: "center" },
        font: { sz: 9 },
        ...(v >= 0.04
          ? { fill: expBlend(expRgb(hex), Math.min(1, 0.12 + (0.5 * v) / mx)) }
          : {}),
      });
    });
    sh.set(r, c0 + nW, w.total, { ...XL.total, fmt: XL_FMT.dec1 });
    r++;
  };
  data.forEach((d) => {
    line(
      d.base,
      `${d.camp} · ${baseScenario() ? `Presupuesto: ${baseScenario().name}` : "Presupuesto"}`,
      expHex(ganttBaseColor()),
    );
    d.scs.forEach(({ sr, w }) =>
      line(w, `${d.camp} · ${sr.name}`, expHex(sr.color)),
    );
  });
  if (data.length > 1) {
    // lo que cae en la misma semana en todas las campañas, con el escenario principal de cada una
    const tot = pl.map((p) => data.reduce((a, d) => a + d.mw.ha[p], 0));
    const mxT = Math.max(0.01, ...tot);
    sh.set(r, 1, `Total de las ${data.length} campañas`, { ...XL.total });
    tot.forEach((v, k) =>
      sh.set(r, c0 + k, v >= 0.05 ? v : null, {
        ...XL.total,
        fmt: XL_FMT.dec1,
        align: { h: "center" },
        font: { b: true, sz: 9 },
        ...(v >= 0.05
          ? {
              fill: expBlend([23, 51, 43], Math.min(1, 0.08 + (0.3 * v) / mxT)),
            }
          : {}),
      }),
    );
    sh.set(r, c0 + nW, expSum(tot), { ...XL.total, fmt: XL_FMT.dec1 });
    r++;
  }
  sh.width(1, 38).width(c0 + nW, 10);
  sh.freezeAt(first, 2);
  const tTotal = expSum(data.map((d) => d.mw.total)),
    tHoy = expSum(data.map((d) => d.hoy));
  const sumRows = data.map((d) => [
    `${d.camp}${d.main ? ` · ${d.main.sr.name}` : ""}`,
    d.mw.total,
    d.hoy,
    d.mw.total > 0 ? d.hoy / d.mw.total : null,
  ]);
  if (data.length > 1)
    sumRows.push([
      "Todas las campañas",
      tTotal,
      tHoy,
      tTotal > 0 ? tHoy / tTotal : null,
    ]);
  const st = xlTable(sh, r + 2, 1, {
    headers: [
      "Avance programado",
      "ha total",
      `ha hasta hoy (semana ${iso.week})`,
      "% avance",
    ],
    rows: sumRows,
    formats: ["text", "dec1", "dec1", "pct0"],
    filter: false,
    freeze: false,
    widths: false,
    headerHeight: 34,
  });
  expNotes(
    sh,
    st.r2 + 2,
    "Cómo leer esta hoja",
    [
      "Mismas semanas del Gantt de poda. El color de cada celda sube con las hectáreas de esa semana; la columna «Total ha» suma la campaña y el escenario de cada fila. «Hasta hoy» es lo que la programación planea haber podado hasta esta semana.",
    ],
    12,
  );
}

// 2) ESCENARIOS — resumen, curva semanal (con gráficos), detalle por bloque y aporte por módulo
function buildEscenariosBook() {
  const m = expEscenariosModelo();
  if (!m) return null;
  const { camps, multi, subtitle, gantt } = m;
  const book = new XlBook({ title: "Escenarios · curva semanal de cosecha" });
  expEscResumen(book, m);
  expEscCurva(book, m);
  expGanttSheet(book, subtitle, gantt);
  expCalendarSheet(book, subtitle, gantt);
  expEscDetalle(book, m);
  expEscAporte(book, m);
  const label = multi ? `${camps.length}campanas` : expSlug(camps[0]);
  return { book, name: `Escenarios_${label}_${xlStamp()}.xlsx` };
}

// Lo que comparten las hojas del libro de Escenarios: el mismo cálculo de la pantalla (aggregate, guardados, ejecución real, matriz de poda y Gantt). Sin filas, null.
function expEscenariosModelo() {
  const rs = filteredRows();
  if (!rs.length) return null;
  const camps = uniq(rs.map((r) => r.campaign)).sort(
    (x, y) => campaignOrder(x) - campaignOrder(y),
  );
  const multi = camps.length > 1;
  const a = aggregate(rs);
  const saved = multi
    ? []
    : compareScenarios(rs).map((s) => ({ s, agg: aggregate(rs, s) }));
  const noEffect =
    !multi && podaMatrixLoaded() ? aggregate(rs, null, false) : null;
  const pd = podaMatrixLoaded()
    ? podaKgDelta(rs)
    : { dKg: 0, moved: 0, sin: new Map() };
  const showRaw = !!noEffect && Math.abs(pd.dKg) >= 0.5;
  const perCamp = multi
    ? camps.map((c) => ({
        c,
        agg: aggregate(rs.filter((r) => r.campaign === c)),
      }))
    : null;
  const execRows = multi ? [] : executionCurveRows();
  let execArr = null;
  if (execRows.length) {
    execArr = Array(52).fill(0);
    execRows.forEach((r) => {
      const i = campaignWeekToIndex(r.week);
      if (i !== null) execArr[i] += +r.kg || 0;
    });
  }
  const axis = weekAxis(
    weekWindow(
      multi
        ? perCamp.flatMap((x) => [x.agg.base, x.agg.cur])
        : [
            a.base,
            a.cur,
            execArr,
            noEffect && noEffect.cur,
            ...saved.map((x) => x.agg.cur),
          ],
    ),
    camps,
  );
  const bt = expSum(a.base),
    ct = expSum(a.cur);
  const campText = multi
    ? `${camps.length} campañas (${camps[0]} a ${camps[camps.length - 1]})`
    : camps[0];
  const subtitle = `${expFilterText("sim")} · Exportado el ${xlNow()}`;
  const nMod = Object.keys(state.overrides).length;
  const gantt = ganttEditModel();
  return {
    rs,
    camps,
    multi,
    a,
    saved,
    noEffect,
    pd,
    showRaw,
    perCamp,
    execArr,
    axis,
    bt,
    ct,
    campText,
    subtitle,
    nMod,
    gantt,
  };
}

// Hoja «Resumen»: escenario actual frente al presupuesto, ajustes, guardados que se comparan y avisos de la pantalla.
function expEscResumen(book, m) {
  const {
    camps,
    multi,
    a,
    saved,
    perCamp,
    pd,
    bt,
    ct,
    campText,
    subtitle,
    nMod,
  } = m;
  const sh = book.addSheet("Resumen");
  sh.tab = XL_GREEN;
  sh.gridlines = false;
  let r = xlTitle(sh, "Escenarios · curva semanal de cosecha", subtitle, 8);
  r = expSection(sh, r, "Escenario actual frente al presupuesto", 3);
  // Pico semanal de UNA campaña: con varias, el de la campaña más alta (nunca la suma de semanas de temporadas distintas).
  let peakVal = 0,
    peakIdx = 0,
    peakCamp = null;
  if (multi)
    perCamp.forEach((x) => {
      const mx = Math.max(...x.agg.cur, 0);
      if (mx > peakVal) {
        peakVal = mx;
        peakIdx = x.agg.cur.indexOf(mx);
        peakCamp = x.c;
      }
    });
  else {
    peakVal = Math.max(...a.cur, 0);
    peakIdx = a.cur.indexOf(peakVal);
  }
  r = xlKeyValues(sh, r, 1, [
    ["Campaña(s)", campText],
    [`${baseLabel()} (kg)`, bt, "int"],
    ["Escenario actual (kg)", ct, "int"],
    ["Diferencia (kg)", ct - bt, "int"],
    ["Diferencia (%)", bt ? ct / bt - 1 : null, "pct"],
    [
      "Hectáreas productivas" + (multi ? " (promedio por campaña)" : ""),
      multi ? a.ha / camps.length : a.ha,
      "dec1",
    ],
    ["Productividad (t/ha)", a.ha ? ct / a.ha / 1000 : null, "dec1"],
    [
      multi ? "Pico semanal (kg, campaña más alta)" : "Pico semanal (kg)",
      peakVal,
      "int",
    ],
    [
      "Semana del pico",
      peakVal
        ? `S${weeks[peakIdx]} · ${months[peakIdx]}${peakCamp ? ` · campaña ${peakCamp}` : ""}`
        : "—",
    ],
  ]);
  r = expSection(sh, r, "Ajustes que tiene el escenario", 3);
  const withPrune = Object.values(state.overrides).filter(
    (o) => o && o.targetPrune != null,
  ).length;
  const withYield = Object.values(state.overrides).filter(
    (o) => o && o.targetYield != null,
  ).length;
  const curvesOn = state.curves.filter((c) => c.enabled !== false);
  r = xlKeyValues(sh, r, 1, [
    ["Bloques con ajustes", nMod, "int"],
    ["  con la semana de poda movida", withPrune, "int"],
    ["  con otro kg/planta", withYield, "int"],
    ["Efecto de la matriz de poda (kg)", pd.dKg, "int"],
    [
      "Matriz de poda",
      podaMatrixLoaded()
        ? `${PODA_MATRIX.byVariety.size} variedades · ${PODA_YEAR_TYPES[PODA_YEAR_TYPE].label.toLowerCase()}${podaYearSummary() ? ` (por defecto; ${podaYearSummary()})` : ""}${podaMatrixEditedCount() ? ` · ${podaMatrixEditedCount()} valores editados` : ""}`
        : "Sin matriz cargada",
    ],
    [
      "Curvas propias activas",
      curvesOn.length
        ? curvesOn
            .map(
              (c) =>
                `${c.variety}${c.company ? " · " + c.company : ""}${c.module ? " · M" + c.module : ""}`,
            )
            .join(" | ")
        : "Ninguna",
    ],
  ]);
  if (saved.length) {
    r = expSection(sh, r, "Escenarios guardados que se comparan", 3);
    sh.set(r, 1, "Escenario", XL.headerLeft);
    sh.set(r, 2, "Total kg", XL.header);
    sh.set(r, 3, "Δ vs presupuesto", XL.header);
    r++;
    saved.forEach(({ s, agg }) => {
      const t = expSum(agg.cur);
      sh.set(r, 1, s.name, XL.text);
      sh.set(r, 2, t, { border: "thin", fmt: XL_FMT.int });
      sh.set(r, 3, bt ? t / bt - 1 : null, { border: "thin", fmt: XL_FMT.pct });
      r++;
    });
    r++;
  }
  if (multi) {
    r = expSection(sh, r, "Resumen por campaña", 6);
    [
      "Campaña",
      "Presupuesto kg",
      "Escenario kg",
      "Δ kg",
      "Δ %",
      "Pico semanal kg",
    ].forEach((t, j) => sh.set(r, 1 + j, t, j ? XL.header : XL.headerLeft));
    r++;
    perCamp.forEach(({ c, agg }) => {
      const b = expSum(agg.base),
        cu = expSum(agg.cur);
      [
        c,
        b,
        cu,
        cu - b,
        b ? cu / b - 1 : null,
        Math.max(...agg.cur, 0),
      ].forEach((v, j) =>
        sh.set(r, 1 + j, v, {
          border: "thin",
          ...(j
            ? {
                fmt: [
                  null,
                  XL_FMT.int,
                  XL_FMT.int,
                  XL_FMT.int,
                  XL_FMT.pct,
                  XL_FMT.int,
                ][j],
              }
            : {}),
        }),
      );
      r++;
    });
    r++;
  }
  r = expNotes(
    sh,
    r,
    "Avisos de la pantalla",
    expVisibleNotes([
      "podaCoverageNote",
      "missingDataNote",
      "sustitutoDataNote",
      "lejanaDataNote",
      "edicionPodaDataNote",
      "podaEffectNote",
      "executionCurveNote",
      "multiCampaignNote",
    ]),
    8,
  );
  sh.width(1, 38).width(2, 22).width(3, 16);
  [4, 5, 6, 7, 8].forEach((c) => sh.width(c, 14));
}

// Hoja «Curva semanal»: kg por semana del presupuesto, el escenario actual y los comparados, con su diferencia y dos gráficos.
function expEscCurva(book, m) {
  const {
    camps,
    multi,
    a,
    saved,
    noEffect,
    showRaw,
    perCamp,
    execArr,
    axis,
    campText,
    subtitle,
  } = m;
  const ws = book.addSheet("Curva semanal");
  ws.tab = "2F6FED";
  const wr = xlTitle(
    ws,
    `Curva semanal de cosecha (kg por semana) · ${campText}`,
    subtitle,
    8,
  );
  const { rot, win } = axis;
  const k = win.idx.findIndex((i, pos) => pos > 0 && i === 0);
  const yearOf = (pos) =>
    multi
      ? ""
      : ` ${2000 + parseInt(camps[0], 10) + (k > 0 && pos >= k ? 1 : 0)}`;
  const headers = ["Semana", "Mes"];
  const cols = []; // { name, data (en orden del eje), fmt, color }
  const addCol = (name, arr, color, extra = {}) => {
    const { rotated, ...rest } = extra;
    headers.push(name);
    cols.push({ name, data: rotated ? arr : rot(arr), color, ...rest });
  }; // rotated: ya viene en el orden del eje
  if (multi) {
    perCamp.forEach(({ c, agg }, i) =>
      addCol(`Escenario ${c}`, agg.cur, EXP_COLORS[i % EXP_COLORS.length]),
    );
  } else {
    addCol(baseLabel(), a.base, EXP_BASE, { dash: "dash", width: 2 });
    addCol("Escenario actual", a.cur, expCur(), { width: 3 });
    saved.forEach(({ s, agg }) =>
      addCol(
        s.name,
        agg.cur,
        (s.color || "#2F6FED").replace("#", "").toUpperCase(),
      ),
    );
    if (showRaw)
      addCol("Sin matriz de poda", noEffect.cur, expCur(), {
        dash: "dash",
        width: 1.5,
      });
    if (execArr)
      addCol("Ejecución real", trimZeroEnds(rot(execArr)), "FF922E", {
        raw: true,
        rotated: true,
      });
  }
  const nData = cols.length;
  const dCols = [];
  if (!multi) {
    headers.push("Δ vs presupuesto (kg)");
    dCols.push("delta");
    if (showRaw) {
      headers.push("Por mover la semana (kg)", "Por la matriz (kg)");
      dCols.push("timing", "matrix");
    }
    headers.push("Δ vs presupuesto (%)");
    dCols.push("pct");
  }
  const rawBaseR = noEffect ? rot(noEffect.base) : null; // el base SIN matriz, en el orden del eje: cada causa se compara contra la misma causa del base (igual que la pantalla)
  const baseC = cols.findIndex((c) => c.name === baseLabel()),
    curC = cols.findIndex((c) => c.name === "Escenario actual"),
    rawC = cols.findIndex((c) => c.name === "Sin matriz de poda");
  const body = win.idx.map((wi, pos) => {
    const row = [`S${weeks[wi]}`, `${months[wi]}${yearOf(pos)}`];
    cols.forEach((c) =>
      row.push(
        c.raw ? (c.data[pos] == null ? null : c.data[pos]) : c.data[pos],
      ),
    );
    if (!multi) {
      const base = cols[baseC].data[pos],
        cur = cols[curC].data[pos];
      row.push(cur - base);
      if (showRaw) {
        const raw = cols[rawC].data[pos],
          rb = rawBaseR[pos];
        row.push(raw - rb, cur - raw - (base - rb));
      }
      row.push(base ? cur / base - 1 : null);
    }
    return row;
  });
  const fmts = [
    "text",
    "text",
    ...cols.map(() => "int"),
    ...dCols.map((c) => (c === "pct" ? "pct" : "int")),
  ];
  const totalRow = [
    "Total",
    "",
    ...cols.map((c) => (c.raw ? null : expSum(c.data))),
    ...dCols.map((c) => {
      if (c === "pct")
        return multi || !expSum(cols[baseC].data)
          ? null
          : expSum(cols[curC].data) / expSum(cols[baseC].data) - 1;
      if (c === "delta")
        return expSum(cols[curC].data) - expSum(cols[baseC].data);
      if (c === "timing") return expSum(cols[rawC].data) - expSum(rawBaseR);
      return (
        expSum(cols[curC].data) -
        expSum(cols[rawC].data) -
        (expSum(cols[baseC].data) - expSum(rawBaseR))
      );
    }),
  ];
  const t = xlTable(ws, wr, 1, {
    headers,
    rows: body,
    formats: fmts,
    total: totalRow,
    freezeCols: 2,
    align: ["left", "left"],
    styleFor: (v, i, j) =>
      j >= 2 + nData && typeof v === "number"
        ? { font: { color: v < 0 ? "C8341C" : v > 0 ? "0B9E71" : "394052" } }
        : null,
  });
  const chartCol = headers.length + 2;
  const lineSeries = cols.map((c, i) => ({
    nameRef: { col: 3 + i, row: wr },
    col: 3 + i,
    r1: t.r1,
    r2: t.r2,
    color: c.color,
    dash: c.dash,
    width: c.width || 2,
  }));
  ws.addChart({
    type: "line",
    title: multi
      ? "Curva semanal por campaña"
      : "Curva semanal: presupuesto, escenario actual y comparaciones",
    yTitle: "kg/semana",
    at: { col: chartCol, row: 4 },
    size: { w: 760, h: 360 },
    cats: { col: 1, r1: t.r1, r2: t.r2 },
    series: lineSeries,
  });
  if (!multi) {
    const dStart = 3 + nData;
    const dSeries = showRaw
      ? [
          {
            nameRef: { col: dStart + 1, row: wr },
            col: dStart + 1,
            r1: t.r1,
            r2: t.r2,
            color: "0B9E71",
          },
          {
            nameRef: { col: dStart + 2, row: wr },
            col: dStart + 2,
            r1: t.r1,
            r2: t.r2,
            color: "FF922E",
          },
        ]
      : [
          {
            nameRef: { col: dStart, row: wr },
            col: dStart,
            r1: t.r1,
            r2: t.r2,
            color: "0B9E71",
          },
        ];
    ws.addChart({
      type: showRaw ? "barStacked" : "bar",
      title:
        "Diferencia contra el presupuesto" + (showRaw ? " (por causa)" : ""),
      yTitle: "kg/semana",
      at: { col: chartCol, row: 24 },
      size: { w: 760, h: 320 },
      cats: { col: 1, r1: t.r1, r2: t.r2 },
      series: dSeries,
    });
  }
  ws.width(1, 10).width(2, 12);
  expNotes(
    ws,
    t.totalRow + 2,
    "Cómo leer esta tabla",
    [
      multi
        ? "Cada columna es el escenario actual de una campaña (cada campaña es una temporada distinta: sus semanas no se suman entre sí). Elige una sola campaña en la pantalla para ver también el presupuesto, los escenarios guardados y la diferencia por semana."
        : "Δ vs presupuesto = escenario actual − presupuesto de esa semana. " +
          (showRaw
            ? "«Por mover la semana» es lo que cambia solo por correr la cosecha en el tiempo; «Por la matriz» es lo que cambian los kg por el factor de la matriz de poda."
            : ""),
      "El eje empieza donde empieza la cosecha y cruza el cambio de año, igual que en la pantalla.",
    ],
    8,
  );
}

// Hoja «Detalle por bloque»: una fila por bloque con su poda y kg/planta en el presupuesto, en cada escenario del Gantt y en el actual.
function expEscDetalle(book, m) {
  const { rs, gantt } = m;
  const ds = book.addSheet("Detalle por bloque");
  ds.tab = "0B9E71";
  const blocks = rs
    .slice()
    .sort(
      (x, y) =>
        campaignOrder(x.campaign) - campaignOrder(y.campaign) ||
        String(x.company).localeCompare(String(y.company)) ||
        String(x.module).localeCompare(String(y.module), "es", {
          numeric: true,
        }) ||
        String(x.variety).localeCompare(String(y.variety)),
    );
  const scenCols = gantt.model.series.filter((sr) => sr.id !== "__current__"); // escenarios guardados que muestra el Gantt: una columna con su semana de poda
  const nSc = scenCols.length;
  const brows = blocks.map((b) => {
    const o = state.overrides[rowKey(b)] || {};
    const gBase = ganttBaseView(b).base;
    const g = gridCellModel(b, true); // siempre los ajustes actuales (el resumen sale de ellos), aunque haya un escenario resaltado en el Editor
    const kgBase = baseCurveFor(b).reduce((u, v) => u + v, 0);
    return {
      moved: o.targetPrune != null || o.targetYield != null,
      gBase,
      cells: [
        b.campaign,
        b.company,
        String(b.module),
        b.variety,
        b.condition || "",
        b.licenciatario || "",
        b.base_prune ?? null,
        g.prune ?? null,
        ...scenCols.map((sr) => ganttTarget(b, sr.overrides) ?? gBase),
        g.baseYield ?? null,
        g.yieldCalc ?? null,
        g.yieldTyped ?? null,
        kgBase,
        g.kg,
        g.kg - kgBase,
        kgBase ? g.kg / kgBase - 1 : null,
      ],
    };
  });
  const dt = xlTable(ds, 1, 1, {
    headers: [
      "Campaña",
      "Empresa",
      "Módulo",
      "Variedad",
      "Condición",
      "Breeder",
      "Poda base (sem.)",
      "Poda escenario (sem.)",
      ...scenCols.map((sr) => `Poda: ${sr.name} (sem.)`),
      "kg/planta presupuesto",
      "kg/planta calculado (poda del escenario)",
      "kg/planta digitado",
      "kg presupuesto",
      "kg escenario",
      "Δ kg",
      "Δ %",
    ],
    rows: brows.map((x) => x.cells),
    formats: [
      "text",
      "text",
      "text",
      "text",
      "text",
      "text",
      "int",
      "int",
      ...scenCols.map(() => "int"),
      "dec2",
      "dec2",
      "dec2",
      "int",
      "int",
      "int",
      "pct",
    ],
    align: [null, null, "center"],
    freezeCols: 4,
    total: [
      "Total",
      "",
      "",
      "",
      "",
      "",
      null,
      null,
      ...scenCols.map(() => null),
      null,
      null,
      null,
      expSum(brows.map((x) => x.cells[11 + nSc])),
      expSum(brows.map((x) => x.cells[12 + nSc])),
      expSum(brows.map((x) => x.cells[13 + nSc])),
      null,
    ],
    styleFor: (v, i, j) => {
      const mv = brows[i].moved;
      if (j === 7 || j === 9 + nSc)
        return mv && v !== brows[i].cells[j - 1]
          ? { fill: "FFF3CC", font: { b: true, color: "805814" } }
          : null;
      if (j > 7 && j < 8 + nSc)
        return v != null && v !== brows[i].gBase
          ? { fill: "FFF3CC", font: { b: true, color: "805814" } }
          : null; // poda de un escenario distinta de la del presupuesto
      if (j === 13 + nSc || j === 14 + nSc)
        return typeof v === "number"
          ? {
              font: {
                color:
                  v < -0.0005 ? "C8341C" : v > 0.0005 ? "0B9E71" : "394052",
              },
            }
          : null;
      return null;
    },
  });
  ds.width(7, 12).width(8, 12);
  const nBlocksMod = brows.filter((x) => x.moved).length;
  expNotes(
    ds,
    dt.totalRow + 2,
    "Cómo leer esta tabla",
    [
      `Se muestran los ${rs.length} bloques de la selección${nBlocksMod ? `; ${nBlocksMod} tienen ajustes (celdas en amarillo: poda o kg/planta distintos del presupuesto)` : " (sin ajustes: el escenario es igual al presupuesto)"}.`,
      ...(nSc
        ? [
            `Las columnas «Poda: …» son la semana de poda de cada escenario guardado que muestra el Gantt (hoja «Gantt de poda»); en amarillo, las que difieren de la poda del presupuesto elegido.`,
          ]
        : []),
      "kg/planta calculado = el kg/planta del Excel × el factor de la matriz de la semana de poda del escenario, con el tipo de año de la campaña (neutral salvo que se rotule otro en el Editor), igual que el F-PYA original: con año neutral y sin mover la poda es el del Excel; al mover la poda o usar otro tipo de año cambia; no depende de lo digitado. kg/planta digitado = el que se escribió en el Editor; manda tal cual (kg = digitado × plantas, sin factor de la matriz). Vacío = sin ajuste.",
    ],
    10,
  );
}

// Hoja «Aporte por módulo»: kg del escenario actual por módulo, frente al presupuesto, con su gráfico.
function expEscAporte(book, m) {
  const { rs, bt, ct, campText, subtitle } = m;
  const mods = new Map();
  rs.forEach((b) => {
    const o = state.overrides[rowKey(b)] || {};
    const cur = curveForRow(b, o).reduce((u, v) => u + v, 0),
      base = baseCurveFor(b).reduce((u, v) => u + v, 0);
    const e = mods.get(b.module) || { cur: 0, base: 0 };
    e.cur += cur;
    e.base += base;
    mods.set(b.module, e);
  });
  const mrows = [...mods.entries()].sort((x, y) => y[1].cur - x[1].cur);
  const ms = book.addSheet("Aporte por módulo");
  ms.tab = "FF922E";
  ms.gridlines = false;
  const mr = xlTitle(
    ms,
    `Aporte por módulo al escenario actual · ${campText}`,
    subtitle,
    6,
  );
  const mt = xlTable(ms, mr, 1, {
    headers: [
      "Módulo",
      "Escenario kg",
      "% del total",
      "Presupuesto kg",
      "Δ kg",
    ],
    rows: mrows.map(([m, e]) => [
      `Módulo ${m}`,
      e.cur,
      ct ? e.cur / ct : null,
      e.base,
      e.cur - e.base,
    ]),
    formats: ["text", "int", "pct", "int", "int"],
    filter: false,
    freeze: false,
    total: ["Total", ct, 1, bt, ct - bt],
  });
  ms.width(1, 18);
  const top = Math.min(18, mrows.length);
  ms.addChart({
    type: "barH",
    title: `Aporte por módulo (los ${top} mayores)`,
    yTitle: "kg",
    at: { col: 8, row: 4 },
    size: { w: 640, h: 90 + 24 * top },
    cats: { col: 1, r1: mt.r1, r2: mt.r1 + top - 1 },
    series: [
      {
        name: "Escenario kg",
        col: 2,
        r1: mt.r1,
        r2: mt.r1 + top - 1,
        color: EXP_COLORS[2],
      },
    ],
  });
}

async function exportEscenariosExcel() {
  const built = buildEscenariosBook();
  if (!built) {
    showToast(
      "No hay bloques en esta selección para exportar. Cambia los filtros de arriba.",
      "warn",
    );
    return;
  }
  await expSave(built.book, built.name);
}

// 3) WISH LIST — resumen y comparación, semana a semana (con gráficos), cobertura por grupo y precios
function buildWishBook() {
  if (!rows.length || !DATA.wish) return null;
  const rs = filteredRows();
  if (!rs.length) return null;
  const m = wishModel(rs, _weekDetailCamp);
  const book = new XlBook({
    title: "Wish List · demanda comercial frente a la oferta",
  });
  const subtitle = `${expFilterText("sim")} · Exportado el ${xlNow()}`;
  expWishResumen(book, m, subtitle);
  expWishSemanal(book, m, subtitle);
  expWishGrupos(book, m, subtitle);
  expWishPrecios(book);
  return { book, name: `WishList_${expSlug(m.campView)}_${xlStamp()}.xlsx` };
}

// Hoja «Resumen»: indicadores, comparación de escenarios (con sus gráficos) y avisos de la pantalla.
function expWishResumen(book, m, subtitle) {
  const { c, campView, mCur, mBase, mWish, hasPrice, revCur, revBase } = m;
  const baseTotal = mBase.total;
  const sh = book.addSheet("Resumen");
  sh.tab = "203864";
  sh.gridlines = false;
  let r = xlTitle(
    sh,
    "Wish List · demanda comercial frente a la oferta",
    subtitle,
    10,
  );
  r = expSection(
    sh,
    r,
    "Indicadores" +
      (c.byCamp
        ? ` (${c.camps.length} campañas, calculadas una por una y sumadas)`
        : ` (campaña ${campView})`),
    3,
  );
  r = xlKeyValues(sh, r, 1, [
    ["Wish List (kg)", mWish.total, "int"],
    ["Escenario actual (kg)", mCur.total, "int"],
    [
      "Escenario vs presupuesto",
      baseTotal ? mCur.total / baseTotal - 1 : null,
      "pct",
    ],
    ["Cobertura del wish (escenario actual)", mCur.cobertura, "pct"],
    ["Cobertura del wish (presupuesto)", mBase.cobertura, "pct"],
    [
      "Semana pico del escenario",
      `${wishWeekLabel(mCur.peakIdx)}${c.byCamp && mCur.peakCamp ? ` (${mCur.peakCamp})` : ""} · ${fmt(mCur.peakVal)} kg`,
    ],
    [
      "Semana pico del wish",
      `${wishWeekLabel(mWish.peakIdx)}${c.byCamp && mWish.peakCamp ? ` (${mWish.peakCamp})` : ""} · ${fmt(mWish.peakVal)} kg`,
    ],
    ["Faltante frente al wish (kg)", mCur.faltante, "int"],
    ["Exceso frente al wish (kg)", mCur.exceso, "int"],
    [
      "Ingreso estimado del escenario (USD)",
      hasPrice ? revCur.usd : "Sin precios ingresados",
      hasPrice ? "usd" : null,
    ],
    [
      "Precio medio del escenario (USD/kg)",
      hasPrice && revCur.avg != null ? revCur.avg : "Sin precios ingresados",
      hasPrice && revCur.avg != null ? "dec2" : null,
    ],
    [
      "Ingreso del presupuesto (USD)",
      hasPrice ? revBase.usd : "Sin precios ingresados",
      hasPrice ? "usd" : null,
    ],
    [
      "Precio medio del presupuesto (USD/kg)",
      hasPrice && revBase.avg != null ? revBase.avg : "Sin precios ingresados",
      hasPrice && revBase.avg != null ? "dec2" : null,
    ],
    ["Efecto de la semana de poda (kg)", revCur.dKg, "int"],
  ]);
  r = expSection(sh, r, "Comparación de escenarios", 10);
  const cmpRows = wishCompareRows(c, wishCmpOpts()); // las curvas y la referencia elegidas en «Brecha y comparación»
  const refL = cmpRows.refInfo.label;
  [
    "Curva",
    "Total kg",
    `Δ vs ${refL}`,
    "Cobertura",
    "Faltante kg",
    "Exceso kg",
    "Precio medio USD/kg",
    "Ingreso USD (precio × cantidad)",
    `Δ ingreso vs ${refL}`,
    "Δ kg por la poda",
  ].forEach((t, j) => sh.set(r, 1 + j, t, j ? XL.header : XL.headerLeft));
  sh.height(r, 32);
  const cmpHead = r;
  r++;
  cmpRows.forEach((d, i) => {
    const zebra = i % 2 === 1 ? XL_GREY : null;
    const b = (fmt) => ({
      border: "thin",
      ...(fmt ? { fmt } : {}),
      ...(zebra ? { fill: zebra } : {}),
    });
    const scen = d.kind === "cur" || d.kind === "saved";
    sh.set(r, 1, d.label, b(null));
    sh.set(r, 2, d.m.total, b(XL_FMT.int));
    sh.set(r, 3, d.kind === "wish" ? null : d.dKgPct, b(XL_FMT.pct));
    sh.set(r, 4, d.kind === "wish" ? 1 : d.m.cobertura, b(XL_FMT.pct0));
    sh.set(r, 5, d.kind === "wish" ? null : d.m.faltante, b(XL_FMT.int));
    sh.set(r, 6, d.kind === "wish" ? null : d.m.exceso, b(XL_FMT.int));
    sh.set(r, 7, hasPrice ? d.rev.avg : null, b(XL_FMT.dec2));
    sh.set(r, 8, hasPrice ? d.rev.usd : null, b(XL_FMT.usd));
    sh.set(r, 9, d.dUsdPct, b(XL_FMT.pct));
    sh.set(r, 10, scen ? d.rev.dKg : null, b(XL_FMT.int));
    r++;
  });
  const cmpFirst = cmpHead + 1,
    cmpLast = r - 1;
  r++;
  // filas: wish (cmpFirst), base, escenario actual y guardados -> los gráficos no incluyen la fila del wish en la cobertura
  sh.addChart({
    type: "bar",
    title: "Cobertura del wish por escenario",
    yTitle: "% del wish cubierto",
    yFmt: "0%",
    rotate: 0,
    at: { col: 4, row: 4 },
    size: { w: 440, h: 270 },
    cats: { col: 1, r1: cmpFirst + 1, r2: cmpLast },
    series: [
      {
        name: "Cobertura",
        col: 4,
        r1: cmpFirst + 1,
        r2: cmpLast,
        color: "8051B9",
      },
    ],
  });
  if (hasPrice)
    sh.addChart({
      type: "bar",
      title: "Ingreso (precio × cantidad) por escenario",
      yTitle: "USD",
      yFmt: "#,##0",
      rotate: 0,
      at: { col: 9, row: 4 },
      size: { w: 440, h: 270 },
      cats: { col: 1, r1: cmpFirst, r2: cmpLast },
      series: [
        {
          name: "Ingreso USD",
          col: 8,
          r1: cmpFirst,
          r2: cmpLast,
          color: "0F6A57",
        },
      ],
    });
  const wishNotes = [...document.querySelectorAll("#wishNotes .note")]
    .map((n) => n.textContent.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  r = Math.max(r, 24);
  r = expNotes(sh, r, "Avisos de la pantalla", wishNotes, 10);
  r = expNotes(
    sh,
    r,
    "Cómo leer estos números",
    [
      "Cobertura = suma de lo que el escenario cubre cada semana (el menor entre lo que cosecha y lo que pide el wish) ÷ el total del wish.",
      "Faltante / Exceso = kg que faltan o sobran frente al wish, semana a semana (no se compensan entre semanas ni entre campañas).",
      hasPrice
        ? "Ingreso = precio × cantidad: los kg de cada semana (ya con el efecto de la poda) por el precio de esa semana y condición, de la hoja «Precios» (USD/kg). Una semana con kg pero sin precio no suma (nunca se asume 0). Precio medio = ingreso ÷ kg que tienen precio."
        : "Sin precios ingresados no se calcula el ingreso: se cargan en «Escenarios y Wish List», pestaña «Precios».",
    ],
    10,
  );
  sh.width(1, 40)
    .width(2, 16)
    .width(3, 14)
    .width(4, 13)
    .width(5, 14)
    .width(6, 14)
    .width(7, 16)
    .width(8, 20)
    .width(9, 18)
    .width(10, 16);
}

// Hoja «Semanal»: semana a semana el wish, el presupuesto, el escenario y los guardados, con cubierto, faltante, exceso e ingreso.
function expWishSemanal(book, m, subtitle) {
  const { c, view, campView, hasPrice } = m;
  const { rot, win } = view.axis;
  const ws = book.addSheet("Semanal");
  ws.tab = "2F6FED";
  const wr = xlTitle(ws, `Semana a semana · campaña ${campView}`, subtitle, 10);
  const k = win.idx.findIndex((i, pos) => pos > 0 && i === 0);
  const yearOf = (pos) =>
    ` ${2000 + parseInt(campView, 10) + (k > 0 && pos >= k ? 1 : 0)}`;
  const wish = rot(view.tot.wish),
    base = rot(view.tot.base),
    cur = rot(view.tot.cur);
  const savedArr = view.saved.map((s) => ({ s, a: rot(view.tot.saved[s.id]) }));
  const priceOf = (key, i) => (WISH_PRICES[key] ? WISH_PRICES[key][i] : null);
  // Ingreso de la semana = kg × precio de cada condición que SÍ tiene precio (igual que el resumen); si a alguna condición con
  // kg le falta el precio, el ingreso de esa semana es parcial y se marca.
  const weekRev = Array(52).fill(0),
    weekPart = Array(52).fill(false);
  Object.entries(wishSeriesByCond(view, "cur")).forEach(([cond, arr]) => {
    const price = wishPriceArray(cond);
    arr.forEach((kg, i) => {
      if (!(kg > 0)) return;
      const pp = price ? price[i] : null;
      if (pp == null) weekPart[i] = true;
      else weekRev[i] += kg * pp;
    });
  });
  const headers = [
    "Semana",
    "Mes",
    "Wish kg",
    "Presupuesto kg",
    "Escenario kg",
    ...savedArr.map((x) => x.s.name),
    "Brecha kg (esc. − wish)",
    "Cubierto kg",
    "Faltante kg",
    "Exceso kg",
    "Cobertura de la semana",
    "Precio Conv. USD/kg",
    "Precio Org. USD/kg",
    "Ingreso USD",
  ];
  const body = win.idx.map((wi, pos) => {
    const w = wish[pos],
      s = cur[pos];
    const rev = weekRev[wi];
    return [
      `S${weeks[wi]}`,
      `${months[wi]}${yearOf(pos)}`,
      w,
      base[pos],
      s,
      ...savedArr.map((x) => x.a[pos]),
      s - w,
      Math.min(s, w),
      Math.max(0, w - s),
      Math.max(0, s - w),
      w > 0 ? Math.min(s, w) / w : null,
      priceOf("convencional", wi),
      priceOf("organico", wi),
      hasPrice && (rev > 0 || !weekPart[wi]) ? rev : null,
    ];
  });
  const fm = [
    "text",
    "text",
    "int",
    "int",
    "int",
    ...savedArr.map(() => "int"),
    "int",
    "int",
    "int",
    "int",
    "pct0",
    "dec2",
    "dec2",
    "usd",
  ];
  const nS = savedArr.length;
  const cBrecha = 6 + nS,
    cCub = 7 + nS,
    cFal = 8 + nS,
    cExc = 9 + nS;
  const tot = [
    "Total",
    "",
    expSum(wish),
    expSum(base),
    expSum(cur),
    ...savedArr.map((x) => expSum(x.a)),
    expSum(cur) - expSum(wish),
    expSum(body.map((x) => x[cCub - 1])),
    expSum(body.map((x) => x[cFal - 1])),
    expSum(body.map((x) => x[cExc - 1])),
    expSum(wish) > 0
      ? expSum(body.map((x) => x[cCub - 1])) / expSum(wish)
      : null,
    null,
    null,
    hasPrice ? expSum(win.idx.map((wi) => weekRev[wi])) : null,
  ];
  const t = xlTable(ws, wr, 1, {
    headers,
    rows: body,
    formats: fm,
    total: tot,
    freezeCols: 2,
    styleFor: (v, i, j) => {
      if (j === cBrecha - 1 && typeof v === "number")
        return {
          font: { color: v < 0 ? "C8341C" : v > 0 ? "0B9E71" : "394052" },
        };
      if (j === cBrecha + 6 && weekPart[win.idx[i]])
        return { font: { i: true, color: "A56B00" } };
      return null;
    },
  });
  ws.width(1, 10).width(2, 12);
  const chartCol = headers.length + 2;
  const lines = [
    {
      nameRef: { col: 3, row: wr },
      col: 3,
      r1: t.r1,
      r2: t.r2,
      color: "203864",
      dash: "dash",
      width: 3,
    },
    {
      nameRef: { col: 5, row: wr },
      col: 5,
      r1: t.r1,
      r2: t.r2,
      color: expCur(),
      width: 3,
    },
    ...savedArr.map((x, i) => ({
      nameRef: { col: 6 + i, row: wr },
      col: 6 + i,
      r1: t.r1,
      r2: t.r2,
      color: (x.s.color || "#2F6FED").replace("#", "").toUpperCase(),
      width: 2,
    })),
  ];
  ws.addChart({
    type: "line",
    title: `Wish List frente a los escenarios · campaña ${campView}`,
    yTitle: "kg/semana",
    at: { col: chartCol, row: 4 },
    size: { w: 760, h: 360 },
    cats: { col: 1, r1: t.r1, r2: t.r2 },
    series: lines,
  });
  ws.addChart({
    type: "barStacked",
    title: "Cubierto, faltante y exceso por semana (escenario actual)",
    yTitle: "kg/semana",
    at: { col: chartCol, row: 24 },
    size: { w: 760, h: 340 },
    cats: { col: 1, r1: t.r1, r2: t.r2 },
    series: [
      {
        nameRef: { col: cCub, row: wr },
        col: cCub,
        r1: t.r1,
        r2: t.r2,
        color: "0B9E71",
      },
      {
        nameRef: { col: cFal, row: wr },
        col: cFal,
        r1: t.r1,
        r2: t.r2,
        color: "C8341C",
      },
      {
        nameRef: { col: cExc, row: wr },
        col: cExc,
        r1: t.r1,
        r2: t.r2,
        color: "FF922E",
      },
    ],
  });
  const missing = win.idx.filter((wi) => hasPrice && weekPart[wi]).length;
  expNotes(
    ws,
    t.totalRow + 2,
    "Cómo leer esta tabla",
    [
      "Cubierto = lo menor entre lo que cosecha el escenario y lo que pide el wish esa semana; Faltante = lo que pide el wish y no hay; Exceso = lo que se cosecha de más. Cubierto + Faltante = Wish; Cubierto + Exceso = Escenario.",
      c.byCamp
        ? `Esta hoja muestra la campaña ${campView} (la elegida en la pantalla); cambia la campaña en «Campaña que se detalla» (sobre las pestañas de Escenarios y Wish List) y vuelve a exportar para ver otra.`
        : "",
      missing
        ? `${missing} semana${missing === 1 ? "" : "s"} (ingreso en cursiva ámbar) tiene${missing === 1 ? "" : "n"} cosecha de alguna condición sin precio: su ingreso es parcial, esos kg no se cuentan como 0 (simplemente no tienen precio).`
        : "",
    ].filter(Boolean),
    10,
  );
}

// Hoja «Por grupo»: cobertura por breeder, por condición y por ambos.
function expWishGrupos(book, m, subtitle) {
  const { rsView, campView } = m;
  const gs = book.addSheet("Por grupo");
  gs.tab = "E83737";
  gs.gridlines = false;
  let gr = xlTitle(
    gs,
    `Cobertura por breeder, por condición y por breeder y condición · campaña ${campView}`,
    subtitle,
    8,
  );
  [
    ["lic", "Por breeder"],
    ["cond", "Por condición"],
    ["licCond", "Por breeder y condición"],
  ].forEach(([key, label]) => {
    const gRows = wishGroupRows(rsView, key);
    gr = expSection(gs, gr, label + " (de más a menos faltante)", 6);
    const gt = xlTable(gs, gr, 1, {
      headers: [
        { lic: "Breeder", cond: "Condición", licCond: "Breeder · Condición" }[
          key
        ],
        "Wish kg",
        "Escenario kg",
        "Cobertura",
        "Faltante kg",
        "Exceso kg",
      ],
      rows: gRows.map((g) => [g.name, g.wish, g.cur, g.cob, g.falta, g.exceso]),
      formats: ["text", "int", "int", "pct0", "int", "int"],
      filter: false,
      freeze: false,
      widths: [26],
    });
    if (gRows.length)
      gs.addChart({
        type: "barH",
        title: `${label}: wish frente a escenario`,
        yTitle: "kg",
        at: { col: 8, row: gr - 1 },
        size: { w: 560, h: 110 + 40 * gRows.length },
        cats: { col: 1, r1: gt.r1, r2: gt.r2 },
        series: [
          { name: "Wish List", col: 2, r1: gt.r1, r2: gt.r2, color: "8051B9" },
          {
            name: "Escenario actual",
            col: 3,
            r1: gt.r1,
            r2: gt.r2,
            color: expCur(),
          },
        ],
      });
    gr = Math.max(
      gt.r2 + 3,
      gr + Math.ceil((110 + 40 * gRows.length) / 20) + 2,
    );
  });
  gs.width(1, 28);
}

// Hoja «Precios»: los precios (USD/kg) con que se calculó el ingreso.
function expWishPrecios(book) {
  const ps = book.addSheet("Precios");
  ps.tab = "C9A227";
  const pr = xlTitle(
    ps,
    "Precios usados (USD/kg)",
    "Se escriben en «Escenarios y Wish List», pestaña «Precios»; el mismo precio vale para todas las campañas.",
    4,
  );
  xlTable(ps, pr, 1, {
    headers: ["Semana", "Mes", "Convencional", "Orgánico"],
    rows: weeks.map((w, i) => [
      `S${w}`,
      months[i],
      WISH_PRICES.convencional?.[i] ?? null,
      WISH_PRICES.organico?.[i] ?? null,
    ]),
    formats: ["text", "text", "dec2", "dec2"],
    filter: false,
  });
}

async function exportWishExcel() {
  const built = buildWishBook();
  if (!built) {
    showToast(
      "No hay datos del Wish List para exportar (falta el presupuesto, la hoja Wish List o la selección está vacía).",
      "warn",
    );
    return;
  }
  await expSave(built.book, built.name);
}

// 4) MATRIZ Y CURVAS — la matriz de poda (importable de nuevo), resumen por variedad y la variedad elegida con su gráfico
function buildMatrizBook() {
  if (!podaMatrixLoaded()) return null;
  const book = new XlBook({ title: "Matriz de semanas óptimas de poda" });
  const subtitle = `${PODA_MATRIX.fileName ? `Origen: ${PODA_MATRIX.fileName} · ` : ""}${podaMatrixEditedCount()} valores editados a mano · Exportado el ${xlNow()}`;
  const vars = [...PODA_MATRIX.byVariety.values()].sort((a, b) =>
    a.variety.localeCompare(b.variety, "es"),
  );
  const orderOf = (v) => mxWeekOrder(Object.keys(v.w).map(Number));

  // ---- hoja Matriz (misma forma que se importa: Variedad | Semana | Año Frío | Año Neutral | Año Caliente)
  const sh = book.addSheet("Matriz");
  sh.tab = XL_GREEN;
  const r0 = xlTitle(sh, "Matriz de semanas óptimas de poda", subtitle, 7);
  const body = [];
  vars.forEach((v) =>
    orderOf(v).forEach((w) =>
      body.push([
        v.variety,
        w,
        v.w[w][0],
        v.w[w][1],
        v.w[w][2],
        [0, 1, 2].some((yi) => podaMatrixIsEdited(v.variety, w, yi))
          ? "Sí"
          : "",
      ]),
    ),
  );
  xlTable(sh, r0, 1, {
    headers: [
      "Variedad",
      "Semana",
      "Año Frío",
      "Año Neutral",
      "Año Caliente",
      "Editado a mano",
    ],
    rows: body,
    formats: ["text", "int", "factor", "factor", "factor", "text"],
    align: [null, "center", "center", "center", "center", "center"],
    freezeCols: 1,
    styleFor: (v, i, j) =>
      j >= 2 && j <= 4
        ? (() => {
            const f = typeof v === "number" ? v : null;
            return f == null
              ? null
              : {
                  fill: expBlend(
                    f >= 0.95
                      ? [11, 158, 113]
                      : f >= 0.75
                        ? [255, 146, 46]
                        : [216, 41, 33],
                    f >= 0.95 ? 0.3 : f >= 0.75 ? 0.22 : 0.24,
                  ),
                };
          })()
        : null,
  });
  sh.width(1, 22).width(6, 16);
  expNotes(
    sh,
    r0 + body.length + 3,
    "Cómo leer esta tabla",
    [
      "Cada número es el factor de rendimiento de podar esa variedad esa semana (1,00 = la semana óptima): 0,86 significa que rinde el 86 % de los kg de la semana óptima. Color: verde ≥ 0,95; naranja de 0,75 a 0,95; rojo menor a 0,75.",
      "Escenarios y Wish List usan la columna «Año Neutral» (como el Excel del presupuesto).",
    ],
    7,
  );

  // ---- hoja Resumen por variedad
  const rs = book.addSheet("Resumen por variedad");
  rs.tab = "2F6FED";
  rs.gridlines = false;
  const rr = xlTitle(rs, "Resumen por variedad", subtitle, 7);
  const inBudget = (v) =>
    [
      ...new Set(
        rows
          .filter(
            (b) =>
              clean(b.variety) === clean(v.variety) && b.base_prune != null,
          )
          .map((b) => b.base_prune),
      ),
    ].sort((a, b) => a - b);
  const srows = vars.map((v) => {
    const ws = orderOf(v),
      opt = podaOptimalWeeks(v.variety);
    const neutral = ws.map((w) => v.w[w][PODA_YEAR_TYPE]);
    const edited = ws.reduce(
      (n, w) =>
        n +
        [0, 1, 2].filter((yi) => podaMatrixIsEdited(v.variety, w, yi)).length,
      0,
    );
    const pb = inBudget(v);
    return [
      v.variety,
      ws.length,
      opt ? opt.text : "—",
      Math.min(...neutral),
      pb.length
        ? pb
            .map((w) =>
              v.w[w]
                ? `${w} (${Math.round(100 * v.w[w][PODA_YEAR_TYPE])} %)`
                : `${w} (fuera de la matriz)`,
            )
            .join(" · ")
        : "—",
      edited || null,
    ];
  });
  xlTable(rs, rr, 1, {
    headers: [
      "Variedad",
      "Semanas en la matriz",
      "Semana(s) óptima(s) (año neutral)",
      "Rendimiento mínimo (año neutral)",
      "Podas del presupuesto (rendimiento)",
      "Valores editados",
    ],
    rows: srows,
    formats: ["text", "int", "text", "factor", "text", "int"],
    filter: false,
    widths: [22, 12, 24, 14, 40, 12],
  });

  // ---- hoja Gráfico: la variedad elegida en la pantalla
  const cur =
    vars.find((v) => clean(v.variety) === clean(MX_UI.variety || "")) ||
    vars[0];
  const gs = book.addSheet("Gráfico");
  gs.tab = "FF922E";
  gs.gridlines = false;
  const gr = xlTitle(
    gs,
    `Rendimiento por semana de poda · ${cur.variety}`,
    "Es la variedad que tenías elegida en la pestaña «Matriz de poda». Para otra variedad, elígela allí y vuelve a exportar.",
    6,
  );
  const ws = orderOf(cur);
  const gt = xlTable(gs, gr, 1, {
    headers: [
      "Semana de poda",
      "Año frío",
      "Año neutral (en uso)",
      "Año caliente",
    ],
    rows: ws.map((w) => [`S${w}`, cur.w[w][0], cur.w[w][1], cur.w[w][2]]),
    formats: ["text", "factor", "factor", "factor"],
    filter: false,
    freeze: false,
    align: [null, "center", "center", "center"],
    widths: [14, 12, 18, 14],
  });
  gs.addChart({
    type: "line",
    title: `${cur.variety}: factor de rendimiento por semana de poda (1 = óptima)`,
    yTitle: "factor",
    yFmt: "0.00",
    at: { col: 6, row: 4 },
    size: { w: 700, h: 360 },
    cats: { col: 1, r1: gt.r1, r2: gt.r2 },
    series: [
      {
        nameRef: { col: 2, row: gr },
        col: 2,
        r1: gt.r1,
        r2: gt.r2,
        color: "2F6FED",
        width: 2,
      },
      {
        nameRef: { col: 3, row: gr },
        col: 3,
        r1: gt.r1,
        r2: gt.r2,
        color: "0F6A57",
        width: 3.5,
      },
      {
        nameRef: { col: 4, row: gr },
        col: 4,
        r1: gt.r1,
        r2: gt.r2,
        color: "E83737",
        width: 2,
      },
    ],
  });
  return { book, name: `Matriz_Poda_${xlStamp()}.xlsx` };
}

async function exportMatrizExcel() {
  const built = buildMatrizBook();
  if (!built) {
    showToast("No hay matriz de poda cargada para exportar.", "warn");
    return;
  }
  await expSave(built.book, built.name);
}

// 5) DATOS POR MÓDULO Y VARIEDAD — para llevar a otra herramienta: cada bloque, en cada escenario guardado y en el presupuesto, en año neutral y en año caliente
const EXP_DATOS_YEARS = [1, 2]; // índices de PODA_YEAR_TYPES: neutral y caliente

// Dónde empieza y termina la cosecha de una curva de 52 semanas (índices), cruzando el cambio de año: empieza después del hueco más largo sin kg. null si no hay kg.
function expRangoCosecha(curve) {
  const nz = [];
  curve.forEach((v, i) => {
    if (v > 0.5) nz.push(i);
  });
  if (!nz.length) return null;
  let best = { gap: -1 };
  nz.forEach((i, k) => {
    const next = nz[(k + 1) % nz.length];
    const gap = (next - i + 52) % 52 || 52;
    if (gap > best.gap) best = { gap, start: next, end: i };
  });
  return { start: best.start, end: best.end, n: nz.length };
}

const EXP_MATRIZ_ESTADO = {
  igual: "Sin cambio (kg del Excel)",
  ok: "Sí",
  sinMatriz: "No: falta la matriz",
  sinFactor: "No: sin factor en la matriz",
};

// Una fila por bloque × escenario × tipo de año, con su curva de 52 semanas. Los escenarios son el presupuesto del Excel y los guardados (donde tocaron algo); el
// escenario actual sin guardar no entra. El tipo de año se fija por campaña para los dos (podaConTipoDeAnio), no el que esté rotulado en el Editor.
function expDatosModelo() {
  const blocks = filteredRows()
    .slice()
    .sort(
      (x, y) =>
        campaignOrder(x.campaign) - campaignOrder(y.campaign) ||
        String(x.company).localeCompare(String(y.company)) ||
        String(x.module).localeCompare(String(y.module), "es", {
          numeric: true,
        }) ||
        String(x.variety).localeCompare(String(y.variety)),
    );
  if (!blocks.length) return null;
  const seen = new Map();
  const unico = (n) => {
    const k = (seen.get(n) || 0) + 1;
    seen.set(n, k);
    return k > 1 ? `${n} (${k})` : n;
  }; // dos escenarios con el mismo nombre no se pueden distinguir en el Excel
  const scens = [
    { name: unico("Presupuesto (Excel)"), ov: {}, camps: null, excel: true },
  ].concat(
    state.scenarios
      .filter((s) => !isExcelScenario(s) && !ForecastEscenario.es(s)) // el Forecast no tiene ajustes por bloque
      .map((s) => ({
        id: s.id,
        name: unico(s.name),
        ov: s.overrides || {},
        camps: scenarioCampaigns(s),
      })),
  );
  const out = [],
    ppto = new Map();
  EXP_DATOS_YEARS.forEach((yi) =>
    podaConTipoDeAnio(yi, () =>
      blocks.forEach((r, bi) =>
        scens.forEach((s, si) => {
          if (s.camps && s.camps.size && !s.camps.has(r.campaign)) return;
          const o = s.ov[rowKey(r)] || {};
          const marks = [
            r._sinCurvaParaPoda,
            r._edicionPodaSustituta,
            r._edicionPodaLejana,
          ];
          const curve = s.excel ? excelCurveInYear(r) : curveForRow(r, o); // el presupuesto es el Excel × el factor del año, no una curva propia activa
          [r._sinCurvaParaPoda, r._edicionPodaSustituta, r._edicionPodaLejana] =
            marks; // curveForRow deja avisos en la fila: son de la pantalla
          const kg = expSum(curve),
            poda = podaEfectiva(r, o),
            rg = expRangoCosecha(curve),
            peak = Math.max(...curve);
          if (!si) ppto.set(`${bi}|${yi}`, kg);
          const kgP = ppto.get(`${bi}|${yi}`);
          out.push({
            bi,
            si,
            yi,
            curve,
            cells: [
              r.campaign,
              r.company,
              String(r.module),
              r.variety,
              r.condition || "",
              r.licenciatario || "",
              s.name,
              podaConMatriz(r.campaign) ? PODA_YEAR_TYPES[yi].label : "No aplica (28/29+)",
              r.plants || null,
              r.ha_prod || null,
              poda,
              podaConMatriz(r.campaign) ? podaFactor(r.variety, poda, yi) : null, // desde 28/29 sin matriz de poda
              yieldTyped(r, o)
                ? "No: kg/planta digitado"
                : EXP_MATRIZ_ESTADO[podaKgRatio(r, o).kind],
              r.tiempo_formacion ?? null,
              PODA_META[
                [String(r.company || "").toUpperCase(), r.variety, poda].join(
                  "|",
                )
              ]?.semanas_cosecha ?? null,
              rg ? +weeks[rg.start] : null,
              peak > 0.5 ? +weeks[curve.indexOf(peak)] : null,
              rg ? +weeks[rg.end] : null,
              rg ? rg.n : null,
              kg,
              r.plants > 0 ? kg / r.plants : null,
              kg - kgP,
              kgP ? kg / kgP - 1 : null,
            ],
          });
        }),
      ),
    ),
  );
  out.sort((x, y) => x.bi - y.bi || x.si - y.si || x.yi - y.yi);
  return { blocks, scens, out };
}

function buildDatosBook() {
  const m = expDatosModelo();
  if (!m) return null;
  const book = new XlBook({
    title: "Datos por módulo y variedad: escenarios en año neutral y caliente",
  });
  const camps = uniq(m.blocks.map((b) => b.campaign)).sort(
    (x, y) => campaignOrder(x) - campaignOrder(y),
  );
  const subtitle = `${expFilterText("sim")} · Exportado el ${xlNow()}`;
  expDatosResumen(book, m, camps, subtitle);
  expDatosFilas(book, m, subtitle);
  expDatosPlantas(book, m, subtitle);
  expDatosEscenarios(book, m, subtitle);
  expDatosTiempos(book, m, subtitle);
  if (podaMatrixLoaded()) expDatosMatriz(book, subtitle);
  return {
    book,
    name: `Datos_Escenarios_${camps.length > 1 ? `${camps.length}campanas` : expSlug(camps[0])}_${xlStamp()}.xlsx`,
  };
}

// Hoja «Resumen»: qué trae el libro y cómo leerlo.
function expDatosResumen(book, m, camps, subtitle) {
  const { blocks, scens } = m;
  const sh = book.addSheet("Resumen");
  sh.tab = XL_GREEN;
  sh.gridlines = false;
  let r = xlTitle(
    sh,
    "Datos por módulo y variedad · escenarios en año neutral y año caliente",
    subtitle,
    6,
  );
  r = expSection(sh, r, "Qué trae este libro", 3);
  r = xlKeyValues(sh, r, 1, [
    ["Campaña(s)", camps.join(", ")],
    ["Bloques (módulo × variedad × campaña)", blocks.length, "int"],
    ["Escenarios", scens.map((s) => s.name).join(" | ")],
    [
      "Tipos de año",
      EXP_DATOS_YEARS.map((i) => PODA_YEAR_TYPES[i].label).join(" y "),
    ],
    [
      "Plantas (total de la selección)",
      expSum(blocks.map((b) => b.plants)),
      "int",
    ],
    [
      "Matriz de poda",
      podaMatrixLoaded()
        ? `${PODA_MATRIX.byVariety.size} variedades`
        : "Sin matriz cargada: el año caliente sale igual al neutral",
    ],
  ]);
  expNotes(
    sh,
    r,
    "Cómo leer cada hoja",
    [
      "«Datos»: una fila por bloque, escenario y tipo de año, con las plantas, la semana de poda, el factor de la matriz, los tiempos de la cosecha (inicio, pico, fin y semanas con kg), los kg, el kg/planta y la diferencia contra el presupuesto del mismo tipo de año.",
      "«Curva semanal»: los kg de cada semana de esas mismas filas. «Plantas»: plantas y hectáreas por campaña, empresa, módulo y variedad. «Escenarios» y «Ajustes»: qué cambia cada escenario guardado. «Tiempos»: las semanas de formación y de cosecha de la tabla «Tiempos» del presupuesto. «Matriz de poda»: los factores por variedad, semana y tipo de año.",
      "El presupuesto está hecho con año neutral. El año caliente cambia los kg multiplicando el kg/planta del Excel por el factor de la matriz de poda (columna «Matriz aplicada»): sin matriz, sin factor para esa variedad o semana, o con kg/planta digitado, no se inventa y queda igual al neutral.",
      "Un escenario guardado solo aparece en las campañas donde cambió algo. El escenario actual sin guardar no se incluye: guárdalo para exportarlo. Las semanas son semanas ISO y la cosecha puede cruzar el cambio de año.",
    ],
    6,
  );
  sh.width(1, 40).width(2, 30);
}

// Hojas «Datos» (una fila por bloque, escenario y tipo de año) y «Curva semanal» (los kg de cada semana de esas mismas filas).
function expDatosFilas(book, m, subtitle) {
  const { out } = m;
  const ds = book.addSheet("Datos");
  ds.tab = "2F6FED";
  xlTable(
    ds,
    xlTitle(ds, "Datos por bloque, escenario y tipo de año", subtitle, 8),
    1,
    {
      headers: [
        "Campaña",
        "Empresa",
        "Módulo",
        "Variedad",
        "Condición",
        "Breeder",
        "Escenario",
        "Tipo de año",
        "Plantas",
        "Ha productivas",
        "Semana de poda",
        "Factor matriz",
        "Matriz aplicada",
        "Tiempo de formación (sem.)",
        "Semanas de cosecha (hoja Tiempos)",
        "Semana inicio cosecha",
        "Semana pico",
        "Semana fin cosecha",
        "Semanas con cosecha",
        "kg",
        "kg/planta",
        "Δ kg vs presupuesto",
        "Δ % vs presupuesto",
      ],
      rows: out.map((x) => x.cells),
      formats: [
        "text",
        "text",
        "text",
        "text",
        "text",
        "text",
        "text",
        "text",
        "int",
        "dec1",
        "int",
        "factor",
        "text",
        "int",
        "int",
        "int",
        "int",
        "int",
        "int",
        "int",
        "dec2",
        "int",
        "pct",
      ],
      align: [null, null, "center"],
      freezeCols: 4,
    },
  );
  const cs = book.addSheet("Curva semanal");
  cs.tab = "0B9E71";
  const win = weekWindow(out.map((x) => x.curve));
  xlTable(
    cs,
    xlTitle(
      cs,
      "Curva semanal (kg por semana) de cada bloque, escenario y tipo de año",
      subtitle,
      8,
    ),
    1,
    {
      headers: [
        "Campaña",
        "Empresa",
        "Módulo",
        "Variedad",
        "Condición",
        "Escenario",
        "Tipo de año",
        ...win.idx.map((i) => `S${weeks[i]}`),
        "Total kg",
      ],
      rows: out.map((x) => [
        x.cells[0],
        x.cells[1],
        x.cells[2],
        x.cells[3],
        x.cells[4],
        x.cells[6],
        x.cells[7],
        ...win.idx.map((i) => x.curve[i]),
        expSum(x.curve),
      ]),
      formats: [...Array(7).fill("text"), ...win.idx.map(() => "int"), "int"],
      align: [null, null, "center"],
      freezeCols: 4,
    },
  );
}

// Hoja «Plantas»: plantas y hectáreas por campaña, empresa, módulo y variedad (no dependen del escenario).
function expDatosPlantas(book, m, subtitle) {
  const pl = new Map();
  m.blocks.forEach((b) => {
    const k = [b.campaign, b.company, String(b.module), b.variety].join("|");
    const e = pl.get(k) || [
      b.campaign,
      b.company,
      String(b.module),
      b.variety,
      0,
      0,
    ];
    e[4] += +b.plants || 0;
    e[5] += +b.ha_prod || 0;
    pl.set(k, e);
  });
  const body = [...pl.values()];
  const ps = book.addSheet("Plantas");
  ps.tab = "FF922E";
  xlTable(
    ps,
    xlTitle(ps, "Plantas y hectáreas por módulo y variedad", subtitle, 6),
    1,
    {
      headers: [
        "Campaña",
        "Empresa",
        "Módulo",
        "Variedad",
        "Plantas",
        "Ha productivas",
      ],
      rows: body,
      formats: ["text", "text", "text", "text", "int", "dec1"],
      align: [null, null, "center"],
      total: [
        "Total",
        "",
        "",
        "",
        expSum(body.map((e) => e[4])),
        expSum(body.map((e) => e[5])),
      ],
    },
  );
}

// Hojas «Escenarios» (resumen de cada guardado) y «Ajustes» (qué cambia en cada bloque).
function expDatosEscenarios(book, m, subtitle) {
  const saved = m.scens.slice(1);
  const adj = (s) => Object.values(s.ov);
  const es = book.addSheet("Escenarios");
  es.tab = "8051B9";
  xlTable(es, xlTitle(es, "Escenarios guardados", subtitle, 6), 1, {
    headers: [
      "Escenario",
      "Campañas que modifica",
      "Bloques con ajuste",
      "Con la poda movida",
      "Con kg/planta digitado",
      "Es el presupuesto elegido",
    ],
    rows: saved.map((s) => [
      s.name,
      [...s.camps].join(", ") || "Todas",
      adj(s).length,
      adj(s).filter((o) => o.targetPrune != null).length,
      adj(s).filter((o) => o.targetYield != null).length,
      s.id === state.baseScenarioId ? "Sí" : "",
    ]),
    formats: ["text", "text", "int", "int", "int", "text"],
    filter: false,
    align: [null, null, "center", "center", "center", "center"],
  });
  const byKey = new Map(rows.map((b) => [rowKey(b), b]));
  const body = [];
  saved.forEach((s) =>
    Object.entries(s.ov).forEach(([k, o]) => {
      const [company, campaign, module, variety, condition] = k.split("|");
      body.push([
        s.name,
        campaign,
        company,
        module,
        variety,
        condition,
        byKey.get(k)?.base_prune ?? null,
        o.targetPrune ?? null,
        capYield(o.targetYield ?? null),
      ]);
    }),
  );
  const as = book.addSheet("Ajustes");
  as.tab = "C8341C";
  xlTable(
    as,
    xlTitle(as, "Ajustes de cada escenario guardado, por bloque", subtitle, 8),
    1,
    {
      headers: [
        "Escenario",
        "Campaña",
        "Empresa",
        "Módulo",
        "Variedad",
        "Condición",
        "Poda del presupuesto (sem.)",
        "Poda del escenario (sem.)",
        "kg/planta digitado",
      ],
      rows: body,
      formats: [
        "text",
        "text",
        "text",
        "text",
        "text",
        "text",
        "int",
        "int",
        "dec2",
      ],
      align: [null, null, null, "center"],
      freezeCols: 2,
    },
  );
}

// Hoja «Tiempos»: la tabla «Tiempos» del presupuesto (semanas de formación y de cosecha por empresa, variedad y semana de poda) de las empresas y variedades de la selección.
function expDatosTiempos(book, m, subtitle) {
  const enSeleccion = new Set(
    m.blocks.map(
      (b) => `${String(b.company || "").toUpperCase()}|${b.variety}`,
    ),
  );
  const body = Object.entries(PODA_META)
    .map(([k, v]) => ({ p: k.split("|"), v }))
    .filter((x) => enSeleccion.has(`${x.p[0]}|${x.p[1]}`))
    .sort(
      (a, b) =>
        a.p[0].localeCompare(b.p[0]) ||
        a.p[1].localeCompare(b.p[1], "es") ||
        a.p[2] - b.p[2],
    )
    .map((x) => [
      x.p[0],
      x.p[1],
      +x.p[2],
      x.v.tiempo_formacion ?? null,
      x.v.semanas_cosecha ?? null,
    ]);
  const ts = book.addSheet("Tiempos");
  ts.tab = "FF922E";
  xlTable(
    ts,
    xlTitle(
      ts,
      "Tiempos: semanas de formación y de cosecha por empresa, variedad y semana de poda",
      subtitle,
      5,
    ),
    1,
    {
      headers: [
        "Empresa",
        "Variedad",
        "Semana de poda",
        "Semanas de formación",
        "Semanas de cosecha",
      ],
      rows: body,
      formats: ["text", "text", "int", "int", "int"],
      align: [null, null, "center", "center", "center"],
      freezeCols: 2,
    },
  );
}

// Hoja «Matriz de poda»: el factor de rendimiento por variedad, semana y tipo de año.
function expDatosMatriz(book, subtitle) {
  const ms = book.addSheet("Matriz de poda");
  ms.tab = XL_GREEN;
  const body = [];
  [...PODA_MATRIX.byVariety.values()]
    .sort((a, b) => a.variety.localeCompare(b.variety, "es"))
    .forEach((v) =>
      mxWeekOrder(Object.keys(v.w).map(Number)).forEach((w) =>
        body.push([v.variety, w, v.w[w][0], v.w[w][1], v.w[w][2]]),
      ),
    );
  xlTable(
    ms,
    xlTitle(
      ms,
      "Matriz de poda: factor de rendimiento por variedad, semana y tipo de año",
      subtitle,
      5,
    ),
    1,
    {
      headers: [
        "Variedad",
        "Semana de poda",
        "Año frío",
        "Año neutral",
        "Año caliente",
      ],
      rows: body,
      formats: ["text", "int", "factor", "factor", "factor"],
      align: [null, "center", "center", "center", "center"],
      freezeCols: 1,
    },
  );
}

async function exportDatosExcel() {
  const built = buildDatosBook();
  if (!built) {
    showToast(
      "No hay bloques en esta selección para exportar. Cambia los filtros de arriba.",
      "warn",
    );
    return;
  }
  await expSave(built.book, built.name);
}

// Arranque (una sola vez, desde app.js): engancha los botones
function initExportaciones() {
  $("simExportDatos")?.addEventListener("click", exportDatosExcel);
  $("exportHistory")?.addEventListener("click", exportHistoricoExcel);
  $("simExport")?.addEventListener("click", exportEscenariosExcel);
  $("wishExport")?.addEventListener("click", exportWishExcel);
  $("mxDownload")?.addEventListener("click", exportMatrizExcel);
}
