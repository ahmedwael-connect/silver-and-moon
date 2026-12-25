export type CurrencyErrorCode =
  | "CURRENCY_NOT_FOUND"
  | "CURRENCY_CODE_TAKEN"
  | "CURRENCY_IN_USE"
  | "CURRENCY_INACTIVE"
  | "EXCHANGE_RATE_NOT_FOUND"
  | "COMPANY_NOT_FOUND"
  | "INVALID_INPUT";

export class CurrencyError extends Error {
  public readonly code: CurrencyErrorCode;
  public readonly statusCode: number;

  constructor(code: CurrencyErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "CurrencyError";
    this.code = code;
    this.statusCode = statusCode ?? defaultStatusForCode(code);
  }
}

function defaultStatusForCode(code: CurrencyErrorCode): number {
  switch (code) {
    case "CURRENCY_NOT_FOUND":
    case "EXCHANGE_RATE_NOT_FOUND":
    case "COMPANY_NOT_FOUND":
      return 404;
    case "CURRENCY_CODE_TAKEN":
    case "CURRENCY_IN_USE":
      return 409;
    case "CURRENCY_INACTIVE":
    case "INVALID_INPUT":
      return 400;
  }
}
