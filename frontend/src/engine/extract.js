// Folds Azerbaijani and Turkish letters to ASCII, keeps Cyrillic, drops punctuation and units.
const FOLD = { ə: "e", ö: "o", ü: "u", ğ: "g", ş: "s", ç: "c", ı: "i", ё: "е" };
const key = (cell) => String(cell ?? "")
  .replace(/İ/g, "i")
  .replace(/I/g, "i")
  .toLowerCase()
  .replace(/[əöüğşçıё]/g, (char) => FOLD[char])
  .replace(/[^0-9a-zа-я]/g, "");

const ALIASES = {
  work: ["work", "works", "name", "description", "item", "itemdescription", "descriptionofwork", "workname", "itemname", "nameofwork",
    "is", "ish", "isin", "isinadi", "islerin", "islerinadi", "tesvir", "ad", "adi", "наименование", "наименованиеработ", "работа", "работы", "описание"],
  unit: ["unit", "units", "uom", "measure", "vahid", "olcu", "olcuvahidi", "ed", "едизм", "ед", "единица", "единицаизмерения", "измерения"],
  qty: ["qty", "quantity", "count", "volume", "miqdar", "miqdari", "miq", "hecm", "hecmi", "кол", "количество", "колво", "объем"],
  rate: ["rate", "price", "unitprice", "unitrate", "unitcost", "costperunit", "priceperunit", "qiymet", "qiymeti", "vahidqiymet", "vahidqiymeti", "vahidinqiymeti",
    "цена", "ценазаед", "ценазаединицу", "стоимостьединицы"],
  amount: ["amount", "amt", "sum", "total", "totalprice", "totalcost", "totalamount", "value", "cost", "mebleg", "meblegi", "umumimebleg", "cemi", "сумма", "стоимость", "всего"],
  code: ["code", "kod", "kodu", "desn", "norm", "norma", "itemcode", "codeanditem", "codeanditemofthestandard", "шифр", "код", "обоснование"],
  num: ["no", "nr", "nn", "number", "itemno", "itemnumber", "sira", "sirano", "pricetablenumber", "пп", "нпп", "номер"],
  rateMaterial: ["unitmaterialprice", "unitmaterialcost", "materialprice", "materialunitprice", "materialcost"],
  rateLabour: ["unitlabourprice", "unitlaborprice", "unitlabourcost", "unitlaborcost", "labourprice", "laborprice", "unitworkprice", "workprice"],
};
const HEADERS = Object.fromEntries(Object.entries(ALIASES).map(([field, names]) => [field, new Set(names.map(key))]));

// Exact alias first, otherwise the longest alias the header starts with ("Price, AZN" -> price).
const fieldOf = (cell) => {
  const k = key(cell);
  if (!k) return null;
  let best = null;
  let length = 0;
  Object.entries(HEADERS).forEach(([field, names]) => {
    names.forEach((name) => {
      if (k === name && name.length + 100 > length) { best = field; length = name.length + 100; }
      else if (name.length >= 3 && k.startsWith(name) && name.length > length) { best = field; length = name.length; }
    });
  });
  return best;
};

// Total, subtotal and tax rows are skipped when they carry no unit price.
const TOTAL_PREFIXES = ["total", "subtotal", "grandtotal", "final", "overall", "sum", "cemi", "yekun", "umumi", "edv", "vat", "tax",
  "итого", "всего", "ндс", "налог"].map(key);
const isTotalRow = (work) => TOTAL_PREFIXES.some((prefix) => key(work).startsWith(prefix));

// Estimate level additions written as rows: temporary buildings, contingency, winter works, VAT.
// "Overhead" alone is real work (overhead cables, overhead crane); only overhead costs are a charge.
const TOTAL_WORD = /\b(total|subtotal|cəmi|yekun|итого|всего)\b/i;
const MULTIPLIER = /\bfor\s+(\d{1,4})\s*(houses?|units?|buildings?|blocks?|pcs|items?|evlər|ev|ədəd|шт|домов|зданий)\b/i;
const MARKUP = /^\s*(total\s+)?(temporary buildings|contingenc|refundable amount|unforeseen|unaccounted|additional costs arising|winter|overheads\b|overhead costs|estimated profit|planned savings|vat\b|ədv|ndv|ндс|müvəqqəti bina|gözlənilməz)/i;

// "1000 m3" -> 1000 x m3, so rates compare per base unit.
const SCALED_UNIT = /^\s*(10|100|1000)\s*(m3|m³|m2|m²|m|t|ton|pcs|ədəd|шт)\b\s*(.*)$/i;

