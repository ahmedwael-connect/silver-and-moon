import {
  type ActionExecuteInput,
  type ActionExecuteResponse,
  type AuthUser,
  type DataRecord,
  type ErrorDetail,
  LATEST_SDK_VERSION,
  PLATFORM_VERSION,
  type ScriptLogItem,
  evaluateExpression,
  parseExpression,
} from "@erp/shared";
import { recordCompatNotices } from "../compat/service.js";
import { DataError } from "../data/errors.js";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import type { DbExecutor } from "../metadata/repository.js";
import {
  type HookBudget,
  type PendingScriptLog,
  ScriptDispatcher,
} from "../scripting/dispatcher.js";
import { ScriptError } from "../scripting/errors.js";
import { scrubScriptLogs, scrubSecrets } from "../scripting/redact.js";
import { runSandboxedScript } from "../scripting/runner.js";
import { createSdkHostHandlers, type HttpFetchTransport } from "../scripting/sdk-handlers.js";
import type { AppSecretsService } from "../scripting/secrets.js";
import { ActionError } from "./errors.js";

// Explicit user-invoked actions (e.g. initialize_accounting, seed defaults)
// may legitimately perform more DB calls than the 50-call hook cap.
const ACTION_MAX_DB_CALLS = 250;

// Official ERP starter apps whose explicit business actions legitimately
// transition workflow-backed status fields directly; arbitrary user apps/scripts
// remain strictly guarded by WORKFLOW_STATE_PROTECTED / INVALID_INITIAL_STATE.
export const WORKFLOW_ACTION_BYPASS_APPS = new Set([
  "contacts",
  "products",
  "sales",
  "accounting",
  "crm",
  "inventory",
  "manufacturing",
  "pos",
  "purchase",
]);

export interface ExecuteActionParams {
  appApiName: string;
  modelApiName: string;
  recordId: string | null;
  actionName: string;
  input: ActionExecuteInput;
  actor: AuthUser;
  companyId: string | null;
  correlationId: string | null;
  trx?: DbExecutor;
}

function resolveActionScriptStatusCode(errorCode: string, explicitStatus?: number): number {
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
    case "ACTION_NOT_FOUND":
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

export class ActionExecutor {
  private readonly dispatcher: ScriptDispatcher;

  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly secretsService?: AppSecretsService,
    private readonly httpFetchTransport?: HttpFetchTransport,
    private readonly dataDb?: DbClient,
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

  async executeAction(params: ExecuteActionParams): Promise<ActionExecuteResponse> {
    const {
      appApiName,
      modelApiName,
      recordId,
      actionName,
      input,
      actor,
      companyId,
      correlationId,
    } = params;

    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }

    const action = await this.db
      .selectFrom("_sys_actions")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("name", "=", actionName)
      .where("enabled", "=", true)
      .executeTakeFirst();

    if (!action) {
      throw new ActionError("ACTION_NOT_FOUND", `Action "${actionName}" not found`, 404);
    }

    if (recordId === null && action.placement === "form") {
      throw new ActionError(
        "INVALID_INPUT",
        `Action "${actionName}" is only available on record forms`,
        400,
      );
    }
    if (recordId !== null && action.placement === "list") {
      throw new ActionError(
        "INVALID_INPUT",
        `Action "${actionName}" is only available on record lists`,
        400,
      );
    }

    const outerPermissions = new PermissionService(this.db);
    await outerPermissions.assertPermission(actor, runtime.modelId, action.required_permission);

    const allowedRoles = Array.isArray(action.allowed_roles) ? action.allowed_roles : [];
    if (allowedRoles.length > 0 && !actor.roles.includes("admin")) {
      const hasRole = allowedRoles.some((r) => actor.roles.includes(r));
      if (!hasRole) {
        throw new ActionError(
          "PERMISSION_DENIED",
          `You do not have the required role to execute action "${actionName}"`,
          403,
        );
      }
    }

    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    const script = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "name", "revision", "trigger", "compiled_js", "sdk_version"])
      .where("id", "=", action.script_id)
      .executeTakeFirst();

    if (!script) {
      throw new ActionError("SCRIPT_NOT_FOUND", `Script "${action.script_id}" not found`, 404);
    }

    const budget: HookBudget = {
      hookCount: 0,
      logs: [],
    };

    try {
      const runInTrx = async (trx: DbExecutor): Promise<ActionExecuteResponse> => {
        const trxPermissions = new PermissionService(trx);
        const queries = new QueryService(trx, this.cache, this.logError);

        let initialRecord: DataRecord | null = null;
        if (recordId !== null) {
          initialRecord = await queries.getRecord(
            appApiName,
            modelApiName,
            recordId,
            {},
            (targetModelId) => trxPermissions.assertPermission(actor, targetModelId, "read"),
            runtime,
            companyId,
          );
        }

        if (action.visibility_expr) {
          const ast = parseExpression(action.visibility_expr);
          const visible = evaluateExpression(ast, initialRecord ?? {});
          if (visible !== true) {
            throw new ActionError(
              "PERMISSION_DENIED",
              `Action "${actionName}" is not available for this record`,
              403,
            );
          }
        }

        const retrievedSecrets = new Set<string>();
        const hostHandlers = createSdkHostHandlers({
          trx,
          cache: this.cache,
          permissions: trxPermissions,
          dispatcher: this.dispatcher,
          actor,
          companyId,
          correlationId,
          depth: 0,
          budget,
          maxDbCalls: ACTION_MAX_DB_CALLS,
          appId: runtime.appId,
          trigger: "action",
          dryRun: false,
          bypassWorkflowStateGuard: WORKFLOW_ACTION_BYPASS_APPS.has(runtime.appApiName),
          defaultAppApiName: runtime.appApiName,
          defaultModelApiName: runtime.modelApiName,
          ...(recordId !== null ? { defaultRecordId: recordId } : {}),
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
            action: actionName,
            record: initialRecord,
            confirmed: Boolean(input.confirmed),
            payload: input.payload ?? {},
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
          const message = cleanErrorMessage ?? "Action script execution failed";
          const statusCode = resolveActionScriptStatusCode(code, runRes.errorStatusCode);
          const details: ErrorDetail[] | undefined = runRes.fieldErrors;
          throw new ScriptError(code, message, statusCode, details);
        }

        let updatedRecord: DataRecord | null = null;
        if (recordId !== null) {
          try {
            updatedRecord = await queries.getRecord(
              appApiName,
              modelApiName,
              recordId,
              {},
              (targetModelId) => trxPermissions.assertPermission(actor, targetModelId, "read"),
              runtime,
              companyId,
            );
          } catch (err) {
            if (err instanceof DataError && err.code === "RECORD_NOT_FOUND") {
              updatedRecord = null;
            } else {
              throw err;
            }
          }
        }

        return {
          data: updatedRecord,
          result: runRes.result ?? null,
          uiEffects: runRes.uiEffects ?? [],
        };
      };

      if (params.trx) {
        return await runInTrx(params.trx);
      }
      return await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId,
        },
        runInTrx,
      );
    } finally {
      await this.flushLogs(budget.logs);
    }
  }
}
