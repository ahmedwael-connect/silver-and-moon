import type { WizardField } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, Eye, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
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
import {
  draftFieldToWizardField,
  formatOptionLabel,
  parseRolesInput,
  reorderWizardFields,
  wizardFieldToDraftField,
} from "@/features/builder/automation/automation-helpers";
import { WizardPreviewModal } from "@/features/builder/automation/WizardPreviewModal";
import type { DraftField } from "@/features/builder/draft";
import { FieldEditorDialog } from "@/features/builder/FieldEditorDialog";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { listScripts } from "@/lib/api/scripts";
import { deleteWizard, getWizard, updateWizard } from "@/lib/api/wizards";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

function formatRevisionTag(rev: number): string {
  return `v${rev}`;
}

export function BuilderWizardEditorPage(): ReactElement {
  const { wizardId = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();
  const { setFormDirty, isGuardBypassed } = useUnsavedChanges();

  const wizardQuery = useQuery({
    queryKey: queryKeys.meta.wizard(wizardId),
    queryFn: ({ signal }) => getWizard(wizardId, signal),
    enabled: Boolean(wizardId),
  });

  const savedWizard = wizardQuery.data;

  const scriptsQuery = useQuery({
    queryKey: queryKeys.meta.scripts({ appId: savedWizard?.appId, trigger: "action" }),
    queryFn: ({ signal }) =>
      listScripts(
        {
          ...(savedWizard?.appId ? { appId: savedWizard.appId } : {}),
          trigger: "action",
          limit: 100,
          offset: 0,
        },
        signal,
      ),
    enabled: Boolean(savedWizard),
  });

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [submitLabel, setSubmitLabel] = useState("");
  const [scriptId, setScriptId] = useState("");
  const [allowedRolesText, setAllowedRolesText] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [fields, setFields] = useState<WizardField[]>([]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflictDetected, setConflictDetected] = useState(false);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [fieldDialog, setFieldDialog] = useState<{
    open: boolean;
    editIndex: number | null;
    initialField: DraftField | null;
  }>({
    open: false,
    editIndex: null,
    initialField: null,
  });

  useEffect(() => {
    if (savedWizard) {
      setTitle(savedWizard.title);
      setDescription(savedWizard.description ?? "");
      setSubmitLabel(savedWizard.submitLabel ?? "");
      setScriptId(savedWizard.scriptId);
      setAllowedRolesText(savedWizard.allowedRoles.join(", "));
      setEnabled(savedWizard.enabled);
      setFields(savedWizard.fields);
      setSaveError(null);
      setConflictDetected(false);
    }
  }, [savedWizard]);

  const isDirty = useMemo(() => {
    if (!savedWizard) return false;
    if (title !== savedWizard.title) return true;
    if ((description.trim() || null) !== savedWizard.description) return true;
    if ((submitLabel.trim() || null) !== savedWizard.submitLabel) return true;
    if (scriptId !== savedWizard.scriptId) return true;
    if (enabled !== savedWizard.enabled) return true;
    if (
      JSON.stringify(parseRolesInput(allowedRolesText)) !== JSON.stringify(savedWizard.allowedRoles)
    ) {
      return true;
    }
    if (JSON.stringify(fields) !== JSON.stringify(savedWizard.fields)) return true;
    return false;
  }, [savedWizard, title, description, submitLabel, scriptId, enabled, allowedRolesText, fields]);

  useEffect(() => {
    setFormDirty(isDirty);
    return () => setFormDirty(false);
  }, [isDirty, setFormDirty]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (isGuardBypassed() || !isDirty) return false;
    return currentLocation.pathname !== nextLocation.pathname;
  });

  const handleSave = async (): Promise<void> => {
    if (!savedWizard) return;
    setSaveError(null);
    setConflictDetected(false);

    if (!title.trim()) {
      setSaveError(t("builder.wizards.errors.titleRequired"));
      return;
    }
    if (!scriptId) {
      setSaveError(t("builder.wizards.errors.scriptRequired"));
      return;
    }

    setSaving(true);
    try {
      const updated = await updateWizard(savedWizard.id, {
        baseRevision: savedWizard.revision,
        title: title.trim(),
        description: description.trim() || null,
        submitLabel: submitLabel.trim() || null,
        scriptId,
        allowedRoles: parseRolesInput(allowedRolesText),
        enabled,
        fields,
      });
      clearCatalogEtagCache();
      queryClient.setQueryData(queryKeys.meta.wizard(savedWizard.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.wizardsAll() });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(t("builder.wizards.savedToast"));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictDetected(true);
        setSaveError(err.message);
      } else if (err instanceof ApiError) {
        setSaveError(err.message);
      } else {
        setSaveError(t("common.unexpectedError"));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (): Promise<void> => {
    if (!savedWizard) return;
    setDeleting(true);
    try {
      await deleteWizard(savedWizard.id);
      clearCatalogEtagCache();
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.wizardsAll() });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setFormDirty(false);
      toast.success(t("builder.wizards.deletedToast"));
      void navigate("/builder/wizards", { replace: true });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setDeleting(false);
    }
  };

  if (wizardQuery.isPending) {
    return <PageLoading />;
  }
  if (wizardQuery.isError) {
    if (wizardQuery.error instanceof ApiError && wizardQuery.error.status === 404) {
      return <NotFoundPage />;
    }
    return <ErrorState error={wizardQuery.error} onRetry={() => void wizardQuery.refetch()} />;
  }
  if (!savedWizard) {
    return <NotFoundPage />;
  }

  const actionScripts = scriptsQuery.data?.data ?? [];
  const overviewApps = overviewQuery.data?.apps ?? [];

  const existingApiNamesForDialog = fields
    .filter((_, idx) => idx !== fieldDialog.editIndex)
    .map((f) => f.apiName);

  return (
    <div className="space-y-6" data-testid="builder-wizard-editor-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            to="/builder/wizards"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t("builder.wizards.backToList")}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{savedWizard.title}</h1>
            <Badge variant="outline" dir="ltr" className="font-mono text-xs">
              {savedWizard.name}
            </Badge>
            <Badge variant="secondary">{formatRevisionTag(savedWizard.revision)}</Badge>
            {isDirty && <Badge variant="outline">{t("builder.wizards.unsavedBadge")}</Badge>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            data-testid="preview-wizard-btn"
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{t("builder.wizards.previewButton")}</span>
          </Button>
          <Button
            type="button"
            variant="destructive"
            data-testid="delete-wizard-btn"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{t("common.delete")}</span>
          </Button>
          <Button
            type="button"
            disabled={saving || !isDirty}
            data-testid="save-wizard-btn"
            onClick={() => void handleSave()}
          >
            <Save className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{saving ? t("common.saving") : t("common.save")}</span>
          </Button>
        </div>
      </div>

      {saveError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>{saveError}</span>
          {conflictDetected && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void wizardQuery.refetch()}
            >
              {t("builder.wizards.reloadLatest")}
            </Button>
          )}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("builder.wizards.settingsHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wizard-title">{t("builder.wizards.fields.title")}</Label>
              <Input
                id="wizard-title"
                data-testid="wizard-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wizard-submit-label">{t("builder.wizards.fields.submitLabel")}</Label>
              <Input
                id="wizard-submit-label"
                data-testid="wizard-submit-label-input"
                value={submitLabel}
                onChange={(e) => setSubmitLabel(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="wizard-description">{t("builder.wizards.fields.description")}</Label>
            <Input
              id="wizard-description"
              data-testid="wizard-description-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wizard-script">{t("builder.wizards.fields.script")}</Label>
              <select
                id="wizard-script"
                data-testid="wizard-script-select"
                value={scriptId}
                onChange={(e) => setScriptId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t("builder.wizards.selectScriptPlaceholder")}</option>
                {actionScripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatOptionLabel(s.label, s.name)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wizard-roles">{t("builder.wizards.fields.allowedRoles")}</Label>
              <Input
                id="wizard-roles"
                dir="ltr"
                data-testid="wizard-roles-input"
                placeholder={t("builder.actions.allowedRolesPlaceholder")}
                value={allowedRolesText}
                onChange={(e) => setAllowedRolesText(e.target.value)}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid="wizard-enabled-checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <span>{t("builder.wizards.fields.enabled")}</span>
          </label>
        </CardContent>
      </Card>

      <Card data-testid="wizard-fields-card">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">{t("builder.wizards.fieldsHeading")}</CardTitle>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="add-wizard-field-btn"
            onClick={() =>
              setFieldDialog({
                open: true,
                editIndex: null,
                initialField: null,
              })
            }
          >
            <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.wizards.addFieldButton")}</span>
          </Button>
        </CardHeader>
        <CardContent>
          {fields.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("builder.wizards.fieldsEmpty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="py-2 pe-4 font-medium">
                      {t("builder.modelDetail.columns.label")}
                    </th>
                    <th className="py-2 pe-4 font-medium">
                      {t("builder.modelDetail.columns.apiName")}
                    </th>
                    <th className="py-2 pe-4 font-medium">
                      {t("builder.modelDetail.columns.type")}
                    </th>
                    <th className="py-2 pe-4 font-medium">
                      {t("builder.modelDetail.columns.required")}
                    </th>
                    <th className="py-2 font-medium">{t("builder.editMode.actionsColumn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {fields.map((f, idx) => (
                    <tr
                      key={f.apiName}
                      data-testid={`wizard-field-row-${f.apiName}`}
                      className="border-b border-border/60 last:border-b-0"
                    >
                      <td className="py-2.5 pe-4 font-medium">{f.label}</td>
                      <td dir="ltr" className="py-2.5 pe-4 font-mono text-xs text-muted-foreground">
                        {f.apiName}
                      </td>
                      <td className="py-2.5 pe-4">
                        <Badge variant="secondary">
                          {t(`builder.fieldEditor.types.${f.type}`)}
                        </Badge>
                      </td>
                      <td className="py-2.5 pe-4">
                        {f.required ? t("common.yes") : t("common.no")}
                      </td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={idx === 0}
                            aria-label={t("builder.editMode.moveUp", { name: f.label })}
                            data-testid={`move-up-wizard-field-${f.apiName}`}
                            onClick={() =>
                              setFields((prev) => reorderWizardFields(prev, idx, "up"))
                            }
                          >
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={idx === fields.length - 1}
                            aria-label={t("builder.editMode.moveDown", { name: f.label })}
                            data-testid={`move-down-wizard-field-${f.apiName}`}
                            onClick={() =>
                              setFields((prev) => reorderWizardFields(prev, idx, "down"))
                            }
                          >
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={t("builder.editMode.editField", { name: f.label })}
                            data-testid={`edit-wizard-field-${f.apiName}`}
                            onClick={() =>
                              setFieldDialog({
                                open: true,
                                editIndex: idx,
                                initialField: wizardFieldToDraftField(f, `wiz_${idx}_${f.apiName}`),
                              })
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={t("builder.editMode.removeField", { name: f.label })}
                            data-testid={`remove-wizard-field-${f.apiName}`}
                            onClick={() =>
                              setFields((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <FieldEditorDialog
        open={fieldDialog.open}
        onOpenChange={(open) => setFieldDialog((prev) => ({ ...prev, open }))}
        initialField={fieldDialog.initialField}
        isEditing={fieldDialog.editIndex !== null}
        modelScope="shared"
        existingApiNames={existingApiNamesForDialog}
        overviewApps={overviewApps}
        hideDefaultsAndSequences
        wizardMode
        onSave={(draft) => {
          const nextField = draftFieldToWizardField(draft);
          setFields((prev) => {
            if (fieldDialog.editIndex === null) {
              return [...prev, nextField];
            }
            return prev.map((item, idx) => (idx === fieldDialog.editIndex ? nextField : item));
          });
        }}
      />

      <WizardPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={title}
        description={description.trim() || null}
        submitLabel={submitLabel.trim() || null}
        fields={fields}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent data-testid="delete-wizard-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.wizards.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.wizards.deleteConfirm", { name: savedWizard.title })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-delete-wizard-btn"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {t("common.delete")}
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
        <DialogContent data-testid="unsaved-changes-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.editMode.unsavedTitle")}</DialogTitle>
            <DialogDescription>{t("builder.editMode.unsavedBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (blocker.state === "blocked") blocker.reset();
              }}
            >
              {t("form.actions.stay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (blocker.state === "blocked") blocker.proceed();
              }}
            >
              {t("form.actions.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
