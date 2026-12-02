export type IntegrationErrorCode =
  | "API_KEY_NOT_FOUND"
  | "USER_NOT_FOUND"
  | "WEBHOOK_NOT_FOUND"
  | "WEBHOOK_NAME_TAKEN"
  | "WEBHOOK_URL_BLOCKED"
  | "APP_NOT_FOUND"
  | "MODEL_NOT_FOUND"
  | "PLAN_STALE"
  | "INVALID_INPUT";

const STATUS_MAP: Record<IntegrationErrorCode, number> = {
  API_KEY_NOT_FOUND: 404,
  USER_NOT_FOUND: 404,
  WEBHOOK_NOT_FOUND: 404,
  WEBHOOK_NAME_TAKEN: 409,
  WEBHOOK_URL_BLOCKED: 400,
  APP_NOT_FOUND: 404,
  MODEL_NOT_FOUND: 404,
  PLAN_STALE: 409,
  INVALID_INPUT: 400,
};

export class IntegrationError extends Error {
  readonly code: IntegrationErrorCode;
  readonly statusCode: number;

  constructor(code: IntegrationErrorCode, message: string) {
    super(message);
    this.name = "IntegrationError";
    this.code = code;
    this.statusCode = STATUS_MAP[code];
  }
}
