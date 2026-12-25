import { randomUUID } from "node:crypto";
import {
  AUTOMATION_MAX_DEPTH,
  type AuthUser,
  type AutomationActionStep,
  type AutomationDto,
  type AutomationRunDto,
  type AutomationTrigger,
  CreateAutomationInputSchema,
  DryRunAutomationInputSchema,
  type DryRunAutomationResponse,
  type DryRunPreviewStep,
  type FilterNode,
  UpdateAutomationInputSchema,
  evaluateFilterNodeOnRecord,
  renderPrintTemplate,
} from "@erp/shared";
import { sql, type Selectable } from "kysely";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import { assertValidUuid, RecordService } from "../data/service.js";
import type { DbClient, SysAutomationRunsTable, SysAutomationsTable } from "../db/client.js";
import type { DocConversionService } from "../doc-conversions/service.js";
import type { EmailTemplateService } from "../email/service.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { AutomationError } from "./errors.js";

export interface AutomationTriggerContext {
  appId: string;
  modelId: string;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  trigger: AutomationTrigger;
  record: Record<string, unknown>;
  changedFields?: string[];
  toState?: string | null;
  companyId: string | null;
  user: AuthUser;
  depth?: number;
  visited?: Set<string>;
}

export interface AutomationServiceDeps {
  emailTemplateService?: EmailTemplateService;
  docConversionService?: DocConversionService;
  logError?: (err: unknown) => void;
}

function generateId(): string {
  return randomUUID().replaceAll("-", "");
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "23505"
  );
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toRunDto(row: Selectable<SysAutomationRunsTable>): AutomationRunDto {
  return {
    id: row.id,
    automationId: row.automation_id,
    companyId: row.company_id,
    recordId: row.record_id,
    trigger: row.trigger,
    status: row.status,
    stepsExecuted: row.steps_executed,
    durationMs: row.duration_ms,
    error: row.error,
    actorId: row.actor_id,
    createdAt: toIso(row.created_at),
  };
}

function summarizeStep(step: AutomationActionStep, index: number): DryRunPreviewStep {
  switch (step.kind) {
    case "update_fields": {
      const keys = Object.keys(step.values);
      return {
        index,
        kind: step.kind,
        summary: `Update fields: ${keys.join(", ") || "(none)"}`,
      };
    }
    case "send_email_template":
      return {
        index,
        kind: step.kind,
        summary: `Send email template "${step.templateName}"${step.toOverride ? ` to ${step.toOverride}` : ""}`,
      };
    case "create_activity":
      return {
        index,
        kind: step.kind,
        summary: `Create activity "${step.summary}" (due in ${step.dueDaysOffset}d)`,
      };
    case "post_chatter_note":
      return {
        index,
        kind: step.kind,
        summary: `Post chatter note (${step.body.length} chars)`,
      };
    case "run_doc_conversion":
      return {
        index,
        kind: step.kind,
        summary: `Run document conversion "${step.ruleName}"`,
      };
  }
}

function computeDueDateIso(offsetDays: number): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return dt.toISOString().slice(0, 10);
}

export class AutomationService {
  private readonly queries: QueryService;
  private readonly permissions: PermissionService;
  private readonly records: RecordService;
  private emailTemplateService?: EmailTemplateService;
  private readonly docConversionService?: DocConversionService;
  private readonly logError?: (err: unknown) => void;

  setEmailTemplateService(service: EmailTemplateService): void {
    this.emailTemplateService = service;
  }

  constructor(
    private readonly db: DbClient,
    private readonly runtimeCache: ModelRuntimeCache,
    private readonly dataDb?: DbClient,
    deps?: AutomationServiceDeps,
  ) {
    this.logError = deps?.logError;
    this.emailTemplateService = deps?.emailTemplateService;
    this.docConversionService = deps?.docConversionService;
    this.queries = new QueryService(db, runtimeCache, this.logError, dataDb);
    this.permissions = new PermissionService(db);
    this.records = new RecordService(db, runtimeCache, this.logError, dataDb, (ctx) =>
      this.dispatchTrigger(ctx),
    );
  }

