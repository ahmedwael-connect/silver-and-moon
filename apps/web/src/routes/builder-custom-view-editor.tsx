import {
  CUSTOM_VIEW_MOUNT_MODES,
  CUSTOM_VIEW_OVERRIDE_TARGETS,
  type CustomViewMountMode,
  type CustomViewOverrideTarget,
  type RuntimeCustomViewDto,
  type UserCompanyMembershipDto,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { lazy, type ReactElement, Suspense, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/features/auth/AuthContext";
import { CUSTOM_VIEW_SM_DTS } from "@/features/builder/custom-views/templates";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { CompanyProvider } from "@/features/companies/CompanyContext";
import { CustomViewHost, type CustomViewRpcLogEntry } from "@/features/custom-views/CustomViewHost";
import { getCustomView, updateCustomView } from "@/lib/api/custom-views";
import { ApiError } from "@/lib/errors";
import { cn } from "@/lib/utils";

const LazyMonacoCodeEditor = lazy(() => import("@/features/builder/scripts/MonacoCodeEditor"));

type SourceTab = "html" | "css" | "ts";

const FALLBACK_PREVIEW_COMPANY: UserCompanyMembershipDto = {
  id: "preview-company",
  code: "MAIN",
  name: "Preview Company",
  isDefault: true,
};

function formatCompileError(err: unknown): { code: string; message: string } | null {
  if (!err) return null;
  if (err instanceof ApiError) {
    return { code: err.code || "COMPILE_ERROR", message: err.message };
  }
  if (err instanceof Error) {
    return { code: "ERROR", message: err.message };
  }
  return { code: "ERROR", message: String(err) };
}

function parseRolesInput(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function BuilderCustomViewEditorPage(): ReactElement {
  const { viewId = "" } = useParams();
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();

  const viewQuery = useQuery({
    queryKey: ["builder", "custom-view", viewId],
    queryFn: ({ signal }) => getCustomView(viewId, signal),
    enabled: Boolean(viewId),
  });

  const savedView = viewQuery.data;

  const [initializedId, setInitializedId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("");
  const [fullScreen, setFullScreen] = useState(false);
  const [mountMode, setMountMode] = useState<CustomViewMountMode>("page");
  const [targetModelApiName, setTargetModelApiName] = useState("");
  const [targetViewType, setTargetViewType] = useState<CustomViewOverrideTarget>("list");
  const [enabled, setEnabled] = useState(true);
  const [allowedRolesText, setAllowedRolesText] = useState("");
  const [sourceHtml, setSourceHtml] = useState("");
  const [sourceCss, setSourceCss] = useState("");
  const [sourceTs, setSourceTs] = useState("");
  const [activeTab, setActiveTab] = useState<SourceTab>("ts");
  const [readOnlyPreview, setReadOnlyPreview] = useState(true);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [rpcLog, setRpcLog] = useState<CustomViewRpcLogEntry[]>([]);
  const [compileError, setCompileError] = useState<{ code: string; message: string } | null>(null);

  if (savedView && initializedId !== `${savedView.id}:${savedView.revision}`) {
    setInitializedId(`${savedView.id}:${savedView.revision}`);
    setLabel(savedView.label);
    setDescription(savedView.description ?? "");
    setIcon(savedView.icon ?? "");
    setFullScreen(savedView.fullScreen);
    setMountMode(savedView.mountMode);
    setTargetModelApiName(savedView.targetModelApiName ?? "");
    setTargetViewType(savedView.targetViewType ?? "list");
    setEnabled(savedView.enabled);
    setAllowedRolesText(savedView.allowedRoles.join(", "));
    setSourceHtml(savedView.sourceHtml);
    setSourceCss(savedView.sourceCss);
    setSourceTs(savedView.sourceTs);
    setCompileError(null);
  }

  const appMeta = overviewQuery.data?.apps.find((a) => a.id === savedView?.appId);
  const memberships: UserCompanyMembershipDto[] =
    user?.companies && user.companies.length > 0 ? user.companies : [FALLBACK_PREVIEW_COMPANY];
  const previewCompany: UserCompanyMembershipDto =
    memberships.find((c) => c.isDefault) ?? memberships[0] ?? FALLBACK_PREVIEW_COMPANY;

  const isDirty = savedView
    ? label !== savedView.label ||
      description !== (savedView.description ?? "") ||
      icon !== (savedView.icon ?? "") ||
      fullScreen !== savedView.fullScreen ||
      mountMode !== savedView.mountMode ||
      (mountMode === "page" ? "" : targetModelApiName.trim()) !==
        (savedView.targetModelApiName ?? "") ||
      (mountMode === "view_override" ? targetViewType : null) !== savedView.targetViewType ||
      enabled !== savedView.enabled ||
      allowedRolesText !== savedView.allowedRoles.join(", ") ||
      sourceHtml !== savedView.sourceHtml ||
      sourceCss !== savedView.sourceCss ||
      sourceTs !== savedView.sourceTs
    : false;

  const saveMutation = useMutation({
    mutationFn: () =>
      updateCustomView(viewId, {
        label: label.trim() || savedView?.label || "Custom View",
        description: description.trim() || null,
        icon: icon.trim() || null,
        fullScreen,
        mountMode,
        targetModelApiName: mountMode === "page" ? null : targetModelApiName.trim() || null,
        targetViewType: mountMode === "view_override" ? targetViewType : null,
        enabled,
        allowedRoles: parseRolesInput(allowedRolesText),
        sourceHtml,
        sourceCss,
        sourceTs,
      }),
    onSuccess: (updated) => {
      setCompileError(null);
      queryClient.setQueryData(["builder", "custom-view", viewId], updated);
      void queryClient.invalidateQueries({ queryKey: ["builder", "custom-views", updated.appId] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setPreviewNonce((n) => n + 1);
      toast.success(t("builder.customViews.updatedToast"));
    },
    onError: (err) => {
      const formatted = formatCompileError(err);
      setCompileError(formatted);
      if (formatted) {
        toast.error(formatted.message);
      }
    },
  });

  const handleSave = useCallback((): void => {
    if (!savedView || savedView.packageManaged || saveMutation.isPending) return;
    setCompileError(null);
    saveMutation.mutate();
  }, [savedView, saveMutation]);

  const handleRpcEvent = useCallback((entry: CustomViewRpcLogEntry): void => {
    setRpcLog((prev) => [entry, ...prev].slice(0, 100));
  }, []);

  const previewView: RuntimeCustomViewDto | null = useMemo(() => {
    if (!savedView) return null;
    return {
      id: savedView.id,
      appApiName: appMeta?.apiName ?? "app",
      apiName: savedView.apiName,
      label: label || savedView.label,
      description: description || null,
      icon: icon || null,
      sourceHtml: savedView.sourceHtml,
      sourceCss: savedView.sourceCss,
      compiledJs: savedView.compiledJs,
      fullScreen,
      mountMode,
      targetModelApiName: mountMode === "page" ? null : targetModelApiName.trim() || null,
      targetViewType: mountMode === "view_override" ? targetViewType : null,
      revision: savedView.revision + previewNonce,
    };
  }, [
    savedView,
    appMeta?.apiName,
    label,
    description,
    icon,
    fullScreen,
    mountMode,
    targetModelApiName,
    targetViewType,
    previewNonce,
  ]);

  if (viewQuery.isPending) {
    return <PageLoading />;
  }

  if (viewQuery.isError) {
    if (viewQuery.error instanceof ApiError && viewQuery.error.status === 404) {
      return <NotFoundPage />;
    }
    return <ErrorState error={viewQuery.error} onRetry={() => void viewQuery.refetch()} />;
  }

  if (!savedView) {
    return <NotFoundPage />;
  }

  const isReadOnly = savedView.packageManaged;
  const liveHref = appMeta
    ? `/c/${encodeURIComponent(previewCompany.code)}/apps/${encodeURIComponent(appMeta.apiName)}/views/${encodeURIComponent(savedView.apiName)}`
    : null;
  const backHref = appMeta ? `/builder/apps/${appMeta.apiName}` : "/builder";

  const activeLanguage = activeTab === "html" ? "html" : activeTab === "css" ? "css" : "typescript";
  const activeValue =
    activeTab === "html" ? sourceHtml : activeTab === "css" ? sourceCss : sourceTs;
  const compileErrorHeader = compileError
    ? `${t("customViews.studio.compileErrorTitle")} (${compileError.code})`
    : "";
  const handleActiveChange = (next: string): void => {
    if (activeTab === "html") setSourceHtml(next);
    else if (activeTab === "css") setSourceCss(next);
    else setSourceTs(next);
  };

  return (
    <div className="space-y-4" data-testid="custom-view-studio-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link to={backHref}>
              <ArrowLeft className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("customViews.studio.backToApp")}</span>
            </Link>
          </Button>
          <h1 className="truncate text-xl font-semibold text-foreground">{savedView.label}</h1>
          <Badge variant="outline" className="font-mono text-xs">
            {savedView.apiName}
          </Badge>
          <Badge variant="secondary" className="font-mono text-xs">
            {t("builder.customViews.revisionLabel", { revision: savedView.revision })}
          </Badge>
          {isDirty ? (
            <Badge variant="outline" data-testid="studio-unsaved-badge">
              {t("customViews.studio.unsavedBadge")}
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {liveHref ? (
            <Button asChild variant="outline" size="sm">
              <Link to={liveHref} data-testid="studio-open-live-btn">
                <ExternalLink className="me-1.5 h-4 w-4" aria-hidden="true" />
                <span>{t("customViews.studio.openLive")}</span>
              </Link>
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            data-testid="studio-save-btn"
            disabled={isReadOnly || saveMutation.isPending}
            onClick={handleSave}
          >
            <Save className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>
              {saveMutation.isPending
                ? t("customViews.studio.saving")
                : t("customViews.studio.saveAndCompile")}
            </span>
          </Button>
        </div>
      </div>

      {isReadOnly ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t("customViews.studio.packageManagedBanner")}</span>
        </div>
      ) : null}

      {compileError ? (
        <div
          role="alert"
          data-testid="studio-compile-error"
          className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <div className="font-semibold">{compileErrorHeader}</div>
            <pre className="whitespace-pre-wrap break-words font-mono text-xs">
              {compileError.message}
            </pre>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium">
                {t("customViews.studio.metadataHeading")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="studio-label">{t("builder.customViews.fields.label")}</Label>
                  <Input
                    id="studio-label"
                    data-testid="studio-label-input"
                    value={label}
                    disabled={isReadOnly}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="studio-icon">{t("builder.customViews.fields.icon")}</Label>
                  <Input
                    id="studio-icon"
                    data-testid="studio-icon-input"
                    value={icon}
                    disabled={isReadOnly}
                    onChange={(e) => setIcon(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="studio-description">
                  {t("builder.customViews.fields.description")}
                </Label>
                <Input
                  id="studio-description"
                  data-testid="studio-description-input"
                  value={description}
                  disabled={isReadOnly}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="studio-roles">{t("builder.customViews.fields.allowedRoles")}</Label>
                <Input
                  id="studio-roles"
                  data-testid="studio-roles-input"
                  value={allowedRolesText}
                  disabled={isReadOnly}
                  onChange={(e) => setAllowedRolesText(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="studio-mount-mode">
                    {t("builder.customViews.fields.mountMode")}
                  </Label>
                  <select
                    id="studio-mount-mode"
                    data-testid="studio-mount-mode-select"
                    value={mountMode}
                    disabled={isReadOnly}
                    onChange={(e) => setMountMode(e.target.value as CustomViewMountMode)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
                  >
                    {CUSTOM_VIEW_MOUNT_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {t(`builder.customViews.mountModes.${mode}`)}
                      </option>
                    ))}
                  </select>
                </div>
                {mountMode !== "page" ? (
                  <div className="space-y-1">
                    <Label htmlFor="studio-target-model">
                      {t("builder.customViews.fields.targetModelApiName")}
                    </Label>
                    <Input
                      id="studio-target-model"
                      data-testid="studio-target-model-input"
                      value={targetModelApiName}
                      disabled={isReadOnly}
                      className="font-mono"
                      onChange={(e) => setTargetModelApiName(e.target.value)}
                    />
                  </div>
                ) : null}
                {mountMode === "view_override" ? (
                  <div className="space-y-1">
                    <Label htmlFor="studio-target-view-type">
                      {t("builder.customViews.fields.targetViewType")}
                    </Label>
                    <select
                      id="studio-target-view-type"
                      data-testid="studio-target-view-type-select"
                      value={targetViewType}
                      disabled={isReadOnly}
                      onChange={(e) =>
                        setTargetViewType(e.target.value as CustomViewOverrideTarget)
                      }
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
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
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={fullScreen}
                    disabled={isReadOnly}
                    data-testid="studio-fullscreen-checkbox"
                    onChange={(e) => setFullScreen(e.target.checked)}
                  />
                  <span>{t("builder.customViews.fields.fullScreen")}</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={isReadOnly}
                    data-testid="studio-enabled-checkbox"
                    onChange={(e) => setEnabled(e.target.checked)}
                  />
                  <span>{t("builder.customViews.fields.enabled")}</span>
                </label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <div
                role="tablist"
                aria-label={t("builder.customViews.title")}
                className="inline-flex w-fit items-center gap-1 rounded-md border border-border bg-muted/40 p-1"
              >
                {(["html", "css", "ts"] as const).map((tab) => {
                  const selected = activeTab === tab;
                  return (
                    <Button
                      key={tab}
                      type="button"
                      role="tab"
                      size="sm"
                      aria-selected={selected}
                      variant={selected ? "default" : "ghost"}
                      data-testid={`studio-tab-${tab}`}
                      className="h-7 px-3 text-xs"
                      onClick={() => setActiveTab(tab)}
                    >
                      {t(`customViews.studio.tabs.${tab}`)}
                    </Button>
                  );
                })}
              </div>
            </CardHeader>
            <CardContent>
              <Suspense
                fallback={<div className="h-[460px] w-full animate-pulse rounded-md bg-muted" />}
              >
                <LazyMonacoCodeEditor
                  key={activeTab}
                  value={activeValue}
                  onChange={handleActiveChange}
                  language={activeLanguage}
                  {...(activeTab === "ts" ? { dts: CUSTOM_VIEW_SM_DTS } : {})}
                  height="460px"
                  readOnly={isReadOnly}
                  onSaveShortcut={handleSave}
                />
              </Suspense>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">
                {t("customViews.studio.previewHeading")}
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={readOnlyPreview ? "default" : "destructive"}
                  aria-pressed={readOnlyPreview}
                  data-testid="studio-safe-preview-toggle"
                  onClick={() => setReadOnlyPreview((prev) => !prev)}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {readOnlyPreview
                      ? t("customViews.studio.safePreviewLabel")
                      : t("customViews.studio.liveWriteLabel")}
                  </span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="studio-refresh-preview-btn"
                  onClick={() => setPreviewNonce((n) => n + 1)}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("customViews.studio.refreshPreview")}</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-xs text-muted-foreground">
                {readOnlyPreview
                  ? t("customViews.studio.safePreviewHint")
                  : t("customViews.studio.liveWriteHint")}
              </p>
              {previewView ? (
                <CompanyProvider company={previewCompany} memberships={memberships}>
                  <CustomViewHost
                    view={previewView}
                    readOnlyPreview={readOnlyPreview}
                    onRpcEvent={handleRpcEvent}
                    className="flex h-[420px] w-full flex-col gap-2"
                  />
                </CompanyProvider>
              ) : null}
            </CardContent>
          </Card>

          <Card data-testid="studio-rpc-log-panel">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium">
                {t("customViews.studio.rpcLogTitle")}
              </CardTitle>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-testid="studio-rpc-log-clear"
                disabled={rpcLog.length === 0}
                onClick={() => setRpcLog([])}
                className="h-7 gap-1 px-2 text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("customViews.studio.clearLog")}</span>
              </Button>
            </CardHeader>
            <CardContent>
              {rpcLog.length === 0 ? (
                <p data-testid="studio-rpc-log-empty" className="text-xs text-muted-foreground">
                  {t("customViews.studio.rpcLogEmpty")}
                </p>
              ) : (
                <ul
                  className="max-h-56 space-y-1.5 overflow-y-auto"
                  data-testid="studio-rpc-log-list"
                >
                  {rpcLog.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge
                          variant={
                            entry.status === "error"
                              ? "destructive"
                              : entry.status === "simulated"
                                ? "secondary"
                                : "default"
                          }
                          className={cn("shrink-0 text-[10px]")}
                        >
                          {t(`customViews.studio.status.${entry.status}`)}
                        </Badge>
                        <span className="shrink-0 font-mono font-medium">{entry.method}</span>
                        <span className="truncate text-muted-foreground">{entry.summary}</span>
                      </div>
                      <span className="shrink-0 font-mono text-muted-foreground">
                        {t("customViews.studio.durationMs", { ms: entry.durationMs })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
