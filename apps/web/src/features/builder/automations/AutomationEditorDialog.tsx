import {
  API_NAME_PATTERN,
  AUTOMATION_ACTION_KINDS,
  AUTOMATION_MAX_STEPS,
  AUTOMATION_TRIGGERS,
  type AutomationActionKind,
  type AutomationActionStep,
  type AutomationDto,
  type AutomationTrigger,
  type CreateAutomationInput,
  type FieldDto,
  type FilterNode,
  FilterNodeSchema,
  type UpdateAutomationInput,
} from "@erp/shared";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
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

export interface AutomationEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelId: string;
  fields: FieldDto[];
  editing: AutomationDto | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onCreate: (input: CreateAutomationInput) => void;
  onUpdate: (automationId: string, input: UpdateAutomationInput) => void;
}

interface KeyValueRow {
  field: string;
  value: string;
}

interface DraftStep {
  id: string;
  kind: AutomationActionKind;
  updateRows: KeyValueRow[];
  templateName: string;
  toOverride: string;
  attachPdf: boolean;
  activityTypeName: string;
  summary: string;
  dueDaysOffset: string;
  note: string;
  body: string;
  ruleName: string;
}

function makeStepId(counter: number): string {
  return `step_${counter}`;
}

function createEmptyStep(id: string, kind: AutomationActionKind = "post_chatter_note"): DraftStep {
  return {
    id,
    kind,
    updateRows: [{ field: "", value: "" }],
    templateName: "",
    toOverride: "",
    attachPdf: false,
    activityTypeName: "",
    summary: "",
    dueDaysOffset: "1",
    note: "",
    body: "",
    ruleName: "",
  };
}

function stepDtoToDraft(id: string, step: AutomationActionStep): DraftStep {
  const base = createEmptyStep(id, step.kind);
  switch (step.kind) {
    case "update_fields": {
      const rows = Object.entries(step.values).map(([field, val]) => ({
        field,
        value: val === null ? "null" : String(val),
      }));
      return {
        ...base,
        updateRows: rows.length > 0 ? rows : [{ field: "", value: "" }],
      };
    }
    case "send_email_template":
      return {
        ...base,
        templateName: step.templateName,
        toOverride: step.toOverride ?? "",
        attachPdf: Boolean(step.attachPdf),
      };
    case "create_activity":
      return {
        ...base,
        activityTypeName: step.activityTypeName ?? "",
        summary: step.summary,
        dueDaysOffset: String(step.dueDaysOffset ?? 1),
        note: step.note ?? "",
      };
    case "post_chatter_note":
      return {
        ...base,
        body: step.body,
      };
    case "run_doc_conversion":
      return {
        ...base,
        ruleName: step.ruleName,
      };
  }
}

function parseFieldValue(raw: string): string | number | boolean | null {
  const trimmed = raw.trim();
  if (trimmed === "null") {
    return null;
  }
  if (trimmed === "true") {
    return true;
  }
  if (trimmed === "false") {
    return false;
  }
  if (trimmed.length > 0 && /^-?\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) {
      return num;
    }
  }
  return raw;
}