  private async toDto(row: Selectable<SysAutomationsTable>): Promise<AutomationDto> {
    const [appRow, modelRow] = await Promise.all([
      this.db
        .selectFrom("_sys_apps")
        .select(["api_name"])
        .where("id", "=", row.app_id)
        .executeTakeFirst(),
      this.db
        .selectFrom("_sys_models")
        .select(["api_name"])
        .where("id", "=", row.model_id)
        .executeTakeFirst(),
    ]);
    return {
      id: row.id,
      appId: row.app_id,
      appApiName: appRow?.api_name ?? "",
      modelId: row.model_id,
      modelApiName: modelRow?.api_name ?? "",
      name: row.name,
      label: row.label,
      trigger: row.trigger,
      watchFields: Array.isArray(row.watch_fields) ? row.watch_fields : [],
      targetState: row.target_state,
      conditionFilter: row.condition_filter ?? null,
      actions: Array.isArray(row.actions) ? row.actions : [],
      packageManaged: row.package_managed ?? false,
      enabled: row.enabled,
      revision: row.revision,
      createdBy: row.created_by,
      updatedBy: row.updated_by,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
    };
  }

  async listAutomations(filters?: { appId?: string; modelId?: string }): Promise<AutomationDto[]> {
    let query = this.db.selectFrom("_sys_automations").selectAll().orderBy("created_at", "asc");
    if (filters?.appId) {
      query = query.where("app_id", "=", filters.appId);
    }
    if (filters?.modelId) {
      query = query.where("model_id", "=", filters.modelId);
    }
    const rows = await query.execute();
    return Promise.all(rows.map((row) => this.toDto(row)));
  }

  async getAutomation(automationId: string): Promise<AutomationDto> {
    const row = await this.db
      .selectFrom("_sys_automations")
      .selectAll()
      .where("id", "=", automationId)
      .executeTakeFirst();
    if (!row) {
      throw new AutomationError("AUTOMATION_NOT_FOUND", `Automation "${automationId}" not found`);
    }
    return this.toDto(row);
  }

