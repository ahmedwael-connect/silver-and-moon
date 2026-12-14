import type { ErrorCode } from "@erp/shared";

const STATUS_BY_CODE: Partial<Record<ErrorCode, number>> = {
  DB_MANAGER_DISABLED: 403,
  DB_MASTER_PASSWORD_INVALID: 401,
  DB_NAME_INVALID: 400,
  DB_ALREADY_EXISTS: 409,
  DB_NOT_FOUND: 404,
  DB_DELETE_PROTECTED: 403,
  DB_CONFIRMATION_MISMATCH: 400,
  TOO_MANY_ATTEMPTS: 429,
  INVALID_INPUT: 400,
};

export class DbManagerError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly retryAfterSeconds?: number;

  constructor(code: ErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "DbManagerError";
    this.code = code;
    this.statusCode = STATUS_BY_CODE[code] ?? 400;
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }
}
