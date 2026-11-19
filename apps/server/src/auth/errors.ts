export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "TOO_MANY_ATTEMPTS"
  | "CSRF_REJECTED"
  | "LAST_ADMIN"
  | "WEAK_PASSWORD"
  | "EMAIL_TAKEN"
  | "USER_NOT_FOUND";

export const AUTH_ERROR_STATUS: Record<AuthErrorCode, number> = {
  INVALID_CREDENTIALS: 401,
  TOO_MANY_ATTEMPTS: 429,
  CSRF_REJECTED: 403,
  LAST_ADMIN: 409,
  WEAK_PASSWORD: 400,
  EMAIL_TAKEN: 409,
  USER_NOT_FOUND: 404,
};

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly statusCode: number;
  readonly retryAfterSeconds?: number;

  constructor(code: AuthErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.statusCode = AUTH_ERROR_STATUS[code];
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }
}
