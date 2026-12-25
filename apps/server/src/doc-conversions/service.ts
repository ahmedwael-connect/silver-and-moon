import { randomUUID } from "node:crypto";
import {
  type AuthUser,
  type DataRecord,
  type DocConversionDto,
  type DocConversionPreviewLine,
  type DocConversionPreviewResponse,
  type DocFieldMapping,
  type DocLineMapping,
  type DocLinkSummary,
  type ExecuteDocConversionResponse,
  type RecordDocLinksResponse,
  CreateDocConversionInputSchema,
  Decimal,
  ExecuteDocConversionInputSchema,
  UpdateDocConversionInputSchema,
  computeLineRemainingQty,
} from "@erp/shared";
import { sql, type Updateable } from "kysely";
import { DataError } from "../data/errors.js";
import { PermissionService } from "../data/permissions.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import { assertValidUuid, RecordService } from "../data/service.js";
import type { DbClient, SysDocConversionsTable } from "../db/client.js";
import { loadAllO2mLines } from "../ledger/service.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { DocConversionError } from "./errors.js";

interface DocConversionJoinedRow {
  id: string;
  app_id: string;
  app_api_name: string;
  source_model_id: string;
  source_model_api_name: string;
  target_model_id: string;
  target_model_api_name: string;
  name: string;
  label: string;
  state_field: string | null;
  allowed_states: string[];
  header_mappings: DocFieldMapping[];
  line_mapping: DocLineMapping | null;
  allow_partial: boolean;
  allow_multiple: boolean;
  package_managed: boolean;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}