// Lines that price only one part of the work.
const partFromText = (work) => {
  const match = String(work).match(/\(\s*only\s+(labou?r|material)s?\b/i) || String(work).match(/\(\s*yalnız\s+(əmək|material)/i);
  if (!match) return "";
  return /labou?r|əmək/i.test(match[1]) ? "labour" : "material";
};

const NORM_CODE = /\b\d{2}-\d{2}-\d{3}-\d{2}\b/;

// Currency markers around a number ("5,00 AZN", "₼ 12", "100 manat") are not part of the value.
const CURRENCY = /^(azn|₼|manat|man\.?|usd|\$|eur|€|руб\.?|rub)\s*|\s*(azn|₼|manat|man\.?|usd|\$|eur|€|руб\.?|rub)$/gi;

const SCIENTIFIC = /^[-+]?(\d+\.?\d*|\.\d+)e[-+]?\d+$/i;

const asNumber = (value) => {
  const raw = String(value ?? "").trim().replace(CURRENCY, "").trim();
  // Excel writes some cell values as 1.2500000000000001E-2 or 1E+21.
  if (SCIENTIFIC.test(raw)) return Number(raw);
  if (/[a-zA-Zəöüğıİşçа-яА-Я]/.test(raw)) return null;
  let text = raw.replace(/[\s\u00a0]/g, "");
  if (!text || /^[-.,()]+$/.test(text)) return null;
  const negative = text.startsWith("-") || (text.startsWith("(") && text.endsWith(")"));
  text = text.replace(/[^\d,.]/g, "");
  if (!text) return null;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    text = lastComma > lastDot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const groups = text.split(",");
    text = groups.slice(1).every((part) => part.length === 3)
      ? groups.join("")
      : `${groups.slice(0, -1).join("")}.${groups.at(-1)}`;
  } else if ((text.match(/\./g) || []).length > 1) {
    const groups = text.split(".");
    if (groups.slice(1).every((part) => part.length === 3)) text = groups.join("");
  }
  const number = Number(text);
  if (!Number.isFinite(number)) return null;
  return negative ? -Math.abs(number) : number;
};

const decodeText = (bytes) => {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(data).replace(/^\uFEFF/, "");
  }
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(data).replace(/^\uFEFF/, "");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data).replace(/^\uFEFF/, "");
  } catch {
    // not UTF-8: choose between the Cyrillic and Turkish code pages
  }
  const cyrillic = new TextDecoder("windows-1251").decode(data);
  const letters = (cyrillic.match(/[A-Za-zА-Яа-яЁё]/g) || []).length;
  const russian = (cyrillic.match(/[А-Яа-яЁё]/g) || []).length;
  if (letters && russian / letters > 0.3) return cyrillic.replace(/^\uFEFF/, "");
  try {
    return new TextDecoder("windows-1254").decode(data).replace(/^\uFEFF/, "");
  } catch {
    // fall through
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(data).replace(/^\uFEFF/, "");
};

const unescapeXml = (value) => String(value)
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&amp;/g, "&");

const parseCsv = (text, preferPlain = false) => {
  const sample = text.slice(0, 4000);
  const delimiter = sample.split("\t").length > sample.split(";").length
    ? "\t"
    : sample.split(";").length > sample.split(",").length
      ? ";"
      : ",";
  if (preferPlain && !sample.includes(delimiter)) {
    return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => [line]);
  }
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === delimiter) {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n" || (char === "\r" && next === "\n")) {
      row.push(cell);
      if (row.some((item) => String(item).trim())) rows.push(row);
      row = [];
      cell = "";
      if (char === "\r") i += 1;
      continue;
    }
    if (char === "\r") {
      row.push(cell);
      if (row.some((item) => String(item).trim())) rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }
  row.push(cell);
  if (row.some((item) => String(item).trim())) rows.push(row);
  return rows;
};

const u16 = (view, offset) => view.getUint16(offset, true);
const u32 = (view, offset) => view.getUint32(offset, true);

const inflateRaw = async (data) => {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot open compressed Office files. Use CSV or TXT.");
  }
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

const inflateZlib = async (data) => {
  if (typeof DecompressionStream === "undefined") return null;
  let slice = data;
  while (slice.length && (slice[slice.length - 1] === 10 || slice[slice.length - 1] === 13 || slice[slice.length - 1] === 32)) {
    slice = slice.subarray(0, slice.length - 1);
  }
  for (const format of ["deflate", "deflate-raw"]) {
    try {
      const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream(format));
      const out = new Uint8Array(await new Response(stream).arrayBuffer());
      if (out.length) return out;
    } catch {
      // try the other deflate format
    }
  }
  return null;
};

const unzipLocal = async (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = {};
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (u32(view, offset) !== 0x04034b50) break;
    const method = u16(view, offset + 8);
    const compressed = u32(view, offset + 18);
    const nameLen = u16(view, offset + 26);
    const extraLen = u16(view, offset + 28);
    const nameStart = offset + 30;
    const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;
    const data = bytes.subarray(dataStart, dataStart + compressed);
    if (method === 0) files[name] = data;
    else if (method === 8) files[name] = await inflateRaw(data);
    else throw new Error("This Office file could not be opened.");
    offset = dataStart + compressed;
  }
  return files;
};

