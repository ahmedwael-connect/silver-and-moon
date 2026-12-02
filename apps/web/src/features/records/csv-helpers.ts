import { type CatalogModel, CSV_UTF8_BOM, type CsvImportResult, formatCsvRow } from "@erp/shared";

/**
 * Generates an Excel-safe UTF-8 BOM CSV header template containing all active user fields.
 */
export function buildTemplateCsv(model: CatalogModel): string {
  const headers = model.fields.map((f) => f.apiName);
  return `${CSV_UTF8_BOM}${formatCsvRow(headers)}\r\n`;
}

export interface ImportSummary {
  totalRows: number;
  validRows: number;
  errorRows: number;
  importedCount: number;
  canCommit: boolean;
}

export function summarizeImportResult(result: CsvImportResult): ImportSummary {
  return {
    totalRows: result.totalRows,
    validRows: result.validRows,
    errorRows: result.errorRows,
    importedCount: result.importedCount,
    canCommit: result.errorRows === 0 && result.validRows > 0,
  };
}