function toDto(row: DocConversionJoinedRow): DocConversionDto {
  return {
    id: row.id,
    appId: row.app_id,
    appApiName: row.app_api_name,
    sourceModelId: row.source_model_id,
    sourceModelApiName: row.source_model_api_name,
    targetModelId: row.target_model_id,
    targetModelApiName: row.target_model_api_name,
    name: row.name,
    label: row.label,
    stateField: row.state_field,
    allowedStates: Array.isArray(row.allowed_states) ? row.allowed_states : [],
    headerMappings: Array.isArray(row.header_mappings) ? row.header_mappings : [],
    lineMapping: row.line_mapping ?? null,
    allowPartial: row.allow_partial,
    allowMultiple: row.allow_multiple,
    packageManaged: row.package_managed,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

function applyFieldMappings(
  source: DataRecord,
  mappings: readonly DocFieldMapping[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const mapping of mappings) {
    if (mapping.sourceField && mapping.sourceField in source) {
      out[mapping.targetField] = source[mapping.sourceField];
    } else if (mapping.staticValue !== undefined) {
      out[mapping.targetField] = mapping.staticValue;
    } else if (mapping.sourceField) {
      out[mapping.targetField] = null;
    }
  }
  return out;
}

function parseQtyDecimal(raw: unknown): Decimal {
  if (raw === null || raw === undefined || raw === "") {
    return new Decimal(0);
  }
  if (raw instanceof Decimal) {
    return raw;
  }
  if (typeof raw === "number" || typeof raw === "string" || typeof raw === "bigint") {
    return new Decimal(raw);
  }
  throw new DocConversionError(
    "INVALID_CONVERSION_INPUT",
    `Invalid quantity value: ${String(raw)}`,
  );
}

function isPgUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === "23505";
}

export class DocConversionService {
  private readonly recordService: RecordService;
  private readonly permissionService: PermissionService;

  constructor(
    private readonly db: DbClient,
    private readonly runtimeCache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly dataDb?: DbClient,
  ) {
    this.recordService = new RecordService(db, runtimeCache, logError, dataDb);
    this.permissionService = new PermissionService(db);
  }

  private async queryJoinedRules(where: {
    id?: string;
    appId?: string;
    sourceModelId?: string;
    name?: string;
    enabledOnly?: boolean;
  }): Promise<DocConversionJoinedRow[]> {
    let q = this.db
      .selectFrom("_sys_doc_conversions as dc")
      .innerJoin("_sys_apps as a", "a.id", "dc.app_id")
      .innerJoin("_sys_models as sm", "sm.id", "dc.source_model_id")
      .innerJoin("_sys_models as tm", "tm.id", "dc.target_model_id")
      .select([
        "dc.id",
        "dc.app_id",
        "a.api_name as app_api_name",
        "dc.source_model_id",
        "sm.api_name as source_model_api_name",
        "dc.target_model_id",
        "tm.api_name as target_model_api_name",
        "dc.name",
        "dc.label",
        "dc.state_field",
        "dc.allowed_states",
        "dc.header_mappings",
        "dc.line_mapping",
        "dc.allow_partial",
        "dc.allow_multiple",
        "dc.package_managed",
        "dc.enabled",
        "dc.revision",
        "dc.created_by",
        "dc.updated_by",
        "dc.created_at",
        "dc.updated_at",
      ]);

    if (where.id) q = q.where("dc.id", "=", where.id);
    if (where.appId) q = q.where("dc.app_id", "=", where.appId);
    if (where.sourceModelId) q = q.where("dc.source_model_id", "=", where.sourceModelId);
    if (where.name) q = q.where("dc.name", "=", where.name);
    if (where.enabledOnly) q = q.where("dc.enabled", "=", true);

    return q.orderBy("dc.created_at", "asc").orderBy("dc.name", "asc").execute();
  }

  async listRules(filter?: {
    appId?: string;
    sourceModelId?: string;
  }): Promise<DocConversionDto[]> {
    const rows = await this.queryJoinedRules({
      ...(filter?.appId ? { appId: filter.appId } : {}),
      ...(filter?.sourceModelId ? { sourceModelId: filter.sourceModelId } : {}),
    });
    return rows.map(toDto);
  }

  async getRule(conversionId: string): Promise<DocConversionDto> {
    const rows = await this.queryJoinedRules({ id: conversionId });
    const row = rows[0];
    if (!row) {
      throw new DocConversionError(
        "DOC_CONVERSION_NOT_FOUND",
        `Document conversion "${conversionId}" not found`,
      );
    }
    return toDto(row);
  }

  async createRule(rawInput: unknown, actorId: string | null): Promise<DocConversionDto> {
    const parsed = CreateDocConversionInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DocConversionError(
        "INVALID_CONVERSION_INPUT",
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    const input = parsed.data;

    const [sourceModel, targetModel] = await Promise.all([
      this.db
        .selectFrom("_sys_models")
        .select(["id", "app_id"])
        .where("id", "=", input.sourceModelId)
        .executeTakeFirst(),
      this.db
        .selectFrom("_sys_models")
        .select(["id", "app_id"])
        .where("id", "=", input.targetModelId)
        .executeTakeFirst(),
    ]);

    if (!sourceModel) {
      throw new DocConversionError(
        "INVALID_CONVERSION_INPUT",
        `Source model "${input.sourceModelId}" not found`,
      );
    }
    if (!targetModel) {
      throw new DocConversionError(
        "INVALID_CONVERSION_INPUT",
        `Target model "${input.targetModelId}" not found`,
      );
    }

    const id = randomUUID();
    try {
      await this.db
        .insertInto("_sys_doc_conversions")
        .values({
          id,
          app_id: sourceModel.app_id,
          source_model_id: input.sourceModelId,
          target_model_id: input.targetModelId,
          name: input.name,
          label: input.label,
          state_field: input.stateField ?? null,
          allowed_states: sql`${JSON.stringify(input.allowedStates)}::jsonb`,
          header_mappings: sql`${JSON.stringify(input.headerMappings)}::jsonb`,
          line_mapping:
            input.lineMapping !== undefined && input.lineMapping !== null
              ? (sql`${JSON.stringify(input.lineMapping)}::jsonb` as unknown as DocLineMapping)
              : null,
          allow_partial: input.allowPartial,
          allow_multiple: input.allowMultiple,
          package_managed: false,
          enabled: input.enabled,
          revision: 1,
          created_by: actorId,
          updated_by: actorId,
        })
        .execute();
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new DocConversionError(
          "DOC_CONVERSION_NAME_TAKEN",
          `A conversion rule named "${input.name}" already exists on this source model`,
        );
      }
      throw err;
    }

    return this.getRule(id);
  }

  async updateRule(
    conversionId: string,
    rawInput: unknown,
    actorId: string | null,
  ): Promise<DocConversionDto> {
    const parsed = UpdateDocConversionInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DocConversionError(
        "INVALID_CONVERSION_INPUT",
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    const input = parsed.data;

    const existing = await this.db
      .selectFrom("_sys_doc_conversions")
      .select(["id", "package_managed", "revision"])
      .where("id", "=", conversionId)
      .executeTakeFirst();
    if (!existing) {
      throw new DocConversionError(
        "DOC_CONVERSION_NOT_FOUND",
        `Document conversion "${conversionId}" not found`,
      );
    }

    assertPackageItemUnlocked(existing.package_managed, "doc_conversion");

    if (input.expectedRevision !== undefined && existing.revision !== input.expectedRevision) {
      throw new DocConversionError(
        "RECORD_CHANGED",
        `Document conversion "${conversionId}" was modified concurrently (expected revision ${input.expectedRevision}, found ${existing.revision})`,
      );
    }

    if (input.targetModelId !== undefined) {
      const targetModel = await this.db
        .selectFrom("_sys_models")
        .select("id")
        .where("id", "=", input.targetModelId)
        .executeTakeFirst();
      if (!targetModel) {
        throw new DocConversionError(
          "INVALID_CONVERSION_INPUT",
          `Target model "${input.targetModelId}" not found`,
        );
      }
    }

    const patch: Updateable<SysDocConversionsTable> = {
      revision: existing.revision + 1,
      updated_by: actorId,
      updated_at: new Date(),
    };
    if (input.targetModelId !== undefined) patch.target_model_id = input.targetModelId;
    if (input.label !== undefined) patch.label = input.label;
    if (input.stateField !== undefined) patch.state_field = input.stateField;
    if (input.allowedStates !== undefined) {
      patch.allowed_states =
        sql`${JSON.stringify(input.allowedStates)}::jsonb` as unknown as string[];
    }
    if (input.headerMappings !== undefined) {
      patch.header_mappings =
        sql`${JSON.stringify(input.headerMappings)}::jsonb` as unknown as DocFieldMapping[];
    }
    if (input.lineMapping !== undefined) {
      patch.line_mapping =
        input.lineMapping !== null
          ? (sql`${JSON.stringify(input.lineMapping)}::jsonb` as unknown as DocLineMapping)
          : null;
    }
    if (input.allowPartial !== undefined) patch.allow_partial = input.allowPartial;
    if (input.allowMultiple !== undefined) patch.allow_multiple = input.allowMultiple;
    if (input.enabled !== undefined) patch.enabled = input.enabled;

    let updateQuery = this.db
      .updateTable("_sys_doc_conversions")
      .set(patch)
      .where("id", "=", conversionId);
    if (input.expectedRevision !== undefined) {
      updateQuery = updateQuery.where("revision", "=", input.expectedRevision);
    }
    const updatedRow = await updateQuery.returning("id").executeTakeFirst();
    if (!updatedRow) {
      throw new DocConversionError(
        "RECORD_CHANGED",
        `Document conversion "${conversionId}" was modified concurrently (expected revision ${input.expectedRevision ?? existing.revision})`,
      );
    }

    return this.getRule(conversionId);
  }

  async deleteRule(conversionId: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_doc_conversions")
      .select(["id", "package_managed"])
      .where("id", "=", conversionId)
      .executeTakeFirst();
    if (!existing) {
      throw new DocConversionError(
        "DOC_CONVERSION_NOT_FOUND",
        `Document conversion "${conversionId}" not found`,
      );
    }

    assertPackageItemUnlocked(existing.package_managed, "doc_conversion");

    await this.db.deleteFrom("_sys_doc_conversions").where("id", "=", conversionId).execute();
  }

  async listEnabledRulesForModel(
    app: string,
    model: string,
    user: AuthUser,
  ): Promise<DocConversionDto[]> {
    const sourceRuntime = await this.runtimeCache.resolveByApiName(this.db, app, model);
    if (!sourceRuntime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${app}.${model}" not found`);
    }
    await this.permissionService.assertPermission(user, sourceRuntime.modelId, "read");

    const rows = await this.queryJoinedRules({
      sourceModelId: sourceRuntime.modelId,
      enabledOnly: true,
    });
    return rows.map(toDto);
  }

  private assertStateAllowed(rule: DocConversionJoinedRow, sourceRecord: DataRecord): void {
    const allowedStates = Array.isArray(rule.allowed_states) ? rule.allowed_states : [];
    if (!rule.state_field || allowedStates.length === 0) {
      return;
    }
    const currentState = sourceRecord[rule.state_field];
    const currentStateStr =
      typeof currentState === "string" ? currentState : String(currentState ?? "");
    if (!allowedStates.includes(currentStateStr)) {
      throw new DocConversionError(
        "INVALID_CONVERSION_STATE",
        `Record state "${currentStateStr}" is not allowed for conversion "${rule.name}" (allowed: ${allowedStates.join(", ")})`,
      );
    }
  }

  private async countExistingLinks(
    conversionId: string,
    sourceModelId: string,
    sourceRecordId: string,
    companyId: string | null,
    isCompanyScoped: boolean,
    executor: DbClient = this.db,
  ): Promise<number> {
    let q = executor
      .selectFrom("_sys_doc_links")
      .select(sql<string>`count(*)::text`.as("cnt"))
      .where("conversion_id", "=", conversionId)
      .where("source_model_id", "=", sourceModelId)
      .where("source_record_id", "=", sourceRecordId);

    if (isCompanyScoped && companyId) {
      q = q.where("company_id", "=", companyId);
    }
    const row = await q.executeTakeFirst();
    return Number.parseInt(row?.cnt ?? "0", 10);
  }

  private async loadConvertedQtyByLine(
    conversionId: string,
    sourceLineIds: readonly string[],
    companyId: string | null,
    isCompanyScoped: boolean,
    executor: DbClient = this.db,
  ): Promise<Map<string, Decimal>> {
    const map = new Map<string, Decimal>();
    if (sourceLineIds.length === 0) {
      return map;
    }

    let q = executor
      .selectFrom("_sys_doc_line_links")
      .select(["source_line_id", "converted_qty"])
      .where("conversion_id", "=", conversionId)
      .where("source_line_id", "in", [...sourceLineIds]);

    if (isCompanyScoped && companyId) {
      q = q.where("company_id", "=", companyId);
    }
    const rows = await q.execute();
    for (const row of rows) {
      const prev = map.get(row.source_line_id) ?? new Decimal(0);
      map.set(row.source_line_id, prev.add(new Decimal(row.converted_qty)));
    }
    return map;
  }

  async previewConversion(params: {
    app: string;
    model: string;
    recordId: string;
    ruleName: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<DocConversionPreviewResponse> {
    assertValidUuid(params.recordId);
    const sourceRuntime = await this.runtimeCache.resolveByApiName(
      this.db,
      params.app,
      params.model,
    );
    if (!sourceRuntime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${params.app}.${params.model}" not found`);
    }
    await this.permissionService.assertPermission(params.user, sourceRuntime.modelId, "read");

    const rules = await this.queryJoinedRules({
      sourceModelId: sourceRuntime.modelId,
      name: params.ruleName,
      enabledOnly: true,
    });
    const rule = rules[0];
    if (!rule) {
      throw new DocConversionError(
        "DOC_CONVERSION_NOT_FOUND",
        `Conversion rule "${params.ruleName}" not found on "${params.app}.${params.model}"`,
      );
    }

    const targetRuntime = await this.runtimeCache.getById(this.db, rule.target_model_id);
    if (!targetRuntime) {
      throw new DataError("MODEL_NOT_FOUND", `Target model "${rule.target_model_id}" not found`);
    }
    await this.permissionService.assertPermission(params.user, targetRuntime.modelId, "create");

    const sourceRecord = await this.recordService.getRecord(
      params.app,
      params.model,
      params.recordId,
      sourceRuntime,
      params.companyId,
    );

    this.assertStateAllowed(rule, sourceRecord);

    const linkCompanyId =
      sourceRuntime.scope === "company" || targetRuntime.scope === "company"
        ? params.companyId
        : null;
    const isCompanyScoped = linkCompanyId !== null;
    const existingLinkCount = await this.countExistingLinks(
      rule.id,
      sourceRuntime.modelId,
      params.recordId,
      linkCompanyId,
      isCompanyScoped,
    );

    const headerMappings = Array.isArray(rule.header_mappings) ? rule.header_mappings : [];
    const headerValues = applyFieldMappings(sourceRecord, headerMappings);

    const previewLines: DocConversionPreviewLine[] = [];
    if (rule.line_mapping) {
      const lm = rule.line_mapping;
      const { lines: sourceLines } = await loadAllO2mLines(
        this.db,
        this.runtimeCache,
        sourceRuntime,
        lm.sourceO2mField,
        params.recordId,
        params.companyId,
        params.user,
        this.dataDb,
      );
      const sourceLineIds = sourceLines.map((l) => l.id);
      const convertedMap = await this.loadConvertedQtyByLine(
        rule.id,
        sourceLineIds,
        linkCompanyId,
        isCompanyScoped,
      );

      for (const line of sourceLines) {
        const originalQty = lm.sourceQtyField
          ? parseQtyDecimal(line[lm.sourceQtyField])
          : new Decimal(1);
        const alreadyConverted = convertedMap.get(line.id) ?? new Decimal(0);
        const { remainingQty, isFullyConverted } = computeLineRemainingQty(
          originalQty,
          alreadyConverted,
        );
        const data = applyFieldMappings(line, lm.fieldMappings);
        if (lm.targetQtyField) {
          data[lm.targetQtyField] = remainingQty;
        }
        previewLines.push({
          sourceLineId: line.id,
          originalQty: originalQty.toString(),
          alreadyConvertedQty: alreadyConverted.toString(),
          remainingQty,
          isFullyConverted,
          data,
        });
      }
    }

    return {
      rule: {
        id: rule.id,
        name: rule.name,
        label: rule.label,
        sourceModelApiName: rule.source_model_api_name,
        targetModelApiName: rule.target_model_api_name,
        allowPartial: rule.allow_partial,
        allowMultiple: rule.allow_multiple,
      },
      sourceRecordId: params.recordId,
      headerValues,
      lines: previewLines,
      existingLinkCount,
    };
  }

  async executeConversion(params: {
    app: string;
    model: string;
    recordId: string;
    ruleName: string;
    input: unknown;
    companyId: string | null;
    user: AuthUser;
  }): Promise<ExecuteDocConversionResponse> {
    assertValidUuid(params.recordId);
    const parsedInput = ExecuteDocConversionInputSchema.safeParse(params.input ?? {});
    if (!parsedInput.success) {
      throw new DocConversionError(
        "INVALID_CONVERSION_INPUT",
        parsedInput.error.issues.map((i) => i.message).join("; "),
      );
    }
    const input = parsedInput.data;

    const sourceRuntime = await this.runtimeCache.resolveByApiName(
      this.db,
      params.app,
      params.model,
    );
    if (!sourceRuntime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${params.app}.${params.model}" not found`);
    }
    await this.permissionService.assertPermission(params.user, sourceRuntime.modelId, "read");

    const rules = await this.queryJoinedRules({
      sourceModelId: sourceRuntime.modelId,
      name: params.ruleName,
      enabledOnly: true,
    });
    const rule = rules[0];
    if (!rule) {
      throw new DocConversionError(
        "DOC_CONVERSION_NOT_FOUND",
        `Conversion rule "${params.ruleName}" not found on "${params.app}.${params.model}"`,
      );
    }

    const targetRuntime = await this.runtimeCache.getById(this.db, rule.target_model_id);
    if (!targetRuntime) {
      throw new DataError("MODEL_NOT_FOUND", `Target model "${rule.target_model_id}" not found`);
    }
    await this.permissionService.assertPermission(params.user, targetRuntime.modelId, "create");

    const sourceRecord = await this.recordService.getRecord(
      params.app,
      params.model,
      params.recordId,
      sourceRuntime,
      params.companyId,
    );

    this.assertStateAllowed(rule, sourceRecord);

    const linkCompanyId =
      sourceRuntime.scope === "company" || targetRuntime.scope === "company"
        ? params.companyId
        : null;
    const isCompanyScoped = linkCompanyId !== null;

    // Validate duplicate sourceLineId eagerly before entering the transaction.
    if (input.lines && input.lines.length > 0) {
      const seenSourceLineIds = new Set<string>();
      for (const reqLine of input.lines) {
        if (seenSourceLineIds.has(reqLine.sourceLineId)) {
          throw new DocConversionError(
            "INVALID_CONVERSION_INPUT",
            `Duplicate sourceLineId "${reqLine.sourceLineId}" in conversion request`,
          );
        }
        seenSourceLineIds.add(reqLine.sourceLineId);
      }
    }

    const lm = rule.line_mapping;
    let targetLineRuntime: Awaited<ReturnType<ModelRuntimeCache["getById"]>> | null = null;
    let targetInverseFieldApiName: string | null = null;

    if (lm) {
      const targetO2mField = targetRuntime.fieldsByApiName.get(lm.targetO2mField);
      if (!targetO2mField || targetO2mField.type !== "one_to_many" || !targetO2mField.relation) {
        throw new DocConversionError(
          "INVALID_CONVERSION_INPUT",
          `Target field "${lm.targetO2mField}" is not a valid one_to_many field on "${targetRuntime.appApiName}.${targetRuntime.modelApiName}"`,
        );
      }
      targetLineRuntime = await this.runtimeCache.getById(
        this.db,
        targetO2mField.relation.targetModelId,
      );
      if (!targetLineRuntime) {
        throw new DocConversionError(
          "INVALID_CONVERSION_INPUT",
          `Target line model "${targetO2mField.relation.targetModelId}" not found`,
        );
      }
      const inverseFieldId = targetO2mField.relation.inverseFieldId;
      const inverseField = inverseFieldId
        ? targetLineRuntime.fieldsById.get(inverseFieldId)
        : undefined;
      if (!inverseField) {
        throw new DocConversionError(
          "INVALID_CONVERSION_INPUT",
          `Inverse field not found on target line model "${targetLineRuntime.modelApiName}"`,
        );
      }
      targetInverseFieldApiName = inverseField.apiName;
    }

    const runInTx = <T>(fn: (tx: DbClient) => Promise<T>): Promise<T> =>
      this.db.isTransaction
        ? fn(this.db)
        : this.db.transaction().execute((trx) => fn(trx as unknown as DbClient));

    return runInTx(async (tx) => {
      // Serialize concurrent conversions for the same (rule, source record, company scope).
      const lockKey = `doc_conv:${rule.id}:${params.recordId}:${linkCompanyId ?? "global"}`;
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`.execute(tx);

      const existingLinkCount = await this.countExistingLinks(
        rule.id,
        sourceRuntime.modelId,
        params.recordId,
        linkCompanyId,
        isCompanyScoped,
        tx,
      );
      if (!rule.allow_multiple && existingLinkCount > 0) {
        throw new DocConversionError(
          "CONVERSION_ALREADY_COMPLETED",
          `Conversion "${rule.name}" does not allow multiple conversions for record "${params.recordId}"`,
        );
      }

      interface PreparedLine {
        sourceLineId: string;
        qty: Decimal;
        payload: Record<string, unknown>;
      }
      const preparedLines: PreparedLine[] = [];

      if (lm) {
        const { lines: sourceLines } = await loadAllO2mLines(
          tx,
          this.runtimeCache,
          sourceRuntime,
          lm.sourceO2mField,
          params.recordId,
          params.companyId,
          params.user,
        );
        const sourceLineById = new Map<string, DataRecord>(sourceLines.map((l) => [l.id, l]));
        const convertedMap = await this.loadConvertedQtyByLine(
          rule.id,
          sourceLines.map((l) => l.id),
          linkCompanyId,
          isCompanyScoped,
          tx,
        );

        if (input.lines && input.lines.length > 0) {
          for (const reqLine of input.lines) {
            const sourceLine = sourceLineById.get(reqLine.sourceLineId);
            if (!sourceLine) {
              throw new DocConversionError(
                "INVALID_CONVERSION_INPUT",
                `Source line "${reqLine.sourceLineId}" does not belong to record "${params.recordId}"`,
              );
            }
            const originalQty = lm.sourceQtyField
              ? parseQtyDecimal(sourceLine[lm.sourceQtyField])
              : new Decimal(1);
            const alreadyConverted = convertedMap.get(sourceLine.id) ?? new Decimal(0);
            const { remainingQty } = computeLineRemainingQty(originalQty, alreadyConverted);
            const remainingDec = new Decimal(remainingQty);
            const requestedDec = new Decimal(reqLine.qty);

            if (requestedDec.gt(remainingDec)) {
              throw new DocConversionError(
                "OVER_CONVERSION_NOT_ALLOWED",
                `Requested qty ${requestedDec.toString()} exceeds remaining qty ${remainingDec.toString()} for line "${sourceLine.id}"`,
              );
            }
            if (!rule.allow_partial && requestedDec.lt(remainingDec)) {
              throw new DocConversionError(
                "INVALID_CONVERSION_INPUT",
                `Partial conversion is not allowed for rule "${rule.name}" (requested ${requestedDec.toString()}, remaining ${remainingDec.toString()})`,
              );
            }

            const mapped = applyFieldMappings(sourceLine, lm.fieldMappings);
            if (lm.targetQtyField) {
              mapped[lm.targetQtyField] = requestedDec.toString();
            }
            preparedLines.push({
              sourceLineId: sourceLine.id,
              qty: requestedDec,
              payload: { ...mapped, ...(reqLine.overrides ?? {}) },
            });
          }
        } else {
          for (const sourceLine of sourceLines) {
            const originalQty = lm.sourceQtyField
              ? parseQtyDecimal(sourceLine[lm.sourceQtyField])
              : new Decimal(1);
            const alreadyConverted = convertedMap.get(sourceLine.id) ?? new Decimal(0);
            const { remainingQty, isFullyConverted } = computeLineRemainingQty(
              originalQty,
              alreadyConverted,
            );
            if (isFullyConverted) continue;
            const remainingDec = new Decimal(remainingQty);
            const mapped = applyFieldMappings(sourceLine, lm.fieldMappings);
            if (lm.targetQtyField) {
              mapped[lm.targetQtyField] = remainingDec.toString();
            }
            preparedLines.push({
              sourceLineId: sourceLine.id,
              qty: remainingDec,
              payload: mapped,
            });
          }
          if (sourceLines.length > 0 && preparedLines.length === 0) {
            throw new DocConversionError(
              "CONVERSION_ALREADY_COMPLETED",
              `All lines of record "${params.recordId}" have already been fully converted by "${rule.name}"`,
            );
          }
        }
      }

      const headerMappings = Array.isArray(rule.header_mappings) ? rule.header_mappings : [];
      const headerPayload: Record<string, unknown> = {
        ...applyFieldMappings(sourceRecord, headerMappings),
        ...(input.overrides ?? {}),
      };

      // Use tx-bound RecordService so header, lines, links, and chatter commit or roll back atomically.
      const txRecordService = new RecordService(tx, this.runtimeCache, this.logError);

      const targetRecord = await txRecordService.createRecord(
        targetRuntime.appApiName,
        targetRuntime.modelApiName,
        headerPayload,
        params.user.id,
        targetRuntime,
        params.companyId,
        { userId: params.user.id },
        params.user,
      );

      const createdLinePairs: Array<{ sourceLineId: string; targetLineId: string; qty: Decimal }> =
        [];
      if (targetLineRuntime && targetInverseFieldApiName) {
        for (const pl of preparedLines) {
          const createdLine = await txRecordService.createRecord(
            targetLineRuntime.appApiName,
            targetLineRuntime.modelApiName,
            { ...pl.payload, [targetInverseFieldApiName]: targetRecord.id },
            params.user.id,
            targetLineRuntime,
            params.companyId,
            { userId: params.user.id },
            params.user,
          );
          createdLinePairs.push({
            sourceLineId: pl.sourceLineId,
            targetLineId: createdLine.id,
            qty: pl.qty,
          });
        }
      }

      const docLinkId = randomUUID();

      await tx
        .insertInto("_sys_doc_links")
        .values({
          id: docLinkId,
          conversion_id: rule.id,
          conversion_name: rule.name,
          conversion_label: rule.label,
          company_id: linkCompanyId,
          source_model_id: sourceRuntime.modelId,
          source_record_id: params.recordId,
          target_model_id: targetRuntime.modelId,
          target_record_id: targetRecord.id,
          created_by: params.user.id ?? null,
        })
        .execute();

      if (createdLinePairs.length > 0) {
        await tx
          .insertInto("_sys_doc_line_links")
          .values(
            createdLinePairs.map((pair) => ({
              id: randomUUID(),
              doc_link_id: docLinkId,
              conversion_id: rule.id,
              company_id: linkCompanyId,
              source_line_id: pair.sourceLineId,
              target_line_id: pair.targetLineId,
              converted_qty: pair.qty.toString(),
            })),
          )
          .execute();
      }

      await tx
        .insertInto("_sys_chatter_messages")
        .values([
          {
            id: randomUUID(),
            app_id: sourceRuntime.appId,
            model_id: sourceRuntime.modelId,
            record_id: params.recordId,
            company_id: sourceRuntime.scope === "company" ? params.companyId : null,
            author_id: params.user.id ?? null,
            body: `Converted via "${rule.label}" to ${targetRuntime.appApiName}.${targetRuntime.modelApiName} (${targetRecord.id})`,
            mentions: JSON.stringify([]),
            message_kind: "system",
          },
          {
            id: randomUUID(),
            app_id: targetRuntime.appId,
            model_id: targetRuntime.modelId,
            record_id: targetRecord.id,
            company_id: targetRuntime.scope === "company" ? params.companyId : null,
            author_id: params.user.id ?? null,
            body: `Created via "${rule.label}" from ${sourceRuntime.appApiName}.${sourceRuntime.modelApiName} (${params.recordId})`,
            mentions: JSON.stringify([]),
            message_kind: "system",
          },
        ])
        .execute();

      return {
        docLinkId,
        conversionId: rule.id,
        conversionName: rule.name,
        conversionLabel: rule.label,
        sourceAppApiName: sourceRuntime.appApiName,
        sourceModelApiName: sourceRuntime.modelApiName,
        sourceRecordId: params.recordId,
        targetAppApiName: targetRuntime.appApiName,
        targetModelApiName: targetRuntime.modelApiName,
        targetRecordId: targetRecord.id,
        convertedLineCount: createdLinePairs.length,
        targetRecord,
      };
    });
  }

  async listRecordLinks(params: {
    app: string;
    model: string;
    recordId: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<RecordDocLinksResponse> {
    assertValidUuid(params.recordId);
    const runtime = await this.runtimeCache.resolveByApiName(this.db, params.app, params.model);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${params.app}.${params.model}" not found`);
    }
    await this.permissionService.assertPermission(params.user, runtime.modelId, "read");

    // Enforces strict company isolation & record rules (throws 404 for cross-company records).
    await this.recordService.getRecord(
      params.app,
      params.model,
      params.recordId,
      runtime,
      params.companyId,
    );

    const isCompanyScoped = runtime.scope === "company";

    let outgoingQuery = this.db
      .selectFrom("_sys_doc_links as dl")
      .innerJoin("_sys_models as tm", "tm.id", "dl.target_model_id")
      .innerJoin("_sys_apps as ta", "ta.id", "tm.app_id")
      .select([
        "dl.id",
        "dl.conversion_id",
        "dl.conversion_name",
        "dl.conversion_label",
        "ta.api_name as app_api_name",
        "tm.api_name as model_api_name",
        "tm.label as model_label",
        "dl.target_record_id as record_id",
        "dl.created_by",
        "dl.created_at",
      ])
      .where("dl.source_model_id", "=", runtime.modelId)
      .where("dl.source_record_id", "=", params.recordId);

    let incomingQuery = this.db
      .selectFrom("_sys_doc_links as dl")
      .innerJoin("_sys_models as sm", "sm.id", "dl.source_model_id")
      .innerJoin("_sys_apps as sa", "sa.id", "sm.app_id")
      .select([
        "dl.id",
        "dl.conversion_id",
        "dl.conversion_name",
        "dl.conversion_label",
        "sa.api_name as app_api_name",
        "sm.api_name as model_api_name",
        "sm.label as model_label",
        "dl.source_record_id as record_id",
        "dl.created_by",
        "dl.created_at",
      ])
      .where("dl.target_model_id", "=", runtime.modelId)
      .where("dl.target_record_id", "=", params.recordId);

    if (params.companyId !== null) {
      if (isCompanyScoped) {
        outgoingQuery = outgoingQuery.where("dl.company_id", "=", params.companyId);
        incomingQuery = incomingQuery.where("dl.company_id", "=", params.companyId);
      } else {
        const companyId = params.companyId;
        outgoingQuery = outgoingQuery.where((eb) =>
          eb.or([eb("dl.company_id", "=", companyId), eb("dl.company_id", "is", null)]),
        );
        incomingQuery = incomingQuery.where((eb) =>
          eb.or([eb("dl.company_id", "=", companyId), eb("dl.company_id", "is", null)]),
        );
      }
    }

    const [outgoingRows, incomingRows] = await Promise.all([
      outgoingQuery.orderBy("dl.created_at", "desc").execute(),
      incomingQuery.orderBy("dl.created_at", "desc").execute(),
    ]);

    const mapRow = (row: {
      id: string;
      conversion_id: string | null;
      conversion_name: string;
      conversion_label: string;
      app_api_name: string;
      model_api_name: string;
      model_label: string;
      record_id: string;
      created_by: string | null;
      created_at: Date;
    }): DocLinkSummary => ({
      id: row.id,
      conversionId: row.conversion_id,
      conversionName: row.conversion_name,
      conversionLabel: row.conversion_label,
      appApiName: row.app_api_name,
      modelApiName: row.model_api_name,
      modelLabel: row.model_label,
      recordId: row.record_id,
      createdBy: row.created_by,
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    });

    return {
      outgoing: outgoingRows.map(mapRow),
      incoming: incomingRows.map(mapRow),
    };
  }
}
