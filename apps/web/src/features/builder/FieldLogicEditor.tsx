import {
  AUTO_FILL_OVERWRITE_MODES,
  type AutoFillOverwriteMode,
  type FieldUiConditions,
  type FilterNode,
  supportsFormulaFieldType,
  validateModelFormulas,
} from "@erp/shared";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FunctionSquare,
  Link2,
  Lock,
  ShieldAlert,
  X,
} from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DraftField } from "./draft";
import { type DomainFieldOption, VisualDomainBuilder } from "./VisualDomainBuilder";

type ConditionTab = "visibleWhen" | "readonlyWhen" | "requiredWhen";

export interface FieldLogicEditorProps {
  field: DraftField;
  siblingFields: readonly DomainFieldOption[];
  onChange: (patch: Partial<DraftField>) => void;
}

export function FieldLogicEditor({
  field,
  siblingFields,
  onChange,
}: FieldLogicEditorProps): ReactElement {
  const { t } = useTranslation();
  const [activeCondition, setActiveCondition] = useState<ConditionTab>("visibleWhen");

  const canHaveFormula = supportsFormulaFieldType(field.type);
  const formulaValue = field.formula ?? "";
  const hasFormula = formulaValue.trim().length > 0;

  const usableSiblings = useMemo(
    () =>
      siblingFields.filter(
        (s) =>
          s.apiName.trim().length > 0 &&
          s.apiName !== field.apiName &&
          s.type !== "one_to_many" &&
          s.type !== "many_to_many",
      ),
    [siblingFields, field.apiName],
  );

  const o2mSiblings = useMemo(
    () =>
      siblingFields.filter(
        (s) =>
          s.apiName.trim().length > 0 && s.apiName !== field.apiName && s.type === "one_to_many",
      ),
    [siblingFields, field.apiName],
  );

  const m2oSiblings = useMemo(
    () =>
      siblingFields.filter(
        (s) =>
          s.apiName.trim().length > 0 && s.apiName !== field.apiName && s.type === "many_to_one",
      ),
    [siblingFields, field.apiName],
  );

  const isScalarField =
    field.type !== "many_to_one" &&
    field.type !== "one_to_many" &&
    field.type !== "many_to_many" &&
    field.type !== "image" &&
    field.type !== "file";

  const relatedMode: "none" | "related" | "autoFill" = field.related
    ? "related"
    : field.autoFill
      ? "autoFill"
      : "none";

  const activeViaField =
    relatedMode === "related"
      ? (field.related?.viaField ?? "")
      : relatedMode === "autoFill"
        ? (field.autoFill?.viaField ?? "")
        : "";
  const activeTargetField =
    relatedMode === "related"
      ? (field.related?.targetField ?? "")
      : relatedMode === "autoFill"
        ? (field.autoFill?.targetField ?? "")
        : "";
  const activeOverwrite: AutoFillOverwriteMode = field.autoFill?.overwrite ?? "if_empty";

  const handleRelatedModeChange = (nextMode: "none" | "related" | "autoFill"): void => {
    const defaultVia = m2oSiblings[0]?.apiName ?? "";
    if (nextMode === "none") {
      onChange({ related: null, autoFill: null });
    } else if (nextMode === "related") {
      onChange({
        autoFill: null,
        related: {
          viaField: activeViaField || defaultVia,
          targetField: activeTargetField,
        },
      });
    } else {
      onChange({
        related: null,
        autoFill: {
          viaField: activeViaField || defaultVia,
          targetField: activeTargetField,
          overwrite: activeOverwrite,
        },
      });
    }
  };

  const formulaValidation = useMemo(() => {
    if (!canHaveFormula || !hasFormula) {
      return null;
    }
    const modelFields = [
      ...siblingFields
        .filter((s) => s.apiName.trim().length > 0 && s.apiName !== field.apiName)
        .map((s) => ({
          apiName: s.apiName,
          type: s.type,
          ...(s.config ? { config: s.config } : {}),
        })),
      {
        apiName: field.apiName.trim() || "__draft_field__",
        type: field.type,
        config: { formula: formulaValue },
      },
    ];
    return validateModelFormulas(modelFields);
  }, [canHaveFormula, hasFormula, siblingFields, field.apiName, field.type, formulaValue]);

  const currentFieldName = field.apiName.trim() || "__draft_field__";
  const fieldIssues = useMemo(() => {
    if (!formulaValidation) return [];
    return formulaValidation.issues.filter(
      (issue) => issue.fieldApiName === currentFieldName || issue.code === "CYCLE",
    );
  }, [formulaValidation, currentFieldName]);

  const insertToken = (token: string): void => {
    const next = formulaValue.length === 0 ? token : `${formulaValue} ${token}`;
    onChange({ formula: next });
  };

  const quickExamples = useMemo(() => {
    if (field.type === "text") {
      return [t("builder.fieldLogic.exampleConcat")];
    }
    if (field.type === "boolean") {
      return [t("builder.fieldLogic.examplePositive")];
    }
    return [t("builder.fieldLogic.exampleMultiply"), t("builder.fieldLogic.exampleRound")];
  }, [field.type, t]);

  const uiConditions: FieldUiConditions = field.uiConditions ?? {};

  const handleConditionChange = (tab: ConditionTab, next: FilterNode | null): void => {
    const visibleWhen = tab === "visibleWhen" ? next : uiConditions.visibleWhen;
    const readonlyWhen = tab === "readonlyWhen" ? next : uiConditions.readonlyWhen;
    const requiredWhen = tab === "requiredWhen" ? next : uiConditions.requiredWhen;
    const hasAny = Boolean(visibleWhen || readonlyWhen || requiredWhen);
    if (!hasAny) {
      onChange({ uiConditions: null });
      return;
    }
    onChange({
      uiConditions: {
        ...(visibleWhen ? { visibleWhen } : {}),
        ...(readonlyWhen ? { readonlyWhen } : {}),
        ...(requiredWhen ? { requiredWhen } : {}),
      },
    });
  };

  const tabs: ReadonlyArray<{ key: ConditionTab; label: string; icon: ReactElement }> = [
    {
      key: "visibleWhen",
      label: t("builder.fieldLogic.visibleWhen"),
      icon: <Eye className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      key: "readonlyWhen",
      label: t("builder.fieldLogic.readonlyWhen"),
      icon: <Lock className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      key: "requiredWhen",
      label: t("builder.fieldLogic.requiredWhen"),
      icon: <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <div data-testid="field-logic-editor" className="space-y-4 rounded-md border border-border p-3">
      <div className="space-y-0.5">
        <div className="text-sm font-medium">{t("builder.fieldLogic.title")}</div>
        <p className="text-xs text-muted-foreground">{t("builder.fieldLogic.hint")}</p>
      </div>

      {canHaveFormula && (
        <div className="space-y-2 rounded-md border border-border/70 bg-muted/20 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label
              htmlFor="field-logic-formula"
              className="flex items-center gap-1.5 text-xs font-medium"
            >
              <FunctionSquare className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>{t("builder.fieldLogic.formulaTitle")}</span>
            </Label>
            {hasFormula && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="field-logic-formula-clear"
                onClick={() => onChange({ formula: undefined })}
                className="h-6 gap-1 px-2 text-xs text-muted-foreground"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                <span>{t("builder.fieldLogic.formulaClear")}</span>
              </Button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">{t("builder.fieldLogic.formulaHint")}</p>

          <textarea
            id="field-logic-formula"
            data-testid="field-logic-formula-input"
            rows={2}
            value={formulaValue}
            placeholder={t("builder.fieldLogic.formulaPlaceholder")}
            onChange={(e) => {
              const val = e.target.value;
              onChange({ formula: val.length > 0 ? val : undefined });
            }}
            aria-invalid={fieldIssues.length > 0}
            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />

          {usableSiblings.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("builder.fieldLogic.insertFieldLabel")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {usableSiblings.map((sibling) => (
                  <button
                    key={sibling.apiName}
                    type="button"
                    data-testid={`formula-pill-${sibling.apiName}`}
                    onClick={() => insertToken(sibling.apiName)}
                    className="rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-foreground transition-colors hover:border-primary hover:bg-primary/5"
                  >
                    {sibling.apiName}
                  </button>
                ))}
              </div>
            </div>
          )}

          {o2mSiblings.length > 0 && (
            <div className="space-y-1" data-testid="field-logic-rollup-chips">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("builder.fieldLogic.rollupChipsLabel")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {o2mSiblings.flatMap((o2m) => {
                  const sumExpr = `sumLines(${o2m.apiName}, subtotal)`;
                  const countExpr = `countLines(${o2m.apiName})`;
                  const avgExpr = `avgLines(${o2m.apiName}, subtotal)`;
                  return [
                    <button
                      key={`sum-${o2m.apiName}`}
                      type="button"
                      data-testid={`rollup-chip-sum-${o2m.apiName}`}
                      onClick={() => insertToken(sumExpr)}
                      className="rounded-full border border-primary/40 bg-primary/5 px-2 py-0.5 font-mono text-[11px] text-primary transition-colors hover:bg-primary/10"
                    >
                      {sumExpr}
                    </button>,
                    <button
                      key={`count-${o2m.apiName}`}
                      type="button"
                      data-testid={`rollup-chip-count-${o2m.apiName}`}
                      onClick={() => insertToken(countExpr)}
                      className="rounded-full border border-primary/40 bg-primary/5 px-2 py-0.5 font-mono text-[11px] text-primary transition-colors hover:bg-primary/10"
                    >
                      {countExpr}
                    </button>,
                    <button
                      key={`avg-${o2m.apiName}`}
                      type="button"
                      data-testid={`rollup-chip-avg-${o2m.apiName}`}
                      onClick={() => insertToken(avgExpr)}
                      className="rounded-full border border-primary/40 bg-primary/5 px-2 py-0.5 font-mono text-[11px] text-primary transition-colors hover:bg-primary/10"
                    >
                      {avgExpr}
                    </button>,
                  ];
                })}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <div className="text-[11px] font-medium text-muted-foreground">
              {t("builder.fieldLogic.quickExamplesLabel")}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickExamples.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => onChange({ formula: example })}
                  className="rounded border border-dashed border-border bg-background/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>

          {hasFormula && fieldIssues.length === 0 && (
            <div
              data-testid="field-logic-formula-valid"
              className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("builder.fieldLogic.formulaValid")}</span>
            </div>
          )}

          {fieldIssues.length > 0 && (
            <div
              role="alert"
              data-testid="field-logic-formula-errors"
              className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
            >
              {fieldIssues.map((issue, idx) => (
                <div key={`${issue.code}-${idx}`} className="flex items-start gap-1.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{issue.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isScalarField && m2oSiblings.length > 0 && (
        <div
          data-testid="field-related-autofill-editor"
          className="space-y-2.5 rounded-md border border-border/70 bg-muted/20 p-2.5"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <Link2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>{t("builder.relatedFields.title")}</span>
          </div>
          <p className="text-[11px] text-muted-foreground">{t("builder.relatedFields.hint")}</p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="field-related-mode" className="text-xs">
                {t("builder.relatedFields.modeLabel")}
              </Label>
              <select
                id="field-related-mode"
                data-testid="field-related-mode-select"
                value={relatedMode}
                onChange={(e) =>
                  handleRelatedModeChange(e.target.value as "none" | "related" | "autoFill")
                }
                className="flex h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="none">{t("builder.relatedFields.modes.none")}</option>
                <option value="related">{t("builder.relatedFields.modes.related")}</option>
                <option value="autoFill">{t("builder.relatedFields.modes.autoFill")}</option>
              </select>
            </div>

            {relatedMode !== "none" && (
              <div className="space-y-1">
                <Label htmlFor="field-related-via" className="text-xs">
                  {t("builder.relatedFields.viaFieldLabel")}
                </Label>
                <select
                  id="field-related-via"
                  data-testid="field-related-via-select"
                  value={activeViaField}
                  onChange={(e) => {
                    const viaField = e.target.value;
                    if (relatedMode === "related") {
                      onChange({ related: { viaField, targetField: activeTargetField } });
                    } else {
                      onChange({
                        autoFill: {
                          viaField,
                          targetField: activeTargetField,
                          overwrite: activeOverwrite,
                        },
                      });
                    }
                  }}
                  className="flex h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {m2oSiblings.map((rel) => {
                    const optionLabel = `${rel.label} (${rel.apiName})`;
                    return (
                      <option key={rel.apiName} value={rel.apiName}>
                        {optionLabel}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
          </div>

          {relatedMode !== "none" && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="field-related-target" className="text-xs">
                  {t("builder.relatedFields.targetFieldLabel")}
                </Label>
                <Input
                  id="field-related-target"
                  data-testid="field-related-target-input"
                  value={activeTargetField}
                  placeholder={t("builder.relatedFields.targetFieldPlaceholder")}
                  className="h-8 font-mono text-xs"
                  onChange={(e) => {
                    const targetField = e.target.value;
                    if (relatedMode === "related") {
                      onChange({ related: { viaField: activeViaField, targetField } });
                    } else {
                      onChange({
                        autoFill: {
                          viaField: activeViaField,
                          targetField,
                          overwrite: activeOverwrite,
                        },
                      });
                    }
                  }}
                />
              </div>

              {relatedMode === "autoFill" && (
                <div className="space-y-1">
                  <Label htmlFor="field-autofill-overwrite" className="text-xs">
                    {t("builder.relatedFields.overwriteLabel")}
                  </Label>
                  <select
                    id="field-autofill-overwrite"
                    data-testid="field-autofill-overwrite-select"
                    value={activeOverwrite}
                    onChange={(e) => {
                      const overwrite = e.target.value as AutoFillOverwriteMode;
                      onChange({
                        autoFill: {
                          viaField: activeViaField,
                          targetField: activeTargetField,
                          overwrite,
                        },
                      });
                    }}
                    className="flex h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {AUTO_FILL_OVERWRITE_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {t(`builder.relatedFields.overwriteModes.${mode}`)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="space-y-2.5">
        <div className="space-y-0.5">
          <div className="text-xs font-medium">{t("builder.fieldLogic.conditionsTitle")}</div>
          <p className="text-[11px] text-muted-foreground">
            {t("builder.fieldLogic.conditionsHint")}
          </p>
        </div>

        <div role="tablist" className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1">
          {tabs.map((tab) => {
            const isActive = activeCondition === tab.key;
            const hasRule = Boolean(uiConditions[tab.key]);
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`condition-tab-${tab.key}`}
                onClick={() => setActiveCondition(tab.key)}
                className={`flex items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                  isActive
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.icon}
                <span className="truncate">{tab.label}</span>
                {hasRule && (
                  <Badge variant="secondary" className="ms-0.5 h-4 px-1 text-[9px]">
                    {t("builder.fieldLogic.activeRuleBadge")}
                  </Badge>
                )}
              </button>
            );
          })}
        </div>

        <div className="rounded-md border border-border/70 bg-background p-2">
          <VisualDomainBuilder
            fields={usableSiblings}
            domain={uiConditions[activeCondition] ?? null}
            onChange={(next) => handleConditionChange(activeCondition, next)}
            testIdPrefix={`ui-condition-${activeCondition}`}
          />
        </div>
      </div>
    </div>
  );
}
