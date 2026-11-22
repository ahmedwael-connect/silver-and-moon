import type { MetaOverviewResponseDto } from "@erp/shared";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { fetchMetaOverview } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export function useMetaOverview(): UseQueryResult<MetaOverviewResponseDto> {
  return useQuery({
    queryKey: queryKeys.meta.overview(),
    queryFn: ({ signal }) => fetchMetaOverview(signal),
    staleTime: 30_000,
  });
}
