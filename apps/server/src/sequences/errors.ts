import type { ErrorCode, ErrorDetail } from "@erp/shared";

export type SequenceErrorCode = Extract<
  ErrorCode,
  | "SEQUENCE_NOT_FOUND"
  | "SEQUENCE_NAME_TAKEN"
  | "SEQUENCE_DISABLED"
  | "APP_NOT_FOUND"
  | "PLAN_STALE"
  | "INVALID_INPUT"
>;

export class SequenceError extends Error {
  readonly code: SequenceErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: SequenceErrorCode, message: string, statusCode = 400, details?: ErrorDetail[]) {
    super(message);
    this.name = "SequenceError";
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
