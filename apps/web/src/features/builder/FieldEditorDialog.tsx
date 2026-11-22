import { FIELD_TYPES, type FieldType, type ModelScope, type OverviewAppDto } from "@erp/shared";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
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
import { FIELD_CONFIG_EDITORS } from "@/features/builder/field-config-editors";
import { slugifyApiName } from "@/features/builder/slugify";

export interface FieldEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialField: DraftField | null;
  isEditing: boolean;
  modelScope: ModelScope;
  existingApiNames: string[];
  overviewApps: OverviewAppDto[];
  onSave: (field: DraftField) => void;
}

export function FieldEditorDialog({
  open,
  onOpenChange,
  initialField,
  isEditing,
  modelScope,
  existingApiNames,
  overviewApps,
  onSave,
}: FieldEditorDialogProps): ReactElement {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<DraftField>(() => createEmptyDraftField(`f_${Date.now()}`));
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initialField ?? createEmptyDraftField(`f_${Date.now()}`));
      setSubmitted(false);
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

  const allErrors = useMemo(
    () =>
      validateDraftField(draft, {
        modelScope,
        existingApiNames,
        targetScopeByModelId,
        t,
      }),
    [draft, modelScope, existingApiNames, targetScopeByModelId, t],
  );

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
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>
            {isEditing ? t("builder.fieldEditor.editTitle") : t("builder.fieldEditor.addTitle")}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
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
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  type: e.target.value as FieldType,
                }))
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {FIELD_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {t(`builder.fieldEditor.types.${ft}`)}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              {t(`builder.fieldEditor.hints.${draft.type}`)}
            </p>
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input
                id="field-editor-required"
                type="checkbox"
                checked={draft.required}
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

            <label className="flex items-center gap-2 text-sm">
              <input
                id="field-editor-unique"
                type="checkbox"
                checked={draft.unique}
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
          </div>

          <ConfigEditor
            field={draft}
            modelScope={modelScope}
            overviewApps={overviewApps}
            errors={visibleErrors}
            onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
          />

          <DialogFooter className="gap-2 sm:justify-end">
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
