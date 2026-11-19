import { type CatalogResponse, CatalogResponseSchema } from "@erp/shared";
import { apiRequestRaw } from "./client.js";

const catalogEtagCache = new Map<string, { etag: string; data: CatalogResponse }>();

export function clearCatalogEtagCache(): void {
  catalogEtagCache.clear();
}

export async function fetchCatalog(
  companyId: string | null,
  signal?: AbortSignal,
): Promise<CatalogResponse> {
  const cacheKey = companyId ?? "__default__";
  const cached = catalogEtagCache.get(cacheKey);

  const res = await apiRequestRaw("/catalog", {
    companyId,
    schema: CatalogResponseSchema,
    ...(signal ? { signal } : {}),
    ...(cached ? { headers: { "If-None-Match": cached.etag } } : {}),
  });

  if (res.status === 304 && cached) {
    return cached.data;
  }

  const etag = res.headers.get("etag");
  if (etag) {
    catalogEtagCache.set(cacheKey, { etag, data: res.data });
  }

  return res.data;
}
