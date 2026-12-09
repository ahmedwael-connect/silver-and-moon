import type { ErrorCode, ErrorDetail } from "@erp/shared";

export class AppSettingError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[];

  constructor(code: ErrorCode, message: string, statusCode = 400, details?: ErrorDetail[]) {
    super(message);
    this.name = "AppSettingError";
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
