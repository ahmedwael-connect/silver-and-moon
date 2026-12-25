export type EmailTemplateErrorCode =
  | "EMAIL_TEMPLATE_NOT_FOUND"
  | "EMAIL_TEMPLATE_NAME_TAKEN"
  | "EMAIL_VALIDATION_ERROR"
  | "MODEL_NOT_FOUND"
  | "PRINT_TEMPLATE_NOT_FOUND"
  | "ATTACHMENT_NOT_FOUND"
  | "RECORD_CHANGED";

export class EmailTemplateError extends Error {
  public readonly code: EmailTemplateErrorCode;
  public readonly statusCode: number;

  constructor(code: EmailTemplateErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "EmailTemplateError";
    this.code = code;
    this.statusCode = statusCode ?? defaultStatusForCode(code);
  }
}

function defaultStatusForCode(code: EmailTemplateErrorCode): number {
  switch (code) {
    case "EMAIL_TEMPLATE_NOT_FOUND":
    case "MODEL_NOT_FOUND":
    case "PRINT_TEMPLATE_NOT_FOUND":
    case "ATTACHMENT_NOT_FOUND":
      return 404;
    case "EMAIL_TEMPLATE_NAME_TAKEN":
    case "RECORD_CHANGED":
      return 409;
    case "EMAIL_VALIDATION_ERROR":
      return 400;
  }
}
