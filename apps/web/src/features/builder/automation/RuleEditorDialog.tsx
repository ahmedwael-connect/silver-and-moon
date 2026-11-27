import {
  type FieldDto,
  RULE_KINDS,
  type RuleDto,
  type RuleKind,
  UI_RULE_EFFECTS,
  type UiRuleEffect,
} from "@erp/shared";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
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
import { slugifyApiName } from "@/features/builder/slugify";
import { createRule, updateRule } from "@/lib/api/rules";
import { ApiError } from "@/lib/errors";
import {
  buildRulePayload,
  buildUpdateRulePayload,
  formatOptionLabel,
  type RuleFormValues,
  validateRuleForm,
} from "./automation-helpers";
import { ExpressionInput } from "./ExpressionInput";

export interface RuleEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelId: string;
  fields: ReadonlyArray<FieldDto>;
  rule: RuleDto | null;
  onSaved: () => void;
}

function emptyRuleForm(): RuleFormValues {
  return {
    name: "",
    label: "",
    kind: "computed",
    targetField: "",
    watchField: "",
    expression: "",
    conditionExpr: "",
    message: "",
    uiEffect: "hidden",
    enabled: true,
  };
}

function ruleToFormValues(rule: RuleDto): RuleFormValues {
  return {
    name: rule.name,
    label: rule.label,
    kind: rule.kind,
    targetField: rule.targetField ?? "",
    watchField: rule.watchField ?? "",
    expression: rule.expression,
    conditionExpr: rule.conditionExpr ?? "",
    message: rule.message ?? "",
    uiEffect: rule.uiEffect ?? "hidden",
    enabled: rule.enabled,
  };
}

