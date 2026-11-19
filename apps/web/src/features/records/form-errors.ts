import type { CatalogModel } from "@erp/shared";
import type { TFunction } from "i18next";
import { ApiError, getErrorMessage } from "@/lib/errors";

export type FormErrorKind =
  | "field_validation"
  | "not_found"
  | "referenced"
  | "conflict"
  | "stale_catalog"
  | "permission_denied"
  | "generic";

export interface MappedFormError {
  kind: FormErrorKind;
  fieldErrors: Record<string, string>;
  bannerError: string | null;
}

function isUnknownFieldDetail(code: string): boolean {
  return code === "UNKNOWN_FIELD";
}

/**
 * Maps server errors from create / update / delete mutations onto form fields,
 * banners, and special dialogs per M4.3 Section 2.7.
 */
export function mapServerErrorToForm(
  error: unknown,
  model: Pick<CatalogModel, "fields">,
  t: TFunction,
): MappedFormError {
  if (!(error instanceof ApiError)) {
    return {
      kind: "generic",
      fieldErrors: {},
      bannerError: getErrorMessage(t, error),
    };
  }

  const knownFields = new Set(model.fields.map((f) => f.apiName));

  switch (error.code) {
    case "MODEL_CHANGED":
      return {
        kind: "stale_catalog",
        fieldErrors: {},
        bannerError: t("form.errors.staleCatalog"),
      };

    case "RECORD_CHANGED":
      return {
        kind: "conflict",
        fieldErrors: {},
        bannerError: null,
      };

    case "RECORD_NOT_FOUND":
      return {
        kind: "not_found",
        fieldErrors: {},
        bannerError: t("form.errors.recordNotFound"),
      };

    case "RECORD_REFERENCED":
      return {
        kind: "referenced",
        fieldErrors: {},
        bannerError: t("form.errors.recordReferenced"),
      };

    case "PERMISSION_DENIED":
      return {
        kind: "permission_denied",
        fieldErrors: {},
        bannerError: t("form.errors.permissionDenied"),
      };

    case "VALIDATION_FAILED": {
      const details = error.details ?? [];
      if (details.some((d) => isUnknownFieldDetail(d.code))) {
        return {
          kind: "stale_catalog",
          fieldErrors: {},
          bannerError: t("form.errors.staleCatalog"),
        };
      }

      const fieldErrors: Record<string, string> = {};
      let bannerError: string | null = null;
      for (const detail of details) {
        if (detail.field && knownFields.has(detail.field)) {
          if (!fieldErrors[detail.field]) {
            fieldErrors[detail.field] = detail.message;
          }
        } else {
          bannerError = detail.message || getErrorMessage(t, error);
        }
      }
      if (Object.keys(fieldErrors).length === 0 && !bannerError) {
        bannerError = getErrorMessage(t, error);
      }
      return {
        kind: "field_validation",
        fieldErrors,
        bannerError,
      };
    }

    case "UNIQUE_VIOLATION": {
      const fieldErrors: Record<string, string> = {};
      let bannerError: string | null = null;
      const friendly = getErrorMessage(t, error);
      const firstField = error.details?.[0]?.field;
      if (firstField && knownFields.has(firstField)) {
        fieldErrors[firstField] = friendly;
      } else {
        bannerError = friendly;
      }
      return {
        kind: "field_validation",
        fieldErrors,
        bannerError,
      };
    }

    case "INVALID_REFERENCE": {
      const fieldErrors: Record<string, string> = {};
      let bannerError: string | null = null;
      const friendly = getErrorMessage(t, error);
      const firstField = error.details?.[0]?.field;
      if (firstField && knownFields.has(firstField)) {
        fieldErrors[firstField] = friendly;
      } else {
        bannerError = friendly;
      }
      return {
        kind: "field_validation",
        fieldErrors,
        bannerError,
      };
    }

    default:
      return {
        kind: "generic",
        fieldErrors: {},
        bannerError: getErrorMessage(t, error),
      };
  }
}
