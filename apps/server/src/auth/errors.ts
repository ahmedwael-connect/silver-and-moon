import type { ErrorDetail } from "@erp/shared";

export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "TOO_MANY_ATTEMPTS"
  | "SERVER_BUSY"
  | "CSRF_REJECTED"
  | "LAST_ADMIN"
  | "WEAK_PASSWORD"
  | "EMAIL_TAKEN"
  | "USER_NOT_FOUND"
  | "SESSION_NOT_FOUND"
  | "COMPANY_NOT_FOUND"
  | "COMPANY_CODE_TAKEN"
  | "LAST_COMPANY"
  | "INVALID_COMPANY_ID"
  | "COMPANY_FORBIDDEN"
  | "COMPANY_INACTIVE"
  | "NO_COMPANY_ACCESS"
  | "INVALID_INPUT"
  | "VALIDATION_FAILED";

export const AUTH_ERROR_STATUS: Record<AuthErrorCode, number> = {
  INVALID_CREDENTIALS: 401,
  TOO_MANY_ATTEMPTS: 429,
  SERVER_BUSY: 503,
  CSRF_REJECTED: 403,
  LAST_ADMIN: 409,
  WEAK_PASSWORD: 400,
  EMAIL_TAKEN: 409,
  USER_NOT_FOUND: 404,
  SESSION_NOT_FOUND: 404,
  COMPANY_NOT_FOUND: 404,
  COMPANY_CODE_TAKEN: 409,
  LAST_COMPANY: 409,
  INVALID_COMPANY_ID: 400,
  COMPANY_FORBIDDEN: 403,
  COMPANY_INACTIVE: 403,
  NO_COMPANY_ACCESS: 403,
  INVALID_INPUT: 400,
  VALIDATION_FAILED: 400,
};

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly statusCode: number;
  readonly retryAfterSeconds?: number;
  readonly details?: ErrorDetail[];

  constructor(
    code: AuthErrorCode,
    message: string,
    retryAfterSeconds?: number,
    details?: ErrorDetail[],
  ) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.statusCode = AUTH_ERROR_STATUS[code];
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds;
    }
    if (details !== undefined) {
      this.details = details;
    }
  }
}
