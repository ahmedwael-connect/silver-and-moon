import {
  type CatalogField,
  type CatalogModel,
  type FieldType,
  UI_SYSTEM_COLUMN_NAMES,
  type UiFilterOperator,
  type UiSystemColumnName,
} from "@erp/shared";
import { AlertCircle, Filter, Plus, Search, X } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type ApiError, getErrorMessage } from "@/lib/errors";
import { getOrderedUserFields } from "./column-preferences";
import { FILTER_VALUE_EDITORS } from "./filter-editors";
import { formatCalendarDate, formatDateTime, formatDecimalString, shortenId } from "./format";
import {
  getAllowedUiOperatorsForTarget,
  getQuickSearchTextFields,
  type UiFilterCondition,
  type UiFilterState,
  validateAndNormalizeConditionValue,
} from "./list-state";

export interface FilterBarProps {
  model: CatalogModel;
  companyCode: string;
  companyId: string | null;
  q: string;
  filter: UiFilterState;
  inlineFilterError: ApiError | null;
  onQuickSearchChange: (nextQ: string) => void;
  onFilterChange: (nextFilter: UiFilterState) => void;
  onClearAllFilters: () => void;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
}

function getSystemColumnLabel(sys: UiSystemColumnName, t: (key: string) => string): string {
  switch (sys) {
    case "createdAt":
      return t("list.sysCreatedAt");
    case "updatedAt":
      return t("list.sysUpdatedAt");
    case "createdBy":
      return t("list.sysCreatedBy");
    case "updatedBy":
      return t("list.sysUpdatedBy");
  }
}

export function getOperatorDisplayLabel(
  fieldType: FieldType,
  op: UiFilterOperator,
  t: (key: string) => string,
): string {
  if (op === "is_empty") return t("list.op.is_empty");
  if (op === "is_not_empty") return t("list.op.is_not_empty");

  if (fieldType === "date" || fieldType === "datetime") {
    if (op === "lt") return t("list.op.date_lt");
    if (op === "lte") return t("list.op.date_lte");
    if (op === "gt") return t("list.op.date_gt");
    if (op === "gte") return t("list.op.date_gte");
  }

  if (fieldType === "select" || fieldType === "many_to_one") {
    if (op === "eq") return t("list.op.select_eq");
    if (op === "ne") return t("list.op.select_ne");
  }

  if (fieldType === "boolean" && op === "eq") {
    return t("list.op.boolean_eq");
  }

  return t(`list.op.${op}`);
}

function getDefaultValueForFieldType(fieldType: FieldType, field?: CatalogField): unknown {
  switch (fieldType) {
    case "text":
      return "";
    case "number":
      return 0;
    case "decimal":
      return "0.00";
    case "boolean":
      return true;
    case "date":
      return "2026-03-15";
    case "datetime":
      return "2026-03-15T10:00:00.000Z";
    case "select": {
      const rawOptions = field?.config.options;
      if (Array.isArray(rawOptions) && rawOptions.length > 0) {
        const first = rawOptions[0] as { value?: unknown };
        if (typeof first?.value === "string") {
          return first.value;
        }
      }
      return "";
    }
    case "many_to_one":
      return "";
  }
}

