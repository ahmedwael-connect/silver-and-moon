import { MAX_CSV_IMPORT_ROWS } from "@erp/shared";
import ExcelJS from "exceljs";
import { DataError } from "./errors.js";

const NEGATIVE_NUMERIC_RE = /^-\d+(?:\.\d+)?$/;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const INVALID_SHEET_CHARS_RE = /[[\]:*?/\\]/g;

export interface ParsedTabularSheet {
  headers: string[];
  rows: string[][];
}

export interface BuildXlsxInput {
  columns: readonly string[];
  rows: ReadonlyArray<readonly unknown[]>;
  sheetName?: string;
  rtl?: boolean;
}

function sanitizeSheetName(name: string | undefined): string {
  const cleaned = (name ?? "Export").replace(INVALID_SHEET_CHARS_RE, "_").trim();
  if (cleaned.length === 0) {
    return "Export";
  }
  return cleaned.slice(0, 31);
}

function cellValueToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("");
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text;
    }
    if ("result" in value && value.result !== undefined) {
      return cellValueToString(value.result as ExcelJS.CellValue);
    }
    if ("error" in value) {
      return "";
    }
  }
  return "";
}

function sanitizeExportCellValue(value: unknown): ExcelJS.CellValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "string") {
    if (value.length > 0 && FORMULA_PREFIX_RE.test(value) && !NEGATIVE_NUMERIC_RE.test(value)) {
      return `'${value}`;
    }
    return value;
  }
  return JSON.stringify(value);
}

/**
 * Parses the first worksheet of an `.xlsx` buffer into header and string row arrays.
 * Enforces `MAX_CSV_IMPORT_ROWS` and throws `DataError("CSV_INVALID")` on malformed files.
 */
export async function parseXlsxBuffer(buffer: Buffer): Promise<ParsedTabularSheet> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new DataError("CSV_INVALID", "Invalid or corrupted Excel (.xlsx) file");
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new DataError("CSV_INVALID", "Excel workbook contains no worksheets");
  }

  const allRows: string[][] = [];
  let maxColCount = 0;

  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const colCount = Math.max(row.cellCount, row.actualCellCount);
    if (colCount > maxColCount) {
      maxColCount = colCount;
    }
    const cells: string[] = [];
    for (let colIdx = 1; colIdx <= colCount; colIdx += 1) {
      const cell = row.getCell(colIdx);
      cells.push(cellValueToString(cell.value));
    }
    if (cells.some((c) => c.trim().length > 0)) {
      allRows.push(cells);
    }
  });

  if (allRows.length < 2) {
    throw new DataError(
      "CSV_INVALID",
      "Excel file must contain a header row and at least one data row",
    );
  }

  const rawHeaders = allRows[0] ?? [];
  const dataRows = allRows.slice(1);
  if (rawHeaders.length === 0 || rawHeaders.every((h) => h.trim() === "")) {
    throw new DataError("CSV_INVALID", "Excel header row cannot be empty");
  }

  if (dataRows.length > MAX_CSV_IMPORT_ROWS) {
    throw new DataError(
      "CSV_TOO_LARGE",
      `Excel import exceeds maximum of ${MAX_CSV_IMPORT_ROWS} data rows`,
    );
  }

  const width = rawHeaders.length;
  const normalizedRows = dataRows.map((row) => {
    if (row.length < width) {
      return [...row, ...Array<string>(width - row.length).fill("")];
    }
    return row;
  });

  return {
    headers: rawHeaders,
    rows: normalizedRows,
  };
}

/**
 * Generates a styled `.xlsx` buffer with bold header row, subtle fill, frozen header pane,
 * auto-sized column widths, native number/boolean/date values, and optional RTL sheet view.
 */
export async function buildXlsxBuffer(input: BuildXlsxInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Silver & Moon";
  workbook.created = new Date();

  const sheetName = sanitizeSheetName(input.sheetName);
  const worksheet = workbook.addWorksheet(sheetName, {
    views: [
      {
        state: "frozen",
        ySplit: 1,
        ...(input.rtl ? { rightToLeft: true } : {}),
      },
    ],
  });

  const colWidths = input.columns.map((col) => Math.max(12, Math.min(50, col.length + 4)));

  const headerRow = worksheet.addRow([...input.columns]);
  headerRow.font = { bold: true };
  headerRow.alignment = { vertical: "middle", horizontal: input.rtl ? "right" : "left" };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFE2E8F0" },
    };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });

  for (const rowValues of input.rows) {
    const sanitized = rowValues.map((val, idx) => {
      const cellVal = sanitizeExportCellValue(val);
      const displayLen =
        cellVal === null || cellVal === undefined
          ? 0
          : cellVal instanceof Date
            ? 20
            : String(cellVal).length;
      const currentWidth = colWidths[idx] ?? 12;
      if (displayLen + 2 > currentWidth) {
        colWidths[idx] = Math.min(50, displayLen + 2);
      }
      return cellVal;
    });
    worksheet.addRow(sanitized);
  }

  for (let i = 0; i < input.columns.length; i += 1) {
    const column = worksheet.getColumn(i + 1);
    column.width = colWidths[i] ?? 12;
  }

  const rawBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(rawBuffer);
}
