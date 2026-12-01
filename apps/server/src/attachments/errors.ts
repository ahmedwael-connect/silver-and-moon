import type { ErrorCode } from "@erp/shared";

const ERROR_STATUS_MAP: Partial<Record<ErrorCode, number>> = {
  ATTACHMENT_NOT_FOUND: 404,
  ATTACHMENT_TOO_LARGE: 413,
  ATTACHMENT_TYPE_NOT_ALLOWED: 400,
  ATTACHMENT_SCAN_FAILED: 422,
  INVALID_INPUT: 400,
  BAD_REQUEST: 400,
};

export class AttachmentError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;

  constructor(code: ErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "AttachmentError";
    this.code = code;
    this.statusCode = statusCode ?? ERROR_STATUS_MAP[code] ?? 400;
  }
}