export function FilterBar({
  model,
  companyCode,
  companyId,
  q,
  filter,
  inlineFilterError,
  onQuickSearchChange,
  onFilterChange,
  onClearAllFilters,
  resolveTargetModel,
}: FilterBarProps): ReactElement {
  const { t } = useTranslation();
  const [searchInput, setSearchInput] = useState(q);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [matchMode, setMatchMode] = useState<"all" | "any">(filter.match);
  const [relationLabels, setRelationLabels] = useState<Record<string, string>>({});
  const latestConditionsRef = useRef<UiFilterCondition[]>(filter.conditions);
  latestConditionsRef.current = filter.conditions;

  const orderedUserFields = getOrderedUserFields(model);
  const defaultField = orderedUserFields[0]?.apiName ?? "createdAt";
  const defaultTarget = getAllowedUiOperatorsForTarget(model, defaultField);

  const [draftField, setDraftField] = useState<string>(defaultField);
  const [draftOp, setDraftOp] = useState<UiFilterOperator>(defaultTarget?.allowedOps[0] ?? "eq");
  const [draftValue, setDraftValue] = useState<unknown>(() =>
    defaultTarget ? getDefaultValueForFieldType(defaultTarget.fieldType, defaultTarget.field) : "",
  );

  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  useEffect(() => {
    setMatchMode(filter.match);
  }, [filter.match]);

  const hasTextFields = getQuickSearchTextFields(model).length > 0;
  const activeTarget = getAllowedUiOperatorsForTarget(model, draftField);

  function handleFieldSelectChange(nextFieldName: string): void {
    setDraftField(nextFieldName);
    const target = getAllowedUiOperatorsForTarget(model, nextFieldName);
    if (target) {
      const nextOp = target.allowedOps[0] ?? "eq";
      setDraftOp(nextOp);
      setDraftValue(getDefaultValueForFieldType(target.fieldType, target.field));
    }
  }

  function handleAddCondition(e: FormEvent): void {
    e.preventDefault();
    if (!activeTarget) {
      return;
    }
    const check = validateAndNormalizeConditionValue(activeTarget.fieldType, draftOp, draftValue);
    if (!check.valid) {
      return;
    }

    const nextCond: UiFilterCondition =
      check.value !== undefined
        ? { field: draftField, op: draftOp, value: check.value }
        : { field: draftField, op: draftOp };

    const nextConditions = [...latestConditionsRef.current, nextCond];
    latestConditionsRef.current = nextConditions;
    onFilterChange({
      match: matchMode,
      conditions: nextConditions,
    });
  }

  function handleMatchModeChange(nextMatch: "all" | "any"): void {
    setMatchMode(nextMatch);
    if (latestConditionsRef.current.length > 0) {
      onFilterChange({
        match: nextMatch,
        conditions: latestConditionsRef.current,
      });
    }
  }

  function handleRemoveChip(index: number): void {
    const nextConditions = latestConditionsRef.current.filter((_, i) => i !== index);
    latestConditionsRef.current = nextConditions;
    onFilterChange({
      match: filter.match,
      conditions: nextConditions,
    });
  }

  function formatChipSummary(cond: UiFilterCondition): string {
    const target = getAllowedUiOperatorsForTarget(model, cond.field);
    const fieldLabel = target?.field
      ? target.field.label
      : getSystemColumnLabel(cond.field as UiSystemColumnName, t);
    const fieldType = target?.fieldType ?? "text";
    const opLabel = getOperatorDisplayLabel(fieldType, cond.op, t);

    if (cond.op === "is_empty" || cond.op === "is_not_empty") {
      return `${fieldLabel} ${opLabel}`;
    }

    let valText = String(cond.value ?? "");
    if (fieldType === "decimal") {
      valText = formatDecimalString(valText);
    } else if (fieldType === "date") {
      valText = formatCalendarDate(valText);
    } else if (fieldType === "datetime") {
      valText = formatDateTime(valText).localText;
    } else if (fieldType === "boolean") {
      valText = cond.value === true ? t("list.booleanTrue") : t("list.booleanFalse");
    } else if (fieldType === "select" && target?.field) {
      const opts = target.field.config.options;
      if (Array.isArray(opts)) {
        const found = opts.find(
          (o) =>
            typeof o === "object" &&
            o !== null &&
            "value" in o &&
            (o as { value: unknown }).value === cond.value,
        ) as { label?: string } | undefined;
        if (found?.label) {
          valText = found.label;
        }
      }
    } else if (fieldType === "many_to_one") {
      valText = relationLabels[valText] ?? shortenId(valText);
    }

    return `${fieldLabel} ${opLabel} ${valText}`;
  }

  const ValueEditorComponent = activeTarget
    ? FILTER_VALUE_EDITORS[activeTarget.fieldType]
    : FILTER_VALUE_EDITORS.text;

  const needsValueInput = draftOp !== "is_empty" && draftOp !== "is_not_empty";

  return (
    <div className="space-y-3" data-testid="filter-bar">
      <div className="flex flex-wrap items-center gap-2">
        {hasTextFields && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onQuickSearchChange(searchInput);
            }}
            className="relative flex items-center"
          >
            <Search
              className="pointer-events-none absolute start-2.5 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchInput}
              onChange={(e) => {
                const next = e.target.value;
                setSearchInput(next);
                onQuickSearchChange(next);
              }}
              placeholder={t("list.quickSearchPlaceholder", { model: model.label })}
              aria-label={t("list.quickSearchLabel")}
              data-testid="quick-search-input"
              className="h-9 w-56 ps-8 pe-8 text-sm sm:w-64"
            />
            {searchInput.length > 0 && (
              <button
                type="button"
                aria-label={t("list.clearSearch")}
                data-testid="quick-search-clear"
                onClick={() => {
                  setSearchInput("");
                  onQuickSearchChange("");
                }}
                className="absolute end-2 rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </form>
        )}

        <Button
          type="button"
          variant={builderOpen || filter.conditions.length > 0 ? "secondary" : "outline"}
          size="sm"
          aria-expanded={builderOpen}
          data-testid="toggle-filter-builder"
          onClick={() => setBuilderOpen((prev) => !prev)}
          className="gap-1.5"
        >
          <Filter className="h-4 w-4" aria-hidden="true" />
          <span>{t("list.filtersButton")}</span>
          {filter.conditions.length > 0 && (
            <Badge variant="default" className="ms-1 px-1.5 py-0 text-[10px]">
              {filter.conditions.length}
            </Badge>
          )}
        </Button>

        {(filter.conditions.length > 0 || q.length > 0) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="clear-all-filters-btn"
            onClick={() => {
              setSearchInput("");
              onClearAllFilters();
            }}
          >
            {t("list.clearFilters")}
          </Button>
        )}
      </div>

      {builderOpen && (
        <form
          onSubmit={handleAddCondition}
          aria-label={t("list.filtersPanelLabel")}
          data-testid="filter-builder-panel"
          className="flex flex-wrap items-end gap-3 rounded-md border border-border bg-card p-3"
        >
          <div className="flex flex-col gap-1">
            <label
              htmlFor="filter-match-select"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("list.matchLabel")}
            </label>
            <select
              id="filter-match-select"
              data-testid="filter-match-select"
              value={matchMode}
              onChange={(e) => handleMatchModeChange(e.target.value as "all" | "any")}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">{t("list.matchAll")}</option>
              <option value="any">{t("list.matchAny")}</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="filter-field-select"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("list.filterFieldLabel")}
            </label>
            <select
              id="filter-field-select"
              data-testid="filter-field-select"
              value={draftField}
              onChange={(e) => handleFieldSelectChange(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {orderedUserFields.map((f) => (
                <option key={f.apiName} value={f.apiName}>
                  {f.label}
                </option>
              ))}
              {UI_SYSTEM_COLUMN_NAMES.map((sys) => (
                <option key={sys} value={sys}>
                  {getSystemColumnLabel(sys, t)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="filter-op-select" className="text-xs font-medium text-muted-foreground">
              {t("list.filterOperatorLabel")}
            </label>
            <select
              id="filter-op-select"
              data-testid="filter-op-select"
              value={draftOp}
              onChange={(e) => setDraftOp(e.target.value as UiFilterOperator)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {(activeTarget?.allowedOps ?? []).map((op) => (
                <option key={op} value={op}>
                  {getOperatorDisplayLabel(activeTarget?.fieldType ?? "text", op, t)}
                </option>
              ))}
            </select>
          </div>

          {needsValueInput && (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">
                {t("list.filterValueLabel")}
              </span>
              <ValueEditorComponent
                field={activeTarget?.field}
                value={draftValue}
                onChange={setDraftValue}
                companyCode={companyCode}
                companyId={companyId}
                resolveTargetModel={resolveTargetModel}
                onRelationLabelResolved={(recId, label) => {
                  setRelationLabels((prev) => ({ ...prev, [recId]: label }));
                }}
                ariaLabel={t("list.filterValueLabel")}
              />
            </div>
          )}

          <Button
            type="submit"
            size="sm"
            data-testid="add-filter-condition-btn"
            className="h-8 gap-1"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("list.addCondition")}</span>
          </Button>
        </form>
      )}

      {filter.conditions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="filter-chips">
          {filter.conditions.map((cond, index) => {
            const chipKey = `${cond.field}-${cond.op}-${String(cond.value ?? "")}-${index}`;
            const summary = formatChipSummary(cond);
            return (
              <Badge
                key={chipKey}
                variant="secondary"
                data-testid="filter-chip"
                className="flex items-center gap-1.5 py-1 ps-2.5 pe-1.5 text-xs"
              >
                <span>{summary}</span>
                <button
                  type="button"
                  aria-label={`${t("list.removeCondition")}: ${summary}`}
                  data-testid={`remove-filter-chip-${index}`}
                  onClick={() => handleRemoveChip(index)}
                  className="rounded-full p-0.5 hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </Badge>
            );
          })}
        </div>
      )}

      {inlineFilterError && (
        <div
          role="alert"
          data-testid="inline-filter-error"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{getErrorMessage(t, inlineFilterError)}</span>
        </div>
      )}
    </div>
  );
}
