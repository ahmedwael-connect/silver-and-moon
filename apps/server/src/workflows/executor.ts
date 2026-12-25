import {
  type AuthUser,
  type DataRecord,
  type ErrorDetail,
  LATEST_SDK_VERSION,
  PLATFORM_VERSION,
  type ScriptLogItem,
  type UiEffect,
  type WorkflowTransitionExecuteInput,
  type WorkflowTransitionExecuteResponse,
  evaluateExpression,
  parseExpression,
} from "@erp/shared";
import { recordCompatNotices } from "../compat/service.js";
import { DataError } from "../data/errors.js";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import { assertValidUuid, type AutomationTriggerHook, RecordService } from "../data/service.js";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import type { DbExecutor } from "../metadata/repository.js";
import { assertFiscalPeriodOpen, assertLedgerBalanceForRecord } from "../ledger/service.js";
import { enqueueMatchingWebhooks } from "../integrations/webhooks.js";
import {
  DEFAULT_MAX_DB_CALLS,
  type HookBudget,
  type PendingScriptLog,
  ScriptDispatcher,
} from "../scripting/dispatcher.js";
import { ScriptError } from "../scripting/errors.js";
import { scrubScriptLogs, scrubSecrets } from "../scripting/redact.js";
import { runSandboxedScript } from "../scripting/runner.js";
import { createSdkHostHandlers, type HttpFetchTransport } from "../scripting/sdk-handlers.js";
import type { AppSecretsService } from "../scripting/secrets.js";
import { WorkflowError } from "./errors.js";

export interface ExecuteWorkflowTransitionParams {
  appApiName: string;
  modelApiName: string;
  recordId: string;
  transitionName: string;
  input: WorkflowTransitionExecuteInput;
  actor: AuthUser;
  companyId: string | null;
  ifMatch: Date | null;
  correlationId: string | null;
}

function resolveTransitionScriptStatusCode(errorCode: string, explicitStatus?: number): number {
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
    case "WORKFLOW_NOT_FOUND":
      return 404;
    case "UNIQUE_VIOLATION":
    case "RECORD_REFERENCED":
    case "RECORD_STATE_LOCKED":
    case "WORKFLOW_STATE_PROTECTED":
    case "RECORD_IMMUTABLE":
    case "FISCAL_PERIOD_LOCKED":
    case "ALREADY_REVERSED":
    case "RECORD_NOT_IMMUTABLE":
      return 409;
    case "UNBALANCED_LEDGER_ENTRY":
      return 422;
    case "RECORD_CHANGED":
      return 412;
    default:
      return 400;
  }
}