const unzip = async (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const min = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= min; i -= 1) {
    if (i + 4 <= bytes.length && u32(view, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return unzipLocal(bytes);
  const count = u16(view, eocd + 10);
  let cursor = u32(view, eocd + 16);
  const files = {};
  for (let n = 0; n < count && cursor + 46 <= bytes.length; n += 1) {
    if (u32(view, cursor) !== 0x02014b50) break;
    const method = u16(view, cursor + 10);
    const compressed = u32(view, cursor + 20);
    const nameLen = u16(view, cursor + 28);
    const extraLen = u16(view, cursor + 30);
    const commentLen = u16(view, cursor + 32);
    const local = u32(view, cursor + 42);
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    if (local + 30 <= bytes.length) {
      const localNameLen = u16(view, local + 26);
      const localExtraLen = u16(view, local + 28);
      const dataStart = local + 30 + localNameLen + localExtraLen;
      const data = bytes.subarray(dataStart, Math.min(bytes.length, dataStart + compressed));
      if (method === 0) files[name] = data;
      else if (method === 8 && data.length) files[name] = await inflateRaw(data);
    }
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return Object.keys(files).length ? files : unzipLocal(bytes);
};

const sharedStrings = (xml) => {
  const items = [];
  const blocks = xml.match(/<si[\s\S]*?<\/si>/g) || [];
  blocks.forEach((block) => {
    const visible = block.replace(/<rPh[\s\S]*?<\/rPh>/g, "");
    const parts = [...visible.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => unescapeXml(match[1]));
    items.push(parts.join(""));
  });
  return items;
};

const sheetRows = (xml, shared) => {
  const rows = [];
  const rowNumbers = [];
  const rowBlocks = xml.match(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g) || [];
  rowBlocks.forEach((block, blockIdx) => {
    const rowNumMatch = block.match(/^<row\b[^>]*?\br="(\d+)"/i);
    const rowNum = rowNumMatch ? Number(rowNumMatch[1]) : (blockIdx + 1);
    const values = [];
    const cells = block.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || [];
    cells.forEach((cell) => {
      const ref = (cell.match(/r="([A-Z]+)\d+"/i) || [])[1] || "";
      let index = 0;
      for (const char of ref) index = index * 26 + char.toUpperCase().charCodeAt(0) - 64;
      while (values.length < Math.max(index, 1)) values.push("");
      const kind = (cell.match(/\st="([^"]+)"/) || [])[1];
      let text = "";
      if (kind === "inlineStr") {
        text = [...cell.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => match[1]).join("");
      } else {
        const value = (cell.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || "";
        text = kind === "s" && /^\d+$/.test(value) ? (shared[Number(value)] || "") : value;
      }
      if (index > 0) values[index - 1] = unescapeXml(text);
    });
    if (values.some((item) => String(item).trim())) {
      rows.push(values);
      rowNumbers.push(rowNum);
    }
  });
  return Object.assign(rows, { rowNumbers });
};

const xlsxSheets = (files) => {
  const shared = files["xl/sharedStrings.xml"] ? sharedStrings(decodeText(files["xl/sharedStrings.xml"])) : [];
  const workbook = files["xl/workbook.xml"] ? decodeText(files["xl/workbook.xml"]) : "";
  const rels = files["xl/_rels/workbook.xml.rels"] ? decodeText(files["xl/_rels/workbook.xml.rels"]) : "";
  const targets = Object.fromEntries([...rels.matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g)]
    .map((m) => [m[1], `xl/${m[2].replace(/^\/?xl\//, "")}`]));
  const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];
  const named = [...workbook.matchAll(/<sheet\b[^>]*>/g)]
    .map(([tag]) => ({
      name: unescapeXml(attr(tag, "name") || "").trim(),
      file: targets[attr(tag, "r:id")],
      hidden: /hidden/i.test(attr(tag, "state") || ""),
    }))
    .filter((sheet) => sheet.name && sheet.file && files[sheet.file]);
  const list = named.length ? named : Object.keys(files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/i)[1]) - Number(b.match(/(\d+)\.xml$/i)[1]))
    .map((file, index) => ({ name: `Sheet ${index + 1}`, file, hidden: false }));
  if (!list.length) throw new Error("This Excel file has no sheet.");
  return list.map((sheet) => ({ name: sheet.name, hidden: sheet.hidden, table: sheetRows(decodeText(files[sheet.file]), shared) }));
};

