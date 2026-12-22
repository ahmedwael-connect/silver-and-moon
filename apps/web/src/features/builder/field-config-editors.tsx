import {
  type FieldDisplayStyle,
  type FieldFontSize,
  type FieldHeight,
  type FieldType,
  type FieldWidget,
  type FieldWidth,
  type FilterLeaf,
  type FilterNode,
  type FilterOperator,
  type ModelScope,
  type OverviewAppDto,
  SELECT_OPTION_COLORS,
  type SelectOptionColor,
  type SequenceDto,
  WIDGETS_BY_FIELD_TYPE,
} from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatOptionLabel } from "@/features/builder/automation/automation-helpers";
import type { DraftField } from "@/features/builder/draft";
import { fetchModelDetail } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export interface FieldConfigEditorProps {
  field: DraftField;
  modelScope: ModelScope;
  overviewApps: OverviewAppDto[];
  currentModelId?: string;
  errors: Record<string, string>;
  onChange: (patch: Partial<DraftField>) => void;
  lockedSelectValues?: Set<string>;
}

function DecimalConfigEditor({ field, errors, onChange }: FieldConfigEditorProps): ReactElement {
  const { t } = useTranslation();
  const safeScale =
    Number.isInteger(field.decimalScale) && field.decimalScale >= 0
      ? Math.min(field.decimalScale, 12)
      : 2;
  const example = `123.${"0".repeat(safeScale)}`;

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="field-decimal-precision">
            {t("builder.fieldEditor.decimal.precision")}
          </Label>
          <Input
            id="field-decimal-precision"
            type="text"
            inputMode="numeric"
            value={String(field.decimalPrecision)}
            aria-invalid={Boolean(errors.precision)}
            aria-describedby={errors.precision ? "field-decimal-precision-err" : undefined}
            onChange={(e) => {
              const num = Number(e.target.value.trim());
              onChange({ decimalPrecision: Number.isNaN(num) ? 0 : num });
            }}
          />
          {errors.precision && (
            <p id="field-decimal-precision-err" role="alert" className="text-xs text-destructive">
              {errors.precision}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="field-decimal-scale">{t("builder.fieldEditor.decimal.scale")}</Label>
          <Input
            id="field-decimal-scale"
            type="text"
            inputMode="numeric"
            value={String(field.decimalScale)}
            aria-invalid={Boolean(errors.scale)}
            aria-describedby={errors.scale ? "field-decimal-scale-err" : undefined}
            onChange={(e) => {
              const num = Number(e.target.value.trim());
              onChange({ decimalScale: Number.isNaN(num) ? -1 : num });
            }}
          />
          {errors.scale && (
            <p id="field-decimal-scale-err" role="alert" className="text-xs text-destructive">
              {errors.scale}
            </p>
          )}
        </div>
      </div>

      <p className="font-mono text-xs text-muted-foreground">
        {t("builder.fieldEditor.decimal.example", { example })}
      </p>

      {field.widget === "currency" && (
        <div className="space-y-1.5">
          <Label htmlFor="field-currency-code">
            {t("builder.fieldEditor.decimal.currencyCode")}
          </Label>
          <Input
            id="field-currency-code"
            type="text"
            maxLength={3}
            placeholder="USD"
            value={field.currencyCode ?? ""}
            onChange={(e) =>
              onChange({ currencyCode: e.target.value.toUpperCase().slice(0, 3) || undefined })
            }
            className="w-28 font-mono uppercase"
          />
        </div>
      )}
    </div>
  );
}

function SelectConfigEditor({
  field,
  errors,
  onChange,
  lockedSelectValues,
}: FieldConfigEditorProps): ReactElement {
  const { t } = useTranslation();

  const updateOption = (index: number, key: "value" | "label", value: string): void => {
    const next = field.selectOptions.map((opt, idx) =>
      idx === index ? { ...opt, [key]: value } : opt,
    );
    onChange({ selectOptions: next });
  };

  const updateOptionColor = (index: number, color: SelectOptionColor | ""): void => {
    const next = field.selectOptions.map((opt, idx) => {
      if (idx !== index) return opt;
      if (color === "") {
        return { value: opt.value, label: opt.label };
      }
      return { ...opt, color };
    });
    onChange({ selectOptions: next });
  };

  const moveOption = (index: number, delta: -1 | 1): void => {
    const target = index + delta;
    if (target < 0 || target >= field.selectOptions.length) {
      return;
    }
    const next = [...field.selectOptions];
    const [item] = next.splice(index, 1);
    if (item) {
      next.splice(target, 0, item);
    }
    onChange({ selectOptions: next });
  };

  const removeOption = (index: number): void => {
    onChange({ selectOptions: field.selectOptions.filter((_, idx) => idx !== index) });
  };

  const addOption = (): void => {
    onChange({ selectOptions: [...field.selectOptions, { value: "", label: "" }] });
  };

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{t("builder.fieldEditor.select.optionsLabel")}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="select-add-option-btn"
          onClick={addOption}
        >
          <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("builder.fieldEditor.select.addOption")}</span>
        </Button>
      </div>

      <div className="space-y-2">
        {field.selectOptions.map((opt, idx) => {
          const isLocked = lockedSelectValues?.has(opt.value) ?? false;
          return (
            <div
              key={idx}
              data-testid={`select-option-row-${idx}`}
              className="flex flex-wrap items-center gap-2"
            >
              <Input
                value={opt.value}
                disabled={isLocked}
                placeholder={t("builder.fieldEditor.select.valuePlaceholder")}
                aria-label={`${t("builder.fieldEditor.select.valuePlaceholder")} ${idx + 1}`}
                data-testid={`select-option-value-${idx}`}
                className="min-w-[120px] flex-1 font-mono"
                onChange={(e) => updateOption(idx, "value", e.target.value)}
              />
              <Input
                value={opt.label}
                placeholder={t("builder.fieldEditor.select.labelPlaceholder")}
                aria-label={`${t("builder.fieldEditor.select.labelPlaceholder")} ${idx + 1}`}
                data-testid={`select-option-label-${idx}`}
                className="min-w-[120px] flex-1"
                onChange={(e) => updateOption(idx, "label", e.target.value)}
              />
              <select
                value={opt.color ?? ""}
                aria-label={t("builder.fieldEditor.select.colorLabel")}
                data-testid={`select-option-color-${idx}`}
                onChange={(e) => updateOptionColor(idx, e.target.value as SelectOptionColor | "")}
                className="h-9 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">{t("builder.fieldEditor.select.colors.none")}</option>
                {SELECT_OPTION_COLORS.map((c) => (
                  <option key={c} value={c}>
                    {t(`builder.fieldEditor.select.colors.${c}`)}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={idx === 0}
                aria-label={`${t("builder.wizard.moveUp")} ${idx + 1}`}
                data-testid={`select-option-up-${idx}`}
                onClick={() => moveOption(idx, -1)}
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={idx === field.selectOptions.length - 1}
                aria-label={`${t("builder.wizard.moveDown")} ${idx + 1}`}
                data-testid={`select-option-down-${idx}`}
                onClick={() => moveOption(idx, 1)}
              >
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isLocked}
                aria-label={`${t("builder.wizard.removeField")} ${idx + 1}`}
                data-testid={`select-option-remove-${idx}`}
                onClick={() => removeOption(idx)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          );
        })}
      </div>

      {lockedSelectValues && lockedSelectValues.size > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="select-locked-note">
          {t("builder.fieldEditor.selectOptionValueLocked")}
        </p>
      )}

      {errors.options && (
        <p role="alert" data-testid="field-options-error" className="text-xs text-destructive">
          {errors.options}
        </p>
      )}
    </div>
  );
}

function extractAndLeaves(domain: FilterNode | null | undefined): {
  leaves: FilterLeaf[];
  isComplex: boolean;
} {
  if (!domain) return { leaves: [], isComplex: false };
  if ("field" in domain) return { leaves: [domain], isComplex: false };
  if ("and" in domain) {
    const leaves: FilterLeaf[] = [];
    for (const child of domain.and) {
      if ("field" in child) {
        leaves.push(child);
      } else {
        return { leaves: [], isComplex: true };
      }
    }
    return { leaves, isComplex: false };
  }
  return { leaves: [], isComplex: true };
}

function buildDomainFromLeaves(leaves: readonly FilterLeaf[]): FilterNode | null {
  if (leaves.length === 0) return null;
  if (leaves.length === 1 && leaves[0]) return leaves[0];
  return { and: [...leaves] };
}

const DOMAIN_OPERATORS: readonly FilterOperator[] = [
  "eq",
  "ne",
  "contains",
  "lt",
  "lte",
  "gt",
  "gte",
  "isnull",
];

function parseDomainLeafValue(raw: string, fieldType: string | undefined): unknown {
  if (fieldType === "boolean") {
    return raw === "true";
  }
  if (fieldType === "number") {
    const trimmed = raw.trim();
    if (trimmed === "") return "";
    const n = Number(trimmed);
    return Number.isSafeInteger(n) ? n : raw;
  }
  return raw;
}

function RelationDomainEditor({
  targetModelId,
  currentModelId,
  domain,
  onChange,
}: {
  targetModelId: string;
  currentModelId?: string;
  domain?: FilterNode | null;
  onChange: (next: FilterNode | null) => void;
}): ReactElement | null {
  const { t } = useTranslation();
  const resolvedId = targetModelId === "self" ? (currentModelId ?? "") : targetModelId;

  const targetModelQuery = useQuery({
    queryKey: queryKeys.meta.model(resolvedId),
    queryFn: ({ signal }) => fetchModelDetail(resolvedId, signal),
    enabled: resolvedId.length > 0,
    staleTime: 10_000,
  });

  const targetFields = (targetModelQuery.data?.fields ?? []).filter(
    (f) => f.type !== "one_to_many" && f.type !== "many_to_many",
  );
  const { leaves, isComplex } = extractAndLeaves(domain);

  if (!resolvedId) {
    return null;
  }

  const handleAdd = (): void => {
    const firstField = targetFields[0]?.apiName ?? "";
    if (!firstField) return;
    onChange(buildDomainFromLeaves([...leaves, { field: firstField, op: "eq", value: "" }]));
  };

  const handleUpdate = (idx: number, patch: Partial<FilterLeaf>): void => {
    const next = leaves.map((leaf, i) => (i === idx ? { ...leaf, ...patch } : leaf));
    onChange(buildDomainFromLeaves(next));
  };

  const handleRemove = (idx: number): void => {
    const next = leaves.filter((_, i) => i !== idx);
    onChange(buildDomainFromLeaves(next));
  };

  return (
    <div className="space-y-2 border-t border-border pt-2.5" data-testid="relation-domain-editor">
      <div className="flex items-center justify-between gap-2">
        <Label>{t("builder.fieldEditor.relation.domainLabel")}</Label>
        {!isComplex && targetFields.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="relation-domain-add-btn"
            onClick={handleAdd}
            className="h-7 gap-1 px-2 text-xs"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("builder.fieldEditor.relation.addDomainCondition")}</span>
          </Button>
        )}
      </div>

      {isComplex ? (
        <div className="flex items-center justify-between rounded-md border border-border bg-background px-2.5 py-1.5 text-xs">
          <span className="text-muted-foreground">
            {t("builder.fieldEditor.relation.complexDomainNotice")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange(null)}
            data-testid="relation-domain-clear-btn"
            className="h-6 px-2 text-xs text-destructive"
          >
            {t("builder.fieldEditor.relation.clearDomain")}
          </Button>
        </div>
      ) : leaves.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("builder.fieldEditor.relation.domainEmpty")}
        </p>
      ) : (
        <div className="space-y-1.5">
          {leaves.map((leaf, idx) => {
            const targetField = targetFields.find((f) => f.apiName === leaf.field);
            return (
              <div
                key={`${idx}-${leaf.field}`}
                className="flex flex-wrap items-center gap-1.5"
                data-testid={`relation-domain-row-${idx}`}
              >
                <select
                  aria-label={t("builder.fieldEditor.relation.domainFieldLabel")}
                  data-testid={`relation-domain-field-${idx}`}
                  value={leaf.field}
                  onChange={(e) => handleUpdate(idx, { field: e.target.value })}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {targetFields.map((f) => (
                    <option key={f.apiName} value={f.apiName}>
                      {f.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label={t("builder.fieldEditor.relation.domainOpLabel")}
                  data-testid={`relation-domain-op-${idx}`}
                  value={leaf.op}
                  onChange={(e) => {
                    const nextOp = e.target.value as FilterOperator;
                    handleUpdate(idx, {
                      op: nextOp,
                      value: nextOp === "isnull" ? true : (leaf.value ?? ""),
                    });
                  }}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {DOMAIN_OPERATORS.map((op) => (
                    <option key={op} value={op}>
                      {t(`list.operators.${op}`, { defaultValue: op })}
                    </option>
                  ))}
                </select>

                {leaf.op === "isnull" ? (
                  <select
                    aria-label={t("builder.fieldEditor.relation.domainValueLabel")}
                    data-testid={`relation-domain-value-${idx}`}
                    value={leaf.value === false ? "false" : "true"}
                    onChange={(e) => handleUpdate(idx, { value: e.target.value === "true" })}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="true">{t("builder.fieldEditor.relation.isEmptyTrue")}</option>
                    <option value="false">{t("builder.fieldEditor.relation.isEmptyFalse")}</option>
                  </select>
                ) : targetField?.type === "boolean" ? (
                  <select
                    aria-label={t("builder.fieldEditor.relation.domainValueLabel")}
                    data-testid={`relation-domain-value-${idx}`}
                    value={leaf.value === true ? "true" : "false"}
                    onChange={(e) => handleUpdate(idx, { value: e.target.value === "true" })}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="true">{t("common.yes")}</option>
                    <option value="false">{t("common.no")}</option>
                  </select>
                ) : (
                  <Input
                    type="text"
                    aria-label={t("builder.fieldEditor.relation.domainValueLabel")}
                    data-testid={`relation-domain-value-${idx}`}
                    value={
                      leaf.value === undefined || leaf.value === null ? "" : String(leaf.value)
                    }
                    onChange={(e) =>
                      handleUpdate(idx, {
                        value: parseDomainLeafValue(e.target.value, targetField?.type),
                      })
                    }
                    className="h-8 w-36 text-xs"
                  />
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  data-testid={`relation-domain-remove-${idx}`}
                  aria-label={t("builder.fieldEditor.relation.removeDomainCondition")}
                  onClick={() => handleRemove(idx)}
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RelationConfigEditor({
  field,
  modelScope,
  overviewApps,
  currentModelId,
  errors,
  onChange,
}: FieldConfigEditorProps): ReactElement {
  const { t } = useTranslation();

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <div className="space-y-1.5">
        <Label htmlFor="field-relation-target">
          {t("builder.fieldEditor.relation.targetLabel")}
        </Label>
        <select
          id="field-relation-target"
          value={field.targetModelId}
          aria-invalid={Boolean(errors.targetModelId)}
          aria-describedby={errors.targetModelId ? "field-relation-target-err" : undefined}
          onChange={(e) => onChange({ targetModelId: e.target.value })}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">{t("builder.fieldEditor.relation.selectTarget")}</option>
          <option value="self">{t("builder.fieldEditor.relation.selfOption")}</option>
          {overviewApps.map((app) =>
            app.models.length === 0 ? null : (
              <optgroup key={app.id} label={app.label}>
                {app.models.map((m) => {
                  const disabled = modelScope === "shared" && m.scope === "company";
                  return (
                    <option key={m.id} value={m.id} disabled={disabled}>
                      {disabled
                        ? t("builder.fieldEditor.relation.disabledSharedTarget", { label: m.label })
                        : m.label}
                    </option>
                  );
                })}
              </optgroup>
            ),
          )}
        </select>
        {errors.targetModelId && (
          <p
            id="field-relation-target-err"
            role="alert"
            data-testid="field-relation-target-err"
            className="text-xs text-destructive"
          >
            {errors.targetModelId}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="field-relation-on-delete">
          {t("builder.fieldEditor.relation.onDeleteLabel")}
        </Label>
        <select
          id="field-relation-on-delete"
          value={field.onDelete}
          aria-invalid={Boolean(errors.onDelete)}
          aria-describedby={errors.onDelete ? "field-relation-on-delete-err" : undefined}
          onChange={(e) =>
            onChange({
              onDelete:
                e.target.value === "set_null"
                  ? "set_null"
                  : e.target.value === "cascade"
                    ? "cascade"
                    : "restrict",
            })
          }
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="restrict">{t("builder.fieldEditor.relation.onDeleteRestrict")}</option>
          <option value="set_null" disabled={field.required}>
            {t("builder.fieldEditor.relation.onDeleteSetNull")}
          </option>
          <option value="cascade">{t("builder.fieldEditor.relation.onDeleteCascade")}</option>
        </select>
        {field.required && (
          <p className="text-xs text-muted-foreground">
            {t("builder.fieldEditor.relation.setNullRequiredNote")}
          </p>
        )}
        {errors.onDelete && (
          <p
            id="field-relation-on-delete-err"
            role="alert"
            data-testid="field-relation-on-delete-err"
            className="text-xs text-destructive"
          >
            {errors.onDelete}
          </p>
        )}
      </div>

      <RelationDomainEditor
        targetModelId={field.targetModelId}
        currentModelId={currentModelId}
        domain={field.domain}
        onChange={(domain) => onChange({ domain })}
      />
    </div>
  );
}

function OneToManyConfigEditor({
  field,
  modelScope,
  overviewApps,
  currentModelId,
  errors,
  onChange,
}: FieldConfigEditorProps): ReactElement {
  const { t } = useTranslation();

  const targetModelQuery = useQuery({
    queryKey: queryKeys.meta.model(field.targetModelId),
    queryFn: ({ signal }) => fetchModelDetail(field.targetModelId, signal),
    enabled: field.targetModelId.length > 0 && field.targetModelId !== "self",
    staleTime: 10_000,
  });

  const targetFields = targetModelQuery.data?.fields ?? [];
  const inverseCandidates = targetFields.filter(
    (f) =>
      f.type === "many_to_one" &&
      (!currentModelId ||
        (f.config as { targetModelId?: string }).targetModelId === currentModelId),
  );
  const eligibleColumns = targetFields.filter(
    (f) => f.id !== field.inverseFieldId && f.type !== "one_to_many" && f.type !== "many_to_many",
  );
  const summableCandidates = eligibleColumns.filter(
    (f) => f.type === "number" || f.type === "decimal",
  );

  const selectedColumns = field.columns ?? [];
  const selectedSumColumns = field.sumColumns ?? [];

  const toggleItem = (arr: string[], item: string): string[] =>
    arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <div className="space-y-1.5">
        <Label htmlFor="field-o2m-target">{t("builder.fieldEditor.relation.targetLabel")}</Label>
        <select
          id="field-o2m-target"
          value={field.targetModelId}
          aria-invalid={Boolean(errors.targetModelId)}
          onChange={(e) =>
            onChange({
              targetModelId: e.target.value,
              inverseFieldId: "",
              columns: [],
              sumColumns: [],
            })
          }
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">{t("builder.fieldEditor.relation.selectTarget")}</option>
          {overviewApps.map((app) =>
            app.models.length === 0 ? null : (
              <optgroup key={app.id} label={app.label}>
                {app.models.map((m) => {
                  const disabled = modelScope === "shared" && m.scope === "company";
                  return (
                    <option key={m.id} value={m.id} disabled={disabled}>
                      {disabled
                        ? t("builder.fieldEditor.relation.disabledSharedTarget", { label: m.label })
                        : m.label}
                    </option>
                  );
                })}
              </optgroup>
            ),
          )}
        </select>
        {errors.targetModelId && (
          <p role="alert" className="text-xs text-destructive">
            {errors.targetModelId}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="field-o2m-inverse">
          {t("builder.fieldEditor.relation.inverseFieldLabel")}
        </Label>
        <select
          id="field-o2m-inverse"
          value={field.inverseFieldId ?? ""}
          aria-invalid={Boolean(errors.inverseFieldId)}
          disabled={!field.targetModelId || targetModelQuery.isLoading}
          onChange={(e) => onChange({ inverseFieldId: e.target.value })}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">{t("builder.fieldEditor.relation.selectInverseField")}</option>
          {inverseCandidates.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        {errors.inverseFieldId && (
          <p role="alert" className="text-xs text-destructive">
            {errors.inverseFieldId}
          </p>
        )}
        {field.targetModelId && !targetModelQuery.isLoading && inverseCandidates.length === 0 && (
          <p
            className="text-xs text-amber-700 dark:text-amber-400"
            data-testid="o2m-no-inverse-candidates"
          >
            {t("builder.fieldEditor.relation.noInverseFieldCandidates")}
          </p>
        )}
      </div>

      {eligibleColumns.length > 0 && (
        <div className="space-y-1.5">
          <Label>{t("builder.fieldEditor.relation.visibleColumnsLabel")}</Label>
          <div className="flex flex-wrap gap-3">
            {eligibleColumns.map((col) => (
              <label key={col.apiName} className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  data-testid={`o2m-col-${col.apiName}`}
                  checked={selectedColumns.includes(col.apiName)}
                  onChange={() => onChange({ columns: toggleItem(selectedColumns, col.apiName) })}
                  className="h-3.5 w-3.5 rounded border-input"
                />
                <span>{col.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {summableCandidates.length > 0 && (
        <div className="space-y-1.5">
          <Label>{t("builder.fieldEditor.relation.sumColumnsLabel")}</Label>
          <div className="flex flex-wrap gap-3">
            {summableCandidates.map((col) => (
              <label key={col.apiName} className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  data-testid={`o2m-sum-col-${col.apiName}`}
                  checked={selectedSumColumns.includes(col.apiName)}
                  onChange={() =>
                    onChange({ sumColumns: toggleItem(selectedSumColumns, col.apiName) })
                  }
                  className="h-3.5 w-3.5 rounded border-input"
                />
                <span>{col.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2 border-t border-border pt-2.5">
        <Label>{t("builder.fieldEditor.relation.o2mBehaviorLabel")}</Label>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              data-testid="o2m-allow-link-existing"
              checked={field.allowLinkExisting !== false}
              onChange={(e) => onChange({ allowLinkExisting: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-input"
            />
            <span>{t("builder.fieldEditor.relation.allowLinkExisting")}</span>
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              data-testid="o2m-allow-create-new"
              checked={field.allowCreateNew !== false}
              onChange={(e) => onChange({ allowCreateNew: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-input"
            />
            <span>{t("builder.fieldEditor.relation.allowCreateNew")}</span>
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              data-testid="o2m-allow-reassign"
              checked={field.allowReassign === true}
              onChange={(e) => onChange({ allowReassign: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-input"
            />
            <span>{t("builder.fieldEditor.relation.allowReassign")}</span>
          </label>
        </div>
      </div>

      <RelationDomainEditor
        targetModelId={field.targetModelId}
        currentModelId={currentModelId}
        domain={field.domain}
        onChange={(domain) => onChange({ domain })}
      />
    </div>
  );
}

function ManyToManyConfigEditor({
  field,
  modelScope,
  overviewApps,
  currentModelId,
  errors,
  onChange,
}: FieldConfigEditorProps): ReactElement {
  const { t } = useTranslation();

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <div className="space-y-1.5">
        <Label htmlFor="field-m2m-target">{t("builder.fieldEditor.relation.targetLabel")}</Label>
        <select
          id="field-m2m-target"
          value={field.targetModelId}
          aria-invalid={Boolean(errors.targetModelId)}
          onChange={(e) => onChange({ targetModelId: e.target.value })}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">{t("builder.fieldEditor.relation.selectTarget")}</option>
          {overviewApps.map((app) =>
            app.models.length === 0 ? null : (
              <optgroup key={app.id} label={app.label}>
                {app.models.map((m) => {
                  const disabled = modelScope === "shared" && m.scope === "company";
                  return (
                    <option key={m.id} value={m.id} disabled={disabled}>
                      {disabled
                        ? t("builder.fieldEditor.relation.disabledSharedTarget", { label: m.label })
                        : m.label}
                    </option>
                  );
                })}
              </optgroup>
            ),
          )}
        </select>
        {errors.targetModelId && (
          <p role="alert" className="text-xs text-destructive">
            {errors.targetModelId}
          </p>
        )}
      </div>

      <RelationDomainEditor
        targetModelId={field.targetModelId}
        currentModelId={currentModelId}
        domain={field.domain}
        onChange={(domain) => onChange({ domain })}
      />
    </div>
  );
}

function ImageConfigEditor({ field, onChange }: FieldConfigEditorProps): ReactElement {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="field-image-shape">{t("builder.fieldEditor.media.shape")}</Label>
          <select
            id="field-image-shape"
            value={field.imageShape ?? "square"}
            onChange={(e) => onChange({ imageShape: e.target.value as "square" | "circle" })}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="square">{t("builder.fieldEditor.media.shapeSquare")}</option>
            <option value="circle">{t("builder.fieldEditor.media.shapeCircle")}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="field-image-max-size">{t("builder.fieldEditor.media.maxSizeMb")}</Label>
          <Input
            id="field-image-max-size"
            type="number"
            min={1}
            max={25}
            value={field.maxSizeBytes ? String(Math.round(field.maxSizeBytes / (1024 * 1024))) : ""}
            placeholder="10"
            onChange={(e) => {
              const mb = Number(e.target.value);
              onChange({
                maxSizeBytes: Number.isFinite(mb) && mb > 0 ? mb * 1024 * 1024 : undefined,
              });
            }}
          />
        </div>
      </div>
    </div>
  );
}

function FileConfigEditor({ field, onChange }: FieldConfigEditorProps): ReactElement {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <div className="space-y-1.5">
        <Label htmlFor="field-file-max-size">{t("builder.fieldEditor.media.maxSizeMb")}</Label>
        <Input
          id="field-file-max-size"
          type="number"
          min={1}
          max={50}
          value={field.maxSizeBytes ? String(Math.round(field.maxSizeBytes / (1024 * 1024))) : ""}
          placeholder="10"
          onChange={(e) => {
            const mb = Number(e.target.value);
            onChange({
              maxSizeBytes: Number.isFinite(mb) && mb > 0 ? mb * 1024 * 1024 : undefined,
            });
          }}
        />
      </div>
    </div>
  );
}

const EmptyConfigEditor = (): null => null;

export type FieldConfigEditorComponent = (props: FieldConfigEditorProps) => ReactElement | null;

export const FIELD_CONFIG_EDITORS: Record<FieldType, FieldConfigEditorComponent> = {
  text: EmptyConfigEditor,
  number: EmptyConfigEditor,
  decimal: DecimalConfigEditor,
  boolean: EmptyConfigEditor,
  date: EmptyConfigEditor,
  datetime: EmptyConfigEditor,
  select: SelectConfigEditor,
  image: ImageConfigEditor,
  file: FileConfigEditor,
  many_to_one: RelationConfigEditor,
  one_to_many: OneToManyConfigEditor,
  many_to_many: ManyToManyConfigEditor,
};

export interface FieldDefaultsEditorProps {
  field: DraftField;
  sequences: SequenceDto[];
  hasAppContext: boolean;
  error?: string;
  onChange: (patch: Partial<DraftField>) => void;
}

export function FieldDefaultsEditor({
  field,
  sequences,
  hasAppContext,
  error,
  onChange,
}: FieldDefaultsEditorProps): ReactElement | null {
  const { t } = useTranslation();

  if (field.type === "many_to_one") {
    return null;
  }

  const hasSequence = field.type === "text" && Boolean(field.sequenceId);
  const defaultStr =
    field.defaultValue === undefined || field.defaultValue === null
      ? ""
      : String(field.defaultValue);

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      {field.type === "text" && hasAppContext && (
        <div className="space-y-1.5">
          <Label htmlFor="field-editor-sequence">
            {t("builder.fieldEditor.defaults.sequenceLabel")}
          </Label>
          <select
            id="field-editor-sequence"
            data-testid="field-editor-sequence"
            value={field.sequenceId ?? ""}
            onChange={(e) => {
              const nextSeq = e.target.value;
              if (nextSeq) {
                onChange({ sequenceId: nextSeq, defaultValue: undefined });
              } else {
                onChange({ sequenceId: undefined });
              }
            }}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">{t("builder.fieldEditor.defaults.sequenceNone")}</option>
            {sequences.map((seq) => (
              <option key={seq.id} value={seq.id}>
                {formatOptionLabel(seq.label, seq.name)}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            {t("builder.fieldEditor.defaults.sequenceHint")}
          </p>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="field-editor-default">
          {t("builder.fieldEditor.defaults.defaultLabel")}
        </Label>
        {field.type === "boolean" ? (
          <select
            id="field-editor-default"
            data-testid="field-editor-default"
            value={defaultStr}
            onChange={(e) => {
              const v = e.target.value;
              onChange({
                defaultValue: v === "" ? undefined : v === "true",
              });
            }}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">{t("builder.fieldEditor.defaults.none")}</option>
            <option value="true">{t("common.yes")}</option>
            <option value="false">{t("common.no")}</option>
          </select>
        ) : field.type === "select" ? (
          <select
            id="field-editor-default"
            data-testid="field-editor-default"
            value={defaultStr}
            onChange={(e) => {
              const v = e.target.value;
              onChange({ defaultValue: v === "" ? undefined : v });
            }}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">{t("builder.fieldEditor.defaults.none")}</option>
            {field.selectOptions
              .filter((o) => o.value.trim().length > 0)
              .map((o) => (
                <option key={o.value} value={o.value.trim()}>
                  {o.label.trim() || o.value.trim()}
                </option>
              ))}
          </select>
        ) : (
          <Input
            id="field-editor-default"
            data-testid="field-editor-default"
            type={field.type === "date" ? "date" : "text"}
            dir={
              field.type === "number" ||
              field.type === "decimal" ||
              field.type === "date" ||
              field.type === "datetime"
                ? "ltr"
                : undefined
            }
            className={
              field.type === "decimal" || field.type === "datetime" ? "font-mono" : undefined
            }
            disabled={hasSequence}
            value={defaultStr}
            placeholder={
              field.type === "datetime"
                ? "2026-01-15T09:30:00Z"
                : t("builder.fieldEditor.defaults.placeholder")
            }
            onChange={(e) => {
              const v = e.target.value;
              onChange({
                defaultValue: v === "" ? undefined : v,
                ...(field.type === "text" && v !== "" ? { sequenceId: undefined } : {}),
              });
            }}
          />
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

export interface FieldAppearanceEditorProps {
  field: DraftField;
  onChange: (patch: Partial<DraftField>) => void;
}

export function FieldAppearanceEditor({
  field,
  onChange,
}: FieldAppearanceEditorProps): ReactElement {
  const { t } = useTranslation();
  const allowedWidgets = WIDGETS_BY_FIELD_TYPE[field.type];
  const style: FieldDisplayStyle = field.displayStyle ?? {};

  const updateStyle = (patch: Partial<FieldDisplayStyle>): void => {
    const next: FieldDisplayStyle = {
      ...style,
      ...patch,
    };
    if (!next.width && !next.height && !next.fontSize) {
      onChange({ displayStyle: undefined });
      return;
    }
    onChange({ displayStyle: next });
  };

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <p className="text-xs font-medium text-foreground">
        {t("builder.fieldEditor.appearance.heading")}
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="field-editor-widget">
            {t("builder.fieldEditor.appearance.widgetLabel")}
          </Label>
          <select
            id="field-editor-widget"
            data-testid="field-editor-widget"
            value={field.widget ?? allowedWidgets[0] ?? ""}
            onChange={(e) => onChange({ widget: e.target.value as FieldWidget })}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {allowedWidgets.map((w) => (
              <option key={w} value={w}>
                {t(`builder.fieldEditor.appearance.widgets.${w}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="field-editor-style-width">
            {t("builder.fieldEditor.appearance.widthLabel")}
          </Label>
          <select
            id="field-editor-style-width"
            data-testid="field-editor-style-width"
            value={style.width ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              updateStyle({ width: v ? (v as FieldWidth) : undefined });
            }}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">{t("builder.fieldEditor.appearance.defaultOption")}</option>
            <option value="half">{t("builder.fieldEditor.appearance.widths.half")}</option>
            <option value="full">{t("builder.fieldEditor.appearance.widths.full")}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="field-editor-style-height">
            {t("builder.fieldEditor.appearance.heightLabel")}
          </Label>
          <select
            id="field-editor-style-height"
            data-testid="field-editor-style-height"
            value={style.height ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              updateStyle({ height: v ? (v as FieldHeight) : undefined });
            }}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">{t("builder.fieldEditor.appearance.defaultOption")}</option>
            <option value="compact">{t("builder.fieldEditor.appearance.heights.compact")}</option>
            <option value="normal">{t("builder.fieldEditor.appearance.heights.normal")}</option>
            <option value="tall">{t("builder.fieldEditor.appearance.heights.tall")}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="field-editor-style-fontsize">
            {t("builder.fieldEditor.appearance.fontSizeLabel")}
          </Label>
          <select
            id="field-editor-style-fontsize"
            data-testid="field-editor-style-fontsize"
            value={style.fontSize ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              updateStyle({ fontSize: v ? (v as FieldFontSize) : undefined });
            }}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">{t("builder.fieldEditor.appearance.defaultOption")}</option>
            <option value="normal">{t("builder.fieldEditor.appearance.fontSizes.normal")}</option>
            <option value="large">{t("builder.fieldEditor.appearance.fontSizes.large")}</option>
            <option value="hero">{t("builder.fieldEditor.appearance.fontSizes.hero")}</option>
          </select>
        </div>
      </div>
    </div>
  );
}
