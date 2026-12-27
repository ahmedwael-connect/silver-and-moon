import type { GalleryAppCardDto, GalleryPlanResponseDto, GalleryUninstallMode } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, RefreshCw, Search, Trash2 } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  canUninstallApp,
  filterGalleryApps,
  type GalleryStatusFilter,
  isPurgeConfirmValid,
} from "@/features/builder/gallery/gallery-helpers";
import type { InstallableAppItem } from "@/features/builder/packages/dependency-resolver";
import { StarterInstallModal } from "@/features/builder/packages/StarterInstallModal";
import { AppIconBadge } from "@/features/shell/AppIconBadge";
import { resolveAppIconConfig } from "@/features/shell/circular-launcher-helpers";
import {
  getGalleryApps,
  installGalleryApp,
  planGalleryInstall,
  scanGalleryApps,
  uninstallGalleryApp,
} from "@/lib/api/gallery";

const STATUS_FILTERS: readonly GalleryStatusFilter[] = [
  "all",
  "available",
  "installed",
  "upgrade_available",
  "uninstalled",
];

function statusBadgeVariant(
  status: GalleryAppCardDto["status"],
): "default" | "secondary" | "outline" {
  switch (status) {
    case "installed":
      return "default";
    case "upgrade_available":
      return "secondary";
    case "uninstalled":
      return "outline";
    case "available":
      return "outline";
  }
}

