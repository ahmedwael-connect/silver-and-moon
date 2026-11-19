import type { ErrorDetail } from "@erp/shared";

export type DataErrorCode =
  | "MODEL_NOT_FOUND"
  | "RECORD_NOT_FOUND"
  | "VALIDATION_FAILED"
  | "FILTER_INVALID"
  | "EXPAND_INVALID"
  | "INVALID_QUERY"
  | "INVALID_REFERENCE"
  | "PERMISSION_DENIED"
  | "UNIQUE_VIOLATION"
  | "RECORD_REFERENCED"
  | "MODEL_CHANGED"
  | "INTERNAL_ERROR";

export const DATA_ERROR_STATUS: Record<DataErrorCode, number> = {
  MODEL_NOT_FOUND: 404,
  RECORD_NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  FILTER_INVALID: 400,
  EXPAND_INVALID: 400,
  INVALID_QUERY: 400,
  INVALID_REFERENCE: 400,
  PERMISSION_DENIED: 403,
  UNIQUE_VIOLATION: 409,
  RECORD_REFERENCED: 409,
  MODEL_CHANGED: 409,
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