  async createAutomation(rawInput: unknown, actorId: string | null): Promise<AutomationDto> {
    const parsed = CreateAutomationInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AutomationError(
        "AUTOMATION_VALIDATION_ERROR",
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    const input = parsed.data;

    const modelRow = await this.db
      .selectFrom("_sys_models")
      .select(["id", "app_id", "api_name"])
      .where("id", "=", input.modelId)
      .executeTakeFirst();
    if (!modelRow) {
      throw new AutomationError(
        "AUTOMATION_VALIDATION_ERROR",
        `Model "${input.modelId}" not found`,
      );
    }

    const id = `auto_${generateId()}`;
    const now = new Date();
    const conditionFilterVal =
      input.conditionFilter !== undefined && input.conditionFilter !== null
        ? (sql`${JSON.stringify(input.conditionFilter)}::jsonb` as unknown as FilterNode)
        : null;

    try {
      const inserted = await this.db
        .insertInto("_sys_automations")
        .values({
          id,
          app_id: modelRow.app_id,
          model_id: modelRow.id,
          name: input.name,
          label: input.label,
          trigger: input.trigger,
          watch_fields: sql`${JSON.stringify(input.watchFields)}::jsonb` as unknown as string[],
          target_state: input.targetState ?? null,
          condition_filter: conditionFilterVal,
          actions:
            sql`${JSON.stringify(input.actions)}::jsonb` as unknown as AutomationActionStep[],
          package_managed: false,
          enabled: input.enabled,
          revision: 1,
          created_by: actorId,
          updated_by: actorId,
          created_at: now,
          updated_at: now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return this.toDto(inserted);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new AutomationError(
          "AUTOMATION_NAME_TAKEN",
          `Automation "${input.name}" already exists on model "${modelRow.api_name}"`,
        );
      }
      throw err;
    }
  }

  async updateAutomation(
    automationId: string,
    rawInput: unknown,
    actorId: string | null,
  ): Promise<AutomationDto> {
    const parsed = UpdateAutomationInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AutomationError(
        "AUTOMATION_VALIDATION_ERROR",
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    const input = parsed.data;

    const existing = await this.db
      .selectFrom("_sys_automations")
      .selectAll()
      .where("id", "=", automationId)
      .executeTakeFirst();
    if (!existing) {
      throw new AutomationError("AUTOMATION_NOT_FOUND", `Automation "${automationId}" not found`);
    }

    assertPackageItemUnlocked(existing.package_managed ?? false, "automation");

    if (input.expectedRevision !== undefined && existing.revision !== input.expectedRevision) {
      throw new AutomationError(
        "RECORD_CHANGED",
        `Automation "${automationId}" has been modified (expected revision ${input.expectedRevision}, current ${existing.revision})`,
      );
    }

    const patch: {
      label?: string;
      trigger?: AutomationDto["trigger"];
      watch_fields?: string[];
      target_state?: string | null;
      condition_filter?: FilterNode | null;
      actions?: AutomationActionStep[];
      enabled?: boolean;
      revision: number;
      updated_by: string | null;
      updated_at: Date;
    } = {
      revision: existing.revision + 1,
      updated_by: actorId,
      updated_at: new Date(),
    };

    if (input.label !== undefined) patch.label = input.label;
    if (input.trigger !== undefined) patch.trigger = input.trigger;
    if (input.watchFields !== undefined) {
      patch.watch_fields = sql`${JSON.stringify(input.watchFields)}::jsonb` as unknown as string[];
    }
    if (input.targetState !== undefined) patch.target_state = input.targetState;
    if (input.conditionFilter !== undefined) {
      patch.condition_filter =
        input.conditionFilter !== null
          ? (sql`${JSON.stringify(input.conditionFilter)}::jsonb` as unknown as FilterNode)
          : null;
    }
    if (input.actions !== undefined) {
      patch.actions =
        sql`${JSON.stringify(input.actions)}::jsonb` as unknown as AutomationActionStep[];
    }
    if (input.enabled !== undefined) patch.enabled = input.enabled;

    let query = this.db.updateTable("_sys_automations").set(patch).where("id", "=", automationId);
    if (input.expectedRevision !== undefined) {
      query = query.where("revision", "=", input.expectedRevision);
    }

    const updated = await query.returningAll().executeTakeFirst();
    if (!updated) {
      throw new AutomationError(
        "RECORD_CHANGED",
        `Automation "${automationId}" was modified concurrently`,
      );
    }
    return this.toDto(updated);
  }

  async deleteAutomation(automationId: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_automations")
      .select(["id", "package_managed"])
      .where("id", "=", automationId)
      .executeTakeFirst();
    if (!existing) {
      throw new AutomationError("AUTOMATION_NOT_FOUND", `Automation "${automationId}" not found`);
    }
    assertPackageItemUnlocked(existing.package_managed ?? false, "automation");

    await this.db.deleteFrom("_sys_automations").where("id", "=", automationId).execute();
  }

  async listRuns(automationId: string, limit = 50): Promise<AutomationRunDto[]> {
    const existing = await this.db
      .selectFrom("_sys_automations")
      .select(["id"])
      .where("id", "=", automationId)
      .executeTakeFirst();
    if (!existing) {
      throw new AutomationError("AUTOMATION_NOT_FOUND", `Automation "${automationId}" not found`);
    }
    const clampedLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = await this.db
      .selectFrom("_sys_automation_runs")
      .selectAll()
      .where("automation_id", "=", automationId)
      .orderBy("created_at", "desc")
      .limit(clampedLimit)
      .execute();
    return rows.map(toRunDto);
  }

  async dryRunAutomation(params: {
    automationId: string;
    input: unknown;
    companyId: string | null;
    user: AuthUser;
  }): Promise<DryRunAutomationResponse> {
    const parsed = DryRunAutomationInputSchema.safeParse(params.input);
    if (!parsed.success) {
      throw new AutomationError(
        "AUTOMATION_VALIDATION_ERROR",
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    assertValidUuid(parsed.data.recordId);

    const row = await this.db
      .selectFrom("_sys_automations")
      .selectAll()
      .where("id", "=", params.automationId)
      .executeTakeFirst();
    if (!row) {
      throw new AutomationError(
        "AUTOMATION_NOT_FOUND",
        `Automation "${params.automationId}" not found`,
      );
    }

    const [appRow, modelRow] = await Promise.all([
      this.db
        .selectFrom("_sys_apps")
        .select(["api_name"])
        .where("id", "=", row.app_id)
        .executeTakeFirst(),
      this.db
        .selectFrom("_sys_models")
        .select(["api_name"])
        .where("id", "=", row.model_id)
        .executeTakeFirst(),
    ]);
    if (!appRow || !modelRow) {
      throw new AutomationError(
        "AUTOMATION_NOT_FOUND",
        `Model metadata for automation "${params.automationId}" not found`,
      );
    }

    // Company-isolated record read via QueryService (throws RECORD_NOT_FOUND 404 on cross-company ID).
    const record = await this.queries.getRecord(
      appRow.api_name,
      modelRow.api_name,
      parsed.data.recordId,
      {},
      (targetModelId) => this.permissions.assertPermission(params.user, targetModelId, "read"),
      undefined,
      params.companyId,
    );

    const actions = Array.isArray(row.actions) ? row.actions : [];
    const matched = evaluateFilterNodeOnRecord(
      row.condition_filter ?? null,
      record as Record<string, unknown>,
    );

    if (!matched) {
      return {
        matched: false,
        reason: "Record does not match conditionFilter",
        previewSteps: [],
      };
    }

    return {
      matched: true,
      reason: null,
      previewSteps: actions.map((step, idx) => summarizeStep(step, idx)),
    };
  }

  private async logRun(params: {
    automationId: string;
    companyId: string | null;
    recordId: string;
    trigger: AutomationTrigger;
    status: "succeeded" | "failed" | "skipped";
    stepsExecuted: number;
    durationMs: number;
    error: string | null;
    actorId: string | null;
  }): Promise<void> {
    try {
      await this.db
        .insertInto("_sys_automation_runs")
        .values({
          id: `arun_${generateId()}`,
          automation_id: params.automationId,
          company_id: params.companyId,
          record_id: params.recordId,
          trigger: params.trigger,
          status: params.status,
          steps_executed: params.stepsExecuted,
          duration_ms: params.durationMs,
          error: params.error,
          actor_id: params.actorId,
        })
        .execute();
    } catch (err) {
      this.logError?.(err);
    }
  }

  async dispatchTrigger(ctx: AutomationTriggerContext): Promise<void> {
    const depth = ctx.depth ?? 0;
    const visited = ctx.visited ?? new Set<string>();

    const automations = await this.db
      .selectFrom("_sys_automations")
      .selectAll()
      .where("model_id", "=", ctx.modelId)
      .where("trigger", "=", ctx.trigger)
      .where("enabled", "=", true)
      .orderBy("created_at", "asc")
      .execute();

    if (automations.length === 0) {
      return;
    }

    for (const auto of automations) {
      const visitKey = `${auto.id}:${ctx.recordId}`;
      if (depth >= AUTOMATION_MAX_DEPTH || visited.has(visitKey)) {
        await this.logRun({
          automationId: auto.id,
          companyId: ctx.companyId,
          recordId: ctx.recordId,
          trigger: ctx.trigger,
          status: "skipped",
          stepsExecuted: 0,
          durationMs: 0,
          error:
            depth >= AUTOMATION_MAX_DEPTH
              ? `Recursion limit reached (depth ${depth} >= ${AUTOMATION_MAX_DEPTH})`
              : `Loop prevented: automation "${auto.name}" already ran for record "${ctx.recordId}"`,
          actorId: ctx.user.id,
        });
        continue;
      }

      if (ctx.trigger === "on_update") {
        const watchFields = Array.isArray(auto.watch_fields) ? auto.watch_fields : [];
        if (watchFields.length > 0) {
          const changed = new Set(ctx.changedFields ?? []);
          const hasMatch = watchFields.some((f) => changed.has(f));
          if (!hasMatch) {
            continue;
          }
        }
      }

      if (ctx.trigger === "on_state_change" && auto.target_state) {
        if (ctx.toState !== auto.target_state) {
          continue;
        }
      }

      const conditionMatched = evaluateFilterNodeOnRecord(
        auto.condition_filter ?? null,
        ctx.record,
      );
      if (!conditionMatched) {
        continue;
      }

      const nextVisited = new Set(visited);
      nextVisited.add(visitKey);
      const startedAt = Date.now();
      const actions = Array.isArray(auto.actions) ? auto.actions : [];
      let stepsExecuted = 0;

      try {
        for (const step of actions) {
          await this.executeStep(step, ctx, depth + 1, nextVisited);
          stepsExecuted += 1;
        }
        await this.logRun({
          automationId: auto.id,
          companyId: ctx.companyId,
          recordId: ctx.recordId,
          trigger: ctx.trigger,
          status: "succeeded",
          stepsExecuted,
          durationMs: Date.now() - startedAt,
          error: null,
          actorId: ctx.user.id,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logError?.(err);
        await this.logRun({
          automationId: auto.id,
          companyId: ctx.companyId,
          recordId: ctx.recordId,
          trigger: ctx.trigger,
          status: "failed",
          stepsExecuted,
          durationMs: Date.now() - startedAt,
          error: message,
          actorId: ctx.user.id,
        });
      }
    }
  }

  private async executeStep(
    step: AutomationActionStep,
    ctx: AutomationTriggerContext,
    nextDepth: number,
    nextVisited: Set<string>,
  ): Promise<void> {
    switch (step.kind) {
      case "update_fields": {
        await this.records.updateRecord(
          ctx.appApiName,
          ctx.modelApiName,
          ctx.recordId,
          step.values,
          ctx.user.id,
          undefined,
          ctx.companyId,
          null,
          undefined,
          ctx.user,
          { depth: nextDepth, visited: nextVisited },
        );
        return;
      }
      case "send_email_template": {
        if (!this.emailTemplateService) {
          throw new Error("EmailTemplateService is not configured for automation engine");
        }
        await this.emailTemplateService.sendTemplateForRecord({
          app: ctx.appApiName,
          model: ctx.modelApiName,
          recordId: ctx.recordId,
          templateName: step.templateName,
          ...(step.toOverride ? { to: step.toOverride } : {}),
          ...(step.attachPdf !== undefined ? { attachPdf: step.attachPdf } : {}),
          companyId: ctx.companyId,
          user: ctx.user,
        });
        return;
      }
      case "create_activity": {
        let activityTypeId = "auto_todo";
        let activityTypeName = step.activityTypeName ?? "todo";
        let activityTypeLabel = step.activityTypeName ?? "To-Do";

        if (step.activityTypeName) {
          const found = await this.db
            .selectFrom("_sys_activity_types")
            .select(["id", "name", "label"])
            .where("model_id", "=", ctx.modelId)
            .where("name", "=", step.activityTypeName)
            .executeTakeFirst();
          if (found) {
            activityTypeId = found.id;
            activityTypeName = found.name;
            activityTypeLabel = found.label;
          }
        } else {
          const defaultType = await this.db
            .selectFrom("_sys_activity_types")
            .select(["id", "name", "label"])
            .where("model_id", "=", ctx.modelId)
            .where("is_default", "=", true)
            .executeTakeFirst();
          if (defaultType) {
            activityTypeId = defaultType.id;
            activityTypeName = defaultType.name;
            activityTypeLabel = defaultType.label;
          }
        }

        const renderedSummary = renderPrintTemplate(step.summary, { record: ctx.record });
        const renderedNote = step.note
          ? renderPrintTemplate(step.note, { record: ctx.record })
          : null;

        await this.db
          .insertInto("_sys_record_activities")
          .values({
            app_id: ctx.appId,
            model_id: ctx.modelId,
            record_id: ctx.recordId,
            company_id: ctx.companyId,
            activity_type_id: activityTypeId,
            activity_type_name: activityTypeName,
            activity_type_label: activityTypeLabel,
            summary: renderedSummary,
            note: renderedNote,
            due_date: computeDueDateIso(step.dueDaysOffset),
            assigned_to: null,
            status: "open",
            created_by: ctx.user.id,
          })
          .execute();
        return;
      }
      case "post_chatter_note": {
        const renderedBody = renderPrintTemplate(step.body, { record: ctx.record });
        await this.db
          .insertInto("_sys_chatter_messages")
          .values({
            app_id: ctx.appId,
            model_id: ctx.modelId,
            record_id: ctx.recordId,
            company_id: ctx.companyId,
            author_id: ctx.user.id,
            body: renderedBody,
            message_kind: "note",
          })
          .execute();
        return;
      }
      case "run_doc_conversion": {
        if (!this.docConversionService) {
          throw new Error("DocConversionService is not configured for automation engine");
        }
        await this.docConversionService.executeConversion({
          app: ctx.appApiName,
          model: ctx.modelApiName,
          recordId: ctx.recordId,
          ruleName: step.ruleName,
          input: {},
          companyId: ctx.companyId,
          user: ctx.user,
        });
        return;
      }
    }
  }
}
