import type { ErrorCode } from "@erp/shared";

const ERROR_STATUS_MAP: Partial<Record<ErrorCode, number>> = {
  NOTIFICATION_NOT_FOUND: 404,
  INVALID_NOTIFICATION_LINK: 400,
  EMAIL_DELIVERY_FAILED: 502,
  BAD_REQUEST: 400,
};

export class NotificationError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;

  constructor(code: ErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "NotificationError";
    this.code = code;
    this.statusCode = statusCode ?? ERROR_STATUS_MAP[code] ?? 400;
  }
}
