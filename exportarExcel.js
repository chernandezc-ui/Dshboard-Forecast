// EXPORTAR A EXCEL — escribe archivos .xlsx de verdad (no .csv) sin librerías: hojas con formato, filtros, paneles
// fijos, anchos de columna, formatos numéricos y GRÁFICOS NATIVOS de Excel (líneas, barras, barras apiladas) que se leen
// de las mismas celdas de la hoja (se pueden editar en Excel).
// Uso:
//   const book = new XlBook({ title: 'Wish List' });
//   const sh = book.addSheet('Semanal');
//   sh.set(1, 1, 'Semana', XL.header);              // fila 1, columna 1 (todo es base 1)
//   xlTable(sh, 3, 1, { headers: [...], rows: [[...]], formats: ['text', 'int', ...] });
//   sh.addChart({ type: 'line', title: '...', at: { col: 8, row: 3 }, cats: {...}, series: [{...}] });
//   await book.download('Nombre.xlsx');
//
// Formato del archivo: OOXML (SpreadsheetML + DrawingML). La estructura de los XML sigue la que genera openpyxl, que Excel
// abre sin avisos. Un zip propio (deflate-raw con CompressionStream; sin él, sin comprimir).
// No depende de nada de la aplicación (solo de APIs del navegador al descargar), así que también corre en Node.

const XL_EMU_PX = 9525; // EMU por píxel

// ---- estilos predefinidos (objetos simples; un estilo = fuente + relleno + alineación + borde + formato numérico) ----
const XL_GREEN = "0F6A57",
  XL_GREEN_DARK = "0B5A4B",
  XL_GREEN_LIGHT = "E3F4EC",
  XL_GREY = "F3F6F4",
  XL_LINE = "D5E1DC";
const XL = {
  title: {
    font: { b: true, sz: 16, color: XL_GREEN_DARK },
    align: { v: "center" },
  },
  subtitle: { font: { sz: 10, color: "6D7F78" } },
  section: {
    font: { b: true, sz: 12, color: XL_GREEN_DARK },
    border: "bottom",
  },
  header: {
    font: { b: true, color: "FFFFFF" },
    fill: XL_GREEN,
    align: { h: "center", v: "center", wrap: true },
    border: "thin",
  },
  headerLeft: {
    font: { b: true, color: "FFFFFF" },
    fill: XL_GREEN,
    align: { h: "left", v: "center", wrap: true },
    border: "thin",
  },
  label: { font: { b: true, color: "394052" }, fill: XL_GREY, border: "thin" },
  note: {
    font: { i: true, sz: 10, color: "6D7F78" },
    align: { wrap: true, v: "top" },
  },
  text: { border: "thin" },
  total: { font: { b: true }, fill: XL_GREEN_LIGHT, border: "thin" },
};
// formatos numéricos por nombre
const XL_FMT = {
  text: null,
  int: "#,##0",
  dec1: "#,##0.0",
  dec2: "#,##0.00",
  dec4: "#,##0.0000",
  pct: "0.0%",
  pct4: "0.0000%",
  pct0: "0%",
  usd: "#,##0",
  factor: "0.00",
  factor4: "0.0000",
};

// ---- utilidades ----
const xlEsc = (s) =>
  String(s ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u0084\u0086-\u009F\uD800-\uDFFF\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const xlSafeCellText = (s) => {
  const txt = String(s ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u0084\u0086-\u009F\uD800-\uDFFF\uFFFE\uFFFF]/g, "")
    .slice(0, 32767);
  // Neutralizar Formula Injection (=, +, -, @ al inicio de celda de texto)
  return /^[\t\r\n ]*[=+\-@]/.test(txt) ? `'${txt}` : txt;
};

