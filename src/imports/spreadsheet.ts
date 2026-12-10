import { inflateRawSync } from "node:zlib";

/**
 * Reads the first sheet of a spreadsheet Staff upload to import Content: a
 * CSV file (comma, semicolon or tab separated, UTF-8 or the Windows encoding
 * older Excel saves) or an Excel .xlsx workbook. Dates Excel stores as day
 * numbers come out as 2026-12-10 (and times as 20:30), as Staff typed them.
 * Our own small reader rather than a library: an .xlsx file is a zip of XML,
 * and only cell values are needed.
 */

/** `rowNumbers` gives each row's number in the spreadsheet as Staff see it (the header row being row 1 if it is first). */
export type Sheet = { headers: string[]; rows: string[][]; rowNumbers: number[] };

export const MAX_ROWS = 5000;
export const MAX_COLUMNS = 60;
const MAX_CELL = 20_000;
/** No part of a workbook may unpack bigger than this (guards against zip bombs). */
const MAX_UNPACKED = 50 * 1024 * 1024;

export class SpreadsheetError extends Error {
  constructor(readonly reason: "unreadable" | "empty" | "too-many-rows" | "too-many-columns") {
    super(reason);
  }
}

/** The sheet in an uploaded file, read by its name's extension. */
export function readSpreadsheet(bytes: Buffer, fileName: string): Sheet {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xlsx")) return tidy(readXlsx(bytes));
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt")) return tidy(readCsv(decodeText(bytes)));
  throw new SpreadsheetError("unreadable");
}

/** Headers from the first row with anything in it; rows with nothing in them dropped; every row as wide as the headers. */
function tidy(grid: string[][]): Sheet {
  const cleaned = grid.map((row, index) => ({ cells: row.map((cell) => cell.replace(/\r\n?/g, "\n").trim().slice(0, MAX_CELL)), number: index + 1 }));
  const filled = cleaned.filter((row) => row.cells.some((cell) => cell !== ""));
  if (filled.length < 2) throw new SpreadsheetError("empty");
  const [{ cells: headerRow }, ...rest] = filled;
  let width = headerRow.length;
  while (width > 0 && headerRow[width - 1] === "") width--;
  if (width === 0) throw new SpreadsheetError("empty");
  if (width > MAX_COLUMNS) throw new SpreadsheetError("too-many-columns");
  if (rest.length > MAX_ROWS) throw new SpreadsheetError("too-many-rows");
  const pad = (row: string[]) => Array.from({ length: width }, (_, i) => row[i] ?? "");
  return { headers: pad(headerRow), rows: rest.map((row) => pad(row.cells)), rowNumbers: rest.map((row) => row.number) };
}

// --- CSV -------------------------------------------------------------------

function decodeText(bytes: Buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    // Older Excel saves CSV in the Windows encoding.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The separator the first line uses most, outside quotes. */
function separatorOf(text: string) {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "\n" || char === "\r")) break;
    else if (!quoted && char in counts) counts[char as keyof typeof counts]++;
  }
  const [most, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return count > 0 ? most : ",";
}

/** RFC 4180: quoted cells may hold separators, line breaks and doubled quotes. */
export function readCsv(text: string): string[][] {
  const separator = separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      if (rows.length > MAX_ROWS + 50) throw new SpreadsheetError("too-many-rows");
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// --- XLSX ------------------------------------------------------------------

/** The files in a zip archive, unpacked on demand. */
function unzip(bytes: Buffer): Map<string, () => Buffer> {
  const files = new Map<string, () => Buffer>();
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new SpreadsheetError("unreadable");
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) throw new SpreadsheetError("unreadable");
    const method = bytes.readUInt16LE(at + 10);
    const packedSize = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
    files.set(name, () => {
      if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50) throw new SpreadsheetError("unreadable");
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const packed = bytes.subarray(start, start + packedSize);
      if (method === 0) return packed;
      if (method !== 8) throw new SpreadsheetError("unreadable");
      try {
        return inflateRawSync(packed, { maxOutputLength: MAX_UNPACKED });
      } catch {
        throw new SpreadsheetError("unreadable");
      }
    });
  }
  return files;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** XML text as written, with entities and Excel's _xHHHH_ escapes undone. */
