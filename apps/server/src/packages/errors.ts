export type PackageErrorCode =
  | "PACKAGE_INVALID"
  | "PACKAGE_MISSING_DEPENDENCY"
  | "PACKAGE_DOWNGRADE_BLOCKED"
  | "PACKAGE_CONFIRMATION_REQUIRED"
  | "PACKAGE_SCOPE_CONFLICT"
  | "PACKAGE_NOT_FOUND"
  | "APP_NOT_FOUND";

export const PACKAGE_ERROR_HTTP_STATUS: Record<PackageErrorCode, number> = {
  PACKAGE_INVALID: 400,
  PACKAGE_MISSING_DEPENDENCY: 400,
  PACKAGE_DOWNGRADE_BLOCKED: 409,
  PACKAGE_CONFIRMATION_REQUIRED: 409,
  PACKAGE_SCOPE_CONFLICT: 409,
  PACKAGE_NOT_FOUND: 404,
  APP_NOT_FOUND: 404,
};

export class PackageError extends Error {
  readonly code: PackageErrorCode;
  readonly statusCode: number;

  constructor(code: PackageErrorCode, message: string) {
    super(message);
    this.name = "PackageError";
    this.code = code;
    this.statusCode = PACKAGE_ERROR_HTTP_STATUS[code];
  }
}
