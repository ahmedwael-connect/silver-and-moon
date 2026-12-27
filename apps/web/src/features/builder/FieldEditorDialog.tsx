import {
  extractSelectOptions,
  FIELD_TYPES,
  type FieldDto,
  type FieldType,
  type ModelScope,
  type OverviewAppDto,
  type SequenceDto,
} from "@erp/shared";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createEmptyDraftField,
  type DraftField,
  validateDraftField,
} from "@/features/builder/draft";
import {
  getAllowedConversionTargets,
  validateExistingSelectOptions,
} from "@/features/builder/edit-operations";
import {
  FIELD_CONFIG_EDITORS,
  FieldAppearanceEditor,
  FieldDefaultsEditor,
} from "@/features/builder/field-config-editors";
import { FieldLogicEditor } from "@/features/builder/FieldLogicEditor";
import { slugifyApiName } from "@/features/builder/slugify";
import type { DomainFieldOption } from "@/features/builder/VisualDomainBuilder";
import { listSequences } from "@/lib/api/sequences";
import { queryKeys } from "@/lib/query-keys";

export interface FieldEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialField: DraftField | null;
  isEditing: boolean;
  mode?: "create" | "edit_existing";
  originalField?: FieldDto | null;
  modelScope: ModelScope;
  existingApiNames: string[];
  siblingFields?: readonly DomainFieldOption[];
  overviewApps: OverviewAppDto[];
  appId?: string;
  currentModelId?: string;
  hideDefaultsAndSequences?: boolean;
  onOpenO2mWizard?: () => void;
  onSave: (field: DraftField) => void;
}

