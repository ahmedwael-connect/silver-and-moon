export type MetadataErrorCode =
  | "INVALID_API_NAME"
  | "RESERVED_FIELD_NAME"
  | "INVALID_FIELD_CONFIG"
  | "INVALID_INPUT"
  | "APP_NAME_TAKEN"
  | "APP_NOT_FOUND"
  | "MODEL_NAME_TAKEN"
  | "MODEL_NOT_FOUND"
  | "FIELD_NAME_TAKEN"
  | "RELATION_TARGET_NOT_FOUND";

const ERROR_HTTP_STATUS: Record<MetadataErrorCode, number> = {
  INVALID_API_NAME: 400,
  RESERVED_FIELD_NAME: 400,
  INVALID_FIELD_CONFIG: 400,
  INVALID_INPUT: 400,
  APP_NOT_FOUND: 404,
  MODEL_NOT_FOUND: 404,
  RELATION_TARGET_NOT_FOUND: 400,
  APP_NAME_TAKEN: 409,
  MODEL_NAME_TAKEN: 409,
  FIELD_NAME_TAKEN: 409,
};

export class MetadataError extends Error {
  readonly code: MetadataErrorCode;
  readonly statusCode: number;

  constructor(code: MetadataErrorCode, message: string) {
    super(message);
    this.name = "MetadataError";
    this.code = code;
    this.statusCode = ERROR_HTTP_STATUS[code];
  }
}
