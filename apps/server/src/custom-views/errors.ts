export type CustomViewErrorCode =
  "NOT_FOUND" | "NAME_TAKEN" | "COMPILE_ERROR" | "FORBIDDEN" | "INVALID_INPUT";

const STATUS_MAP: Record<CustomViewErrorCode, number> = {
  NOT_FOUND: 404,
  NAME_TAKEN: 409,
  COMPILE_ERROR: 400,
  FORBIDDEN: 403,
  INVALID_INPUT: 400,
};

export class CustomViewError extends Error {
  readonly code: CustomViewErrorCode;
  readonly statusCode: number;

  constructor(code: CustomViewErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "CustomViewError";
    this.code = code;
    this.statusCode = statusCode ?? STATUS_MAP[code];
  }
}
