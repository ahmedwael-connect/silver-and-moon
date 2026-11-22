import type { PlanStep } from "@erp/shared";
import { Undo2 } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DraftField } from "@/features/builder/draft";
import { validateBackfillValue } from "@/features/builder/edit-operations";
import { BLOCKED_REMEDIES } from "@/features/builder/remedies";

export interface BlockedRemedyPanelProps {
  step: PlanStep;
  stepIndex: number;
  draftField?: DraftField | undefined;
  fieldKey?: string | undefined;
  onBackfillChange?: ((fieldKey: string, value: unknown) => void) | undefined;
  onUndoStep?: ((fieldKey: string) => void) | undefined;
}

export function BlockedRemedyPanel({
  step,
  stepIndex,
  draftField,
  fieldKey,
  onBackfillChange,
  onUndoStep,
}: BlockedRemedyPanelProps): ReactElement {
  const { t } = useTranslation();
  const code = step.blockedCode ?? "OTHER";
  const descriptor = BLOCKED_REMEDIES[code];
  const [rawValue, setRawValue] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const resolvedKey = fieldKey ?? step.targetFieldId ?? draftField?.clientKey ?? "";
  const affectedCount = step.preflight?.affectedRows ?? 0;

  const handleBackfillInput = (nextRaw: string): void => {
    setRawValue(nextRaw);
    if (!draftField || !onBackfillChange || !resolvedKey) {
      return;
    }
    if (nextRaw.trim().length === 0) {
      setValidationError(t("form.validation.required"));
      onBackfillChange(resolvedKey, undefined);
      return;
    }
    const res = validateBackfillValue(draftField, nextRaw, t);
    if (res.ok) {
      setValidationError(null);
      onBackfillChange(resolvedKey, res.value);
    } else {
      setValidationError(res.message);
      onBackfillChange(resolvedKey, undefined);
    }
  };

  const undoTargetKey = fieldKey ?? step.targetFieldId ?? draftField?.clientKey ?? "";

  return (
    <div
      data-testid={`remedy-panel-${stepIndex}`}
      className="space-y-2.5 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="font-semibold text-destructive">{t(descriptor.titleKey)}</div>
          <p className="text-foreground">{t(descriptor.guidanceKey, { count: affectedCount })}</p>
        </div>

        {onUndoStep && undoTargetKey && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`remedy-undo-btn-${stepIndex}`}
            onClick={() => onUndoStep(undoTargetKey)}
          >
            <Undo2 className="me-1 h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.remedies.undoChange")}</span>
          </Button>
        )}
      </div>

      {descriptor.kind === "backfill" && draftField && onBackfillChange && resolvedKey && (
        <div className="space-y-1.5 pt-1">
          <Label htmlFor={`remedy-backfill-${stepIndex}`} className="text-xs font-medium">
            {t("builder.remedies.backfillInputLabel")}
          </Label>

          {draftField.type === "boolean" ? (
            <select
              id={`remedy-backfill-${stepIndex}`}
              data-testid={`remedy-backfill-input-${stepIndex}`}
              value={rawValue}
              onChange={(e) => handleBackfillInput(e.target.value)}
              className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">{t("builder.remedies.selectOptionPlaceholder")}</option>
              <option value="true">{t("builder.remedies.trueOption")}</option>
              <option value="false">{t("builder.remedies.falseOption")}</option>
            </select>
          ) : draftField.type === "select" ? (
            <select
              id={`remedy-backfill-${stepIndex}`}
              data-testid={`remedy-backfill-input-${stepIndex}`}
              value={rawValue}
              onChange={(e) => handleBackfillInput(e.target.value)}
              className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">{t("builder.remedies.selectOptionPlaceholder")}</option>
              {draftField.selectOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <Input
              id={`remedy-backfill-${stepIndex}`}
              data-testid={`remedy-backfill-input-${stepIndex}`}
              type={
                draftField.type === "date"
                  ? "date"
                  : draftField.type === "datetime"
                    ? "datetime-local"
                    : "text"
              }
              value={rawValue}
              aria-invalid={Boolean(validationError)}
              onChange={(e) => handleBackfillInput(e.target.value)}
              className="h-8 text-xs"
            />
          )}

          {validationError && (
            <p
              role="alert"
              data-testid={`remedy-backfill-error-${stepIndex}`}
              className="text-xs text-destructive"
            >
              {validationError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
