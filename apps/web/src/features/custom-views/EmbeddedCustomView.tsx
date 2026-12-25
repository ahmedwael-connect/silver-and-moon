import { useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { fetchRuntimeCustomView } from "@/lib/api/custom-views";
import { CustomViewHost } from "./CustomViewHost";

export interface EmbeddedCustomViewProps {
  appApiName: string;
  viewName: string;
  companyCode: string;
  companyId: string | null;
  recordId?: string | null;
  record?: Record<string, unknown> | null;
  className?: string;
}

export function EmbeddedCustomView({
  appApiName,
  viewName,
  companyCode,
  companyId,
  recordId = null,
  record = null,
  className,
}: EmbeddedCustomViewProps): ReactElement {
  const { t } = useTranslation();

  const viewQuery = useQuery({
    queryKey: ["runtime-custom-view", companyCode, appApiName, viewName],
    queryFn: ({ signal }) => fetchRuntimeCustomView(appApiName, viewName, companyId, signal),
  });

  if (viewQuery.isPending) {
    return (
      <div className="rounded-md border border-border bg-card p-4">
        <PageLoading />
        <span className="sr-only">{t("customViews.loading")}</span>
      </div>
    );
  }

  if (viewQuery.isError) {
    return (
      <ErrorState
        error={viewQuery.error}
        onRetry={() => {
          void viewQuery.refetch();
        }}
      />
    );
  }

  return (
    <CustomViewHost
      view={viewQuery.data}
      recordId={recordId}
      record={record}
      {...(className ? { className } : {})}
    />
  );
}