function parseCsvList(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function AutomationEditorDialog({
  open,
  onOpenChange,
  modelId,
  fields,
  editing,
  isSubmitting,
  errorMessage,
  onCreate,
  onUpdate,
}: AutomationEditorDialogProps): ReactElement {
  const { t } = useTranslation();

  const [stepCounter, setStepCounter] = useState(1);
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [trigger, setTrigger] = useState<AutomationTrigger>("on_create");
  const [watchFieldsText, setWatchFieldsText] = useState("");
  const [targetState, setTargetState] = useState("");
  const [conditionText, setConditionText] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [steps, setSteps] = useState<DraftStep[]>([createEmptyStep("step_1", "post_chatter_note")]);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setValidationError(null);
    if (editing) {
      setName(editing.name);
      setLabel(editing.label);
      setTrigger(editing.trigger);
      setWatchFieldsText(editing.watchFields.join(", "));
      setTargetState(editing.targetState ?? "");
      setConditionText(
        editing.conditionFilter ? JSON.stringify(editing.conditionFilter, null, 2) : "",
      );
      setEnabled(editing.enabled);
      const nextSteps = editing.actions.map((action, idx) =>
        stepDtoToDraft(makeStepId(idx + 1), action),
      );
      setSteps(nextSteps.length > 0 ? nextSteps : [createEmptyStep("step_1")]);
      setStepCounter(nextSteps.length + 1);
    } else {
      setName("");
      setLabel("");
      setTrigger("on_create");
      setWatchFieldsText("");
      setTargetState("");
      setConditionText("");
      setEnabled(true);
      setSteps([createEmptyStep("step_1", "post_chatter_note")]);
      setStepCounter(2);
    }
  }, [open, editing]);

  const activeFields = fields.filter((f) => f.status === "active");

  const updateStep = (stepId: string, updater: (prev: DraftStep) => DraftStep): void => {
    setSteps((prev) => prev.map((step) => (step.id === stepId ? updater(step) : step)));
  };

  const handleAddStep = (): void => {
    if (steps.length >= AUTOMATION_MAX_STEPS) {
      return;
    }
    const nextId = makeStepId(stepCounter);
    setStepCounter((c) => c + 1);
    setSteps((prev) => [...prev, createEmptyStep(nextId, "post_chatter_note")]);
  };

  const handleRemoveStep = (stepId: string): void => {
    setSteps((prev) => (prev.length > 1 ? prev.filter((step) => step.id !== stepId) : prev));
  };

  const handleMoveStep = (index: number, direction: -1 | 1): void => {
    const target = index + direction;
    if (target < 0 || target >= steps.length) {
      return;
    }
    setSteps((prev) => {
      const next = [...prev];
      const current = next[index];
      const swap = next[target];
      if (!current || !swap) {
        return prev;
      }
      next[index] = swap;
      next[target] = current;
      return next;
    });
  };

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setValidationError(null);

    const trimmedName = name.trim();
    const trimmedLabel = label.trim();

    if (!editing) {
      if (!trimmedName) {
        setValidationError(t("builder.automations.errors.nameRequired"));
        return;
      }
      if (!API_NAME_PATTERN.test(trimmedName)) {
        setValidationError(t("builder.automations.errors.nameInvalid"));
        return;
      }
    }

    if (!trimmedLabel) {
      setValidationError(t("builder.automations.errors.labelRequired"));
      return;
    }

    const watchFields = trigger === "on_update" ? parseCsvList(watchFieldsText) : [];
    for (const wf of watchFields) {
      if (!API_NAME_PATTERN.test(wf)) {
        setValidationError(t("builder.automations.errors.watchFieldInvalid", { field: wf }));
        return;
      }
    }

    let conditionFilter: FilterNode | null = null;
    const trimmedCondition = conditionText.trim();
    if (trimmedCondition.length > 0) {
      try {
        const parsedJson: unknown = JSON.parse(trimmedCondition);
        const parsedFilter = FilterNodeSchema.safeParse(parsedJson);
        if (!parsedFilter.success) {
          setValidationError(t("builder.automations.errors.conditionInvalid"));
          return;
        }
        conditionFilter = parsedFilter.data;
      } catch {
        setValidationError(t("builder.automations.errors.conditionInvalid"));
        return;
      }
    }

    const actions: AutomationActionStep[] = [];
    for (let i = 0; i < steps.length; i += 1) {
      const step = steps[i];
      if (!step) {
        continue;
      }
      const stepNum = i + 1;
      switch (step.kind) {
        case "update_fields": {
          const values: Record<string, string | number | boolean | null> = {};
          for (const row of step.updateRows) {
            const key = row.field.trim();
            if (key.length > 0) {
              values[key] = parseFieldValue(row.value);
            }
          }
          if (Object.keys(values).length === 0) {
            setValidationError(t("builder.automations.errors.stepFieldsEmpty", { step: stepNum }));
            return;
          }
          actions.push({ kind: "update_fields", values });
          break;
        }
        case "send_email_template": {
          const templateName = step.templateName.trim();
          if (!templateName || !API_NAME_PATTERN.test(templateName)) {
            setValidationError(
              t("builder.automations.errors.stepTemplateInvalid", { step: stepNum }),
            );
            return;
          }
          const toOverride = step.toOverride.trim();
          actions.push({
            kind: "send_email_template",
            templateName,
            ...(toOverride.length > 0 ? { toOverride } : {}),
            ...(step.attachPdf ? { attachPdf: true } : {}),
          });
          break;
        }
        case "create_activity": {
          const summary = step.summary.trim();
          if (!summary) {
            setValidationError(
              t("builder.automations.errors.stepSummaryRequired", { step: stepNum }),
            );
            return;
          }
          const parsedDays = Number.parseInt(step.dueDaysOffset, 10);
          const dueDaysOffset = Number.isFinite(parsedDays) && parsedDays >= 0 ? parsedDays : 1;
          const activityTypeName = step.activityTypeName.trim();
          const note = step.note.trim();
          if (activityTypeName.length > 0 && !API_NAME_PATTERN.test(activityTypeName)) {
            setValidationError(
              t("builder.automations.errors.stepActivityTypeInvalid", { step: stepNum }),
            );
            return;
          }
          actions.push({
            kind: "create_activity",
            summary,
            dueDaysOffset: Math.min(dueDaysOffset, 365),
            ...(activityTypeName.length > 0 ? { activityTypeName } : {}),
            ...(note.length > 0 ? { note } : {}),
          });
          break;
        }
        case "post_chatter_note": {
          const body = step.body.trim();
          if (!body) {
            setValidationError(t("builder.automations.errors.stepBodyRequired", { step: stepNum }));
            return;
          }
          actions.push({ kind: "post_chatter_note", body });
          break;
        }
        case "run_doc_conversion": {
          const ruleName = step.ruleName.trim();
          if (!ruleName || !API_NAME_PATTERN.test(ruleName)) {
            setValidationError(
              t("builder.automations.errors.stepConversionInvalid", { step: stepNum }),
            );
            return;
          }
          actions.push({ kind: "run_doc_conversion", ruleName });
          break;
        }
      }
    }

    if (actions.length === 0) {
      setValidationError(t("builder.automations.errors.actionsRequired"));
      return;
    }

    const trimmedTargetState = trigger === "on_state_change" ? targetState.trim() : "";

    if (editing) {
      onUpdate(editing.id, {
        expectedRevision: editing.revision,
        label: trimmedLabel,
        trigger,
        watchFields,
        targetState: trimmedTargetState.length > 0 ? trimmedTargetState : null,
        conditionFilter,
        actions,
        enabled,
      });
    } else {
      onCreate({
        modelId,
        name: trimmedName,
        label: trimmedLabel,
        trigger,
        watchFields,
        targetState: trimmedTargetState.length > 0 ? trimmedTargetState : null,
        conditionFilter,
        actions,
        enabled,
      });
    }
  };

  const displayError = validationError ?? errorMessage;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="automation-editor-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t("builder.automations.editDialogTitle")
              : t("builder.automations.createDialogTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.automations.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="automation-name">{t("builder.automations.nameLabel")}</Label>
              <Input
                id="automation-name"
                data-testid="automation-name-input"
                value={name}
                disabled={Boolean(editing)}
                placeholder={t("builder.automations.namePlaceholder")}
                className="font-mono"
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="automation-label">{t("builder.automations.labelField")}</Label>
              <Input
                id="automation-label"
                data-testid="automation-label-input"
                value={label}
                placeholder={t("builder.automations.labelPlaceholder")}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="automation-trigger">{t("builder.automations.triggerLabel")}</Label>
              <select
                id="automation-trigger"
                data-testid="automation-trigger-select"
                value={trigger}
                onChange={(e) => setTrigger(e.target.value as AutomationTrigger)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {AUTOMATION_TRIGGERS.map((trg) => (
                  <option key={trg} value={trg}>
                    {t(`builder.automations.triggers.${trg}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end pb-1">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  data-testid="automation-enabled-toggle"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-input"
                />
                <span>{t("builder.automations.enabledLabel")}</span>
              </label>
            </div>
          </div>

          {trigger === "on_update" && (
            <div className="space-y-1.5">
              <Label htmlFor="automation-watch-fields">
                {t("builder.automations.watchFieldsLabel")}
              </Label>
              <Input
                id="automation-watch-fields"
                data-testid="automation-watch-fields-input"
                value={watchFieldsText}
                placeholder={t("builder.automations.watchFieldsPlaceholder")}
                className="font-mono"
                onChange={(e) => setWatchFieldsText(e.target.value)}
              />
              {activeFields.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {t("builder.automations.availableFieldsHint", {
                    fields: activeFields
                      .slice(0, 8)
                      .map((f) => f.apiName)
                      .join(", "),
                  })}
                </p>
              )}
            </div>
          )}

          {trigger === "on_state_change" && (
            <div className="space-y-1.5">
              <Label htmlFor="automation-target-state">
                {t("builder.automations.targetStateLabel")}
              </Label>
              <Input
                id="automation-target-state"
                data-testid="automation-target-state-input"
                value={targetState}
                placeholder={t("builder.automations.targetStatePlaceholder")}
                className="font-mono"
                onChange={(e) => setTargetState(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="automation-condition">{t("builder.automations.conditionLabel")}</Label>
            <textarea
              id="automation-condition"
              data-testid="automation-condition-input"
              rows={3}
              value={conditionText}
              placeholder={t("builder.automations.conditionPlaceholder")}
              onChange={(e) => setConditionText(e.target.value)}
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-3 rounded-md border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Label>{t("builder.automations.actionsHeading")}</Label>
                <Badge variant="outline">
                  {t("builder.automations.stepCountBadge", {
                    count: steps.length,
                    max: AUTOMATION_MAX_STEPS,
                  })}
                </Badge>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="add-automation-step-btn"
                disabled={steps.length >= AUTOMATION_MAX_STEPS}
                onClick={handleAddStep}
              >
                <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.automations.addStep")}</span>
              </Button>
            </div>

            <div className="space-y-3" data-testid="automation-steps-list">
              {steps.map((step, index) => (
                <div
                  key={step.id}
                  data-testid={`automation-step-${index}`}
                  className="space-y-3 rounded-md border border-border bg-muted/20 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-1 items-center gap-2">
                      <Badge variant="secondary">
                        {t("builder.automations.stepNumber", { number: index + 1 })}
                      </Badge>
                      <select
                        aria-label={t("builder.automations.actionKindLabel")}
                        data-testid={`automation-step-kind-${index}`}
                        value={step.kind}
                        onChange={(e) => {
                          const nextKind = e.target.value as AutomationActionKind;
                          updateStep(step.id, (prev) => ({ ...prev, kind: nextKind }));
                        }}
                        className="flex h-8 rounded-md border border-input bg-background px-2 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {AUTOMATION_ACTION_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {t(`builder.automations.actionKinds.${kind}`)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t("builder.automations.moveStepUp")}
                        data-testid={`automation-step-up-${index}`}
                        disabled={index === 0}
                        onClick={() => handleMoveStep(index, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t("builder.automations.moveStepDown")}
                        data-testid={`automation-step-down-${index}`}
                        disabled={index === steps.length - 1}
                        onClick={() => handleMoveStep(index, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        aria-label={t("builder.automations.removeStep")}
                        data-testid={`automation-step-remove-${index}`}
                        disabled={steps.length <= 1}
                        onClick={() => handleRemoveStep(step.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  {step.kind === "update_fields" && (
                    <div className="space-y-2">
                      {step.updateRows.map((row, rowIndex) => (
                        <div key={rowIndex} className="flex items-center gap-2">
                          <Input
                            placeholder={t("builder.automations.fieldNamePlaceholder")}
                            data-testid={`automation-step-${index}-field-${rowIndex}`}
                            className="font-mono text-xs"
                            value={row.field}
                            onChange={(e) =>
                              updateStep(step.id, (prev) => ({
                                ...prev,
                                updateRows: prev.updateRows.map((r, ri) =>
                                  ri === rowIndex ? { ...r, field: e.target.value } : r,
                                ),
                              }))
                            }
                          />
                          <Input
                            placeholder={t("builder.automations.fieldValuePlaceholder")}
                            data-testid={`automation-step-${index}-value-${rowIndex}`}
                            className="text-xs"
                            value={row.value}
                            onChange={(e) =>
                              updateStep(step.id, (prev) => ({
                                ...prev,
                                updateRows: prev.updateRows.map((r, ri) =>
                                  ri === rowIndex ? { ...r, value: e.target.value } : r,
                                ),
                              }))
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("builder.automations.removeFieldRow")}
                            disabled={step.updateRows.length <= 1}
                            onClick={() =>
                              updateStep(step.id, (prev) => ({
                                ...prev,
                                updateRows: prev.updateRows.filter((_, ri) => ri !== rowIndex),
                              }))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          updateStep(step.id, (prev) => ({
                            ...prev,
                            updateRows: [...prev.updateRows, { field: "", value: "" }],
                          }))
                        }
                      >
                        <Plus className="me-1 h-3 w-3" aria-hidden="true" />
                        <span>{t("builder.automations.addFieldRow")}</span>
                      </Button>
                    </div>
                  )}

                  {step.kind === "send_email_template" && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor={`step-${step.id}-template`} className="text-xs">
                          {t("builder.automations.templateNameLabel")}
                        </Label>
                        <Input
                          id={`step-${step.id}-template`}
                          data-testid={`automation-step-${index}-template`}
                          className="font-mono text-xs"
                          placeholder={t("builder.automations.templateNamePlaceholder")}
                          value={step.templateName}
                          onChange={(e) =>
                            updateStep(step.id, (prev) => ({
                              ...prev,
                              templateName: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`step-${step.id}-to`} className="text-xs">
                          {t("builder.automations.toOverrideLabel")}
                        </Label>
                        <Input
                          id={`step-${step.id}-to`}
                          data-testid={`automation-step-${index}-to`}
                          className="text-xs"
                          placeholder={t("builder.automations.toOverridePlaceholder")}
                          value={step.toOverride}
                          onChange={(e) =>
                            updateStep(step.id, (prev) => ({
                              ...prev,
                              toOverride: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-xs sm:col-span-2">
                        <input
                          type="checkbox"
                          data-testid={`automation-step-${index}-attach-pdf`}
                          checked={step.attachPdf}
                          onChange={(e) =>
                            updateStep(step.id, (prev) => ({
                              ...prev,
                              attachPdf: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 rounded border-input"
                        />
                        <span>{t("builder.automations.attachPdfLabel")}</span>
                      </label>
                    </div>
                  )}

                  {step.kind === "create_activity" && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="space-y-1 sm:col-span-2">
                        <Label htmlFor={`step-${step.id}-summary`} className="text-xs">
                          {t("builder.automations.activitySummaryLabel")}
                        </Label>
                        <Input
                          id={`step-${step.id}-summary`}
                          data-testid={`automation-step-${index}-summary`}
                          className="text-xs"
                          placeholder={t("builder.automations.activitySummaryPlaceholder")}
                          value={step.summary}
                          onChange={(e) =>
                            updateStep(step.id, (prev) => ({
                              ...prev,
                              summary: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`step-${step.id}-days`} className="text-xs">
                          {t("builder.automations.dueDaysOffsetLabel")}
                        </Label>
                        <Input
                          id={`step-${step.id}-days`}
                          data-testid={`automation-step-${index}-due-days`}
                          type="number"
                          min={0}
                          max={365}
                          className="text-xs"
                          value={step.dueDaysOffset}
                          onChange={(e) =>
                            updateStep(step.id, (prev) => ({
                              ...prev,
                              dueDaysOffset: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`step-${step.id}-act-type`} className="text-xs">
                          {t("builder.automations.activityTypeNameLabel")}
                        </Label>
                        <Input
                          id={`step-${step.id}-act-type`}
                          data-testid={`automation-step-${index}-activity-type`}
                          className="font-mono text-xs"
                          placeholder={t("builder.automations.activityTypeNamePlaceholder")}
                          value={step.activityTypeName}
                          onChange={(e) =>
                            updateStep(step.id, (prev) => ({
                              ...prev,
                              activityTypeName: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <Label htmlFor={`step-${step.id}-note`} className="text-xs">
                          {t("builder.automations.activityNoteLabel")}
                        </Label>
                        <Input
                          id={`step-${step.id}-note`}
                          data-testid={`automation-step-${index}-note`}
                          className="text-xs"
                          value={step.note}
                          onChange={(e) =>
                            updateStep(step.id, (prev) => ({
                              ...prev,
                              note: e.target.value,
                            }))
                          }
                        />
                      </div>
                    </div>
                  )}

                  {step.kind === "post_chatter_note" && (
                    <div className="space-y-1">
                      <Label htmlFor={`step-${step.id}-body`} className="text-xs">
                        {t("builder.automations.chatterBodyLabel")}
                      </Label>
                      <textarea
                        id={`step-${step.id}-body`}
                        data-testid={`automation-step-${index}-body`}
                        rows={2}
                        placeholder={t("builder.automations.chatterBodyPlaceholder")}
                        value={step.body}
                        onChange={(e) =>
                          updateStep(step.id, (prev) => ({
                            ...prev,
                            body: e.target.value,
                          }))
                        }
                        className="flex w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      />
                    </div>
                  )}

                  {step.kind === "run_doc_conversion" && (
                    <div className="space-y-1">
                      <Label htmlFor={`step-${step.id}-rule`} className="text-xs">
                        {t("builder.automations.conversionRuleNameLabel")}
                      </Label>
                      <Input
                        id={`step-${step.id}-rule`}
                        data-testid={`automation-step-${index}-rule`}
                        className="font-mono text-xs"
                        placeholder={t("builder.automations.conversionRuleNamePlaceholder")}
                        value={step.ruleName}
                        onChange={(e) =>
                          updateStep(step.id, (prev) => ({
                            ...prev,
                            ruleName: e.target.value,
                          }))
                        }
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {displayError && (
            <p role="alert" className="text-xs text-destructive">
              {displayError}
            </p>
          )}

          <DialogFooter className="gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" data-testid="save-automation-btn" disabled={isSubmitting}>
              {isSubmitting
                ? t("builder.automations.saving")
                : editing
                  ? t("builder.automations.saveChanges")
                  : t("builder.automations.createAutomation")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
