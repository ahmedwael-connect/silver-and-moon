export type AutomationErrorCode =
  | "AUTOMATION_NOT_FOUND"
  | "AUTOMATION_NAME_TAKEN"
  | "AUTOMATION_VALIDATION_ERROR"
  | "RECORD_CHANGED";

const STATUS_MAP: Record<AutomationErrorCode, number> = {
  AUTOMATION_NOT_FOUND: 404,
  AUTOMATION_NAME_TAKEN: 409,
  AUTOMATION_VALIDATION_ERROR: 400,
  RECORD_CHANGED: 409,
};

export class AutomationError extends Error {
  readonly code: AutomationErrorCode;
  readonly statusCode: number;

  constructor(code: AutomationErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "AutomationError";
    this.code = code;
    this.statusCode = statusCode ?? STATUS_MAP[code];
  }
}
