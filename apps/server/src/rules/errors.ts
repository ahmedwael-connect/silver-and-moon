import type { ErrorCode, ErrorDetail } from "@erp/shared";

export type RuleErrorCode = Extract<
  ErrorCode,
  | "RULE_NOT_FOUND"
  | "RULE_NAME_TAKEN"
  | "RULE_EXPRESSION_INVALID"
  | "RULE_CYCLE_DETECTED"
  | "RULE_VALIDATION_FAILED"
  | "PLAN_STALE"
  | "INVALID_INPUT"
  | "MODEL_NOT_FOUND"
>;

export class RuleError extends Error {
  readonly code: RuleErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: RuleErrorCode, message: string, statusCode = 400, details?: ErrorDetail[]) {
    super(message);
    this.name = "RuleError";
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