// Decides which sheets hold the estimate. Overrides from the mapping screen win.
const pickSheets = (sheets, override) => {
  const parsed = sheets.map((sheet) => {
    const sheetMarkups = [];
    const forced = override?.sheets?.[sheet.name];
    const lines = rowsFromTable(sheet.table, sheetMarkups, forced && forced.headerAt != null ? { headerAt: forced.headerAt, headerMap: forced.headerMap } : {});
    return { name: sheet.name, lines, sheetMarkups, forced };
  });
  // Estimate sheets have a column header row; title or note sheets do not.
  // Hidden sheets usually hold old versions or working copies, so they start excluded.
  const visible = parsed.filter((sheet, index) => !sheets[index].hidden);
  const candidates = visible.some((sheet) => sheet.lines.length) ? visible : parsed;
  const withHeader = candidates.filter((sheet) => sheet.lines.hasHeader && sheet.lines.length);
  const pool = withHeader.length ? withHeader : candidates;
  const largest = Math.max(0, ...pool.map((sheet) => sheet.lines.length));
  // A summary sheet repeats totals of the other sheets: few lines next to a much larger sheet.
  const auto = new Set(pool.filter((sheet) => sheet.lines.length && !(sheet.lines.length < 20 && sheet.lines.length < largest * 0.1)).map((sheet) => sheet.name));
  return parsed.map((sheet) => ({
    ...sheet,
    included: sheet.forced?.include != null ? Boolean(sheet.forced.include) : auto.has(sheet.name),
  }));
};


const wordText = (xml) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((match) => unescapeXml(match[1])).join("");

const docxFromFiles = (files) => {
  if (!files["word/document.xml"]) throw new Error("This Word file has no text.");
  const xml = decodeText(files["word/document.xml"]);
  const tableRows = [];
  const tables = xml.match(/<w:tbl[\s\S]*?<\/w:tbl>/g) || [];
  tables.forEach((table) => {
    const tableRowsXml = table.match(/<w:tr[\s\S]*?<\/w:tr>/g) || [];
    tableRowsXml.forEach((tableRow) => {
      const cells = (tableRow.match(/<w:tc[\s\S]*?<\/w:tc>/g) || []).map((cell) => wordText(cell).trim());
      if (cells.some(Boolean)) tableRows.push(cells);
    });
  });
  if (tableRows.length) return tableRows;
  const lines = [];
  const paragraphs = xml.match(/<w:p[\s\S]*?<\/w:p>/g) || [];
  paragraphs.forEach((paragraph) => {
    const line = wordText(paragraph).trim();
    if (line) lines.push(line);
  });
  return parseCsv(lines.join("\n"), true);
};

const docxTable = async (bytes) => docxFromFiles(await unzip(bytes));

const pdfStrings = (text) => {
  const chunks = [];
  const tokens = text.match(/\((?:\\.|[^\\)])*\)/g) || [];
  tokens.forEach((token) => {
    const value = token.slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "")
      .replace(/\\t/g, "\t")
      .replace(/\\\(/g, "(")
      .replace(/\\\)/g, ")")
      .replace(/\\\\/g, "\\");
    if (value.trim()) chunks.push(value);
  });
  return chunks;
};

const findBytes = (bytes, text, from = 0) => {
  const needle = [...text].map((char) => char.charCodeAt(0));
  for (let i = from; i <= bytes.length - needle.length; i += 1) {
    let found = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle[j]) {
        found = false;
        break;
      }
    }
    if (found) return i;
  }
  return -1;
};

const pdfText = async (bytes) => {
  const chunks = pdfStrings(decodeText(bytes));
  let cursor = 0;
  while (cursor < bytes.length) {
    const at = findBytes(bytes, "stream", cursor);
    if (at < 0) break;
    const before = decodeText(bytes.subarray(Math.max(0, at - 240), at));
    let start = at + "stream".length;
    if (bytes[start] === 13 && bytes[start + 1] === 10) start += 2;
    else if (bytes[start] === 10 || bytes[start] === 13) start += 1;
    const end = findBytes(bytes, "endstream", start);
    if (end < 0) break;
    if (before.includes("FlateDecode")) {
      const inflated = await inflateZlib(bytes.subarray(start, end));
      if (inflated) chunks.push(...pdfStrings(decodeText(inflated)));
    }
    cursor = end + "endstream".length;
  }
  const text = chunks.join("\n").trim();
  if (!text) throw new Error("This PDF has no readable text layer. Export CSV, Excel, or a text file.");
  return text;
};

const htmlTable = (text) => {
  const rows = [];
  const tableRows = text.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  tableRows.forEach((tableRow) => {
    const cells = [...tableRow.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map((match) => unescapeXml(match[1].replace(/<[^>]+>/g, "")).trim());
    if (cells.some(Boolean)) rows.push(cells);
  });
  if (rows.length) return rows;
  const sheetRowsXml = text.match(/<Row[\s\S]*?<\/Row>/g) || [];
  sheetRowsXml.forEach((tableRow) => {
    const cells = [...tableRow.matchAll(/<Data[^>]*>([\s\S]*?)<\/Data>/g)].map((match) => unescapeXml(match[1]).trim());
    if (cells.some(Boolean)) rows.push(cells);
  });
  return rows;
};

const looksLikeHtml = (text) => /^\s*(<!doctype|<html|<table|<\?xml)/i.test(text);

// Remembered layouts: a header row's text identifies a contractor's template.
const LAYOUT_KEY = "smeta.layouts.v1";
export const headerSignature = (cells) => (cells || []).map((cell) => key(cell)).join("|");
const readLayouts = () => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(LAYOUT_KEY) || "{}");
  } catch {
    return {};
  }
};
export const saveLayout = (signature, headerMap) => {
  if (!signature || !globalThis.localStorage) return;
  const all = readLayouts();
  all[signature] = { headerMap, savedAt: Date.now() };
  globalThis.localStorage.setItem(LAYOUT_KEY, JSON.stringify(all));
};

