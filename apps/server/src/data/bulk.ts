import {
  type AuthUser,
  type BulkOperation,
  type BulkOperationFailure,
  type BulkOperationResult,
  type ErrorDetail,
} from "@erp/shared";
import type { ActionExecutor } from "../actions/executor.js";
import { ActionError } from "../actions/errors.js";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import type { DbExecutor } from "../metadata/repository.js";
import type { ScriptDispatcher } from "../scripting/dispatcher.js";
import { ScriptError } from "../scripting/errors.js";
import { DataError } from "./errors.js";
import { PermissionService } from "./permissions.js";
import type { ModelRuntime, ModelRuntimeCache } from "./runtime.js";
import type { RecordService } from "./service.js";

export class BulkRecordError extends Error implements BulkOperationFailure {
  readonly failedRecordId: string;
  readonly failedIndex: number;
  readonly reason: string;
  readonly code: string;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(params: {
    failedRecordId: string;
    failedIndex: number;
    reason: string;
    code: string;
    statusCode: number;
    details?: ErrorDetail[];
  }) {
    super(params.reason);
    this.name = "BulkRecordError";
    this.failedRecordId = params.failedRecordId;
    this.failedIndex = params.failedIndex;
    this.reason = params.reason;
    this.code = params.code;
    this.statusCode = params.statusCode;
    if (params.details !== undefined) {
      this.details = params.details;
    }
  }
}

function validateBulkPatchFields(runtime: ModelRuntime, patch: Record<string, unknown>): void {
  for (const key of Object.keys(patch)) {
    const field = runtime.fieldsByApiName.get(key);
    if (!field) {
      throw new DataError("INVALID_BULK_PATCH", `Unknown field "${key}" in bulk update patch`);
    }
    if (field.unique) {
      throw new DataError("INVALID_BULK_PATCH", `Unique field "${key}" cannot be updated in bulk`);
    }
    if (field.type === "one_to_many" || field.type === "many_to_many") {
      throw new DataError(
        "INVALID_BULK_PATCH",
        `Virtual relation field "${key}" cannot be updated in bulk`,
      );
    }
    if (runtime.workflow && runtime.workflow.fieldApiName === key) {
      throw new DataError(
        "INVALID_BULK_PATCH",
        `Workflow-protected field "${key}" cannot be updated in bulk`,
      );
    }
  }
}

function extractFailureInfo(err: unknown): {
  code: string;
  reason: string;
  statusCode: number;
  details?: ErrorDetail[];
} {
  if (err instanceof DataError) {
    return {
      code: err.code,
      reason: err.message,
      statusCode: err.statusCode,
      ...(err.details !== undefined ? { details: err.details } : {}),
    };
  }
  if (err instanceof ScriptError) {
    return {
      code: err.code,
      reason: err.message,
      statusCode: err.statusCode,
      ...(err.details !== undefined ? { details: err.details } : {}),
    };
  }
  if (err instanceof ActionError) {
    return {
      code: err.code,
      reason: err.message,
      statusCode: err.statusCode,
    };
  }
  if (err instanceof Error) {
    return {
      code: "INTERNAL_ERROR",
      reason: err.message,
      statusCode: 500,
    };
  }
  return {
    code: "INTERNAL_ERROR",
    reason: "Bulk operation failed",
    statusCode: 500,
  };
}

export interface BulkServiceDeps {
  db: DbClient;
  dataDb?: DbClient;
  cache: ModelRuntimeCache;
  permissions: PermissionService;
  dispatcher: ScriptDispatcher;
  records: RecordService;
  executor: ActionExecutor;
}

export class BulkService {
  private readonly db: DbClient;
  private readonly dataDb?: DbClient;
  private readonly cache: ModelRuntimeCache;
  private readonly permissions: PermissionService;
  private readonly dispatcher: ScriptDispatcher;
  private readonly records: RecordService;
  private readonly executor: ActionExecutor;

  constructor(deps: BulkServiceDeps) {
    this.db = deps.db;
    this.dataDb = deps.dataDb;
    this.cache = deps.cache;
    this.permissions = deps.permissions;
    this.dispatcher = deps.dispatcher;
    this.records = deps.records;
    this.executor = deps.executor;
  }

  async execute(params: {
    appApiName: string;
    modelApiName: string;
    operation: BulkOperation;
    actor: AuthUser;
    companyId: string | null;
    correlationId: string | null;
  }): Promise<BulkOperationResult> {
    const { appApiName, modelApiName, operation, actor, companyId, correlationId } = params;

    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }

    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    if (operation.operation === "update") {
      await this.permissions.assertPermission(actor, runtime.modelId, "update");
      validateBulkPatchFields(runtime, operation.patch);
    } else if (operation.operation === "archive" || operation.operation === "delete") {
      await this.permissions.assertPermission(actor, runtime.modelId, "delete");
    } else if (operation.operation === "restore") {
      await this.permissions.assertAnyPermission(actor, runtime.modelId, ["update", "delete"]);
    }

    const processedIds: string[] = [];

    await withCompanyDbContext(
      {
        db: this.db,
        dataDb: this.dataDb,
        companyId: runtime.scope === "company" ? companyId : null,
      },
      async (trx: DbExecutor) => {
        const trxPermissions = new PermissionService(trx);
        const authorizeModel = (
          targetModelId: string,
          action: "read" | "create" | "update" | "delete",
        ): Promise<void> => trxPermissions.assertPermission(actor, targetModelId, action);

        for (let i = 0; i < operation.ids.length; i += 1) {
          const recordId = operation.ids[i];
          if (!recordId) continue;

          try {
            switch (operation.operation) {
              case "update": {
                await this.dispatcher.updateRecordWithHooks({
                  appApiName,
                  modelApiName,
                  id: recordId,
                  body: operation.patch,
                  actor,
                  runtime,
                  companyId,
                  ifMatch: null,
                  correlationId,
                  trx,
                  authorizeModel,
                });
                break;
              }
              case "archive": {
                await this.records.archiveInTrx(
                  trx,
                  runtime,
                  recordId,
                  actor.id,
                  companyId,
                  null,
                  actor,
                );
                break;
              }
              case "restore": {
                await this.records.restoreInTrx(
                  trx,
                  runtime,
                  recordId,
                  actor.id,
                  companyId,
                  null,
                  actor,
                );
                break;
              }
              case "delete": {
                if (runtime.softDelete) {
                  await this.records.archiveInTrx(
                    trx,
                    runtime,
                    recordId,
                    actor.id,
                    companyId,
                    null,
                    actor,
                  );
                } else {
                  await this.dispatcher.deleteRecordWithHooks({
                    appApiName,
                    modelApiName,
                    id: recordId,
                    actor,
                    runtime,
                    companyId,
                    ifMatch: null,
                    correlationId,
                    trx,
                  });
                }
                break;
              }
              case "action": {
                await this.executor.executeAction({
                  appApiName,
                  modelApiName,
                  recordId,
                  actionName: operation.actionName,
                  input: {
                    payload: operation.payload,
                    confirmed: operation.confirmed,
                  },
                  actor,
                  companyId,
                  correlationId,
                  trx,
                });
                break;
              }
            }
            processedIds.push(recordId);
          } catch (err) {
            if (err instanceof BulkRecordError) {
              throw err;
            }
            const info = extractFailureInfo(err);
            throw new BulkRecordError({
              failedRecordId: recordId,
              failedIndex: i,
              ...info,
            });
          }
        }
      },
    );

    return {
      operation: operation.operation,
      processedCount: processedIds.length,
      recordIds: processedIds,
    };
  }
}