export function RuleEditorDialog({
  open,
  onOpenChange,
  modelId,
  fields,
  rule,
  onSaved,
}: RuleEditorDialogProps): ReactElement {
  const { t } = useTranslation();
  const isEditing = rule !== null;

  const [values, setValues] = useState<RuleFormValues>(() => emptyRuleForm());
  const [nameTouched, setNameTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValues(rule ? ruleToFormValues(rule) : emptyRuleForm());
      setNameTouched(rule !== null);
      setSubmitted(false);
      setServerError(null);
    }
  }, [open, rule]);

  const fieldChips = fields.map((f) => ({ apiName: f.apiName, label: f.label }));
  const validationErrors = submitted ? validateRuleForm(values, { isEditing }) : {};

  const handleLabelChange = (label: string): void => {
    setValues((prev) => ({
      ...prev,
      label,
      ...(nameTouched || isEditing ? {} : { name: slugifyApiName(label, "field") }),
    }));
  };

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);

    const errors = validateRuleForm(values, { isEditing });
    if (Object.keys(errors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      if (rule) {
        await updateRule(rule.id, buildUpdateRulePayload(rule.revision, values));
        toast.success(t("builder.rules.updatedToast"));
      } else {
        await createRule(buildRulePayload(modelId, values));
        toast.success(t("builder.rules.createdToast"));
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError(t("common.unexpectedError"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showTargetField =
    values.kind === "default" ||
    values.kind === "computed" ||
    values.kind === "on_change" ||
    values.kind === "ui_condition" ||
    values.kind === "validation";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
        data-testid="rule-editor-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {isEditing ? t("builder.rules.editTitle") : t("builder.rules.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.rules.dialogDesc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {serverError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {serverError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rule-label">{t("builder.rules.fields.label")}</Label>
              <Input
                id="rule-label"
                data-testid="rule-label-input"
                value={values.label}
                onChange={(e) => handleLabelChange(e.target.value)}
              />
              {validationErrors.label && (
                <p className="text-xs text-destructive">{t(validationErrors.label)}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rule-name">{t("builder.rules.fields.name")}</Label>
              <Input
                id="rule-name"
                dir="ltr"
                className="font-mono"
                data-testid="rule-name-input"
                value={values.name}
                disabled={isEditing}
                onChange={(e) => {
                  setNameTouched(true);
                  setValues((prev) => ({ ...prev, name: e.target.value }));
                }}
              />
              {validationErrors.name && (
                <p className="text-xs text-destructive">{t(validationErrors.name)}</p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rule-kind">{t("builder.rules.fields.kind")}</Label>
              <select
                id="rule-kind"
                data-testid="rule-kind-select"
                value={values.kind}
                disabled={isEditing}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, kind: e.target.value as RuleKind }))
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                {RULE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`builder.rules.kinds.${kind}`)}
                  </option>
                ))}
              </select>
            </div>

            {showTargetField && (
              <div className="space-y-1.5">
                <Label htmlFor="rule-target-field">
                  {values.kind === "validation"
                    ? t("builder.rules.fields.targetFieldOptional")
                    : t("builder.rules.fields.targetField")}
                </Label>
                <select
                  id="rule-target-field"
                  data-testid="rule-target-field-select"
                  value={values.targetField}
                  onChange={(e) => setValues((prev) => ({ ...prev, targetField: e.target.value }))}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t("builder.rules.selectFieldPlaceholder")}</option>
                  {fields.map((f) => (
                    <option key={f.id} value={f.apiName}>
                      {formatOptionLabel(f.label, f.apiName)}
                    </option>
                  ))}
                </select>
                {validationErrors.targetField && (
                  <p className="text-xs text-destructive">{t(validationErrors.targetField)}</p>
                )}
              </div>
            )}
          </div>

          {values.kind === "on_change" && (
            <div className="space-y-1.5">
              <Label htmlFor="rule-watch-field">{t("builder.rules.fields.watchField")}</Label>
              <select
                id="rule-watch-field"
                data-testid="rule-watch-field-select"
                value={values.watchField}
                onChange={(e) => setValues((prev) => ({ ...prev, watchField: e.target.value }))}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t("builder.rules.selectFieldPlaceholder")}</option>
                {fields.map((f) => (
                  <option key={f.id} value={f.apiName}>
                    {formatOptionLabel(f.label, f.apiName)}
                  </option>
                ))}
              </select>
              {validationErrors.watchField && (
                <p className="text-xs text-destructive">{t(validationErrors.watchField)}</p>
              )}
            </div>
          )}

          {values.kind === "ui_condition" && (
            <div className="space-y-1.5">
              <Label htmlFor="rule-ui-effect">{t("builder.rules.fields.uiEffect")}</Label>
              <select
                id="rule-ui-effect"
                data-testid="rule-ui-effect-select"
                value={values.uiEffect}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, uiEffect: e.target.value as UiRuleEffect }))
                }
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {UI_RULE_EFFECTS.map((effect) => (
                  <option key={effect} value={effect}>
                    {t(`builder.rules.uiEffects.${effect}`)}
                  </option>
                ))}
              </select>
              {validationErrors.uiEffect && (
                <p className="text-xs text-destructive">{t(validationErrors.uiEffect)}</p>
              )}
            </div>
          )}

          {values.kind === "validation" && (
            <div className="space-y-1.5">
              <Label htmlFor="rule-message">{t("builder.rules.fields.message")}</Label>
              <Input
                id="rule-message"
                data-testid="rule-message-input"
                value={values.message}
                onChange={(e) => setValues((prev) => ({ ...prev, message: e.target.value }))}
              />
              {validationErrors.message && (
                <p className="text-xs text-destructive">{t(validationErrors.message)}</p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="rule-expression">{t("builder.rules.fields.expression")}</Label>
            <ExpressionInput
              id="rule-expression"
              dataTestId="rule-expression-input"
              value={values.expression}
              onChange={(expression) => setValues((prev) => ({ ...prev, expression }))}
              fields={fieldChips}
              placeholder={t("builder.rules.expressionPlaceholder")}
              externalError={validationErrors.expression ?? null}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rule-condition-expr">{t("builder.rules.fields.conditionExpr")}</Label>
            <ExpressionInput
              id="rule-condition-expr"
              dataTestId="rule-condition-input"
              value={values.conditionExpr}
              onChange={(conditionExpr) => setValues((prev) => ({ ...prev, conditionExpr }))}
              fields={fieldChips}
              placeholder={t("builder.rules.conditionPlaceholder")}
              allowEmpty
              externalError={validationErrors.conditionExpr ?? null}
            />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid="rule-enabled-checkbox"
              checked={values.enabled}
              onChange={(e) => setValues((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="h-4 w-4 rounded border-input"
            />
            <span>{t("builder.rules.fields.enabled")}</span>
          </label>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting} data-testid="rule-save-btn">
              {submitting ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