export const detectHeader = (table) => {
  let headerAt = -1;
  let best = 1;
  table.slice(0, 15).forEach((raw, index) => {
    const score = new Set(raw.map(fieldOf).filter(Boolean)).size;
    if (score > best) {
      best = score;
      headerAt = index;
    }
  });
  return headerAt;
};

export const detectColumns = (headerCells) => {
  const headerMap = {};
  (headerCells || []).forEach((cell, column) => {
    const field = fieldOf(cell);
    if (field && field !== "num" && headerMap[field] == null) headerMap[field] = column;
  });
  return headerMap;
};

// opts.headerAt and opts.headerMap force the layout (manual mapping); otherwise it is detected,
// and a layout the analyst saved for the same header row is reused.
const rowsFromTable = (table, markups = [], opts = {}) => {
  const empty = Object.assign([], { hasHeader: false, headerAt: -1, headerMap: {}, signature: "", statedTotals: [], layoutSource: "auto" });
  if (!table.length) return empty;
  const headerAt = opts.headerAt != null ? opts.headerAt : detectHeader(table);
  const signature = headerAt >= 0 ? headerSignature(table[headerAt]) : "";
  let layoutSource = opts.headerMap ? "manual" : "auto";
  let headerMap = opts.headerMap ? { ...opts.headerMap } : (headerAt >= 0 ? detectColumns(table[headerAt]) : {});
  if (!opts.headerMap && signature) {
    const saved = readLayouts()[signature];
    if (saved?.headerMap) {
      headerMap = { ...saved.headerMap };
      layoutSource = "saved";
    }
  }
  const start = headerAt >= 0 ? headerAt + 1 : 0;
  const statedTotals = [];
  let blockFloor = 0;
  let lastBlock = null;
  const rows = [];
  table.slice(start).forEach((raw, offset) => {
    const rowNumber = table.rowNumbers?.[start + offset] ?? (start + offset + 1);
    const cells = raw.map((cell) => String(cell ?? "").trim());
    let work = "";
    let unit = "";
    let qty = null;
    let rate = null;
    let amount = null;
    let code = "";
    let splitPart = "";
    if (Object.keys(headerMap).length) {
      // Columns are read from headerMap, which is detected, remembered or set by the analyst.
      work = headerMap.work != null ? (cells[headerMap.work] || "") : "";
      unit = headerMap.unit != null ? (cells[headerMap.unit] || "") : "";
      qty = headerMap.qty != null ? asNumber(cells[headerMap.qty]) : null;
      rate = headerMap.rate != null ? asNumber(cells[headerMap.rate]) : null;
      amount = headerMap.amount != null ? asNumber(cells[headerMap.amount]) : null;
      code = headerMap.code != null ? (cells[headerMap.code] || "") : "";
      if (rate == null && (headerMap.rateMaterial != null || headerMap.rateLabour != null)) {
        const material = headerMap.rateMaterial != null ? asNumber(cells[headerMap.rateMaterial]) : null;
        const labour = headerMap.rateLabour != null ? asNumber(cells[headerMap.rateLabour]) : null;
        if (material != null || labour != null) rate = (material || 0) + (labour || 0);
        if (material && !labour) splitPart = "material";
        else if (labour && !material) splitPart = "labour";
      }
    } else {
      const bits = (cells.length === 1 ? cells[0].split(/\s+/) : cells).map((cell) => String(cell).trim()).filter(Boolean);
      const numbers = [];
      while (bits.length && asNumber(bits.at(-1)) != null) numbers.unshift(asNumber(bits.pop()));
      if (bits.length && bits.at(-1).length <= 8 && /[a-zA-Zəöüğı0-9³²]/.test(bits.at(-1))) unit = bits.pop();
      work = bits.join(" ");
      qty = numbers[0] ?? null;
      rate = numbers[1] ?? null;
      amount = numbers[2] ?? null;
    }
    // A priced row with no description is a mistake in the estimate; keep it visible for the analyst.
    if (!work && qty != null && (rate != null || amount != null)) work = "Line without description";
    // A repeated header row names the column exactly; a description that merely starts with "Works" is real work.
    if (!work || HEADERS.work.has(key(work))) return;
    if (/^[\d\s.,()№#-]+$/.test(work)) return;
    // Without a header, a line needs at least one number to be work rather than a title.
    if (headerAt < 0 && rate == null && amount == null && qty == null) return;
    // Zero quantity and no price: nothing is priced, so there is nothing to check.
    if (qty === 0 && rate == null && amount == null) return;
    const bare = !code && !unit && rate == null && amount == null && qty == null;
    if (bare) return;
    // Overheads, profit, contingency and similar charges are kept apart from the work lines.
    if (MARKUP.test(work) && (amount != null || rate != null)) {
      markups.push({ name: work, amount: amount ?? (rate != null ? rate * (qty ?? 1) : null) });
      return;
    }
    // Subtotals and multiplied blocks are recognised by arithmetic, not by wording:
    // a row with no unit whose amount equals the sum of the lines just above it is a subtotal, and
    // "for 113 houses" equal to 113 times that block means the block priced one house.
    if (!unit) {
      const numbers = cells.map(asNumber).filter((n) => n != null && n > 0);
      const value = numbers.length ? Math.max(...numbers) : null;
      const times = String(work).match(MULTIPLIER);
      const count = times ? Number(times[1]) : 1;
      // A subtotal must match to the cent (allowing only floating point noise), so a block can never
      // stop one small line early.
      const close = (a, b) => Math.abs(a - b) <= Math.max(0.02 * count, Math.abs(b) * 1e-7);
      const scale = (from, to) => {
        for (let j = from; j < to; j += 1) {
          rows[j].qty = Math.round(rows[j].qty * count * 1e6) / 1e6;
          rows[j].amount = (Number(rows[j].amount) || 0) * count;
          rows[j].unit_note = [rows[j].unit_note, `x${count}`].filter(Boolean).join(" ");
        }
      };
      if (value != null) {
        let block = null;
        let acc = 0;
        for (let i = rows.length - 1; i >= blockFloor; i -= 1) {
          acc += Number(rows[i].amount) || 0;
          const size = rows.length - i;
          if (close(acc * count, value) && (count > 1 || size >= 2 || TOTAL_WORD.test(work))) {
            block = { start: i, end: rows.length, sum: acc };
            break;
          }
        }
        if (block) {
          if (count > 1) scale(block.start, block.end);
          statedTotals.push({ label: work, value });
          lastBlock = { ...block, scaled: count > 1 };
          blockFloor = rows.length;
          return;
        }
        // "for 113 houses" right after a "for 1 house" subtotal of the same block
        if (count > 1 && lastBlock && !lastBlock.scaled && close(lastBlock.sum * count, value)) {
          scale(lastBlock.start, lastBlock.end);
          lastBlock.scaled = true;
          statedTotals.push({ label: work, value });
          return;
        }
      }
    }
    if ((isTotalRow(work) && (!unit || rate == null)) || (!unit && TOTAL_WORD.test(work))) {
      const numbers = cells.map(asNumber).filter((n) => n != null && n > 0);
      if (numbers.length) statedTotals.push({ label: work, value: Math.max(...numbers) });
      blockFloor = rows.length;
      return;
    }
    if (qty == null) qty = 1;
    if (amount == null && rate != null) amount = rate * qty;
    if (rate == null && amount != null && qty) rate = Math.round((amount / qty) * 10000) / 10000;
    let unitNote = "";
    const scaled = String(unit).match(SCALED_UNIT);
    if (scaled && qty != null) {
      const factor = Number(scaled[1]);
      unitNote = unit;
      unit = `${scaled[2]}${scaled[3] ? ` ${scaled[3]}` : ""}`.trim();
      // Round away floating point tails such as 308.04999999999995.
      qty = Math.round(qty * factor * 1e6) / 1e6;
      if (rate != null) rate = Math.round((rate / factor) * 1e8) / 1e8;
    }
    if (!code) code = (String(work).match(NORM_CODE) || [""])[0];
    rows.push({
      name: work,
      unit,
      qty,
      rate,
      amount,
      code: code.trim(),
      part: partFromText(work) || splitPart,
      unit_note: unitNote,
      source_row: rowNumber,
    });
  });
  return Object.assign(rows, { hasHeader: headerAt >= 0, headerAt, headerMap, signature, statedTotals, layoutSource });
};

export const parseSheet = (table, opts = {}) => {
  const markups = [];
  const lines = rowsFromTable(table, markups, opts);
  return { lines, markups };
};

const sniff = (bytes) => {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) return "zip";
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "pdf";
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return "ole";
  return "";
};

// Reads a file into named tables, without deciding what is an estimate line.
export const loadTables = async (filename, bytes) => {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!data.length) throw new Error("The file is empty.");
  if (data.length > 25 * 1024 * 1024) throw new Error("The file is larger than 25 MB. Split it or export only the estimate sheet.");
  const kind = filename.includes(".") ? filename.toLowerCase().split(".").pop() : "";
  const kindOf = sniff(data);
  if (kindOf === "ole") {
    // Password protected .xlsx and .docx files are wrapped in an OLE container with an EncryptedPackage stream.
    if (findBytes(data, "E\0n\0c\0r\0y\0p\0t\0e\0d\0P\0a\0c\0k\0a\0g\0e") >= 0) {
      throw new Error("This file is password protected. Remove the password and upload it again.");
    }
    if (kind === "doc") throw new Error("This is an old Word file. Save it as .docx and upload that.");
    throw new Error("This is an old Excel file. Save it as .xlsx and upload that.");
  }
  const one = (table) => [{ name: "Sheet 1", table: table || [] }];
  let sheets;
  if (kindOf === "zip" || kind === "xlsx" || kind === "xlsm" || kind === "docx") {
    const files = await unzip(data);
    const names = Object.keys(files || {});
    if (files?.["word/document.xml"]) sheets = one(docxFromFiles(files));
    else if (files?.["xl/workbook.bin"]) throw new Error("This is a binary Excel file (.xlsb). Save it as .xlsx and upload that.");
    else if (names.some((name) => /^xl\/worksheets\/[^/]+\.xml$/i.test(name))) sheets = xlsxSheets(files);
    else if (files?.mimetype && /opendocument/.test(decodeText(files.mimetype))) {
      throw new Error("This is an OpenDocument file. Save it as .xlsx or .docx and upload that.");
    } else if (kind === "zip" || !files?.["[Content_Types].xml"]) {
      throw new Error("This is a ZIP archive. Extract the estimate from it and upload that file.");
    } else throw new Error("This Office file could not be opened.");
  } else if (kindOf === "pdf" || kind === "pdf") {
    let table = null;
    try {
      const { pdfTable } = await import("./pdfTable.js");
      table = await pdfTable(data);
    } catch (err) {
      if (err instanceof Error && /password/i.test(err.message)) throw new Error("This PDF is password protected. Remove the password and upload it again.");
    }
    if (!table || !rowsFromTable(table).length) table = parseCsv(await pdfText(data), true);
    sheets = one(table);
  } else if (kind === "csv" || kind === "txt" || kind === "xls" || kind === "") {
    const text = decodeText(data);
    sheets = one(looksLikeHtml(text) ? htmlTable(text) : parseCsv(text, kind === "txt" || kind === ""));
  } else throw new Error("Use a CSV, Excel, PDF, Word, or text file.");
  return { kind: kind || kindOf || "file", sheets };
};

