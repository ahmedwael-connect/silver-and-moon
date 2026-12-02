import { type GlobalSearchResponse, GlobalSearchResponseSchema } from "@erp/shared";
import { apiRequest } from "./client.js";

export async function globalSearch(
  q: string,
  companyId: string | null,
  limit = 20,
  signal?: AbortSignal,
): Promise<GlobalSearchResponse> {
  const qs = new URLSearchParams();
  qs.set("q", q);
  qs.set("limit", String(limit));
  return apiRequest<GlobalSearchResponse>(`/data/search?${qs.toString()}`, {
    companyId,
    schema: GlobalSearchResponseSchema,
    ...(signal ? { signal } : {}),
  });
}