function xlColName(c) {
  // 1 -> A
  let s = "";
  for (let n = c; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const xlRef = (r, c, abs) =>
  abs ? `$${xlColName(c)}$${r}` : `${xlColName(c)}${r}`;
const xlQuote = (name) => `'${String(name).replace(/'/g, "''")}'`;
// Nombre de hoja válido en Excel: sin controles ni [ ] : * ? / \, sin comillas externas, no 'History', máx 31 chars y único.
function xlSheetName(name, taken) {
  let base =
    String(name ?? "")
      .replace(/[\u0000-\u001F\u007F-\u009F\uD800-\uDFFF\uFFFE\uFFFF]/g, "")
      .replace(/[[\]:*?/\\]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^'+|'+$/g, "")
      .slice(0, 31)
      .replace(/^'+|'+$/g, "")
      .trim() || "Hoja";
  if (base.toLowerCase() === "history") base = "History_1";
  let n = base,
    i = 2;
  while (taken.has(n.toLowerCase())) {
    const suf = ` (${i++})`;
    n = (base.slice(0, 31 - suf.length).replace(/'+$/g, "").trim() || "Hoja") + suf;
  }
  taken.add(n.toLowerCase());
  return n;
}

// ---- CRC32 + zip ----
const XL_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function xlCrc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    c = XL_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function xlDeflate(bytes) {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

// files: [{ name, data: Uint8Array }] -> Uint8Array (.zip)
async function xlZip(files) {
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime =
    (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate =
    ((now.getFullYear() - 1980) << 9) |
    ((now.getMonth() + 1) << 5) |
    now.getDate();
  const parts = [],
    central = [];
  let offset = 0;
  const u16 = (n) => [n & 255, (n >>> 8) & 255],
    u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = xlCrc32(f.data);
    const packed = await xlDeflate(f.data);
    const useDeflate = packed && packed.length < f.data.length;
    const body = useDeflate ? packed : f.data;
    const method = useDeflate ? 8 : 0;
    const local = new Uint8Array([
      0x50,
      0x4b,
      3,
      4,
      ...u16(20),
      ...u16(0x0800),
      ...u16(method),
      ...u16(dosTime),
      ...u16(dosDate),
      ...u32(crc),
      ...u32(body.length),
      ...u32(f.data.length),
      ...u16(name.length),
      ...u16(0),
    ]);
    parts.push(local, name, body);
    central.push(
      new Uint8Array([
        0x50,
        0x4b,
        1,
        2,
        ...u16(20),
        ...u16(20),
        ...u16(0x0800),
        ...u16(method),
        ...u16(dosTime),
        ...u16(dosDate),
        ...u32(crc),
        ...u32(body.length),
        ...u32(f.data.length),
        ...u16(name.length),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u32(0),
        ...u32(offset),
      ]),
      name,
    );
    offset += local.length + name.length + body.length;
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0);
  const eocd = new Uint8Array([
    0x50,
    0x4b,
    5,
    6,
    ...u16(0),
    ...u16(0),
    ...u16(files.length),
    ...u16(files.length),
    ...u32(cdSize),
    ...u32(offset),
    ...u16(0),
  ]);
  const all = [...parts, ...central, eocd];
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
  let pos = 0;
  all.forEach((p) => {
    out.set(p, pos);
    pos += p.length;
  });
  return out;
}

// ---- estilos (cellXfs) ----
class XlStyles {
  constructor() {
    this.fonts = [
      '<font><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>',
    ];
    this.fills = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
    ];
    this.borders = [
      "<border><left/><right/><top/><bottom/><diagonal/></border>",
    ];
    this.numFmts = []; // { id, code }
    this.xfs = [
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    ];
    this.cache = new Map();
  }
  _idx(list, xml) {
    let i = list.indexOf(xml);
    if (i < 0) {
      i = list.length;
      list.push(xml);
    }
    return i;
  }
  _numFmtId(code) {
    if (!code) return 0;
    const builtin = {
      0: 1,
      "0.00": 2,
      "#,##0": 3,
      "#,##0.00": 4,
      "0%": 9,
      "0.00%": 10,
    };
    if (builtin[code] != null) return builtin[code];
    let f = this.numFmts.find((x) => x.code === code);
    if (!f) {
      f = { id: 164 + this.numFmts.length, code };
      this.numFmts.push(f);
    }
    return f.id;
  }
  // style: { font:{b,i,sz,color}, fill:'RRGGBB', align:{h,v,wrap}, border:'thin'|'bottom', fmt:'#,##0' } -> índice de xf
  get(style) {
    if (!style) return 0;
    const key = JSON.stringify(style);
    if (this.cache.has(key)) return this.cache.get(key);
    const f = style.font || {};
    const fontXml = `<font>${f.b ? "<b/>" : ""}${f.i ? "<i/>" : ""}<sz val="${f.sz || 11}"/><color rgb="FF${f.color || "000000"}"/><name val="Calibri"/><family val="2"/></font>`;
    const fontId = this._idx(this.fonts, fontXml);
    const fillId = style.fill
      ? this._idx(
          this.fills,
          `<fill><patternFill patternType="solid"><fgColor rgb="FF${style.fill}"/><bgColor indexed="64"/></patternFill></fill>`,
        )
      : 0;
    const side = (tag, on) =>
      on
        ? `<${tag} style="thin"><color rgb="FF${XL_LINE}"/></${tag}>`
        : `<${tag}/>`;
    const b = style.border;
    const borderXml = !b
      ? this.borders[0]
      : `<border>${side("left", b === "thin")}${side("right", b === "thin")}${side("top", b === "thin")}${side("bottom", true)}<diagonal/></border>`;
    const borderId = this._idx(this.borders, borderXml);
    const a = style.align;
    const alignXml = a
      ? `<alignment${a.h ? ` horizontal="${a.h}"` : ""}${a.v ? ` vertical="${a.v}"` : ""}${a.wrap ? ' wrapText="1"' : ""}/>`
      : "";
    const nf = this._numFmtId(style.fmt);
    const xf = `<xf numFmtId="${nf}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${nf ? ' applyNumberFormat="1"' : ""}${fontId ? ' applyFont="1"' : ""}${fillId ? ' applyFill="1"' : ""}${borderId ? ' applyBorder="1"' : ""}${a ? ' applyAlignment="1"' : ""}${alignXml ? `>${alignXml}</xf>` : "/>"}`;
    const id = this._idx(this.xfs, xf);
    this.cache.set(key, id);
    return id;
  }
  xml() {
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      (this.numFmts.length
        ? `<numFmts count="${this.numFmts.length}">${this.numFmts.map((n) => `<numFmt numFmtId="${n.id}" formatCode="${xlEsc(n.code)}"/>`).join("")}</numFmts>`
        : "") +
      `<fonts count="${this.fonts.length}">${this.fonts.join("")}</fonts><fills count="${this.fills.length}">${this.fills.join("")}</fills><borders count="${this.borders.length}">${this.borders.join("")}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join("")}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
    );
  }
}

// ---- hoja ----
class XlSheet {
  constructor(book, name) {
    this.book = book;
    this.name = name;
    this.cells = new Map(); // fila -> Map(col -> { v, s })
    this.widths = {};
    this.heights = {};
    this.freeze = null;
    this.filter = null;
    this.merges = [];
    this.charts = [];
    this.gridlines = true;
    this.tab = null;
    this.landscape = true;
  }
  // r, c: base 1. v: número, texto o null (null con estilo = celda vacía con formato).
  set(r, c, v, style) {
    if (!this.cells.has(r)) this.cells.set(r, new Map());
    this.cells.get(r).set(c, { v, s: style || null });
    return this;
  }
  get(r, c) {
    return this.cells.get(r)?.get(c)?.v ?? null;
  }
  width(c, w) {
    this.widths[c] = w;
    return this;
  }
  height(r, h) {
    this.heights[r] = h;
    return this;
  }
  merge(r1, c1, r2, c2) {
    this.merges.push(`${xlRef(r1, c1)}:${xlRef(r2, c2)}`);
    return this;
  }
  freezeAt(row, col) {
    this.freeze = { row, col };
    return this;
  } // congela por encima de `row` y a la izquierda de `col` (filas y columnas que quedan fijas = row-1 y col-1)
  autoFilter(r1, c1, r2, c2) {
    this.filter = `${xlRef(r1, c1)}:${xlRef(r2, c2)}`;
    return this;
  }
  addChart(spec) {
    this.charts.push(spec);
    return this;
  }
  lastRow() {
    let m = 0;
    for (const r of this.cells.keys()) {
      if (r > m) m = r;
    }
    return m;
  }
  lastCol() {
    let m = 0;
    this.cells.forEach((row) =>
      row.forEach((_, c) => {
        if (c > m) m = c;
      }),
    );
    return m;
  }

  _xml(styles, sst, drawingRid) {
    const rowsXml = [...this.cells.keys()]
      .sort((a, b) => a - b)
      .map((r) => {
        const cols = [...this.cells.get(r).keys()].sort((a, b) => a - b);
        const ht = this.heights[r]
          ? ` ht="${this.heights[r]}" customHeight="1"`
          : "";
        const cs = cols
          .map((c) => {
            const { v, s } = this.cells.get(r).get(c);
            const sid = styles.get(s),
              sa = sid ? ` s="${sid}"` : "",
              ref = xlRef(r, c);
            if (v == null || v === "") return sid ? `<c r="${ref}"${sa}/>` : "";
            if (typeof v === "number")
              return isFinite(v)
                ? `<c r="${ref}"${sa}><v>${v}</v></c>`
                : `<c r="${ref}"${sa}/>`;
            return `<c r="${ref}"${sa} t="s"><v>${sst.id(xlSafeCellText(v))}</v></c>`;
          })
          .join("");
        return `<row r="${r}"${ht}>${cs}</row>`;
      })
      .join("");
    const lastR = this.lastRow() || 1,
      lastC = this.lastCol() || 1;
    const pane =
      this.freeze && (this.freeze.row > 1 || this.freeze.col > 1)
        ? `<pane${this.freeze.col > 1 ? ` xSplit="${this.freeze.col - 1}"` : ""}${this.freeze.row > 1 ? ` ySplit="${this.freeze.row - 1}"` : ""} topLeftCell="${xlRef(this.freeze.row, this.freeze.col)}" activePane="${this.freeze.row > 1 && this.freeze.col > 1 ? "bottomRight" : this.freeze.row > 1 ? "bottomLeft" : "topRight"}" state="frozen"/>`
        : "";
    const colsXml = Object.keys(this.widths).length
      ? `<cols>${Object.keys(this.widths)
          .map(Number)
          .sort((a, b) => a - b)
          .map(
            (c) =>
              `<col min="${c}" max="${c}" width="${this.widths[c]}" customWidth="1"/>`,
          )
          .join("")}</cols>`
      : "";
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheetPr>${this.tab ? `<tabColor rgb="FF${this.tab}"/>` : ""}<pageSetUpPr fitToPage="1"/></sheetPr>` +
      `<dimension ref="A1:${xlRef(lastR, lastC)}"/>` +
      `<sheetViews><sheetView workbookViewId="0"${this.gridlines ? "" : ' showGridLines="0"'}${this.book.sheets[0] === this ? ' tabSelected="1"' : ""}>${pane}</sheetView></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="15"/>${colsXml}<sheetData>${rowsXml}</sheetData>` +
      (this.filter ? `<autoFilter ref="${this.filter}"/>` : "") +
      (this.merges.length
        ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>`
        : "") +
      `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
      `<pageSetup orientation="${this.landscape ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/>` +
      (drawingRid ? `<drawing r:id="${drawingRid}"/>` : "") +
      `</worksheet>`
    );
  }
}

class XlSst {
  constructor() {
    this.list = [];
    this.map = new Map();
    this.refs = 0;
  }
  id(s) {
    this.refs++;
    if (!this.map.has(s)) {
      this.map.set(s, this.list.length);
      this.list.push(s);
    }
    return this.map.get(s);
  }
  xml() {
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.refs}" uniqueCount="${this.list.length}">` +
      this.list
        .map((s) => `<si><t xml:space="preserve">${xlEsc(s)}</t></si>`)
        .join("") +
      "</sst>"
    );
  }
}

// ---- gráficos nativos ----
// spec: { type: 'line' | 'bar' | 'barStacked' | 'barH', title, xTitle, yTitle, at: { col, row }, size: { w, h } (px),
//   cats: { sheet?, col, r1, r2 }, series: [{ name | nameRef: { col, row }, col, r1, r2, color, dash, width, marker }],
//   yFmt: '#,##0', rotate: -45 }
// Los rangos apuntan a celdas de la propia hoja (sheet = nombre de otra hoja, si no).
function xlChartXml(book, host, spec) {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  const sheetOf = (ref) =>
    (ref && ref.sheet ? book.sheets.find((s) => s.name === ref.sheet) : null) || host;
  const clampR = (r) => {
    const r1 = Math.max(1, Number(r.r1) || 1);
    const r2 = Math.max(r1, Number(r.r2) || r1);
    return { ...r, r1, r2 };
  };
  const rangeRef = (r) => {
    const sh = sheetOf(r);
    const rc = clampR(r);
    return `${xlQuote(sh.name)}!${xlRef(rc.r1, rc.col, true)}:${xlRef(rc.r2, rc.col, true)}`;
  };
  const cellVals = (r) => {
    const sh = sheetOf(r);
    const rc = clampR(r);
    const out = [];
    if (r.r2 < r.r1) return out;
    for (let i = rc.r1; i <= rc.r2; i++) out.push(sh.get(i, rc.col));
    return out;
  };
  const strCache = (vals) =>
    `<strCache><ptCount val="${vals.length}"/>${vals.map((v, i) => (v == null ? "" : `<pt idx="${i}"><v>${xlEsc(v)}</v></pt>`)).join("")}</strCache>`;
  const numCache = (vals, fmt) =>
    `<numCache><formatCode>${xlEsc(fmt || "General")}</formatCode><ptCount val="${vals.length}"/>${vals.map((v, i) => (typeof v === "number" && isFinite(v) ? `<pt idx="${i}"><v>${v}</v></pt>` : "")).join("")}</numCache>`;
  const isBar =
    spec.type === "bar" || spec.type === "barStacked" || spec.type === "barH";
  const tx = (text) =>
    `<c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1100" b="1"/></a:pPr><a:r><a:rPr lang="es-PE" sz="1100" b="1"/><a:t>${xlEsc(text)}</a:t></a:r></a:p></c:rich></c:tx>`;
  const axTitle = (text) =>
    text ? `<c:title>${tx(text)}<c:overlay val="0"/></c:title>` : "";
  const catVals = cellVals(spec.cats);
  const catXml = `<c:cat><c:strRef><c:f>${xlEsc(rangeRef(spec.cats))}</c:f>${strCache(catVals.map((v) => (v == null ? "" : String(v))))}</c:strRef></c:cat>`;

  const sers = spec.series
    .map((s, i) => {
      const vals = cellVals(s);
      const color =
        s.color ||
        ["0F6A57", "2F6FED", "FF922E", "8051B9", "E83737", "0B9E71"][i % 6];
      const name = s.nameRef
        ? `<c:tx><c:strRef><c:f>${xlEsc(`${xlQuote(sheetOf(s.nameRef).name)}!${xlRef(s.nameRef.row, s.nameRef.col, true)}`)}</c:f>${strCache([String(sheetOf(s.nameRef).get(s.nameRef.row, s.nameRef.col) ?? "")])}</c:strRef></c:tx>`
        : `<c:tx><c:v>${xlEsc(s.name || `Serie ${i + 1}`)}</c:v></c:tx>`;
      const valXml = `<c:val><c:numRef><c:f>${xlEsc(rangeRef(s))}</c:f>${numCache(vals, spec.yFmt)}</c:numRef></c:val>`;
      if (isBar) {
        return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${name}<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>${catXml}${valXml}</c:ser>`;
      }
      const dash = s.dash ? `<a:prstDash val="${s.dash}"/>` : "";
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${name}<c:spPr><a:ln w="${Math.round((s.width || 2.25) * 12700)}" cap="rnd"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${dash}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>${catXml}${valXml}<c:smooth val="0"/></c:ser>`;
    })
    .join("");

  const rot =
    spec.rotate != null ? spec.rotate : spec.type === "barH" ? 0 : -45;
  const catTx = `<c:txPr><a:bodyPr rot="${Math.round(rot * 60000)}" vert="horz"/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"/></a:pPr><a:endParaRPr lang="es-PE"/></a:p></c:txPr>`;
  const valTx = `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"/></a:pPr><a:endParaRPr lang="es-PE"/></a:p></c:txPr>`;
  const horizontal = spec.type === "barH";
  const catAx = `<c:catAx><c:axId val="111"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "l" : "b"}"/>${axTitle(spec.xTitle)}<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="BFC9C4"/></a:solidFill></a:ln></c:spPr>${catTx}<c:crossAx val="222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
  const valAx = `<c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "b" : "l"}"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E3E9E6"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>${axTitle(spec.yTitle)}<c:numFmt formatCode="${xlEsc(spec.yFmt || "#,##0")}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${valTx}<c:crossAx val="111"/><c:crosses val="${horizontal ? "max" : "autoZero"}"/><c:crossBetween val="between"/></c:valAx>`;
  const plot = isBar
    ? `<c:barChart><c:barDir val="${horizontal ? "bar" : "col"}"/><c:grouping val="${spec.type === "barStacked" ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${sers}<c:gapWidth val="${spec.type === "barStacked" ? 60 : 100}"/>${spec.type === "barStacked" ? '<c:overlap val="100"/>' : ""}<c:axId val="111"/><c:axId val="222"/></c:barChart>`
    : `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:marker val="1"/><c:axId val="111"/><c:axId val="222"/></c:lineChart>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ${A} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<c:roundedCorners val="0"/><c:chart>${spec.title ? `<c:title>${tx(spec.title)}<c:overlay val="0"/></c:title>` : ""}<c:autoTitleDeleted val="${spec.title ? 0 : 1}"/>` +
    `<c:plotArea><c:layout/>${plot}${catAx}${valAx}</c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>` +
    `<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="D5E1DC"/></a:solidFill></a:ln></c:spPr></c:chartSpace>`
  );
}

function xlDrawingXml(charts) {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    charts
      .map((c, i) => {
        const w = Math.round((c.size?.w || 720) * XL_EMU_PX),
          h = Math.round((c.size?.h || 340) * XL_EMU_PX);
        return (
          `<xdr:oneCellAnchor><xdr:from><xdr:col>${(c.at?.col || 1) - 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${(c.at?.row || 1) - 1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${w}" cy="${h}"/>` +
          `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Gráfico ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>` +
          `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`
        );
      })
      .join("") +
    "</xdr:wsDr>"
  );
}