const sum = (list) => list.reduce((total, item) => total + (Number(item.amount) || 0), 0);
const VAT = /^\s*(total\s+)?(vat\b|ədv|ndv|ндс)/i;

// Compares what was read with any total the file states. Never decides on its own; it informs the analyst.
const checkTotals = (lines, markups, statedTotals) => {
  const linesTotal = sum(lines);
  const charges = sum(markups);
  const nonVat = sum(markups.filter((m) => !VAT.test(m.name)));
  const candidates = [linesTotal, linesTotal + nonVat, linesTotal + charges];
  const close = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.002);
  const hit = statedTotals.find((total) => candidates.some((value) => close(value, total.value)));
  return {
    linesTotal,
    charges,
    status: !lines.length ? "none" : hit ? "match" : statedTotals.length ? "mismatch" : "unknown",
    matched: hit || null,
    largestStated: statedTotals.length ? Math.max(...statedTotals.map((t) => t.value)) : null,
  };
};

export const readFile = async (filename, bytes, override = null) => {
  const { kind, sheets } = await loadTables(filename, bytes);
  const picked = pickSheets(sheets, override);
  const kept = picked.filter((sheet) => sheet.included);
  const rows = kept.flatMap((sheet) => sheet.lines.map((line) => ({ ...line, source_sheet: sheet.name })));
  const markups = kept.flatMap((sheet) => sheet.sheetMarkups);
  const report = {
    sheets: picked.map((sheet) => {
      const check = checkTotals(sheet.lines, sheet.sheetMarkups, sheet.lines.statedTotals);
      return {
        name: sheet.name,
        included: sheet.included,
        lines: sheet.lines.length,
        headerAt: sheet.lines.headerAt,
        headerMap: sheet.lines.headerMap,
        signature: sheet.lines.signature,
        layoutSource: sheet.lines.layoutSource,
        linesTotal: check.linesTotal,
        charges: check.charges,
        status: check.status,
        matched: check.matched,
        largestStated: check.largestStated,
      };
    }),
  };
  const used = report.sheets.filter((sheet) => sheet.included);
  report.lines = rows.length;
  report.linesTotal = sum(rows);
  report.charges = sum(markups);
  report.status = !used.length ? "none"
    : used.some((sheet) => sheet.status === "mismatch") ? "mismatch"
      : used.every((sheet) => sheet.status === "match") ? "match"
        : used.some((sheet) => sheet.status === "match") ? "partial" : "unknown";
  if (!rows.length) {
    const err = new Error("No lines of work were found in this file.");
    err.code = "NO_LINES";
    throw err;
  }
  return { rows, markups, kind, report };
};

