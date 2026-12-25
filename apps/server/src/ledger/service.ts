import { randomUUID } from "node:crypto";
import {
  type AuthUser,
  type DataRecord,
  type FilterNode,
  type ModelLedgerConfig,
  type RecordReversalDto,
  type RecordReversalStatusResponse,
  type ReverseRecordInput,
  ReverseRecordInputSchema,
  checkDoubleEntryBalance,
  isRecordImmutableByLedgerConfig,
  negateDecimalValue,
} from "@erp/shared";
import { DataError } from "../data/errors.js";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import type { ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import { assertValidUuid, RecordService } from "../data/service.js";
import type { DbClient } from "../db/client.js";
import type { DbExecutor } from "../metadata/repository.js";

const LEDGER_LINE_PAGE_LIMIT = 200;

export function extractIsoDateOnly(raw: unknown): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return null;
    }
    const year = String(raw.getFullYear()).padStart(4, "0");
    const month = String(raw.getMonth() + 1).padStart(2, "0");
    const day = String(raw.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (match && match[1]) {
      return match[1];
    }
  }
  return null;
}

export async function getCompanyFiscalLockDate(
  db: DbExecutor,
  companyId: string | null,
): Promise<string | null> {
  if (!companyId) {
    return null;
  }
  const row = await db
    .selectFrom("_sys_companies")
    .select("fiscal_lock_date")
    .where("id", "=", companyId)
    .executeTakeFirst();
  if (!row) {
    return null;
  }
  return extractIsoDateOnly(row.fiscal_lock_date);
}

/**
 * Throws 409 FISCAL_PERIOD_LOCKED when rawDate <= company's fiscal_lock_date.
 */
export async function assertFiscalPeriodOpen(
  db: DbExecutor,
  companyId: string | null,
  rawDate: unknown,
  label = "record date",
): Promise<void> {
  if (!companyId) {
    return;
  }
  const dateOnly = extractIsoDateOnly(rawDate);
  if (!dateOnly) {
    return;
  }
  const lockDate = await getCompanyFiscalLockDate(db, companyId);
  if (lockDate && dateOnly <= lockDate) {
    throw new DataError(
      "FISCAL_PERIOD_LOCKED",
      `Cannot modify record because ${label} (${dateOnly}) is on or before fiscal lock date (${lockDate})`,
    );
  }
}

export async function loadAllO2mLines(
  db: DbExecutor,
  cache: ModelRuntimeCache,
  parentRuntime: ModelRuntime,
  o2mFieldApiName: string,
  parentRecordId: string,
  companyId: string | null,
  user?: AuthUser,
  dataDb?: DbClient,
): Promise<{ childRuntime: ModelRuntime; inverseFieldApiName: string; lines: DataRecord[] }> {
  const o2mField = parentRuntime.fieldsByApiName.get(o2mFieldApiName);
  if (!o2mField || o2mField.type !== "one_to_many" || !o2mField.relation) {
    throw new DataError(
      "VALIDATION_FAILED",
      `Field "${o2mFieldApiName}" is not a valid one_to_many field on "${parentRuntime.appApiName}.${parentRuntime.modelApiName}"`,
    );
  }
  const childRuntime = await cache.getById(db, o2mField.relation.targetModelId);
  if (!childRuntime) {
    throw new DataError("MODEL_NOT_FOUND", "One-to-many target model not found");
  }
  const inverseFieldId = o2mField.relation.inverseFieldId;
  const inverseField = inverseFieldId ? childRuntime.fieldsById.get(inverseFieldId) : undefined;
  if (!inverseField) {
    throw new DataError(
      "VALIDATION_FAILED",
      `Inverse field not found on "${childRuntime.appApiName}.${childRuntime.modelApiName}"`,
    );
  }

  const filter: FilterNode = {
    field: inverseField.apiName,
    op: "eq",
    value: parentRecordId,
  };
  const queryService = new QueryService(db as DbClient, cache, undefined, dataDb);
  const lines: DataRecord[] = [];
  let offset = 0;

  while (true) {
    const page = await queryService.listRecords(
      childRuntime.appApiName,
      childRuntime.modelApiName,
      {
        limit: LEDGER_LINE_PAGE_LIMIT,
        offset,
        filter: JSON.stringify(filter),
      },
      undefined,
      childRuntime,
      companyId,
      user,
    );
    lines.push(...page.data);
    if (page.data.length < LEDGER_LINE_PAGE_LIMIT) {
      break;
    }
    offset += LEDGER_LINE_PAGE_LIMIT;
  }

  return { childRuntime, inverseFieldApiName: inverseField.apiName, lines };
}