// ---- libro ----
class XlBook {
  constructor(opts = {}) {
    this.title = opts.title || "Libro";
    this.sheets = [];
    this.styles = new XlStyles();
  }
  addSheet(name) {
    const taken = new Set(this.sheets.map((s) => s.name.toLowerCase()));
    const sh = new XlSheet(this, xlSheetName(name, taken));
    this.sheets.push(sh);
    return sh;
  }
  async build() {
    const enc = new TextEncoder();
    const sst = new XlSst();
    const files = [];
    const add = (name, text) => files.push({ name, data: enc.encode(text) });
    let chartN = 0,
      drawingN = 0;
    const sheetXml = [],
      overrides = [];
    this.sheets.forEach((sh, i) => {
      let rid = null;
      if (sh.charts.length) {
        drawingN++;
        rid = "rId1";
        const refs = [];
        sh.charts.forEach((c) => {
          chartN++;
          add(`xl/charts/chart${chartN}.xml`, xlChartXml(this, sh, c));
          overrides.push(
            `<Override PartName="/xl/charts/chart${chartN}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`,
          );
          refs.push(chartN);
        });
        add(`xl/drawings/drawing${drawingN}.xml`, xlDrawingXml(sh.charts));
        add(
          `xl/drawings/_rels/drawing${drawingN}.xml.rels`,
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${refs.map((n, k) => `<Relationship Id="rId${k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${n}.xml"/>`).join("")}</Relationships>`,
        );
        add(
          `xl/worksheets/_rels/sheet${i + 1}.xml.rels`,
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawingN}.xml"/></Relationships>`,
        );
        overrides.push(
          `<Override PartName="/xl/drawings/drawing${drawingN}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`,
        );
      }
      sheetXml.push(sh._xml(this.styles, sst, rid));
    });
    sheetXml.forEach((x, i) => add(`xl/worksheets/sheet${i + 1}.xml`, x));
    add("xl/styles.xml", this.styles.xml());
    add("xl/sharedStrings.xml", sst.xml());
    const filters = this.sheets
      .map((sh, i) =>
        sh.filter
          ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xlEsc(xlQuote(sh.name))}!${sh.filter
              .split(":")
              .map((r) => r.replace(/([A-Z]+)(\d+)/, "$$$1$$$2"))
              .join(":")}</definedName>`
          : "",
      )
      .join("");
    add(
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${this.sheets.map((sh, i) => `<sheet name="${xlEsc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ""}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    );
    const n = this.sheets.length;
    add(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    );
    add(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    );
    const iso = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    add(
      "docProps/core.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xlEsc(this.title)}</dc:title><dc:creator>Dashboard Presupuesto Arándano</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created></cp:coreProperties>`,
    );
    add(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${this.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${overrides.join("")}</Types>`,
    );
    // [Content_Types].xml primero (convención del formato)
    files.unshift(files.pop());
    return xlZip(files);
  }
  async download(filename) {
    const bytes = await this.build();
    downloadBlob(
      filename,
      new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
  }
}

// ---- tabla ordenada ----
// Escribe una tabla con encabezado, filas y (opcional) fila de totales desde (r0, c0). Devuelve { r1, r2, c1, c2 } (filas de
// datos). opts: { headers, rows, formats: [nombre de XL_FMT o null por columna], align: ['left'|'right'|'center'...],
//   zebra (true), total: [valores] | null, filter (true), freeze (true: congela el encabezado), widths: 'auto' | [..],
//   styleFor: (valor, fila, col) => estilo extra | null (p. ej. rojo/verde) }
function xlTable(sh, r0, c0, opts) {
  const { headers, rows } = opts;
  const formats = opts.formats || [];
  const nC = headers.length;
  headers.forEach((h, j) =>
    sh.set(
      r0,
      c0 + j,
      h,
      j === 0 && opts.firstLeft !== false ? XL.headerLeft : XL.header,
    ),
  );
  sh.height(r0, opts.headerHeight || 32);
  rows.forEach((row, i) => {
    const zebra = opts.zebra !== false && i % 2 === 1 ? XL_GREY : null;
    row.forEach((v, j) => {
      const name = formats[j];
      const base = { border: "thin", ...(zebra ? { fill: zebra } : {}) };
      if (name && XL_FMT[name]) base.fmt = XL_FMT[name];
      if (opts.align && opts.align[j]) base.align = { h: opts.align[j] };
      const extra = opts.styleFor ? opts.styleFor(v, i, j) : null;
      sh.set(
        r0 + 1 + i,
        c0 + j,
        v,
        extra
          ? { ...base, ...extra, font: { ...base.font, ...extra.font } }
          : base,
      );
    });
  });
  let r2 = r0 + rows.length;
  if (opts.total) {
    r2 += 1;
    opts.total.forEach((v, j) => {
      const name = formats[j];
      sh.set(r2, c0 + j, v, {
        ...XL.total,
        ...(name && XL_FMT[name] ? { fmt: XL_FMT[name] } : {}),
      });
    });
  }
  const lastData = r0 + rows.length;
  if (opts.filter !== false && rows.length)
    sh.autoFilter(r0, c0, lastData, c0 + nC - 1);
  if (opts.freeze !== false)
    sh.freezeAt(r0 + 1, opts.freezeCols ? c0 + opts.freezeCols : 1);
  if (opts.widths !== false) {
    for (let j = 0; j < nC; j++) {
      let w = String(headers[j] ?? "").length * 0.9 + 4;
      rows.slice(0, 400).forEach((row) => {
        const v = row[j];
        const len =
          typeof v === "number"
            ? XL_FMT[formats[j]]
              ? 12
              : String(v).length + 2
            : String(v ?? "").length + 2;
        if (len > w) w = len;
      });
      const wanted =
        Array.isArray(opts.widths) && opts.widths[j]
          ? opts.widths[j]
          : Math.min(48, Math.max(9, w));
      if (!sh.widths[c0 + j] || sh.widths[c0 + j] < wanted)
        sh.width(c0 + j, wanted);
    }
  }
  return {
    r1: r0 + 1,
    r2: lastData,
    c1: c0,
    c2: c0 + nC - 1,
    totalRow: opts.total ? r2 : null,
  };
}

// Encabezado de hoja: título, subtítulo (qué filtros, cuándo se exportó) y una línea en blanco. Devuelve la fila siguiente libre.
function xlTitle(sh, title, subtitle, span = 8) {
  sh.set(1, 1, title, XL.title).height(1, 26);
  sh.set(2, 1, subtitle || "", XL.subtitle);
  sh.merge(1, 1, 1, span);
  sh.merge(2, 1, 2, span);
  return 4;
}

// Bloque «etiqueta | valor» (resumen). items: [[etiqueta, valor, formato]]. Devuelve la fila siguiente libre.
function xlKeyValues(sh, r0, c0, items) {
  items.forEach(([label, value, fmt], i) => {
    sh.set(r0 + i, c0, label, XL.label);
    const st = {
      border: "thin",
      align: { h: "right" },
      ...(fmt && XL_FMT[fmt] ? { fmt: XL_FMT[fmt] } : {}),
    };
    sh.set(r0 + i, c0 + 1, value, st);
  });
  return r0 + items.length + 1;
}

const xlStamp = () => {
  const d = new Date(),
    p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const xlNow = () => {
  const d = new Date(),
    p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
