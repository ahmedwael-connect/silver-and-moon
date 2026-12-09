import type { TFunction } from "i18next";
import { ApiError, getErrorMessage } from "@/lib/errors";

export type BuilderErrorStep = "basics" | "fields" | "plan" | "banner";
export type BuilderErrorAction = "none" | "refresh_plan" | "retry" | "fatal_drift";

export interface MappedBuilderError {
  step: BuilderErrorStep;
  field?: string;
  message: string;
  action: BuilderErrorAction;
  requestId?: string;
}

export function mapBuilderError(error: unknown, t: TFunction): MappedBuilderError {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "APP_NAME_TAKEN":
      case "MODEL_NAME_TAKEN":
        return {
          step: "basics",
          field: "apiName",
          message: t(`errors.${error.code}`),
          action: "none",
        };
      case "FIELD_NAME_TAKEN":
      case "RESERVED_FIELD_NAME":
        return {
          step: "fields",
          field: "apiName",
          message: t(`errors.${error.code}`),
          action: "none",
        };
      case "INVALID_FIELD_CONFIG":
        return {
          step: "fields",
          field: "apiName",
          message: error.message.trim() ? error.message : t("errors.INVALID_FIELD_CONFIG"),
          action: "none",
        };
      case "RELATION_TARGET_NOT_FOUND":
      case "SHARED_REFERENCES_COMPANY_MODEL":
        return {
          step: "fields",
          field: "targetModelId",
          message: t(`errors.${error.code}`),
          action: "none",
        };
      case "PLAN_STALE":
        return {
          step: "plan",
          message: t("builder.planReview.staleBanner"),
          action: "refresh_plan",
        };
      case "LOCK_TIMEOUT":
      case "STATEMENT_TIMEOUT":
        return {
          step: "plan",
          message: t(`errors.${error.code}`),
          action: "retry",
        };
      case "POST_APPLY_DRIFT": {
        const requestId = error.requestId ?? "unknown";
        return {
          step: "plan",
          message: t("builder.planReview.driftBanner", { requestId }),
          action: "fatal_drift",
          requestId,
        };
      }
      case "PLAN_BLOCKED":
      case "MODEL_REFERENCED":
        return {
          step: "plan",
          message: t(`errors.${error.code}`),
          action: "none",
        };
      default:
        break;
    }
  }

  return {
    step: "banner",
    message: getErrorMessage(t, error),
    action: "none",
  };
}
