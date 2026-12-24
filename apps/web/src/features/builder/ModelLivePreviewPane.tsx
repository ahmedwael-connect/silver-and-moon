import {
  evaluateFieldUiConditions,
  evaluateModelFormulas,
  type FieldLogicDescriptor,
  formatDisplayTemplate,
  type FormLayout,
  isFormulaField,
  isSequenceFieldReadonly,
} from "@erp/shared";
import { FileText, FlaskConical, Image as ImageIcon, Lock, Paperclip, Table2 } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getCurrencySymbol, getSelectOptionColorClass } from "@/features/records/select-colors";
import type { DraftField } from "./draft";

export type LivePreviewMode = "form" | "list" | "sandbox";

export interface LivePreviewField {
  id: string;
  field: DraftField;
  isNew?: boolean;
}

export interface ModelLivePreviewPaneProps {
  modelLabel: string;
  modelApiName: string;
  fields: readonly LivePreviewField[];
  formLayout?: FormLayout | null;
  displayTemplate?: string | null;
  displayFieldId?: string | null;
  defaultMode?: LivePreviewMode;
}

function getFieldSampleRecordValue(entry: LivePreviewField, rowIndex: number): unknown {
  const { field } = entry;
  switch (field.type) {
    case "number":
      return (rowIndex + 1) * 12;
    case "decimal":
      if (field.widget === "percentage") {
        return rowIndex === 0 ? "14.00" : rowIndex === 1 ? "10.00" : "0.00";
      }
      return rowIndex === 0 ? "1250.00" : rowIndex === 1 ? "840.50" : "320.00";
    case "boolean":
      return rowIndex % 2 === 0;
    case "date":
      return rowIndex === 0 ? "2026-12-24" : rowIndex === 1 ? "2026-12-28" : "2027-01-05";
    case "datetime":
      return rowIndex === 0
        ? "2026-12-24T10:30:00Z"
        : rowIndex === 1
          ? "2026-12-28T14:00:00Z"
          : "2027-01-05T09:15:00Z";
    case "select": {
      const valid = field.selectOptions.filter((o) => o.value.trim().length > 0);
      if (valid.length === 0) return "";
      return valid[rowIndex % valid.length]?.value ?? "";
    }
    case "many_to_one":
      return rowIndex === 0 ? "Acme Corp" : rowIndex === 1 ? "Lunar Studio" : "Delta Co";
    case "one_to_many":
    case "many_to_many":
      return `${rowIndex + 1} items`;
    case "image":
      return "image.png";
    case "file":
      return "document.pdf";
    case "text":
    default:
      if (field.sequenceId && field.sequenceId.trim().length > 0) {
        return `SEQ-2026-${String(rowIndex + 1).padStart(4, "0")}`;
      }
      return rowIndex === 0
        ? `${field.label || field.apiName} 1`
        : rowIndex === 1
          ? `${field.label || field.apiName} 2`
          : `${field.label || field.apiName} 3`;
  }
}

function isFieldReadonlySequence(field: DraftField): boolean {
  if (field.type !== "text" || !field.sequenceId || field.sequenceId.trim().length === 0) {
    return false;
  }
  return isSequenceFieldReadonly({
    type: field.type,
    config: {
      sequenceId: field.sequenceId,
      ...(field.sequenceReadonly !== undefined ? { sequenceReadonly: field.sequenceReadonly } : {}),
    },
  });
}

function formatNumericSample(field: DraftField, value: unknown, fallbackCurrency: string): string {
  const numStr = value === null || value === undefined ? "0" : String(value);
  if (field.type === "decimal") {
    if (field.widget === "percentage") {
      return `${numStr}%`;
    }
    if (field.widget === "currency") {
      const symbol = getCurrencySymbol(field.currencyCode, fallbackCurrency);
      return `${symbol} ${numStr}`;
    }
  }
  return numStr;
}

function draftFieldToLogicDescriptor(field: DraftField): FieldLogicDescriptor {
  return {
    apiName: field.apiName,
    type: field.type,
    required: field.required,
    config: {
      ...(field.type === "decimal"
        ? { precision: field.decimalPrecision, scale: field.decimalScale }
        : {}),
      ...(field.formula && field.formula.trim().length > 0
        ? { formula: field.formula.trim() }
        : {}),
      ...(field.uiConditions ? { uiConditions: field.uiConditions } : {}),
    },
  };
}

