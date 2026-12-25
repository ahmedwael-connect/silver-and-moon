import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookOpen, Lock, Save, Trash2 } from "lucide-react";
import {
  lazy,
  type ReactElement,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Link, useBlocker, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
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
import { useAuth } from "@/features/auth/AuthContext";
import type { MonacoEditorHandle } from "@/features/builder/scripts/MonacoCodeEditor";
import {
  appendSnippetToSource,
  buildOrmSnippet,
  isScriptDirty,
  ORM_SNIPPET_KINDS,
  type OrmSnippetKind,
  parseWatchFieldsInput,
} from "@/features/builder/scripts/script-editor-helpers";
import { ScriptLogsPanel } from "@/features/builder/scripts/ScriptLogsPanel";
import { ScriptRecipePalette } from "@/features/builder/scripts/ScriptRecipePalette";
import { ScriptTestPanel } from "@/features/builder/scripts/ScriptTestPanel";
import { ScriptVersionsPanel } from "@/features/builder/scripts/ScriptVersionsPanel";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { fetchModelDetail } from "@/lib/api/meta";
import { deleteScript, fetchScriptTypes, getScript, updateScript } from "@/lib/api/scripts";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

const LazyMonacoCodeEditor = lazy(() => import("@/features/builder/scripts/MonacoCodeEditor"));

type EditorTab = "test" | "versions" | "logs";

function formatRevisionTag(rev: number): string {
  return `v${rev}`;
}

function formatErrorPrefix(code: string): string {
  return `${code}: `;
}

export function BuilderScriptEditorPage(): ReactElement {
  const { scriptId = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();
  const { user } = useAuth();
  const { setFormDirty, isGuardBypassed } = useUnsavedChanges();
  const editorHandleRef = useRef<MonacoEditorHandle | null>(null);

  const scriptQuery = useQuery({
    queryKey: queryKeys.meta.script(scriptId),
    queryFn: ({ signal }) => getScript(scriptId, signal),
    enabled: Boolean(scriptId),
  });

  const savedScript = scriptQuery.data;

  const typesQuery = useQuery({
    queryKey: queryKeys.meta.scriptTypes({
      appId: savedScript?.appId,
      modelId: savedScript?.modelId,
      trigger: savedScript?.trigger,
    }),
    queryFn: ({ signal }) =>
      fetchScriptTypes(
        {
          ...(savedScript?.appId ? { appId: savedScript.appId } : {}),
          ...(savedScript?.modelId ? { modelId: savedScript.modelId } : {}),
          ...(savedScript?.trigger ? { trigger: savedScript.trigger } : {}),
        },
        signal,
      ),
    enabled: Boolean(savedScript),
  });

  const modelDetailQuery = useQuery({
    queryKey: queryKeys.meta.model(savedScript?.modelId ?? ""),
    queryFn: ({ signal }) => fetchModelDetail(savedScript?.modelId ?? "", signal),
    enabled: Boolean(savedScript?.modelId),
  });

  const [label, setLabel] = useState("");
  const [sourceTs, setSourceTs] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [watchFieldsRaw, setWatchFieldsRaw] = useState("");
  const [hydratedRevision, setHydratedRevision] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{ code: string; message: string } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedSnippet, setSelectedSnippet] = useState<"" | OrmSnippetKind>("");
  const [recipesOpen, setRecipesOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<EditorTab>("test");

  useEffect(() => {
    if (!savedScript) return;
    const key = `${savedScript.id}:${savedScript.revision}`;
    if (hydratedRevision !== key) {
      setLabel(savedScript.label);
      setSourceTs(savedScript.sourceTs);
      setEnabled(savedScript.enabled);
      setWatchFieldsRaw((savedScript.watchFields ?? []).join(", "));
      setHydratedRevision(key);
      setSaveError(null);
    }
  }, [savedScript, hydratedRevision]);

  const parsedWatchFields = useMemo(() => {
    if (savedScript?.trigger !== "field_change" && savedScript?.trigger !== "after_update") {
      return { ok: true as const, value: null };
    }
    return parseWatchFieldsInput(watchFieldsRaw);
  }, [savedScript?.trigger, watchFieldsRaw]);

  const watchFieldChips = useMemo(() => {
    const fields = modelDetailQuery.data?.fields ?? [];
    const chips: string[] = [];
    for (const f of fields) {
      if (f.type === "one_to_many") {
        chips.push(`${f.apiName}.*`);
      } else if (f.type !== "many_to_many") {
        chips.push(f.apiName);
      }
    }
    return chips;
  }, [modelDetailQuery.data]);

  const toggleWatchFieldChip = useCallback(
    (chip: string): void => {
      const existing = watchFieldsRaw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (existing.includes(chip)) {
        setWatchFieldsRaw(existing.filter((s) => s !== chip).join(", "));
      } else {
        setWatchFieldsRaw([...existing, chip].join(", "));
      }
    },
    [watchFieldsRaw],
  );

  const dirty = useMemo(() => {
    if (!savedScript) return false;
    return isScriptDirty(savedScript, {
      label,
      sourceTs,
      enabled,
      watchFields: parsedWatchFields.ok
        ? parsedWatchFields.value
        : (savedScript.watchFields ?? null),
    });
  }, [savedScript, label, sourceTs, enabled, parsedWatchFields]);

  useEffect(() => {
    setFormDirty(dirty);
    return () => setFormDirty(false);
  }, [dirty, setFormDirty]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (isGuardBypassed()) return false;
    return dirty && currentLocation.pathname !== nextLocation.pathname;
  });

  const handleSave = useCallback(async () => {
    if (!savedScript || saving) return;
    setSaveError(null);

    if (!label.trim()) {
      setSaveError({ code: "INVALID_INPUT", message: t("builder.scripts.create.labelRequired") });
      return;
    }

    if (savedScript.trigger === "field_change" && !parsedWatchFields.ok) {
      setSaveError({
        code: "INVALID_INPUT",
        message: t("builder.scripts.create.invalidWatchField", {
          field: parsedWatchFields.invalidField,
        }),
      });
      return;
    }

    setSaving(true);
    try {
      const updated = await updateScript(savedScript.id, {
        baseRevision: savedScript.revision,
        label: label.trim(),
        sourceTs,
        enabled,
        ...((savedScript.trigger === "field_change" || savedScript.trigger === "after_update") &&
        parsedWatchFields.ok
          ? { watchFields: parsedWatchFields.value }
          : {}),
      });
      queryClient.setQueryData(queryKeys.meta.script(savedScript.id), updated);
      setHydratedRevision(`${updated.id}:${updated.revision}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.scriptsAll() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.scriptVersions(savedScript.id) }),
      ]);
      toast.success(t("builder.scripts.editor.savedToast"));
    } catch (err) {
      if (err instanceof ApiError) {
        setSaveError({ code: err.code, message: err.message });
      } else {
        setSaveError({ code: "UNKNOWN", message: t("errors.UNKNOWN") });
      }
    } finally {
      setSaving(false);
    }
  }, [savedScript, saving, label, sourceTs, enabled, parsedWatchFields, queryClient, t]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  const handleDelete = async (): Promise<void> => {
    if (!savedScript || deleting) return;
    setDeleting(true);
    try {
      await deleteScript(savedScript.id);
      setFormDirty(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.scriptsAll() });
      toast.success(t("builder.scripts.editor.deletedToast"));
      void navigate("/builder/scripts");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("errors.UNKNOWN");
      toast.error(msg);
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
    }
  };

  if (scriptQuery.isPending) {
    return <PageLoading />;
  }
  if (scriptQuery.isError) {
    if (scriptQuery.error instanceof ApiError && scriptQuery.error.status === 404) {
      return <NotFoundPage />;
    }
    return <ErrorState error={scriptQuery.error} onRetry={() => void scriptQuery.refetch()} />;
  }
  if (!savedScript) {
    return <NotFoundPage />;
  }

  const apps = overviewQuery.data?.apps ?? [];
  const appInfo = apps.find((a) => a.id === savedScript.appId);
  const modelInfo = savedScript.modelId
    ? appInfo?.models.find((m) => m.id === savedScript.modelId)
    : undefined;
  const isLockedScript = Boolean(savedScript.packageManaged) || Boolean(savedScript.sealed);
  const defaultCompanyId =
    user?.companies?.find((c) => c.isDefault)?.id ?? user?.companies?.[0]?.id ?? null;

  const insertCodeIntoEditor = (snippet: string, toastLabel: string): void => {
    if (editorHandleRef.current) {
      editorHandleRef.current.insertTextAtCursor(snippet);
    } else {
      setSourceTs((prev) => appendSnippetToSource(prev, snippet));
    }
    toast.info(t("builder.scripts.editor.snippets.insertedToast", { label: toastLabel }));
  };

  return (
    <div className="space-y-6">
      <h1 className="sr-only">{savedScript.label}</h1>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Link
            to="/builder/scripts"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.scripts.editor.backToList")}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t("builder.scripts.fields.label")}
              value={label}
              disabled={isLockedScript}
              onChange={(e) => setLabel(e.target.value)}
              className="h-9 w-64 text-base font-semibold"
            />
            <Badge variant="secondary">
              {t(`builder.scripts.triggers.${savedScript.trigger}`)}
            </Badge>
            <Badge variant="outline" dir="ltr" className="font-mono">
              {formatRevisionTag(savedScript.revision)}
            </Badge>
            {isLockedScript && (
              <Badge data-testid="script-locked-badge" variant="secondary">
                <Lock className="me-1 h-3 w-3" aria-hidden="true" />
                {savedScript.sealed
                  ? t("builder.packages.sealedBadge")
                  : t("builder.packages.vendorManagedBadge")}
              </Badge>
            )}
            {dirty && (
              <Badge
                variant="outline"
                className="border-destructive/40 bg-destructive/10 text-destructive"
              >
                {t("builder.scripts.editor.unsavedBadge")}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span dir="ltr" className="font-mono">
              {savedScript.name}
            </span>
            <span>{appInfo?.label ?? savedScript.appId}</span>
            {modelInfo && <span>{modelInfo.label}</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              disabled={isLockedScript}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <span>{t("builder.scripts.fields.enabled")}</span>
          </label>

          <Button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !dirty || isLockedScript}
          >
            <Save className="me-2 h-4 w-4" aria-hidden="true" />
            {saving ? t("common.saving") : t("common.save")}
          </Button>

          <Button
            type="button"
            variant="destructive"
            size="icon"
            disabled={isLockedScript}
            aria-label={t("builder.scripts.editor.deleteButton")}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {(savedScript.trigger === "field_change" || savedScript.trigger === "after_update") && (
        <div className="max-w-2xl space-y-2" data-testid="script-depends-watch-fields">
          <div className="space-y-0.5">
            <Label htmlFor="editor-watch-fields">{t("builder.scripts.dependsWatchTitle")}</Label>
            <p className="text-xs text-muted-foreground">{t("builder.scripts.dependsWatchHint")}</p>
          </div>
          <Input
            id="editor-watch-fields"
            data-testid="editor-watch-fields-input"
            dir="ltr"
            value={watchFieldsRaw}
            onChange={(e) => setWatchFieldsRaw(e.target.value)}
            placeholder={t("builder.scripts.dependsWatchPlaceholder")}
          />
          {watchFieldChips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {watchFieldChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  data-testid={`watch-chip-${chip}`}
                  onClick={() => toggleWatchFieldChip(chip)}
                  className="rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-foreground transition-colors hover:border-primary hover:bg-primary/5"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {isLockedScript && (
        <div
          data-testid="sealed-script-notice"
          className="flex items-center gap-2 rounded-md border bg-muted/50 px-4 py-3 text-sm text-muted-foreground"
        >
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {savedScript.sealed
              ? t("builder.scripts.editor.sealedNotice")
              : t("builder.scripts.editor.lockedNotice")}
          </span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div>
            <span className="font-semibold">{formatErrorPrefix(saveError.code)}</span>
            <span>{saveError.message}</span>
          </div>
          {saveError.code === "PLAN_STALE" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setHydratedRevision(null);
                void scriptQuery.refetch();
              }}
            >
              {t("builder.scripts.editor.reloadLatest")}
            </Button>
          )}
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
          <CardTitle className="text-base">{t("builder.scripts.editor.sourceHeading")}</CardTitle>
          {!isLockedScript && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={recipesOpen ? "default" : "outline"}
                size="sm"
                data-testid="toggle-recipes-btn"
                onClick={() => setRecipesOpen((prev) => !prev)}
              >
                <BookOpen className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                {t("builder.scripts.recipes.toggleButton")}
              </Button>
              <select
                aria-label={t("builder.scripts.editor.snippets.label")}
                data-testid="orm-snippet-select"
                value={selectedSnippet}
                onChange={(e) => setSelectedSnippet(e.target.value as "" | OrmSnippetKind)}
                className="flex h-8 rounded-md border border-input bg-background px-2.5 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.scripts.editor.snippets.placeholder")}</option>
                {ORM_SNIPPET_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`builder.scripts.editor.snippets.${kind}`)}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="orm-snippet-insert-btn"
                disabled={!selectedSnippet}
                onClick={() => {
                  if (!selectedSnippet) return;
                  const snippet = buildOrmSnippet(
                    selectedSnippet,
                    appInfo?.apiName ?? "app",
                    modelInfo?.apiName,
                  );
                  insertCodeIntoEditor(
                    snippet,
                    t(`builder.scripts.editor.snippets.${selectedSnippet}`),
                  );
                  setSelectedSnippet("");
                }}
              >
                {t("builder.scripts.editor.snippets.insertButton")}
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {recipesOpen && (
            <ScriptRecipePalette
              modelDetail={modelDetailQuery.data}
              appApiName={appInfo?.apiName}
              modelApiName={modelInfo?.apiName}
              readOnly={isLockedScript}
              onInsertRecipe={(code, title) => insertCodeIntoEditor(code, title)}
            />
          )}
          <Suspense
            fallback={
              <div className="flex h-[420px] items-center justify-center rounded-md border border-border text-sm text-muted-foreground">
                {t("builder.scripts.editorLoading")}
              </div>
            }
          >
            <LazyMonacoCodeEditor
              value={sourceTs}
              onChange={setSourceTs}
              dts={typesQuery.data?.dts}
              modelDetail={modelDetailQuery.data}
              readOnly={isLockedScript}
              onSaveShortcut={() => void handleSave()}
              onEditorReady={(handle) => {
                editorHandleRef.current = handle;
              }}
            />
          </Suspense>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div role="tablist" className="flex flex-wrap gap-2 border-b border-border pb-2">
            {(
              [
                { id: "test", label: t("builder.scripts.tabs.test") },
                { id: "versions", label: t("builder.scripts.tabs.versions") },
                { id: "logs", label: t("builder.scripts.tabs.logs") },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                variant={activeTab === tab.id ? "default" : "ghost"}
                size="sm"
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {activeTab === "test" && (
            <ScriptTestPanel
              scriptId={savedScript.id}
              sourceTs={sourceTs}
              modelDetail={modelDetailQuery.data}
              appApiName={appInfo?.apiName}
              modelApiName={modelInfo?.apiName}
              companyId={defaultCompanyId}
            />
          )}
          {activeTab === "versions" && (
            <ScriptVersionsPanel
              scriptId={savedScript.id}
              currentSourceTs={sourceTs}
              onLoadIntoEditor={(restored) => {
                setSourceTs(restored);
                toast.info(t("builder.scripts.versions.loadedToast"));
              }}
            />
          )}
          {activeTab === "logs" && <ScriptLogsPanel scriptId={savedScript.id} />}
        </CardContent>
      </Card>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("builder.scripts.editor.deleteDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.scripts.editor.deleteDialogBody", { label: savedScript.label })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting ? t("common.deleting") : t("builder.scripts.editor.deleteConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.state === "blocked") {
            blocker.reset();
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("builder.scripts.editor.unsavedTitle")}</DialogTitle>
            <DialogDescription>{t("builder.scripts.editor.unsavedBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => blocker.reset?.()}>
              {t("builder.scripts.editor.stay")}
            </Button>
            <Button type="button" variant="destructive" onClick={() => blocker.proceed?.()}>
              {t("builder.scripts.editor.discard")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
