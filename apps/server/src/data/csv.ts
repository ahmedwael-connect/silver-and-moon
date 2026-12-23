import { Readable } from "node:stream";
import {
  type AuthUser,
  CSV_UTF8_BOM,
  type CsvImportResult,
  type CsvImportRowError,
  type FilterNode,
  FilterNodeSchema,
  formatCsvRow,
  type ImportColumnMapping,
  type ImportFormat,
  type ImportPreviewResult,
  MAX_CSV_IMPORT_BYTES,
  MAX_CSV_IMPORT_ROWS,
  parseCsv,
} from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import type { DbExecutor } from "../metadata/repository.js";
import { RuleError } from "../rules/errors.js";
import { ScriptDispatcher } from "../scripting/dispatcher.js";
import { ScriptError } from "../scripting/errors.js";
import { DataError } from "./errors.js";
import {
  assertFilterFieldsReadable,
  assertSortFieldsReadable,
  canReadField,
  canWriteField,
  getUnreadableFieldNames,
} from "./field-acl.js";
import { MAX_LIMIT, parseAndCompileFilter, parseFieldsProjection, parseSort } from "./filter.js";
import { PermissionService } from "./permissions.js";
import { type ListQueryInput, QueryService } from "./query.js";
import { compileRecordRuleCondition } from "./record-rules.js";
import type { ModelRuntime, ModelRuntimeCache, RuntimeField } from "./runtime.js";
import { applyCompanyScope } from "./scope.js";
import { buildXlsxBuffer, parseXlsxBuffer } from "./xlsx.js";

const MAX_CSV_EXPORT_ROWS = 50_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SYSTEM_HEADER_NAMES = new Set([
  "id",
  "company_id",
  "companyId",
  "created_at",
  "createdAt",
  "updated_at",
  "updatedAt",
  "created_by",
  "createdBy",
  "updated_by",
  "updatedBy",
]);

class CsvImportRollbackSentinel extends Error {
  constructor(readonly result: CsvImportResult) {
    super("CSV import transaction rolled back");
  }
}

export interface ImportTabularInput {
  buffer?: Buffer;
  csvText?: string;
  filename?: string;
  format?: ImportFormat;
  mapping?: ImportColumnMapping;
  upsertKey?: string;
}

function detectImportFormat(buffer: Buffer, filename?: string): ImportFormat {
  if (filename && filename.toLowerCase().endsWith(".xlsx")) {
    return "xlsx";
  }
  // ZIP local file header magic bytes (PK\x03\x04) identify OOXML (.xlsx) files.
  if (
    buffer.byteLength >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    return "xlsx";
  }
  return "csv";
}

function normalizeHeaderKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function suggestColumnMapping(
  headers: string[],
  runtime: ModelRuntime,
  actor?: AuthUser,
): ImportColumnMapping {
  const mapping: ImportColumnMapping = {};
  const usedTargets = new Set<string>();

  const fields = actor ? runtime.fields.filter((f) => canWriteField(actor, f)) : runtime.fields;
  const byExactApi = new Map<string, RuntimeField>();
  const byLowerApi = new Map<string, RuntimeField>();
  const byLowerLabel = new Map<string, RuntimeField>();
  const byNorm = new Map<string, RuntimeField>();

  for (const field of fields) {
    byExactApi.set(field.apiName, field);
    byLowerApi.set(field.apiName.toLowerCase(), field);
    byLowerLabel.set(field.label.trim().toLowerCase(), field);
    const normApi = normalizeHeaderKey(field.apiName);
    if (normApi && !byNorm.has(normApi)) {
      byNorm.set(normApi, field);
    }
    const normLabel = normalizeHeaderKey(field.label);
    if (normLabel && !byNorm.has(normLabel)) {
      byNorm.set(normLabel, field);
    }
  }

  for (const rawHeader of headers) {
    const trimmed = rawHeader.trim();
    if (!trimmed) {
      mapping[rawHeader] = null;
      continue;
    }

    if (trimmed.toLowerCase() === "id" && !usedTargets.has("id")) {
      mapping[rawHeader] = "id";
      usedTargets.add("id");
      continue;
    }

    const match =
      byExactApi.get(trimmed) ??
      byLowerApi.get(trimmed.toLowerCase()) ??
      byLowerLabel.get(trimmed.toLowerCase()) ??
      byNorm.get(normalizeHeaderKey(trimmed));

    if (match && !usedTargets.has(match.apiName)) {
      mapping[rawHeader] = match.apiName;
      usedTargets.add(match.apiName);
    } else {
      mapping[rawHeader] = null;
    }
  }

  return mapping;
}