export async function assertLedgerBalanceForRecord(
  db: DbExecutor,
  cache: ModelRuntimeCache,
  runtime: ModelRuntime,
  recordId: string,
  config: ModelLedgerConfig,
  companyId: string | null,
  user?: AuthUser,
  dataDb?: DbClient,
): Promise<void> {
  const bc = config.balanceCheck;
  if (!bc) {
    return;
  }
  const { lines } = await loadAllO2mLines(
    db,
    cache,
    runtime,
    bc.o2mField,
    recordId,
    companyId,
    user,
    dataDb,
  );
  const result = checkDoubleEntryBalance(lines, bc.debitField, bc.creditField);
  if (!result.balanced) {
    throw new DataError(
      "UNBALANCED_LEDGER_ENTRY",
      `Entry is unbalanced: total ${bc.debitField} (${result.totalDebit}) != total ${bc.creditField} (${result.totalCredit}), difference ${result.difference}`,
      [
        {
          field: bc.o2mField,
          code: "UNBALANCED_LEDGER_ENTRY",
          message: `debit=${result.totalDebit}, credit=${result.totalCredit}, difference=${result.difference}`,
        },
      ],
    );
  }
}

function toReversalDto(row: {
  id: string;
  app_id: string;
  model_id: string;
  company_id: string | null;
  original_record_id: string;
  reversal_record_id: string;
  reason: string;
  reversal_date: string | Date;
  reversed_by: string | null;
  created_at: Date;
}): RecordReversalDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    companyId: row.company_id,
    originalRecordId: row.original_record_id,
    reversalRecordId: row.reversal_record_id,
    reason: row.reason,
    reversalDate: extractIsoDateOnly(row.reversal_date) ?? "",
    reversedBy: row.reversed_by,
    createdAt: row.created_at.toISOString(),
  };
}

