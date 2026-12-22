import { z } from "zod";

export const CSV_UTF8_BOM = "\uFEFF";
export const MAX_CSV_IMPORT_ROWS = 5000;
export const MAX_CSV_IMPORT_BYTES = 5 * 1024 * 1024;

const NEGATIVE_NUMERIC_RE = /^-\d+(?:\.\d+)?$/;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const NEEDS_QUOTING_RE = /[,"\r\n]/;

/**
 * Pure RFC 4180 CSV parser.
 * - Strips leading UTF-8 BOM (\uFEFF) if present.
 * - Supports quoted cells, escaped quotes (""), embedded commas, and \r\n / \n / \r newlines.
 * - Ignores a single trailing empty line after a final newline.
 */
export const parseCsv = (text: string): string[][] => {
  const input = text.startsWith(CSV_UTF8_BOM) ? text.slice(1) : text;
  if (input.length === 0) {
    return [];
  }

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;
  let atFieldStart = true;
  let justClosedQuote = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === undefined) break;

    if (inQuotes) {
      if (ch === '"') {
        const next = input[i + 1];
        if (next === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
          justClosedQuote = true;
        }
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (justClosedQuote) {
      if (ch === ",") {
        currentRow.push(currentCell);
        currentCell = "";
        atFieldStart = true;
        justClosedQuote = false;
        continue;
      }
      if (ch === "\r" || ch === "\n") {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
        atFieldStart = true;
        justClosedQuote = false;
        if (ch === "\r" && input[i + 1] === "\n") {
          i += 1;
        }
        continue;
      }
      throw new Error(`Unexpected character after closing quote at index ${i}`);
    }

    if (ch === '"') {
      if (!atFieldStart) {
        throw new Error(`Unexpected quote in unquoted CSV field at index ${i}`);
      }
      inQuotes = true;
      atFieldStart = false;
      continue;
    }

    if (ch === ",") {
      currentRow.push(currentCell);
      currentCell = "";
      atFieldStart = true;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = "";
      atFieldStart = true;
      if (ch === "\r" && input[i + 1] === "\n") {
        i += 1;
      }
      continue;
    }

    currentCell += ch;
    atFieldStart = false;
  }

  if (inQuotes) {
    throw new Error("Unclosed quoted CSV field");
  }

  if (!atFieldStart || currentRow.length > 0 || currentCell.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
};

/**
 * Escapes a single CSV cell according to RFC 4180 with optional Excel formula injection protection.
 * Valid negative numeric/decimal strings (e.g. "-12.50") are preserved without a leading apostrophe.
 */
export const escapeCsvCell = (value: unknown, options?: { protectFormulas?: boolean }): string => {
  if (value === null || value === undefined) {
    return "";
  }

  let str: string;
  if (typeof value === "string") {
    str = value;
  } else if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    str = String(value);
  } else if (value instanceof Date) {
    str = value.toISOString();
  } else {
    str = JSON.stringify(value);
  }

  const protectFormulas = options?.protectFormulas ?? true;
  if (
    protectFormulas &&
    str.length > 0 &&
    FORMULA_PREFIX_RE.test(str) &&
    !NEGATIVE_NUMERIC_RE.test(str)
  ) {
    str = `'${str}`;
  }

  if (NEEDS_QUOTING_RE.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
};

/**
 * Formats an array of values into a single RFC 4180 CSV line (without trailing newline).
 */
export const formatCsvRow = (
  cells: readonly unknown[],
  options?: { protectFormulas?: boolean },
): string => cells.map((cell) => escapeCsvCell(cell, options)).join(",");

export const IMPORT_FORMATS = ["csv", "xlsx"] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export const ImportColumnMappingSchema = z.record(z.string(), z.string().nullable());
export type ImportColumnMapping = z.infer<typeof ImportColumnMappingSchema>;

export const ImportPreviewResultSchema = z.object({
  format: z.enum(IMPORT_FORMATS),
  headers: z.array(z.string()),
  sampleRows: z.array(z.array(z.string())),
  totalRows: z.number().int().min(0),
  suggestedMapping: ImportColumnMappingSchema,
});
export type ImportPreviewResult = z.infer<typeof ImportPreviewResultSchema>;

export const CsvImportRowErrorSchema = z.object({
  row: z.number().int().min(1),
  field: z.string().optional(),
  code: z.string(),
  message: z.string(),
});
export type CsvImportRowError = z.infer<typeof CsvImportRowErrorSchema>;

export const CsvImportResultSchema = z.object({
  dryRun: z.boolean(),
  totalRows: z.number().int().min(0),
  validRows: z.number().int().min(0),
  errorRows: z.number().int().min(0),
  importedCount: z.number().int().min(0),
  updatedRows: z.number().int().min(0).optional(),
  errors: z.array(CsvImportRowErrorSchema),
});
export type CsvImportResult = z.infer<typeof CsvImportResultSchema>;
