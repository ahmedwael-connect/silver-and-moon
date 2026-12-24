import type { ErrorDetail } from "@erp/shared";

export type MetadataErrorCode =
  | "INVALID_API_NAME"
  | "RESERVED_FIELD_NAME"
  | "VALIDATION_FAILED"
  | "INVALID_FIELD_CONFIG"
  | "INVALID_INPUT"
  | "APP_NAME_TAKEN"
  | "APP_NOT_FOUND"
  | "MODEL_NAME_TAKEN"
  | "MODEL_NOT_FOUND"
  | "MODEL_ARCHIVED"
  | "MODEL_REFERENCED"
  | "FIELD_NAME_TAKEN"
  | "RELATION_TARGET_NOT_FOUND"
  | "PLAN_BLOCKED"
  | "PLAN_STALE"
  | "ACKNOWLEDGEMENT_REQUIRED"
  | "PREFLIGHT_FAILED"
  | "LOCK_TIMEOUT"
  | "STATEMENT_TIMEOUT"
  | "POST_APPLY_DRIFT"
  | "UNSUPPORTED_CONVERSION"
  | "SCOPE_IMMUTABLE"
  | "SHARED_REFERENCES_COMPANY_MODEL"
  | "SETTINGS_INVALID"
  | "INDEX_NOT_FOUND"
  | "INDEX_NAME_TAKEN";

export const ERROR_HTTP_STATUS: Record<MetadataErrorCode, number> = {
  INVALID_API_NAME: 400,
  RESERVED_FIELD_NAME: 400,
  VALIDATION_FAILED: 400,
  INVALID_FIELD_CONFIG: 400,
  INVALID_INPUT: 400,
  RELATION_TARGET_NOT_FOUND: 400,
  PLAN_BLOCKED: 400,
  ACKNOWLEDGEMENT_REQUIRED: 400,
  PREFLIGHT_FAILED: 400,
  UNSUPPORTED_CONVERSION: 400,
  SCOPE_IMMUTABLE: 400,
  SHARED_REFERENCES_COMPANY_MODEL: 400,
  SETTINGS_INVALID: 400,
  APP_NOT_FOUND: 404,
  MODEL_NOT_FOUND: 404,
  INDEX_NOT_FOUND: 404,
  STATEMENT_TIMEOUT: 504,
  APP_NAME_TAKEN: 409,
  MODEL_NAME_TAKEN: 409,
  FIELD_NAME_TAKEN: 409,
  INDEX_NAME_TAKEN: 409,
  PLAN_STALE: 409,
  MODEL_REFERENCED: 409,
  MODEL_ARCHIVED: 409,
  LOCK_TIMEOUT: 423,
  POST_APPLY_DRIFT: 500,
};

export class MetadataError extends Error {
  readonly code: MetadataErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: MetadataErrorCode, message: string, details?: ErrorDetail[]) {
    super(message);
    this.name = "MetadataError";
    this.code = code;
    this.statusCode = ERROR_HTTP_STATUS[code];
    if (details !== undefined) {
      this.details = details;
    }
  }
}
