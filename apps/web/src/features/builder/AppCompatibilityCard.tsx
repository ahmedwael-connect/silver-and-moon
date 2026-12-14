import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpCircle, CheckCircle2, Info, ShieldAlert, Trash2 } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAppCompatibility, updateAppCompatibility } from "@/lib/api/compat";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

interface AppCompatibilityCardProps {
  appId: string;
}

export function AppCompatibilityCard({ appId }: AppCompatibilityCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const compatQuery = useQuery({
    queryKey: queryKeys.meta.compatibility(appId),
    queryFn: () => getAppCompatibility(appId),
  });

  const upgradeMutation = useMutation({
    mutationFn: (latestSdk: "1.0" | "1.5" | "2.0") =>
      updateAppCompatibility(appId, { sdkVersion: latestSdk }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.meta.compatibility(appId), updated);
      toast.success(t("builder.compatibility.upgradedToast", { sdkVersion: updated.sdkVersion }));
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const clearNoticesMutation = useMutation({
    mutationFn: () => updateAppCompatibility(appId, { clearNotices: true }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.meta.compatibility(appId), updated);
      toast.success(t("builder.compatibility.noticesClearedToast"));
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  if (compatQuery.isPending) {
    return (
      <Card data-testid="app-compatibility-card">
        <CardHeader>
          <CardTitle>{t("builder.compatibility.title")}</CardTitle>
          <CardDescription>{t("builder.compatibility.loading")}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (compatQuery.isError || !compatQuery.data) {
    return (
      <Card data-testid="app-compatibility-card">
        <CardHeader>
          <CardTitle>{t("builder.compatibility.title")}</CardTitle>
          <CardDescription className="text-destructive">
            {compatQuery.error ? getErrorMessage(t, compatQuery.error) : t("common.error")}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const report = compatQuery.data;
  const canUpgrade = report.sdkVersion !== report.latestSdkVersion;

  const badgeVariant =
    report.status === "native"
      ? "default"
      : report.status === "compat_shim"
        ? "secondary"
        : "outline";

  const statusLabel =
    report.status === "native"
      ? t("builder.compatibility.status.native")
      : report.status === "compat_shim"
        ? t("builder.compatibility.status.compat_shim")
        : t("builder.compatibility.status.deprecation_hints");

  return (
    <Card data-testid="app-compatibility-card">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{t("builder.compatibility.title")}</CardTitle>
            <Badge
              data-testid="compat-status-badge"
              variant={badgeVariant}
              className={
                report.status === "deprecation_hints"
                  ? "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : undefined
              }
            >
              {report.status === "native" ? (
                <CheckCircle2 className="me-1 h-3.5 w-3.5" aria-hidden="true" />
              ) : report.status === "compat_shim" ? (
                <Info className="me-1 h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ShieldAlert className="me-1 h-3.5 w-3.5" aria-hidden="true" />
              )}
              {statusLabel}
            </Badge>
          </div>
          <CardDescription>{t("builder.compatibility.description")}</CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {report.notices.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="clear-compat-notices-btn"
              disabled={clearNoticesMutation.isPending}
              onClick={() => clearNoticesMutation.mutate()}
            >
              <Trash2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {t("builder.compatibility.clearNotices")}
            </Button>
          )}
          {canUpgrade && (
            <Button
              type="button"
              size="sm"
              data-testid="upgrade-sdk-btn"
              disabled={upgradeMutation.isPending}
              onClick={() => upgradeMutation.mutate(report.latestSdkVersion)}
            >
              <ArrowUpCircle className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {t("builder.compatibility.upgradeSdk", { version: report.latestSdkVersion })}
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-md border p-3">
            <p className="text-xs text-muted-foreground">
              {t("builder.compatibility.sdkVersionLabel")}
            </p>
            <p className="mt-1 font-mono font-medium" data-testid="compat-sdk-version">
              {report.sdkVersion}
            </p>
          </div>
          <div className="rounded-md border p-3">
            <p className="text-xs text-muted-foreground">
              {t("builder.compatibility.platformVersionLabel")}
            </p>
            <p className="mt-1 font-mono font-medium">{report.platformVersion}</p>
          </div>
          <div className="rounded-md border p-3">
            <p className="text-xs text-muted-foreground">
              {t("builder.compatibility.sourceFormatLabel")}
            </p>
            <p className="mt-1 font-mono font-medium">
              {t("builder.compatibility.formatValue", { version: report.sourceFormatVersion })}
            </p>
          </div>
        </div>

        {report.appliedMigrations.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("builder.compatibility.appliedMigrationsHeading")}
            </h3>
            <ul className="space-y-1.5 text-sm">
              {report.appliedMigrations.map((step, idx) => (
                <li
                  key={`${step.id}-${idx}`}
                  className="rounded-md border bg-muted/30 px-3 py-2 text-xs"
                >
                  <span className="font-mono font-medium">{step.id}</span>
                  <span className="ms-2 text-muted-foreground">{step.description}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("builder.compatibility.noticesHeading")}
          </h3>
          {report.notices.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("builder.compatibility.noNotices")}</p>
          ) : (
            <ul className="space-y-2" data-testid="compat-notices-list">
              {report.notices.map((notice) => (
                <li
                  key={notice.id}
                  className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-amber-800 dark:text-amber-200">
                      {notice.code}
                    </span>
                    <span className="text-muted-foreground">
                      {t("builder.compatibility.hitCount", { count: notice.hitCount })}
                    </span>
                  </div>
                  <p className="text-foreground">{notice.message}</p>
                  {notice.scriptName && (
                    <p className="text-muted-foreground">
                      {t("builder.compatibility.scriptLabel", { name: notice.scriptName })}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
