import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";
import { DashboardWidgetCard } from "@/features/dashboards/DashboardWidgetCard";
import { listRuntimeDashboards } from "@/lib/api/analytics";
import { queryKeys } from "@/lib/query-keys";

export function AppDashboardPage(): ReactElement {
  const { app: appApiName = "" } = useParams();
  const { t } = useTranslation();
  const { company } = useCompany();
  const catalogQuery = useCatalog(company.code, company.id);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const catalogApp = useMemo(
    () => catalogQuery.data?.apps.find((a) => a.apiName === appApiName) ?? null,
    [catalogQuery.data?.apps, appApiName],
  );

  const dashboardsQuery = useQuery({
    queryKey: queryKeys.data.dashboards(),
    queryFn: () => listRuntimeDashboards(),
    enabled: Boolean(catalogApp),
  });

  const appDashboards = useMemo(() => {
    const all = dashboardsQuery.data?.dashboards ?? [];
    if (!catalogApp) {
      return [];
    }
    const defaultDash = catalogApp.defaultDashboardId
      ? all.find((d) => d.id === catalogApp.defaultDashboardId)
      : undefined;
    if (defaultDash?.appId) {
      return all.filter((d) => d.appId === defaultDash.appId);
    }
    return all.filter(
      (d) =>
        d.id === catalogApp.defaultDashboardId ||
        d.widgets.some((w) => w.appApiName === catalogApp.apiName),
    );
  }, [catalogApp, dashboardsQuery.data?.dashboards]);

  useEffect(() => {
    if (appDashboards.length === 0) {
      setSelectedId(null);
      return;
    }
    if (selectedId && appDashboards.some((d) => d.id === selectedId)) {
      return;
    }
    const preferred =
      (catalogApp?.defaultDashboardId
        ? appDashboards.find((d) => d.id === catalogApp.defaultDashboardId)?.id
        : undefined) ?? appDashboards[0]?.id;
    setSelectedId(preferred ?? null);
  }, [appDashboards, catalogApp?.defaultDashboardId, selectedId]);

  if (catalogQuery.isPending) {
    return <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;
  }

  if (!catalogApp) {
    return <NotFoundPage />;
  }

  const activeDashboard =
    appDashboards.find((d) => d.id === selectedId) ?? appDashboards[0] ?? null;

  return (
    <div className="space-y-6" data-testid="app-dashboard-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="h-5 w-5 text-primary" aria-hidden="true" />
          <h1 className="text-xl font-semibold">
            {activeDashboard?.label ??
              t("dashboards.appDashboard.heading", { app: catalogApp.label })}
          </h1>
        </div>
        {appDashboards.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="app-dashboard-switcher">
            {appDashboards.map((dash) => (
              <Button
                key={dash.id}
                type="button"
                size="sm"
                data-testid={`app-dashboard-tab-${dash.name}`}
                variant={activeDashboard?.id === dash.id ? "default" : "outline"}
                onClick={() => setSelectedId(dash.id)}
              >
                {dash.label}
              </Button>
            ))}
          </div>
        )}
      </div>

      {dashboardsQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : !activeDashboard ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm text-muted-foreground">{t("dashboards.appDashboard.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {activeDashboard.description && (
            <p className="text-sm text-muted-foreground">{activeDashboard.description}</p>
          )}
          {activeDashboard.widgets.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center">
                <p className="text-sm text-muted-foreground">{t("dashboards.runtime.noWidgets")}</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {activeDashboard.widgets.map((widget) => {
                const widgetModel = catalogQuery.data?.apps
                  .find((a) => a.apiName === widget.appApiName)
                  ?.models.find((m) => m.apiName === widget.modelApiName);
                return (
                  <DashboardWidgetCard
                    key={widget.id}
                    widget={widget}
                    companyId={company?.id ?? null}
                    companyCode={company?.code ?? "default"}
                    {...(widgetModel ? { model: widgetModel } : {})}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
