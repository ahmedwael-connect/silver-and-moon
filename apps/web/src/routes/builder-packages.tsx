import type { SmappPackage } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactElement, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { PackageExportCard } from "@/features/builder/packages/PackageExportCard";
import { PackageHistoryTable } from "@/features/builder/packages/PackageHistoryTable";
import {
  PackageImportCard,
  type SelectedStarterPackage,
} from "@/features/builder/packages/PackageImportCard";
import { PackageLicensesCard } from "@/features/builder/packages/PackageLicensesCard";
import { StarterAppsCard } from "@/features/builder/packages/StarterAppsCard";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { listAppLicenses, listPackageHistory, listStarterApps } from "@/lib/api/packages";
import { queryKeys } from "@/lib/query-keys";

export function BuilderPackagesPage(): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const starterRequestSeqRef = useRef(0);
  const [selectedStarter, setSelectedStarter] = useState<SelectedStarterPackage | null>(null);
  const overviewQuery = useMetaOverview();
  const startersQuery = useQuery({
    queryKey: queryKeys.meta.starterApps(),
    queryFn: () => listStarterApps(),
  });
  const historyQuery = useQuery({
    queryKey: queryKeys.meta.packagesHistory(),
    queryFn: () => listPackageHistory(),
  });
  const licensesQuery = useQuery({
    queryKey: queryKeys.meta.packagesLicenses(),
    queryFn: () => listAppLicenses(),
  });

  if (
    overviewQuery.isPending ||
    startersQuery.isPending ||
    historyQuery.isPending ||
    licensesQuery.isPending
  ) {
    return <PageLoading />;
  }

  if (overviewQuery.isError) {
    return <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />;
  }

  if (startersQuery.isError) {
    return <ErrorState error={startersQuery.error} onRetry={() => void startersQuery.refetch()} />;
  }

  if (historyQuery.isError) {
    return <ErrorState error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />;
  }

  if (licensesQuery.isError) {
    return <ErrorState error={licensesQuery.error} onRetry={() => void licensesQuery.refetch()} />;
  }

  function handleApplied(): void {
    setSelectedStarter(null);
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.starterApps() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.packagesHistory() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.packagesLicenses() });
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
  }

  function handleSelectStarter(pkg: SmappPackage, fileName: string): void {
    starterRequestSeqRef.current += 1;
    setSelectedStarter({
      package: pkg,
      fileName,
      requestId: starterRequestSeqRef.current,
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("builder.packages.heading")}</h1>
        <p className="text-sm text-muted-foreground">{t("builder.packages.subtitle")}</p>
      </div>

      <StarterAppsCard starters={startersQuery.data} onSelectPackage={handleSelectStarter} />

      <div className="grid gap-6 lg:grid-cols-2">
        <PackageExportCard apps={overviewQuery.data.apps} />
        <PackageImportCard onApplied={handleApplied} selectedStarter={selectedStarter} />
      </div>

      <PackageLicensesCard
        apps={overviewQuery.data.apps}
        licenses={licensesQuery.data}
        onChanged={handleApplied}
      />

      <PackageHistoryTable records={historyQuery.data} />
    </div>
  );
}
