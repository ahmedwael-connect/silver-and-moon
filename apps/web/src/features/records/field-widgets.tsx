import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  extractSelectOptions,
  type FieldType,
} from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { X } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { fetchRecordList } from "@/lib/api/data";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { localInputToUtcIso } from "./datetime";
import { getRecordDisplayLabel } from "./display-field";
import { shortenId } from "./format";
import { ManyToManyTagsWidget } from "./ManyToManyTagsWidget";
import { OneToManyTableWidget } from "./OneToManyTableWidget";

export interface FieldWidgetProps {
  id: string;
  field: CatalogField;
  value: string;
  onChange: (nextValue: string) => void;
  onBlur: () => void;
  disabled: boolean;
  hasError: boolean;
  ariaDescribedBy?: string;
  companyCode: string;
  companyId: string | null;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
  initialRecord?: DataRecord | null;
  t: TFunction;
}

export type FieldWidget = (props: FieldWidgetProps) => ReactElement;

function RelationFormPicker({
  id,
  field,
  value,
  onChange,
  onBlur,
  disabled,
  hasError,
  ariaDescribedBy,
  companyCode,
  companyId,
  resolveTargetModel,
  initialRecord,
  t,
}: FieldWidgetProps): ReactElement {
  const relation = field.relation;
  const targetModel =
    relation && resolveTargetModel ? resolveTargetModel(relation.app, relation.model) : undefined;

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const trimmedSearch = debouncedSearch.trim();

  const pickerQuery = useQuery({
    queryKey: queryKeys.data.list(companyCode, relation?.app ?? "", relation?.model ?? "", {
      formPickerSearch: trimmedSearch,
      limit: 20,
    }),
    queryFn: ({ signal }) =>
      fetchRecordList(
        {
          companyId,
          app: relation?.app ?? "",
          model: relation?.model ?? "",
          ...(trimmedSearch.length > 0 ? { q: trimmedSearch } : {}),
          limit: 20,
          offset: 0,
          withTotal: false,
        },
        signal,
      ),
    enabled: Boolean(relation?.targetReadable) && !disabled,
  });

  if (!relation?.targetReadable) {
    return (
      <div
        id={id}
        data-testid={`widget-${field.apiName}`}
        className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 font-mono text-xs text-muted-foreground"
      >
        {value ? t("form.unreadableRelation", { id: shortenId(value) }) : t("list.emptyCell")}
      </div>
    );
  }

  const records = pickerQuery.data?.data ?? [];

  // Resolve label for currently selected value
  let selectedLabel = value ? shortenId(value) : "";
  const matchedInList = records.find((r) => r.id === value);
  if (matchedInList) {
    selectedLabel = getRecordDisplayLabel(matchedInList, targetModel);
  } else if (initialRecord && value) {
    const rawRel = initialRecord[field.apiName];
    if (
      typeof rawRel === "object" &&
      rawRel !== null &&
      (rawRel as { id?: unknown }).id === value
    ) {
      selectedLabel = getRecordDisplayLabel(rawRel as Record<string, unknown>, targetModel);
    }
  }

  return (
    <div className="relative space-y-1.5" data-testid={`widget-${field.apiName}`}>
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={dropdownOpen}
          aria-controls={`${id}-listbox`}
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          disabled={disabled}
          value={dropdownOpen ? searchInput : selectedLabel}
          placeholder={t("list.relationSearchPlaceholder")}
          onFocus={() => {
            if (!disabled) {
              setDropdownOpen(true);
            }
          }}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setDropdownOpen(true);
          }}
          onBlur={() => {
            setTimeout(() => {
              setDropdownOpen(false);
              onBlur();
            }, 150);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setDropdownOpen(false);
            }
          }}
          className={cn(hasError && "border-destructive")}
        />
        {value && !disabled && (
          <button
            type="button"
            aria-label={t("form.actions.clear")}
            data-testid={`clear-relation-${field.apiName}`}
            onClick={() => {
              onChange("");
              setSearchInput("");
              setDropdownOpen(false);
            }}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {dropdownOpen && !disabled && (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          data-testid={`relation-listbox-${field.apiName}`}
          className="absolute z-20 max-h-56 w-full overflow-y-auto rounded-md border border-border bg-card p-1 shadow-md"
        >
          {records.length === 0 ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">
              {t("list.relationNoResults")}
            </li>
          ) : (
            records.map((rec) => {
              const label = getRecordDisplayLabel(rec, targetModel);
              const isSelected = rec.id === value;
              return (
                <li key={rec.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    data-testid={`relation-option-${rec.id}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onChange(rec.id);
                      setSearchInput("");
                      setDropdownOpen(false);
                      onBlur();
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded px-2 py-1.5 text-start text-sm hover:bg-accent",
                      isSelected && "bg-primary/10 font-medium text-primary",
                    )}
                  >
                    <span className="truncate">{label}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}

export const FIELD_WIDGETS: Record<FieldType, FieldWidget> = {
  text: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy, t }) => (
    <Input
      id={id}
      type="text"
      data-testid={`widget-${field.apiName}`}
      value={value}
      placeholder={field.autoSequence ? t("form.autoSequencePlaceholder") : undefined}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      disabled={disabled}
      aria-invalid={hasError}
      aria-describedby={ariaDescribedBy}
      className={cn(hasError && "border-destructive")}
    />
  ),

  number: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy }) => (
    <Input
      id={id}
      type="text"
      inputMode="numeric"
      data-testid={`widget-${field.apiName}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      disabled={disabled}
      aria-invalid={hasError}
      aria-describedby={ariaDescribedBy}
      className={cn("font-mono", hasError && "border-destructive")}
    />
  ),

  decimal: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy }) => (
    <Input
      id={id}
      type="text"
      inputMode="decimal"
      data-testid={`widget-${field.apiName}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      disabled={disabled}
      aria-invalid={hasError}
      aria-describedby={ariaDescribedBy}
      className={cn("font-mono", hasError && "border-destructive")}
    />
  ),

  boolean: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy, t }) => {
    if (field.required) {
      const checked = value === "true";
      return (
        <div className="flex h-9 items-center gap-2.5">
          <button
            id={id}
            type="button"
            role="switch"
            aria-checked={checked}
            aria-invalid={hasError}
            aria-describedby={ariaDescribedBy}
            data-testid={`widget-${field.apiName}`}
            disabled={disabled}
            onClick={() => {
              onChange(checked ? "false" : "true");
              onBlur();
            }}
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
              checked ? "bg-primary" : "bg-input",
            )}
          >
            <span
              className={cn(
                "pointer-events-none block h-5 w-5 rounded-full bg-background shadow-sm transition-transform",
                checked ? "translate-x-5" : "translate-x-0",
              )}
            />
          </button>
          <span className="text-sm text-foreground">
            {checked ? t("list.booleanYes") : t("list.booleanNo")}
          </span>
        </div>
      );
    }

    return (
      <select
        id={id}
        data-testid={`widget-${field.apiName}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        disabled={disabled}
        aria-invalid={hasError}
        aria-describedby={ariaDescribedBy}
        className={cn(
          "h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          hasError && "border-destructive",
        )}
      >
        <option value="">{t("form.booleanEmpty")}</option>
        <option value="true">{t("list.booleanYes")}</option>
        <option value="false">{t("list.booleanNo")}</option>
      </select>
    );
  },

  date: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy }) => (
    <Input
      id={id}
      type="date"
      data-testid={`widget-${field.apiName}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      disabled={disabled}
      aria-invalid={hasError}
      aria-describedby={ariaDescribedBy}
      className={cn(hasError && "border-destructive")}
    />
  ),

  datetime: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy }) => {
    const utcResult = value ? localInputToUtcIso(value) : null;
    const utcTooltip = utcResult?.ok ? utcResult.value : undefined;
    return (
      <Input
        id={id}
        type="datetime-local"
        step="1"
        title={utcTooltip}
        data-testid={`widget-${field.apiName}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        disabled={disabled}
        aria-invalid={hasError}
        aria-describedby={ariaDescribedBy}
        className={cn(hasError && "border-destructive")}
      />
    );
  },

  select: ({
    id,
    field,
    value,
    onChange,
    onBlur,
    disabled,
    hasError,
    ariaDescribedBy,
    initialRecord,
    t,
  }) => {
    const options = extractSelectOptions(field.config);
    const storedVal =
      initialRecord && typeof initialRecord[field.apiName] === "string"
        ? (initialRecord[field.apiName] as string)
        : "";
    const hasStoredRemoved = storedVal.length > 0 && !options.some((o) => o.value === storedVal);

    return (
      <select
        id={id}
        data-testid={`widget-${field.apiName}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        disabled={disabled}
        aria-invalid={hasError}
        aria-describedby={ariaDescribedBy}
        className={cn(
          "h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          hasError && "border-destructive",
        )}
      >
        <option value="">{t("form.selectPlaceholder")}</option>
        {hasStoredRemoved && <option value={storedVal}>{storedVal}</option>}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  },

  many_to_one: (props) => <RelationFormPicker {...props} />,
  one_to_many: (props) => <OneToManyTableWidget {...props} />,
  many_to_many: (props) => <ManyToManyTagsWidget {...props} />,
};
