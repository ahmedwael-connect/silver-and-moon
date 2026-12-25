export type DocConversionErrorCode =
  | "DOC_CONVERSION_NOT_FOUND"
  | "DOC_CONVERSION_NAME_TAKEN"
  | "INVALID_CONVERSION_STATE"
  | "OVER_CONVERSION_NOT_ALLOWED"
  | "CONVERSION_ALREADY_COMPLETED"
  | "INVALID_CONVERSION_INPUT"
  | "RECORD_CHANGED";

const STATUS_MAP: Record<DocConversionErrorCode, number> = {
  DOC_CONVERSION_NOT_FOUND: 404,
  DOC_CONVERSION_NAME_TAKEN: 409,
  INVALID_CONVERSION_STATE: 409,
  OVER_CONVERSION_NOT_ALLOWED: 409,
  CONVERSION_ALREADY_COMPLETED: 409,
  INVALID_CONVERSION_INPUT: 400,
  RECORD_CHANGED: 409,
};

export class DocConversionError extends Error {
  readonly code: DocConversionErrorCode;
  readonly statusCode: number;

  constructor(code: DocConversionErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "DocConversionError";
    this.code = code;
    this.statusCode = statusCode ?? STATUS_MAP[code];
  }
}
