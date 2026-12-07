import type {
  BulkOperation,
  BulkOperationFailure,
  BulkOperationResult,
  CreateSavedViewInput,
  SavedViewDto,
  UpdateSavedViewInput,
} from "@erp/shared";
import { ApiError } from "../errors/index.js";
import { apiRequest } from "./client.js";

export class BulkApiError extends ApiError {
  readonly failedRecordId?: string;
  readonly failedIndex?: number;
  readonly reason?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    failure?: Partial<BulkOperationFailure>,
  ) {
    super(status, code, message);
    this.name = "BulkApiError";
    this.failedRecordId = failure?.failedRecordId;
    this.failedIndex = failure?.failedIndex;
    this.reason = failure?.reason;
  }
}

function buildDataBasePath(app: string, model: string): string {
  return `/data/${encodeURIComponent(app)}/${encodeURIComponent(model)}`;
}

export async function executeBulkOperation(params: {
  companyId: string | null;
  app: string;
  model: string;
  operation: BulkOperation;
}): Promise<BulkOperationResult> {
  const path = `${buildDataBasePath(params.app, params.model)}/bulk`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers,
    body: JSON.stringify(params.operation),
  });

  const text = await response.text();
  const parsed: unknown = text.length > 0 ? JSON.parse(text) : null;

  if (!response.ok) {
    const obj =
      typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
    const errObj =
      typeof obj.error === "object" && obj.error !== null
        ? (obj.error as Record<string, unknown>)
        : {};
    const code = typeof errObj.code === "string" ? errObj.code : "BULK_OPERATION_FAILED";
    const message =
      typeof obj.reason === "string"
        ? obj.reason
        : typeof errObj.message === "string"
          ? errObj.message
          : "Bulk operation failed";
    throw new BulkApiError(response.status, code, message, {
      failedRecordId: typeof obj.failedRecordId === "string" ? obj.failedRecordId : undefined,
      failedIndex: typeof obj.failedIndex === "number" ? obj.failedIndex : undefined,
      reason: typeof obj.reason === "string" ? obj.reason : undefined,
    });
  }

  return parsed as BulkOperationResult;
}

export async function listSavedViews(params: {
  companyId: string | null;
  app: string;
  model: string;
}): Promise<SavedViewDto[]> {
  const res = await apiRequest<{ data: SavedViewDto[] }>(
    `${buildDataBasePath(params.app, params.model)}/views`,
    { companyId: params.companyId },
  );
  return res.data;
}

export async function createSavedView(params: {
  companyId: string | null;
  app: string;
  model: string;
  input: CreateSavedViewInput;
}): Promise<SavedViewDto> {
  const res = await apiRequest<{ data: SavedViewDto }>(
    `${buildDataBasePath(params.app, params.model)}/views`,
    {
      method: "POST",
      companyId: params.companyId,
      body: params.input,
    },
  );
  return res.data;
}

export async function updateSavedView(params: {
  companyId: string | null;
  app: string;
  model: string;
  viewId: string;
  input: UpdateSavedViewInput;
}): Promise<SavedViewDto> {
  const res = await apiRequest<{ data: SavedViewDto }>(
    `${buildDataBasePath(params.app, params.model)}/views/${encodeURIComponent(params.viewId)}`,
    {
      method: "PATCH",
      companyId: params.companyId,
      body: params.input,
    },
  );
  return res.data;
}

export async function deleteSavedView(params: {
  companyId: string | null;
  app: string;
  model: string;
  viewId: string;
}): Promise<void> {
  await apiRequest<undefined>(
    `${buildDataBasePath(params.app, params.model)}/views/${encodeURIComponent(params.viewId)}`,
    {
      method: "DELETE",
      companyId: params.companyId,
    },
  );
}
