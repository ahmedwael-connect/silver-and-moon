import {
  type ArchivedFilter,
  DataRecordSchema,
  type FilterNode,
  type ListDataResponse,
  ListDataResponseSchema,
  type PivotQueryInput,
  type PivotResult,
  PivotResultSchema,
  type RecordHistoryListResponse,
  RecordHistoryListResponseSchema,
  type RecordStatsResponse,
  RecordStatsResponseSchema,
  type RelationOptionsRequest,
  type RelationOptionsResponse,
  RelationOptionsResponseSchema,
  type ResolveRelatedResponse,
  ResolveRelatedResponseSchema,
  type SingleDataResponse,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client.js";

const SingleDataResponseSchema = z.object({
  data: DataRecordSchema,
});

export interface FetchRecordListParams {
  companyId: string | null;
  app: string;
  model: string;
  fields?: string[];
  expand?: string[];
  sort?: string;
  filter?: FilterNode | null;
  limit: number;
  offset: number;
  withTotal?: boolean;
  archived?: ArchivedFilter;
  q?: string;
}

export async function fetchRecordList(
  params: FetchRecordListParams,
  signal?: AbortSignal,
): Promise<ListDataResponse> {
  const qs = new URLSearchParams();

  if (params.fields && params.fields.length > 0) {
    qs.set("fields", params.fields.join(","));
  }
  if (params.expand && params.expand.length > 0) {
    qs.set("expand", params.expand.join(","));
  }
  if (params.sort && params.sort.length > 0) {
    qs.set("sort", params.sort);
  }
  if (params.filter) {
    qs.set("filter", JSON.stringify(params.filter));
  }
  qs.set("limit", String(params.limit));
  qs.set("offset", String(params.offset));
  if (params.withTotal !== false) {
    qs.set("withTotal", "true");
  }
  if (params.archived && params.archived !== "active") {
    qs.set("archived", params.archived);
  }
  if (params.q && params.q.trim().length > 0) {
    qs.set("q", params.q.trim());
  }

  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}?${qs.toString()}`;
  return apiRequest<ListDataResponse>(path, {
    companyId: params.companyId,
    schema: ListDataResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export interface FetchRecordParams {
  companyId: string | null;
  app: string;
  model: string;
  id: string;
  expand?: string[];
}

export async function fetchRecord(
  params: FetchRecordParams,
  signal?: AbortSignal,
): Promise<SingleDataResponse> {
  const qs = new URLSearchParams();
  if (params.expand && params.expand.length > 0) {
    qs.set("expand", params.expand.join(","));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}${suffix}`;
  return apiRequest<SingleDataResponse>(path, {
    companyId: params.companyId,
    schema: SingleDataResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export interface CreateRecordParams {
  companyId: string | null;
  app: string;
  model: string;
  payload: Record<string, unknown>;
}

export async function createRecord(params: CreateRecordParams): Promise<SingleDataResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}`;
  return apiRequest<SingleDataResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: params.payload,
    schema: SingleDataResponseSchema,
  });
}

export interface UpdateRecordParams {
  companyId: string | null;
  app: string;
  model: string;
  id: string;
  payload: Record<string, unknown>;
  ifMatch?: string | null;
}

export async function updateRecord(params: UpdateRecordParams): Promise<SingleDataResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}`;
  return apiRequest<SingleDataResponse>(path, {
    method: "PATCH",
    companyId: params.companyId,
    body: params.payload,
    schema: SingleDataResponseSchema,
    ...(params.ifMatch ? { headers: { "If-Match": `"${params.ifMatch}"` } } : {}),
  });
}

export interface DeleteRecordParams {
  companyId: string | null;
  app: string;
  model: string;
  id: string;
  ifMatch?: string | null;
}

export async function deleteRecord(params: DeleteRecordParams): Promise<void> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}`;
  await apiRequest<null>(path, {
    method: "DELETE",
    companyId: params.companyId,
    ...(params.ifMatch ? { headers: { "If-Match": `"${params.ifMatch}"` } } : {}),
  });
}

export interface ArchiveRestoreRecordParams {
  companyId: string | null;
  app: string;
  model: string;
  id: string;
  ifMatch?: string | null;
}

export async function archiveRecord(
  params: ArchiveRestoreRecordParams,
): Promise<SingleDataResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}/archive`;
  return apiRequest<SingleDataResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: {},
    schema: SingleDataResponseSchema,
    ...(params.ifMatch ? { headers: { "If-Match": `"${params.ifMatch}"` } } : {}),
  });
}

export async function restoreRecord(
  params: ArchiveRestoreRecordParams,
): Promise<SingleDataResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}/restore`;
  return apiRequest<SingleDataResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: {},
    schema: SingleDataResponseSchema,
    ...(params.ifMatch ? { headers: { "If-Match": `"${params.ifMatch}"` } } : {}),
  });
}

export interface FetchRecordHistoryParams {
  companyId: string | null;
  app: string;
  model: string;
  id: string;
  limit?: number;
  offset?: number;
}

export async function fetchRecordHistory(
  params: FetchRecordHistoryParams,
  signal?: AbortSignal,
): Promise<RecordHistoryListResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) {
    qs.set("limit", String(params.limit));
  }
  if (params.offset !== undefined) {
    qs.set("offset", String(params.offset));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}/history${suffix}`;
  return apiRequest<RecordHistoryListResponse>(path, {
    companyId: params.companyId,
    schema: RecordHistoryListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export interface FetchRelationOptionsParams {
  companyId: string | null;
  app: string;
  model: string;
  fieldApiName: string;
  body?: RelationOptionsRequest;
}

export async function fetchRelationOptions(
  params: FetchRelationOptionsParams,
  signal?: AbortSignal,
): Promise<RelationOptionsResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/relation-options/${encodeURIComponent(params.fieldApiName)}`;
  return apiRequest<RelationOptionsResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: params.body ?? {},
    schema: RelationOptionsResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export interface FetchRecordStatsParams {
  companyId: string | null;
  app: string;
  model: string;
  id: string;
}

export async function fetchRecordStats(
  params: FetchRecordStatsParams,
  signal?: AbortSignal,
): Promise<RecordStatsResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}/stats`;
  return apiRequest<RecordStatsResponse>(path, {
    companyId: params.companyId,
    schema: RecordStatsResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export interface QueryModelPivotParams {
  companyId: string | null;
  app: string;
  model: string;
  query: PivotQueryInput;
}

export async function queryModelPivot(
  params: QueryModelPivotParams,
  signal?: AbortSignal,
): Promise<PivotResult> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/pivot`;
  return apiRequest<PivotResult>(path, {
    method: "POST",
    companyId: params.companyId,
    body: params.query,
    schema: PivotResultSchema,
    ...(signal ? { signal } : {}),
  });
}

export interface ResolveRelatedFieldsParams {
  companyId: string | null;
  app: string;
  model: string;
  changedField: string;
  values: Record<string, unknown>;
}

export async function resolveRelatedFields(
  params: ResolveRelatedFieldsParams,
  signal?: AbortSignal,
): Promise<ResolveRelatedResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/resolve-related`;
  return apiRequest<ResolveRelatedResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: {
      changedField: params.changedField,
      values: params.values,
    },
    schema: ResolveRelatedResponseSchema,
    ...(signal ? { signal } : {}),
  });
}
