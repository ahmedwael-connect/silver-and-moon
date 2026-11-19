import { type FilterNode, type ListDataResponse, ListDataResponseSchema } from "@erp/shared";
import { apiRequest } from "./client.js";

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
