import type { ErrorCode, ErrorDetail } from "@erp/shared";

export type ActionErrorCode = Extract<
  ErrorCode,
  | "ACTION_NOT_FOUND"
  | "ACTION_NAME_TAKEN"
  | "SCRIPT_NOT_FOUND"
  | "MODEL_NOT_FOUND"
  | "RULE_EXPRESSION_INVALID"
  | "PLAN_STALE"
  | "INVALID_INPUT"
  | "PERMISSION_DENIED"
  | "NO_COMPANY_ACCESS"
  | "RECORD_NOT_FOUND"
>;

export class ActionError extends Error {
  readonly code: ActionErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: ActionErrorCode, message: string, statusCode = 400, details?: ErrorDetail[]) {
    super(message);
    this.name = "ActionError";
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
