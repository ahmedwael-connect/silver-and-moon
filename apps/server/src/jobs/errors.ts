import type { ErrorCode, ErrorDetail } from "@erp/shared";

export type JobErrorCode = Extract<
  ErrorCode,
  | "JOB_NOT_FOUND"
  | "JOB_INVALID_STATE"
  | "SCHEDULE_NOT_FOUND"
  | "SCHEDULE_NAME_TAKEN"
  | "INVALID_CRON_EXPRESSION"
  | "SCRIPT_NOT_FOUND"
  | "APP_NOT_FOUND"
  | "COMPANY_NOT_FOUND"
  | "PLAN_STALE"
  | "INVALID_INPUT"
  | "FORBIDDEN"
>;

export class JobError extends Error {
  readonly code: JobErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: JobErrorCode, message: string, statusCode = 400, details?: ErrorDetail[]) {
    super(message);
    this.name = "JobError";
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