export class LedgerService {
  private readonly recordService: RecordService;
  private readonly permissions: PermissionService;

  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly dataDb?: DbClient,
  ) {
    this.recordService = new RecordService(db, cache, logError, dataDb);
    this.permissions = new PermissionService(db);
  }

  async getReversalStatus(params: {
    app: string;
    model: string;
    recordId: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<RecordReversalStatusResponse> {
    assertValidUuid(params.recordId);
    const runtime = await this.cache.resolveByApiName(this.db, params.app, params.model);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${params.app}.${params.model}" not found`);
    }

    await this.permissions.assertPermission(params.user, runtime.modelId, "read");

    const record = await this.recordService.getRecord(
      params.app,
      params.model,
      params.recordId,
      runtime,
      params.companyId,
    );

    const [reversedByRow, reversalOfRow] = await Promise.all([
      this.db
        .selectFrom("_sys_record_reversals")
        .selectAll()
        .where("model_id", "=", runtime.modelId)
        .where("original_record_id", "=", params.recordId)
        .executeTakeFirst(),
      this.db
        .selectFrom("_sys_record_reversals")
        .selectAll()
        .where("model_id", "=", runtime.modelId)
        .where("reversal_record_id", "=", params.recordId)
        .executeTakeFirst(),
    ]);

    return {
      isImmutable: isRecordImmutableByLedgerConfig(runtime.ledgerConfig, record),
      reversedBy: reversedByRow ? toReversalDto(reversedByRow) : null,
      reversalOf: reversalOfRow ? toReversalDto(reversalOfRow) : null,
    };
  }

  async reverseRecord(params: {
    app: string;
    model: string;
    recordId: string;
    input: ReverseRecordInput | unknown;
    companyId: string | null;
    user: AuthUser;
  }): Promise<{ reversalRecord: DataRecord; reversal: RecordReversalDto }> {
    assertValidUuid(params.recordId);
    const parsedInput = ReverseRecordInputSchema.parse(params.input ?? {});

    const runtime = await this.cache.resolveByApiName(this.db, params.app, params.model);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${params.app}.${params.model}" not found`);
    }

    await this.permissions.assertPermission(params.user, runtime.modelId, "read");
    await this.permissions.assertPermission(params.user, runtime.modelId, "create");

    if (runtime.scope === "company" && !params.companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to reverse records in this model",
      );
    }

    const original = await this.recordService.getRecord(
      params.app,
      params.model,
      params.recordId,
      runtime,
      params.companyId,
    );

    const config = runtime.ledgerConfig;
    if (!config || !isRecordImmutableByLedgerConfig(config, original)) {
      throw new DataError("RECORD_NOT_IMMUTABLE", "Only immutable ledger records can be reversed");
    }

    const existingReversal = await this.db
      .selectFrom("_sys_record_reversals")
      .select("id")
      .where("model_id", "=", runtime.modelId)
      .where("original_record_id", "=", params.recordId)
      .executeTakeFirst();
    if (existingReversal) {
      throw new DataError("ALREADY_REVERSED", "This record has already been reversed");
    }

    const reversalDate = parsedInput.reversalDate ?? new Date().toISOString().slice(0, 10);
    await assertFiscalPeriodOpen(
      this.db,
      runtime.scope === "company" ? params.companyId : null,
      reversalDate,
      "reversal date",
    );

    const negateSet = new Set(config.negateFields);
    const headerPayload: Record<string, unknown> = {};
    for (const field of runtime.fields) {
      if (field.type === "one_to_many" || field.type === "many_to_many") {
        continue;
      }
      if (field.apiName === config.dateField) {
        headerPayload[field.apiName] = reversalDate;
        continue;
      }
      // For workflow fields, omit so RecordService sets initialState cleanly on create.
      if (runtime.workflows.some((wf) => wf.fieldApiName === field.apiName)) {
        continue;
      }
      // Skip auto-sequence fields so the reversal gets its own sequence number.
      if (field.type === "text" && typeof field.config.sequenceId === "string") {
        continue;
      }
      // Skip unique fields unless explicitly negated, to avoid colliding with the original.
      if (field.unique && !negateSet.has(field.apiName)) {
        continue;
      }
      const rawVal = original[field.apiName];
      if (rawVal === undefined) {
        continue;
      }
      if (negateSet.has(field.apiName)) {
        if (typeof rawVal === "string" || typeof rawVal === "number" || rawVal === null) {
          headerPayload[field.apiName] = negateDecimalValue(rawVal);
        } else {
          headerPayload[field.apiName] = rawVal;
        }
      } else {
        headerPayload[field.apiName] = rawVal;
      }
    }

    // Create reversal header record through RecordService.
    const reversalRecord = await this.recordService.createRecord(
      params.app,
      params.model,
      headerPayload,
      params.user.id,
      runtime,
      params.companyId,
      { userId: params.user.id },
      params.user,
    );

    // Clone O2M lines if configured.
    if (config.lineO2mField) {
      const { childRuntime, inverseFieldApiName, lines } = await loadAllO2mLines(
        this.db,
        this.cache,
        runtime,
        config.lineO2mField,
        params.recordId,
        params.companyId,
        params.user,
        this.dataDb,
      );
      const lineNegateSet = new Set(config.lineNegateFields);

      for (const line of lines) {
        const linePayload: Record<string, unknown> = {};
        for (const field of childRuntime.fields) {
          if (field.type === "one_to_many" || field.type === "many_to_many") {
            continue;
          }
          if (field.apiName === inverseFieldApiName) {
            linePayload[field.apiName] = reversalRecord.id;
            continue;
          }
          if (childRuntime.workflows.some((wf) => wf.fieldApiName === field.apiName)) {
            continue;
          }
          if (field.type === "text" && typeof field.config.sequenceId === "string") {
            continue;
          }
          if (field.unique) {
            continue;
          }
          const rawVal = line[field.apiName];
          if (rawVal === undefined) {
            continue;
          }
          if (lineNegateSet.has(field.apiName)) {
            if (typeof rawVal === "string" || typeof rawVal === "number" || rawVal === null) {
              linePayload[field.apiName] = negateDecimalValue(rawVal);
            } else {
              linePayload[field.apiName] = rawVal;
            }
          } else {
            linePayload[field.apiName] = rawVal;
          }
        }

        // Apply swap pairs after copying/negating so swaps exchange final field values cleanly.
        for (const pair of config.lineSwapPairs) {
          const valA = line[pair.fieldA];
          const valB = line[pair.fieldB];
          if (valB !== undefined) {
            linePayload[pair.fieldA] = lineNegateSet.has(pair.fieldA)
              ? negateDecimalValue(valB as string | number | null | undefined)
              : valB;
          }
          if (valA !== undefined) {
            linePayload[pair.fieldB] = lineNegateSet.has(pair.fieldB)
              ? negateDecimalValue(valA as string | number | null | undefined)
              : valA;
          }
        }

        await this.recordService.createRecord(
          childRuntime.appApiName,
          childRuntime.modelApiName,
          linePayload,
          params.user.id,
          childRuntime,
          params.companyId,
          { userId: params.user.id },
          params.user,
        );
      }
    }

    const reason = parsedInput.reason ?? "";
    const reversalId = randomUUID();
    const inserted = await this.db
      .insertInto("_sys_record_reversals")
      .values({
        id: reversalId,
        app_id: runtime.appId,
        model_id: runtime.modelId,
        company_id: runtime.scope === "company" ? params.companyId : null,
        original_record_id: params.recordId,
        reversal_record_id: reversalRecord.id,
        reason,
        reversal_date: reversalDate,
        reversed_by: params.user.id ?? null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    const chatterCompanyId = runtime.scope === "company" ? params.companyId : null;
    const reasonSuffix = reason ? ` — Reason: ${reason}` : "";
    await this.db
      .insertInto("_sys_chatter_messages")
      .values([
        {
          id: randomUUID(),
          app_id: runtime.appId,
          model_id: runtime.modelId,
          record_id: params.recordId,
          company_id: chatterCompanyId,
          author_id: params.user.id ?? null,
          body: `Reversed on ${reversalDate} by reversal record ${reversalRecord.id}${reasonSuffix}`,
          mentions: JSON.stringify([]),
          message_kind: "system",
        },
        {
          id: randomUUID(),
          app_id: runtime.appId,
          model_id: runtime.modelId,
          record_id: reversalRecord.id,
          company_id: chatterCompanyId,
          author_id: params.user.id ?? null,
          body: `Reversal of record ${params.recordId} on ${reversalDate}${reasonSuffix}`,
          mentions: JSON.stringify([]),
          message_kind: "system",
        },
      ])
      .execute();

    return {
      reversalRecord,
      reversal: toReversalDto(inserted),
    };
  }
}