export function ModelLivePreviewPane({
  modelLabel,
  modelApiName,
  fields,
  formLayout,
  displayTemplate,
  displayFieldId,
  defaultMode = "form",
}: ModelLivePreviewPaneProps): ReactElement {
  const { t } = useTranslation();
  const [mode, setMode] = useState<LivePreviewMode>(defaultMode);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [sandboxValues, setSandboxValues] = useState<Record<string, string | boolean>>({});

  const fieldsById = useMemo(() => {
    const map = new Map<string, LivePreviewField>();
    for (const entry of fields) {
      map.set(entry.id, entry);
    }
    return map;
  }, [fields]);

  const headerFields = useMemo(
    () =>
      (formLayout?.headerFieldIds ?? [])
        .map((id) => fieldsById.get(id))
        .filter((f): f is LivePreviewField => Boolean(f)),
    [formLayout?.headerFieldIds, fieldsById],
  );

  const sections = formLayout?.sections ?? [];
  const tabs = formLayout?.tabs ?? [];
  const fieldSpans = formLayout?.fieldSpans ?? {};

  const placedIds = useMemo(() => {
    const set = new Set<string>();
    for (const id of formLayout?.headerFieldIds ?? []) set.add(id);
    for (const sec of sections) {
      for (const id of sec.fieldIds) set.add(id);
    }
    for (const tab of tabs) {
      for (const id of tab.fieldIds) set.add(id);
    }
    return set;
  }, [formLayout?.headerFieldIds, sections, tabs]);

  const unplacedFields = useMemo(
    () => fields.filter((entry) => !placedIds.has(entry.id)),
    [fields, placedIds],
  );

  const resolvedActiveTab = useMemo(() => {
    if (tabs.length === 0) return null;
    if (activeTabId && tabs.some((tab) => tab.id === activeTabId)) {
      return tabs.find((tab) => tab.id === activeTabId) ?? tabs[0] ?? null;
    }
    return tabs[0] ?? null;
  }, [tabs, activeTabId]);

  const logicDescriptors = useMemo(
    () => fields.map((entry) => draftFieldToLogicDescriptor(entry.field)),
    [fields],
  );

  const sampleRecord = useMemo(() => {
    const rec: Record<string, unknown> = {};
    for (const entry of fields) {
      rec[entry.field.apiName] = getFieldSampleRecordValue(entry, 0);
    }
    return evaluateModelFormulas(logicDescriptors, rec);
  }, [fields, logicDescriptors]);

  const sandboxRecord = useMemo(() => {
    const rec: Record<string, unknown> = {};
    for (const entry of fields) {
      const apiName = entry.field.apiName;
      if (Object.prototype.hasOwnProperty.call(sandboxValues, apiName)) {
        rec[apiName] = sandboxValues[apiName];
      } else {
        rec[apiName] = getFieldSampleRecordValue(entry, 0);
      }
    }
    return evaluateModelFormulas(logicDescriptors, rec);
  }, [fields, sandboxValues, logicDescriptors]);

  const evaluateEntryConditions = (
    entry: LivePreviewField,
    record: Record<string, unknown>,
  ): { visible: boolean; readonly: boolean; required: boolean } =>
    evaluateFieldUiConditions(draftFieldToLogicDescriptor(entry.field), record);

  const resolveHeaderTitle = (record: Record<string, unknown>): string => {
    if (displayTemplate && displayTemplate.trim().length > 0) {
      const formatted = formatDisplayTemplate(
        displayTemplate,
        record,
        fields.map((f) => ({ apiName: f.field.apiName, type: f.field.type })),
      );
      if (formatted) return formatted;
    }
    if (displayFieldId) {
      const displayEntry = fieldsById.get(displayFieldId);
      if (displayEntry) {
        const val = record[displayEntry.field.apiName];
        if (val !== null && val !== undefined && String(val).trim().length > 0) {
          return String(val);
        }
      }
    }
    return modelLabel || modelApiName;
  };

  const renderFieldPreviewControl = (
    entry: LivePreviewField,
    interactive: boolean,
  ): ReactElement | null => {
    const { field } = entry;
    const activeRecord = interactive ? sandboxRecord : sampleRecord;
    const descriptor = draftFieldToLogicDescriptor(field);
    const uiState = evaluateFieldUiConditions(descriptor, activeRecord);
    if (!uiState.visible) {
      return null;
    }
    const isFormula = isFormulaField(descriptor);
    const isSeqReadonly = isFieldReadonlySequence(field);
    const isFieldLocked = isSeqReadonly || uiState.readonly;
    const val = activeRecord[field.apiName];
    const stringVal = val === null || val === undefined ? "" : String(val);

    const setVal = (next: string | boolean): void => {
      if (isFieldLocked) return;
      setSandboxValues((prev) => ({ ...prev, [field.apiName]: next }));
    };

    const validOptions = field.selectOptions.filter((o) => o.value.trim().length > 0);
    const inputId = `preview-${interactive ? "sandbox" : "form"}-${entry.id}`;

    return (
      <div
        key={entry.id}
        data-testid={`preview-field-${field.apiName}`}
        data-span={fieldSpans[entry.id] === 2 ? "2" : "1"}
        data-readonly={isFieldLocked ? "true" : "false"}
        data-required={uiState.required ? "true" : "false"}
        className={`space-y-1.5 rounded-md border border-border/70 bg-background/80 p-2.5 ${
          fieldSpans[entry.id] === 2 ? "sm:col-span-2" : "sm:col-span-1"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <Label htmlFor={inputId} className="flex items-center gap-1 text-xs font-medium">
            <span>{field.label || field.apiName}</span>
            {uiState.required && (
              <span
                data-testid={`preview-required-${field.apiName}`}
                className="text-destructive"
                aria-hidden="true"
              >
                {t("builder.splitStudio.requiredMark")}
              </span>
            )}
          </Label>
          <div className="flex items-center gap-1">
            {entry.isNew && (
              <Badge variant="secondary" className="text-[10px]">
                {t("builder.editMode.newBadge")}
              </Badge>
            )}
            {isFormula && (
              <Badge
                variant="outline"
                data-testid={`preview-formula-badge-${field.apiName}`}
                title={t("builder.fieldLogic.formulaReadonlyTitle")}
                className="border-primary/40 bg-primary/5 font-mono text-[10px] text-primary"
              >
                {t("builder.fieldLogic.formulaReadonlyBadge")}
              </Badge>
            )}
            {isSeqReadonly && (
              <Badge
                variant="outline"
                data-testid={`preview-seq-readonly-${field.apiName}`}
                className="gap-1 text-[10px]"
              >
                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                <span>{t("builder.splitStudio.sequenceReadonlyBadge")}</span>
              </Badge>
            )}
          </div>
        </div>

        {field.type === "select" ? (
          field.widget === "pills" || validOptions.length <= 4 ? (
            <div className="flex flex-wrap gap-1.5">
              {validOptions.length === 0 ? (
                <span className="text-xs text-muted-foreground">
                  {t("builder.formStudio.previewSampleOption")}
                </span>
              ) : (
                validOptions.map((opt) => {
                  const isActive = stringVal === opt.value;
                  const cls = isActive
                    ? getSelectOptionColorClass(opt.color, "pillActive")
                    : "border-border bg-muted/40 text-muted-foreground hover:bg-accent";
                  return interactive ? (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setVal(opt.value)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${cls}`}
                    >
                      {opt.label || opt.value}
                    </button>
                  ) : (
                    <span
                      key={opt.value}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${cls}`}
                    >
                      {opt.label || opt.value}
                    </span>
                  );
                })
              )}
            </div>
          ) : interactive ? (
            <select
              id={inputId}
              value={stringVal}
              onChange={(e) => setVal(e.target.value)}
              className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {validOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label || opt.value}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex h-8 items-center rounded-md border border-input bg-muted/30 px-2.5 text-xs text-muted-foreground">
              {validOptions[0]?.label || t("builder.formStudio.previewSampleOption")}
            </div>
          )
        ) : field.type === "boolean" ? (
          interactive ? (
            <label
              htmlFor={inputId}
              className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
            >
              <input
                id={inputId}
                type="checkbox"
                checked={Boolean(val)}
                onChange={(e) => setVal(e.target.checked)}
                className="h-4 w-4 rounded border-input"
              />
              <span>{val ? t("common.yes") : t("common.no")}</span>
            </label>
          ) : (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span
                className={`inline-block h-3.5 w-6 rounded-full ${
                  val ? "bg-primary/70" : "bg-muted-foreground/30"
                }`}
                aria-hidden="true"
              />
              <span>{val ? t("common.yes") : t("common.no")}</span>
            </div>
          )
        ) : field.type === "image" ? (
          <div className="flex items-center gap-2 rounded-md border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("builder.formStudio.previewSampleImage")}</span>
          </div>
        ) : field.type === "file" ? (
          <div className="flex items-center gap-2 rounded-md border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("builder.splitStudio.sampleFile")}</span>
          </div>
        ) : field.type === "text" && field.widget === "textarea" ? (
          interactive ? (
            <textarea
              id={inputId}
              rows={2}
              value={stringVal}
              readOnly={isFieldLocked}
              onChange={(e) => setVal(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
            />
          ) : (
            <div className="min-h-[44px] rounded-md border border-input bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground">
              {stringVal || t("builder.formStudio.previewSampleText")}
            </div>
          )
        ) : interactive ? (
          <div className="relative flex items-center">
            {field.type === "decimal" && field.widget === "currency" && (
              <span className="pointer-events-none absolute start-2.5 text-xs text-muted-foreground">
                {getCurrencySymbol(field.currencyCode, "$")}
              </span>
            )}
            <Input
              id={inputId}
              type={
                field.type === "date"
                  ? "date"
                  : field.type === "number" || field.type === "decimal"
                    ? "text"
                    : "text"
              }
              value={stringVal}
              readOnly={isFieldLocked}
              onChange={(e) => setVal(e.target.value)}
              className={`h-8 text-xs ${
                field.type === "decimal" && field.widget === "currency" ? "ps-7" : ""
              } ${field.type === "decimal" && field.widget === "percentage" ? "pe-7" : ""} ${
                isFieldLocked ? "bg-muted/40 font-mono text-muted-foreground" : ""
              }`}
            />
            {field.type === "decimal" && field.widget === "percentage" && (
              <span className="pointer-events-none absolute end-2.5 text-xs text-muted-foreground">
                {t("builder.splitStudio.percentSymbol")}
              </span>
            )}
          </div>
        ) : (
          <div
            className={`flex h-8 items-center rounded-md border border-input bg-muted/30 px-2.5 text-xs text-muted-foreground ${
              field.type === "number" || field.type === "decimal" ? "tabular-nums" : ""
            } ${isSeqReadonly ? "font-mono" : ""}`}
          >
            {field.type === "decimal" || field.type === "number"
              ? formatNumericSample(field, val, "$")
              : stringVal}
          </div>
        )}
      </div>
    );
  };

  const renderFormContent = (interactive: boolean): ReactElement => {
    const record = interactive ? sandboxRecord : sampleRecord;
    return (
      <div className="space-y-4">
        <div
          data-testid={interactive ? "sandbox-display-title" : "preview-display-title"}
          className="rounded-md border border-border bg-muted/30 px-3 py-2"
        >
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {modelLabel}
          </div>
          <div className="mt-0.5 text-base font-semibold tracking-tight">
            {resolveHeaderTitle(record)}
          </div>
          {interactive && (
            <p className="mt-1 text-[11px] text-muted-foreground">
              {t("builder.splitStudio.sandboxLocalHint")}
            </p>
          )}
        </div>

        {headerFields.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t("builder.splitStudio.headerBandLabel")}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {headerFields.map((entry) => renderFieldPreviewControl(entry, interactive))}
            </div>
          </div>
        )}

        {sections.map((section) => {
          const secFields = section.fieldIds
            .map((id) => fieldsById.get(id))
            .filter((f): f is LivePreviewField => Boolean(f))
            .filter((entry) => evaluateEntryConditions(entry, record).visible);
          if (secFields.length === 0) return null;
          return (
            <div key={section.id} className="space-y-2 rounded-md border border-border/80 p-3">
              <div className="text-xs font-semibold">{section.title}</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {secFields.map((entry) => renderFieldPreviewControl(entry, interactive))}
              </div>
            </div>
          );
        })}

        {tabs.length > 0 && (
          <div className="space-y-2 rounded-md border border-border/80 p-3">
            <div className="flex flex-wrap gap-1 border-b border-border pb-2">
              {tabs.map((tab) => {
                const isSelected = resolvedActiveTab?.id === tab.id;
                return (
                  <Button
                    key={tab.id}
                    type="button"
                    size="sm"
                    variant={isSelected ? "secondary" : "ghost"}
                    onClick={() => setActiveTabId(tab.id)}
                    className="h-7 px-2.5 text-xs"
                  >
                    {tab.title}
                  </Button>
                );
              })}
            </div>
            {resolvedActiveTab && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {resolvedActiveTab.fieldIds
                  .map((id) => fieldsById.get(id))
                  .filter((f): f is LivePreviewField => Boolean(f))
                  .map((entry) => renderFieldPreviewControl(entry, interactive))}
              </div>
            )}
          </div>
        )}

        {unplacedFields.length > 0 && (
          <div className="space-y-2">
            {(headerFields.length > 0 || sections.length > 0 || tabs.length > 0) && (
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t("builder.splitStudio.otherFieldsLabel")}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {unplacedFields.map((entry) => renderFieldPreviewControl(entry, interactive))}
            </div>
          </div>
        )}

        {fields.length === 0 && (
          <p className="py-4 text-center text-xs text-muted-foreground">
            {t("builder.splitStudio.emptyFieldsHint")}
          </p>
        )}
      </div>
    );
  };

  const renderListTable = (): ReactElement => {
    const visibleCols = fields.slice(0, 6);
    const sampleRows = [0, 1, 2];

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{t("builder.splitStudio.listSampleHeading")}</span>
          <span>{t("builder.splitStudio.visibleColsCount", { count: visibleCols.length })}</span>
        </div>
        {visibleCols.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted-foreground">
            {t("builder.splitStudio.emptyFieldsHint")}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full border-collapse text-start text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                  {visibleCols.map((entry) => (
                    <th key={entry.id} className="whitespace-nowrap px-3 py-2 font-medium">
                      {entry.field.label || entry.field.apiName}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sampleRows.map((rowIdx) => (
                  <tr
                    key={rowIdx}
                    className="border-b border-border/60 last:border-b-0 hover:bg-muted/20"
                  >
                    {visibleCols.map((entry) => {
                      const val = getFieldSampleRecordValue(entry, rowIdx);
                      if (entry.field.type === "select") {
                        const matchedOpt = entry.field.selectOptions.find(
                          (o) => o.value === String(val),
                        );
                        return (
                          <td key={entry.id} className="whitespace-nowrap px-3 py-2">
                            {matchedOpt ? (
                              <Badge
                                variant="outline"
                                className={`border text-[10px] ${getSelectOptionColorClass(
                                  matchedOpt.color,
                                  "badge",
                                )}`}
                              >
                                {matchedOpt.label || matchedOpt.value}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground">
                                {t("form.booleanEmpty")}
                              </span>
                            )}
                          </td>
                        );
                      }
                      if (entry.field.type === "boolean") {
                        return (
                          <td key={entry.id} className="whitespace-nowrap px-3 py-2">
                            <Badge variant="secondary" className="text-[10px]">
                              {val ? t("common.yes") : t("common.no")}
                            </Badge>
                          </td>
                        );
                      }
                      if (entry.field.type === "decimal" || entry.field.type === "number") {
                        return (
                          <td
                            key={entry.id}
                            className="whitespace-nowrap px-3 py-2 font-mono tabular-nums"
                          >
                            {formatNumericSample(entry.field, val, "$")}
                          </td>
                        );
                      }
                      return (
                        <td key={entry.id} className="whitespace-nowrap px-3 py-2">
                          {val === null || val === undefined ? t("form.booleanEmpty") : String(val)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <Card data-testid="model-live-preview-pane" className="border-border/80 shadow-sm">
      <CardHeader className="space-y-3 border-b border-border/60 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">{t("builder.splitStudio.previewTitle")}</div>
          <Badge variant="outline" className="text-[10px]">
            {t("builder.splitStudio.liveBadge")}
          </Badge>
        </div>
        <div
          role="tablist"
          aria-label={t("builder.splitStudio.previewModeAria")}
          className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1"
        >
          <Button
            type="button"
            role="tab"
            size="sm"
            variant={mode === "form" ? "default" : "ghost"}
            aria-selected={mode === "form"}
            data-testid="preview-mode-form"
            onClick={() => setMode("form")}
            className="h-7 gap-1 px-2 text-xs"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.splitStudio.modeForm")}</span>
          </Button>
          <Button
            type="button"
            role="tab"
            size="sm"
            variant={mode === "list" ? "default" : "ghost"}
            aria-selected={mode === "list"}
            data-testid="preview-mode-list"
            onClick={() => setMode("list")}
            className="h-7 gap-1 px-2 text-xs"
          >
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.splitStudio.modeList")}</span>
          </Button>
          <Button
            type="button"
            role="tab"
            size="sm"
            variant={mode === "sandbox" ? "default" : "ghost"}
            aria-selected={mode === "sandbox"}
            data-testid="preview-mode-sandbox"
            onClick={() => setMode("sandbox")}
            className="h-7 gap-1 px-2 text-xs"
          >
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.splitStudio.modeSandbox")}</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-4">
        {mode === "form" && renderFormContent(false)}
        {mode === "list" && renderListTable()}
        {mode === "sandbox" && renderFormContent(true)}
      </CardContent>
    </Card>
  );
}