export function FieldEditorDialog({
  open,
  onOpenChange,
  initialField,
  isEditing,
  mode = "create",
  originalField = null,
  modelScope,
  existingApiNames,
  siblingFields,
  overviewApps,
  appId,
  currentModelId,
  hideDefaultsAndSequences = false,
  onOpenO2mWizard,
  onSave,
}: FieldEditorDialogProps): ReactElement {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<DraftField>(() => createEmptyDraftField(`f_${Date.now()}`));
  const [submitted, setSubmitted] = useState(false);
  const [createdSequences, setCreatedSequences] = useState<SequenceDto[]>([]);

  useEffect(() => {
    if (open) {
      setDraft(initialField ?? createEmptyDraftField(`f_${Date.now()}`));
      setSubmitted(false);
      setCreatedSequences([]);
    }
  }, [open, initialField]);

  const targetScopeByModelId = useMemo(() => {
    const map = new Map<string, ModelScope>();
    for (const app of overviewApps) {
      for (const m of app.models) {
        map.set(m.id, m.scope);
      }
    }
    return map;
  }, [overviewApps]);

  const isExistingPersistedField = mode === "edit_existing" && originalField !== null;

  const sequencesQuery = useQuery({
    queryKey: queryKeys.meta.sequences({ appId, enabled: true, limit: 100 }),
    queryFn: ({ signal }) =>
      listSequences({ ...(appId ? { appId } : {}), enabled: true, limit: 100 }, signal),
    enabled: open && !hideDefaultsAndSequences && Boolean(appId) && draft.type === "text",
  });

  const allowedTypes = useMemo(() => {
    if (!isExistingPersistedField || !originalField) {
      const next = new Set<FieldType>(FIELD_TYPES);
      if (!currentModelId) {
        next.delete("one_to_many");
      }
      return next;
    }
    return new Set<FieldType>(getAllowedConversionTargets(originalField.type));
  }, [isExistingPersistedField, originalField, currentModelId]);

  const lockedSelectValues = useMemo(() => {
    if (!isExistingPersistedField || !originalField || originalField.type !== "select") {
      return undefined;
    }
    return new Set(extractSelectOptions(originalField.config).map((o) => o.value));
  }, [isExistingPersistedField, originalField]);

  const allErrors = useMemo(() => {
    const base: Record<string, string> = {
      ...validateDraftField(draft, {
        modelScope,
        existingApiNames,
        targetScopeByModelId,
        t,
      }),
    };
    if (isExistingPersistedField && originalField && draft.type === "select" && !base.options) {
      const selectRes = validateExistingSelectOptions(
        extractSelectOptions(originalField.config),
        draft.selectOptions,
        t,
      );
      if (selectRes.error) {
        base.options = selectRes.error;
      }
    }
    return base;
  }, [
    draft,
    modelScope,
    existingApiNames,
    targetScopeByModelId,
    t,
    isExistingPersistedField,
    originalField,
  ]);

  const mergedSequences = useMemo(() => {
    const byId = new Map<string, SequenceDto>();
    for (const seq of sequencesQuery.data?.data ?? []) {
      byId.set(seq.id, seq);
    }
    for (const seq of createdSequences) {
      byId.set(seq.id, seq);
    }
    return [...byId.values()];
  }, [sequencesQuery.data?.data, createdSequences]);

  const visibleErrors = submitted ? allErrors : {};
  const ConfigEditor = FIELD_CONFIG_EDITORS[draft.type];

  const showArabicGuidance =
    draft.label.trim().length > 0 &&
    !draft.apiNameTouched &&
    slugifyApiName(draft.label, "field") === "";

  const handleLabelChange = (label: string): void => {
    setDraft((prev) => ({
      ...prev,
      label,
      ...(prev.apiNameTouched ? {} : { apiName: slugifyApiName(label, "field") }),
    }));
  };

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(allErrors).length > 0) {
      return;
    }
    onSave(draft);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="field-editor-dialog"
        className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
      >
        <DialogHeader className="shrink-0 border-b border-border px-6 pt-6 pb-4">
          <DialogTitle>
            {isEditing ? t("builder.fieldEditor.editTitle") : t("builder.fieldEditor.addTitle")}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="field-editor-label">{t("builder.names.label")}</Label>
              <Input
                id="field-editor-label"
                value={draft.label}
                aria-invalid={Boolean(visibleErrors.label)}
                aria-describedby={visibleErrors.label ? "field-editor-label-err" : undefined}
                onChange={(e) => handleLabelChange(e.target.value)}
              />
              {visibleErrors.label && (
                <p
                  id="field-editor-label-err"
                  role="alert"
                  data-testid="field-editor-label-err"
                  className="text-xs text-destructive"
                >
                  {visibleErrors.label}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="field-editor-api-name">{t("builder.names.apiName")}</Label>
              <Input
                id="field-editor-api-name"
                value={draft.apiName}
                className="font-mono"
                aria-invalid={Boolean(visibleErrors.apiName)}
                aria-describedby={
                  visibleErrors.apiName ? "field-editor-api-name-err" : "field-editor-api-name-help"
                }
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    apiName: e.target.value,
                    apiNameTouched: true,
                  }))
                }
              />
              <p id="field-editor-api-name-help" className="text-xs text-muted-foreground">
                {showArabicGuidance
                  ? t("builder.names.arabicGuidance")
                  : t("builder.names.apiNameHelp")}
              </p>
              {isExistingPersistedField &&
                originalField &&
                draft.apiName.trim() !== originalField.apiName && (
                  <p
                    role="status"
                    data-testid="field-api-name-break-warning"
                    className="rounded-md border border-amber-500/50 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-950 dark:bg-amber-950/60 dark:text-amber-200"
                  >
                    {t("builder.fieldEditor.apiNameBreakWarning")}
                  </p>
                )}
              {visibleErrors.apiName && (
                <p
                  id="field-editor-api-name-err"
                  role="alert"
                  data-testid="field-editor-api-name-err"
                  className="text-xs text-destructive"
                >
                  {visibleErrors.apiName}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="field-editor-type">{t("builder.fieldEditor.typeLabel")}</Label>
              <select
                id="field-editor-type"
                value={draft.type}
                onChange={(e) => {
                  const nextType = e.target.value as FieldType;
                  const isVirtual = nextType === "one_to_many" || nextType === "many_to_many";
                  setDraft((prev) => ({
                    ...prev,
                    type: nextType,
                    ...(isVirtual ? { required: false, unique: false } : {}),
                  }));
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {FIELD_TYPES.filter(
                  (ft) => !(hideDefaultsAndSequences && ft === "one_to_many"),
                ).map((ft) => {
                  const enabled = allowedTypes.has(ft);
                  const label =
                    !enabled && isExistingPersistedField && originalField
                      ? `${t(`builder.fieldEditor.types.${ft}`)} — ${t("builder.fieldEditor.conversionUnsupported", { from: t(`builder.fieldEditor.types.${originalField.type}`) })}`
                      : !enabled && !currentModelId && ft === "one_to_many"
                        ? `${t(`builder.fieldEditor.types.${ft}`)} — ${t("builder.fieldEditor.oneToManyRequiresSavedModel")}`
                        : t(`builder.fieldEditor.types.${ft}`);
                  return (
                    <option key={ft} value={ft} disabled={!enabled}>
                      {label}
                    </option>
                  );
                })}
              </select>
              <p className="text-xs text-muted-foreground">
                {isExistingPersistedField
                  ? t("builder.fieldEditor.typeConversionNote")
                  : t(`builder.fieldEditor.hints.${draft.type}`)}
              </p>
              {!isExistingPersistedField && !currentModelId && (
                <p className="text-xs text-muted-foreground" data-testid="o2m-new-model-note">
                  {t("builder.fieldEditor.oneToManyNewModelNote")}
                </p>
              )}
              {draft.type === "one_to_many" && onOpenO2mWizard && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                  <span className="text-foreground">
                    {t("builder.o2mWizard.fieldEditorHelperText")}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="open-o2m-wizard-from-field-editor"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenO2mWizard();
                    }}
                    className="h-7 px-2.5 text-xs"
                  >
                    {t("builder.o2mWizard.fieldEditorHelperCta")}
                  </Button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input
                  id="field-editor-required"
                  type="checkbox"
                  checked={draft.required}
                  disabled={draft.type === "one_to_many" || draft.type === "many_to_many"}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      required: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-input"
                />
                <span>{t("builder.fieldEditor.requiredLabel")}</span>
              </label>

              {!hideDefaultsAndSequences && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    id="field-editor-unique"
                    type="checkbox"
                    checked={draft.unique}
                    disabled={draft.type === "one_to_many" || draft.type === "many_to_many"}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        unique: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded border-input"
                  />
                  <span>{t("builder.fieldEditor.uniqueLabel")}</span>
                </label>
              )}
            </div>

            <ConfigEditor
              field={draft}
              modelScope={modelScope}
              overviewApps={overviewApps}
              currentModelId={currentModelId}
              siblingFields={siblingFields}
              errors={visibleErrors}
              lockedSelectValues={lockedSelectValues}
              onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
            />

            {!hideDefaultsAndSequences && (
              <FieldDefaultsEditor
                field={draft}
                sequences={mergedSequences}
                hasAppContext={Boolean(appId)}
                appId={appId}
                onSequenceCreated={(seq) => {
                  setCreatedSequences((prev) =>
                    prev.some((s) => s.id === seq.id) ? prev : [...prev, seq],
                  );
                }}
                error={visibleErrors.defaultValue}
                onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
              />
            )}

            {!hideDefaultsAndSequences && (
              <FieldAppearanceEditor
                field={draft}
                onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
              />
            )}

            {!hideDefaultsAndSequences && (
              <FieldLogicEditor
                field={draft}
                siblingFields={siblingFields ?? []}
                onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
              />
            )}

            {!hideDefaultsAndSequences && (
              <div className="space-y-3 rounded-md border border-border p-3">
                <div className="text-sm font-medium">{t("builder.fieldAcl.title")}</div>
                <p className="text-xs text-muted-foreground">{t("builder.fieldAcl.hint")}</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="field-editor-readable-roles">
                      {t("builder.fieldAcl.readableRolesLabel")}
                    </Label>
                    <Input
                      id="field-editor-readable-roles"
                      data-testid="field-editor-readable-roles"
                      value={(draft.readableRoles ?? []).join(", ")}
                      placeholder={t("builder.fieldAcl.rolesPlaceholder")}
                      onChange={(e) => {
                        const parsed = e.target.value
                          .split(",")
                          .map((r) => r.trim())
                          .filter(Boolean);
                        setDraft((prev) => ({
                          ...prev,
                          readableRoles: parsed.length > 0 ? parsed : null,
                        }));
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="field-editor-writable-roles">
                      {t("builder.fieldAcl.writableRolesLabel")}
                    </Label>
                    <Input
                      id="field-editor-writable-roles"
                      data-testid="field-editor-writable-roles"
                      value={(draft.writableRoles ?? []).join(", ")}
                      placeholder={t("builder.fieldAcl.rolesPlaceholder")}
                      onChange={(e) => {
                        const parsed = e.target.value
                          .split(",")
                          .map((r) => r.trim())
                          .filter(Boolean);
                        setDraft((prev) => ({
                          ...prev,
                          writableRoles: parsed.length > 0 ? parsed : null,
                        }));
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-background px-6 py-4 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" data-testid="field-editor-save">
              {t("builder.fieldEditor.saveField")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
