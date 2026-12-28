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
import { DataError } from "../data/errors.js";
import type { RelationActorContext } from "../data/relations.js";
import {
  extractDraftLinesFromBody,
  findAffectedParents,
  MAX_DEPENDS_CASCADE_DEPTH,
  recomputeParentRollupsInTrx,
  watchFieldsMatchChildChange,
} from "../data/rollups.js";
import type { ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import { RecordService, stripReadonlySequenceFields } from "../data/service.js";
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
  cascadeDepth?: number;
  skipParentCascade?: boolean;
  budget?: HookBudget;
  authorizeModel?: RelationActorContext["authorizeModel"];
  bypassWorkflowStateGuard?: boolean;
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
  cascadeDepth?: number;
  bypassWorkflowStateGuard?: boolean;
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
  cascadeDepth?: number;
  budget?: HookBudget;
}

interface LoadedHookScript {
  id: string;
  name: string;
  revision: number;
  trigger: ScriptTrigger;
  compiled_js: string;
  sdk_version: SdkVersion | null;
  watch_fields?: string[] | null;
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
      .select(["id", "name", "revision", "trigger", "compiled_js", "sdk_version", "watch_fields"])
      .where("model_id", "=", modelId)
      .where("enabled", "=", true)
      .where("trigger", "=", trigger)
      .orderBy("name", "asc")
      .execute();
  }

  private async loadDependsHooks(
    executor: DbExecutor,
    modelId: string,
  ): Promise<LoadedHookScript[]> {
    return executor
      .selectFrom("_sys_scripts")
      .select(["id", "name", "revision", "trigger", "compiled_js", "sdk_version", "watch_fields"])
      .where("model_id", "=", modelId)
      .where("enabled", "=", true)
      .where("trigger", "in", ["field_change", "after_update"])
      .where("watch_fields", "is not", null)
      .orderBy("name", "asc")
      .execute();
  }

  private async dispatchParentDependsScripts(params: {
    trx: DbExecutor;
    parentRuntime: ModelRuntime;
    parentId: string;
    o2mFieldApiName: string;
    changedChildFields: readonly string[];
    actor: AuthUser;
    companyId: string | null;
    correlationId: string | null;
    depth: number;
    cascadeDepth: number;
    budget: HookBudget;
  }): Promise<void> {
    if (params.cascadeDepth >= MAX_DEPENDS_CASCADE_DEPTH) {
      return;
    }

    const candidates = await this.loadDependsHooks(params.trx, params.parentRuntime.modelId);
    const matching = candidates.filter((script) =>
      watchFieldsMatchChildChange(
        Array.isArray(script.watch_fields) ? script.watch_fields : null,
        params.o2mFieldApiName,
        params.changedChildFields,
      ),
    );
    if (matching.length === 0) {
      return;
    }

    const currentParent = await new QueryService(params.trx, this.cache, this.logError).getRecord(
      params.parentRuntime.appApiName,
      params.parentRuntime.modelApiName,
      params.parentId,
      {},
      undefined,
      params.parentRuntime,
      params.companyId,
      params.actor,
    );

    const patches: Record<string, unknown>[] = [];
    await this.executeHookBatch({
      trx: params.trx,
      appId: params.parentRuntime.appId,
      scripts: matching,
      actor: params.actor,
      companyId: params.companyId,
      correlationId: params.correlationId,
      depth: params.depth + 1,
      budget: params.budget,
      buildCtx: () => ({
        trigger: "field_change",
        dryRun: false,
        record: currentParent,
        previous: currentParent,
        field: `${params.o2mFieldApiName}.${params.changedChildFields[0] ?? "*"}`,
        value: null,
        user: { id: params.actor.id, roles: params.actor.roles },
        companyId: params.companyId,
      }),
      onHookResult: (script, result) => {
        if (isPlainObject(result)) {
          const patch =
            isPlainObject(result.patch) && Object.keys(result).length === 1 ? result.patch : result;
          for (const key of Object.keys(patch)) {
            if (BLOCKED_SYSTEM_FIELDS.has(key)) {
              throw new ScriptError(
                "INVALID_INPUT",
                `Script "${script.name}" cannot override system field "${key}"`,
                400,
              );
            }
          }
          if (Object.keys(patch).length > 0) {
            patches.push(patch);
          }
        }
      },
    });

    if (patches.length > 0) {
      const mergedPatch: Record<string, unknown> = {};
      for (const p of patches) {
        Object.assign(mergedPatch, p);
      }
      await this.updateRecordWithHooks({
        trx: params.trx,
        appApiName: params.parentRuntime.appApiName,
        modelApiName: params.parentRuntime.modelApiName,
        id: params.parentId,
        body: mergedPatch,
        actor: params.actor,
        runtime: params.parentRuntime,
        companyId: params.companyId,
        ifMatch: null,
        correlationId: params.correlationId,
        depth: params.depth + 1,
        cascadeDepth: params.cascadeDepth + 1,
        budget: params.budget,
      });
    }
  }

  private async cascadeToParentsInTrx(params: {
    trx: DbExecutor;
    childRuntime: ModelRuntime;
    childRecords: ReadonlyArray<Record<string, unknown> | null | undefined>;
    changedChildFields: readonly string[];
    actor: AuthUser;
    companyId: string | null;
    correlationId: string | null;
    depth: number;
    cascadeDepth: number;
    budget: HookBudget;
  }): Promise<void> {
    if (params.cascadeDepth >= MAX_DEPENDS_CASCADE_DEPTH) {
      return;
    }

    const targets = await findAffectedParents(
      params.trx,
      this.cache,
      params.childRuntime,
      params.childRecords,
    );
    for (const target of targets) {
      await recomputeParentRollupsInTrx({
        trx: params.trx,
        cache: this.cache,
        parentRuntime: target.parentRuntime,
        parentId: target.parentId,
        companyId: params.companyId,
        actorId: params.actor.id,
      });
      await this.dispatchParentDependsScripts({
        trx: params.trx,
        parentRuntime: target.parentRuntime,
        parentId: target.parentId,
        o2mFieldApiName: target.o2mFieldApiName,
        changedChildFields: params.changedChildFields,
        actor: params.actor,
        companyId: params.companyId,
        correlationId: params.correlationId,
        depth: params.depth,
        cascadeDepth: params.cascadeDepth,
        budget: params.budget,
      });
    }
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
    const cascadeDepth = params.cascadeDepth ?? 0;
    if (depth > this.maxDepth) {
      throw new ScriptError(
        "SCRIPT_RECURSION_LIMIT",
        `Script hook recursion exceeded maximum depth of ${this.maxDepth}`,
        400,
      );
    }

    const { cleanBody, draftLines } = extractDraftLinesFromBody(params.body);

    const runtime =
      params.runtime ??
      (await new RecordService(params.trx ?? this.db, this.cache, this.logError).resolveRuntime(
        params.appApiName,
        params.modelApiName,
      ));

    const hasM2oFields = runtime.fields.some((f) => f.type === "many_to_one");
    const needsTransaction = draftLines !== null || hasM2oFields;

    if (!params.trx && !needsTransaction) {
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
            cleanBody,
            params.actor.id,
            runtime,
            params.companyId,
            this.buildRelationActor(params, depth, fastPathBudget),
            params.actor,
            params.bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : undefined,
          );
        } finally {
          await this.flushLogs(fastPathBudget.logs);
        }
      }
    }

    const budget: HookBudget = params.budget ?? { hookCount: 0, logs: [] };
    const isTopLevel = params.trx === undefined;

    const runInTrx = async (trx: DbExecutor): Promise<DataRecord> => {
      // Strip client-supplied read-only sequence values before before_create hooks
      // run so hooks allocate a single sequence instead of triggering double allocation.
      const sanitizedBody = stripReadonlySequenceFields(runtime, cleanBody);
      const payloadWithDefaults = applyFieldDefaults(runtime, sanitizedBody);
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

      let created = await new RecordService(trx, this.cache, this.logError).createRecord(
        params.appApiName,
        params.modelApiName,
        currentBody,
        params.actor.id,
        runtime,
        params.companyId,
        this.buildRelationActor(params, depth, budget),
        params.actor,
        {
          ...(params.bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : {}),
          preserveSequenceFields: true,
        },
      );

      if (draftLines) {
        const draftEntries = Object.entries(draftLines);
        for (const [o2mFieldApiName, rows] of draftEntries) {
          const o2mField = runtime.fields.find(
            (f) => f.apiName === o2mFieldApiName && f.type === "one_to_many",
          );
          if (!o2mField || !o2mField.relation?.targetModelId || !o2mField.relation.inverseFieldId) {
            throw new DataError(
              "VALIDATION_FAILED",
              `Draft lines field "${o2mFieldApiName}" is not a valid one_to_many field on "${runtime.modelApiName}"`,
            );
          }

          const targetRuntime = await this.cache.getById(trx, o2mField.relation.targetModelId);
          if (!targetRuntime) {
            throw new DataError(
              "MODEL_NOT_FOUND",
              `Target model for one_to_many field "${o2mFieldApiName}" not found`,
            );
          }

          const inverseField = targetRuntime.fields.find(
            (f) => f.id === o2mField.relation?.inverseFieldId,
          );
          if (!inverseField) {
            throw new DataError(
              "INVALID_REFERENCE",
              `Inverse field for one_to_many field "${o2mFieldApiName}" not found`,
            );
          }

          if (params.authorizeModel) {
            await params.authorizeModel(targetRuntime.modelId, "create");
          }

          for (const row of rows) {
            await this.createRecordWithHooks({
              trx,
              appApiName: targetRuntime.appApiName,
              modelApiName: targetRuntime.modelApiName,
              body: { ...row, [inverseField.apiName]: created.id },
              actor: params.actor,
              runtime: targetRuntime,
              companyId: params.companyId,
              correlationId: params.correlationId,
              depth: depth + 1,
              cascadeDepth: cascadeDepth + 1,
              skipParentCascade: true,
              budget,
              authorizeModel: params.authorizeModel,
            });
          }
        }

        const rollupRes = await recomputeParentRollupsInTrx({
          trx,
          cache: this.cache,
          parentRuntime: runtime,
          parentId: created.id,
          companyId: params.companyId,
          actorId: params.actor.id,
        });
        if (rollupRes) {
          created = rollupRes.updatedRecord;
        }

        for (const [o2mFieldApiName] of draftEntries) {
          await this.dispatchParentDependsScripts({
            trx,
            parentRuntime: runtime,
            parentId: created.id,
            o2mFieldApiName,
            changedChildFields: ["*"],
            actor: params.actor,
            companyId: params.companyId,
            correlationId: params.correlationId,
            depth,
            cascadeDepth,
            budget,
          });
        }

        // Refresh parent row after child hooks, rollups, and @depends scripts complete
        // so both parent after_create hooks and the HTTP response include fresh totals and lines.
        created = await new QueryService(trx, this.cache, this.logError).getRecord(
          params.appApiName,
          params.modelApiName,
          created.id,
          {},
          params.authorizeModel
            ? (targetModelId) => params.authorizeModel?.(targetModelId, "read") ?? Promise.resolve()
            : undefined,
          runtime,
          params.companyId,
          params.actor,
        );
      }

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

      if (!params.skipParentCascade && hasM2oFields) {
        await this.cascadeToParentsInTrx({
          trx,
          childRuntime: runtime,
          childRecords: [created],
          changedChildFields: ["*"],
          actor: params.actor,
          companyId: params.companyId,
          correlationId: params.correlationId,
          depth,
          cascadeDepth,
          budget,
        });
      }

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
    const cascadeDepth = params.cascadeDepth ?? 0;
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

    const hasM2oFields = runtime.fields.some((f) => f.type === "many_to_one");

    if (!params.trx && !hasM2oFields) {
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
            undefined,
            params.bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : undefined,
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
        undefined,
        params.bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : undefined,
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

      if (hasM2oFields) {
        const changedFields = runtime.fields
          .filter((f) => {
            const prev = previous[f.apiName];
            const next = updated[f.apiName];
            if (prev === next) return false;
            if (prev === null || prev === undefined) return next !== null && next !== undefined;
            if (next === null || next === undefined) return true;
            return String(prev) !== String(next);
          })
          .map((f) => f.apiName);

        await this.cascadeToParentsInTrx({
          trx,
          childRuntime: runtime,
          childRecords: [previous, updated],
          changedChildFields: changedFields,
          actor: params.actor,
          companyId: params.companyId,
          correlationId: params.correlationId,
          depth,
          cascadeDepth,
          budget,
        });
      }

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
    const cascadeDepth = params.cascadeDepth ?? 0;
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

    const hasM2oFields = runtime.fields.some((f) => f.type === "many_to_one");

    if (!params.trx && !hasM2oFields) {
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

      if (hasM2oFields) {
        await this.cascadeToParentsInTrx({
          trx,
          childRuntime: runtime,
          childRecords: [previous],
          changedChildFields: ["*"],
          actor: params.actor,
          companyId: params.companyId,
          correlationId: params.correlationId,
          depth,
          cascadeDepth,
          budget,
        });
      }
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
