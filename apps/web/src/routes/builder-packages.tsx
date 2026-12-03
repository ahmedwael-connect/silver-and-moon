import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { PackageExportCard } from "@/features/builder/packages/PackageExportCard";
import { PackageHistoryTable } from "@/features/builder/packages/PackageHistoryTable";
import { PackageImportCard } from "@/features/builder/packages/PackageImportCard";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { listPackageHistory } from "@/lib/api/packages";
import { queryKeys } from "@/lib/query-keys";

export function BuilderPackagesPage(): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();
  const historyQuery = useQuery({
    queryKey: queryKeys.meta.packagesHistory(),
    queryFn: () => listPackageHistory(),
  });

  if (overviewQuery.isPending || historyQuery.isPending) {
    return <PageLoading />;
  }

  if (overviewQuery.isError) {
    return <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />;
  }

  if (historyQuery.isError) {
    return <ErrorState error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />;
  }

  function handleApplied(): void {
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.packagesHistory() });
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("builder.packages.heading")}</h1>
        <p className="text-sm text-muted-foreground">{t("builder.packages.subtitle")}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <PackageExportCard apps={overviewQuery.data.apps} />
        <PackageImportCard onApplied={handleApplied} />
      </div>

      <PackageHistoryTable records={historyQuery.data} />
    </div>
  );
}
