import { useQuery } from "@tanstack/react-query";
import { Minimize2 } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { ForbiddenPage } from "@/components/state/ForbiddenPage";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { Button } from "@/components/ui/button";
import { useCompany } from "@/features/companies/CompanyContext";
import { CustomViewHost } from "@/features/custom-views/CustomViewHost";
import { ApiError } from "@/lib/errors";
import { fetchRuntimeCustomView } from "@/lib/api/custom-views";

export function CustomViewPage(): ReactElement {
  const { t } = useTranslation();
  const { company } = useCompany();
  const { app = "", viewName = "" } = useParams();

  const viewQuery = useQuery({
    queryKey: ["custom-view-runtime", company.id, app, viewName],
    queryFn: ({ signal }) => fetchRuntimeCustomView(app, viewName, company.id, signal),
    enabled: Boolean(app && viewName),
    retry: false,
  });

  if (viewQuery.isLoading) {
    return (
      <div className="space-y-4 p-4" data-testid="custom-view-loading">
        <div className="h-8 w-56 animate-pulse rounded-md bg-muted" />
        <div className="h-[480px] w-full animate-pulse rounded-md bg-muted" />
      </div>
    );
  }

  if (viewQuery.isError) {
    const err = viewQuery.error;
    if (err instanceof ApiError && err.status === 403) {
      return <ForbiddenPage />;
    }
    if (err instanceof ApiError && err.status === 404) {
      return <NotFoundPage />;
    }
    return (
      <div className="p-6 text-center" role="alert" data-testid="custom-view-error">
        <p className="text-sm text-destructive">{t("customViews.loadError")}</p>
      </div>
    );
  }

  const view = viewQuery.data;
  if (!view) {
    return <NotFoundPage />;
  }

  if (view.fullScreen) {
    return (
      <div
        data-testid="custom-view-fullscreen"
        className="fixed inset-0 z-50 flex h-screen w-screen flex-col bg-background"
      >
        <header
          data-testid="custom-view-fullscreen-header"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-2"
        >
          <span className="truncate text-sm font-medium text-foreground">{view.label}</span>
          <Button
            asChild
            variant="secondary"
            size="sm"
            className="shrink-0 gap-1.5"
            data-testid="custom-view-exit-fullscreen"
          >
            <Link to={`/c/${company.code}/apps/${encodeURIComponent(view.appApiName)}`}>
              <Minimize2 className="h-4 w-4" aria-hidden="true" />
              <span>{t("customViews.exitFullScreen")}</span>
            </Link>
          </Button>
        </header>
        <CustomViewHost view={view} className="flex min-h-0 w-full flex-1 flex-col" />
      </div>
    );
  }

  return (
    <div
      data-testid="custom-view-standard"
      className="flex h-full min-h-[calc(100vh-8rem)] flex-col gap-3 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold text-foreground">{view.label}</h1>
          {view.description ? (
            <p className="truncate text-sm text-muted-foreground">{view.description}</p>
          ) : null}
        </div>
      </div>
      <CustomViewHost view={view} className="flex min-h-[520px] flex-1 flex-col gap-2" />
    </div>
  );
}