// For the column mapping screen: every sheet's table plus what was detected or chosen for it.
export const inspectFile = async (filename, bytes, override = null) => {
  const { kind, sheets } = await loadTables(filename, bytes);
  const picked = pickSheets(sheets, override);
  return {
    kind,
    sheets: sheets.map((sheet, index) => ({
      name: sheet.name,
      hidden: Boolean(sheet.hidden),
      table: sheet.table,
      included: picked[index].included,
      headerAt: picked[index].lines.headerAt,
      headerMap: picked[index].lines.headerMap,
      signature: picked[index].lines.signature,
      lines: picked[index].lines.length,
    })),
  };
};

// Structured original-file preview for the local (IndexedDB) split-pane viewer.
const docxBlocksFromFiles = (files) => {
  if (!files?.["word/document.xml"]) return [];
  const xml = decodeText(files["word/document.xml"]);
  const bodyMatch = xml.match(/<w:body[^>]*>([\s\S]*?)<\/w:body>/);
  const body = bodyMatch ? bodyMatch[1] : xml;
  const blocks = [];
  let paraIdx = 0;
  let tableIdx = 0;
  const tokenRe = /<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>/g;
  let match;
  while ((match = tokenRe.exec(body)) !== null) {
    const chunk = match[0];
    if (chunk.startsWith("<w:tbl")) {
      const rows = [];
      const trs = chunk.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) || [];
      trs.forEach((tr, rI) => {
        const cells = (tr.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) || []).map((tc) => wordText(tc).trim());
        if (cells.some(Boolean)) rows.push({ row_index: rI + 1, cells });
      });
      if (rows.length) {
        tableIdx += 1;
        blocks.push({ type: "table", table_index: tableIdx, rows });
      }
    } else {
      const text = wordText(chunk).trim();
      if (text) {
        paraIdx += 1;
        const style = (chunk.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/) || [])[1] || "";
        blocks.push({ type: "paragraph", index: paraIdx, style, text });
      }
    }
  }
  return blocks;
};

