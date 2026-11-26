import { useQuery } from "@tanstack/react-query";
import { Check, Minus, Shield } from "lucide-react";
import { type ReactElement, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { computeEffectiveAccess } from "@/features/settings/effective-access";
import { fetchMetaPermissions } from "@/lib/api/admin";
import { fetchMetaOverview } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export interface EffectiveAccessSectionProps {
  userRoles: readonly string[];
}

export function EffectiveAccessSection({ userRoles }: EffectiveAccessSectionProps): ReactElement {
  const { t } = useTranslation();

  const overviewQuery = useQuery({
    queryKey: queryKeys.meta.overview(),
    queryFn: ({ signal }) => fetchMetaOverview(signal),
  });
  const permsQuery = useQuery({
    queryKey: queryKeys.meta.permissions(),
    queryFn: ({ signal }) => fetchMetaPermissions(signal),
  });

  const access = useMemo(() => {
    if (!overviewQuery.data || !permsQuery.data) return null;
    return computeEffectiveAccess(userRoles, overviewQuery.data, permsQuery.data);
  }, [userRoles, overviewQuery.data, permsQuery.data]);

  return (
    <Card data-testid="effective-access-section">
      <CardHeader>
        <CardTitle className="text-base">{t("settings.effectiveAccess.heading")}</CardTitle>
        <CardDescription>{t("settings.effectiveAccess.subtitle")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {overviewQuery.isLoading || permsQuery.isLoading ? (
          <PageLoading />
        ) : overviewQuery.error || permsQuery.error ? (
          <ErrorState
            error={overviewQuery.error ?? permsQuery.error}
            onRetry={() => {
              void overviewQuery.refetch();
              void permsQuery.refetch();
            }}
          />
        ) : access?.isAdmin ? (
          <div
            data-testid="effective-access-admin-banner"
            className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
          >
            <Shield className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t("settings.effectiveAccess.adminBanner")}</span>
          </div>
        ) : userRoles.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("settings.effectiveAccess.noRoles")}</p>
        ) : (
          <div
            role="region"
            aria-label={t("settings.effectiveAccess.tableRegionLabel")}
            tabIndex={0}
            className="relative overflow-x-auto rounded-md border border-border"
          >
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="px-4 py-2.5 text-start font-medium">
                    {t("settings.effectiveAccess.columns.model")}
                  </th>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {t("settings.effectiveAccess.columns.read")}
                  </th>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {t("settings.effectiveAccess.columns.create")}
                  </th>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {t("settings.effectiveAccess.columns.update")}
                  </th>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {t("settings.effectiveAccess.columns.delete")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {access?.apps.map((app) => {
                  if (app.models.length === 0) return null;
                  return <EffectiveAppRows key={app.appId} app={app} />;
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function EffectiveAppRows({
  app,
}: {
  app: ReturnType<typeof computeEffectiveAccess>["apps"][number];
}): ReactElement {
  const { t } = useTranslation();
  return (
    <>
      <tr className="border-b border-border bg-muted/20">
        <th
          colSpan={5}
          className="px-4 py-2 text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {app.appLabel}
        </th>
      </tr>
      {app.models.map((m) => (
        <tr
          key={m.modelId}
          data-testid={`effective-row-${m.modelApiName}`}
          className="border-b border-border last:border-b-0"
        >
          <td className="px-4 py-2.5 text-start">
            <div className="font-medium">{m.modelLabel}</div>
            <div className="text-xs text-muted-foreground">{m.modelApiName}</div>
          </td>
          {(
            [
              [m.canRead, m.sources.read],
              [m.canCreate, m.sources.create],
              [m.canUpdate, m.sources.update],
              [m.canDelete, m.sources.delete],
            ] as const
          ).map(([allowed, sources], idx) => (
            <td key={idx} className="px-3 py-2.5 text-start">
              {allowed ? (
                <div className="flex flex-col gap-0.5">
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("settings.effectiveAccess.allowed")}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("settings.effectiveAccess.grantedBy", { roles: sources.join(", ") })}
                  </span>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("settings.effectiveAccess.denied")}</span>
                </span>
              )}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
