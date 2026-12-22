import {
  formatDisplayTemplate,
  MAX_DEFAULT_COLUMNS,
  MAX_DISPLAY_TEMPLATE_LENGTH,
  type ModelWithFieldsDto,
} from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowDown, ArrowUp, Info, X } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  formStateToSettingsPayload,
  getAutomaticDisplayFieldPreview,
  getEligibleDisplayFields,
  getOrderedActiveFields,
  isModelSettingsDirty,
  type MappedModelSettingsError,
  mapModelSettingsError,
  type ModelSettingsFormState,
  modelSettingsToFormState,
  moveDefaultColumn,
  toggleDefaultColumn,
  validateModelSettingsForm,
} from "@/features/builder/model-settings";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { updateModelSettings } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export interface ModelSettingsPanelProps {
  model: ModelWithFieldsDto;
  disabled: boolean;
  cleanupDescriptions: readonly string[];
  onDismissCleanup: () => void;
  onReloadModel: () => Promise<void>;
}

const EMPTY_SERVER_ERRORS: MappedModelSettingsError = {
  isStale: false,
};

export function ModelSettingsPanel({
  model,
  disabled,
  cleanupDescriptions,
  onDismissCleanup,
  onReloadModel,
}: ModelSettingsPanelProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const initialForm = useMemo(() => modelSettingsToFormState(model), [model]);
  const [formState, setFormState] = useState<ModelSettingsFormState>(initialForm);
  const [limitExceeded, setLimitExceeded] = useState(false);
  const [serverErrors, setServerErrors] = useState<MappedModelSettingsError>(EMPTY_SERVER_ERRORS);
  const [reloading, setReloading] = useState(false);

  // Resync form when model identity, revision, or stored settings change cleanly.
  useEffect(() => {
    setFormState(initialForm);
    setLimitExceeded(false);
    setServerErrors(EMPTY_SERVER_ERRORS);
  }, [initialForm, model.id, model.revision]);

  const activeFields = useMemo(() => getOrderedActiveFields(model.fields), [model.fields]);
  const eligibleDisplayFields = useMemo(
    () => getEligibleDisplayFields(model.fields),
    [model.fields],
  );
  const autoDisplayField = useMemo(
    () => getAutomaticDisplayFieldPreview(model.fields),
    [model.fields],
  );

  const clientValidation = useMemo(
    () => validateModelSettingsForm(formState, model.fields, t),
    [formState, model.fields, t],
  );

  const isDirty = useMemo(
    () => isModelSettingsDirty(initialForm, formState),
    [initialForm, formState],
  );

  const saveMutation = useMutation({
    mutationFn: (currentForm: ModelSettingsFormState) =>
      updateModelSettings(model.id, formStateToSettingsPayload(model.revision, currentForm)),
    onSuccess: async (updatedModel) => {
      clearCatalogEtagCache();
      setLimitExceeded(false);
      setServerErrors(EMPTY_SERVER_ERRORS);
      setFormState(modelSettingsToFormState(updatedModel));
      onDismissCleanup();
      toast.success(t("builder.settings.savedToast", { revision: updatedModel.revision }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(model.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.changes(model.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
    },
    onError: (err) => {
      setServerErrors(mapModelSettingsError(err, t));
    },
  });

  const isSaving = saveMutation.isPending;
  const controlsDisabled = disabled || isSaving || reloading;
  const saveDisabled = controlsDisabled || !isDirty || !clientValidation.valid;

  const displayFieldError = clientValidation.displayFieldError ?? serverErrors.displayFieldError;
  const displayTemplateError =
    clientValidation.displayTemplateError ?? serverErrors.displayTemplateError;
  const defaultColumnsError = limitExceeded
    ? t("builder.settings.maxColumnsReached", { max: MAX_DEFAULT_COLUMNS })
    : (clientValidation.defaultColumnsError ?? serverErrors.defaultColumnsError);

  const displayTemplatePreview = useMemo(() => {
    const tpl = formState.displayTemplate?.trim() ?? "";
    if (!tpl) return null;
    const sampleRecord: Record<string, unknown> = {};
    for (const f of activeFields) {
      sampleRecord[f.apiName] = f.type === "number" || f.type === "decimal" ? 123 : f.label;
    }
    return formatDisplayTemplate(
      tpl,
      sampleRecord,
      activeFields.map((f) => ({ apiName: f.apiName, type: f.type })),
    );
  }, [activeFields, formState.displayTemplate]);

  const autoPreviewName = autoDisplayField
    ? autoDisplayField.label
    : t("builder.settings.automaticRecordId");

  // Checked columns appear first in configured display order, then unchecked fields by position.
  const orderedChecklistFields = useMemo(() => {
    const selectedIds = formState.defaultColumnIds ?? [];
    if (selectedIds.length === 0) {
      return activeFields;
    }
    const byId = new Map(activeFields.map((f) => [f.id, f]));
    const selectedSet = new Set(selectedIds);
    const result = [];
    for (const id of selectedIds) {
      const f = byId.get(id);
      if (f) {
        result.push(f);
      }
    }
    for (const f of activeFields) {
      if (!selectedSet.has(f.id)) {
        result.push(f);
      }
    }
    return result;
  }, [activeFields, formState.defaultColumnIds]);

  const handleDisplayFieldChange = (nextValue: string): void => {
    setServerErrors(EMPTY_SERVER_ERRORS);
    setFormState((prev) => ({
      ...prev,
      displayFieldId: nextValue.length > 0 ? nextValue : null,
    }));
  };

  const handleDisplayTemplateChange = (nextValue: string): void => {
    setServerErrors(EMPTY_SERVER_ERRORS);
    setFormState((prev) => ({
      ...prev,
      displayTemplate: nextValue,
    }));
  };

  const handleToggleColumn = (fieldId: string): void => {
    setServerErrors(EMPTY_SERVER_ERRORS);
    setFormState((prev) => {
      const res = toggleDefaultColumn(prev.defaultColumnIds, fieldId);
      setLimitExceeded(res.limitExceeded);
      return {
        ...prev,
        defaultColumnIds: res.next,
      };
    });
  };

  const handleMoveColumn = (fieldId: string, direction: "up" | "down"): void => {
    setLimitExceeded(false);
    setServerErrors(EMPTY_SERVER_ERRORS);
    setFormState((prev) => {
      if (!prev.defaultColumnIds) {
        return prev;
      }
      return {
        ...prev,
        defaultColumnIds: moveDefaultColumn(prev.defaultColumnIds, fieldId, direction),
      };
    });
  };

  const handleResetColumns = (): void => {
    setLimitExceeded(false);
    setServerErrors(EMPTY_SERVER_ERRORS);
    setFormState((prev) => ({
      ...prev,
      defaultColumnIds: null,
    }));
  };

  const handleReload = async (): Promise<void> => {
    setReloading(true);
    try {
      await onReloadModel();
      setServerErrors(EMPTY_SERVER_ERRORS);
      setLimitExceeded(false);
    } finally {
      setReloading(false);
    }
  };

  return (
    <Card id="model-settings-panel" data-testid="model-settings-panel">
      <CardHeader>
        <CardTitle>{t("builder.settings.heading")}</CardTitle>
        <CardDescription>{t("builder.settings.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {cleanupDescriptions.length > 0 && (
          <div
            role="status"
            data-testid="settings-cleanup-notice"
            className="flex items-start justify-between gap-3 rounded-md border border-primary/30 bg-primary/10 px-4 py-3 text-sm"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 font-medium text-foreground">
                <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("builder.settings.cleanupTitle")}</span>
              </div>
              <ul className="list-disc space-y-0.5 ps-5 text-xs text-muted-foreground">
                {cleanupDescriptions.map((desc) => (
                  <li key={desc}>{desc}</li>
                ))}
              </ul>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              aria-label={t("builder.settings.dismissNotice")}
              onClick={onDismissCleanup}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}

        {disabled && (
          <div
            role="status"
            data-testid="settings-disabled-notice"
            className="flex items-start gap-2 rounded-md border border-border bg-muted px-4 py-3 text-sm text-muted-foreground"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("builder.settings.disabledDuringEdit")}</span>
          </div>
        )}

        {serverErrors.isStale && (
          <div
            role="alert"
            data-testid="settings-stale-banner"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm"
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2 font-semibold text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("builder.settings.staleTitle")}</span>
              </div>
              <p className="text-xs text-muted-foreground">{t("builder.settings.staleBody")}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reloading}
              data-testid="settings-reload-btn"
              onClick={() => void handleReload()}
            >
              {t("builder.settings.reloadBtn")}
            </Button>
          </div>
        )}

        {!serverErrors.isStale && serverErrors.bannerError && (
          <div
            role="alert"
            data-testid="settings-banner-error"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive"
          >
            {serverErrors.bannerError}
          </div>
        )}

        {/* Display field setting */}
        <div className="space-y-2">
          <Label htmlFor="settings-display-field-select">
            {t("builder.settings.displayFieldLabel")}
          </Label>
          <select
            id="settings-display-field-select"
            data-testid="settings-display-field"
            disabled={controlsDisabled}
            value={formState.displayFieldId ?? ""}
            aria-invalid={displayFieldError ? "true" : undefined}
            aria-describedby={
              displayFieldError ? "settings-display-field-error" : "settings-display-field-help"
            }
            onChange={(e) => handleDisplayFieldChange(e.target.value)}
            className="h-9 w-full max-w-md rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">
              {t("builder.settings.automaticOption", { field: autoPreviewName })}
            </option>
            {eligibleDisplayFields.map((field) => (
              <option key={field.id} value={field.id}>
                {t("builder.settings.fieldOptionLabel", {
                  label: field.label,
                  apiName: field.apiName,
                })}
              </option>
            ))}
          </select>
          <p id="settings-display-field-help" className="text-xs text-muted-foreground">
            {t("builder.settings.displayFieldHelp")}
          </p>
          {displayFieldError && (
            <p
              id="settings-display-field-error"
              role="alert"
              data-testid="settings-display-field-error"
              className="text-xs text-destructive"
            >
              {displayFieldError}
            </p>
          )}
        </div>

        {/* Composite display template setting */}
        <div className="space-y-2">
          <Label htmlFor="settings-display-template-input">
            {t("builder.settings.displayTemplateLabel")}
          </Label>
          <input
            id="settings-display-template-input"
            type="text"
            maxLength={MAX_DISPLAY_TEMPLATE_LENGTH}
            data-testid="settings-display-template"
            disabled={controlsDisabled}
            value={formState.displayTemplate ?? ""}
            placeholder={t("builder.settings.displayTemplatePlaceholder")}
            aria-invalid={displayTemplateError ? "true" : undefined}
            aria-describedby={
              displayTemplateError
                ? "settings-display-template-error"
                : "settings-display-template-help"
            }
            onChange={(e) => handleDisplayTemplateChange(e.target.value)}
            className="h-9 w-full max-w-md rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          />
          <p id="settings-display-template-help" className="text-xs text-muted-foreground">
            {t("builder.settings.displayTemplateHelp")}
          </p>
          {displayTemplatePreview && !displayTemplateError && (
            <p
              data-testid="settings-display-template-preview"
              className="rounded-md bg-muted/60 px-3 py-1.5 text-xs text-foreground"
            >
              {t("builder.settings.displayTemplatePreview", { preview: displayTemplatePreview })}
            </p>
          )}
          {displayTemplateError && (
            <p
              id="settings-display-template-error"
              role="alert"
              data-testid="settings-display-template-error"
              className="text-xs text-destructive"
            >
              {displayTemplateError}
            </p>
          )}
        </div>

        {/* Default list columns setting */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Label>{t("builder.settings.defaultColumnsLabel")}</Label>
              <p className="text-xs text-muted-foreground">
                {t("builder.settings.defaultColumnsHelp", { max: MAX_DEFAULT_COLUMNS })}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={controlsDisabled || formState.defaultColumnIds === null}
              data-testid="settings-reset-columns-btn"
              onClick={handleResetColumns}
            >
              {t("builder.settings.resetToAutomatic")}
            </Button>
          </div>

          {formState.defaultColumnIds === null && (
            <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              {t("builder.settings.defaultColumnsAutomaticNote")}
            </p>
          )}

          <div
            data-testid="settings-default-columns"
            role="group"
            aria-label={t("builder.settings.defaultColumnsLabel")}
            className="space-y-1.5"
          >
            {orderedChecklistFields.map((field) => {
              const selectedList = formState.defaultColumnIds;
              const checkedIdx = selectedList ? selectedList.indexOf(field.id) : -1;
              const isChecked = checkedIdx !== -1;

              return (
                <div
                  key={field.id}
                  data-testid={`settings-col-row-${field.apiName}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <input
                      id={`settings-col-${field.id}`}
                      type="checkbox"
                      checked={isChecked}
                      disabled={controlsDisabled}
                      data-testid={`settings-col-check-${field.apiName}`}
                      onChange={() => handleToggleColumn(field.id)}
                      className="h-4 w-4 shrink-0 rounded border-input text-primary focus:ring-2 focus:ring-ring disabled:cursor-not-allowed"
                    />
                    <Label
                      htmlFor={`settings-col-${field.id}`}
                      className="min-w-0 flex-1 cursor-pointer truncate text-sm font-normal"
                    >
                      {t("builder.settings.fieldOptionLabel", {
                        label: field.label,
                        apiName: field.apiName,
                      })}
                    </Label>
                  </div>

                  {isChecked && selectedList && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        disabled={controlsDisabled || checkedIdx === 0}
                        aria-label={t("builder.settings.moveUp", { field: field.label })}
                        data-testid={`settings-col-up-${field.apiName}`}
                        onClick={() => handleMoveColumn(field.id, "up")}
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        disabled={controlsDisabled || checkedIdx === selectedList.length - 1}
                        aria-label={t("builder.settings.moveDown", { field: field.label })}
                        data-testid={`settings-col-down-${field.apiName}`}
                        onClick={() => handleMoveColumn(field.id, "down")}
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {defaultColumnsError && (
            <p
              role="alert"
              data-testid="settings-default-columns-error"
              className="text-xs text-destructive"
            >
              {defaultColumnsError}
            </p>
          )}
        </div>

        <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-start gap-2.5">
            <input
              id="settings-soft-delete"
              type="checkbox"
              checked={Boolean(formState.softDelete)}
              disabled={controlsDisabled}
              data-testid="settings-soft-delete-checkbox"
              onChange={(e) =>
                setFormState((prev) => ({
                  ...prev,
                  softDelete: e.target.checked,
                }))
              }
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-input text-primary focus:ring-2 focus:ring-ring disabled:cursor-not-allowed"
            />
            <div className="space-y-1">
              <Label htmlFor="settings-soft-delete" className="cursor-pointer text-sm font-medium">
                {t("builder.settings.softDeleteLabel")}
              </Label>
              <p className="text-xs text-muted-foreground">
                {t("builder.settings.softDeleteHelp")}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            disabled={saveDisabled}
            data-testid="save-settings-btn"
            onClick={() => saveMutation.mutate(formState)}
          >
            {isSaving ? t("builder.settings.savingBtn") : t("builder.settings.saveBtn")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
