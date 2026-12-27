import { API_NAME_PATTERN, type AppIconConfig } from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppIconStudio } from "@/features/builder/AppIconStudio";
import { mapBuilderError } from "@/features/builder/builder-errors";
import { slugifyApiName } from "@/features/builder/slugify";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { AppIconBadge } from "@/features/shell/AppIconBadge";
import { resolveAppIconConfig } from "@/features/shell/circular-launcher-helpers";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { createApp } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export function BuilderAppsPage(): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();

  const [createOpen, setCreateOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [apiName, setApiName] = useState("");
  const [apiNameTouched, setApiNameTouched] = useState(false);
  const [iconConfig, setIconConfig] = useState<AppIconConfig>({
    kind: "preset",
    icon: "AppWindow",
    color: "#ffffff",
    bgColor: "#0f172a",
  });
  const [fieldErrors, setFieldErrors] = useState<{ label?: string; apiName?: string }>({});
  const [bannerError, setBannerError] = useState<string | null>(null);

  const resetDialog = (): void => {
    setLabel("");
    setApiName("");
    setApiNameTouched(false);
    setIconConfig({
      kind: "preset",
      icon: "AppWindow",
      color: "#ffffff",
      bgColor: "#0f172a",
    });
    setFieldErrors({});
    setBannerError(null);
  };

  const createMutation = useMutation({
    mutationFn: () => createApp({ label: label.trim(), apiName: apiName.trim(), iconConfig }),
    onSuccess: async () => {
      toast.success(t("builder.apps.createdToast"));
      clearCatalogEtagCache();
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setCreateOpen(false);
      resetDialog();
    },
    onError: (err) => {
      const mapped = mapBuilderError(err, t);
      if (mapped.field === "apiName") {
        setFieldErrors((prev) => ({ ...prev, apiName: mapped.message }));
      } else {
        setBannerError(mapped.message);
      }
    },
  });

  const handleLabelChange = (nextLabel: string): void => {
    setLabel(nextLabel);
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.label;
      return next;
    });
    if (!apiNameTouched) {
      setApiName(slugifyApiName(nextLabel, "app"));
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.apiName;
        return next;
      });
    }
  };

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setBannerError(null);
    const nextErrors: { label?: string; apiName?: string } = {};
    if (label.trim().length === 0) {
      nextErrors.label = t("builder.fieldEditor.errors.labelRequired");
    }
    const trimmedApi = apiName.trim();
    if (trimmedApi.length === 0) {
      nextErrors.apiName = t("builder.fieldEditor.errors.apiNameRequired");
    } else if (!API_NAME_PATTERN.test(trimmedApi)) {
      nextErrors.apiName = t("builder.fieldEditor.errors.apiNameInvalid");
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }
    createMutation.mutate();
  };

  const showArabicGuidance =
    label.trim().length > 0 && !apiNameTouched && slugifyApiName(label, "app") === "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("builder.apps.heading")}</h1>
          <p className="text-sm text-muted-foreground">{t("builder.apps.description")}</p>
        </div>
        <Button
          type="button"
          data-testid="new-app-btn"
          onClick={() => {
            resetDialog();
            setCreateOpen(true);
          }}
        >
          <Plus className="me-2 h-4 w-4" aria-hidden="true" />
          <span>{t("builder.apps.newApp")}</span>
        </Button>
      </div>

      {overviewQuery.isPending && <PageLoading />}
      {overviewQuery.isError && (
        <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />
      )}
      {overviewQuery.data && overviewQuery.data.apps.length === 0 && (
        <EmptyState
          title={t("builder.apps.emptyTitle")}
          description={t("builder.apps.emptyDescription")}
        />
      )}

      {overviewQuery.data && overviewQuery.data.apps.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {overviewQuery.data.apps.map((appItem) => (
            <Link
              key={appItem.id}
              to={`/builder/apps/${appItem.apiName}`}
              data-testid={`app-card-${appItem.apiName}`}
              className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="h-full transition-colors hover:border-primary/50">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2 text-lg">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <AppIconBadge
                        iconConfig={resolveAppIconConfig(appItem.apiName, appItem.iconConfig)}
                        size="sm"
                      />
                      <span className="truncate">{appItem.label}</span>
                    </span>
                    {appItem.isLocked && (
                      <Badge
                        data-testid={`app-locked-badge-${appItem.apiName}`}
                        variant="secondary"
                      >
                        <Lock className="me-1 h-3 w-3" aria-hidden="true" />
                        {t("builder.packages.lockedBadge")}
                      </Badge>
                    )}
                  </CardTitle>
                  <CardDescription className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs">{appItem.apiName}</span>
                    <span>{t("builder.apps.modelCount", { count: appItem.models.length })}</span>
                  </CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            resetDialog();
          }
        }}
      >
        <DialogContent
          data-testid="create-app-dialog"
          className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
        >
          <DialogHeader className="shrink-0 border-b border-border px-6 pt-6 pb-4">
            <DialogTitle>{t("builder.apps.createTitle")}</DialogTitle>
            <DialogDescription>{t("builder.apps.createDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
              {bannerError && (
                <p
                  role="alert"
                  data-testid="create-app-banner-error"
                  className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {bannerError}
                </p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="app-label">{t("builder.names.label")}</Label>
                <Input
                  id="app-label"
                  value={label}
                  placeholder={t("builder.names.labelPlaceholder")}
                  aria-invalid={Boolean(fieldErrors.label)}
                  aria-describedby={fieldErrors.label ? "app-label-error" : undefined}
                  onChange={(e) => handleLabelChange(e.target.value)}
                />
                {fieldErrors.label && (
                  <p id="app-label-error" role="alert" className="text-xs text-destructive">
                    {fieldErrors.label}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="app-api-name">{t("builder.names.apiName")}</Label>
                <Input
                  id="app-api-name"
                  value={apiName}
                  className="font-mono"
                  aria-invalid={Boolean(fieldErrors.apiName)}
                  aria-describedby={
                    fieldErrors.apiName ? "app-api-name-error" : "app-api-name-help"
                  }
                  onChange={(e) => {
                    setApiNameTouched(true);
                    setApiName(e.target.value);
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.apiName;
                      return next;
                    });
                  }}
                />
                <p id="app-api-name-help" className="text-xs text-muted-foreground">
                  {showArabicGuidance
                    ? t("builder.names.arabicGuidance")
                    : t("builder.names.apiNameHelp")}
                </p>
                {fieldErrors.apiName && (
                  <p
                    id="app-api-name-error"
                    role="alert"
                    data-testid="app-api-name-error"
                    className="text-xs text-destructive"
                  >
                    {fieldErrors.apiName}
                  </p>
                )}
              </div>

              <AppIconStudio value={iconConfig} onChange={setIconConfig} appLabel={label} />
            </div>

            <DialogFooter className="shrink-0 gap-2 border-t border-border bg-background px-6 py-4 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={createMutation.isPending}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="create-app-submit"
                disabled={createMutation.isPending}
              >
                {t("common.create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
