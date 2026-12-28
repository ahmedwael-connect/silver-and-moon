import type { ErrorCode, ErrorDetail } from "@erp/shared";

export type WizardErrorCode = Extract<
  ErrorCode,
  | "WIZARD_NOT_FOUND"
  | "WIZARD_NAME_TAKEN"
  | "WIZARD_SCRIPT_NAME_TAKEN"
  | "APP_NOT_FOUND"
  | "SCRIPT_NOT_FOUND"
  | "INVALID_FIELD_CONFIG"
  | "PLAN_STALE"
  | "INVALID_INPUT"
  | "PERMISSION_DENIED"
  | "NO_COMPANY_ACCESS"
>;

export class WizardError extends Error {
  readonly code: WizardErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: WizardErrorCode, message: string, statusCode = 400, details?: ErrorDetail[]) {
    super(message);
    this.name = "WizardError";
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
