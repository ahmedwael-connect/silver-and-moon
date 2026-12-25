import type { ErrorDetail } from "@erp/shared";
import { fkConstraintName, uqConstraintName } from "../metadata/ids.js";
import type { ModelRuntime } from "./runtime.js";

export type DataErrorCode =
  | "MODEL_NOT_FOUND"
  | "RECORD_NOT_FOUND"
  | "RECORD_CHANGED"
  | "RECORD_ARCHIVED"
  | "RECORD_NOT_ARCHIVED"
  | "SOFT_DELETE_NOT_ENABLED"
  | "WORKFLOW_STATE_PROTECTED"
  | "RECORD_STATE_LOCKED"
  | "RECORD_IMMUTABLE"
  | "FISCAL_PERIOD_LOCKED"
  | "UNBALANCED_LEDGER_ENTRY"
  | "ALREADY_REVERSED"
  | "RECORD_NOT_IMMUTABLE"
  | "INVALID_INITIAL_STATE"
  | "VALIDATION_FAILED"
  | "FILTER_INVALID"
  | "EXPAND_INVALID"
  | "INVALID_QUERY"
  | "INVALID_BULK_PATCH"
  | "INVALID_REFERENCE"
  | "PERMISSION_DENIED"
  | "FIELD_ACCESS_DENIED"
  | "RECORD_RULE_NOT_FOUND"
  | "INVALID_COMPANY_ID"
  | "COMPANY_FORBIDDEN"
  | "COMPANY_INACTIVE"
  | "NO_COMPANY_ACCESS"
  | "ADMIN_ROLE_PROTECTED"
  | "UNIQUE_VIOLATION"
  | "RECORD_REFERENCED"
  | "MODEL_CHANGED"
  | "CSV_INVALID"
  | "CSV_TOO_LARGE"
  | "IMPORT_VALIDATION_FAILED"
  | "RELATION_DOMAIN_VIOLATION"
  | "RELATION_UNLINK_NOT_NULLABLE"
  | "GALLERY_APP_UNINSTALLED"
  | "INTERNAL_ERROR";

export const DATA_ERROR_STATUS: Record<DataErrorCode, number> = {
  MODEL_NOT_FOUND: 404,
  RECORD_NOT_FOUND: 404,
  RECORD_CHANGED: 412,
  RECORD_ARCHIVED: 409,
  RECORD_NOT_ARCHIVED: 409,
  SOFT_DELETE_NOT_ENABLED: 400,
  WORKFLOW_STATE_PROTECTED: 409,
  RECORD_STATE_LOCKED: 409,
  RECORD_IMMUTABLE: 409,
  FISCAL_PERIOD_LOCKED: 409,
  UNBALANCED_LEDGER_ENTRY: 422,
  ALREADY_REVERSED: 409,
  RECORD_NOT_IMMUTABLE: 409,
  INVALID_INITIAL_STATE: 400,
  VALIDATION_FAILED: 400,
  FILTER_INVALID: 400,
  EXPAND_INVALID: 400,
  INVALID_QUERY: 400,
  INVALID_BULK_PATCH: 400,
  INVALID_REFERENCE: 400,
  PERMISSION_DENIED: 403,
  FIELD_ACCESS_DENIED: 403,
  RECORD_RULE_NOT_FOUND: 404,
  INVALID_COMPANY_ID: 400,
  COMPANY_FORBIDDEN: 403,
  COMPANY_INACTIVE: 403,
  NO_COMPANY_ACCESS: 403,
  ADMIN_ROLE_PROTECTED: 403,
  UNIQUE_VIOLATION: 409,
  RECORD_REFERENCED: 409,
  MODEL_CHANGED: 409,
  CSV_INVALID: 400,
  CSV_TOO_LARGE: 413,
  IMPORT_VALIDATION_FAILED: 400,
  RELATION_DOMAIN_VIOLATION: 422,
  RELATION_UNLINK_NOT_NULLABLE: 422,
  GALLERY_APP_UNINSTALLED: 404,
  INTERNAL_ERROR: 500,
};

export class DataError extends Error {
  readonly code: DataErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: DataErrorCode, message: string, details?: ErrorDetail[]) {
    super(message);
    this.name = "DataError";
    this.code = code;
    this.statusCode = DATA_ERROR_STATUS[code];
    if (details !== undefined) {
      this.details = details;
    }
  }
}

interface PgLikeError {
  code?: string;
  constraint?: string;
}

function asPgError(err: unknown): PgLikeError {
  if (typeof err === "object" && err !== null) {
    const record = err as Record<string, unknown>;
    return {
      code: typeof record.code === "string" ? record.code : undefined,
      constraint: typeof record.constraint === "string" ? record.constraint : undefined,
    };
  }
  return {};
}

export function isUndefinedSchemaError(err: unknown): boolean {
  const { code } = asPgError(err);
  return code === "42703" || code === "42P01";
}

export function mapPgError(
  err: unknown,
  runtime: ModelRuntime,
  operation: "insert" | "update" | "delete" | "read",
  logError?: (err: unknown) => void,
): DataError {
  if (err instanceof DataError) {
    return err;
  }

  const { code, constraint } = asPgError(err);

  if (code === "23505") {
    const matched = constraint
      ? runtime.fields.find((f) => uqConstraintName(f.id) === constraint)
      : undefined;
    const details: ErrorDetail[] = matched
      ? [
          {
            field: matched.apiName,
            code: "UNIQUE_VIOLATION",
            message: `Value for "${matched.apiName}" must be unique`,
          },
        ]
      : [{ code: "UNIQUE_VIOLATION", message: "Unique constraint violated" }];
    return new DataError("UNIQUE_VIOLATION", "Unique constraint violated", details);
  }

  if (code === "23503") {
    if (operation === "delete") {
      return new DataError("RECORD_REFERENCED", "Record is referenced by another record");
    }
    const matched = constraint
      ? runtime.fields.find((f) => fkConstraintName(f.id) === constraint)
      : undefined;
    const details: ErrorDetail[] | undefined = matched
      ? [
          {
            field: matched.apiName,
            code: "INVALID_REFERENCE",
            message: `Referenced record for "${matched.apiName}" does not exist`,
          },
        ]
      : undefined;
    return new DataError("INVALID_REFERENCE", "Referenced record does not exist", details);
  }

  if (code === "23502") {
    return new DataError("VALIDATION_FAILED", "Required field cannot be null");
  }

  if (code === "42703" || code === "42P01") {
    return new DataError("MODEL_CHANGED", "Model schema changed; please retry");
  }

  logError?.(err);
  return new DataError("INTERNAL_ERROR", "An internal database error occurred");
}
