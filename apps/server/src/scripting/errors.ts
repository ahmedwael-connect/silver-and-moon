import type { ErrorCode, ErrorDetail } from "@erp/shared";

export type ScriptErrorCode = Extract<
  ErrorCode,
  | "SCRIPT_NOT_FOUND"
  | "SCRIPT_NAME_TAKEN"
  | "SCRIPT_SYNTAX_ERROR"
  | "SCRIPT_FORBIDDEN_CONSTRUCT"
  | "SCRIPT_TIMEOUT"
  | "SCRIPT_MEMORY_LIMIT"
  | "SCRIPT_RUNTIME_ERROR"
  | "SCRIPT_ABORTED"
  | "PLAN_STALE"
  | "INVALID_INPUT"
  | "APP_NOT_FOUND"
  | "MODEL_NOT_FOUND"
>;

export class ScriptError extends Error {
  readonly code: ScriptErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: ScriptErrorCode, message: string, statusCode = 400, details?: ErrorDetail[]) {
    super(message);
    this.name = "ScriptError";
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
