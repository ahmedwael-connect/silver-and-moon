import { API_NAME_PATTERN, type AppIconConfig } from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GitFork, LayoutGrid, Lock, Palette, Pencil, Plus } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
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
import { AppCompatibilityCard } from "@/features/builder/AppCompatibilityCard";
import { AppDashboardsCard } from "@/features/builder/AppDashboardsCard";
import { AppErDiagram } from "@/features/builder/AppErDiagram";
import { AppIntegrationsCard } from "@/features/builder/AppIntegrationsCard";
import { AppMenuTreeEditor } from "@/features/builder/AppMenuTreeEditor";
import { AppModelExtensionsCard } from "@/features/builder/AppModelExtensionsCard";
import { AppCustomViewsCard } from "@/features/builder/custom-views/AppCustomViewsCard";
import { SettingsSchemaCard } from "@/features/builder/SettingsSchemaCard";
import { mapBuilderError } from "@/features/builder/builder-errors";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { AppIconBadge } from "@/features/shell/AppIconBadge";
import { resolveAppIconConfig } from "@/features/shell/circular-launcher-helpers";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { renameApp, updateApp } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export function BuilderModelsPage(): ReactElement {
  const { app: appApiName = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();

  const [renameOpen, setRenameOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "diagram">("grid");
  const [label, setLabel] = useState("");
  const [apiName, setApiName] = useState("");
  const [editLabel, setEditLabel] = useState("");
  const [editIconConfig, setEditIconConfig] = useState<AppIconConfig>({
    kind: "preset",
    icon: "AppWindow",
    color: "#ffffff",
    bgColor: "#0f172a",
  });
  const [editError, setEditError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ label?: string; apiName?: string }>({});
  const [bannerError, setBannerError] = useState<string | null>(null);

  const currentApp = overviewQuery.data?.apps.find((a) => a.apiName === appApiName);

  const editMutation = useMutation({
    mutationFn: () =>
      updateApp(currentApp?.id ?? "", {
        label: editLabel.trim(),
        iconConfig: editIconConfig,
      }),
    onSuccess: async () => {
      toast.success(t("builder.apps.updatedToast"));
      clearCatalogEtagCache();
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setEditOpen(false);
    },
    onError: (err) => {
      const mapped = mapBuilderError(err, t);
      setEditError(mapped.message);
    },
  });

  const renameMutation = useMutation({
    mutationFn: () =>
      renameApp(currentApp?.id ?? "", {
        label: label.trim(),
        apiName: apiName.trim(),
      }),
    onSuccess: async (updated) => {
      toast.success(t("builder.apps.renamedToast"));
      clearCatalogEtagCache();
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setRenameOpen(false);
      navigate(`/builder/apps/${updated.apiName}`, { replace: true });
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

  if (overviewQuery.isPending) {
    return <PageLoading />;
  }

  if (overviewQuery.isError) {
    return <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />;
  }

  if (!currentApp) {
    return <NotFoundPage />;
  }

  const openRenameDialog = (): void => {
    setLabel(currentApp.label);
    setApiName(currentApp.apiName);
    setFieldErrors({});
    setBannerError(null);
    setRenameOpen(true);
  };

  const openEditDialog = (): void => {
    setEditLabel(currentApp.label);
    setEditIconConfig(resolveAppIconConfig(currentApp.apiName, currentApp.iconConfig));
    setEditError(null);
    setEditOpen(true);
  };

  const handleEditSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setEditError(null);
    if (editLabel.trim().length === 0) {
      setEditError(t("builder.fieldEditor.errors.labelRequired"));
      return;
    }
    editMutation.mutate();
  };

  const handleRenameSubmit = (e: FormEvent): void => {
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
    renameMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <AppIconBadge
            iconConfig={resolveAppIconConfig(currentApp.apiName, currentApp.iconConfig)}
            size="md"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{currentApp.label}</h1>
              {currentApp.isLocked && (
                <Badge data-testid="app-locked-badge" variant="secondary">
                  <Lock className="me-1 h-3 w-3" aria-hidden="true" />
                  {t("builder.packages.lockedBadge")}
                </Badge>
              )}
            </div>
            <p className="font-mono text-xs text-muted-foreground">{currentApp.apiName}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            data-testid="edit-app-btn"
            disabled={Boolean(currentApp.isLocked)}
            onClick={openEditDialog}
          >
            <Palette className="me-2 h-4 w-4" aria-hidden="true" />
            <span>{t("builder.apps.editApp")}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="rename-app-btn"
            disabled={Boolean(currentApp.isLocked)}
            onClick={openRenameDialog}
          >
            <Pencil className="me-2 h-4 w-4" aria-hidden="true" />
            <span>{t("builder.apps.renameApp")}</span>
          </Button>
          <Button asChild data-testid="new-model-btn">
            <Link to={`/builder/apps/${currentApp.apiName}/new-model`}>
              <Plus className="me-2 h-4 w-4" aria-hidden="true" />
              <span>{t("builder.models.newModel")}</span>
            </Link>
          </Button>
        </div>
      </div>

      {currentApp.models.length === 0 ? (
        <EmptyState
          title={t("builder.models.emptyTitle")}
          description={t("builder.models.emptyDescription")}
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-muted-foreground">
              {t("builder.models.heading")}
            </h2>
            <div
              role="group"
              aria-label={t("builder.erDiagram.viewToggleLabel")}
              className="inline-flex items-center gap-1 rounded-md border bg-muted/40 p-1"
            >
              <Button
                type="button"
                size="sm"
                variant={viewMode === "grid" ? "default" : "ghost"}
                aria-pressed={viewMode === "grid"}
                data-testid="app-view-grid-btn"
                onClick={() => setViewMode("grid")}
                className="h-7 px-2.5 text-xs"
              >
                <LayoutGrid className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.erDiagram.viewModels")}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === "diagram" ? "default" : "ghost"}
                aria-pressed={viewMode === "diagram"}
                data-testid="app-view-diagram-btn"
                onClick={() => setViewMode("diagram")}
                className="h-7 px-2.5 text-xs"
              >
                <GitFork className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.erDiagram.viewDiagram")}</span>
              </Button>
            </div>
          </div>

          {viewMode === "diagram" ? (
            <AppErDiagram app={currentApp} overviewApps={overviewQuery.data?.apps ?? []} />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {currentApp.models.map((modelItem) => (
                <Link
                  key={modelItem.id}
                  to={`/builder/apps/${currentApp.apiName}/models/${modelItem.apiName}`}
                  data-testid={`model-card-${modelItem.apiName}`}
                  className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Card className="h-full transition-colors hover:border-primary/50">
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between gap-2 text-lg">
                        <span className="truncate">{modelItem.label}</span>
                        <Badge variant="secondary">
                          {modelItem.scope === "company"
                            ? t("builder.models.scopeCompany")
                            : t("builder.models.scopeShared")}
                        </Badge>
                      </CardTitle>
                      <CardDescription className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs">{modelItem.apiName}</span>
                        <span>
                          {t("builder.models.fieldCount", { count: modelItem.fieldCount })}
                        </span>
                      </CardDescription>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      <AppDashboardsCard
        appId={currentApp.id}
        defaultDashboardId={currentApp.defaultDashboardId ?? null}
        isLocked={Boolean(currentApp.isLocked)}
      />

      <AppCustomViewsCard
        appId={currentApp.id}
        appApiName={currentApp.apiName}
        isLocked={Boolean(currentApp.isLocked)}
      />

      <AppMenuTreeEditor
        appId={currentApp.id}
        appApiName={currentApp.apiName}
        models={currentApp.models}
      />

      <SettingsSchemaCard appId={currentApp.id} />

      <AppIntegrationsCard appId={currentApp.id} />

      <AppModelExtensionsCard
        appId={currentApp.id}
        appApiName={currentApp.apiName}
        isLocked={Boolean(currentApp.isLocked)}
        overviewApps={overviewQuery.data?.apps ?? []}
      />

      <AppCompatibilityCard appId={currentApp.id} />

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent data-testid="rename-app-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.apps.renameTitle")}</DialogTitle>
            <DialogDescription>{t("builder.apps.renameDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRenameSubmit} className="space-y-4">
            {bannerError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {bannerError}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="rename-app-label">{t("builder.names.label")}</Label>
              <Input
                id="rename-app-label"
                value={label}
                aria-invalid={Boolean(fieldErrors.label)}
                onChange={(e) => {
                  setLabel(e.target.value);
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.label;
                    return next;
                  });
                }}
              />
              {fieldErrors.label && (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors.label}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rename-app-api-name">{t("builder.names.apiName")}</Label>
              <Input
                id="rename-app-api-name"
                value={apiName}
                className="font-mono"
                aria-invalid={Boolean(fieldErrors.apiName)}
                onChange={(e) => {
                  setApiName(e.target.value);
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.apiName;
                    return next;
                  });
                }}
              />
              {fieldErrors.apiName && (
                <p
                  role="alert"
                  data-testid="rename-app-api-error"
                  className="text-xs text-destructive"
                >
                  {fieldErrors.apiName}
                </p>
              )}
            </div>
            <DialogFooter className="gap-2 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenameOpen(false)}
                disabled={renameMutation.isPending}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="rename-app-submit"
                disabled={renameMutation.isPending}
              >
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent data-testid="edit-app-dialog" className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("builder.apps.editTitle")}</DialogTitle>
            <DialogDescription>{t("builder.apps.editDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEditSubmit} className="space-y-4">
            {editError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {editError}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="edit-app-label">{t("builder.names.label")}</Label>
              <Input
                id="edit-app-label"
                data-testid="edit-app-label-input"
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
              />
            </div>

            <AppIconStudio
              value={editIconConfig}
              onChange={setEditIconConfig}
              appLabel={editLabel}
            />

            <DialogFooter className="gap-2 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditOpen(false)}
                disabled={editMutation.isPending}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" data-testid="edit-app-submit" disabled={editMutation.isPending}>
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