export const buildLocalDocPreview = async (filename, bytes) => {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const ext = filename.includes(".") ? filename.toLowerCase().split(".").pop() : "";
  const magic = sniff(data);

  if (magic === "pdf" || ext === "pdf") {
    let sheets = [];
    try {
      const loaded = await loadTables(filename, data);
      sheets = loaded.sheets.map((s) => ({
        name: s.name,
        rows: s.table.slice(0, 2000),
        row_numbers: s.table.slice(0, 2000).map((_, i) => i + 1),
        header_at: detectHeader(s.table),
        total_rows: s.table.length,
        truncated: s.table.length > 2000,
      }));
    } catch {
      // Scanned or image-only PDF: canvas viewer will still render visual pages.
    }
    return { filename, kind: "pdf", mode: "pdf", sheets };
  }

  if (magic === "zip" || ext === "docx" || ext === "xlsx" || ext === "xlsm") {
    const files = await unzip(data);
    if (files?.["word/document.xml"]) {
      const blocks = docxBlocksFromFiles(files);
      const sheets = blocks
        .filter((b) => b.type === "table")
        .map((b) => ({
          name: `Table ${b.table_index}`,
          rows: b.rows.map((r) => r.cells),
          row_numbers: b.rows.map((r) => r.row_index),
          header_at: detectHeader(b.rows.map((r) => r.cells)),
          total_rows: b.rows.length,
          truncated: false,
          table_index: b.table_index,
        }));
      return { filename, kind: "docx", mode: "docx", blocks, sheets };
    }
  }

  if (ext === "txt") {
    const text = decodeText(data);
    const sample = text.slice(0, 4000);
    const hasDelim = sample.includes("\t") || sample.includes(";") || sample.includes(",");
    if (!hasDelim && !looksLikeHtml(text)) {
      const rawLines = text.split(/\r?\n/);
      return {
        filename,
        kind: "txt",
        mode: "text",
        lines: rawLines.slice(0, 2000).map((t, i) => ({ number: i + 1, text: t })),
        total_lines: rawLines.length,
        truncated: rawLines.length > 2000,
        sheets: [],
      };
    }
  }

  const { kind, sheets } = await loadTables(filename, data);
  return {
    filename,
    kind,
    mode: "spreadsheet",
    sheets: sheets.map((s) => ({
      name: s.name,
      rows: s.table.slice(0, 2000).map((r) => r.slice(0, 30)),
      row_numbers: (s.table.rowNumbers || s.table.map((_, i) => i + 1)).slice(0, 2000),
      header_at: detectHeader(s.table),
      total_rows: s.table.length,
      truncated: s.table.length > 2000,
    })),
  };
};