function coerceCsvCell(field: RuntimeField, raw: string): unknown {
  if (raw === "") {
    return undefined;
  }
  switch (field.type) {
    case "number": {
      const trimmed = raw.trim();
      if (/^-?\d+$/.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isSafeInteger(num)) {
          return num;
        }
      }
      return raw;
    }
    case "boolean": {
      const normalized = raw.trim().toLowerCase();
      if (normalized === "true" || normalized === "1") {
        return true;
      }
      if (normalized === "false" || normalized === "0") {
        return false;
      }
      return raw;
    }
    default:
      return raw;
  }
}

function extractRowErrors(rowNumber: number, err: unknown): CsvImportRowError[] {
  if (err instanceof DataError) {
    if (err.details && err.details.length > 0) {
      return err.details.map((d) => ({
        row: rowNumber,
        ...(d.field !== undefined ? { field: d.field } : {}),
        code: d.code,
        message: d.message,
      }));
    }
    return [{ row: rowNumber, code: err.code, message: err.message }];
  }
  if (err instanceof RuleError) {
    return [
      {
        row: rowNumber,
        code: err.code,
        message: err.message,
      },
    ];
  }
  if (err instanceof ScriptError) {
    return [{ row: rowNumber, code: err.code, message: err.message }];
  }
  return [
    {
      row: rowNumber,
      code: "INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Failed to import row",
    },
  ];
}

async function parseTabularBuffer(
  buffer: Buffer,
  filename?: string,
  explicitFormat?: ImportFormat,
): Promise<{ format: ImportFormat; headers: string[]; rows: string[][] }> {
  if (buffer.byteLength > MAX_CSV_IMPORT_BYTES) {
    throw new DataError(
      "CSV_TOO_LARGE",
      `Import payload exceeds maximum allowed size of ${MAX_CSV_IMPORT_BYTES} bytes`,
    );
  }

  const format = explicitFormat ?? detectImportFormat(buffer, filename);
  if (format === "xlsx") {
    const parsed = await parseXlsxBuffer(buffer);
    return { format: "xlsx", headers: parsed.headers, rows: parsed.rows };
  }

  const csvText = buffer.toString("utf8");
  let rows: string[][];
  try {
    rows = parseCsv(csvText);
  } catch (err) {
    throw new DataError("CSV_INVALID", err instanceof Error ? err.message : "Invalid CSV syntax");
  }

  if (rows.length < 2) {
    throw new DataError("CSV_INVALID", "CSV must contain a header row and at least one data row");
  }

  const headerRow = rows[0] ?? [];
  const dataRows = rows.slice(1);

  if (headerRow.length === 0 || headerRow.every((h) => h.trim() === "")) {
    throw new DataError("CSV_INVALID", "CSV header row cannot be empty");
  }

  if (dataRows.length > MAX_CSV_IMPORT_ROWS) {
    throw new DataError(
      "CSV_TOO_LARGE",
      `CSV import exceeds maximum of ${MAX_CSV_IMPORT_ROWS} data rows`,
    );
  }

  return { format: "csv", headers: headerRow, rows: dataRows };
}

function filterHasDotPath(node: FilterNode): boolean {
  if ("field" in node) {
    return node.field.includes(".");
  }
  if ("and" in node) {
    return node.and.some(filterHasDotPath);
  }
  if ("or" in node) {
    return node.or.some(filterHasDotPath);
  }
  if ("not" in node) {
    return filterHasDotPath(node.not);
  }
  return false;
}

