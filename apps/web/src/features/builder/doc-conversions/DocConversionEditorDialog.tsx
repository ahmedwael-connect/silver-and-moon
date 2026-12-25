import type {
  CreateDocConversionInput,
  DocConversionDto,
  DocFieldMapping,
  DocLineMapping,
  FieldDto,
  MetaOverviewResponseDto,
  UpdateDocConversionInput,
} from "@erp/shared";
import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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

export interface DocConversionEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceModelId: string;
  sourceFields: FieldDto[];
  apps: MetaOverviewResponseDto["apps"];
  editing: DocConversionDto | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onCreate: (input: CreateDocConversionInput) => void;
  onUpdate: (conversionId: string, input: UpdateDocConversionInput) => void;
}

interface HeaderMappingRow {
  sourceField: string;
  targetField: string;
}

function parseCsvList(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function formatModelOption(m: { appLabel: string; label: string; apiName: string }): string {
  return `${m.appLabel} / ${m.label} (${m.apiName})`;
}

function formatFieldOption(f: { label: string; apiName: string }): string {
  return `${f.label} (${f.apiName})`;
}

export function DocConversionEditorDialog({
  open,
  onOpenChange,
  sourceModelId,
  sourceFields,
  apps,
  editing,
  isSubmitting,
  errorMessage,
  onCreate,
  onUpdate,
}: DocConversionEditorDialogProps): ReactElement {
  const { t } = useTranslation();

  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [targetModelId, setTargetModelId] = useState("");
  const [stateField, setStateField] = useState("");
  const [allowedStatesText, setAllowedStatesText] = useState("");
  const [allowPartial, setAllowPartial] = useState(true);
  const [allowMultiple, setAllowMultiple] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [headerRows, setHeaderRows] = useState<HeaderMappingRow[]>([]);
  const [lineEnabled, setLineEnabled] = useState(false);
  const [sourceO2mField, setSourceO2mField] = useState("");
  const [targetO2mField, setTargetO2mField] = useState("");
  const [sourceQtyField, setSourceQtyField] = useState("");
  const [targetQtyField, setTargetQtyField] = useState("");
  const [lineFieldRows, setLineFieldRows] = useState<HeaderMappingRow[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  const modelOptions = useMemo(() => {
    const out: Array<{ id: string; label: string; apiName: string; appLabel: string }> = [];
    for (const app of apps) {
      for (const m of app.models) {
        out.push({
          id: m.id,
          label: m.label,
          apiName: m.apiName,
          appLabel: app.label,
        });
      }
    }
    return out;
  }, [apps]);

  const activeSourceFields = useMemo(
    () => sourceFields.filter((f) => f.status === "active"),
    [sourceFields],
  );
  const stateCandidateFields = useMemo(
    () => activeSourceFields.filter((f) => f.type === "select" || f.type === "text"),
    [activeSourceFields],
  );
  const o2mFields = useMemo(
    () => activeSourceFields.filter((f) => f.type === "one_to_many"),
    [activeSourceFields],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    setValidationError(null);
    if (editing) {
      setName(editing.name);
      setLabel(editing.label);
      setTargetModelId(editing.targetModelId);
      setStateField(editing.stateField ?? "");
      setAllowedStatesText(editing.allowedStates.join(", "));
      setAllowPartial(editing.allowPartial);
      setAllowMultiple(editing.allowMultiple);
      setEnabled(editing.enabled);
      setHeaderRows(
        editing.headerMappings.map((m) => ({
          sourceField: m.sourceField ?? "",
          targetField: m.targetField,
        })),
      );
      if (editing.lineMapping) {
        setLineEnabled(true);
        setSourceO2mField(editing.lineMapping.sourceO2mField);
        setTargetO2mField(editing.lineMapping.targetO2mField);
        setSourceQtyField(editing.lineMapping.sourceQtyField ?? "");
        setTargetQtyField(editing.lineMapping.targetQtyField ?? "");
        setLineFieldRows(
          editing.lineMapping.fieldMappings.map((m) => ({
            sourceField: m.sourceField ?? "",
            targetField: m.targetField,
          })),
        );
      } else {
        setLineEnabled(false);
        setSourceO2mField("");
        setTargetO2mField("");
        setSourceQtyField("");
        setTargetQtyField("");
        setLineFieldRows([]);
      }
    } else {
      setName("");
      setLabel("");
      setTargetModelId("");
      setStateField("");
      setAllowedStatesText("");
      setAllowPartial(true);
      setAllowMultiple(true);
      setEnabled(true);
      setHeaderRows([]);
      setLineEnabled(false);
      setSourceO2mField("");
      setTargetO2mField("");
      setSourceQtyField("");
      setTargetQtyField("");
      setLineFieldRows([]);
    }
  }, [open, editing]);

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    setValidationError(null);

    const trimmedName = name.trim();
    const trimmedLabel = label.trim();
    const trimmedTargetId = targetModelId.trim();

    if (!editing && trimmedName.length === 0) {
      setValidationError(t("builder.docConversions.errors.nameRequired"));
      return;
    }
    if (trimmedLabel.length === 0) {
      setValidationError(t("builder.docConversions.errors.labelRequired"));
      return;
    }
    if (trimmedTargetId.length === 0) {
      setValidationError(t("builder.docConversions.errors.targetModelRequired"));
      return;
    }

    const headerMappings: DocFieldMapping[] = headerRows
      .map((row) => ({
        sourceField: row.sourceField.trim(),
        targetField: row.targetField.trim(),
      }))
      .filter((row) => row.sourceField.length > 0 && row.targetField.length > 0)
      .map((row) => ({
        sourceField: row.sourceField,
        targetField: row.targetField,
      }));

    let lineMapping: DocLineMapping | null = null;
    if (lineEnabled) {
      const trimmedSrcO2m = sourceO2mField.trim();
      const trimmedTgtO2m = targetO2mField.trim();
      if (trimmedSrcO2m.length === 0 || trimmedTgtO2m.length === 0) {
        setValidationError(t("builder.docConversions.errors.lineO2mRequired"));
        return;
      }
      const lineMappings: DocFieldMapping[] = lineFieldRows
        .map((row) => ({
          sourceField: row.sourceField.trim(),
          targetField: row.targetField.trim(),
        }))
        .filter((row) => row.sourceField.length > 0 && row.targetField.length > 0)
        .map((row) => ({
          sourceField: row.sourceField,
          targetField: row.targetField,
        }));
      lineMapping = {
        sourceO2mField: trimmedSrcO2m,
        targetO2mField: trimmedTgtO2m,
        sourceQtyField: sourceQtyField.trim() || null,
        targetQtyField: targetQtyField.trim() || null,
        fieldMappings: lineMappings,
      };
    }

    const allowedStates = parseCsvList(allowedStatesText);
    const trimmedStateField = stateField.trim() || null;

    if (editing) {
      onUpdate(editing.id, {
        expectedRevision: editing.revision,
        targetModelId: trimmedTargetId,
        label: trimmedLabel,
        stateField: trimmedStateField,
        allowedStates,
        headerMappings,
        lineMapping,
        allowPartial,
        allowMultiple,
        enabled,
      });
      return;
    }

    onCreate({
      sourceModelId,
      targetModelId: trimmedTargetId,
      name: trimmedName,
      label: trimmedLabel,
      stateField: trimmedStateField,
      allowedStates,
      headerMappings,
      lineMapping,
      allowPartial,
      allowMultiple,
      enabled,
    });
  }

  const displayedError = validationError ?? errorMessage;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isSubmitting) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        data-testid="doc-conversion-editor-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t("builder.docConversions.editDialogTitle")
              : t("builder.docConversions.createDialogTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.docConversions.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {displayedError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {displayedError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="dc-name">{t("builder.docConversions.nameLabel")}</Label>
              <Input
                id="dc-name"
                value={name}
                disabled={isSubmitting || Boolean(editing)}
                data-testid="dc-name-input"
                placeholder={t("builder.docConversions.namePlaceholder")}
                className="font-mono"
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dc-label">{t("builder.docConversions.labelField")}</Label>
              <Input
                id="dc-label"
                value={label}
                disabled={isSubmitting}
                data-testid="dc-label-input"
                placeholder={t("builder.docConversions.labelPlaceholder")}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="dc-target-model">
                {t("builder.docConversions.targetModelLabel")}
              </Label>
              <select
                id="dc-target-model"
                value={targetModelId}
                disabled={isSubmitting}
                data-testid="dc-target-model-select"
                onChange={(e) => setTargetModelId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.docConversions.selectTargetModel")}</option>
                {modelOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {formatModelOption(m)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dc-state-field">{t("builder.docConversions.stateFieldLabel")}</Label>
              <select
                id="dc-state-field"
                value={stateField}
                disabled={isSubmitting}
                data-testid="dc-state-field-select"
                onChange={(e) => setStateField(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.docConversions.noneOption")}</option>
                {stateCandidateFields.map((f) => (
                  <option key={f.id} value={f.apiName}>
                    {formatFieldOption(f)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="dc-allowed-states">
              {t("builder.docConversions.allowedStatesLabel")}
            </Label>
            <Input
              id="dc-allowed-states"
              value={allowedStatesText}
              disabled={isSubmitting}
              data-testid="dc-allowed-states-input"
              placeholder={t("builder.docConversions.allowedStatesPlaceholder")}
              onChange={(e) => setAllowedStatesText(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={allowPartial}
                disabled={isSubmitting}
                data-testid="dc-allow-partial-checkbox"
                onChange={(e) => setAllowPartial(e.target.checked)}
                className="h-4 w-4 rounded border-input"
              />
              <span>{t("builder.docConversions.allowPartialLabel")}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={allowMultiple}
                disabled={isSubmitting}
                data-testid="dc-allow-multiple-checkbox"
                onChange={(e) => setAllowMultiple(e.target.checked)}
                className="h-4 w-4 rounded border-input"
              />
              <span>{t("builder.docConversions.allowMultipleLabel")}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={enabled}
                disabled={isSubmitting}
                data-testid="dc-enabled-checkbox"
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-input"
              />
              <span>{t("builder.docConversions.enabledLabel")}</span>
            </label>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2">
              <Label>{t("builder.docConversions.headerMappingsLabel")}</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                data-testid="dc-add-header-mapping-btn"
                onClick={() =>
                  setHeaderRows((prev) => [...prev, { sourceField: "", targetField: "" }])
                }
              >
                <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.docConversions.addMapping")}</span>
              </Button>
            </div>
            {headerRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("builder.docConversions.noHeaderMappings")}
              </p>
            ) : (
              <div className="space-y-2">
                {headerRows.map((row, idx) => (
                  <div key={idx} className="flex flex-wrap items-center gap-2">
                    <Input
                      value={row.sourceField}
                      disabled={isSubmitting}
                      data-testid={`dc-header-source-${idx}`}
                      placeholder={t("builder.docConversions.sourceFieldPlaceholder")}
                      className="w-44 font-mono"
                      onChange={(e) =>
                        setHeaderRows((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, sourceField: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <span className="text-xs text-muted-foreground" aria-hidden="true">
                      {t("builder.docConversions.mappingArrow")}
                    </span>
                    <Input
                      value={row.targetField}
                      disabled={isSubmitting}
                      data-testid={`dc-header-target-${idx}`}
                      placeholder={t("builder.docConversions.targetFieldPlaceholder")}
                      className="w-44 font-mono"
                      onChange={(e) =>
                        setHeaderRows((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, targetField: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={isSubmitting}
                      aria-label={t("builder.docConversions.removeMapping")}
                      onClick={() => setHeaderRows((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 border-t border-border pt-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={lineEnabled}
                disabled={isSubmitting}
                data-testid="dc-line-mapping-enabled-checkbox"
                onChange={(e) => setLineEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-input"
              />
              <span>{t("builder.docConversions.lineMappingEnabledLabel")}</span>
            </label>

            {lineEnabled && (
              <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="dc-src-o2m">
                      {t("builder.docConversions.sourceO2mFieldLabel")}
                    </Label>
                    {o2mFields.length > 0 ? (
                      <select
                        id="dc-src-o2m"
                        value={sourceO2mField}
                        disabled={isSubmitting}
                        data-testid="dc-source-o2m-input"
                        onChange={(e) => setSourceO2mField(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <option value="">{t("builder.docConversions.selectFieldOption")}</option>
                        {o2mFields.map((f) => (
                          <option key={f.id} value={f.apiName}>
                            {formatFieldOption(f)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        id="dc-src-o2m"
                        value={sourceO2mField}
                        disabled={isSubmitting}
                        data-testid="dc-source-o2m-input"
                        className="font-mono"
                        onChange={(e) => setSourceO2mField(e.target.value)}
                      />
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dc-tgt-o2m">
                      {t("builder.docConversions.targetO2mFieldLabel")}
                    </Label>
                    <Input
                      id="dc-tgt-o2m"
                      value={targetO2mField}
                      disabled={isSubmitting}
                      data-testid="dc-target-o2m-input"
                      placeholder={t("builder.docConversions.o2mFieldPlaceholder")}
                      className="font-mono"
                      onChange={(e) => setTargetO2mField(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="dc-src-qty">
                      {t("builder.docConversions.sourceQtyFieldLabel")}
                    </Label>
                    <Input
                      id="dc-src-qty"
                      value={sourceQtyField}
                      disabled={isSubmitting}
                      data-testid="dc-source-qty-input"
                      placeholder={t("builder.docConversions.qtyFieldPlaceholder")}
                      className="font-mono"
                      onChange={(e) => setSourceQtyField(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dc-tgt-qty">
                      {t("builder.docConversions.targetQtyFieldLabel")}
                    </Label>
                    <Input
                      id="dc-tgt-qty"
                      value={targetQtyField}
                      disabled={isSubmitting}
                      data-testid="dc-target-qty-input"
                      placeholder={t("builder.docConversions.qtyFieldPlaceholder")}
                      className="font-mono"
                      onChange={(e) => setTargetQtyField(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label>{t("builder.docConversions.lineFieldMappingsLabel")}</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isSubmitting}
                      data-testid="dc-add-line-mapping-btn"
                      onClick={() =>
                        setLineFieldRows((prev) => [...prev, { sourceField: "", targetField: "" }])
                      }
                    >
                      <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("builder.docConversions.addMapping")}</span>
                    </Button>
                  </div>
                  {lineFieldRows.map((row, idx) => (
                    <div key={idx} className="flex flex-wrap items-center gap-2">
                      <Input
                        value={row.sourceField}
                        disabled={isSubmitting}
                        data-testid={`dc-line-source-${idx}`}
                        placeholder={t("builder.docConversions.sourceFieldPlaceholder")}
                        className="w-40 font-mono"
                        onChange={(e) =>
                          setLineFieldRows((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, sourceField: e.target.value } : item,
                            ),
                          )
                        }
                      />
                      <span className="text-xs text-muted-foreground" aria-hidden="true">
                        {t("builder.docConversions.mappingArrow")}
                      </span>
                      <Input
                        value={row.targetField}
                        disabled={isSubmitting}
                        data-testid={`dc-line-target-${idx}`}
                        placeholder={t("builder.docConversions.targetFieldPlaceholder")}
                        className="w-40 font-mono"
                        onChange={(e) =>
                          setLineFieldRows((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, targetField: e.target.value } : item,
                            ),
                          )
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={isSubmitting}
                        aria-label={t("builder.docConversions.removeMapping")}
                        onClick={() => setLineFieldRows((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting} data-testid="dc-save-btn">
              {isSubmitting
                ? t("builder.docConversions.saving")
                : editing
                  ? t("builder.docConversions.saveChanges")
                  : t("builder.docConversions.createRule")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
