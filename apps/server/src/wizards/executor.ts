import {
  type ActionExecuteResponse,
  type AuthUser,
  type DynamicFieldOverride,
  type ErrorDetail,
  extractSelectOptions,
  type FieldChangeInput,
  type FieldChangeResponse,
  LATEST_SDK_VERSION,
  type OnLoadInput,
  type OnLoadResponse,
  PLATFORM_VERSION,
  type ScriptLogItem,
  type UiEffect,
  validateBooleanValue,
  validateCalendarDate,
  validateDecimalString,
  validateIsoDatetime,
  validateSafeInteger,
  validateSelectOption,
  validateTextValue,
  validateUuid,
  type WizardField,
  type WizardSubmitInput,
} from "@erp/shared";
import { recordCompatNotices } from "../compat/service.js";
import { DataError } from "../data/errors.js";
import { PermissionService } from "../data/permissions.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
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
import { WORKFLOW_ACTION_BYPASS_APPS } from "../actions/executor.js";
import { WizardError } from "./errors.js";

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveScriptStatusCode(errorCode: string, explicitStatus?: number): number {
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
    case "WIZARD_NOT_FOUND":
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

function validateWizardValues(
  fields: readonly WizardField[],
  rawValues: Record<string, unknown>,
): Record<string, unknown> {
  const validated: Record<string, unknown> = {};
  const details: ErrorDetail[] = [];

  for (const field of fields) {
    const raw = rawValues[field.apiName];
    const isEmpty =
      raw === undefined ||
      raw === null ||
      raw === "" ||
      (field.type === "text" && typeof raw === "string" && raw.trim().length === 0);

    if (isEmpty) {
      if (field.required) {
        details.push({
          field: field.apiName,
          code: "REQUIRED",
          message: `Field "${field.apiName}" is required`,
        });
      } else {
        validated[field.apiName] = null;
      }
      continue;
    }

    let result: { ok: true; value: unknown } | { ok: false; code: string; message: string };

    switch (field.type) {
      case "text":
        result = validateTextValue(raw);
        break;
      case "number":
        result = validateSafeInteger(raw, { allowString: true });
        break;
      case "decimal":
        result = validateDecimalString(raw, {
          precision: typeof field.config.precision === "number" ? field.config.precision : 18,
          scale: typeof field.config.scale === "number" ? field.config.scale : 4,
          allowNumber: true,
        });
        break;
      case "boolean":
        result = validateBooleanValue(raw === "true" ? true : raw === "false" ? false : raw);
        break;
      case "date":
        result = validateCalendarDate(raw);
        break;
      case "datetime":
        result = validateIsoDatetime(raw);
        break;
      case "select":
        result = validateSelectOption(
          raw,
          new Set(extractSelectOptions(field.config).map((o) => o.value)),
        );
        break;
      case "image":
      case "file":
      case "many_to_one":
        result = validateUuid(raw);
        break;
      case "one_to_many":
      case "many_to_many":
        continue;
    }

    if (!result.ok) {
      details.push({
        field: field.apiName,
        code: result.code,
        message: result.message,
      });
    } else {
      validated[field.apiName] = result.value;
    }
  }

  if (details.length > 0) {
    throw new DataError("VALIDATION_FAILED", "Validation failed", details);
  }

  return validated;
}

export interface SubmitWizardParams {
  appApiName: string;
  wizardName: string;
  input: WizardSubmitInput;
  actor: AuthUser;
  companyId: string | null;
  correlationId: string | null;
}

export interface RunFieldChangeParams {
  appApiName: string;
  modelApiName: string;
  input: FieldChangeInput;
  actor: AuthUser;
  companyId: string | null;
  correlationId: string | null;
}

export class WizardExecutor {
  private readonly dispatcher: ScriptDispatcher;

  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly dataDb?: DbClient,
    private readonly secretsService?: AppSecretsService,
    private readonly httpFetchTransport?: HttpFetchTransport,
  ) {
    this.dispatcher = new ScriptDispatcher(db, cache, {
      ...(logError ? { logError } : {}),
      ...(dataDb ? { dataDb } : {}),
      ...(secretsService ? { secretsService } : {}),
      ...(httpFetchTransport ? { httpFetchTransport } : {}),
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

  async submitWizard(params: SubmitWizardParams): Promise<ActionExecuteResponse> {
    const { appApiName, wizardName, input, actor, companyId, correlationId } = params;

    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id", "sdk_version"])
      .where("api_name", "=", appApiName)
      .executeTakeFirst();

    if (!app) {
      throw new WizardError("APP_NOT_FOUND", `App "${appApiName}" was not found`, 404);
    }

    const wizard = await this.db
      .selectFrom("_sys_wizards")
      .selectAll()
      .where("app_id", "=", app.id)
      .where("name", "=", wizardName)
      .where("enabled", "=", true)
      .executeTakeFirst();

    if (!wizard) {
      throw new WizardError("WIZARD_NOT_FOUND", `Wizard "${wizardName}" was not found`, 404);
    }

    const allowedRoles = Array.isArray(wizard.allowed_roles) ? wizard.allowed_roles : [];
    if (allowedRoles.length > 0 && !actor.roles.includes("admin")) {
      const hasRole = allowedRoles.some((r) => actor.roles.includes(r));
      if (!hasRole) {
        throw new WizardError(
          "PERMISSION_DENIED",
          `You do not have the required role to submit wizard "${wizardName}"`,
          403,
        );
      }
    }

    const fields = Array.isArray(wizard.fields) ? wizard.fields : [];
    const validatedValues = validateWizardValues(fields, input.values ?? {});

    const script = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "name", "revision", "trigger", "compiled_js", "sdk_version"])
      .where("id", "=", wizard.script_id)
      .executeTakeFirst();

    if (!script) {
      throw new WizardError("SCRIPT_NOT_FOUND", `Script "${wizard.script_id}" not found`, 404);
    }

    const budget: HookBudget = {
      hookCount: 0,
      logs: [],
    };

    try {
      return await withCompanyDbContext(
        { db: this.db, dataDb: this.dataDb, companyId },
        async (trx) => {
          const trxPermissions = new PermissionService(trx);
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
            maxDbCalls: DEFAULT_MAX_DB_CALLS,
            appId: wizard.app_id,
            trigger: "action",
            dryRun: false,
            bypassWorkflowStateGuard: WORKFLOW_ACTION_BYPASS_APPS.has(appApiName),
            ...(this.secretsService ? { secretsService: this.secretsService } : {}),
            ...(this.httpFetchTransport ? { httpFetchTransport: this.httpFetchTransport } : {}),
            onSecretRetrieved: (val) => retrievedSecrets.add(val),
            ...(this.logError ? { logError: this.logError } : {}),
          });

          const effectiveSdkVersion = script.sdk_version ?? app.sdk_version ?? LATEST_SDK_VERSION;
          const runRes = await runSandboxedScript({
            compiledJs: script.compiled_js,
            sdkVersion: effectiveSdkVersion,
            platformVersion: PLATFORM_VERSION,
            ctx: {
              app: appApiName,
              trigger: "action",
              wizard: validatedValues,
              model: input.model ?? null,
              recordId: input.recordId ?? null,
              confirmed: Boolean(input.confirmed),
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
                appId: wizard.app_id,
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
            const message = cleanErrorMessage ?? "Wizard script execution failed";
            const statusCode = resolveScriptStatusCode(code, runRes.errorStatusCode);
            const details: ErrorDetail[] | undefined = runRes.fieldErrors;
            throw new ScriptError(code, message, statusCode, details);
          }

          return {
            data: null,
            result: runRes.result ?? null,
            uiEffects: runRes.uiEffects ?? [],
          };
        },
      );
    } finally {
      await this.flushLogs(budget.logs);
    }
  }

  async runFieldChange(params: RunFieldChangeParams): Promise<FieldChangeResponse> {
    const { appApiName, modelApiName, input, actor, companyId, correlationId } = params;

    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }

    const outerPermissions = new PermissionService(this.db);
    await outerPermissions.assertPermission(actor, runtime.modelId, "read");

    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    const scripts = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "name", "revision", "trigger", "watch_fields", "compiled_js", "sdk_version"])
      .where("model_id", "=", runtime.modelId)
      .where("trigger", "=", "field_change")
      .where("enabled", "=", true)
      .orderBy("name", "asc")
      .execute();

    const matching = scripts.filter(
      (s) =>
        s.watch_fields === null ||
        (Array.isArray(s.watch_fields) && s.watch_fields.includes(input.field)),
    );

    const mergedValues: Record<string, unknown> = { ...(input.values ?? {}) };
    if (matching.length === 0) {
      return { values: mergedValues, uiEffects: [] };
    }

    const budget: HookBudget = {
      hookCount: 0,
      logs: [],
    };
    const nowIso = new Date().toISOString();
    const allEffects: UiEffect[] = [];
    const fieldOverrides: Record<string, DynamicFieldOverride> = {};

    try {
      await withCompanyDbContext({ db: this.db, dataDb: this.dataDb, companyId }, async (trx) => {
        const trxPermissions = new PermissionService(trx);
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
          maxDbCalls: DEFAULT_MAX_DB_CALLS,
          readOnly: true,
          appId: runtime.appId,
          trigger: "field_change",
          dryRun: false,
          ...(this.logError ? { logError: this.logError } : {}),
        });

        const appRow = await trx
          .selectFrom("_sys_apps")
          .select(["sdk_version"])
          .where("id", "=", runtime.appId)
          .executeTakeFirst();
        const appSdkVersion = appRow?.sdk_version ?? LATEST_SDK_VERSION;

        for (const script of matching) {
          const runRes = await runSandboxedScript({
            compiledJs: script.compiled_js,
            sdkVersion: script.sdk_version ?? appSdkVersion,
            platformVersion: PLATFORM_VERSION,
            ctx: {
              app: appApiName,
              model: modelApiName,
              trigger: "field_change",
              field: input.field,
              changedField: input.field,
              record: mergedValues,
              recordId: input.recordId ?? null,
              user: {
                id: actor.id,
                roles: actor.roles,
              },
              companyId,
            },
            hostHandlers,
            nowIso,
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
            errorMessage: runRes.errorMessage,
            logs: runRes.logs,
          });

          if (runRes.status !== "ok") {
            const code = runRes.errorCode ?? "SCRIPT_RUNTIME_ERROR";
            const message = runRes.errorMessage ?? "Field change script execution failed";
            const statusCode = resolveScriptStatusCode(code, runRes.errorStatusCode);
            const details: ErrorDetail[] | undefined = runRes.fieldErrors;
            throw new ScriptError(code, message, statusCode, details);
          }

          if (isPlainObject(runRes.result)) {
            for (const [key, val] of Object.entries(runRes.result)) {
              if (!BLOCKED_SYSTEM_FIELDS.has(key)) {
                mergedValues[key] = val;
              }
            }
          }

          if (Array.isArray(runRes.uiEffects)) {
            for (const eff of runRes.uiEffects) {
              if (allEffects.length < 20) {
                allEffects.push(eff);
              }
            }
          }

          if (runRes.fieldOverrides) {
            for (const [fieldKey, override] of Object.entries(runRes.fieldOverrides)) {
              fieldOverrides[fieldKey] = {
                ...fieldOverrides[fieldKey],
                ...override,
              };
            }
          }
        }
      });

      return {
        values: mergedValues,
        uiEffects: allEffects,
        ...(Object.keys(fieldOverrides).length > 0 ? { fieldOverrides } : {}),
      };
    } finally {
      await this.flushLogs(budget.logs);
    }
  }

  async runOnLoad(params: {
    appApiName: string;
    modelApiName: string;
    input: OnLoadInput;
    actor: AuthUser;
    companyId: string | null;
    correlationId: string | null;
  }): Promise<OnLoadResponse> {
    const { appApiName, modelApiName, input, actor, companyId, correlationId } = params;
    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }

    const permissions = new PermissionService(this.db);
    await permissions.assertPermission(actor, runtime.modelId, "read");
    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    const scripts = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "name", "revision", "trigger", "compiled_js", "sdk_version"])
      .where("model_id", "=", runtime.modelId)
      .where("trigger", "=", "on_load")
      .where("enabled", "=", true)
      .orderBy("created_at", "asc")
      .orderBy("id", "asc")
      .execute();

    if (scripts.length === 0) {
      return {
        updates: {},
        fieldOverrides: {},
      };
    }

    const mergedRecord: Record<string, unknown> = { ...input.values };
    const updates: Record<string, unknown> = {};
    const fieldOverrides: Record<string, DynamicFieldOverride> = {};
    const allEffects: UiEffect[] = [];
    const budget: HookBudget = { hookCount: 0, logs: [] };
    const nowIso = new Date().toISOString();

    try {
      await withCompanyDbContext({ db: this.db, dataDb: this.dataDb, companyId }, async (trx) => {
        const trxPermissions = new PermissionService(trx);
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
          maxDbCalls: DEFAULT_MAX_DB_CALLS,
          readOnly: true,
          appId: runtime.appId,
          trigger: "on_load",
          dryRun: false,
          ...(this.logError ? { logError: this.logError } : {}),
        });

        const appRow = await trx
          .selectFrom("_sys_apps")
          .select(["sdk_version"])
          .where("id", "=", runtime.appId)
          .executeTakeFirst();
        const appSdkVersion = appRow?.sdk_version ?? LATEST_SDK_VERSION;

        for (const script of scripts) {
          const runRes = await runSandboxedScript({
            compiledJs: script.compiled_js,
            sdkVersion: script.sdk_version ?? appSdkVersion,
            platformVersion: PLATFORM_VERSION,
            ctx: {
              app: appApiName,
              model: modelApiName,
              trigger: "on_load",
              record: mergedRecord,
              recordId: input.recordId ?? null,
              user: {
                id: actor.id,
                roles: actor.roles,
              },
              companyId,
            },
            hostHandlers,
            nowIso,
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
            errorMessage: runRes.errorMessage,
            logs: runRes.logs,
          });

          if (runRes.status !== "ok") {
            const code = runRes.errorCode ?? "SCRIPT_RUNTIME_ERROR";
            const message = runRes.errorMessage ?? "On-load script execution failed";
            const statusCode = resolveScriptStatusCode(code, runRes.errorStatusCode);
            const details: ErrorDetail[] | undefined = runRes.fieldErrors;
            throw new ScriptError(code, message, statusCode, details);
          }

          if (isPlainObject(runRes.result)) {
            for (const [key, val] of Object.entries(runRes.result)) {
              if (!BLOCKED_SYSTEM_FIELDS.has(key)) {
                mergedRecord[key] = val;
                updates[key] = val;
              }
            }
          }

          if (Array.isArray(runRes.uiEffects)) {
            for (const eff of runRes.uiEffects) {
              if (allEffects.length < 20) {
                allEffects.push(eff);
              }
            }
          }

          if (runRes.fieldOverrides) {
            for (const [fieldKey, override] of Object.entries(runRes.fieldOverrides)) {
              fieldOverrides[fieldKey] = {
                ...fieldOverrides[fieldKey],
                ...override,
              };
            }
          }
        }
      });

      return {
        updates,
        fieldOverrides,
        ...(allEffects.length > 0 ? { uiEffects: allEffects } : {}),
      };
    } finally {
      await this.flushLogs(budget.logs);
    }
  }
}
