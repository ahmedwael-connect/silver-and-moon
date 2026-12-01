import type { ErrorCode } from "@erp/shared";

const ERROR_STATUS_MAP: Partial<Record<ErrorCode, number>> = {
  PRINT_TEMPLATE_NOT_FOUND: 404,
  PRINT_TEMPLATE_NAME_TAKEN: 409,
  PDF_RENDER_FAILED: 500,
  MODEL_NOT_FOUND: 404,
  RECORD_CHANGED: 409,
  INVALID_INPUT: 400,
  BAD_REQUEST: 400,
};

export class PrintTemplateError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;

  constructor(code: ErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "PrintTemplateError";
    this.code = code;
    this.statusCode = statusCode ?? ERROR_STATUS_MAP[code] ?? 400;
  }
}
