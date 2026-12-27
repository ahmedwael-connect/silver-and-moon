import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";
import { DashboardWidgetCard } from "@/features/dashboards/DashboardWidgetCard";
import { listRuntimeDashboards } from "@/lib/api/analytics";
import { queryKeys } from "@/lib/query-keys";

export function CompanyDashboardsPage(): ReactElement {
  const { t } = useTranslation();
  const { company } = useCompany();
  const catalogQuery = useCatalog(company.code, company.id);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const dashboardsQuery = useQuery({
    queryKey: queryKeys.data.dashboards(),
    queryFn: () => listRuntimeDashboards(),
  });

  const dashboards = dashboardsQuery.data?.dashboards ?? [];

  useEffect(() => {
    if (dashboards.length > 0 && !dashboards.some((d) => d.id === selectedId)) {
      setSelectedId(dashboards[0]?.id ?? null);
    }
  }, [dashboards, selectedId]);

  const activeDashboard = dashboards.find((d) => d.id === selectedId) ?? dashboards[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="h-5 w-5 text-primary" aria-hidden="true" />
          <h1 className="text-xl font-semibold">{t("dashboards.runtime.heading")}</h1>
        </div>
        {dashboards.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {dashboards.map((dash) => (
              <Button
                key={dash.id}
                type="button"
                size="sm"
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
            <p className="text-sm text-muted-foreground">{t("dashboards.runtime.empty")}</p>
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