export function BuilderGalleryPage(): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<GalleryStatusFilter>("all");
  const [planTarget, setPlanTarget] = useState<GalleryAppCardDto | null>(null);
  const [planResult, setPlanResult] = useState<GalleryPlanResponseDto | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [confirmDestructive, setConfirmDestructive] = useState(false);
  const [uninstallTarget, setUninstallTarget] = useState<GalleryAppCardDto | null>(null);
  const [uninstallMode, setUninstallMode] = useState<GalleryUninstallMode>("safe");
  const [uninstallError, setUninstallError] = useState<string | null>(null);
  const [purgeConfirmText, setPurgeConfirmText] = useState("");
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [chainTarget, setChainTarget] = useState<InstallableAppItem | null>(null);

  const galleryQuery = useQuery({
    queryKey: ["meta", "gallery"],
    queryFn: getGalleryApps,
  });

  const invalidateAll = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["meta", "gallery"] }),
      queryClient.invalidateQueries({ queryKey: ["meta", "overview"] }),
      queryClient.invalidateQueries({ queryKey: ["catalog"] }),
    ]);
  };

  const scanMutation = useMutation({
    mutationFn: scanGalleryApps,
    onSuccess: (data) => {
      queryClient.setQueryData(["meta", "gallery"], data);
      setActionError(null);
      setActionFeedback(t("builder.gallery.scanComplete", { count: data.apps.length }));
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : t("common.error"));
    },
  });

  const planMutation = useMutation({
    mutationFn: (appApiName: string) => planGalleryInstall(appApiName, {}),
    onSuccess: (data) => {
      setPlanResult(data);
      setPlanError(null);
    },
    onError: (err) => {
      setPlanResult(null);
      setPlanError(err instanceof Error ? err.message : t("common.error"));
    },
  });

  const installMutation = useMutation({
    mutationFn: (vars: { appApiName: string; confirmDestructive: boolean }) =>
      installGalleryApp(vars.appApiName, { confirmDestructive: vars.confirmDestructive }),
    onSuccess: async (data) => {
      setPlanTarget(null);
      setPlanResult(null);
      setConfirmDestructive(false);
      setActionError(null);
      setActionFeedback(
        t("builder.gallery.installSuccess", { apps: data.installedApps.join(", ") }),
      );
      await invalidateAll();
    },
    onError: (err) => {
      setPlanError(err instanceof Error ? err.message : t("common.error"));
    },
  });

  const uninstallMutation = useMutation({
    mutationFn: ({
      appApiName,
      mode,
      confirmAppName,
    }: {
      appApiName: string;
      mode: GalleryUninstallMode;
      confirmAppName?: string;
    }) => uninstallGalleryApp(appApiName, { mode, confirmAppName }),
    onSuccess: async (data) => {
      setUninstallTarget(null);
      setUninstallError(null);
      setPurgeConfirmText("");
      setActionError(null);
      setActionFeedback(
        data.mode === "purge"
          ? t("builder.gallery.purgeSuccess", { app: data.appApiName })
          : t("builder.gallery.safeUninstallSuccess", { app: data.appApiName }),
      );
      await invalidateAll();
    },
    onError: (err) => {
      setUninstallError(err instanceof Error ? err.message : t("common.error"));
    },
  });

  const installableGalleryCatalog = useMemo<InstallableAppItem[]>(() => {
    if (!galleryQuery.data) return [];
    return galleryQuery.data.apps.map((app) => ({
      apiName: app.apiName,
      label: app.label,
      version: app.availableVersion ?? app.installedVersion ?? null,
      dependsOn: app.depends,
      installed: app.status === "installed" || app.status === "upgrade_available",
    }));
  }, [galleryQuery.data]);

  const openInstallPlan = (app: GalleryAppCardDto): void => {
    const installedSet = new Set(
      installableGalleryCatalog.filter((c) => c.installed).map((c) => c.apiName),
    );
    const hasMissingDeps =
      (app.status === "available" || app.status === "uninstalled") &&
      app.depends.some((dep) => !installedSet.has(dep));

    if (hasMissingDeps) {
      const targetItem = installableGalleryCatalog.find((c) => c.apiName === app.apiName) ?? null;
      if (targetItem) {
        setActionError(null);
        setChainTarget(targetItem);
        return;
      }
    }

    setPlanTarget(app);
    setPlanResult(null);
    setPlanError(null);
    setConfirmDestructive(false);
    planMutation.mutate(app.apiName);
  };

  const handleGalleryInstallItem = async (
    item: InstallableAppItem,
    onPhase: (phase: "planning" | "installing") => void,
  ): Promise<void> => {
    onPhase("planning");
    await planGalleryInstall(item.apiName, {});
    onPhase("installing");
    await installGalleryApp(item.apiName, { confirmDestructive: false });
  };

  const openUninstallDialog = (app: GalleryAppCardDto, initialMode: GalleryUninstallMode): void => {
    setUninstallTarget(app);
    setUninstallMode(initialMode);
    setUninstallError(null);
    setPurgeConfirmText("");
    setActionError(null);
  };

  const hasDestructiveSteps = Boolean(
    planResult?.steps.some((step) =>
      step.packagePlan?.modelPlans.some((mp) => mp.highestClass === "destructive"),
    ),
  );

  const filteredApps = useMemo(() => {
    if (!galleryQuery.data) return [];
    return filterGalleryApps(galleryQuery.data.apps, searchQuery, statusFilter);
  }, [galleryQuery.data, searchQuery, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("builder.gallery.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("builder.gallery.subtitle")}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          data-testid="gallery-scan-btn"
          disabled={scanMutation.isPending}
          onClick={() => scanMutation.mutate()}
        >
          <RefreshCw
            className={`me-2 h-4 w-4 ${scanMutation.isPending ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          {t("builder.gallery.refreshScan")}
        </Button>
      </div>

      {actionFeedback && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionFeedback}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("builder.gallery.searchPlaceholder")}
            aria-label={t("builder.gallery.searchPlaceholder")}
            data-testid="gallery-search-input"
            className="ps-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group">
          {STATUS_FILTERS.map((filter) => (
            <Button
              key={filter}
              type="button"
              size="sm"
              variant={statusFilter === filter ? "default" : "outline"}
              data-testid={`gallery-filter-${filter}`}
              onClick={() => setStatusFilter(filter)}
            >
              {t(`builder.gallery.filters.${filter}`)}
            </Button>
          ))}
        </div>
      </div>

      {galleryQuery.isPending && <PageLoading />}
      {galleryQuery.isError && (
        <ErrorState error={galleryQuery.error} onRetry={() => void galleryQuery.refetch()} />
      )}

      {galleryQuery.data && (
        <>
          {galleryQuery.data.errors.length > 0 && (
            <Card className="border-amber-500/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">
                  {t("builder.gallery.scanWarningsTitle")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs text-muted-foreground">
                {galleryQuery.data.errors.map((errItem) => (
                  <div key={`${errItem.path}:${errItem.message}`} className="flex flex-wrap gap-2">
                    <span className="font-mono">{errItem.path}</span>
                    <span>{errItem.message}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {filteredApps.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {t("builder.gallery.empty")}
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredApps.map((app) => (
                <Card
                  key={app.apiName}
                  data-testid={`gallery-card-${app.apiName}`}
                  className="flex flex-col justify-between"
                >
                  <CardHeader className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <AppIconBadge
                          iconConfig={resolveAppIconConfig(app.apiName, app.iconConfig)}
                          size="md"
                        />
                        <div>
                          <CardTitle className="text-base">{app.label}</CardTitle>
                          <p className="font-mono text-xs text-muted-foreground">{app.apiName}</p>
                        </div>
                      </div>
                      <Badge
                        variant={statusBadgeVariant(app.status)}
                        data-testid={`gallery-status-${app.apiName}`}
                      >
                        {t(`builder.gallery.status.${app.status}`)}
                      </Badge>
                    </div>

                    {app.description && (
                      <p className="text-sm text-muted-foreground">{app.description}</p>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="outline">
                        {t(`builder.gallery.source.${app.sourceKind}`)}
                      </Badge>
                      {app.installedVersion && (
                        <Badge variant="outline">
                          {t("builder.gallery.installedVersion", { version: app.installedVersion })}
                        </Badge>
                      )}
                      {app.availableVersion && app.availableVersion !== app.installedVersion && (
                        <Badge variant="outline">
                          {t("builder.gallery.availableVersion", { version: app.availableVersion })}
                        </Badge>
                      )}
                      {app.category && <Badge variant="secondary">{app.category}</Badge>}
                    </div>

                    {app.depends.length > 0 && (
                      <div className="text-xs text-muted-foreground">
                        {t("builder.gallery.dependsOn", { deps: app.depends.join(", ") })}
                      </div>
                    )}

                    {app.dependents.length > 0 && (
                      <div className="text-xs text-muted-foreground">
                        {t("builder.gallery.requiredBy", { deps: app.dependents.join(", ") })}
                      </div>
                    )}

                    {!app.compatible && (
                      <div className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-xs text-destructive">
                        {app.compatibilityReason ?? t("builder.gallery.incompatible")}
                      </div>
                    )}
                  </CardHeader>

                  <CardContent className="pt-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {(app.status === "available" || app.status === "uninstalled") && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={!app.compatible}
                          data-testid={`gallery-install-btn-${app.apiName}`}
                          onClick={() => openInstallPlan(app)}
                        >
                          <Download className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {app.status === "uninstalled"
                            ? t("builder.gallery.actions.reinstall")
                            : t("builder.gallery.actions.install")}
                        </Button>
                      )}

                      {app.status === "upgrade_available" && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={!app.compatible}
                          data-testid={`gallery-upgrade-btn-${app.apiName}`}
                          onClick={() => openInstallPlan(app)}
                        >
                          <Download className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {t("builder.gallery.actions.upgrade")}
                        </Button>
                      )}

                      {app.status === "installed" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`gallery-uninstall-btn-${app.apiName}`}
                          onClick={() => openUninstallDialog(app, "safe")}
                        >
                          <Trash2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {t("builder.gallery.actions.uninstall")}
                        </Button>
                      )}

                      {app.status === "uninstalled" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          data-testid={`gallery-purge-btn-${app.apiName}`}
                          onClick={() => openUninstallDialog(app, "purge")}
                        >
                          <Trash2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {t("builder.gallery.actions.purge")}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {/* Install / Upgrade Plan Modal */}
      <Dialog
        open={planTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPlanTarget(null);
            setPlanResult(null);
            setPlanError(null);
            setConfirmDestructive(false);
          }
        }}
      >
        <DialogContent data-testid="gallery-plan-dialog">
          <DialogHeader>
            <DialogTitle>
              {t("builder.gallery.planModal.title", { app: planTarget?.label ?? "" })}
            </DialogTitle>
            <DialogDescription>{t("builder.gallery.planModal.description")}</DialogDescription>
          </DialogHeader>

          {planMutation.isPending && <PageLoading />}

          {planError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {planError}
            </div>
          )}

          {planResult && (
            <div className="space-y-3">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t("builder.gallery.planModal.installOrder")}
              </div>
              <ul className="space-y-2">
                {planResult.steps.map((step) => (
                  <li
                    key={step.appApiName}
                    className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{step.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {step.appApiName}
                      </span>
                    </div>
                    <Badge variant="outline">
                      {t(`builder.gallery.planModal.stepAction.${step.action}`)}
                      {step.toVersion ? ` ${step.toVersion}` : ""}
                    </Badge>
                  </li>
                ))}
              </ul>

              {planResult.blockers.length > 0 && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                  {planResult.blockers.join("; ")}
                </div>
              )}

              {hasDestructiveSteps && (
                <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
                  <p className="text-xs font-medium text-destructive">
                    {t("builder.gallery.planModal.destructiveWarning")}
                  </p>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      data-testid="gallery-confirm-destructive-checkbox"
                      checked={confirmDestructive}
                      onChange={(e) => setConfirmDestructive(e.target.checked)}
                      className="h-4 w-4 rounded border-input"
                    />
                    <span>{t("builder.gallery.planModal.confirmDestructive")}</span>
                  </label>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPlanTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              data-testid="gallery-confirm-install-btn"
              disabled={
                planMutation.isPending ||
                installMutation.isPending ||
                !planResult ||
                planResult.blockers.length > 0 ||
                (hasDestructiveSteps && !confirmDestructive)
              }
              onClick={() => {
                if (planTarget) {
                  installMutation.mutate({
                    appApiName: planTarget.apiName,
                    confirmDestructive,
                  });
                }
              }}
            >
              {installMutation.isPending
                ? t("builder.gallery.planModal.installing")
                : t("builder.gallery.planModal.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Safe vs Purge Uninstall Dialog */}
      <Dialog
        open={uninstallTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setUninstallTarget(null);
            setUninstallError(null);
            setPurgeConfirmText("");
          }
        }}
      >
        <DialogContent data-testid="gallery-uninstall-dialog">
          <DialogHeader>
            <DialogTitle>
              {t("builder.gallery.uninstallModal.title", { app: uninstallTarget?.label ?? "" })}
            </DialogTitle>
            <DialogDescription>{t("builder.gallery.uninstallModal.description")}</DialogDescription>
          </DialogHeader>

          {uninstallError && (
            <div
              role="alert"
              data-testid="gallery-uninstall-error"
              className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {uninstallError}
            </div>
          )}

          {uninstallTarget && (
            <div className="space-y-4">
              {!canUninstallApp(uninstallTarget) && (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                >
                  {t("builder.gallery.uninstallModal.blockedByDependents", {
                    deps: uninstallTarget.dependents.join(", "),
                  })}
                </div>
              )}

              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={uninstallMode === "safe" ? "default" : "outline"}
                  data-testid="gallery-mode-safe-btn"
                  onClick={() => setUninstallMode("safe")}
                >
                  {t("builder.gallery.uninstallModal.safeMode")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={uninstallMode === "purge" ? "destructive" : "outline"}
                  data-testid="gallery-mode-purge-btn"
                  onClick={() => setUninstallMode("purge")}
                >
                  {t("builder.gallery.uninstallModal.purgeMode")}
                </Button>
              </div>

              <p className="text-sm text-muted-foreground">
                {uninstallMode === "safe"
                  ? t("builder.gallery.uninstallModal.safeHelp")
                  : t("builder.gallery.uninstallModal.purgeHelp")}
              </p>

              {uninstallMode === "purge" && (
                <div className="space-y-2">
                  <Label htmlFor="purge-confirm-input">
                    {t("builder.gallery.uninstallModal.purgeConfirmLabel", {
                      app: uninstallTarget.apiName,
                    })}
                  </Label>
                  <Input
                    id="purge-confirm-input"
                    data-testid="gallery-purge-confirm-input"
                    value={purgeConfirmText}
                    onChange={(e) => setPurgeConfirmText(e.target.value)}
                    placeholder={uninstallTarget.apiName}
                  />
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setUninstallTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant={uninstallMode === "purge" ? "destructive" : "default"}
              data-testid="gallery-confirm-uninstall-btn"
              disabled={
                uninstallMutation.isPending ||
                !uninstallTarget ||
                !canUninstallApp(uninstallTarget) ||
                (uninstallMode === "purge" &&
                  !isPurgeConfirmValid(uninstallTarget.apiName, purgeConfirmText))
              }
              onClick={() => {
                if (uninstallTarget) {
                  uninstallMutation.mutate({
                    appApiName: uninstallTarget.apiName,
                    mode: uninstallMode,
                    ...(uninstallMode === "purge"
                      ? { confirmAppName: purgeConfirmText.trim() }
                      : {}),
                  });
                }
              }}
            >
              {uninstallMode === "purge"
                ? t("builder.gallery.uninstallModal.confirmPurge")
                : t("builder.gallery.uninstallModal.confirmSafe")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <StarterInstallModal
        open={chainTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setChainTarget(null);
          }
        }}
        target={chainTarget}
        catalog={installableGalleryCatalog}
        onInstallItem={handleGalleryInstallItem}
        onComplete={async (installedApps) => {
          if (installedApps.length > 0) {
            setActionError(null);
            setActionFeedback(
              t("builder.gallery.installSuccess", { apps: installedApps.join(", ") }),
            );
          }
          await invalidateAll();
        }}
      />
    </div>
  );
}
