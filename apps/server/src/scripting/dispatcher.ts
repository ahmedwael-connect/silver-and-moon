import {
  type AuthUser,
  type DataRecord,
  type ErrorDetail,
  LATEST_SDK_VERSION,
  PLATFORM_VERSION,
  type ScriptLogItem,
  type ScriptRunStatus,
  type ScriptTrigger,
  type SdkVersion,
} from "@erp/shared";
import type { AttachmentService } from "../attachments/service.js";
import { recordCompatNotices } from "../compat/service.js";
import type { RelationActorContext } from "../data/relations.js";
import type { ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import { RecordService } from "../data/service.js";
import { applyFieldDefaults } from "../data/validate.js";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import type { DbExecutor } from "../metadata/repository.js";
import type { PdfRenderer } from "../print/pdf.js";
import type { PrintTemplateService } from "../print/service.js";
import { evaluateModelRules } from "../rules/evaluator.js";
import { ScriptError } from "./errors.js";
import { scrubScriptLogs, scrubSecrets } from "./redact.js";
import { runSandboxedScript } from "./runner.js";
import { createSdkHostHandlers, type HttpFetchTransport } from "./sdk-handlers.js";
import type { AppSecretsService } from "./secrets.js";

export const DEFAULT_MAX_RECURSION_DEPTH = 10;
export const DEFAULT_MAX_HOOKS_PER_REQUEST = 20;
export const DEFAULT_MAX_DB_CALLS = 50;

const BLOCKED_SYSTEM_FIELDS = new Set([
  "id",
  "companyId",
  "company_id",
  "createdAt",
  "created_at",
  "updatedAt",
  "updated_at",
  "createdBy",
  "created_by",
  "updatedBy",
  "updated_by",
]);

export interface PendingScriptLog {
  scriptId: string;
  scriptName: string;
  revision: number;
  trigger: ScriptTrigger;
  status: ScriptRunStatus;
  durationMs: number;
  userId: string | null;
  companyId: string | null;
  correlationId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  logs: ScriptLogItem[];
}

export interface HookBudget {
  hookCount: number;
  logs: PendingScriptLog[];
}

export interface ScriptDispatcherOptions {
  maxDepth?: number;
  maxHooks?: number;
  maxDbCalls?: number;
  timeoutMs?: number;
  logError?: (err: unknown) => void;
  dataDb?: DbClient;
  secretsService?: AppSecretsService;
  httpFetchTransport?: HttpFetchTransport;
  printService?: PrintTemplateService;
  attachmentService?: AttachmentService;
  pdfRenderer?: PdfRenderer;
}

export interface CreateWithHooksParams {
  trx?: DbExecutor;
  appApiName: string;
  modelApiName: string;
  body: unknown;
  actor: AuthUser;
  runtime?: ModelRuntime;
  companyId: string | null;
  correlationId: string | null;
  depth?: number;
  budget?: HookBudget;
  authorizeModel?: RelationActorContext["authorizeModel"];
}

export interface UpdateWithHooksParams {
  trx?: DbExecutor;
  appApiName: string;
  modelApiName: string;
  id: string;
  body: unknown;
  actor: AuthUser;
  runtime?: ModelRuntime;
  companyId: string | null;
  ifMatch: Date | null;
  correlationId: string | null;
  depth?: number;
  budget?: HookBudget;
  authorizeModel?: RelationActorContext["authorizeModel"];
}

export interface DeleteWithHooksParams {
  trx?: DbExecutor;
  appApiName: string;
  modelApiName: string;
  id: string;
  actor: AuthUser;
  runtime?: ModelRuntime;
  companyId: string | null;
  ifMatch: Date | null;
  correlationId: string | null;
  depth?: number;
  budget?: HookBudget;
}

interface LoadedHookScript {
  id: string;
  name: string;
  revision: number;
  trigger: ScriptTrigger;
  compiled_js: string;
  sdk_version: SdkVersion | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveErrorStatusCode(errorCode: string, explicitStatus?: number): number {
  if (explicitStatus !== undefined) {
    return explicitStatus;
  }
  switch (errorCode) {
    case "PERMISSION_DENIED":
    case "NO_COMPANY_ACCESS":
      return 403;
    case "RECORD_NOT_FOUND":
    case "MODEL_NOT_FOUND":
    case "APP_NOT_FOUND":
      return 404;
    case "UNIQUE_VIOLATION":
    case "RECORD_REFERENCED":
      return 409;
    case "RECORD_CHANGED":
      return 412;
    default:
      return 400;
  }
}

function validateAndMergeHookResult(
  scriptName: string,
  currentBody: unknown,
  hookResult: unknown,
): unknown {
  if (hookResult === null || hookResult === undefined) {
    return currentBody;
  }
  if (!isPlainObject(hookResult)) {
    return currentBody;
  }
  const effectivePatch =
    isPlainObject(hookResult.patch) && Object.keys(hookResult).length === 1
      ? hookResult.patch
      : hookResult;
  for (const key of Object.keys(effectivePatch)) {
    if (BLOCKED_SYSTEM_FIELDS.has(key)) {
      throw new ScriptError(
        "INVALID_INPUT",
        `Script "${scriptName}" cannot override system field "${key}"`,
        400,
      );
    }
  }
  const base = isPlainObject(currentBody) ? currentBody : {};
  return { ...base, ...effectivePatch };
}

export class ScriptDispatcher {
  private readonly maxDepth: number;
  private readonly maxHooks: number;
  private readonly maxDbCalls: number;
  private readonly timeoutMs?: number;
  private readonly logError?: (err: unknown) => void;
  private readonly dataDb?: DbClient;
  private readonly secretsService?: AppSecretsService;
  private readonly httpFetchTransport?: HttpFetchTransport;
  private readonly printService?: PrintTemplateService;
  private readonly attachmentService?: AttachmentService;
  private readonly pdfRenderer?: PdfRenderer;

  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
    options?: ScriptDispatcherOptions,
  ) {
    this.maxDepth = options?.maxDepth ?? DEFAULT_MAX_RECURSION_DEPTH;
    this.maxHooks = options?.maxHooks ?? DEFAULT_MAX_HOOKS_PER_REQUEST;
    this.maxDbCalls = options?.maxDbCalls ?? DEFAULT_MAX_DB_CALLS;
    if (options?.timeoutMs !== undefined) {
      this.timeoutMs = options.timeoutMs;
    }
    if (options?.logError !== undefined) {
      this.logError = options.logError;
    }
    if (options?.dataDb !== undefined) {
      this.dataDb = options.dataDb;
    }
    if (options?.secretsService !== undefined) {
      this.secretsService = options.secretsService;
    }
    if (options?.httpFetchTransport !== undefined) {
      this.httpFetchTransport = options.httpFetchTransport;
    }
    if (options?.printService !== undefined) {
      this.printService = options.printService;
    }
    if (options?.attachmentService !== undefined) {
      this.attachmentService = options.attachmentService;
    }
    if (options?.pdfRenderer !== undefined) {
      this.pdfRenderer = options.pdfRenderer;
    }
  }

  private async hasEnabledHooks(
    executor: DbExecutor,
    modelId: string,
    triggers: readonly ScriptTrigger[],
  ): Promise<boolean> {
    const row = await executor
      .selectFrom("_sys_scripts")
      .select(["id"])
      .where("model_id", "=", modelId)
      .where("enabled", "=", true)
      .where("trigger", "in", [...triggers])
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }

  private async hasEnabledRules(executor: DbExecutor, modelId: string): Promise<boolean> {
    const row = await executor
      .selectFrom("_sys_rules")
      .select(["id"])
      .where("model_id", "=", modelId)
      .where("enabled", "=", true)
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }

  private async loadHooks(
    executor: DbExecutor,
    modelId: string,
    trigger: ScriptTrigger,
  ): Promise<LoadedHookScript[]> {
    return executor
      .selectFrom("_sys_scripts")
      .select(["id", "name", "revision", "trigger", "compiled_js", "sdk_version"])
      .where("model_id", "=", modelId)
      .where("enabled", "=", true)
      .where("trigger", "=", trigger)
      .orderBy("name", "asc")
      .execute();
  }

  private async flushLogs(logs: readonly PendingScriptLog[]): Promise<void> {
    if (logs.length === 0) {
      return;
    }
    await this.db
      .insertInto("_sys_script_logs")
      .values(
        logs.map((entry) => ({
          script_id: entry.scriptId,
          script_name: entry.scriptName,
          revision: entry.revision,
          trigger: entry.trigger,
          status: entry.status,
          duration_ms: entry.durationMs,
          user_id: entry.userId,
          company_id: entry.companyId,
          correlation_id: entry.correlationId,
          error_code: entry.errorCode,
          error_message: entry.errorMessage,
          logs: JSON.stringify(entry.logs) as unknown as ScriptLogItem[],
        })),
      )
      .execute();
  }

  private async executeHookBatch(params: {
    trx: DbExecutor;
    appId: string;
    scripts: readonly LoadedHookScript[];
    actor: AuthUser;
    companyId: string | null;
    correlationId: string | null;
    depth: number;
    budget: HookBudget;
    buildCtx: (index: number) => Record<string, unknown>;
    onHookResult?: (script: LoadedHookScript, result: unknown) => void;
  }): Promise<void> {
    const {
      trx,
      appId,
      scripts,
      actor,
      companyId,
      correlationId,
      depth,
      budget,
      buildCtx,
      onHookResult,
    } = params;
    const permissions = new PermissionService(trx);
    const appRow = await trx
      .selectFrom("_sys_apps")
      .select(["sdk_version"])
      .where("id", "=", appId)
      .executeTakeFirst();
    const appSdkVersion: SdkVersion = appRow?.sdk_version ?? LATEST_SDK_VERSION;

    for (let i = 0; i < scripts.length; i += 1) {
      const script = scripts[i];
      if (!script) {
        continue;
      }

      budget.hookCount += 1;
      if (budget.hookCount > this.maxHooks) {
        throw new ScriptError(
          "SCRIPT_HOOK_BUDGET_EXCEEDED",
          `Request exceeded maximum of ${this.maxHooks} script hooks`,
          400,
        );
      }

      const hookCtx = buildCtx(i);
      const ctxApp =
        typeof hookCtx.app === "string" && hookCtx.app.length > 0 ? hookCtx.app : undefined;
      const ctxModel =
        typeof hookCtx.model === "string" && hookCtx.model.length > 0 ? hookCtx.model : undefined;
      const ctxRecord =
        typeof hookCtx.record === "object" && hookCtx.record !== null
          ? (hookCtx.record as Record<string, unknown>)
          : null;
      const ctxRecordId =
        ctxRecord && typeof ctxRecord.id === "string" && ctxRecord.id.length > 0
          ? ctxRecord.id
          : undefined;
      const retrievedSecrets = new Set<string>();
      const hostHandlers = createSdkHostHandlers({
        trx,
        cache: this.cache,
        permissions,
        dispatcher: this,
        actor,
        companyId,
        correlationId,
        depth,
        budget,
        maxDbCalls: this.maxDbCalls,
        appId,
        trigger: script.trigger,
        dryRun: false,
        ...(this.secretsService ? { secretsService: this.secretsService } : {}),
        ...(this.httpFetchTransport ? { httpFetchTransport: this.httpFetchTransport } : {}),
        ...(this.printService ? { printService: this.printService } : {}),
        ...(this.attachmentService ? { attachmentService: this.attachmentService } : {}),
        ...(this.pdfRenderer ? { pdfRenderer: this.pdfRenderer } : {}),
        ...(ctxApp ? { defaultAppApiName: ctxApp } : {}),
        ...(ctxModel ? { defaultModelApiName: ctxModel } : {}),
        ...(ctxRecordId ? { defaultRecordId: ctxRecordId } : {}),
        onSecretRetrieved: (val) => retrievedSecrets.add(val),
        ...(this.logError ? { logError: this.logError } : {}),
      });

      const runRes = await runSandboxedScript({
        compiledJs: script.compiled_js,
        ctx: hookCtx,
        sdkVersion: script.sdk_version ?? appSdkVersion,
        platformVersion: PLATFORM_VERSION,
        ...(this.timeoutMs !== undefined ? { timeoutMs: this.timeoutMs } : {}),
        hostHandlers,
      });

      if (runRes.compatNotices && runRes.compatNotices.length > 0) {
        try {
          await recordCompatNotices(this.db, {
            appId,
            scriptId: script.id,
            notices: runRes.compatNotices,
          });
        } catch (err) {
          this.logError?.(err);
        }
      }

      const secretList = Array.from(retrievedSecrets);
      const cleanLogs = scrubScriptLogs(runRes.logs, secretList);
      const cleanErrorMessage =
        runRes.errorMessage !== null ? scrubSecrets(runRes.errorMessage, secretList) : null;

      budget.logs.push({
        scriptId: script.id,
        scriptName: script.name,
        revision: script.revision,
        trigger: script.trigger,
        status: runRes.status,
        durationMs: runRes.durationMs,
        userId: actor.id,
        companyId,
        correlationId,
        errorCode: runRes.errorCode,
        errorMessage: cleanErrorMessage,
        logs: cleanLogs,
      });

      if (runRes.status !== "ok") {
        const code = runRes.errorCode ?? "SCRIPT_RUNTIME_ERROR";
        const message = cleanErrorMessage ?? "Script execution failed";
        const statusCode = resolveErrorStatusCode(code, runRes.errorStatusCode);
        const details: ErrorDetail[] | undefined = runRes.fieldErrors;
        throw new ScriptError(code, message, statusCode, details);
      }

      if (onHookResult) {
        onHookResult(script, runRes.result);
      }
    }
  }

  private buildRelationActor(
    params: {
      actor: AuthUser;
      companyId: string | null;
      correlationId: string | null;
      authorizeModel?: RelationActorContext["authorizeModel"];
    },
    depth: number,
    budget: HookBudget,
  ): RelationActorContext {
    return {
      userId: params.actor.id,
      ...(params.authorizeModel ? { authorizeModel: params.authorizeModel } : {}),
      createChild: (child) =>
        this.createRecordWithHooks({
          trx: child.trx,
          appApiName: child.appApiName,
          modelApiName: child.modelApiName,
          body: child.body,
          actor: params.actor,
          companyId: params.companyId,
          correlationId: params.correlationId,
          depth: depth + 1,
          budget,
          authorizeModel: params.authorizeModel,
        }),
      updateChild: (child) =>
        this.updateRecordWithHooks({
          trx: child.trx,
          appApiName: child.appApiName,
          modelApiName: child.modelApiName,
          id: child.id,
          body: child.body,
          actor: params.actor,
          companyId: params.companyId,
          ifMatch: null,
          correlationId: params.correlationId,
          depth: depth + 1,
          budget,
          authorizeModel: params.authorizeModel,
        }),
      deleteChild: (child) =>
        this.deleteRecordWithHooks({
          trx: child.trx,
          appApiName: child.appApiName,
          modelApiName: child.modelApiName,
          id: child.id,
          actor: params.actor,
          companyId: params.companyId,
          ifMatch: null,
          correlationId: params.correlationId,
          depth: depth + 1,
          budget,
        }),
    };
  }

  async createRecordWithHooks(params: CreateWithHooksParams): Promise<DataRecord> {
    const depth = params.depth ?? 0;
    if (depth > this.maxDepth) {
      throw new ScriptError(
        "SCRIPT_RECURSION_LIMIT",
        `Script hook recursion exceeded maximum depth of ${this.maxDepth}`,
        400,
      );
    }

    const runtime =
      params.runtime ??
      (await new RecordService(params.trx ?? this.db, this.cache, this.logError).resolveRuntime(
        params.appApiName,
        params.modelApiName,
      ));

    if (!params.trx) {
      const [hasHooks, hasRules] = await Promise.all([
        this.hasEnabledHooks(this.db, runtime.modelId, ["before_create", "after_create"]),
        this.hasEnabledRules(this.db, runtime.modelId),
      ]);
      if (!hasHooks && !hasRules) {
        const fastPathBudget: HookBudget = { hookCount: 0, logs: [] };
        try {
          return await new RecordService(
            this.db,
            this.cache,
            this.logError,
            this.dataDb,
          ).createRecord(
            params.appApiName,
            params.modelApiName,
            params.body,
            params.actor.id,
            runtime,
            params.companyId,
            this.buildRelationActor(params, depth, fastPathBudget),
            params.actor,
          );
        } finally {
          await this.flushLogs(fastPathBudget.logs);
        }
      }
    }

    const budget: HookBudget = params.budget ?? { hookCount: 0, logs: [] };
    const isTopLevel = params.trx === undefined;

    const runInTrx = async (trx: DbExecutor): Promise<DataRecord> => {
      const payloadWithDefaults = applyFieldDefaults(runtime, params.body);
      let currentBody = await evaluateModelRules({
        trx,
        runtime,
        mode: "create",
        payload: payloadWithDefaults,
      });

      const beforeHooks = await this.loadHooks(trx, runtime.modelId, "before_create");

      await this.executeHookBatch({
        trx,
        appId: runtime.appId,
        scripts: beforeHooks,
        actor: params.actor,
        companyId: params.companyId,
        correlationId: params.correlationId,
        depth,
        budget,
        buildCtx: () => ({
          trigger: "before_create",
          dryRun: false,
          record: currentBody,
          previous: null,
          user: { id: params.actor.id, roles: params.actor.roles },
          companyId: params.companyId,
        }),
        onHookResult: (script, result) => {
          currentBody = validateAndMergeHookResult(script.name, currentBody, result);
        },
      });

      const created = await new RecordService(trx, this.cache, this.logError).createRecord(
        params.appApiName,
        params.modelApiName,
        currentBody,
        params.actor.id,
        runtime,
        params.companyId,
        this.buildRelationActor(params, depth, budget),
        params.actor,
      );

      const afterHooks = await this.loadHooks(trx, runtime.modelId, "after_create");
      await this.executeHookBatch({
        trx,
        appId: runtime.appId,
        scripts: afterHooks,
        actor: params.actor,
        companyId: params.companyId,
        correlationId: params.correlationId,
        depth,
        budget,
        buildCtx: () => ({
          trigger: "after_create",
          dryRun: false,
          record: created,
          previous: null,
          user: { id: params.actor.id, roles: params.actor.roles },
          companyId: params.companyId,
        }),
      });

      return created;
    };

    if (!isTopLevel && params.trx) {
      return runInTrx(params.trx);
    }

    try {
      return await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: params.companyId,
        },
        runInTrx,
      );
    } finally {
      await this.flushLogs(budget.logs);
    }
  }

  async updateRecordWithHooks(params: UpdateWithHooksParams): Promise<DataRecord> {
    const depth = params.depth ?? 0;
    if (depth > this.maxDepth) {
      throw new ScriptError(
        "SCRIPT_RECURSION_LIMIT",
        `Script hook recursion exceeded maximum depth of ${this.maxDepth}`,
        400,
      );
    }

    const runtime =
      params.runtime ??
      (await new RecordService(params.trx ?? this.db, this.cache, this.logError).resolveRuntime(
        params.appApiName,
        params.modelApiName,
      ));

    if (!params.trx) {
      const [hasHooks, hasRules] = await Promise.all([
        this.hasEnabledHooks(this.db, runtime.modelId, ["before_update", "after_update"]),
        this.hasEnabledRules(this.db, runtime.modelId),
      ]);
      if (!hasHooks && !hasRules) {
        const fastPathBudget: HookBudget = { hookCount: 0, logs: [] };
        try {
          return await new RecordService(
            this.db,
            this.cache,
            this.logError,
            this.dataDb,
          ).updateRecord(
            params.appApiName,
            params.modelApiName,
            params.id,
            params.body,
            params.actor.id,
            runtime,
            params.companyId,
            params.ifMatch,
            this.buildRelationActor(params, depth, fastPathBudget),
            params.actor,
          );
        } finally {
          await this.flushLogs(fastPathBudget.logs);
        }
      }
    }

    const budget: HookBudget = params.budget ?? { hookCount: 0, logs: [] };
    const isTopLevel = params.trx === undefined;

    const runInTrx = async (trx: DbExecutor): Promise<DataRecord> => {
      const previous = await new QueryService(trx, this.cache, this.logError).getRecord(
        params.appApiName,
        params.modelApiName,
        params.id,
        {},
        undefined,
        runtime,
        params.companyId,
        params.actor,
      );

      let currentBody = await evaluateModelRules({
        trx,
        runtime,
        mode: "update",
        payload: params.body,
        previous,
      });

      const beforeHooks = await this.loadHooks(trx, runtime.modelId, "before_update");

      await this.executeHookBatch({
        trx,
        appId: runtime.appId,
        scripts: beforeHooks,
        actor: params.actor,
        companyId: params.companyId,
        correlationId: params.correlationId,
        depth,
        budget,
        buildCtx: () => ({
          trigger: "before_update",
          dryRun: false,
          record: isPlainObject(currentBody) ? { ...previous, ...currentBody } : currentBody,
          previous,
          user: { id: params.actor.id, roles: params.actor.roles },
          companyId: params.companyId,
        }),
        onHookResult: (script, result) => {
          currentBody = validateAndMergeHookResult(script.name, currentBody, result);
        },
      });

      const updated = await new RecordService(trx, this.cache, this.logError).updateRecord(
        params.appApiName,
        params.modelApiName,
        params.id,
        currentBody,
        params.actor.id,
        runtime,
        params.companyId,
        params.ifMatch,
        this.buildRelationActor(params, depth, budget),
        params.actor,
      );

      const afterHooks = await this.loadHooks(trx, runtime.modelId, "after_update");
      await this.executeHookBatch({
        trx,
        appId: runtime.appId,
        scripts: afterHooks,
        actor: params.actor,
        companyId: params.companyId,
        correlationId: params.correlationId,
        depth,
        budget,
        buildCtx: () => ({
          trigger: "after_update",
          dryRun: false,
          record: updated,
          previous,
          user: { id: params.actor.id, roles: params.actor.roles },
          companyId: params.companyId,
        }),
      });

      return updated;
    };

    if (!isTopLevel && params.trx) {
      return runInTrx(params.trx);
    }

    try {
      return await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: params.companyId,
        },
        runInTrx,
      );
    } finally {
      await this.flushLogs(budget.logs);
    }
  }

  async deleteRecordWithHooks(params: DeleteWithHooksParams): Promise<void> {
    const depth = params.depth ?? 0;
    if (depth > this.maxDepth) {
      throw new ScriptError(
        "SCRIPT_RECURSION_LIMIT",
        `Script hook recursion exceeded maximum depth of ${this.maxDepth}`,
        400,
      );
    }

    const runtime =
      params.runtime ??
      (await new RecordService(params.trx ?? this.db, this.cache, this.logError).resolveRuntime(
        params.appApiName,
        params.modelApiName,
      ));

    if (!params.trx) {
      const hasHooks = await this.hasEnabledHooks(this.db, runtime.modelId, [
        "before_delete",
        "after_delete",
      ]);
      if (!hasHooks) {
        await new RecordService(this.db, this.cache, this.logError, this.dataDb).deleteRecord(
          params.appApiName,
          params.modelApiName,
          params.id,
          runtime,
          params.companyId,
          params.ifMatch,
          params.actor.id,
          params.actor,
        );
        return;
      }
    }

    const budget: HookBudget = params.budget ?? { hookCount: 0, logs: [] };
    const isTopLevel = params.trx === undefined;

    const runInTrx = async (trx: DbExecutor): Promise<void> => {
      const previous = await new QueryService(trx, this.cache, this.logError).getRecord(
        params.appApiName,
        params.modelApiName,
        params.id,
        {},
        undefined,
        runtime,
        params.companyId,
        params.actor,
      );

      const beforeHooks = await this.loadHooks(trx, runtime.modelId, "before_delete");
      await this.executeHookBatch({
        trx,
        appId: runtime.appId,
        scripts: beforeHooks,
        actor: params.actor,
        companyId: params.companyId,
        correlationId: params.correlationId,
        depth,
        budget,
        buildCtx: () => ({
          trigger: "before_delete",
          dryRun: false,
          record: previous,
          previous,
          user: { id: params.actor.id, roles: params.actor.roles },
          companyId: params.companyId,
        }),
      });

      await new RecordService(trx, this.cache, this.logError).deleteRecord(
        params.appApiName,
        params.modelApiName,
        params.id,
        runtime,
        params.companyId,
        params.ifMatch,
        params.actor.id,
        params.actor,
      );

      const afterHooks = await this.loadHooks(trx, runtime.modelId, "after_delete");
      await this.executeHookBatch({
        trx,
        appId: runtime.appId,
        scripts: afterHooks,
        actor: params.actor,
        companyId: params.companyId,
        correlationId: params.correlationId,
        depth,
        budget,
        buildCtx: () => ({
          trigger: "after_delete",
          dryRun: false,
          record: null,
          previous,
          user: { id: params.actor.id, roles: params.actor.roles },
          companyId: params.companyId,
        }),
      });
    };

    if (!isTopLevel && params.trx) {
      await runInTrx(params.trx);
      return;
    }

    try {
      await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: params.companyId,
        },
        runInTrx,
      );
    } finally {
      await this.flushLogs(budget.logs);
    }
  }
}
