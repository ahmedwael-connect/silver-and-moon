import { ERROR_CODES, type ErrorCode, type ErrorDetail } from "@erp/shared";
import type { TFunction } from "i18next";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ErrorDetail[];
  readonly retryAfter?: number;
  readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: ErrorDetail[],
    retryAfter?: number,
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
    if (retryAfter !== undefined) {
      this.retryAfter = retryAfter;
    }
    if (requestId !== undefined) {
      this.requestId = requestId;
    }
  }
}

export class NetworkError extends Error {
  constructor(message = "Network request failed") {
    super(message);
    this.name = "NetworkError";
  }
}

export class TimeoutError extends Error {
  constructor(message = "Request timed out") {
    super(message);
    this.name = "TimeoutError";
  }
}

export class NonJsonResponseError extends Error {
  readonly status: number;

  constructor(status: number, message = "Server returned a non-JSON response") {
    super(message);
    this.name = "NonJsonResponseError";
    this.status = status;
  }
}

export class ContractError extends Error {
  constructor(message = "Server response did not match expected contract") {
    super(message);
    this.name = "ContractError";
  }
}

export const ERROR_MESSAGE_KEYS: Record<ErrorCode, string> = Object.fromEntries(
  ERROR_CODES.map((code) => [code, `errors.${code}`]),
) as Record<ErrorCode, string>;

export function getErrorMessage(t: TFunction, error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429 && error.retryAfter !== undefined) {
      return t("errors.TOO_MANY_ATTEMPTS_RETRY", { seconds: error.retryAfter });
    }
    if (error.code === "SCRIPT_ABORTED" && error.message.trim().length > 0) {
      return error.message;
    }
    const key = ERROR_MESSAGE_KEYS[error.code as ErrorCode];
    if (key) {
      return t(key);
    }
    if (error.status >= 400 && error.status < 500 && error.message.trim().length > 0) {
      return error.message;
    }
    return t("errors.UNKNOWN");
  }
  if (error instanceof TimeoutError) {
    return t("errors.TIMEOUT");
  }
  if (error instanceof NetworkError) {
    return t("errors.NETWORK");
  }
  if (error instanceof ContractError || error instanceof NonJsonResponseError) {
    return t("errors.CONTRACT");
  }
  return t("errors.UNKNOWN");
}