export class WorkflowExecutor {
  private readonly dispatcher: ScriptDispatcher;

  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly secretsService?: AppSecretsService,
    private readonly httpFetchTransport?: HttpFetchTransport,
    private readonly dataDb?: DbClient,
    private readonly onAutomationTrigger?: AutomationTriggerHook,
  ) {
    this.dispatcher = new ScriptDispatcher(db, cache, {
      ...(logError ? { logError } : {}),
      ...(secretsService ? { secretsService } : {}),
      ...(httpFetchTransport ? { httpFetchTransport } : {}),
      ...(dataDb ? { dataDb } : {}),
    });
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

  async executeTransition(
    params: ExecuteWorkflowTransitionParams,
  ): Promise<WorkflowTransitionExecuteResponse> {
    const budget: HookBudget = {
      hookCount: 0,
      logs: [],
    };

    try {
      let stateChangePayload: {
        appId: string;
        modelId: string;
        toState: string;
        record: Record<string, unknown>;
        scopedCompanyId: string | null;
      } | null = null;
      const result = await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: params.companyId,
        },
        async (trx) => {
          const res = await this.executeTransitionInTrx(trx, params, budget, 0);
          const runtime = await this.cache.resolveByApiName(
            trx,
            params.appApiName,
            params.modelApiName,
          );
          if (runtime) {
            const transition = runtime.workflows
              .flatMap((wf) => wf.transitions)
              .find((t) => t.name === params.transitionName);
            if (transition) {
              stateChangePayload = {
                appId: runtime.appId,
                modelId: runtime.modelId,
                toState: transition.toState,
                record: res.record as Record<string, unknown>,
                scopedCompanyId: runtime.scope === "company" ? params.companyId : null,
              };
            }
          }
          return res;
        },
      );
      if (this.onAutomationTrigger && stateChangePayload) {
        const payload = stateChangePayload as {
          appId: string;
          modelId: string;
          toState: string;
          record: Record<string, unknown>;
          scopedCompanyId: string | null;
        };
        await this.onAutomationTrigger({
          appId: payload.appId,
          modelId: payload.modelId,
          appApiName: params.appApiName,
          modelApiName: params.modelApiName,
          recordId: params.recordId,
          trigger: "on_state_change",
          record: payload.record,
          toState: payload.toState,
          companyId: payload.scopedCompanyId,
          user: params.actor,
        });
      }
      return result;
    } finally {
      await this.flushLogs(budget.logs);
    }
  }

  async executeTransitionInTrx(
    trx: DbExecutor,
    params: ExecuteWorkflowTransitionParams,
    budget: HookBudget,
    depth = 0,
    options?: { skipConfirm?: boolean; dispatcher?: ScriptDispatcher },
  ): Promise<WorkflowTransitionExecuteResponse> {
    const {
      appApiName,
      modelApiName,
      recordId,
      transitionName,
      input,
      actor,
      companyId,
      ifMatch,
      correlationId,
    } = params;

    assertValidUuid(recordId);

    const runtime = await this.cache.resolveByApiName(trx, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }

    const trxPermissions = new PermissionService(trx);
    await trxPermissions.assertPermission(actor, runtime.modelId, "update");

    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    if (runtime.workflows.length === 0) {
      throw new WorkflowError(
        "WORKFLOW_NOT_FOUND",
        `No active workflow configured for model "${appApiName}.${modelApiName}"`,
        404,
      );
    }

    let workflow = input.workflowId
      ? runtime.workflows.find((w) => w.id === input.workflowId)
      : input.fieldApiName
        ? runtime.workflows.find((w) => w.fieldApiName === input.fieldApiName)
        : runtime.workflows.find((w) => w.transitions.some((tr) => tr.name === transitionName));

    if (!workflow) {
      if (input.workflowId || input.fieldApiName) {
        throw new WorkflowError(
          "WORKFLOW_NOT_FOUND",
          input.workflowId
            ? `Workflow "${input.workflowId}" is not active on model "${appApiName}.${modelApiName}"`
            : `No active workflow found for field "${input.fieldApiName}" on model "${appApiName}.${modelApiName}"`,
          404,
        );
      }
      workflow = runtime.workflow ?? runtime.workflows[0];
    }

    if (!workflow) {
      throw new WorkflowError(
        "WORKFLOW_NOT_FOUND",
        `No active workflow configured for model "${appApiName}.${modelApiName}"`,
        404,
      );
    }

    const transition = workflow.transitions.find((tr) => tr.name === transitionName);
    if (!transition) {
      throw new WorkflowError(
        "INVALID_WORKFLOW_TRANSITION",
        `Transition "${transitionName}" is not defined on this workflow`,
        409,
      );
    }

    const allowedRoles = Array.isArray(transition.allowedRoles) ? transition.allowedRoles : [];
    if (allowedRoles.length > 0 && !actor.roles.includes("admin")) {
      const hasRole = allowedRoles.some((r) => actor.roles.includes(r));
      if (!hasRole) {
        throw new WorkflowError(
          "FORBIDDEN",
          `You do not have the required role to execute transition "${transitionName}"`,
          403,
        );
      }
    }

    const wfField = runtime.fieldsByApiName.get(workflow.fieldApiName);
    if (!wfField) {
      throw new WorkflowError(
        "WORKFLOW_NOT_FOUND",
        `Workflow field "${workflow.fieldApiName}" is not active`,
        404,
      );
    }

    const recordService = new RecordService(trx, this.cache, this.logError);
    const beforeRecord = await recordService.lockRecordForWorkflow(
      trx,
      runtime,
      recordId,
      companyId,
      ifMatch,
    );

    const currentState = String(beforeRecord[workflow.fieldApiName] ?? "");
    if (!transition.fromStates.includes(currentState)) {
      throw new WorkflowError(
        "INVALID_WORKFLOW_TRANSITION",
        `Transition "${transitionName}" is not allowed from state "${currentState}"`,
        409,
      );
    }

    if (transition.guardExpr) {
      const ast = parseExpression(transition.guardExpr);
      const guardResult = evaluateExpression(ast, beforeRecord);
      if (guardResult !== true) {
        throw new WorkflowError(
          "WORKFLOW_GUARD_FAILED",
          `Transition "${transitionName}" guard condition failed`,
          409,
        );
      }
    }

    if (
      runtime.ledgerConfig?.enabled &&
      runtime.ledgerConfig.postedStates.includes(transition.toState)
    ) {
      if (runtime.ledgerConfig.dateField && runtime.scope === "company" && companyId) {
        await assertFiscalPeriodOpen(
          trx,
          companyId,
          beforeRecord[runtime.ledgerConfig.dateField],
          "record date",
        );
      }
      if (runtime.ledgerConfig.balanceCheck) {
        await assertLedgerBalanceForRecord(
          trx,
          this.cache,
          runtime,
          recordId,
          runtime.ledgerConfig,
          companyId,
          actor,
          this.dataDb,
        );
      }
    }

    if (
      !options?.skipConfirm &&
      transition.confirmTitle &&
      transition.confirmMessage &&
      !input.confirmed
    ) {
      return {
        record: beforeRecord,
        uiEffects: [
          {
            type: "confirm",
            title: transition.confirmTitle,
            message: transition.confirmMessage,
          },
        ],
      };
    }

    let uiEffects: UiEffect[] = [];
    const activeDispatcher = options?.dispatcher ?? this.dispatcher;

    if (transition.scriptId) {
      budget.hookCount += 1;
      if (budget.hookCount > 20) {
        throw new ScriptError(
          "SCRIPT_HOOK_BUDGET_EXCEEDED",
          "Request exceeded maximum of 20 script hooks",
          400,
        );
      }

      const script = await trx
        .selectFrom("_sys_scripts")
        .select(["id", "name", "revision", "trigger", "compiled_js", "sdk_version"])
        .where("id", "=", transition.scriptId)
        .executeTakeFirst();

      if (!script) {
        throw new WorkflowError(
          "SCRIPT_NOT_FOUND",
          `Script "${transition.scriptId}" not found`,
          404,
        );
      }

      const retrievedSecrets = new Set<string>();
      const hostHandlers = createSdkHostHandlers({
        trx,
        cache: this.cache,
        permissions: trxPermissions,
        dispatcher: activeDispatcher,
        actor,
        companyId,
        correlationId,
        depth: depth + 1,
        budget,
        maxDbCalls: DEFAULT_MAX_DB_CALLS,
        appId: runtime.appId,
        trigger: "action",
        dryRun: false,
        ...(this.secretsService ? { secretsService: this.secretsService } : {}),
        ...(this.httpFetchTransport ? { httpFetchTransport: this.httpFetchTransport } : {}),
        onSecretRetrieved: (val) => retrievedSecrets.add(val),
        ...(this.logError ? { logError: this.logError } : {}),
      });

      const appRow = await trx
        .selectFrom("_sys_apps")
        .select(["sdk_version"])
        .where("id", "=", runtime.appId)
        .executeTakeFirst();
      const effectiveSdkVersion = script.sdk_version ?? appRow?.sdk_version ?? LATEST_SDK_VERSION;

      const runRes = await runSandboxedScript({
        compiledJs: script.compiled_js,
        sdkVersion: effectiveSdkVersion,
        platformVersion: PLATFORM_VERSION,
        ctx: {
          app: appApiName,
          model: modelApiName,
          trigger: "action",
          action: transition.name,
          record: beforeRecord,
          confirmed: Boolean(input.confirmed),
          payload: {},
          user: {
            id: actor.id,
            roles: actor.roles,
          },
          companyId,
        },
        hostHandlers,
      });

      if (runRes.compatNotices && runRes.compatNotices.length > 0) {
        try {
          await recordCompatNotices(this.db, {
            appId: runtime.appId,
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
        const message = cleanErrorMessage ?? "Workflow transition script failed";
        const statusCode = resolveTransitionScriptStatusCode(code, runRes.errorStatusCode);
        const details: ErrorDetail[] | undefined = runRes.fieldErrors;
        throw new ScriptError(code, message, statusCode, details);
      }

      uiEffects = runRes.uiEffects ?? [];
    }

    await recordService.applyWorkflowStateUpdate(
      trx,
      runtime,
      recordId,
      wfField,
      transition.toState,
      actor.id,
      companyId,
      beforeRecord,
    );

    const queries = new QueryService(trx, this.cache, this.logError);
    const finalRecord: DataRecord = await queries.getRecord(
      appApiName,
      modelApiName,
      recordId,
      {},
      (targetModelId) => trxPermissions.assertPermission(actor, targetModelId, "read"),
      runtime,
      companyId,
    );

    await enqueueMatchingWebhooks(trx, {
      appId: runtime.appId,
      modelId: runtime.modelId,
      appApiName,
      modelApiName,
      event: "workflow.transitioned",
      recordId,
      companyId: runtime.scope === "company" ? companyId : null,
      record: finalRecord,
      previous: beforeRecord,
      transition: {
        name: transitionName,
        from: currentState,
        to: transition.toState,
      },
    });

    return {
      record: finalRecord,
      uiEffects,
    };
  }
}
