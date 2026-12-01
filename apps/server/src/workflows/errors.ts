import type { ErrorCode, ErrorDetail } from "@erp/shared";

export type WorkflowErrorCode = Extract<
  ErrorCode,
  | "WORKFLOW_NOT_FOUND"
  | "WORKFLOW_STATE_PROTECTED"
  | "RECORD_STATE_LOCKED"
  | "INVALID_WORKFLOW_TRANSITION"
  | "WORKFLOW_GUARD_FAILED"
  | "INVALID_INITIAL_STATE"
  | "MODEL_NOT_FOUND"
  | "SCRIPT_NOT_FOUND"
  | "RULE_EXPRESSION_INVALID"
  | "PLAN_STALE"
  | "INVALID_INPUT"
  | "PERMISSION_DENIED"
  | "FORBIDDEN"
  | "NO_COMPANY_ACCESS"
  | "RECORD_NOT_FOUND"
  | "RECORD_CHANGED"
  | "RECORD_ARCHIVED"
>;

export class WorkflowError extends Error {
  readonly code: WorkflowErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: WorkflowErrorCode, message: string, statusCode = 400, details?: ErrorDetail[]) {
    super(message);
    this.name = "WorkflowError";
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
