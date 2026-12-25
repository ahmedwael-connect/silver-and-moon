import {
  API_NAME_PATTERN,
  CUSTOM_VIEW_MOUNT_MODES,
  CUSTOM_VIEW_OVERRIDE_TARGETS,
  type CustomViewDto,
  type CustomViewMountMode,
  type CustomViewOverrideTarget,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Code2,
  ExternalLink,
  FileCode2,
  Maximize2,
  Plus,
  ScanBarcode,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useAuth } from "@/features/auth/AuthContext";
import {
  CUSTOM_VIEW_TEMPLATES,
  type CustomViewTemplateId,
  getCustomViewTemplate,
} from "@/features/builder/custom-views/templates";
import { createCustomView, deleteCustomView, listCustomViews } from "@/lib/api/custom-views";
import { ApiError } from "@/lib/errors";
import { cn } from "@/lib/utils";

export interface AppCustomViewsCardProps {
  appId: string;
  appApiName: string;
  isLocked?: boolean;
}

function TemplateIcon({ id }: { id: CustomViewTemplateId }): ReactElement {
  if (id === "pos_terminal") {
    return <ShoppingCart className="h-5 w-5 text-primary" aria-hidden="true" />;
  }
  if (id === "kiosk_lookup") {
    return <ScanBarcode className="h-5 w-5 text-primary" aria-hidden="true" />;
  }
  return <FileCode2 className="h-5 w-5 text-primary" aria-hidden="true" />;
}