async function findExistingRecordIdByUpsertKey(
  trx: DbExecutor,
  runtime: ModelRuntime,
  companyId: string | null,
  upsertKey: string,
  keyValue: unknown,
  actor?: AuthUser,
): Promise<string | null> {
  if (keyValue === undefined || keyValue === null || keyValue === "") {
    return null;
  }

  let condSql: string;
  if (upsertKey === "id") {
    if (typeof keyValue !== "string" || !UUID_RE.test(keyValue.trim())) {
      return null;
    }
    condSql = '"id" = $1';
  } else {
    const field = runtime.fieldsByApiName.get(upsertKey);
    if (!field) {
      return null;
    }
    if (actor && !canReadField(actor, field)) {
      throw new DataError(
        "FIELD_ACCESS_DENIED",
        `You do not have read access to upsert key field "${upsertKey}"`,
      );
    }
    condSql = `"${field.physicalColumn}" = $1`;
  }

  const condParams: unknown[] = [typeof keyValue === "string" ? keyValue.trim() : keyValue];
  if (actor) {
    const ruleCond = await compileRecordRuleCondition(
      trx,
      runtime,
      actor,
      "update",
      companyId,
      condParams.length,
    );
    if (ruleCond) {
      condSql = `${condSql} AND (${ruleCond.sql})`;
      condParams.push(...ruleCond.params);
    }
  }

  const scoped = applyCompanyScope(runtime, companyId, {
    sql: condSql,
    params: condParams,
  });
  const tableRef = `"${runtime.physicalSchema}"."${runtime.physicalTable}"`;
  const whereClause = scoped.sql.length > 0 ? `WHERE ${scoped.sql}` : "";
  const query = `SELECT "id" FROM ${tableRef} ${whereClause} LIMIT 1`;
  const res = await trx.executeQuery<{ id: string }>(CompiledQuery.raw(query, scoped.params));
  return res.rows[0]?.id ?? null;
}

