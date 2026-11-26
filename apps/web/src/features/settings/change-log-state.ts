import { STEP_CLASSES, type StepClass } from "@erp/shared";

export const CHANGE_LOG_PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_CHANGE_LOG_PAGE_SIZE = 25;

const CATALOG_ID_REGEX = /^[0-9a-f]{16}$/i;

export interface ChangeLogUrlState {
  appId: string;
  modelId: string;
  highestClass: StepClass | "all";
  page: number;
  size: number;
  hadInvalidParams: boolean;
}

export function parseChangeLogSearchParams(params: URLSearchParams): ChangeLogUrlState {
  let hadInvalidParams = false;

  const rawAppId = params.get("appId") ?? "";
  let appId = "";
  if (rawAppId !== "") {
    if (CATALOG_ID_REGEX.test(rawAppId)) {
      appId = rawAppId;
    } else {
      hadInvalidParams = true;
    }
  }

  const rawModelId = params.get("modelId") ?? "";
  let modelId = "";
  if (rawModelId !== "") {
    if (CATALOG_ID_REGEX.test(rawModelId)) {
      modelId = rawModelId;
    } else {
      hadInvalidParams = true;
    }
  }

  const rawClass = params.get("class") ?? "";
  let highestClass: StepClass | "all" = "all";
  if (rawClass !== "" && rawClass !== "all") {
    if ((STEP_CLASSES as readonly string[]).includes(rawClass)) {
      highestClass = rawClass as StepClass;
    } else {
      hadInvalidParams = true;
    }
  }

  const rawPage = params.get("page");
  let page = 1;
  if (rawPage !== null && rawPage !== "") {
    const parsed = Number(rawPage);
    if (Number.isInteger(parsed) && parsed >= 1) {
      page = parsed;
    } else {
      hadInvalidParams = true;
    }
  }

  const rawSize = params.get("size");
  let size = DEFAULT_CHANGE_LOG_PAGE_SIZE;
  if (rawSize !== null && rawSize !== "") {
    const parsed = Number(rawSize);
    if ((CHANGE_LOG_PAGE_SIZES as readonly number[]).includes(parsed)) {
      size = parsed;
    } else {
      hadInvalidParams = true;
    }
  }

  return { appId, modelId, highestClass, page, size, hadInvalidParams };
}

export function serializeChangeLogSearchParams(
  state: Omit<ChangeLogUrlState, "hadInvalidParams">,
): URLSearchParams {
  const qs = new URLSearchParams();
  if (state.appId) qs.set("appId", state.appId);
  if (state.modelId) qs.set("modelId", state.modelId);
  if (state.highestClass !== "all") qs.set("class", state.highestClass);
  if (state.page > 1) qs.set("page", String(state.page));
  if (state.size !== DEFAULT_CHANGE_LOG_PAGE_SIZE) qs.set("size", String(state.size));
  return qs;
}