export function AppCustomViewsCard({
  appId,
  appApiName,
  isLocked = false,
}: AppCustomViewsCardProps): ReactElement {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const defaultCompany = user?.companies?.find((c) => c.isDefault) ?? user?.companies?.[0] ?? null;

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<CustomViewTemplateId>("pos_terminal");
  const [label, setLabel] = useState("");
  const [apiName, setApiName] = useState("pos_terminal");
  const [description, setDescription] = useState("");
  const [fullScreen, setFullScreen] = useState(true);
  const [mountMode, setMountMode] = useState<CustomViewMountMode>("page");
  const [targetModelApiName, setTargetModelApiName] = useState("");
  const [targetViewType, setTargetViewType] = useState<CustomViewOverrideTarget>("list");
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomViewDto | null>(null);

  const viewsQuery = useQuery({
    queryKey: ["builder", "custom-views", appId],
    queryFn: ({ signal }) => listCustomViews(appId, signal),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const tpl = getCustomViewTemplate(selectedTemplate);
      return createCustomView(appId, {
        apiName: apiName.trim(),
        label: label.trim(),
        description: description.trim() || null,
        icon: tpl.defaultIcon,
        sourceHtml: tpl.sourceHtml,
        sourceCss: tpl.sourceCss,
        sourceTs: tpl.sourceTs,
        allowedRoles: [],
        fullScreen,
        mountMode,
        targetModelApiName: mountMode === "page" ? null : targetModelApiName.trim() || null,
        targetViewType: mountMode === "view_override" ? targetViewType : null,
        enabled: true,
      });
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["builder", "custom-views", appId] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(t("builder.customViews.createdToast"));
      setCreateOpen(false);
      navigate(`/builder/custom-views/${created.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setFormError(err.message);
        toast.error(err.message);
      } else {
        const msg = err instanceof Error ? err.message : t("errors.INTERNAL_ERROR");
        setFormError(msg);
        toast.error(msg);
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCustomView(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["builder", "custom-views", appId] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(t("builder.customViews.deletedToast"));
      setPendingDelete(null);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : t("errors.INTERNAL_ERROR");
      toast.error(msg);
    },
  });

  const openCreateDialog = (): void => {
    const tpl = getCustomViewTemplate("pos_terminal");
    setSelectedTemplate("pos_terminal");
    setLabel(t("builder.customViews.templates.pos_terminal.title"));
    setApiName(tpl.defaultApiName);
    setDescription("");
    setFullScreen(tpl.fullScreen);
    setMountMode("page");
    setTargetModelApiName("");
    setTargetViewType("list");
    setFormError(null);
    setCreateOpen(true);
  };

  const handleSelectTemplate = (id: CustomViewTemplateId): void => {
    const tpl = getCustomViewTemplate(id);
    setSelectedTemplate(id);
    setApiName(tpl.defaultApiName);
    setLabel(t(`builder.customViews.templates.${id}.title`));
    setFullScreen(tpl.fullScreen);
    setFormError(null);
  };

  const handleCreateSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setFormError(null);
    if (!label.trim()) {
      setFormError(t("builder.customViews.errors.labelRequired"));
      return;
    }
    const trimmedApi = apiName.trim();
    if (!trimmedApi) {
      setFormError(t("builder.customViews.errors.apiNameRequired"));
      return;
    }
    if (!API_NAME_PATTERN.test(trimmedApi)) {
      setFormError(t("builder.customViews.errors.apiNameInvalid"));
      return;
    }
    if (mountMode !== "page" && !targetModelApiName.trim()) {
      setFormError(t("builder.customViews.errors.targetModelRequired"));
      return;
    }
    if (mountMode !== "page" && !API_NAME_PATTERN.test(targetModelApiName.trim())) {
      setFormError(t("builder.customViews.errors.apiNameInvalid"));
      return;
    }
    createMutation.mutate();
  };

  const views = viewsQuery.data ?? [];

  return (
    <Card data-testid="app-custom-views-card">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Code2 className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>{t("builder.customViews.title")}</span>
          </CardTitle>
          <CardDescription>{t("builder.customViews.description")}</CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          data-testid="new-custom-view-btn"
          disabled={isLocked}
          onClick={openCreateDialog}
        >
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("builder.customViews.newButton")}</span>
        </Button>
      </CardHeader>

      <CardContent>
        {views.length === 0 ? (
          <div
            data-testid="app-custom-views-empty"
            className="rounded-md border border-dashed border-border px-4 py-6 text-center"
          >
            <p className="text-sm font-medium text-foreground">
              {t("builder.customViews.emptyTitle")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("builder.customViews.emptyDescription")}
            </p>
          </div>
        ) : (
          <div
            className="grid grid-cols-1 gap-3 md:grid-cols-2"
            data-testid="app-custom-views-list"
          >
            {views.map((view) => {
              const liveHref = defaultCompany
                ? `/c/${encodeURIComponent(defaultCompany.code)}/apps/${encodeURIComponent(appApiName)}/views/${encodeURIComponent(view.apiName)}`
                : null;
              return (
                <div
                  key={view.id}
                  data-testid={`custom-view-item-${view.apiName}`}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{view.label}</span>
                      <Badge variant={view.enabled ? "default" : "secondary"}>
                        {view.enabled
                          ? t("builder.customViews.enabledBadge")
                          : t("builder.customViews.disabledBadge")}
                      </Badge>
                      {view.fullScreen ? (
                        <Badge variant="outline" className="gap-1">
                          <Maximize2 className="h-3 w-3" aria-hidden="true" />
                          <span>{t("builder.customViews.fullScreenBadge")}</span>
                        </Badge>
                      ) : null}
                      {view.packageManaged ? (
                        <Badge variant="secondary">
                          {t("builder.customViews.packageManagedBadge")}
                        </Badge>
                      ) : null}
                      <Badge variant="outline" className="font-mono text-xs">
                        {t("builder.customViews.revisionLabel", { revision: view.revision })}
                      </Badge>
                      <Badge
                        variant="secondary"
                        data-testid={`custom-view-mount-badge-${view.apiName}`}
                        className="text-xs"
                      >
                        {t(`builder.customViews.mountModes.${view.mountMode}`)}
                      </Badge>
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">{view.apiName}</p>
                    {view.description ? (
                      <p className="text-xs text-muted-foreground">{view.description}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild size="sm" variant="default">
                      <Link
                        to={`/builder/custom-views/${view.id}`}
                        data-testid={`open-custom-view-studio-${view.apiName}`}
                      >
                        <Code2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("builder.customViews.openStudio")}</span>
                      </Link>
                    </Button>
                    {liveHref ? (
                      <Button asChild size="sm" variant="outline">
                        <Link to={liveHref} data-testid={`open-custom-view-live-${view.apiName}`}>
                          <ExternalLink className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("builder.customViews.openLive")}</span>
                        </Link>
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isLocked || view.packageManaged}
                      data-testid={`delete-custom-view-${view.apiName}`}
                      onClick={() => setPendingDelete(view)}
                      aria-label={t("builder.customViews.delete")}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          data-testid="create-custom-view-dialog"
          className="max-h-[90vh] max-w-2xl overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>{t("builder.customViews.createDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.customViews.createDialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            {formError ? (
              <p
                role="alert"
                data-testid="create-custom-view-error"
                className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </p>
            ) : null}

            <div className="space-y-2">
              <Label>{t("builder.customViews.templateLabel")}</Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {CUSTOM_VIEW_TEMPLATES.map((tpl) => {
                  const selected = selectedTemplate === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      data-testid={`custom-view-template-${tpl.id}`}
                      aria-pressed={selected}
                      onClick={() => handleSelectTemplate(tpl.id)}
                      className={cn(
                        "flex flex-col items-start gap-2 rounded-lg border p-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "border-primary bg-primary/5"
                          : "border-border bg-card hover:border-primary/40",
                      )}
                    >
                      <TemplateIcon id={tpl.id} />
                      <span className="text-sm font-semibold text-foreground">
                        {t(`builder.customViews.templates.${tpl.id}.title`)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {t(`builder.customViews.templates.${tpl.id}.description`)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cv-create-label">{t("builder.customViews.fields.label")}</Label>
                <Input
                  id="cv-create-label"
                  data-testid="custom-view-label-input"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cv-create-api-name">
                  {t("builder.customViews.fields.apiName")}
                </Label>
                <Input
                  id="cv-create-api-name"
                  data-testid="custom-view-api-name-input"
                  value={apiName}
                  className="font-mono"
                  onChange={(e) => setApiName(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cv-create-description">
                {t("builder.customViews.fields.description")}
              </Label>
              <Input
                id="cv-create-description"
                data-testid="custom-view-description-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="cv-create-mount-mode">
                  {t("builder.customViews.fields.mountMode")}
                </Label>
                <select
                  id="cv-create-mount-mode"
                  data-testid="custom-view-mount-mode-select"
                  value={mountMode}
                  onChange={(e) => setMountMode(e.target.value as CustomViewMountMode)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {CUSTOM_VIEW_MOUNT_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {t(`builder.customViews.mountModes.${mode}`)}
                    </option>
                  ))}
                </select>
              </div>
              {mountMode !== "page" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="cv-create-target-model">
                    {t("builder.customViews.fields.targetModelApiName")}
                  </Label>
                  <Input
                    id="cv-create-target-model"
                    data-testid="custom-view-target-model-input"
                    value={targetModelApiName}
                    className="font-mono"
                    onChange={(e) => setTargetModelApiName(e.target.value)}
                  />
                </div>
              ) : null}
              {mountMode === "view_override" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="cv-create-target-view-type">
                    {t("builder.customViews.fields.targetViewType")}
                  </Label>
                  <select
                    id="cv-create-target-view-type"
                    data-testid="custom-view-target-view-type-select"
                    value={targetViewType}
                    onChange={(e) => setTargetViewType(e.target.value as CustomViewOverrideTarget)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {CUSTOM_VIEW_OVERRIDE_TARGETS.map((vt) => (
                      <option key={vt} value={vt}>
                        {t(`builder.customViews.overrideTargets.${vt}`)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>

            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={fullScreen}
                data-testid="custom-view-fullscreen-checkbox"
                onChange={(e) => setFullScreen(e.target.checked)}
              />
              <span>{t("builder.customViews.fields.fullScreen")}</span>
            </label>

            <DialogFooter className="gap-2 sm:justify-end">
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
                data-testid="create-custom-view-submit"
                disabled={createMutation.isPending}
              >
                {t("builder.customViews.newButton")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <DialogContent data-testid="delete-custom-view-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.customViews.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.customViews.deleteDescription", { label: pendingDelete?.label ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingDelete(null)}
              disabled={deleteMutation.isPending}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-delete-custom-view-btn"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (pendingDelete) deleteMutation.mutate(pendingDelete.id);
              }}
            >
              {t("builder.customViews.deleteConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
