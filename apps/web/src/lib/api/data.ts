import {
  DataRecordSchema,
  type FilterNode,
  type ListDataResponse,
  ListDataResponseSchema,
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
