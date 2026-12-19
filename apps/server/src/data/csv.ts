import { Readable } from "node:stream";
import {
  type AuthUser,
  CSV_UTF8_BOM,
  type CsvImportResult,
  type CsvImportRowError,
  FilterNodeSchema,
  formatCsvRow,
  MAX_CSV_IMPORT_BYTES,
  MAX_CSV_IMPORT_ROWS,
  parseCsv,
} from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import { RuleError } from "../rules/errors.js";
import { ScriptDispatcher } from "../scripting/dispatcher.js";
import { ScriptError } from "../scripting/errors.js";
import { DataError } from "./errors.js";
import {
  assertFilterFieldsReadable,
  assertSortFieldsReadable,
  getUnreadableFieldNames,
} from "./field-acl.js";
import { MAX_LIMIT, parseAndCompileFilter, parseFieldsProjection, parseSort } from "./filter.js";
import { type ListQueryInput, QueryService } from "./query.js";
import type { ModelRuntime, ModelRuntimeCache, RuntimeField } from "./runtime.js";

const MAX_CSV_EXPORT_ROWS = 50_000;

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

export class CsvService {
  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly dataDb?: DbClient,
  ) {}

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
    // Validate query parameters synchronously before opening the HTTP stream.
    if (user && query.filter !== undefined && query.filter !== "") {
      try {
        const parsedJson = JSON.parse(query.filter) as unknown;
        const parsedAst = FilterNodeSchema.safeParse(parsedJson);
        if (parsedAst.success) {
          assertFilterFieldsReadable(user, runtime, parsedAst.data);
        }
      } catch (err) {
        if (err instanceof DataError) {
          throw err;
        }
      }
    }
    if (user) {
      assertSortFieldsReadable(user, runtime, query.sort);
    }
    parseAndCompileFilter(runtime, query.filter, 0);
    parseSort(runtime, query.sort);
    const selectedFields = parseFieldsProjection(runtime, query.fields);
    const unreadable = user ? getUnreadableFieldNames(user, runtime) : new Set<string>();

    const rawColumns: string[] =
      selectedFields !== null && query.fields
        ? query.fields.split(",")
        : runtime.fields.map((f) => f.apiName);
    const columns = rawColumns.filter((col) => !unreadable.has(col));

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
   * Parses, validates, and imports CSV rows inside a single PostgreSQL transaction
   * with per-row SAVEPOINTs so every row receives full validation, defaults, sequences,
   * rules, workflow initial states, hooks, unique/FK checks, and history.
   */
  async importCsv(
    runtime: ModelRuntime,
    companyId: string | null,
    actor: AuthUser,
    csvText: string,
    dryRun: boolean,
    correlationId: string | null,
  ): Promise<CsvImportResult> {
    if (Buffer.byteLength(csvText, "utf8") > MAX_CSV_IMPORT_BYTES) {
      throw new DataError(
        "CSV_TOO_LARGE",
        `CSV payload exceeds maximum allowed size of ${MAX_CSV_IMPORT_BYTES} bytes`,
      );
    }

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

    const headerErrors: CsvImportRowError[] = [];
    const seenHeaders = new Set<string>();
    const headerFields: (RuntimeField | null)[] = [];

    for (const rawHeader of headerRow) {
      const col = rawHeader.trim();
      if (col === "") {
        headerErrors.push({
          row: 1,
          code: "CSV_INVALID",
          message: "CSV header contains an empty column name",
        });
        headerFields.push(null);
        continue;
      }
      if (seenHeaders.has(col)) {
        headerErrors.push({
          row: 1,
          field: col,
          code: "CSV_INVALID",
          message: `Duplicate CSV column "${col}"`,
        });
        headerFields.push(null);
        continue;
      }
      seenHeaders.add(col);
      if (SYSTEM_HEADER_NAMES.has(col)) {
        headerErrors.push({
          row: 1,
          field: col,
          code: "CSV_INVALID",
          message: `System column "${col}" cannot be imported`,
        });
        headerFields.push(null);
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
        headerFields.push(null);
        continue;
      }
      headerFields.push(field);
    }

    if (headerErrors.length > 0) {
      return {
        dryRun,
        totalRows: dataRows.length,
        validRows: 0,
        errorRows: dataRows.length,
        importedCount: 0,
        errors: headerErrors,
      };
    }

    const dispatcher = new ScriptDispatcher(this.db, this.cache, {
      logError: this.logError,
      ...(this.dataDb ? { dataDb: this.dataDb } : {}),
    });

    try {
      return await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: runtime.scope === "company" ? companyId : null,
        },
        async (trx) => {
          let validRows = 0;
          let errorRows = 0;
          const errors: CsvImportRowError[] = [];

          for (let i = 0; i < dataRows.length; i += 1) {
            const row = dataRows[i] ?? [];
            const rowNumber = i + 2;

            if (row.length > headerFields.length) {
              errorRows += 1;
              errors.push({
                row: rowNumber,
                code: "CSV_INVALID",
                message: `Row has ${row.length} columns, expected at most ${headerFields.length}`,
              });
              continue;
            }

            const body: Record<string, unknown> = {};
            for (let colIdx = 0; colIdx < headerFields.length; colIdx += 1) {
              const field = headerFields[colIdx];
              if (!field) continue;
              const rawCell = row[colIdx] ?? "";
              const coerced = coerceCsvCell(field, rawCell);
              if (coerced !== undefined) {
                body[field.apiName] = coerced;
              }
            }

            const spName = `sp_csv_row_${i}`;
            await trx.executeQuery(CompiledQuery.raw(`SAVEPOINT ${spName}`));

            try {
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
              errors,
            });
          }

          return {
            dryRun: false,
            totalRows: dataRows.length,
            validRows,
            errorRows: 0,
            importedCount: validRows,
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
}
