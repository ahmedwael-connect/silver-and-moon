import type { CatalogResponse } from "@erp/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { fetchCatalog } from "@/lib/api/catalog";
import { queryKeys } from "@/lib/query-keys";

export function useCatalog(
  companyCode: string,
  companyId: string | null,
): UseQueryResult<CatalogResponse> {
  return useQuery({
    queryKey: queryKeys.catalog.byCompany(companyCode),
    queryFn: ({ signal }) => fetchCatalog(companyId, signal),
  });
}