function xmlText(raw: string) {
  return raw
    .replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (whole, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

const attribute = (attributes: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];

/** All the text of a string item: its runs' <t>s, without phonetic guides. */
function stringItem(xml: string) {
  return [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => xmlText(m[1])).join("");
}

/** Excel's built-in date and time formats, by number. */
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
const TIME_ONLY_FORMAT_IDS = new Set([18, 19, 20, 21, 45, 46, 47]);

type CellFormat = "date" | "time" | "date-time" | null;

/** Which cell styles show a number as a date, a time or both. */
function cellFormats(stylesXml: string | null): CellFormat[] {
  if (!stylesXml) return [];
  const custom = new Map<number, string>();
  for (const m of stylesXml.matchAll(/<numFmt\b([^>]*)\/?>/g)) custom.set(Number(attribute(m[1], "numFmtId")), xmlText(attribute(m[1], "formatCode") ?? ""));
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? "";
  return [...xfs.matchAll(/<xf\b([^>]*)\/?>/g)].map((m) => {
    const id = Number(attribute(m[1], "numFmtId") ?? 0);
    const code = custom.get(id);
    if (code !== undefined) {
      // Quoted text and [colour] parts aside, d/y make a date and h/s a time.
      const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "").toLowerCase();
      const date = /[dy]/.test(bare);
      const time = /[hs]/.test(bare);
      return date && time ? "date-time" : date ? "date" : time ? "time" : null;
    }
    if (TIME_ONLY_FORMAT_IDS.has(id)) return "time";
    if (id === 22) return "date-time";
    return DATE_FORMAT_IDS.has(id) ? "date" : null;
  });
}

/**
 * An Excel day number as Staff saw it: days since 30 December 1899, or since
 * 1 January 1904 in workbooks set to the 1904 date system (older Mac Excel).
 * Excel counts a 29 February 1900 that never was, so its day numbers before
 * 1 March 1900 are one too high.
 */
function excelDate(serial: number, format: Exclude<CellFormat, null>, date1904: boolean) {
  const days = date1904 ? serial + 1462 : serial < 61 && serial >= 1 ? serial + 1 : serial;
  const ms = Math.round((days - 25569) * 86_400_000);
  const iso = new Date(ms).toISOString();
  if (format === "time") return iso.slice(11, 16);
  if (format === "date") return iso.slice(0, 10);
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/** "AB12" → column 27 (0-based). */
function columnOf(ref: string) {
  let column = 0;
  for (const char of ref.replace(/\d+$/, "").toUpperCase()) column = column * 26 + (char.charCodeAt(0) - 64);
  return column - 1;
}

function readXlsx(bytes: Buffer): string[][] {
  const files = unzip(bytes);
  const read = (name: string) => {
    const file = files.get(name);
    return file ? file().toString("utf8") : null;
  };
  const workbook = read("xl/workbook.xml");
  if (!workbook) throw new SpreadsheetError("unreadable");
  const firstSheet = /<sheet\b([^>]*)\/?>/.exec(workbook)?.[1] ?? "";
  const relId = attribute(firstSheet, "r:id");
  const rels = read("xl/_rels/workbook.xml.rels") ?? "";
  const target = [...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => m[1]).find((a) => attribute(a, "Id") === relId);
  const targetPath = target ? attribute(target, "Target") : undefined;
  const sheetPath = targetPath ? (targetPath.startsWith("/") ? targetPath.slice(1) : `xl/${targetPath}`) : "xl/worksheets/sheet1.xml";
  const sheet = read(sheetPath);
  if (!sheet) throw new SpreadsheetError("unreadable");
  const shared = [...(read("xl/sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => stringItem(m[1]));
  const formats = cellFormats(read("xl/styles.xml"));
  const workbookSettings = /<workbookPr\b([^>]*)\/?>/.exec(workbook)?.[1] ?? "";
  const date1904 = ["1", "true"].includes(attribute(workbookSettings, "date1904") ?? "");

  const grid: string[][] = [];
  for (const rowMatch of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowNumber = Number(attribute(rowMatch[1], "r") ?? grid.length + 1) - 1;
    if (rowNumber > MAX_ROWS + 50) throw new SpreadsheetError("too-many-rows");
    const row: string[] = [];
    let next = 0;
    for (const cellMatch of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cellMatch[1];
      const ref = attribute(attributes, "r");
      const column = ref ? columnOf(ref) : next;
      next = column + 1;
      if (column >= MAX_COLUMNS * 2) continue;
      const inner = cellMatch[2] ?? "";
      const type = attribute(attributes, "t") ?? "n";
      const value = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let text = "";
      if (type === "s") text = shared[Number(value)] ?? "";
      else if (type === "inlineStr") text = stringItem(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? "");
      else if (type === "b") text = value === "1" ? "TRUE" : value === "0" ? "FALSE" : "";
      else if (type === "e") text = "";
      else if (value !== undefined) {
        text = xmlText(value);
        const format = formats[Number(attribute(attributes, "s") ?? 0)];
        if (type === "n" && format && text !== "" && Number.isFinite(Number(text))) text = excelDate(Number(text), format, date1904);
      }
      row[column] = text;
    }
    grid[rowNumber] = Array.from(row, (cell) => cell ?? "");
  }
  return Array.from(grid, (row) => row ?? []);
}