export class CsvService {
  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly dataDb?: DbClient,
  ) {}

  private prepareExportColumns(
    runtime: ModelRuntime,
    query: ListQueryInput,
    user?: AuthUser,
  ): string[] {
    let hasDotPathFilter = false;
    if (query.filter !== undefined && query.filter !== "") {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(query.filter) as unknown;
      } catch {
        throw new DataError("FILTER_INVALID", "Invalid JSON in filter parameter");
      }
      const parsedAst = FilterNodeSchema.safeParse(parsedJson);
      if (!parsedAst.success) {
        throw new DataError(
          "FILTER_INVALID",
          parsedAst.error.issues.map((i) => i.message).join("; "),
        );
      }
      if (user) {
        assertFilterFieldsReadable(user, runtime, parsedAst.data);
      }
      hasDotPathFilter = filterHasDotPath(parsedAst.data);
    }
    if (user) {
      assertSortFieldsReadable(user, runtime, query.sort);
    }
    if (!hasDotPathFilter) {
      parseAndCompileFilter(runtime, query.filter, 0);
    }
    parseSort(runtime, query.sort);
    const selectedFields = parseFieldsProjection(runtime, query.fields);
    const unreadable = user ? getUnreadableFieldNames(user, runtime) : new Set<string>();

    const rawColumns: string[] =
      selectedFields !== null && query.fields
        ? query.fields.split(",")
        : runtime.fields.map((f) => f.apiName);
    return rawColumns.filter((col) => !unreadable.has(col));
  }

  /**
   * Returns a UTF-8 Readable stream (with Excel-safe UTF-8 BOM) exporting records
   * through QueryService.listRecords so company isolation, filters, sort, fields,
   * and archived visibility are enforced identically to GET /data/:app/:model.
   */
  exportCsvStream(
    runtime: ModelRuntime,
    companyId: string | null,
    query: ListQueryInput,
    user?: AuthUser,
  ): Readable {
    const columns = this.prepareExportColumns(runtime, query, user);
    const queries = new QueryService(this.db, this.cache, this.logError, this.dataDb);

    async function* generateCsv(): AsyncGenerator<string, void, void> {
      yield `${CSV_UTF8_BOM}${formatCsvRow(columns)}\r\n`;

      let offset = 0;
      let exported = 0;

      while (exported < MAX_CSV_EXPORT_ROWS) {
        const batchLimit = Math.min(MAX_LIMIT, MAX_CSV_EXPORT_ROWS - exported);
        const batch = await queries.listRecords(
          runtime.appApiName,
          runtime.modelApiName,
          {
            filter: query.filter,
            q: query.q,
            sort: query.sort,
            fields: query.fields,
            archived: query.archived,
            limit: batchLimit,
            offset,
            withTotal: false,
          },
          undefined,
          runtime,
          companyId,
          user,
        );

        for (const record of batch.data) {
          const cells = columns.map((col) => record[col]);
          yield `${formatCsvRow(cells)}\r\n`;
        }

        exported += batch.data.length;
        offset += batch.data.length;

        if (!batch.page.hasMore || batch.data.length === 0) {
          break;
        }
      }
    }

    return Readable.from(generateCsv(), { encoding: "utf8" });
  }

  /**
   * Generates a styled `.xlsx` buffer reusing the exact query, filter, sort, search,
   * company-scope, M32 record-rule, and M32 field ACL logic as `exportCsvStream`.
   */
  async exportXlsxBuffer(
    runtime: ModelRuntime,
    companyId: string | null,
    query: ListQueryInput,
    user?: AuthUser,
    lang?: string,
  ): Promise<Buffer> {
    const columns = this.prepareExportColumns(runtime, query, user);
    const queries = new QueryService(this.db, this.cache, this.logError, this.dataDb);
    const rows: unknown[][] = [];

    let offset = 0;
    let exported = 0;

    while (exported < MAX_CSV_EXPORT_ROWS) {
      const batchLimit = Math.min(MAX_LIMIT, MAX_CSV_EXPORT_ROWS - exported);
      const batch = await queries.listRecords(
        runtime.appApiName,
        runtime.modelApiName,
        {
          filter: query.filter,
          sort: query.sort,
          fields: query.fields,
          archived: query.archived,
          limit: batchLimit,
          offset,
          withTotal: false,
        },
        undefined,
        runtime,
        companyId,
        user,
      );

      for (const record of batch.data) {
        rows.push(columns.map((col) => record[col]));
      }

      exported += batch.data.length;
      offset += batch.data.length;

      if (!batch.page.hasMore || batch.data.length === 0) {
        break;
      }
    }

    return buildXlsxBuffer({
      columns,
      rows,
      sheetName: runtime.modelApiName,
      rtl: lang === "ar",
    });
  }

  /**
   * Parses a `.csv` or `.xlsx` upload for preview: returns detected format, headers,
   * first 5 sample rows, total row count, and auto-suggested column mapping.
   */
  async previewImport(
    runtime: ModelRuntime,
    fileBuffer: Buffer,
    filename: string | undefined,
    actor: AuthUser,
  ): Promise<ImportPreviewResult> {
    const parsed = await parseTabularBuffer(fileBuffer, filename);
    return {
      format: parsed.format,
      headers: parsed.headers,
      sampleRows: parsed.rows.slice(0, 5),
      totalRows: parsed.rows.length,
      suggestedMapping: suggestColumnMapping(parsed.headers, runtime, actor),
    };
  }

  /**
   * Parses, validates, and imports CSV or Excel (`.xlsx`) rows inside a single
   * PostgreSQL transaction with per-row SAVEPOINTs, supporting optional column
   * mapping and atomic Upsert-by-Key (`"id"` or active `unique: true` field).
   */
  async importTabular(
    runtime: ModelRuntime,
    companyId: string | null,
    actor: AuthUser,
    input: ImportTabularInput,
    dryRun: boolean,
    correlationId: string | null,
  ): Promise<CsvImportResult> {
    const buffer =
      input.buffer ?? (input.csvText !== undefined ? Buffer.from(input.csvText, "utf8") : null);
    if (!buffer) {
      throw new DataError("CSV_INVALID", "Missing import file payload");
    }

    const upsertKey =
      input.upsertKey !== undefined && input.upsertKey.trim() !== ""
        ? input.upsertKey.trim()
        : undefined;
    if (upsertKey !== undefined && upsertKey !== "id") {
      const keyField = runtime.fieldsByApiName.get(upsertKey);
      if (!keyField || !keyField.unique) {
        throw new DataError(
          "INVALID_QUERY",
          `Invalid upsertKey "${upsertKey}". Must be "id" or an active unique field on "${runtime.modelApiName}".`,
        );
      }
    }

    const { headers: headerRow, rows: dataRows } = await parseTabularBuffer(
      buffer,
      input.filename,
      input.format,
    );

    const headerErrors: CsvImportRowError[] = [];
    const headerTargets: Array<
      { kind: "skip" } | { kind: "id" } | { kind: "field"; field: RuntimeField }
    > = [];
    const hasMapping = input.mapping !== undefined;

    if (hasMapping && input.mapping) {
      const seenTargets = new Set<string>();
      for (const rawHeader of headerRow) {
        const mapped = input.mapping[rawHeader] ?? input.mapping[rawHeader.trim()];
        if (mapped === null || mapped === undefined || mapped === "") {
          headerTargets.push({ kind: "skip" });
          continue;
        }
        const targetName = mapped.trim();
        if (seenTargets.has(targetName)) {
          headerErrors.push({
            row: 1,
            field: targetName,
            code: "CSV_INVALID",
            message: `Multiple columns are mapped to "${targetName}"`,
          });
          headerTargets.push({ kind: "skip" });
          continue;
        }
        seenTargets.add(targetName);

        if (targetName === "id") {
          if (upsertKey !== "id") {
            headerErrors.push({
              row: 1,
              field: "id",
              code: "CSV_INVALID",
              message: 'System column "id" can only be mapped when upsertKey is "id"',
            });
            headerTargets.push({ kind: "skip" });
            continue;
          }
          headerTargets.push({ kind: "id" });
          continue;
        }

        if (SYSTEM_HEADER_NAMES.has(targetName)) {
          headerErrors.push({
            row: 1,
            field: targetName,
            code: "CSV_INVALID",
            message: `System column "${targetName}" cannot be imported`,
          });
          headerTargets.push({ kind: "skip" });
          continue;
        }

        const field = runtime.fieldsByApiName.get(targetName);
        if (!field) {
          headerErrors.push({
            row: 1,
            field: targetName,
            code: "CSV_INVALID",
            message: `Unknown field "${targetName}" on model "${runtime.modelApiName}"`,
          });
          headerTargets.push({ kind: "skip" });
          continue;
        }
        headerTargets.push({ kind: "field", field });
      }
    } else {
      const seenHeaders = new Set<string>();
      for (const rawHeader of headerRow) {
        const col = rawHeader.trim();
        if (col === "") {
          headerErrors.push({
            row: 1,
            code: "CSV_INVALID",
            message: "CSV header contains an empty column name",
          });
          headerTargets.push({ kind: "skip" });
          continue;
        }
        if (seenHeaders.has(col)) {
          headerErrors.push({
            row: 1,
            field: col,
            code: "CSV_INVALID",
            message: `Duplicate CSV column "${col}"`,
          });
          headerTargets.push({ kind: "skip" });
          continue;
        }
        seenHeaders.add(col);
        if (col === "id" && upsertKey === "id") {
          headerTargets.push({ kind: "id" });
          continue;
        }
        if (SYSTEM_HEADER_NAMES.has(col)) {
          headerErrors.push({
            row: 1,
            field: col,
            code: "CSV_INVALID",
            message: `System column "${col}" cannot be imported`,
          });
          headerTargets.push({ kind: "skip" });
          continue;
        }
        const field = runtime.fieldsByApiName.get(col);
        if (!field) {
          headerErrors.push({
            row: 1,
            field: col,
            code: "CSV_INVALID",
            message: `Unknown field "${col}" on model "${runtime.modelApiName}"`,
          });
          headerTargets.push({ kind: "skip" });
          continue;
        }
        headerTargets.push({ kind: "field", field });
      }
    }

    if (headerErrors.length > 0) {
      return {
        dryRun,
        totalRows: dataRows.length,
        validRows: 0,
        errorRows: dataRows.length,
        importedCount: 0,
        updatedRows: 0,
        errors: headerErrors,
      };
    }

    const dispatcher = new ScriptDispatcher(this.db, this.cache, {
      logError: this.logError,
      ...(this.dataDb ? { dataDb: this.dataDb } : {}),
    });
    const permissions = new PermissionService(this.db);

    try {
      return await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: runtime.scope === "company" ? companyId : null,
        },
        async (trx) => {
          let validRows = 0;
          let updatedRows = 0;
          let errorRows = 0;
          const errors: CsvImportRowError[] = [];

          for (let i = 0; i < dataRows.length; i += 1) {
            const row = dataRows[i] ?? [];
            const rowNumber = i + 2;

            if (row.length > headerTargets.length) {
              errorRows += 1;
              errors.push({
                row: rowNumber,
                code: "CSV_INVALID",
                message: `Row has ${row.length} columns, expected at most ${headerTargets.length}`,
              });
              continue;
            }

            const body: Record<string, unknown> = {};
            let rowIdValue: string | undefined;
            for (let colIdx = 0; colIdx < headerTargets.length; colIdx += 1) {
              const target = headerTargets[colIdx];
              if (!target || target.kind === "skip") continue;
              const rawCell = row[colIdx] ?? "";
              if (target.kind === "id") {
                const trimmed = rawCell.trim();
                if (trimmed.length > 0) {
                  rowIdValue = trimmed;
                }
                continue;
              }
              const coerced = coerceCsvCell(target.field, rawCell);
              if (coerced !== undefined) {
                body[target.field.apiName] = coerced;
              }
            }

            const spName = `sp_csv_row_${i}`;
            await trx.executeQuery(CompiledQuery.raw(`SAVEPOINT ${spName}`));

            try {
              const existingId =
                upsertKey !== undefined
                  ? await findExistingRecordIdByUpsertKey(
                      trx,
                      runtime,
                      companyId,
                      upsertKey,
                      upsertKey === "id" ? rowIdValue : body[upsertKey],
                      actor,
                    )
                  : null;

              if (existingId !== null) {
                await permissions.assertPermission(actor, runtime.modelId, "update");
                await dispatcher.updateRecordWithHooks({
                  trx,
                  appApiName: runtime.appApiName,
                  modelApiName: runtime.modelApiName,
                  id: existingId,
                  body,
                  actor,
                  runtime,
                  companyId,
                  ifMatch: null,
                  correlationId,
                });
                await trx.executeQuery(CompiledQuery.raw(`RELEASE SAVEPOINT ${spName}`));
                validRows += 1;
                updatedRows += 1;
              } else {
                await permissions.assertPermission(actor, runtime.modelId, "create");
                await dispatcher.createRecordWithHooks({
                  trx,
                  appApiName: runtime.appApiName,
                  modelApiName: runtime.modelApiName,
                  body,
                  actor,
                  runtime,
                  companyId,
                  correlationId,
                });
                await trx.executeQuery(CompiledQuery.raw(`RELEASE SAVEPOINT ${spName}`));
                validRows += 1;
              }
            } catch (err) {
              await trx.executeQuery(CompiledQuery.raw(`ROLLBACK TO SAVEPOINT ${spName}`));
              await trx.executeQuery(CompiledQuery.raw(`RELEASE SAVEPOINT ${spName}`));
              errorRows += 1;
              errors.push(...extractRowErrors(rowNumber, err));
            }
          }

          if (dryRun || errors.length > 0) {
            throw new CsvImportRollbackSentinel({
              dryRun,
              totalRows: dataRows.length,
              validRows,
              errorRows,
              importedCount: 0,
              updatedRows,
              errors,
            });
          }

          return {
            dryRun: false,
            totalRows: dataRows.length,
            validRows,
            errorRows: 0,
            importedCount: validRows,
            updatedRows,
            errors: [],
          };
        },
      );
    } catch (err) {
      if (err instanceof CsvImportRollbackSentinel) {
        return err.result;
      }
      throw err;
    }
  }

  /**
   * Backwards-compatible wrapper for CSV text imports.
   */
  async importCsv(
    runtime: ModelRuntime,
    companyId: string | null,
    actor: AuthUser,
    csvText: string,
    dryRun: boolean,
    correlationId: string | null,
  ): Promise<CsvImportResult> {
    return this.importTabular(
      runtime,
      companyId,
      actor,
      { csvText, format: "csv" },
      dryRun,
      correlationId,
    );
  }
}
