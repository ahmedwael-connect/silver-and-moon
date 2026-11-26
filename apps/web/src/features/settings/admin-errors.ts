import type { TFunction } from "i18next";
import { ApiError, getErrorMessage } from "@/lib/errors";

export interface MappedAdminError {
  banner: string | null;
  fieldErrors: Record<string, string>;
}

export function mapAdminError(error: unknown, t: TFunction): MappedAdminError {
  if (!(error instanceof ApiError)) {
    return { banner: getErrorMessage(t, error), fieldErrors: {} };
  }

  switch (error.code) {
    case "EMAIL_TAKEN":
      return {
        banner: null,
        fieldErrors: { email: t("errors.EMAIL_TAKEN") },
      };
    case "WEAK_PASSWORD":
      return {
        banner: null,
        fieldErrors: { password: t("errors.WEAK_PASSWORD") },
      };
    case "COMPANY_CODE_TAKEN":
      return {
        banner: null,
        fieldErrors: { code: t("errors.COMPANY_CODE_TAKEN") },
      };
    case "LAST_ADMIN":
      return {
        banner: t("errors.LAST_ADMIN"),
        fieldErrors: {},
      };
    case "LAST_COMPANY":
      return {
        banner: t("errors.LAST_COMPANY"),
        fieldErrors: {},
      };
    case "USER_NOT_FOUND":
      return {
        banner: t("errors.USER_NOT_FOUND"),
        fieldErrors: {},
      };
    case "COMPANY_NOT_FOUND":
      return {
        banner: t("errors.COMPANY_NOT_FOUND"),
        fieldErrors: {},
      };
    case "VALIDATION_FAILED": {
      const fieldErrors: Record<string, string> = {};
      if (error.details && error.details.length > 0) {
        for (const detail of error.details) {
          if (detail.field) {
            fieldErrors[detail.field] = detail.message || t("errors.VALIDATION_FAILED");
          }
        }
      }
      return {
        banner: Object.keys(fieldErrors).length === 0 ? t("errors.VALIDATION_FAILED") : null,
        fieldErrors,
      };
    }
    default:
      return {
        banner: getErrorMessage(t, error),
        fieldErrors: {},
      };
  }
}
